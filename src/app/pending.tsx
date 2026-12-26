import { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { EmptyState } from '@/components/EmptyState';
import { useDb } from '@/db/DbProvider';
import { listPendingEntries } from '@/db/repositories/pendingEntries';
import type { AppDb, PendingEntry } from '@/db/types';
import { confirmPendingEntries, confirmPendingEntry, ignorePendingEntry } from '@/features/auto-entry/actions';
import { formatPendingTime, pendingTypeLabel, sourceLabel } from '@/features/auto-entry/labels';
import { errorMessage } from '@/lib/errors';
import { tapFeedback } from '@/lib/haptics';
import { formatYuan } from '@/lib/money';
import { useTapGuard } from '@/lib/useTapGuard';
import { useLedgerStore } from '@/stores/ledger';
import { colors, radius, spacing } from '@/theme/tokens';

export interface PendingView {
  items: PendingEntry[];
}

/** 待确认列表读取。revision 必须被函数体真实读取，供 React Compiler 推导缓存依赖。 */
export function loadPendingView(db: AppDb, revision: number): PendingView {
  if (revision < 0) return { items: [] };
  return { items: listPendingEntries(db, 'pending') };
}

function amountColor(type: PendingEntry['type']): string {
  if (type === 'expense') return colors.expense;
  if (type === 'income') return colors.income;
  return colors.transfer;
}

function amountText(entry: PendingEntry): string {
  const yuan = formatYuan(entry.amount);
  if (entry.type === 'expense') return `-${yuan}`;
  if (entry.type === 'income') return `+${yuan}`;
  return yuan;
}

function titleOf(entry: PendingEntry): string {
  return entry.merchant?.trim() || '未知商户';
}

export default function PendingScreen() {
  const db = useDb();
  const router = useRouter();
  const allowTap = useTapGuard();
  const revision = useLedgerStore((s) => s.revision);
  const bumpRevision = useLedgerStore((s) => s.bumpRevision);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  useFocusEffect(useCallback(() => { bumpRevision(); }, [bumpRevision]));

  const { items } = useMemo(() => loadPendingView(db, revision), [db, revision]);

  const onConfirm = (id: string) => {
    try {
      confirmPendingEntry(db, id);
      setError('');
      setMessage('');
      bumpRevision();
      tapFeedback();
    } catch (e) {
      setMessage('');
      setError(errorMessage(e));
    }
  };

  const onIgnore = (id: string) => {
    try {
      ignorePendingEntry(db, id);
      setError('');
      setMessage('');
      bumpRevision();
      tapFeedback();
    } catch (e) {
      setMessage('');
      setError(errorMessage(e));
    }
  };

  const onConfirmAll = () => {
    let result: { confirmed: number; failed: number } | null = null;
    try {
      result = confirmPendingEntries(db);
    } catch (e) {
      setMessage('');
      setError(errorMessage(e));
      return;
    }
    if (!result) return;
    setError('');
    if (result.confirmed > 0) tapFeedback();
    setMessage(result.failed > 0 ? `已确认 ${result.confirmed} 笔，${result.failed} 笔需手动处理` : `已确认 ${result.confirmed} 笔`);
    bumpRevision();
  };

  const onEdit = (entry: PendingEntry) => {
    const key = `/pending-edit:${entry.id}`;
    if (allowTap(key)) router.navigate({ pathname: '/pending-edit', params: { id: entry.id } });
  };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {message ? <Text style={styles.message}>{message}</Text> : null}
      {items.length === 0 ? (
        <EmptyState icon="📥" title="没有待确认的账单" hint="自动捕获的新商户会先出现在这里" />
      ) : (
        <>
          <View style={styles.toolbar}>
            <Text style={styles.count}>共 {items.length} 笔待确认</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="全部确认" style={styles.confirmAllBtn} onPress={onConfirmAll}>
              <Text style={styles.confirmAllText}>全部确认</Text>
            </Pressable>
          </View>
          {items.map((entry) => {
            const title = titleOf(entry);
            return (
              <View key={entry.id} style={styles.card}>
                <View style={styles.cardHeader}>
                  <Text style={styles.title} numberOfLines={1}>{title}</Text>
                  <Text style={[styles.amount, { color: amountColor(entry.type) }]}>{amountText(entry)}</Text>
                </View>
                <Text style={styles.sub}>
                  {sourceLabel(entry.source)} · {pendingTypeLabel(entry.type)} · {formatPendingTime(entry.occurredAt)}
                </Text>
                <View style={styles.actions}>
                  <Pressable accessibilityRole="button" accessibilityLabel={`忽略 ${title}`} style={[styles.actionBtn, styles.actionGhost]} onPress={() => onIgnore(entry.id)}>
                    <Text style={styles.actionGhostText}>忽略</Text>
                  </Pressable>
                  <Pressable accessibilityRole="button" accessibilityLabel={`修改 ${title}`} style={[styles.actionBtn, styles.actionGhost]} onPress={() => onEdit(entry)}>
                    <Text style={styles.actionGhostText}>修改</Text>
                  </Pressable>
                  <Pressable accessibilityRole="button" accessibilityLabel={`确认 ${title}`} style={[styles.actionBtn, styles.actionPrimary]} onPress={() => onConfirm(entry.id)}>
                    <Text style={styles.actionPrimaryText}>确认</Text>
                  </Pressable>
                </View>
              </View>
            );
          })}
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xl },
  error: { fontSize: 13, color: colors.danger },
  message: { fontSize: 13, color: colors.primary },
  toolbar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  count: { fontSize: 13, color: colors.textSecondary },
  confirmAllBtn: { paddingHorizontal: spacing.md, paddingVertical: spacing.xs, borderRadius: radius.full, backgroundColor: colors.primary },
  confirmAllText: { fontSize: 13, fontWeight: '600', color: '#FFFFFF' },
  card: { backgroundColor: colors.card, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.sm },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  title: { flex: 1, fontSize: 16, fontWeight: '600', color: colors.text },
  amount: { fontSize: 16, fontWeight: '700', fontVariant: ['tabular-nums'] },
  sub: { fontSize: 12, color: colors.textSecondary },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm, marginTop: spacing.xs },
  actionBtn: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderRadius: radius.full },
  actionGhost: { backgroundColor: colors.bg },
  actionGhostText: { fontSize: 13, color: colors.text },
  actionPrimary: { backgroundColor: colors.primary },
  actionPrimaryText: { fontSize: 13, fontWeight: '600', color: '#FFFFFF' },
});
