import { useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { CategoryIcon } from '@/components/CategoryIcon';
import { SegmentedControl } from '@/components/SegmentedControl';
import { useDb } from '@/db/DbProvider';
import { listAccounts } from '@/db/repositories/accounts';
import { deleteAutoImportRule, getAutoImportRule, updateAutoImportRule } from '@/db/repositories/autoImportRules';
import { getCategory, listCategories } from '@/db/repositories/categories';
import { sourceLabel } from '@/features/auto-entry/labels';
import { errorMessage } from '@/lib/errors';
import { useLedgerStore } from '@/stores/ledger';
import { colors, radius, spacing } from '@/theme/tokens';

type RuleKind = 'expense' | 'income';

const KIND_OPTIONS: { value: RuleKind; label: string }[] = [
  { value: 'expense', label: '支出' },
  { value: 'income', label: '收入' },
];

function first(v: string | string[] | undefined): string {
  return Array.isArray(v) ? v[0] ?? '' : v ?? '';
}

export default function AutoRuleEditScreen() {
  const db = useDb();
  const router = useRouter();
  const bumpRevision = useLedgerStore((s) => s.bumpRevision);
  const params = useLocalSearchParams<{ id?: string }>();
  const rawId = first(params.id);
  const [rule] = useState(() => (rawId ? getAutoImportRule(db, rawId) : null));
  const notFound = Boolean(rawId) && !rule;
  const [ignore, setIgnore] = useState(rule?.ignore ?? false);
  const [kind, setKind] = useState<RuleKind>(() => {
    if (rule?.categoryId) {
      const category = getCategory(db, rule.categoryId);
      if (category) return category.kind;
    }
    return 'expense';
  });
  const [categoryId, setCategoryId] = useState<string | null>(rule?.categoryId ?? null);
  const [accountId, setAccountId] = useState<string | null>(rule?.accountId ?? null);
  const [error, setError] = useState('');
  const savedRef = useRef(false);
  const deletedRef = useRef(false);

  if (notFound || !rule) {
    return (
      <View style={styles.center}>
        <Stack.Screen options={{ title: '编辑规则' }} />
        <Text style={styles.notFound}>规则不存在</Text>
        <Pressable accessibilityRole="button" style={styles.saveBtn} onPress={() => router.back()}>
          <Text style={styles.saveText}>返回</Text>
        </Pressable>
      </View>
    );
  }

  const accounts = listAccounts(db);
  const categories = listCategories(db, kind).filter((c) => !c.archived);

  const onChangeKind = (next: RuleKind) => {
    setKind(next);
    const current = categoryId ? getCategory(db, categoryId) : null;
    if (!current || current.kind !== next) setCategoryId(null);
    setError('');
  };

  const onSave = () => {
    if (savedRef.current) return;
    if (!ignore && !categoryId) {
      setError('请选择分类');
      return;
    }
    savedRef.current = true;
    try {
      updateAutoImportRule(db, rule.id, {
        categoryId: ignore ? null : categoryId,
        accountId: ignore ? null : accountId,
        ignore,
      });
      bumpRevision();
      router.back();
    } catch (e) {
      savedRef.current = false;
      setError(errorMessage(e));
    }
  };

  const onDelete = () => {
    if (deletedRef.current) return;
    Alert.alert('删除规则？', '删除后该商户会重新进入待确认', [
      { text: '取消', style: 'cancel' },
      {
        text: '删除',
        style: 'destructive',
        onPress: () => {
          if (deletedRef.current) return;
          deletedRef.current = true;
          try {
            deleteAutoImportRule(db, rule.id);
            bumpRevision();
            router.back();
          } catch (e) {
            deletedRef.current = false;
            Alert.alert('删除失败', errorMessage(e));
          }
        },
      },
    ]);
  };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Stack.Screen options={{ title: '编辑规则' }} />
      <View style={styles.card}>
        <Text style={styles.matchValue} numberOfLines={1}>{rule.matchValue}</Text>
        <Text style={styles.sub}>来源：{sourceLabel(rule.source)} · 命中 {rule.hitCount} 次</Text>
      </View>

      <View style={styles.switchRow}>
        <Text style={styles.label}>忽略该商户</Text>
        <Switch accessibilityLabel="忽略该商户" value={ignore} onValueChange={(next) => { setIgnore(next); setError(''); }} />
      </View>

      {ignore ? (
        <Text style={styles.hint}>开启后，该商户的同类通知将直接被忽略，不再进入待确认。</Text>
      ) : (
        <>
          <Text style={styles.label}>分类类型</Text>
          <SegmentedControl options={KIND_OPTIONS} value={kind} onChange={onChangeKind} />
          <Text style={styles.label}>分类</Text>
          <View style={styles.chipWrap}>
            {categories.map((c) => {
              const active = c.id === categoryId;
              return (
                <Pressable key={c.id} accessibilityRole="button" accessibilityLabel={`规则分类：${c.name}`} accessibilityState={{ selected: active }} style={[styles.chip, active && styles.chipActive]} onPress={() => { setCategoryId(c.id); setError(''); }}>
                  <CategoryIcon icon={c.icon} color={c.color} size={22} />
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>{c.name}</Text>
                </Pressable>
              );
            })}
          </View>
          <Text style={styles.label}>账户（可不选，使用来源默认账户）</Text>
          <View style={styles.chipWrap}>
            <Pressable accessibilityRole="button" accessibilityLabel="规则账户：默认" accessibilityState={{ selected: accountId === null }} style={[styles.chip, accountId === null && styles.chipActive]} onPress={() => { setAccountId(null); setError(''); }}>
              <Text style={[styles.chipText, accountId === null && styles.chipTextActive]}>默认账户</Text>
            </Pressable>
            {accounts.map((a) => {
              const active = a.id === accountId;
              return (
                <Pressable key={a.id} accessibilityRole="button" accessibilityLabel={`规则账户：${a.name}`} accessibilityState={{ selected: active }} style={[styles.chip, active && styles.chipActive]} onPress={() => { setAccountId(a.id); setError(''); }}>
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>{a.name}</Text>
                </Pressable>
              );
            })}
          </View>
        </>
      )}

      {error ? <Text style={styles.error}>{error}</Text> : null}
      <Pressable accessibilityRole="button" accessibilityLabel="保存规则" style={styles.saveBtn} onPress={onSave}>
        <Text style={styles.saveText}>保存</Text>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="删除规则" style={styles.deleteBtn} onPress={onDelete}>
        <Text style={styles.deleteText}>删除规则</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: spacing.lg, gap: spacing.sm, paddingBottom: spacing.xl },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.lg, backgroundColor: colors.bg, padding: spacing.xl },
  notFound: { fontSize: 15, color: colors.text },
  card: { backgroundColor: colors.card, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.xs },
  matchValue: { fontSize: 17, fontWeight: '600', color: colors.text },
  sub: { fontSize: 12, color: colors.textSecondary },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: spacing.xs },
  label: { fontSize: 13, color: colors.textSecondary, marginTop: spacing.md },
  hint: { fontSize: 12, color: colors.textSecondary },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: radius.full, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border },
  chipActive: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
  chipText: { fontSize: 13, color: colors.text },
  chipTextActive: { color: colors.primary, fontWeight: '600' },
  error: { fontSize: 12, color: colors.danger },
  saveBtn: { marginTop: spacing.lg, paddingVertical: spacing.md, paddingHorizontal: spacing.xl, borderRadius: radius.full, backgroundColor: colors.primary, alignItems: 'center' },
  saveText: { fontSize: 16, fontWeight: '600', color: '#FFFFFF' },
  deleteBtn: { marginTop: spacing.md, paddingVertical: spacing.md, alignItems: 'center' },
  deleteText: { fontSize: 14, color: colors.danger },
});
