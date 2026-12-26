import { useCallback, useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useDb } from '@/db/DbProvider';
import {
  clearPrivacyData, loadPrivacySummary, revokeAutoEntryConsent, type ClearPrivacyScope,
} from '@/features/privacy/privacyCenter';
import { revokeLegalConsent } from '@/features/legal/consent';
import { errorMessage } from '@/lib/errors';
import { useTapGuard } from '@/lib/useTapGuard';
import { useLedgerStore } from '@/stores/ledger';
import { colors, radius, spacing } from '@/theme/tokens';

const CLEAR_ACTIONS: { scope: ClearPrivacyScope; label: string; confirmText: string }[] = [
  { scope: 'transactions', label: '清空流水', confirmText: '将删除全部流水记录；账户、分类与规则保留。' },
  { scope: 'pending', label: '清空待确认', confirmText: '将删除全部待确认记录；已确认的流水保留。' },
  { scope: 'autoRules', label: '清空自动记账规则', confirmText: '将删除全部自动记账规则；之后捕获的账单会重新进入待确认。' },
  { scope: 'all', label: '清空全部数据', confirmText: '将删除全部流水、待确认、规则、预算、周期账单、账户、分类与设置，并恢复默认账户与分类；协议同意也会清除，此操作无法撤销。' },
];

export default function PrivacyScreen() {
  const db = useDb();
  const router = useRouter();
  const allowTap = useTapGuard();
  const revision = useLedgerStore((s) => s.revision);
  const bumpRevision = useLedgerStore((s) => s.bumpRevision);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const summary = useMemo(() => loadPrivacySummary(db, revision), [db, revision]);

  useFocusEffect(useCallback(() => {
    bumpRevision();
  }, [bumpRevision]));

  const go = (href: Parameters<typeof router.navigate>[0], key: string) => {
    if (allowTap(key)) router.navigate(href);
  };

  const runClear = (scope: ClearPrivacyScope, label: string) => {
    try {
      clearPrivacyData(db, scope);
      bumpRevision();
      setError('');
      setMessage(`已执行：${label}`);
    } catch (e) {
      setMessage('');
      setError(errorMessage(e, '清空失败，请重试'));
    }
  };

  const confirmClear = (scope: ClearPrivacyScope, label: string, confirmText: string) => {
    Alert.alert(`${label}？`, confirmText, [
      { text: '取消', style: 'cancel' },
      { text: '清空', style: 'destructive', onPress: () => runClear(scope, label) },
    ]);
  };

  const confirmRevokeAutoEntry = () => {
    Alert.alert('撤回自动记账同意？', '将关闭通知监听与无障碍通道，不再自动记账；已记录的流水、待确认与规则保留。', [
      { text: '取消', style: 'cancel' },
      {
        text: '撤回并关闭',
        style: 'destructive',
        onPress: () => {
          try {
            revokeAutoEntryConsent(db);
            bumpRevision();
            setError('');
            setMessage('已撤回自动记账同意：通知监听与无障碍通道已关闭');
          } catch (e) {
            setMessage('');
            setError(errorMessage(e, '撤回失败，请重试'));
          }
        },
      },
    ]);
  };

  const confirmRevokeConsent = () => {
    Alert.alert('撤回协议同意？', '撤回后将返回协议同意页，需要重新同意才能继续使用。', [
      { text: '取消', style: 'cancel' },
      {
        text: '撤回',
        style: 'destructive',
        onPress: () => {
          try {
            revokeLegalConsent(db);
            bumpRevision();
            setError('');
            setMessage('已撤回协议同意');
          } catch (e) {
            setMessage('');
            setError(errorMessage(e, '撤回失败，请重试'));
          }
        },
      },
    ]);
  };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <View style={styles.card}>
        <Text style={styles.cardTitle}>隐私承诺</Text>
        <Text style={styles.desc}>
          数据只保存在本机 SQLite 数据库，应用不联网（release 不申请 INTERNET 权限）、不保存通知原文、界面原文与截图、不写原文日志。
          微信截屏识别仅在本机由 ML Kit 中文 OCR 离线完成，截屏在内存识别后立即回收。
        </Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>已采集数据</Text>
        <View style={styles.row}><Text style={styles.label}>流水</Text><Text style={styles.value}>{summary.transactions} 条</Text></View>
        <View style={styles.row}><Text style={styles.label}>待确认</Text><Text style={styles.value}>{summary.pendingEntries} 条</Text></View>
        <View style={styles.row}><Text style={styles.label}>自动记账规则</Text><Text style={styles.value}>{summary.autoImportRules} 条</Text></View>
        <View style={styles.row}><Text style={styles.label}>预算</Text><Text style={styles.value}>{summary.budgets} 条</Text></View>
        <View style={styles.row}><Text style={styles.label}>周期账单规则</Text><Text style={styles.value}>{summary.recurringRules} 条</Text></View>
        <View style={styles.row}><Text style={styles.label}>账户</Text><Text style={styles.value}>{summary.accounts} 个</Text></View>
        <View style={styles.row}><Text style={styles.label}>分类</Text><Text style={styles.value}>{summary.categories} 个</Text></View>
        <View style={styles.row}><Text style={styles.label}>设置项</Text><Text style={styles.value}>{summary.settings} 项</Text></View>
        <View style={styles.row}>
          <Text style={styles.label}>协议同意</Text>
          <Text style={styles.value}>{summary.consentVersion ? `已同意（${summary.consentVersion}）` : '未同意'}</Text>
        </View>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>自动记账同意</Text>
        <View style={styles.row}><Text style={styles.label}>通知监听通道</Text><Text style={styles.value}>{summary.notificationChannel ? '已开启' : '已关闭'}</Text></View>
        <View style={styles.row}><Text style={styles.label}>无障碍通道</Text><Text style={styles.value}>{summary.accessibilityChannel ? '已开启' : '已关闭'}</Text></View>
        <Text style={styles.hint}>撤回后会关闭通知监听与无障碍通道，不再自动记账；可在「自动记账」页重新开启。</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="撤回自动记账同意" style={styles.warnBtn} onPress={confirmRevokeAutoEntry}>
          <Text style={styles.warnText}>撤回自动记账同意</Text>
        </Pressable>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>清空数据</Text>
        <Text style={styles.hint}>清空操作不可撤销，必要时请先在「导出与备份」导出完整备份。</Text>
        {CLEAR_ACTIONS.map((action) => (
          <Pressable
            key={action.scope}
            accessibilityRole="button"
            accessibilityLabel={action.label}
            style={styles.dangerBtn}
            onPress={() => confirmClear(action.scope, action.label, action.confirmText)}
          >
            <Text style={styles.dangerText}>{action.label}</Text>
          </Pressable>
        ))}
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>个人数据与协议</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="导出个人数据副本" style={styles.linkRow} onPress={() => go('/export', '/export')}>
          <Text style={styles.linkText}>导出个人数据副本（CSV / 完整备份）</Text>
          <Text style={styles.chevron}>›</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="查看隐私政策"
          style={styles.linkRow}
          onPress={() => go({ pathname: '/legal', params: { doc: 'privacy' } }, 'legal-privacy')}
        >
          <Text style={styles.linkText}>隐私政策</Text>
          <Text style={styles.chevron}>›</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="查看用户协议"
          style={styles.linkRow}
          onPress={() => go({ pathname: '/legal', params: { doc: 'terms' } }, 'legal-terms')}
        >
          <Text style={styles.linkText}>用户协议</Text>
          <Text style={styles.chevron}>›</Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="撤回协议同意" style={styles.linkRow} onPress={confirmRevokeConsent}>
          <Text style={[styles.linkText, styles.dangerLink]}>撤回协议同意</Text>
          <Text style={styles.chevron}>›</Text>
        </Pressable>
      </View>

      {message ? <Text accessibilityRole="alert" style={styles.message}>{message}</Text> : null}
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xl * 2 },
  card: { backgroundColor: colors.card, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.xs },
  cardTitle: { fontSize: 15, fontWeight: '600', color: colors.text, marginBottom: spacing.xs },
  desc: { fontSize: 13, lineHeight: 21, color: colors.textSecondary },
  hint: { fontSize: 12, lineHeight: 18, color: colors.textSecondary, marginTop: spacing.xs },
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: spacing.sm },
  label: { fontSize: 14, color: colors.text },
  value: { fontSize: 14, color: colors.textSecondary },
  warnBtn: { marginTop: spacing.sm, paddingVertical: spacing.md, borderRadius: radius.full, backgroundColor: '#FFF4E5', alignItems: 'center' },
  warnText: { fontSize: 14, fontWeight: '600', color: colors.warning },
  dangerBtn: { marginTop: spacing.sm, paddingVertical: spacing.md, borderRadius: radius.full, backgroundColor: '#FDECEC', alignItems: 'center' },
  dangerText: { fontSize: 14, fontWeight: '600', color: colors.danger },
  linkRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: spacing.md },
  linkText: { flex: 1, fontSize: 14, color: colors.text },
  dangerLink: { color: colors.danger },
  chevron: { fontSize: 18, color: colors.textSecondary },
  message: { fontSize: 13, color: colors.income, textAlign: 'center' },
  error: { fontSize: 13, color: colors.danger, textAlign: 'center' },
});
