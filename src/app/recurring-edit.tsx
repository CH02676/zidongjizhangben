import { useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { CalendarPicker } from '@/components/CalendarPicker';
import { CategoryIcon } from '@/components/CategoryIcon';
import { SegmentedControl } from '@/components/SegmentedControl';
import { useDb } from '@/db/DbProvider';
import { listAccounts } from '@/db/repositories/accounts';
import { listCategories } from '@/db/repositories/categories';
import {
  createRecurringRule, deleteRecurringRule, getRecurringRule, updateRecurringRule,
} from '@/db/repositories/recurringRules';
import type { RecurringFrequency, TransactionType } from '@/db/types';
import { formatRunAt } from '@/features/recurring/format';
import { RECURRING_FREQUENCY_OPTIONS, frequencyLabel } from '@/features/recurring/schedule';
import { runDueRecurring } from '@/features/recurring/run';
import { dayKeyOf, formatDateButton, setDatePart, toLocalIso } from '@/lib/date';
import { errorMessage } from '@/lib/errors';
import { formatCents, parseYuanToCents } from '@/lib/money';
import { useLedgerStore } from '@/stores/ledger';
import { colors, radius, spacing } from '@/theme/tokens';

const TYPE_OPTIONS: { value: TransactionType; label: string }[] = [
  { value: 'expense', label: '支出' },
  { value: 'income', label: '收入' },
  { value: 'transfer', label: '转账' },
];

function first(v: string | string[] | undefined): string {
  return Array.isArray(v) ? v[0] ?? '' : v ?? '';
}

function defaultNextRunAt(): string {
  return `${dayKeyOf(toLocalIso(new Date()))}T09:00:00`;
}

export default function RecurringEditScreen() {
  const db = useDb();
  const router = useRouter();
  const bumpRevision = useLedgerStore((s) => s.bumpRevision);
  const params = useLocalSearchParams<{ id?: string }>();
  const rawId = first(params.id);
  const [editing] = useState(() => (rawId ? getRecurringRule(db, rawId) : null));
  const notFound = Boolean(rawId) && !editing;

  const [type, setType] = useState<TransactionType>(editing?.type ?? 'expense');
  const [amountText, setAmountText] = useState(() => (editing ? formatCents(editing.amount).replace(/,/g, '').replace(/\.00$/, '') : ''));
  const [frequency, setFrequency] = useState<RecurringFrequency>(editing?.frequency ?? 'monthly');
  const [nextRunAt, setNextRunAt] = useState(() => editing?.nextRunAt ?? defaultNextRunAt());
  const [categoryId, setCategoryId] = useState<string | null>(editing?.categoryId ?? null);
  const [accountId, setAccountId] = useState<string | null>(() => editing?.accountId ?? listAccounts(db)[0]?.id ?? null);
  const [toAccountId, setToAccountId] = useState<string | null>(editing?.toAccountId ?? null);
  const [note, setNote] = useState(editing?.note ?? '');
  const [error, setError] = useState('');
  const [dateOpen, setDateOpen] = useState(false);
  const savedRef = useRef(false);
  const deleteRef = useRef(false);

  const accounts = listAccounts(db);
  const isTransfer = type === 'transfer';
  const categories = isTransfer ? [] : listCategories(db, type === 'income' ? 'income' : 'expense').filter((c) => !c.archived);

  const onChangeType = (next: TransactionType) => {
    setType(next);
    setCategoryId(null);
    setError('');
  };

  const onSave = () => {
    if (savedRef.current) return;
    const cents = parseYuanToCents(amountText);
    if (cents === null || cents <= 0) {
      setError('请输入大于 0 的金额');
      return;
    }
    savedRef.current = true;
    const input = {
      type,
      amount: cents,
      categoryId: isTransfer ? null : categoryId,
      accountId: accountId ?? '',
      toAccountId: isTransfer ? toAccountId : null,
      note: note.trim() ? note.trim() : null,
      frequency,
      nextRunAt,
    };
    try {
      if (editing) updateRecurringRule(db, editing.id, input);
      else createRecurringRule(db, input);
      runDueRecurring(db);
      bumpRevision();
      router.back();
    } catch (e) {
      savedRef.current = false;
      setError(errorMessage(e));
    }
  };

  const onDelete = () => {
    if (!editing || deleteRef.current) return;
    Alert.alert('删除周期账单？', '删除后不再自动生成流水，已生成的流水保留', [
      { text: '取消', style: 'cancel' },
      {
        text: '删除',
        style: 'destructive',
        onPress: () => {
          if (deleteRef.current) return;
          deleteRef.current = true;
          try {
            deleteRecurringRule(db, editing.id);
            bumpRevision();
            router.back();
          } catch (e) {
            deleteRef.current = false;
            Alert.alert('删除失败', errorMessage(e));
          }
        },
      },
    ]);
  };

  if (notFound) {
    return (
      <View style={styles.center}>
        <Stack.Screen options={{ title: '周期账单' }} />
        <Text style={styles.notFound}>周期账单不存在</Text>
        <Pressable accessibilityRole="button" style={styles.saveBtn} onPress={() => router.back()}>
          <Text style={styles.saveText}>返回</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: editing ? '编辑周期账单' : '新增周期账单' }} />

      <SegmentedControl options={TYPE_OPTIONS} value={type} onChange={onChangeType} />

      <Text style={styles.label}>金额（元）</Text>
      <TextInput
        accessibilityLabel="周期金额"
        style={styles.input}
        value={amountText}
        onChangeText={(t) => { setAmountText(t); setError(''); }}
        placeholder="0.00"
        placeholderTextColor={colors.textSecondary}
        keyboardType="decimal-pad"
      />

      <Text style={styles.label}>周期频率</Text>
      <View style={styles.chipWrap}>
        {RECURRING_FREQUENCY_OPTIONS.map((option) => {
          const active = option.value === frequency;
          return (
            <Pressable
              key={option.value}
              accessibilityRole="button"
              accessibilityLabel={`周期 ${option.label}`}
              accessibilityState={{ selected: active }}
              style={[styles.chip, active && styles.chipActive]}
              onPress={() => { setFrequency(option.value); setError(''); }}
            >
              <Text style={[styles.chipText, active && styles.chipTextActive]}>{option.label}</Text>
            </Pressable>
          );
        })}
      </View>

      <Text style={styles.label}>下次生成日期</Text>
      <Pressable accessibilityRole="button" accessibilityLabel="选择下次生成日期" style={styles.dateBtn} onPress={() => setDateOpen(true)}>
        <Text style={styles.dateText}>{formatDateButton(nextRunAt)} {nextRunAt.slice(11, 16)}</Text>
      </Pressable>
      <CalendarPicker
        visible={dateOpen}
        dayKey={dayKeyOf(nextRunAt)}
        onSelect={(dayKey) => { setNextRunAt(setDatePart(nextRunAt, dayKey)); setError(''); }}
        onClose={() => setDateOpen(false)}
      />

      {isTransfer ? (
        <>
          <Text style={styles.label}>转出账户</Text>
          <View style={styles.chipWrap}>
            {accounts.map((a) => {
              const active = a.id === accountId;
              return (
                <Pressable
                  key={a.id}
                  accessibilityRole="button"
                  accessibilityLabel={`转出账户：${a.name}`}
                  accessibilityState={{ selected: active }}
                  style={[styles.chip, active && styles.chipActive]}
                  onPress={() => { setAccountId(a.id); setError(''); }}
                >
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>{a.icon} {a.name}</Text>
                </Pressable>
              );
            })}
          </View>
          <Text style={styles.label}>转入账户</Text>
          <View style={styles.chipWrap}>
            {accounts.map((a) => {
              const active = a.id === toAccountId;
              return (
                <Pressable
                  key={a.id}
                  accessibilityRole="button"
                  accessibilityLabel={`转入账户：${a.name}`}
                  accessibilityState={{ selected: active }}
                  style={[styles.chip, active && styles.chipActive]}
                  onPress={() => { setToAccountId(a.id); setError(''); }}
                >
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>{a.icon} {a.name}</Text>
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
                <Pressable
                  key={c.id}
                  accessibilityRole="button"
                  accessibilityLabel={`分类：${c.name}`}
                  accessibilityState={{ selected: active }}
                  style={[styles.chip, active && styles.chipActive]}
                  onPress={() => { setCategoryId(c.id); setError(''); }}
                >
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
                <Pressable
                  key={a.id}
                  accessibilityRole="button"
                  accessibilityLabel={`账户：${a.name}`}
                  accessibilityState={{ selected: active }}
                  style={[styles.chip, active && styles.chipActive]}
                  onPress={() => { setAccountId(a.id); setError(''); }}
                >
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>{a.icon} {a.name}</Text>
                </Pressable>
              );
            })}
          </View>
        </>
      )}

      <Text style={styles.label}>备注（可选）</Text>
      <TextInput
        accessibilityLabel="周期备注"
        style={styles.input}
        value={note}
        onChangeText={(t) => { setNote(t); setError(''); }}
        placeholder="例如：房租"
        placeholderTextColor={colors.textSecondary}
        maxLength={40}
      />

      <Text style={styles.hint}>
        {`${frequencyLabel(frequency)}自动生成一笔流水；下次生成时间：${formatRunAt(nextRunAt)}。每次打开应用时会补生成已到期的流水。`}
      </Text>
      {error ? <Text style={styles.error}>{error}</Text> : null}

      <Pressable accessibilityRole="button" accessibilityLabel="保存周期账单" style={styles.saveBtn} onPress={onSave}>
        <Text style={styles.saveText}>保存</Text>
      </Pressable>
      {editing ? (
        <Pressable accessibilityRole="button" accessibilityLabel="删除周期账单" style={styles.deleteBtn} onPress={onDelete}>
          <Text style={styles.deleteText}>删除周期账单</Text>
        </Pressable>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: spacing.lg, gap: spacing.sm },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.lg, backgroundColor: colors.bg, padding: spacing.xl },
  notFound: { fontSize: 15, color: colors.text },
  label: { fontSize: 13, color: colors.textSecondary, marginTop: spacing.md },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: radius.full, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border },
  chipActive: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
  chipText: { fontSize: 13, color: colors.text },
  chipTextActive: { color: colors.primary, fontWeight: '600' },
  input: { backgroundColor: colors.card, borderRadius: radius.md, paddingHorizontal: spacing.md, paddingVertical: spacing.md, fontSize: 15, color: colors.text },
  dateBtn: { backgroundColor: colors.card, borderRadius: radius.md, paddingHorizontal: spacing.md, paddingVertical: spacing.md },
  dateText: { fontSize: 15, color: colors.text },
  hint: { fontSize: 12, color: colors.textSecondary, marginTop: spacing.xs },
  error: { fontSize: 12, color: colors.danger },
  saveBtn: { marginTop: spacing.lg, paddingVertical: spacing.md, paddingHorizontal: spacing.xl, borderRadius: radius.full, backgroundColor: colors.primary, alignItems: 'center' },
  saveText: { fontSize: 15, fontWeight: '600', color: '#FFFFFF' },
  deleteBtn: { marginTop: spacing.sm, paddingVertical: spacing.md, alignItems: 'center' },
  deleteText: { fontSize: 14, color: colors.danger },
});
