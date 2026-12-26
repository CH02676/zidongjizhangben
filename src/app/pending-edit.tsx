import { useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { CategoryIcon } from '@/components/CategoryIcon';
import { useDb } from '@/db/DbProvider';
import { listAccounts } from '@/db/repositories/accounts';
import { listCategories } from '@/db/repositories/categories';
import { getPendingEntry } from '@/db/repositories/pendingEntries';
import { confirmPendingEntry } from '@/features/auto-entry/actions';
import { getPendingDefaults } from '@/features/auto-entry/defaults';
import { formatPendingTime, pendingTypeLabel, sourceLabel } from '@/features/auto-entry/labels';
import { errorMessage } from '@/lib/errors';
import { tapFeedback } from '@/lib/haptics';
import { formatYuan } from '@/lib/money';
import { useLedgerStore } from '@/stores/ledger';
import { colors, radius, spacing } from '@/theme/tokens';

function first(v: string | string[] | undefined): string {
  return Array.isArray(v) ? v[0] ?? '' : v ?? '';
}

export default function PendingEditScreen() {
  const db = useDb();
  const router = useRouter();
  const bumpRevision = useLedgerStore((s) => s.bumpRevision);
  const params = useLocalSearchParams<{ id?: string }>();
  const rawId = first(params.id);
  const [pending] = useState(() => (rawId ? getPendingEntry(db, rawId) : null));
  const notFound = Boolean(rawId) && (!pending || pending.status !== 'pending');
  const defaults = useMemo(
    () => (pending ? getPendingDefaults(db, pending) : { categoryId: null, accountId: null, toAccountId: null }),
    [db, pending],
  );
  const [categoryId, setCategoryId] = useState<string | null>(defaults.categoryId);
  const [accountId, setAccountId] = useState<string | null>(defaults.accountId);
  const [toAccountId, setToAccountId] = useState<string | null>(defaults.toAccountId);
  const [error, setError] = useState('');
  const savedRef = useRef(false);

  if (notFound || !pending) {
    return (
      <View style={styles.center}>
        <Stack.Screen options={{ title: '确认账单' }} />
        <Text style={styles.notFound}>记录不存在或已处理</Text>
        <Pressable accessibilityRole="button" style={styles.saveBtn} onPress={() => router.back()}>
          <Text style={styles.saveText}>返回</Text>
        </Pressable>
      </View>
    );
  }

  const accounts = listAccounts(db);
  const isTransfer = pending.type === 'transfer';
  const categoryKind: 'expense' | 'income' = pending.type === 'income' ? 'income' : 'expense';
  const categories = isTransfer ? [] : listCategories(db, categoryKind).filter((c) => !c.archived);

  const onSave = () => {
    if (savedRef.current) return;
    if (isTransfer) {
      if (!accountId || !toAccountId) {
        setError('请选择转出和转入账户');
        return;
      }
      if (accountId === toAccountId) {
        setError('转出和转入账户不能相同');
        return;
      }
    } else {
      if (!categoryId) {
        setError('请选择分类');
        return;
      }
      if (!accountId) {
        setError('请选择账户');
        return;
      }
    }
    savedRef.current = true;
    const payload = isTransfer
      ? { categoryId: null, accountId, toAccountId }
      : { categoryId, accountId, toAccountId: null };
    try {
      confirmPendingEntry(db, pending.id, payload);
      bumpRevision();
      tapFeedback();
      router.back();
    } catch (e) {
      savedRef.current = false;
      setError(errorMessage(e));
    }
  };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <View style={styles.card}>
        <View style={styles.summaryRow}>
          <Text style={styles.merchant} numberOfLines={1}>{pending.merchant?.trim() || '未知商户'}</Text>
          <Text style={styles.amount}>{formatYuan(pending.amount)}</Text>
        </View>
        <Text style={styles.sub}>
          {sourceLabel(pending.source)} · {pendingTypeLabel(pending.type)} · {formatPendingTime(pending.occurredAt)}
        </Text>
      </View>

      {isTransfer ? (
        <>
          <Text style={styles.label}>转出账户</Text>
          <View style={styles.chipWrap}>
            {accounts.map((a) => {
              const active = a.id === accountId;
              return (
                <Pressable key={a.id} accessibilityRole="button" accessibilityLabel={`转出账户：${a.name}`} accessibilityState={{ selected: active }} style={[styles.chip, active && styles.chipActive]} onPress={() => { setAccountId(a.id); setError(''); }}>
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>{a.name}</Text>
                </Pressable>
              );
            })}
          </View>
          <Text style={styles.label}>转入账户</Text>
          <View style={styles.chipWrap}>
            {accounts.map((a) => {
              const active = a.id === toAccountId;
              return (
                <Pressable key={a.id} accessibilityRole="button" accessibilityLabel={`转入账户：${a.name}`} accessibilityState={{ selected: active }} style={[styles.chip, active && styles.chipActive]} onPress={() => { setToAccountId(a.id); setError(''); }}>
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>{a.name}</Text>
                </Pressable>
              );
            })}
          </View>
        </>
      ) : (
        <>
          <Text style={styles.label}>分类</Text>
          <View style={styles.chipWrap}>
            {categories.map((c) => {
              const active = c.id === categoryId;
              return (
                <Pressable key={c.id} accessibilityRole="button" accessibilityLabel={`分类：${c.name}`} accessibilityState={{ selected: active }} style={[styles.chip, active && styles.chipActive]} onPress={() => { setCategoryId(c.id); setError(''); }}>
                  <CategoryIcon icon={c.icon} color={c.color} size={22} />
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>{c.name}</Text>
                </Pressable>
              );
            })}
          </View>
          <Text style={styles.label}>账户</Text>
          <View style={styles.chipWrap}>
            {accounts.map((a) => {
              const active = a.id === accountId;
              return (
                <Pressable key={a.id} accessibilityRole="button" accessibilityLabel={`账户：${a.name}`} accessibilityState={{ selected: active }} style={[styles.chip, active && styles.chipActive]} onPress={() => { setAccountId(a.id); setError(''); }}>
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>{a.name}</Text>
                </Pressable>
              );
            })}
          </View>
        </>
      )}

      {error ? <Text style={styles.error}>{error}</Text> : null}
      <Pressable accessibilityRole="button" accessibilityLabel="确认并保存" style={styles.saveBtn} onPress={onSave}>
        <Text style={styles.saveText}>确认并保存</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: spacing.lg, gap: spacing.sm },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.lg, backgroundColor: colors.bg, padding: spacing.xl },
  notFound: { fontSize: 15, color: colors.text },
  card: { backgroundColor: colors.card, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.xs, marginBottom: spacing.sm },
  summaryRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  merchant: { flex: 1, fontSize: 17, fontWeight: '600', color: colors.text },
  amount: { fontSize: 17, fontWeight: '700', color: colors.text, fontVariant: ['tabular-nums'] },
  sub: { fontSize: 12, color: colors.textSecondary },
  label: { fontSize: 13, color: colors.textSecondary, marginTop: spacing.md },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: radius.full, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border },
  chipActive: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
  chipText: { fontSize: 13, color: colors.text },
  chipTextActive: { color: colors.primary, fontWeight: '600' },
  error: { fontSize: 12, color: colors.danger },
  saveBtn: { marginTop: spacing.lg, paddingVertical: spacing.md, paddingHorizontal: spacing.xl, borderRadius: radius.full, backgroundColor: colors.primary, alignItems: 'center' },
  saveText: { fontSize: 16, fontWeight: '600', color: '#FFFFFF' },
});
