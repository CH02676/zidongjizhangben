import { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useDb } from '@/db/DbProvider';
import { createAccount, getAccount, setAccountArchived, updateAccount } from '@/db/repositories/accounts';
import type { AccountType } from '@/db/types';
import { ACCOUNT_TYPES } from '@/features/accounts/meta';
import { formatCents, parseSignedYuanToCents } from '@/lib/money';
import { useLedgerStore } from '@/stores/ledger';
import { colors, radius, spacing } from '@/theme/tokens';

export default function AccountEditScreen() {
  const db = useDb();
  const router = useRouter();
  const bumpRevision = useLedgerStore((s) => s.bumpRevision);
  const { id } = useLocalSearchParams<{ id?: string }>();
  const [editing] = useState(() => (id ? getAccount(db, id) : null));

  const [name, setName] = useState(editing?.name ?? '');
  const [type, setType] = useState<AccountType>(editing?.type ?? 'cash');
  const [balanceText, setBalanceText] = useState(() => {
    if (!editing) return '';
    return editing.initialBalance < 0 ? `-${formatCents(-editing.initialBalance).replace(/,/g, '')}` : formatCents(editing.initialBalance).replace(/,/g, '');
  });
  const [error, setError] = useState('');

  function onSave() {
    if (!name.trim()) {
      setError('请输入账户名称');
      return;
    }
    const initialBalance = balanceText.trim() === '' ? 0 : parseSignedYuanToCents(balanceText);
    if (initialBalance === null) {
      setError('初始余额格式不正确');
      return;
    }
    if (editing) updateAccount(db, editing.id, { name, type, initialBalance });
    else createAccount(db, { name, type, initialBalance });
    bumpRevision();
    router.back();
  }

  function onArchive() {
    if (!editing) return;
    Alert.alert(editing.archived ? '恢复账户？' : '归档账户？', editing.archived ? '恢复后重新出现在账户列表和记账选择中' : '归档后不再出现在列表和记账选择中，历史流水保留', [
      { text: '取消', style: 'cancel' },
      {
        text: editing.archived ? '恢复' : '归档',
        style: editing.archived ? 'default' : 'destructive',
        onPress: () => {
          setAccountArchived(db, editing.id, !editing.archived);
          bumpRevision();
          router.back();
        },
      },
    ]);
  }

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Text style={styles.label}>账户名称</Text>
      <TextInput style={styles.input} value={name} onChangeText={setName} placeholder="例如：招商银行储蓄卡" placeholderTextColor={colors.textSecondary} maxLength={20} />

      <Text style={styles.label}>账户类型</Text>
      <View style={styles.chipWrap}>
        {ACCOUNT_TYPES.map((t) => {
          const active = t.type === type;
          return (
            <Pressable key={t.type} style={[styles.chip, active && styles.chipActive]} onPress={() => setType(t.type)}>
              <Text style={[styles.chipText, active && styles.chipTextActive]}>{t.icon} {t.label}</Text>
            </Pressable>
          );
        })}
      </View>

      <Text style={styles.label}>初始余额（元，可为负数）</Text>
      <TextInput style={styles.input} value={balanceText} onChangeText={setBalanceText} placeholder="0" placeholderTextColor={colors.textSecondary} keyboardType="numbers-and-punctuation" />

      {error ? <Text style={styles.error}>{error}</Text> : null}

      <Pressable accessibilityLabel="保存账户" style={styles.saveBtn} onPress={onSave}>
        <Text style={styles.saveText}>保存</Text>
      </Pressable>
      {editing ? (
        <Pressable accessibilityLabel="归档账户" style={styles.archiveBtn} onPress={onArchive}>
          <Text style={styles.archiveText}>{editing.archived ? '恢复账户' : '归档账户'}</Text>
        </Pressable>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: spacing.lg, gap: spacing.sm },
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
  archiveText: { fontSize: 14, color: colors.danger },
});
