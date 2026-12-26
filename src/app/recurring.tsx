import { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { CategoryIcon } from '@/components/CategoryIcon';
import { EmptyState } from '@/components/EmptyState';
import { useDb } from '@/db/DbProvider';
import { listAccounts } from '@/db/repositories/accounts';
import { listCategories } from '@/db/repositories/categories';
import { listRecurringRules, setRecurringRuleEnabled } from '@/db/repositories/recurringRules';
import type { AppDb, RecurringRule } from '@/db/types';
import { pendingTypeLabel } from '@/features/auto-entry/labels';
import { formatRunAt } from '@/features/recurring/format';
import { frequencyLabel } from '@/features/recurring/schedule';
import { errorMessage } from '@/lib/errors';
import { formatYuan } from '@/lib/money';
import { useTapGuard } from '@/lib/useTapGuard';
import { useLedgerStore } from '@/stores/ledger';
import { colors, radius, spacing } from '@/theme/tokens';

export interface RecurringListItem {
  rule: RecurringRule;
  categoryName: string | null;
  categoryIcon: string | null;
  categoryColor: string | null;
  accountName: string;
  toAccountName: string | null;
}

export interface RecurringView {
  items: RecurringListItem[];
}

/** 周期账单列表读取。revision 必须被函数体真实读取，供 React Compiler 推导缓存依赖。 */
export function loadRecurringView(db: AppDb, revision: number): RecurringView {
  if (revision < 0) return { items: [] };
  const categories = listCategories(db);
  const accounts = listAccounts(db, { includeArchived: true });
  const items = listRecurringRules(db).map((rule) => {
    const category = rule.categoryId ? categories.find((c) => c.id === rule.categoryId) ?? null : null;
    const account = accounts.find((a) => a.id === rule.accountId);
    const toAccount = rule.toAccountId ? accounts.find((a) => a.id === rule.toAccountId) : undefined;
    return {
      rule,
      categoryName: category?.name ?? null,
      categoryIcon: category?.icon ?? null,
      categoryColor: category?.color ?? null,
      accountName: account?.name ?? '未知账户',
      toAccountName: toAccount?.name ?? null,
    };
  });
  return { items };
}

function titleOf(item: RecurringListItem): string {
  const note = item.rule.note?.trim();
  if (note) return note;
  if (item.rule.type === 'transfer') return `${item.accountName} → ${item.toAccountName ?? '未知账户'}`;
  return item.categoryName ?? '周期账单';
}

function amountColor(type: RecurringRule['type']): string {
  if (type === 'expense') return colors.expense;
  if (type === 'income') return colors.income;
  return colors.transfer;
}

function amountText(rule: RecurringRule): string {
  const yuan = formatYuan(rule.amount);
  if (rule.type === 'expense') return `-${yuan}`;
  if (rule.type === 'income') return `+${yuan}`;
  return yuan;
}

export default function RecurringScreen() {
  const db = useDb();
  const router = useRouter();
  const allowTap = useTapGuard();
  const revision = useLedgerStore((s) => s.revision);
  const bumpRevision = useLedgerStore((s) => s.bumpRevision);
  const [error, setError] = useState('');

  useFocusEffect(useCallback(() => { bumpRevision(); }, [bumpRevision]));
  const { items } = useMemo(() => loadRecurringView(db, revision), [db, revision]);

  const onToggle = (id: string, enabled: boolean) => {
    try {
      setRecurringRuleEnabled(db, id, enabled);
      setError('');
      bumpRevision();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const onAdd = () => {
    if (allowTap('/recurring-edit:new')) router.navigate('/recurring-edit');
  };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {items.length === 0 ? (
        <EmptyState icon="🔁" title="还没有周期账单" hint="房租、订阅等固定收支可以设成周期自动生成" />
      ) : (
        items.map((item) => {
          const title = titleOf(item);
          return (
            <View key={item.rule.id} style={styles.card}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`周期账单 ${title}`}
                style={styles.main}
                onPress={() => {
                  const key = `/recurring-edit:${item.rule.id}`;
                  if (allowTap(key)) router.navigate({ pathname: '/recurring-edit', params: { id: item.rule.id } });
                }}
              >
                {item.rule.type === 'transfer' ? (
                  <Text style={styles.transferIcon}>🔁</Text>
                ) : (
                  <CategoryIcon icon={item.categoryIcon ?? '🔁'} color={item.categoryColor ?? colors.primary} size={38} />
                )}
                <View style={styles.mid}>
                  <Text style={styles.title} numberOfLines={1}>{title}</Text>
                  <Text style={styles.sub} numberOfLines={1}>
                    {`${pendingTypeLabel(item.rule.type)} · ${frequencyLabel(item.rule.frequency)} · 下次 ${formatRunAt(item.rule.nextRunAt)}`}
                  </Text>
                  <Text style={styles.account} numberOfLines={1}>
                    {item.rule.type === 'transfer'
                      ? `${item.accountName} → ${item.toAccountName ?? '未知账户'}`
                      : item.accountName}
                  </Text>
                </View>
                <Text style={[styles.amount, { color: amountColor(item.rule.type) }]}>{amountText(item.rule)}</Text>
              </Pressable>
              <Switch
                accessibilityLabel={`周期账单开关 ${title}`}
                value={item.rule.enabled}
                onValueChange={(next) => onToggle(item.rule.id, next)}
              />
            </View>
          );
        })
      )}
      <Pressable accessibilityRole="button" accessibilityLabel="新增周期账单" style={styles.addBtn} onPress={onAdd}>
        <Text style={styles.addText}>新增周期账单</Text>
      </Pressable>
      <Text style={styles.hint}>每次打开应用会自动补生成已到期的流水；暂停规则后不再生成。</Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xl },
  card: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: colors.card, borderRadius: radius.lg, paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  main: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  transferIcon: { fontSize: 30, width: 38, textAlign: 'center' },
  mid: { flex: 1, gap: 2 },
  title: { fontSize: 15, fontWeight: '600', color: colors.text },
  sub: { fontSize: 12, color: colors.textSecondary },
  account: { fontSize: 12, color: colors.textSecondary },
  amount: { fontSize: 15, fontWeight: '700' },
  addBtn: { paddingVertical: spacing.md, borderRadius: radius.full, backgroundColor: colors.primary, alignItems: 'center' },
  addText: { fontSize: 15, fontWeight: '600', color: '#FFFFFF' },
  hint: { fontSize: 12, color: colors.textSecondary },
  error: { fontSize: 12, color: colors.danger },
});
