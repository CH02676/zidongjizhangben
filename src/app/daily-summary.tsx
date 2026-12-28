import { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { AmountText } from '@/components/AmountText';
import { CalendarPicker } from '@/components/CalendarPicker';
import { CategoryIcon } from '@/components/CategoryIcon';
import { EmptyState } from '@/components/EmptyState';
import { useDb } from '@/db/DbProvider';
import type { TransactionListItem } from '@/db/types';
import { loadDailySummary } from '@/features/daily-summary/summary';
import { dayKeyOf, formatDayTitle, shiftDay, toLocalIso } from '@/lib/date';
import { formatYuan } from '@/lib/money';
import { useLedgerStore } from '@/stores/ledger';
import { colors, radius, spacing } from '@/theme/tokens';

function rowTitle(item: TransactionListItem): string {
  if (item.categoryName) return item.categoryName;
  if (item.type === 'transfer') return `转账到${item.toAccountName ?? '账户'}`;
  return '未分类';
}

function rowSubtitle(item: TransactionListItem): string {
  return [item.accountName, item.merchant, item.note].filter(Boolean).join(' · ');
}

function amountColor(type: TransactionListItem['type']): string {
  if (type === 'expense') return colors.expense;
  if (type === 'income') return colors.income;
  return colors.transfer;
}

export default function DailySummaryScreen() {
  const db = useDb();
  const revision = useLedgerStore((s) => s.revision);
  const bumpRevision = useLedgerStore((s) => s.bumpRevision);
  const todayKey = dayKeyOf(toLocalIso(new Date()));
  const [dayKey, setDayKey] = useState(todayKey);
  const [dateOpen, setDateOpen] = useState(false);

  useFocusEffect(useCallback(() => { bumpRevision(); }, [bumpRevision]));

  const summary = useMemo(() => loadDailySummary(db, dayKey, revision), [db, dayKey, revision]);
  const isToday = dayKey === todayKey;
  const canGoNext = dayKey < todayKey;

  const goPrev = () => setDayKey((d) => shiftDay(d, -1));
  const goNext = () => {
    if (!canGoNext) return;
    setDayKey((d) => shiftDay(d, 1));
  };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <View style={styles.dateRow}>
        <Pressable accessibilityRole="button" accessibilityLabel="上一天" hitSlop={12} style={styles.arrowBtn} onPress={goPrev}>
          <Text style={styles.arrow}>‹</Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="选择日期" style={styles.dateBtn} onPress={() => setDateOpen(true)}>
          <Text style={styles.dateText}>{formatDayTitle(dayKey)}{isToday ? ' · 今天' : ''}</Text>
          <Text style={styles.dateYear}>{dayKey.slice(0, 4)}年</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="下一天"
          accessibilityState={{ disabled: !canGoNext }}
          hitSlop={12}
          style={styles.arrowBtn}
          onPress={goNext}
        >
          <Text style={[styles.arrow, !canGoNext && styles.arrowDisabled]}>›</Text>
        </Pressable>
      </View>
      {!isToday ? (
        <Pressable accessibilityRole="button" accessibilityLabel="回到今天" style={styles.todayBtn} onPress={() => setDayKey(todayKey)}>
          <Text style={styles.todayBtnText}>回到今天</Text>
        </Pressable>
      ) : null}
      <CalendarPicker
        visible={dateOpen}
        dayKey={dayKey}
        onSelect={(next) => { setDayKey(next); }}
        onClose={() => setDateOpen(false)}
      />

      <View style={styles.summaryCard}>
        <View accessible accessibilityLabel={`当日收入 ${formatYuan(summary.income)}`} style={styles.summaryItem}>
          <Text style={styles.summaryLabel}>当日收入</Text>
          <AmountText cents={summary.income} color={colors.income} style={styles.summaryValue} />
        </View>
        <View accessible accessibilityLabel={`当日支出 ${formatYuan(summary.expense)}`} style={styles.summaryItem}>
          <Text style={styles.summaryLabel}>当日支出</Text>
          <AmountText cents={summary.expense} color={colors.expense} style={styles.summaryValue} />
        </View>
        <View accessible accessibilityLabel={`日结余 ${formatYuan(summary.balance)}`} style={styles.summaryItem}>
          <Text style={styles.summaryLabel}>日结余</Text>
          <AmountText cents={summary.balance} color={summary.balance < 0 ? colors.expense : colors.primary} style={styles.summaryBalance} />
        </View>
      </View>

      {summary.transferCount > 0 ? (
        <Text style={styles.transferHint}>{`含转账 ${summary.transferCount} 笔 ${formatYuan(summary.transferAmount)}（不计入日结余）`}</Text>
      ) : null}

      <Text style={styles.sectionTitle}>{`当日流水 ${summary.items.length} 笔`}</Text>

      {summary.items.length === 0 ? (
        <EmptyState icon="📅" title="当天还没有记账" hint="换一天看看，或回首页记一笔" />
      ) : (
        <View style={styles.listCard}>
          {summary.items.map((item) => {
            const isTransfer = item.type === 'transfer';
            const signedCents = item.type === 'expense' ? -item.amount : item.amount;
            return (
              <View key={item.id} style={styles.row}>
                <Text style={styles.time}>{item.occurredAt.slice(11, 16)}</Text>
                <CategoryIcon
                  icon={item.categoryIcon ?? (isTransfer ? '🔄' : '📦')}
                  color={item.categoryColor ?? colors.transfer}
                  size={34}
                />
                <View style={styles.mid}>
                  <Text style={styles.title} numberOfLines={1}>{rowTitle(item)}</Text>
                  <Text style={styles.subtitle} numberOfLines={1}>{rowSubtitle(item)}</Text>
                </View>
                <AmountText
                  cents={signedCents}
                  signed={!isTransfer}
                  color={amountColor(item.type)}
                  style={styles.amount}
                />
              </View>
            );
          })}
        </View>
      )}
      <Text style={styles.hint}>只读汇总，不会修改流水；转账不计入当日收支与日结余。</Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xl },
  dateRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: colors.card, borderRadius: radius.lg, paddingHorizontal: spacing.sm, paddingVertical: spacing.sm },
  arrowBtn: { paddingHorizontal: spacing.md, paddingVertical: spacing.xs },
  arrow: { fontSize: 26, color: colors.text, lineHeight: 28 },
  arrowDisabled: { color: colors.border },
  dateBtn: { flex: 1, alignItems: 'center', paddingVertical: spacing.xs },
  dateText: { fontSize: 16, fontWeight: '600', color: colors.text },
  dateYear: { fontSize: 12, color: colors.textSecondary },
  todayBtn: { alignSelf: 'center', paddingHorizontal: spacing.lg, paddingVertical: spacing.xs, borderRadius: radius.full, backgroundColor: colors.primarySoft },
  todayBtnText: { fontSize: 13, fontWeight: '600', color: colors.primary },
  summaryCard: { flexDirection: 'row', backgroundColor: colors.card, borderRadius: radius.lg, paddingVertical: spacing.lg },
  summaryItem: { flex: 1, alignItems: 'center', gap: spacing.xs },
  summaryLabel: { fontSize: 12, color: colors.textSecondary },
  summaryValue: { fontSize: 16, fontWeight: '700' },
  summaryBalance: { fontSize: 18, fontWeight: '700' },
  transferHint: { fontSize: 12, color: colors.textSecondary, textAlign: 'center' },
  sectionTitle: { fontSize: 13, fontWeight: '600', color: colors.textSecondary },
  listCard: { backgroundColor: colors.card, borderRadius: radius.lg, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.md, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  time: { width: 40, fontSize: 12, color: colors.textSecondary, fontVariant: ['tabular-nums'] },
  mid: { flex: 1, gap: 2 },
  title: { fontSize: 15, fontWeight: '500', color: colors.text },
  subtitle: { fontSize: 12, color: colors.textSecondary },
  amount: { fontSize: 15, fontWeight: '600' },
  hint: { fontSize: 12, color: colors.textSecondary, textAlign: 'center' },
});
