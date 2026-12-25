import { useCallback, useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AmountText } from '@/components/AmountText';
import { CategoryIcon } from '@/components/CategoryIcon';
import { EmptyState } from '@/components/EmptyState';
import { useDb } from '@/db/DbProvider';
import { listAccountsWithBalances } from '@/db/repositories/accounts';
import type { AccountWithBalance, AppDb } from '@/db/types';
import { accountTypeLabel } from '@/features/accounts/meta';
import { useLedgerStore } from '@/stores/ledger';
import { useTapGuard } from '@/lib/useTapGuard';
import { colors, radius, spacing } from '@/theme/tokens';

/** 读取账户视图（含已归档）。revision 必须被函数体真实读取，供 React Compiler 推导缓存依赖。 */
export function loadAccountsView(db: AppDb, revision: number): AccountWithBalance[] {
  if (revision < 0) return [];
  return listAccountsWithBalances(db, { includeArchived: true });
}

export default function AccountsScreen() {
  const db = useDb();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const allowTap = useTapGuard();
  const go = (href: Parameters<typeof router.navigate>[0]) => {
    const key = typeof href === 'string' ? href : JSON.stringify(href);
    if (allowTap(key)) router.navigate(href);
  };
  const revision = useLedgerStore((s) => s.revision);
  const bumpRevision = useLedgerStore((s) => s.bumpRevision);
  useFocusEffect(useCallback(() => { bumpRevision(); }, [bumpRevision]));

  const allAccounts = useMemo(() => loadAccountsView(db, revision), [db, revision]);
  const accounts = allAccounts.filter((a) => !a.archived);
  const archivedAccounts = allAccounts.filter((a) => a.archived);

  const renderAccount = (account: AccountWithBalance, archived: boolean) => (
    <Pressable
      key={account.id}
      accessibilityRole="button"
      android_ripple={{ color: colors.border }}
      accessibilityLabel={archived ? `${account.name}（已归档）` : undefined}
      style={[styles.row, archived && styles.rowArchived]}
      onPress={() => go({ pathname: '/account-edit', params: { id: account.id } })}
    >
      <CategoryIcon icon={account.icon} color={account.color} />
      <View style={styles.mid}>
        <Text style={styles.name}>{account.name}</Text>
        <Text style={styles.sub}>{accountTypeLabel(account.type)}</Text>
      </View>
      <AmountText cents={account.balance} style={styles.balance} />
    </Pressable>
  );

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        {accounts.length === 0 && archivedAccounts.length === 0 ? (
          <EmptyState icon="🏦" title="还没有账户" hint="点击下方按钮添加一个账户" />
        ) : (
          <>
            {accounts.length > 0 ? <View style={styles.card}>{accounts.map((a) => renderAccount(a, false))}</View> : null}
            {archivedAccounts.length > 0 ? (
              <View style={styles.archivedSection}>
                <Text style={styles.sectionTitle}>已归档</Text>
                <View style={styles.card}>{archivedAccounts.map((a) => renderAccount(a, true))}</View>
              </View>
            ) : null}
          </>
        )}
      </ScrollView>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="新增账户"
        android_ripple={{ color: colors.border }}
        style={[styles.addBtn, { marginBottom: spacing.lg + insets.bottom }]}
        onPress={() => go('/account-edit')}
      >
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
  rowArchived: { opacity: 0.5 },
  mid: { flex: 1, gap: 2 },
  name: { fontSize: 15, color: colors.text, fontWeight: '500' },
  sub: { fontSize: 12, color: colors.textSecondary },
  balance: { fontSize: 15, fontWeight: '600', color: colors.text },
  archivedSection: { marginTop: spacing.lg },
  sectionTitle: { fontSize: 13, color: colors.textSecondary, marginBottom: spacing.sm },
  addBtn: { margin: spacing.lg, paddingVertical: spacing.md, borderRadius: radius.full, backgroundColor: colors.primary, alignItems: 'center' },
  addText: { fontSize: 15, fontWeight: '600', color: '#FFFFFF' },
});
