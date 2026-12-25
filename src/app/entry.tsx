import { useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AmountText } from '@/components/AmountText';
import { CalendarPicker } from '@/components/CalendarPicker';
import { CategoryIcon } from '@/components/CategoryIcon';
import { EmptyState } from '@/components/EmptyState';
import { NumericKeypad } from '@/components/NumericKeypad';
import { SegmentedControl } from '@/components/SegmentedControl';
import { useDb } from '@/db/DbProvider';
import { listAccounts } from '@/db/repositories/accounts';
import { listCategories } from '@/db/repositories/categories';
import { createTransaction, deleteTransaction, getTransaction, updateTransaction } from '@/db/repositories/transactions';
import type { TransactionType } from '@/db/types';
import { buildCategoryTree } from '@/features/categories/tree';
import { applyKeypadKey, keypadTextToCents, type KeypadKey } from '@/features/transactions/keypad';
import { validateTransactionDraft, type FieldErrors } from '@/features/transactions/validation';
import { formatDateButton, setDatePart, toLocalIso } from '@/lib/date';
import { useLedgerStore } from '@/stores/ledger';
import { colors, radius, spacing } from '@/theme/tokens';

const TYPE_OPTIONS: { value: TransactionType; label: string }[] = [
  { value: 'expense', label: '支出' },
  { value: 'income', label: '收入' },
  { value: 'transfer', label: '转账' },
];

export default function EntryScreen() {
  const db = useDb();
  const router = useRouter();
  const bumpRevision = useLedgerStore((s) => s.bumpRevision);
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const rawId = Array.isArray(id) ? id[0] : id;
  const [editing] = useState(() => (rawId ? getTransaction(db, rawId) : null));

  const [type, setType] = useState<TransactionType>(editing?.type ?? 'expense');
  const [amountText, setAmountText] = useState(() => {
    if (!editing) return '';
    const yuan = Math.floor(editing.amount / 100);
    const fen = editing.amount % 100;
    return fen === 0 ? String(yuan) : `${yuan}.${String(fen).padStart(2, '0')}`;
  });
  const [categoryId, setCategoryId] = useState<string | null>(editing?.categoryId ?? null);
  const [accountId, setAccountId] = useState<string | null>(() => editing?.accountId ?? listAccounts(db)[0]?.id ?? null);
  const [toAccountId, setToAccountId] = useState<string | null>(editing?.toAccountId ?? null);
  const [occurredAt, setOccurredAt] = useState(() => editing?.occurredAt ?? toLocalIso(new Date()));
  const [note, setNote] = useState(editing?.note ?? '');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [dateOpen, setDateOpen] = useState(false);
  const savedRef = useRef(false);

  const accounts = listAccounts(db);
  const tree = type === 'transfer' ? [] : buildCategoryTree(listCategories(db, type).filter((c) => !c.archived));
  const selectedParent = tree.find((p) => p.id === categoryId || p.children.some((c) => c.id === categoryId)) ?? null;
  const amountCents = keypadTextToCents(amountText);

  function onKey(key: KeypadKey) {
    setAmountText((t) => applyKeypadKey(t, key));
    setErrors((e) => ({ ...e, amount: undefined }));
  }

  function onChangeType(next: TransactionType) {
    setType(next);
    setCategoryId(null);
    setErrors({});
  }

  function onSelectCategory(nextId: string) {
    setCategoryId(nextId);
    setErrors((e) => ({ ...e, categoryId: undefined }));
  }

  function onSave() {
    if (savedRef.current) return;
    const category = type === 'transfer' ? null : categoryId;
    const to = type === 'transfer' ? toAccountId : null;
    const draft = { type, amount: amountCents, categoryId: category, accountId, toAccountId: to, occurredAt, note };
    const nextErrors = validateTransactionDraft(draft);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;
    const input = {
      type,
      amount: amountCents as number,
      categoryId: category,
      accountId: accountId as string,
      toAccountId: to,
      occurredAt,
      note: note.trim() ? note.trim() : null,
    };
    savedRef.current = true;
    try {
      if (editing) updateTransaction(db, editing.id, input);
      else createTransaction(db, input);
      bumpRevision();
      router.back();
    } catch (err) {
      savedRef.current = false;
      throw err;
    }
  }

  function onDelete() {
    if (!editing) return;
    Alert.alert('删除这笔记录？', '删除后无法恢复', [
      { text: '取消', style: 'cancel' },
      {
        text: '删除',
        style: 'destructive',
        onPress: () => {
          deleteTransaction(db, editing.id);
          bumpRevision();
          router.back();
        },
      },
    ]);
  }

  return (
    <View style={styles.screen}>
      <View style={[styles.topBar, { paddingTop: insets.top + spacing.sm }]}>
        <Pressable accessibilityLabel="关闭" hitSlop={12} onPress={() => router.back()}>
          <Text style={styles.topAction}>取消</Text>
        </Pressable>
        <Text style={styles.topTitle}>{editing ? '编辑记录' : '记一笔'}</Text>
        {editing ? (
          <Pressable accessibilityLabel="删除记录" hitSlop={12} onPress={onDelete}>
            <Text style={[styles.topAction, styles.topDanger]}>删除</Text>
          </Pressable>
        ) : (
          <View style={styles.deleteSpacer} />
        )}
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
        <View style={styles.segmentWrap}>
          <SegmentedControl options={TYPE_OPTIONS} value={type} onChange={onChangeType} />
        </View>

        <View style={styles.amountBox}>
          <Text style={styles.amountLabel}>{type === 'transfer' ? '转账金额' : type === 'expense' ? '支出金额' : '收入金额'}</Text>
          <AmountText cents={amountCents ?? 0} style={styles.amountValue} />
          {errors.amount ? <Text style={styles.error}>{errors.amount}</Text> : null}
        </View>

        {type !== 'transfer' ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>分类</Text>
            {tree.length === 0 ? (
              <EmptyState icon="🏷️" title="暂无分类" />
            ) : (
              <View style={styles.grid}>
                {tree.map((parent) => {
                  const active = parent.id === categoryId || parent.children.some((c) => c.id === categoryId);
                  return (
                    <Pressable key={parent.id} style={styles.catItem} onPress={() => onSelectCategory(parent.id)}>
                      <View style={[styles.iconRing, active && styles.iconRingActive]}>
                        <CategoryIcon icon={parent.icon} color={parent.color} size={44} />
                      </View>
                      <Text style={[styles.catName, active && styles.catNameActive]}>{parent.name}</Text>
                    </Pressable>
                  );
                })}
              </View>
            )}
            {selectedParent && selectedParent.children.length > 0 ? (
              <View style={styles.chipWrap}>
                {selectedParent.children.filter((c) => !c.archived).map((child) => {
                  const active = child.id === categoryId;
                  return (
                    <Pressable key={child.id} style={[styles.chip, active && styles.chipActive]} onPress={() => onSelectCategory(child.id)}>
                      <Text style={[styles.chipText, active && styles.chipTextActive]}>{child.name}</Text>
                    </Pressable>
                  );
                })}
              </View>
            ) : null}
            {errors.categoryId ? <Text style={styles.error}>{errors.categoryId}</Text> : null}
          </View>
        ) : null}

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>{type === 'transfer' ? '转出账户' : '账户'}</Text>
          <View style={styles.chipWrap}>
            {accounts.map((account) => {
              const active = account.id === accountId;
              return (
                <Pressable key={account.id} style={[styles.chip, active && styles.chipActive]} onPress={() => { setAccountId(account.id); setErrors((e) => ({ ...e, accountId: undefined, toAccountId: undefined })); }}>
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>{account.icon} {account.name}</Text>
                </Pressable>
              );
            })}
          </View>
          {errors.accountId ? <Text style={styles.error}>{errors.accountId}</Text> : null}
          {type === 'transfer' ? (
            <>
              <Text style={[styles.sectionTitle, styles.sectionGap]}>转入账户</Text>
              <View style={styles.chipWrap}>
                {accounts.map((account) => {
                  const active = account.id === toAccountId;
                  return (
                    <Pressable key={account.id} style={[styles.chip, active && styles.chipActive]} onPress={() => { setToAccountId(account.id); setErrors((e) => ({ ...e, toAccountId: undefined })); }}>
                      <Text style={[styles.chipText, active && styles.chipTextActive]}>{account.icon} {account.name}</Text>
                    </Pressable>
                  );
                })}
              </View>
              {errors.toAccountId ? <Text style={styles.error}>{errors.toAccountId}</Text> : null}
            </>
          ) : null}
        </View>

        <View style={styles.section}>
          <Pressable style={styles.dateRow} onPress={() => setDateOpen(true)}>
            <Text style={styles.sectionTitle}>日期</Text>
            <Text style={styles.dateValue}>{formatDateButton(occurredAt)} ›</Text>
          </Pressable>
          <TextInput
            style={styles.noteInput}
            placeholder="添加备注…"
            placeholderTextColor={colors.textSecondary}
            value={note}
            onChangeText={setNote}
            maxLength={100}
          />
        </View>
      </ScrollView>

      <View style={[styles.bottom, { paddingBottom: insets.bottom }]}>
        <NumericKeypad onKey={onKey} />
        <Pressable accessibilityLabel="保存" style={styles.saveBtn} onPress={onSave}>
          <Text style={styles.saveText}>保存</Text>
        </Pressable>
      </View>

      <CalendarPicker
        visible={dateOpen}
        dayKey={occurredAt.slice(0, 10)}
        onSelect={(dayKey) => setOccurredAt((iso) => setDatePart(iso, dayKey))}
        onClose={() => setDateOpen(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingTop: 48, paddingBottom: spacing.md },
  topAction: { fontSize: 15, color: colors.textSecondary },
  topDanger: { color: colors.danger },
  deleteSpacer: { minWidth: 30 },
  topTitle: { fontSize: 17, fontWeight: '600', color: colors.text },
  scroll: { flex: 1 },
  scrollContent: { paddingHorizontal: spacing.lg, paddingBottom: spacing.lg },
  segmentWrap: { marginBottom: spacing.md },
  amountBox: { backgroundColor: colors.card, borderRadius: radius.lg, padding: spacing.lg, alignItems: 'center', gap: spacing.xs },
  amountLabel: { fontSize: 12, color: colors.textSecondary },
  amountValue: { fontSize: 34, fontWeight: '700', color: colors.text },
  section: { marginTop: spacing.lg },
  sectionTitle: { fontSize: 13, color: colors.textSecondary, marginBottom: spacing.sm },
  sectionGap: { marginTop: spacing.lg },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  catItem: { width: '25%', alignItems: 'center', paddingVertical: spacing.sm, gap: spacing.xs },
  iconRing: { padding: 3, borderRadius: 28, borderWidth: 2, borderColor: 'transparent' },
  iconRingActive: { borderColor: colors.primary },
  catName: { fontSize: 12, color: colors.text },
  catNameActive: { color: colors.primary, fontWeight: '600' },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.xs },
  chip: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: radius.full, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border },
  chipActive: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
  chipText: { fontSize: 13, color: colors.text },
  chipTextActive: { color: colors.primary, fontWeight: '600' },
  error: { fontSize: 12, color: colors.danger, marginTop: spacing.xs },
  dateRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: colors.card, borderRadius: radius.md, paddingHorizontal: spacing.md, paddingVertical: spacing.md, marginBottom: spacing.sm },
  dateValue: { fontSize: 14, color: colors.primary },
  noteInput: { backgroundColor: colors.card, borderRadius: radius.md, paddingHorizontal: spacing.md, paddingVertical: spacing.md, fontSize: 14, color: colors.text },
  bottom: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border, backgroundColor: colors.card },
  saveBtn: { margin: spacing.md, paddingVertical: spacing.md, borderRadius: radius.full, backgroundColor: colors.primary, alignItems: 'center' },
  saveText: { fontSize: 16, fontWeight: '600', color: '#FFFFFF' },
});
