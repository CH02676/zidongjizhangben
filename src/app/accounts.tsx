import { useCallback } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { AmountText } from '@/components/AmountText';
import { CategoryIcon } from '@/components/CategoryIcon';
import { EmptyState } from '@/components/EmptyState';
import { useDb } from '@/db/DbProvider';
import { listAccountsWithBalances } from '@/db/repositories/accounts';
import { accountTypeLabel } from '@/features/accounts/meta';
import { useLedgerStore } from '@/stores/ledger';
import { colors, radius, spacing } from '@/theme/tokens';

export default function AccountsScreen() {
  const db = useDb();
  const router = useRouter();
  const revision = useLedgerStore((s) => s.revision);
  const bumpRevision = useLedgerStore((s) => s.bumpRevision);
  useFocusEffect(useCallback(() => { bumpRevision(); }, [bumpRevision]));

  const accounts = listAccountsWithBalances(db);
  void revision;

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        {accounts.length === 0 ? (
          <EmptyState icon="🏦" title="还没有账户" hint="点击下方按钮添加一个账户" />
        ) : (
          <View style={styles.card}>
            {accounts.map((account) => (
              <Pressable key={account.id} style={styles.row} onPress={() => router.push({ pathname: '/account-edit', params: { id: account.id } })}>
                <CategoryIcon icon={account.icon} color={account.color} />
                <View style={styles.mid}>
                  <Text style={styles.name}>{account.name}</Text>
                  <Text style={styles.sub}>{accountTypeLabel(account.type)}</Text>
                </View>
                <AmountText cents={account.balance} style={styles.balance} />
              </Pressable>
            ))}
          </View>
        )}
      </ScrollView>
      <Pressable accessibilityLabel="新增账户" style={styles.addBtn} onPress={() => router.push('/account-edit')}>
        <Text style={styles.addText}>+ 新增账户</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: spacing.lg },
  card: { backgroundColor: colors.card, borderRadius: radius.lg, paddingHorizontal: spacing.lg },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.md },
  mid: { flex: 1, gap: 2 },
  name: { fontSize: 15, color: colors.text, fontWeight: '500' },
  sub: { fontSize: 12, color: colors.textSecondary },
  balance: { fontSize: 15, fontWeight: '600', color: colors.text },
  addBtn: { margin: spacing.lg, paddingVertical: spacing.md, borderRadius: radius.full, backgroundColor: colors.primary, alignItems: 'center' },
  addText: { fontSize: 15, fontWeight: '600', color: '#FFFFFF' },
});
