import { useCallback, useMemo, useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useDb } from '@/db/DbProvider';
import { countPendingEntries } from '@/db/repositories/pendingEntries';
import { getSetting, setSetting } from '@/db/repositories/settings';
import type { AppDb } from '@/db/types';
import {
  openAccessibilitySettings, openNotificationListenerSettings, readAccessibilityEnabled,
  readAutoEntryStatus, type AutoEntryStatus,
} from '@/lib/auto-entry';
import { errorMessage } from '@/lib/errors';
import { useTapGuard } from '@/lib/useTapGuard';
import { useLedgerStore } from '@/stores/ledger';
import { colors, radius, spacing } from '@/theme/tokens';

export interface AutoEntryView {
  enabled: boolean;
  pendingCount: number;
}

/** 自动记账视图读取。revision 必须被函数体真实读取，供 React Compiler 推导缓存依赖。 */
export function loadAutoEntryView(db: AppDb, revision: number): AutoEntryView {
  if (revision < 0) return { enabled: true, pendingCount: 0 };
  return {
    enabled: getSetting(db, 'auto_entry_channel_notification') !== '0',
    pendingCount: countPendingEntries(db),
  };
}

export default function AutoEntryScreen() {
  const db = useDb();
  const router = useRouter();
  const allowTap = useTapGuard();
  const revision = useLedgerStore((s) => s.revision);
  const bumpRevision = useLedgerStore((s) => s.bumpRevision);
  const [status, setStatus] = useState<AutoEntryStatus>(() => readAutoEntryStatus());
  const [accessibilityEnabled, setAccessibilityEnabled] = useState(() => readAccessibilityEnabled());
  const [settingError, setSettingError] = useState('');

  const refreshStatus = useCallback(() => {
    setStatus(readAutoEntryStatus());
    setAccessibilityEnabled(readAccessibilityEnabled());
  }, []);

  useFocusEffect(useCallback(() => {
    bumpRevision();
    refreshStatus();
  }, [bumpRevision, refreshStatus]));

  const view = useMemo(() => loadAutoEntryView(db, revision), [db, revision]);

  const go = (href: Parameters<typeof router.navigate>[0], key: string) => {
    if (allowTap(key)) router.navigate(href);
  };

  const onToggle = (next: boolean) => {
    const value = next ? '1' : '0';
    try {
      setSetting(db, 'auto_entry_channel_notification', value);
      setSettingError('');
      bumpRevision();
    } catch (e) {
      setSettingError(errorMessage(e, '保存失败，请重试'));
    }
  };

  const onOpenSettings = () => {
    const opened = openNotificationListenerSettings();
    if (!opened) {
      Promise.resolve(Linking.openSettings()).catch(() => {});
    }
  };

  const onOpenAccessibility = () => {
    const opened = openAccessibilitySettings();
    if (!opened) {
      Promise.resolve(Linking.openSettings()).catch(() => {});
    }
  };

  const statusText = !status.supported ? '当前环境不支持通知监听' : status.enabled ? '已开启' : '未开启';

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <View style={styles.card}>
        <Text style={styles.cardTitle}>通知监听</Text>
        <View style={styles.row}>
          <Text style={styles.label}>通知使用权</Text>
          <Text style={[styles.value, status.enabled ? styles.valueOk : styles.valueOff]}>{statusText}</Text>
        </View>
        {status.supported && !status.enabled ? (
          <Pressable accessibilityRole="button" accessibilityLabel="去开启" style={styles.primaryBtn} onPress={onOpenSettings}>
            <Text style={styles.primaryText}>去开启通知使用权</Text>
          </Pressable>
        ) : null}
        <View style={styles.row}>
          <Text style={styles.label}>通知监听捕获</Text>
          <Switch accessibilityLabel="通知监听捕获开关" value={view.enabled} onValueChange={onToggle} />
        </View>
        {settingError ? <Text style={styles.error}>{settingError}</Text> : null}
        <Text style={styles.hint}>开启后自动识别微信支付、支付宝、银行 App 与常用消费类 App 的付款通知；解析与去重只在本机完成，不保存通知原文。</Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>无障碍读取</Text>
        <View style={styles.row}>
          <Text style={styles.label}>无障碍服务</Text>
          <Text style={[styles.value, accessibilityEnabled ? styles.valueOk : styles.valueOff]}>
            {accessibilityEnabled ? '无障碍已开启' : '无障碍未开启'}
          </Text>
        </View>
        {!accessibilityEnabled ? (
          <Pressable accessibilityRole="button" accessibilityLabel="去开启无障碍" style={styles.primaryBtn} onPress={onOpenAccessibility}>
            <Text style={styles.primaryText}>去开启无障碍服务</Text>
          </Pressable>
        ) : null}
        <Text style={styles.hint}>通知内容被隐藏或未弹出时，读取微信/支付宝支付与退款页面文本兜底；只在本机内存解析，不保存原文。</Text>
      </View>

      <View style={styles.card}>
        <Pressable accessibilityRole="button" accessibilityLabel="待确认" android_ripple={{ color: colors.border }} style={styles.linkRow} onPress={() => go('/pending', '/pending')}>
          <Text style={styles.label}>{`待确认${view.pendingCount > 0 ? `（${view.pendingCount}）` : ''}`}</Text>
          <Text style={styles.chevron}>›</Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="规则管理" android_ripple={{ color: colors.border }} style={styles.linkRow} onPress={() => go('/auto-rules', '/auto-rules')}>
          <Text style={styles.label}>规则管理</Text>
          <Text style={styles.chevron}>›</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: spacing.lg, gap: spacing.md },
  card: { backgroundColor: colors.card, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.md },
  cardTitle: { fontSize: 16, fontWeight: '600', color: colors.text },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  linkRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: spacing.xs },
  label: { fontSize: 15, color: colors.text },
  value: { fontSize: 14, fontWeight: '600' },
  valueOk: { color: colors.income },
  valueOff: { color: colors.warning },
  primaryBtn: { paddingVertical: spacing.md, borderRadius: radius.full, backgroundColor: colors.primary, alignItems: 'center' },
  primaryText: { fontSize: 14, fontWeight: '600', color: '#FFFFFF' },
  hint: { fontSize: 12, color: colors.textSecondary },
  error: { fontSize: 12, color: colors.danger },
  chevron: { fontSize: 20, color: colors.textSecondary },
});
