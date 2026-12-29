import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, AppState, Pressable, SectionList, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AmountText } from '@/components/AmountText';
import { EmptyState } from '@/components/EmptyState';
import { TransactionRow } from '@/components/TransactionRow';
import { useDb } from '@/db/DbProvider';
import { countPendingEntries } from '@/db/repositories/pendingEntries';
import { deleteTransaction, getMonthSummary, getTransaction, listTransactionsByRange, restoreTransaction } from '@/db/repositories/transactions';
import { readAccessibilityConnected, readAccessibilityEnabled, readAutoEntryStatus, requestNotificationRebind } from '@/lib/auto-entry';
import type { AppDb, Transaction, TransactionListItem } from '@/db/types';
import { loadDailySummary } from '@/features/daily-summary/summary';
import { groupTransactionsByDay, type DayGroup } from '@/features/transactions/groupByDay';
import { dayKeyOf, formatDayTitle, formatMonthTitle, monthKeyOf, monthRange, shiftMonth, toLocalIso } from '@/lib/date';
import { errorMessage } from '@/lib/errors';
import { tapFeedback } from '@/lib/haptics';
import { formatYuan } from '@/lib/money';
import { useLedgerStore } from '@/stores/ledger';
import { useTapGuard } from '@/lib/useTapGuard';
import { colors, radius, spacing } from '@/theme/tokens';

type Section = DayGroup & { data: TransactionListItem[] };
interface MonthView {
  summary: { income: number; expense: number; balance: number };
  sections: Section[];
  pendingCount: number;
}

const EMPTY_MONTH_VIEW: MonthView = {
  summary: { income: 0, expense: 0, balance: 0 },
  sections: [],
  pendingCount: 0,
};

/**
 * 读取某月账单视图。revision 是真实依赖：React Compiler 会按函数体实际读取的值推导缓存条件，
 * 因此这里必须读取 revision（而非只在 useMemo 依赖数组里声明），否则写入后列表不会刷新。
 */
export function loadMonthView(db: AppDb, month: string, revision: number): MonthView {
  if (revision < 0) return EMPTY_MONTH_VIEW;
  const { startIso, endIso } = monthRange(month);
  const items = listTransactionsByRange(db, startIso, endIso);
  const groups = groupTransactionsByDay(items);
  return {
    summary: getMonthSummary(db, month),
    sections: groups.map((g) => ({ ...g, data: g.items })),
    pendingCount: countPendingEntries(db),
  };
}

function computeServiceDown(): boolean {
  const listener = readAutoEntryStatus();
  const listenerDown = listener.enabled && listener.connected === false;
  const accessibilityDown = readAccessibilityEnabled() && !readAccessibilityConnected();
  return listenerDown || accessibilityDown;
}

export default function BillHomeScreen() {
  const db = useDb();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const allowTap = useTapGuard();
  const revision = useLedgerStore((s) => s.revision);
  const bumpRevision = useLedgerStore((s) => s.bumpRevision);
  const [month, setMonth] = useState(() => monthKeyOf(toLocalIso(new Date())));
  const [serviceDown, setServiceDown] = useState(() => computeServiceDown());
  const [undoTarget, setUndoTarget] = useState<Transaction | null>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const statusTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const UNDO_DURATION_MS = 5000;

  const clearUndoTimer = useCallback(() => {
    if (undoTimer.current) {
      clearTimeout(undoTimer.current);
      undoTimer.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearUndoTimer();
      if (statusTimer.current) clearTimeout(statusTimer.current);
    };
  }, [clearUndoTimer]);

  const onDeleteRow = (item: TransactionListItem) => {
    const row = getTransaction(db, item.id);
    if (!row) return;
    try {
      deleteTransaction(db, item.id);
    } catch (e) {
      Alert.alert('删除失败', errorMessage(e, '请重试'));
      return;
    }
    bumpRevision();
    tapFeedback();
    clearUndoTimer();
    setUndoTarget(row);
    undoTimer.current = setTimeout(() => {
      setUndoTarget(null);
      undoTimer.current = null;
    }, UNDO_DURATION_MS);
  };

  const onUndoDelete = () => {
    if (!undoTarget) return;
    try {
      restoreTransaction(db, undoTarget);
      bumpRevision();
      tapFeedback();
    } catch (e) {
      Alert.alert('撤销失败', errorMessage(e, '请重试'));
    }
    clearUndoTimer();
    setUndoTarget(null);
  };

  const refreshServiceStatus = useCallback(() => {
    setServiceDown(computeServiceDown());
    // 通知监听已授权但未连接（MIUI 后台清理/覆盖安装后常见）：前台主动请求重新绑定并稍后刷新状态。
    const listener = readAutoEntryStatus();
    if (
      listener.loaded && listener.enabled && listener.connected === false
      && typeof requestNotificationRebind === 'function' && requestNotificationRebind()
    ) {
      if (statusTimer.current) clearTimeout(statusTimer.current);
      statusTimer.current = setTimeout(() => {
        statusTimer.current = null;
        setServiceDown(computeServiceDown());
      }, 1200);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      bumpRevision();
      refreshServiceStatus();
    }, [bumpRevision, refreshServiceStatus]),
  );

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') refreshServiceStatus();
    });
    return () => subscription.remove();
  }, [refreshServiceStatus]);

  const { summary, sections, pendingCount } = useMemo(() => loadMonthView(db, month, revision), [db, month, revision]);
  const todayKey = dayKeyOf(toLocalIso(new Date()));
  const todaySummary = useMemo(() => loadDailySummary(db, todayKey, revision), [db, todayKey, revision]);

  return (
    <View style={styles.screen}>
      <View style={[styles.header, { paddingTop: insets.top + spacing.md }]}>
        <View style={styles.headerTop}>
          <Text style={styles.pageTitle}>账单</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="日结余"
            style={styles.dailyBtn}
            onPress={() => { if (allowTap('/daily-summary')) router.navigate('/daily-summary'); }}
          >
            <Text style={styles.dailyBtnText}>日结余 ›</Text>
          </Pressable>
        </View>
        <View style={styles.monthRow}>
          <Pressable accessibilityRole="button" accessibilityLabel="上个月" hitSlop={12} onPress={() => setMonth((m) => shiftMonth(m, -1))}>
            <Text style={styles.arrow}>‹</Text>
          </Pressable>
          <Text style={styles.monthText}>{formatMonthTitle(month)}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="下个月" hitSlop={12} onPress={() => setMonth((m) => shiftMonth(m, 1))}>
            <Text style={styles.arrow}>›</Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.dailyCard}>
        <View style={styles.dailyHead}>
          <View>
            <Text style={styles.dailyTitle}>今日日结余</Text>
            <Text style={styles.dailyDate}>{`${formatDayTitle(todayKey)} · 只看今天`}</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="查看今日日结余明细"
            hitSlop={8}
            onPress={() => { if (allowTap('/daily-summary:today')) router.navigate('/daily-summary'); }}
          >
            <Text style={styles.dailyLink}>查看明细 ›</Text>
          </Pressable>
        </View>
        <View style={styles.dailyRow}>
          <View accessible accessibilityLabel={`今日收入 ${formatYuan(todaySummary.income)}`} style={styles.dailyItem}>
            <Text style={styles.dailyLabel}>今日收入</Text>
            <AmountText cents={todaySummary.income} color={colors.income} style={styles.dailyValue} />
          </View>
          <View accessible accessibilityLabel={`今日支出 ${formatYuan(todaySummary.expense)}`} style={styles.dailyItem}>
            <Text style={styles.dailyLabel}>今日支出</Text>
            <AmountText cents={todaySummary.expense} color={colors.expense} style={styles.dailyValue} />
          </View>
          <View accessible accessibilityLabel={`今日日结余 ${formatYuan(todaySummary.balance)}`} style={styles.dailyItem}>
            <Text style={styles.dailyLabel}>日结余</Text>
            <AmountText
              cents={todaySummary.balance}
              color={todaySummary.balance < 0 ? colors.expense : colors.primary}
              style={styles.dailyBalance}
            />
          </View>
        </View>
        {todaySummary.transferCount > 0 ? (
          <Text style={styles.dailyTransfer}>{`含转账 ${todaySummary.transferCount} 笔（不计入日结余）`}</Text>
        ) : null}
      </View>

      <View style={styles.summaryCard}>
        <View accessible accessibilityLabel={`本月支出 ${formatYuan(summary.expense)}`} style={styles.summaryItem}>
          <Text style={styles.summaryLabel}>本月支出</Text>
          <AmountText cents={summary.expense} style={styles.summaryExpense} />
        </View>
        <View accessible accessibilityLabel={`本月收入 ${formatYuan(summary.income)}`} style={styles.summaryItem}>
          <Text style={styles.summaryLabel}>本月收入</Text>
          <AmountText cents={summary.income} style={styles.summaryIncome} />
        </View>
        <View accessible accessibilityLabel={`本月结余 ${formatYuan(summary.balance)}`} style={styles.summaryItem}>
          <Text style={styles.summaryLabel}>结余</Text>
          <AmountText cents={summary.balance} style={styles.summaryBalance} />
        </View>
      </View>

      {pendingCount > 0 ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`待确认 ${pendingCount} 笔`}
          android_ripple={{ color: colors.border }}
          style={styles.pendingBanner}
          onPress={() => { if (allowTap('/pending')) router.navigate('/pending'); }}
        >
          <View style={styles.pendingDot} />
          <Text style={styles.pendingText}>{pendingCount} 笔待确认</Text>
          <Text style={styles.pendingAction}>去确认 ›</Text>
        </Pressable>
      ) : null}

      {serviceDown ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="自动记账服务已断开"
          style={styles.downBanner}
          onPress={() => { if (allowTap('/auto-entry')) router.navigate('/auto-entry'); }}
        >
          <Text style={styles.downText}>自动记账服务已断开，点击恢复</Text>
        </Pressable>
      ) : null}

      <SectionList<TransactionListItem, Section>
        sections={sections}
        keyExtractor={(item) => item.id}
        contentContainerStyle={sections.length === 0 ? styles.emptyContainer : styles.listContent}
        ListEmptyComponent={
          <EmptyState
            icon="📒"
            title="还没有账单"
            hint="点击右下角 + 记第一笔"
            actionLabel="记第一笔"
            onAction={() => { if (allowTap('/entry-empty')) router.navigate('/entry'); }}
          />
        }
        renderSectionHeader={({ section }) => (
          <View style={styles.dayHeader}>
            <Text style={styles.dayTitle}>{formatDayTitle(section.day)}</Text>
            <View style={styles.dayTotals}>
              <Text
                accessibilityLabel={`日结余 ${formatYuan(section.balance)}`}
                style={[
                  styles.dayTotal,
                  section.balance < 0 ? styles.dayExpense : section.balance > 0 ? styles.dayBalancePositive : null,
                ]}
              >
                结余 {formatYuan(section.balance)}
              </Text>
              {section.expense > 0 ? <Text style={[styles.dayTotal, styles.dayExpense]}>支 {formatYuan(section.expense)}</Text> : null}
              {section.income > 0 ? <Text style={[styles.dayTotal, styles.dayIncome]}>收 {formatYuan(section.income)}</Text> : null}
            </View>
          </View>
        )}
        renderItem={({ item }) => (
          <TransactionRow
            item={item}
            onPress={() => { const key = `/entry:${item.id}`; if (allowTap(key)) router.navigate({ pathname: '/entry', params: { id: item.id } }); }}
            onDelete={() => onDeleteRow(item)}
          />
        )}
      />

      {undoTarget ? (
        <View style={styles.undoBar}>
          <Text style={styles.undoText}>已删除 1 笔流水</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="撤销删除" hitSlop={10} onPress={onUndoDelete}>
            <Text style={styles.undoAction}>撤销</Text>
          </Pressable>
        </View>
      ) : null}

      <Pressable accessibilityRole="button" accessibilityLabel="记一笔" android_ripple={{ color: 'rgba(255,255,255,0.35)', borderless: false }} style={styles.fab} onPress={() => { if (allowTap('/entry')) router.navigate('/entry'); }}>
        <Text style={styles.fabText}>+</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  header: { paddingHorizontal: spacing.lg, paddingBottom: spacing.md, backgroundColor: colors.bg },
  headerTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  pageTitle: { fontSize: 26, fontWeight: '700', color: colors.text },
  dailyBtn: { paddingHorizontal: spacing.md, paddingVertical: spacing.xs, borderRadius: radius.full, backgroundColor: colors.primarySoft },
  dailyBtnText: { fontSize: 13, fontWeight: '600', color: colors.primary },
  dailyCard: { backgroundColor: colors.card, marginHorizontal: spacing.lg, borderRadius: radius.lg, padding: spacing.lg, marginBottom: spacing.sm, gap: spacing.md },
  dailyHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  dailyTitle: { fontSize: 15, fontWeight: '700', color: colors.text },
  dailyDate: { fontSize: 12, color: colors.textSecondary, marginTop: 2 },
  dailyLink: { fontSize: 13, fontWeight: '600', color: colors.primary },
  dailyRow: { flexDirection: 'row' },
  dailyItem: { flex: 1, alignItems: 'center', gap: spacing.xs },
  dailyLabel: { fontSize: 12, color: colors.textSecondary },
  dailyValue: { fontSize: 16, fontWeight: '700' },
  dailyBalance: { fontSize: 18, fontWeight: '700' },
  dailyTransfer: { fontSize: 12, color: colors.textSecondary, textAlign: 'center' },
  monthRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginTop: spacing.md, gap: spacing.xl },
  arrow: { fontSize: 26, color: colors.text, lineHeight: 28 },
  monthText: { fontSize: 17, fontWeight: '600', color: colors.text },
  summaryCard: { flexDirection: 'row', backgroundColor: colors.card, marginHorizontal: spacing.lg, borderRadius: radius.lg, paddingVertical: spacing.lg, marginBottom: spacing.sm },
  summaryItem: { flex: 1, alignItems: 'center', gap: spacing.xs },
  summaryLabel: { fontSize: 12, color: colors.textSecondary },
  summaryExpense: { fontSize: 17, fontWeight: '700', color: colors.expense },
  summaryIncome: { fontSize: 17, fontWeight: '700', color: colors.income },
  summaryBalance: { fontSize: 17, fontWeight: '700', color: colors.primary },
  pendingBanner: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginHorizontal: spacing.lg, marginBottom: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, backgroundColor: colors.card, borderRadius: radius.lg },
  pendingDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.danger },
  pendingText: { flex: 1, fontSize: 14, fontWeight: '600', color: colors.text },
  pendingAction: { fontSize: 13, fontWeight: '600', color: colors.primary },
  downBanner: { marginHorizontal: spacing.lg, marginBottom: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, backgroundColor: '#FFF4E5', borderRadius: radius.lg, borderWidth: 1, borderColor: colors.warning },
  downText: { fontSize: 13, fontWeight: '600', color: colors.warning },
  listContent: { paddingBottom: 96 },
  emptyContainer: { flexGrow: 1, justifyContent: 'center' },
  dayHeader: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingTop: spacing.md, paddingBottom: spacing.xs, backgroundColor: colors.bg },
  dayTitle: { fontSize: 13, color: colors.textSecondary },
  dayTotals: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', flexShrink: 1, gap: spacing.sm },
  dayTotal: { fontSize: 12, color: colors.textSecondary },
  dayExpense: { color: colors.expense },
  dayIncome: { color: colors.income },
  dayBalancePositive: { color: colors.primary, fontWeight: '600' },
  fab: { position: 'absolute', right: spacing.xl, bottom: spacing.xl, width: 56, height: 56, borderRadius: 28, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 6, shadowOffset: { width: 0, height: 3 }, elevation: 4 },
  fabText: { fontSize: 30, color: '#FFFFFF', lineHeight: 32 },
  undoBar: { position: 'absolute', left: spacing.lg, right: spacing.lg, bottom: 88, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: colors.text, borderRadius: radius.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, elevation: 6, shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 6, shadowOffset: { width: 0, height: 3 } },
  undoText: { fontSize: 14, color: '#FFFFFF' },
  undoAction: { fontSize: 14, fontWeight: '700', color: '#8FB0FF' },
});
