import { useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useDb } from '@/db/DbProvider';
import { createAccount, getAccount, setAccountArchived, updateAccount } from '@/db/repositories/accounts';
import type { AccountType } from '@/db/types';
import { ACCOUNT_TYPES, ACCOUNT_TYPE_VALUES } from '@/features/accounts/meta';
import { errorMessage } from '@/lib/errors';
import { formatCents, parseSignedYuanToCents } from '@/lib/money';
import { useLedgerStore } from '@/stores/ledger';
import { colors, radius, spacing } from '@/theme/tokens';

export default function AccountEditScreen() {
  const db = useDb();
  const router = useRouter();
  const bumpRevision = useLedgerStore((s) => s.bumpRevision);
  const { id, type: typeParam } = useLocalSearchParams<{ id?: string | string[]; type?: string | string[] }>();
  const rawId = Array.isArray(id) ? id[0] : id;
  const rawType = Array.isArray(typeParam) ? typeParam[0] : typeParam;
  const [editing] = useState(() => (rawId ? getAccount(db, rawId) : null));
  const notFound = Boolean(rawId) && !editing;

  const [name, setName] = useState(editing?.name ?? '');
  const [type, setType] = useState<AccountType>(() => {
    if (editing) return editing.type;
    return rawType && (ACCOUNT_TYPE_VALUES as string[]).includes(rawType) ? (rawType as AccountType) : 'cash';
  });
  const [balanceText, setBalanceText] = useState(() => (editing ? formatCents(editing.initialBalance).replace(/,/g, '') : ''));
  const [error, setError] = useState('');
  const savedRef = useRef(false);
  const archiveDoneRef = useRef(false);

  const title = rawId ? '编辑账户' : '新增账户';

  function onChangeName(text: string) {
    setName(text);
    if (error) setError('');
  }

  function onChangeBalance(text: string) {
    setBalanceText(text);
    if (error) setError('');
  }

  function onSave() {
    if (savedRef.current) return;
    if (!name.trim()) {
      setError('请输入账户名称');
      return;
    }
    const initialBalance = balanceText.trim() === '' ? 0 : parseSignedYuanToCents(balanceText);
    if (initialBalance === null) {
      setError('初始余额格式不正确');
      return;
    }
    savedRef.current = true;
    try {
      if (editing) updateAccount(db, editing.id, { name, type, initialBalance });
      else createAccount(db, { name, type, initialBalance });
      bumpRevision();
      router.back();
    } catch (err) {
      savedRef.current = false;
      setError(errorMessage(err, '保存失败，请重试'));
    }
  }

  function onArchive() {
    if (!editing) return;
    Alert.alert(editing.archived ? '恢复账户？' : '归档账户？', editing.archived ? '恢复后重新出现在账户列表和记账选择中' : '归档后不再出现在列表和记账选择中，历史流水保留', [
      { text: '取消', style: 'cancel' },
      {
        text: editing.archived ? '恢复' : '归档',
        style: editing.archived ? 'default' : 'destructive',
        onPress: () => {
          if (archiveDoneRef.current) return;
          archiveDoneRef.current = true;
          try {
            setAccountArchived(db, editing.id, !editing.archived);
            bumpRevision();
            router.back();
          } catch (err) {
            archiveDoneRef.current = false;
            setError(errorMessage(err, '操作失败，请稍后重试'));
          }
        },
      },
    ]);
  }

  if (notFound) {
    return (
      <View style={styles.screen}>
        <Stack.Screen options={{ title }} />
        <Text style={styles.notFound}>账户不存在</Text>
      </View>
    );
  }

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Stack.Screen options={{ title }} />
      <Text style={styles.label}>账户名称</Text>
      <TextInput style={styles.input} value={name} onChangeText={onChangeName} placeholder="例如：招商银行储蓄卡" placeholderTextColor={colors.textSecondary} maxLength={20} />

      <Text style={styles.label}>账户类型</Text>
      <View style={styles.chipWrap}>
        {ACCOUNT_TYPES.map((t) => {
          const active = t.type === type;
          return (
            <Pressable
              key={t.type}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              style={[styles.chip, active && styles.chipActive]}
              onPress={() => setType(t.type)}
            >
              <Text style={[styles.chipText, active && styles.chipTextActive]}>{t.icon} {t.label}</Text>
            </Pressable>
          );
        })}
      </View>

      <Text style={styles.label}>初始余额（元，可为负数）</Text>
      <TextInput style={styles.input} value={balanceText} onChangeText={onChangeBalance} placeholder="0" placeholderTextColor={colors.textSecondary} keyboardType="numbers-and-punctuation" />

      {error ? <Text style={styles.error}>{error}</Text> : null}

      <Pressable accessibilityRole="button" accessibilityLabel="保存账户" style={styles.saveBtn} onPress={onSave}>
        <Text style={styles.saveText}>保存</Text>
      </Pressable>
      {editing ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={editing.archived ? '恢复账户' : '归档账户'}
          style={styles.archiveBtn}
          onPress={onArchive}
        >
          <Text style={[styles.archiveText, editing.archived ? styles.restoreText : styles.archiveDangerText]}>
            {editing.archived ? '恢复账户' : '归档账户'}
          </Text>
        </Pressable>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: spacing.lg, gap: spacing.sm },
  notFound: { padding: spacing.xl, fontSize: 14, color: colors.textSecondary, textAlign: 'center' },
  label: { fontSize: 13, color: colors.textSecondary, marginTop: spacing.md },
  input: { backgroundColor: colors.card, borderRadius: radius.md, paddingHorizontal: spacing.md, paddingVertical: spacing.md, fontSize: 15, color: colors.text },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: radius.full, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border },
  chipActive: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
  chipText: { fontSize: 13, color: colors.text },
  chipTextActive: { color: colors.primary, fontWeight: '600' },
  error: { fontSize: 12, color: colors.danger },
  saveBtn: { marginTop: spacing.xl, paddingVertical: spacing.md, borderRadius: radius.full, backgroundColor: colors.primary, alignItems: 'center' },
  saveText: { fontSize: 16, fontWeight: '600', color: '#FFFFFF' },
  archiveBtn: { marginTop: spacing.md, paddingVertical: spacing.md, alignItems: 'center' },
  archiveText: { fontSize: 14 },
  archiveDangerText: { color: colors.danger },
  restoreText: { color: colors.primary },
});
