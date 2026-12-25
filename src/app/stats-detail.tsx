import { useMemo } from 'react';
import { SectionList, StyleSheet, Text, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { EmptyState } from '@/components/EmptyState';
import { TransactionRow } from '@/components/TransactionRow';
import { useDb } from '@/db/DbProvider';
import { listCategoryTransactions } from '@/db/repositories/stats';
import type { TransactionListItem } from '@/db/types';
import { groupTransactionsByDay, type DayGroup } from '@/features/transactions/groupByDay';
import { formatDayTitle } from '@/lib/date';
import { formatYuan } from '@/lib/money';
import { colors, spacing } from '@/theme/tokens';

type Section = DayGroup & { data: TransactionListItem[] };

function first(v: string | string[] | undefined): string {
  return Array.isArray(v) ? v[0] ?? '' : v ?? '';
}

export default function StatsDetailScreen() {
  const db = useDb();
  const router = useRouter();
  const params = useLocalSearchParams<{ startIso?: string; endIso?: string; categoryId?: string; name?: string }>();
  const startIso = first(params.startIso);
  const endIso = first(params.endIso);
  const categoryId = first(params.categoryId);
  const name = first(params.name) || '分类明细';

  const items = useMemo(
    () => (categoryId && startIso && endIso ? listCategoryTransactions(db, startIso, endIso, categoryId) : []),
    [db, categoryId, startIso, endIso],
  );
  const sections = useMemo<Section[]>(
    () => groupTransactionsByDay(items).map((g) => ({ ...g, data: g.items })),
    [items],
  );
  const total = items.reduce((sum, item) => sum + item.amount, 0);

  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: name }} />
      <View style={styles.summary}>
        <Text style={styles.summaryText}>{`共 ${items.length} 笔`}</Text>
        <Text style={styles.summaryTotal}>{`合计 ${formatYuan(total)}`}</Text>
      </View>
      <SectionList<TransactionListItem, Section>
        sections={sections}
        keyExtractor={(item) => item.id}
        contentContainerStyle={sections.length === 0 ? styles.empty : styles.list}
        ListEmptyComponent={<EmptyState icon="🧾" title="没有相关记录" />}
        renderSectionHeader={({ section }) => (
          <View style={styles.dayHeader}>
            <Text style={styles.dayTitle}>{formatDayTitle(section.day)}</Text>
            <Text style={styles.dayTotal}>{formatYuan(section.expense + section.income)}</Text>
          </View>
        )}
        renderItem={({ item }) => (
          <TransactionRow item={item} onPress={() => router.navigate({ pathname: '/entry', params: { id: item.id } })} />
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  summary: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingVertical: spacing.md, backgroundColor: colors.card, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  summaryText: { fontSize: 13, color: colors.textSecondary },
  summaryTotal: { fontSize: 14, fontWeight: '600', color: colors.text, fontVariant: ['tabular-nums'] },
  list: { paddingBottom: spacing.xl },
  empty: { flexGrow: 1, justifyContent: 'center' },
  dayHeader: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingTop: spacing.md, paddingBottom: spacing.xs, backgroundColor: colors.bg },
  dayTitle: { fontSize: 13, color: colors.textSecondary },
  dayTotal: { fontSize: 12, color: colors.textSecondary },
});
