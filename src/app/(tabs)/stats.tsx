import { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AmountText } from '@/components/AmountText';
import { CategoryIcon } from '@/components/CategoryIcon';
import { EmptyState } from '@/components/EmptyState';
import { SegmentedControl } from '@/components/SegmentedControl';
import { CategoryPieChart } from '@/components/charts/CategoryPieChart';
import { TrendBarChart } from '@/components/charts/TrendBarChart';
import { useDb } from '@/db/DbProvider';
import { getCategoryBreakdown, getDailyExpenseSeries, getMonthlyTrend, type CategoryStat } from '@/db/repositories/stats';
import { getMonthSummary } from '@/db/repositories/transactions';
import type { AppDb, CategoryKind } from '@/db/types';
import { toDailyBarData, toMonthlyBarData, toPieData, type BarDatum, type PieSlice } from '@/features/stats/chartData';
import { formatMonthTitle, monthKeyOf, monthRange, shiftMonth, shiftYear, toLocalIso, yearKeyOf, yearRange } from '@/lib/date';
import { formatYuan } from '@/lib/money';
import { useTapGuard } from '@/lib/useTapGuard';
import { useLedgerStore } from '@/stores/ledger';
import { colors, radius, spacing } from '@/theme/tokens';

export type StatsMode = 'month' | 'year';

export interface StatsView {
  summary: { income: number; expense: number; balance: number };
  barData: BarDatum[];
  slices: PieSlice[];
  breakdown: CategoryStat[];
  title: string;
  range: { startIso: string; endIso: string };
}

export const EMPTY_STATS_VIEW: StatsView = {
  summary: { income: 0, expense: 0, balance: 0 },
  barData: [],
  slices: [],
  breakdown: [],
  title: '',
  range: { startIso: '', endIso: '' },
};

/** 统计视图读取。revision 必须被函数体真实读取，供 React Compiler 推导缓存依赖。 */
export function loadStatsView(db: AppDb, mode: StatsMode, cursorKey: string, kind: CategoryKind, revision: number): StatsView {
  if (revision < 0) return EMPTY_STATS_VIEW;
  if (mode === 'month') {
    const range = monthRange(cursorKey);
    const summary = getMonthSummary(db, cursorKey);
    const breakdown = getCategoryBreakdown(db, range.startIso, range.endIso, kind);
    return {
      summary,
      barData: toDailyBarData(getDailyExpenseSeries(db, cursorKey)),
      slices: toPieData(breakdown),
      breakdown,
      title: formatMonthTitle(cursorKey),
      range,
    };
  }
  const year = cursorKey;
  const trend = getMonthlyTrend(db, year);
  const summary = trend.reduce(
    (acc, p) => ({ income: acc.income + p.income, expense: acc.expense + p.expense, balance: acc.balance + p.income - p.expense }),
    { income: 0, expense: 0, balance: 0 },
  );
  const range = yearRange(year);
  const breakdown = getCategoryBreakdown(db, range.startIso, range.endIso, kind);
  return {
    summary,
    barData: toMonthlyBarData(trend, 'expense'),
    slices: toPieData(breakdown),
    breakdown,
    title: `${year}年`,
    range,
  };
}

const MODE_OPTIONS: { value: StatsMode; label: string }[] = [
  { value: 'month', label: '月' },
  { value: 'year', label: '年' },
];
const KIND_OPTIONS: { value: CategoryKind; label: string }[] = [
  { value: 'expense', label: '支出' },
  { value: 'income', label: '收入' },
];

export default function StatsScreen() {
  const db = useDb();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const allowTap = useTapGuard();
  const revision = useLedgerStore((s) => s.revision);
  const bumpRevision = useLedgerStore((s) => s.bumpRevision);
  const [mode, setMode] = useState<StatsMode>('month');
  const [month, setMonth] = useState(() => monthKeyOf(toLocalIso(new Date())));
  const [year, setYear] = useState(() => yearKeyOf(toLocalIso(new Date())));
  const [kind, setKind] = useState<CategoryKind>('expense');
  useFocusEffect(useCallback(() => { bumpRevision(); }, [bumpRevision]));

  const view = useMemo(
    () => loadStatsView(db, mode, mode === 'month' ? month : year, kind, revision),
    [db, mode, month, year, kind, revision],
  );

  const shiftPeriod = (delta: number) => {
    if (mode === 'month') setMonth((m) => shiftMonth(m, delta));
    else setYear((y) => shiftYear(y, delta));
  };

  const openDetail = (stat: CategoryStat) => {
    const key = `/stats-detail:${view.range.startIso}:${view.range.endIso}:${stat.categoryId ?? 'none'}`;
    if (!allowTap(key)) return;
    router.navigate({
      pathname: '/stats-detail',
      params: {
        startIso: view.range.startIso,
        endIso: view.range.endIso,
        categoryId: stat.categoryId ?? '',
        name: stat.name,
      },
    });
  };

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={[styles.content, { paddingTop: insets.top + spacing.lg }]}>
        <Text style={styles.pageTitle}>统计</Text>

        <View style={styles.controls}>
          <SegmentedControl options={MODE_OPTIONS} value={mode} onChange={setMode} />
        </View>
        <View style={styles.periodRow}>
          <Pressable accessibilityRole="button" accessibilityLabel={mode === 'month' ? '上个月' : '上一年'} hitSlop={12} onPress={() => shiftPeriod(-1)}>
            <Text style={styles.arrow}>‹</Text>
          </Pressable>
          <Text style={styles.periodText}>{view.title}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel={mode === 'month' ? '下个月' : '下一年'} hitSlop={12} onPress={() => shiftPeriod(1)}>
            <Text style={styles.arrow}>›</Text>
          </Pressable>
        </View>

        <View style={styles.summaryCard}>
          <View style={styles.summaryItem}><Text style={styles.summaryLabel}>支出</Text><AmountText cents={view.summary.expense} style={styles.summaryExpense} /></View>
          <View style={styles.summaryItem}><Text style={styles.summaryLabel}>收入</Text><AmountText cents={view.summary.income} style={styles.summaryIncome} /></View>
          <View style={styles.summaryItem}><Text style={styles.summaryLabel}>结余</Text><AmountText cents={view.summary.balance} style={styles.summaryBalance} /></View>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>{mode === 'month' ? '每日支出趋势' : '每月支出趋势'}</Text>
          <TrendBarChart data={view.barData} color={colors.expense} />
        </View>

        <View style={styles.controls}>
          <SegmentedControl options={KIND_OPTIONS} value={kind} onChange={setKind} />
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>{kind === 'expense' ? '支出' : '收入'}分类占比</Text>
          {view.breakdown.length === 0 ? (
            <EmptyState icon="📊" title="还没有数据" hint="这个时间段还没有记账记录" />
          ) : (
            <>
              <View style={styles.chartWrap}>
                <CategoryPieChart slices={view.slices} />
              </View>
              {view.breakdown.map((stat) => (
                <Pressable
                  key={stat.categoryId ?? 'none'}
                  accessibilityRole="button"
                  accessibilityLabel={`${stat.name}，${stat.percent}%，${formatYuan(stat.amount)}`}
                  android_ripple={{ color: colors.border }}
                  style={styles.rankRow}
                  onPress={() => openDetail(stat)}
                >
                  <CategoryIcon icon={stat.icon} color={stat.color} size={34} />
                  <View style={styles.rankMid}>
                    <Text style={styles.rankName}>{stat.name}</Text>
                    <View style={styles.rankBarTrack}>
                      <View style={[styles.rankBarFill, { width: `${Math.max(2, stat.percent)}%`, backgroundColor: stat.color }]} />
                    </View>
                  </View>
                  <View style={styles.rankRight}>
                    <AmountText cents={stat.amount} style={styles.rankAmount} />
                    <Text style={styles.rankPercent}>{stat.percent}%</Text>
                  </View>
                </Pressable>
              ))}
            </>
          )}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xl, gap: spacing.md },
  pageTitle: { fontSize: 26, fontWeight: '700', color: colors.text },
  controls: { marginTop: spacing.xs },
  periodRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xl },
  arrow: { fontSize: 26, color: colors.text, lineHeight: 28 },
  periodText: { fontSize: 17, fontWeight: '600', color: colors.text },
  summaryCard: { flexDirection: 'row', backgroundColor: colors.card, borderRadius: radius.lg, paddingVertical: spacing.lg },
  summaryItem: { flex: 1, alignItems: 'center', gap: spacing.xs },
  summaryLabel: { fontSize: 12, color: colors.textSecondary },
  summaryExpense: { fontSize: 16, fontWeight: '700', color: colors.expense },
  summaryIncome: { fontSize: 16, fontWeight: '700', color: colors.income },
  summaryBalance: { fontSize: 16, fontWeight: '700', color: colors.primary },
  card: { backgroundColor: colors.card, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.sm },
  cardTitle: { fontSize: 14, fontWeight: '600', color: colors.text },
  chartWrap: { alignItems: 'center', paddingVertical: spacing.sm },
  rankRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm },
  rankMid: { flex: 1, gap: spacing.xs },
  rankName: { fontSize: 14, color: colors.text },
  rankBarTrack: { height: 4, borderRadius: 2, backgroundColor: colors.border, overflow: 'hidden' },
  rankBarFill: { height: 4, borderRadius: 2 },
  rankRight: { alignItems: 'flex-end' },
  rankAmount: { fontSize: 14, fontWeight: '600', color: colors.text },
  rankPercent: { fontSize: 11, color: colors.textSecondary },
});
