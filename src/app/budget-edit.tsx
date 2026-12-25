import { useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { CategoryIcon } from '@/components/CategoryIcon';
import { SegmentedControl } from '@/components/SegmentedControl';
import { useDb } from '@/db/DbProvider';
import { deleteBudget, getBudget, saveBudget } from '@/db/repositories/budgets';
import { listCategories } from '@/db/repositories/categories';
import { triggerBudgetAlerts } from '@/features/budget/trigger';
import { formatMonthTitle, monthKeyOf, toLocalIso } from '@/lib/date';
import { errorMessage } from '@/lib/errors';
import { formatCents, parseYuanToCents } from '@/lib/money';
import { useLedgerStore } from '@/stores/ledger';
import { colors, radius, spacing } from '@/theme/tokens';

type BudgetType = 'total' | 'category';

const TYPE_OPTIONS: { value: BudgetType; label: string }[] = [
  { value: 'total', label: '总预算' },
  { value: 'category', label: '分类预算' },
];

function first(v: string | string[] | undefined): string {
  return Array.isArray(v) ? v[0] ?? '' : v ?? '';
}

export default function BudgetEditScreen() {
  const db = useDb();
  const router = useRouter();
  const bumpRevision = useLedgerStore((s) => s.bumpRevision);
  const params = useLocalSearchParams<{ id?: string; month?: string }>();
  const rawId = first(params.id);
  const [editing] = useState(() => (rawId ? getBudget(db, rawId) : null));
  const notFound = Boolean(rawId) && !editing;
  const month = editing?.month ?? first(params.month) ?? monthKeyOf(toLocalIso(new Date()));
  const monthValue = /^\d{4}-\d{2}$/.test(month) ? month : monthKeyOf(toLocalIso(new Date()));

  const [type, setType] = useState<BudgetType>(editing && editing.categoryId !== null ? 'category' : 'total');
  const [categoryId, setCategoryId] = useState<string | null>(editing?.categoryId ?? null);
  const [amountText, setAmountText] = useState(() => (editing ? formatCents(editing.amount).replace(/,/g, '').replace(/\.00$/, '') : ''));
  const [error, setError] = useState('');
  const savedRef = useRef(false);
  const deleteRef = useRef(false);

  const categories = listCategories(db, 'expense').filter((c) => c.parentId === null && !c.archived);

  const onSave = () => {
    if (savedRef.current) return;
    const cents = parseYuanToCents(amountText);
    if (cents === null || cents <= 0) {
      setError('请输入大于 0 的金额');
      return;
    }
    if (type === 'category' && !categoryId) {
      setError('请选择分类');
      return;
    }
    savedRef.current = true;
    try {
      saveBudget(db, { month: monthValue, categoryId: type === 'category' ? categoryId : null, amount: cents });
      bumpRevision();
      void triggerBudgetAlerts(db, monthValue);
      router.back();
    } catch (e) {
      savedRef.current = false;
      setError(errorMessage(e));
    }
  };

  const onDelete = () => {
    if (!editing || deleteRef.current) return;
    Alert.alert('删除预算？', '删除后不再统计该预算', [
      { text: '取消', style: 'cancel' },
      {
        text: '删除',
        style: 'destructive',
        onPress: () => {
          if (deleteRef.current) return;
          deleteRef.current = true;
          try {
            deleteBudget(db, editing.id);
            bumpRevision();
            void triggerBudgetAlerts(db, monthValue);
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
        <Stack.Screen options={{ title: '预算' }} />
        <Text style={styles.notFound}>预算不存在</Text>
        <Pressable accessibilityRole="button" style={styles.saveBtn} onPress={() => router.back()}>
          <Text style={styles.saveText}>返回</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Stack.Screen options={{ title: editing ? '编辑预算' : '新增预算' }} />
      <Text style={styles.monthText}>预算月份：{formatMonthTitle(monthValue)}</Text>

      {!editing ? (
        <>
          <Text style={styles.label}>预算类型</Text>
          <SegmentedControl options={TYPE_OPTIONS} value={type} onChange={(next) => { setType(next); setError(''); }} />
        </>
      ) : null}

      {type === 'category' ? (
        <>
          <Text style={styles.label}>选择支出分类（一级分类，含其子分类）</Text>
          <View style={styles.chipWrap}>
            {categories.map((c) => {
              const active = c.id === categoryId;
              return (
                <Pressable
                  key={c.id}
                  accessibilityRole="button"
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
        </>
      ) : null}

      <Text style={styles.label}>预算金额（元）</Text>
      <TextInput
        accessibilityLabel="预算金额"
        style={styles.input}
        value={amountText}
        onChangeText={(t) => { setAmountText(t); setError(''); }}
        placeholder="0.00"
        placeholderTextColor={colors.textSecondary}
        keyboardType="decimal-pad"
      />

      {error ? <Text style={styles.error}>{error}</Text> : null}

      <Pressable accessibilityRole="button" accessibilityLabel="保存预算" style={styles.saveBtn} onPress={onSave}>
        <Text style={styles.saveText}>保存</Text>
      </Pressable>
      {editing ? (
        <Pressable accessibilityRole="button" accessibilityLabel="删除预算" style={styles.deleteBtn} onPress={onDelete}>
          <Text style={styles.deleteText}>删除预算</Text>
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
  monthText: { fontSize: 13, color: colors.textSecondary },
  label: { fontSize: 13, color: colors.textSecondary, marginTop: spacing.md },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: radius.full, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border },
  chipActive: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
  chipText: { fontSize: 13, color: colors.text },
  chipTextActive: { color: colors.primary, fontWeight: '600' },
  input: { backgroundColor: colors.card, borderRadius: radius.md, paddingHorizontal: spacing.md, paddingVertical: spacing.md, fontSize: 15, color: colors.text },
  error: { fontSize: 12, color: colors.danger },
  saveBtn: { marginTop: spacing.lg, paddingVertical: spacing.md, paddingHorizontal: spacing.xl, borderRadius: radius.full, backgroundColor: colors.primary, alignItems: 'center' },
  saveText: { fontSize: 16, fontWeight: '600', color: '#FFFFFF' },
  deleteBtn: { marginTop: spacing.md, paddingVertical: spacing.md, alignItems: 'center' },
  deleteText: { fontSize: 14, color: colors.danger },
});
