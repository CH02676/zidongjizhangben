import { useCallback, useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { EmptyState } from '@/components/EmptyState';
import { useDb } from '@/db/DbProvider';
import { listAccounts } from '@/db/repositories/accounts';
import { listAutoImportRules } from '@/db/repositories/autoImportRules';
import { listCategories } from '@/db/repositories/categories';
import type { AppDb, AutoImportRule } from '@/db/types';
import { sourceLabel } from '@/features/auto-entry/labels';
import { useTapGuard } from '@/lib/useTapGuard';
import { useLedgerStore } from '@/stores/ledger';
import { colors, radius, spacing } from '@/theme/tokens';

export interface AutoRuleListItem {
  rule: AutoImportRule;
  categoryName: string | null;
  accountName: string | null;
}

export interface AutoRulesView {
  items: AutoRuleListItem[];
}

/** 规则列表读取。revision 必须被函数体真实读取，供 React Compiler 推导缓存依赖。 */
export function loadAutoRulesView(db: AppDb, revision: number): AutoRulesView {
  if (revision < 0) return { items: [] };
  const categories = listCategories(db);
  const accounts = listAccounts(db, { includeArchived: true });
  const items = listAutoImportRules(db).map((rule) => ({
    rule,
    categoryName: rule.categoryId ? categories.find((c) => c.id === rule.categoryId)?.name ?? null : null,
    accountName: rule.accountId ? accounts.find((a) => a.id === rule.accountId)?.name ?? null : null,
  }));
  return { items };
}

function ruleSummary(item: AutoRuleListItem): string {
  if (item.rule.ignore) return '直接忽略';
  const category = item.categoryName ?? '默认分类';
  const account = item.accountName ?? '默认账户';
  return `${category} · ${account}`;
}

export default function AutoRulesScreen() {
  const db = useDb();
  const router = useRouter();
  const allowTap = useTapGuard();
  const revision = useLedgerStore((s) => s.revision);
  const bumpRevision = useLedgerStore((s) => s.bumpRevision);

  useFocusEffect(useCallback(() => { bumpRevision(); }, [bumpRevision]));
  const { items } = useMemo(() => loadAutoRulesView(db, revision), [db, revision]);

  if (items.length === 0) {
    return (
      <View style={styles.emptyWrap}>
        <EmptyState icon="🧠" title="还没有规则" hint="在待确认里确认或忽略一笔后会自动生成规则" />
      </View>
    );
  }

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      {items.map((item) => (
        <Pressable
          key={item.rule.id}
          accessibilityRole="button"
          accessibilityLabel={`规则 ${item.rule.matchValue}`}
          android_ripple={{ color: colors.border }}
          style={styles.card}
          onPress={() => { const key = `/auto-rule-edit:${item.rule.id}`; if (allowTap(key)) router.navigate({ pathname: '/auto-rule-edit', params: { id: item.rule.id } }); }}
        >
          <View style={styles.mid}>
            <Text style={styles.title} numberOfLines={1}>{item.rule.matchValue}</Text>
            <Text style={styles.sub} numberOfLines={1}>{sourceLabel(item.rule.source)} · {ruleSummary(item)} · 命中 {item.rule.hitCount} 次</Text>
          </View>
          <Text style={styles.chevron}>›</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  emptyWrap: { flex: 1, backgroundColor: colors.bg, justifyContent: 'center' },
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xl },
  card: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: colors.card, borderRadius: radius.lg, padding: spacing.lg },
  mid: { flex: 1, gap: 2 },
  title: { fontSize: 15, fontWeight: '600', color: colors.text },
  sub: { fontSize: 12, color: colors.textSecondary },
  chevron: { fontSize: 20, color: colors.textSecondary },
});
