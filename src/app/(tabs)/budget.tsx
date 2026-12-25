import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Linking, Modal, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CategoryIcon } from '@/components/CategoryIcon';
import { EmptyState } from '@/components/EmptyState';
import { ProgressBar } from '@/components/ProgressBar';
import { useDb } from '@/db/DbProvider';
import { getBudgetOverview, type BudgetOverview, type BudgetProgressItem } from '@/db/repositories/budgets';
import { getSetting, setSetting } from '@/db/repositories/settings';
import type { AppDb } from '@/db/types';
import { DEFAULT_REMINDER_TIME, rescheduleBudgetReminders, triggerBudgetAlerts } from '@/features/budget/trigger';
import { formatReminderTime, parseReminderTime } from '@/features/budget/time';
import {
  ensureNotificationPermission,
  getNotificationPermissionStatus,
  type NotificationPermissionStatus,
} from '@/features/budget/notify';
import { formatMonthTitle, monthKeyOf, shiftMonth, toLocalIso } from '@/lib/date';
import { formatYuan } from '@/lib/money';
import { errorMessage } from '@/lib/errors';
import { useTapGuard } from '@/lib/useTapGuard';
import { useLedgerStore } from '@/stores/ledger';
import { colors, radius, spacing } from '@/theme/tokens';

export interface BudgetView {
  overview: BudgetOverview;
  reminderEnabled: boolean;
  reminderTime: string;
}

/** 预算视图读取。revision 必须被函数体真实读取，供 React Compiler 推导缓存依赖。 */
export function loadBudgetView(db: AppDb, month: string, revision: number): BudgetView {
  if (revision < 0) return { overview: { month, total: null, categories: [] }, reminderEnabled: true, reminderTime: DEFAULT_REMINDER_TIME };
  return {
    overview: getBudgetOverview(db, month),
    reminderEnabled: getSetting(db, 'budget_reminder_enabled') !== '0',
    reminderTime: getSetting(db, 'budget_reminder_time') || DEFAULT_REMINDER_TIME,
  };
}

function statusColor(item: BudgetProgressItem): string {
  if (item.status === 'exceeded') return colors.expense;
  if (item.status === 'warning') return colors.warning;
  return colors.primary;
}

/** 读取通知权限状态；未决定且提醒已开启时请求一次并重新读取，异常统一吞掉。 */
async function resolvePermissionStatus(enabled: boolean): Promise<NotificationPermissionStatus> {
  try {
    let status = await getNotificationPermissionStatus();
    if (status === 'undetermined' && enabled) {
      await ensureNotificationPermission();
      status = await getNotificationPermissionStatus();
    }
    return status;
  } catch {
    return 'unavailable';
  }
}

export default function BudgetScreen() {
  const db = useDb();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const allowTap = useTapGuard();
  const revision = useLedgerStore((s) => s.revision);
  const bumpRevision = useLedgerStore((s) => s.bumpRevision);
  const [month, setMonth] = useState(() => monthKeyOf(toLocalIso(new Date())));
  const [timeModalOpen, setTimeModalOpen] = useState(false);
  const [timeDraft, setTimeDraft] = useState('');
  const [timeError, setTimeError] = useState('');
  const [reminderError, setReminderError] = useState('');
  const [permissionStatus, setPermissionStatus] = useState<NotificationPermissionStatus>('unavailable');
  const activeRef = useRef(true);

  useEffect(() => {
    activeRef.current = true;
    return () => { activeRef.current = false; };
  }, []);

  const refreshPermission = useCallback(async (enabled: boolean) => {
    const status = await resolvePermissionStatus(enabled);
    if (activeRef.current) setPermissionStatus(status);
  }, []);

  useFocusEffect(
    useCallback(() => {
      bumpRevision();
      void refreshPermission(getSetting(db, 'budget_reminder_enabled') !== '0');
    }, [bumpRevision, db, refreshPermission]),
  );

  const view = useMemo(() => loadBudgetView(db, month, revision), [db, month, revision]);
  const { overview, reminderEnabled, reminderTime } = view;

  const go = (href: Parameters<typeof router.navigate>[0], key: string) => {
    if (allowTap(key)) router.navigate(href);
  };

  const item = (entry: BudgetProgressItem, onPress?: () => void) => {
    const color = statusColor(entry);
    const title = entry.category ? entry.category.name : '总预算';
    return (
      <Pressable
        key={entry.budget.id}
        accessibilityRole="button"
        accessibilityLabel={`预算：${title}`}
        android_ripple={{ color: colors.border }}
        style={styles.item}
        onPress={onPress}
      >
        <View style={styles.itemHeader}>
          {entry.category ? <CategoryIcon icon={entry.category.icon} color={entry.category.color} size={34} /> : <CategoryIcon icon="🎯" color={colors.primary} size={34} />}
          <Text style={styles.itemTitle}>{title}</Text>
          <Text style={[styles.itemStatus, { color }]}>
            {entry.status === 'exceeded' ? `超支 ${formatYuan(-entry.remaining)}` : `剩余 ${formatYuan(entry.remaining)}`}
          </Text>
        </View>
        <ProgressBar ratio={entry.ratio} color={color} />
        <View style={styles.itemFooter}>
          <Text style={styles.itemSub}>已用 {formatYuan(entry.spent)}</Text>
          <Text style={styles.itemSub}>预算 {formatYuan(entry.budget.amount)}</Text>
        </View>
      </Pressable>
    );
  };

  const hasBudgets = Boolean(overview.total) || overview.categories.length > 0;

  const onToggleReminder = (next: boolean) => {
    const value = next ? '1' : '0';
    try {
      setSetting(db, 'budget_reminder_enabled', value);
      setReminderError('');
      bumpRevision();
      if (next) {
        // 权限申请失败不影响开关状态
        void refreshPermission(true);
      }
      void triggerBudgetAlerts(db, month);
    } catch (e) {
      setReminderError(errorMessage(e, '保存失败，请重试'));
    }
  };

  const onSaveTime = () => {
    const parsed = parseReminderTime(timeDraft);
    if (!parsed) {
      setTimeError('请输入 00:00 到 23:59 之间的时间');
      return;
    }
    try {
      setSetting(db, 'budget_reminder_time', formatReminderTime(parsed));
      setTimeError('');
      setReminderError('');
      setTimeModalOpen(false);
      bumpRevision();
      // 提醒时间变化后按新时间重排该月已挂起的通知
      void rescheduleBudgetReminders(db, month);
    } catch (e) {
      setTimeError(errorMessage(e, '保存失败，请重试'));
    }
  };

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={[styles.content, { paddingTop: insets.top + spacing.lg }]}>
        <Text style={styles.pageTitle}>预算</Text>
        <View style={styles.periodRow}>
          <Pressable accessibilityRole="button" accessibilityLabel="上个月" hitSlop={12} onPress={() => setMonth((m) => shiftMonth(m, -1))}>
            <Text style={styles.arrow}>‹</Text>
          </Pressable>
          <Text style={styles.periodText}>{formatMonthTitle(month)}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="下个月" hitSlop={12} onPress={() => setMonth((m) => shiftMonth(m, 1))}>
            <Text style={styles.arrow}>›</Text>
          </Pressable>
        </View>

        {!hasBudgets ? (
          <EmptyState icon="🎯" title="还没有预算" hint="点击下方按钮设置月度总预算或分类预算" />
        ) : (
          <View style={styles.card}>
            {overview.total ? item(overview.total, () => go({ pathname: '/budget-edit', params: { id: overview.total!.budget.id } }, `/budget-edit:${overview.total!.budget.id}`)) : null}
            {overview.categories.map((entry) =>
              item(entry, () => go({ pathname: '/budget-edit', params: { id: entry.budget.id } }, `/budget-edit:${entry.budget.id}`)),
            )}
          </View>
        )}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="新增预算"
          android_ripple={{ color: colors.border }}
          style={styles.addBtn}
          onPress={() => go({ pathname: '/budget-edit', params: { month } }, `/budget-edit:new:${month}`)}
        >
          <Text style={styles.addText}>+ 设置预算</Text>
        </Pressable>

        <View style={styles.card}>
          <View style={styles.reminderRow}>
            <Text style={styles.reminderLabel}>预算提醒</Text>
            <Switch accessibilityLabel="预算提醒开关" value={reminderEnabled} onValueChange={onToggleReminder} />
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="提醒时间"
            style={styles.reminderRow}
            onPress={() => { setTimeDraft(reminderTime); setTimeError(''); setTimeModalOpen(true); }}
          >
            <Text style={styles.reminderLabel}>提醒时间</Text>
            <Text style={styles.reminderValue}>{reminderTime} ›</Text>
          </Pressable>
          <Text style={styles.hint}>达到预算 80% 或超支时，在提醒时间发送本地通知</Text>
          {reminderEnabled && permissionStatus === 'denied' ? (
            <View style={styles.permissionRow}>
              <Text style={styles.permissionHint}>系统通知未开启，预算提醒不会发送</Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => { Promise.resolve(Linking.openSettings()).catch(() => {}); }}
              >
                <Text style={styles.permissionAction}>去开启</Text>
              </Pressable>
            </View>
          ) : null}
          {reminderError ? <Text style={styles.error}>{reminderError}</Text> : null}
        </View>
      </ScrollView>

      <Modal visible={timeModalOpen} transparent animationType="fade" onRequestClose={() => setTimeModalOpen(false)}>
        <Pressable style={styles.backdrop} accessible={false} onPress={() => setTimeModalOpen(false)}>
          <Pressable style={styles.modalCard} accessible={false} onPress={() => {}}>
            <Text style={styles.modalTitle}>提醒时间（HH:mm）</Text>
            <TextInput
              accessibilityLabel="提醒时间输入"
              style={styles.input}
              value={timeDraft}
              onChangeText={(t) => { setTimeDraft(t); setTimeError(''); }}
              placeholder="20:00"
              placeholderTextColor={colors.textSecondary}
              maxLength={5}
            />
            <View style={styles.presetRow}>
              {['09:00', '12:00', '20:00'].map((preset) => (
                <Pressable key={preset} accessibilityRole="button" style={styles.preset} onPress={() => { setTimeDraft(preset); setTimeError(''); }}>
                  <Text style={styles.presetText}>{preset}</Text>
                </Pressable>
              ))}
            </View>
            {timeError ? <Text style={styles.error}>{timeError}</Text> : null}
            <Pressable accessibilityRole="button" accessibilityLabel="保存提醒时间" style={styles.saveBtn} onPress={onSaveTime}>
              <Text style={styles.saveText}>保存</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xl, gap: spacing.md },
  pageTitle: { fontSize: 26, fontWeight: '700', color: colors.text },
  periodRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xl },
  arrow: { fontSize: 26, color: colors.text, lineHeight: 28 },
  periodText: { fontSize: 17, fontWeight: '600', color: colors.text },
  card: { backgroundColor: colors.card, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.md },
  item: { gap: spacing.sm },
  itemHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  itemTitle: { flex: 1, fontSize: 15, fontWeight: '600', color: colors.text },
  itemStatus: { fontSize: 13, fontWeight: '600' },
  itemFooter: { flexDirection: 'row', justifyContent: 'space-between' },
  itemSub: { fontSize: 12, color: colors.textSecondary },
  addBtn: { paddingVertical: spacing.md, borderRadius: radius.full, backgroundColor: colors.primary, alignItems: 'center' },
  addText: { fontSize: 15, fontWeight: '600', color: '#FFFFFF' },
  reminderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: spacing.xs },
  reminderLabel: { fontSize: 15, color: colors.text },
  reminderValue: { fontSize: 15, color: colors.primary },
  hint: { fontSize: 12, color: colors.textSecondary },
  permissionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  permissionHint: { flex: 1, fontSize: 12, color: colors.warning },
  permissionAction: { fontSize: 13, fontWeight: '600', color: colors.primary },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', alignItems: 'center', justifyContent: 'center', padding: spacing.xl },
  modalCard: { width: '100%', maxWidth: 360, backgroundColor: colors.card, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.md },
  modalTitle: { fontSize: 16, fontWeight: '600', color: colors.text },
  input: { backgroundColor: colors.bg, borderRadius: radius.md, paddingHorizontal: spacing.md, paddingVertical: spacing.md, fontSize: 15, color: colors.text },
  presetRow: { flexDirection: 'row', gap: spacing.sm },
  preset: { paddingHorizontal: spacing.md, paddingVertical: spacing.xs, borderRadius: radius.full, backgroundColor: colors.bg },
  presetText: { fontSize: 13, color: colors.text },
  error: { fontSize: 12, color: colors.danger },
  saveBtn: { paddingVertical: spacing.md, borderRadius: radius.full, backgroundColor: colors.primary, alignItems: 'center' },
  saveText: { fontSize: 16, fontWeight: '600', color: '#FFFFFF' },
});
