import { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CategoryIcon } from '@/components/CategoryIcon';
import { EmptyState } from '@/components/EmptyState';
import { SegmentedControl } from '@/components/SegmentedControl';
import { useDb } from '@/db/DbProvider';
import { listCategories } from '@/db/repositories/categories';
import type { AppDb, CategoryKind } from '@/db/types';
import { buildCategoryTree, type CategoryNode } from '@/features/categories/tree';
import { CATEGORY_KIND_LABEL } from '@/features/categories/meta';
import { useLedgerStore } from '@/stores/ledger';
import { useTapGuard } from '@/lib/useTapGuard';
import { colors, radius, spacing } from '@/theme/tokens';

const KIND_OPTIONS: { value: CategoryKind; label: string }[] = [
  { value: 'expense', label: '支出' },
  { value: 'income', label: '收入' },
];

/** 读取某类型的分类树。revision 必须被函数体真实读取，供 React Compiler 推导缓存依赖。 */
export function loadCategoryTreeView(db: AppDb, kind: CategoryKind, revision: number): CategoryNode[] {
  if (revision < 0) return [];
  return buildCategoryTree(listCategories(db, kind));
}

export default function CategoriesScreen() {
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
  const [kind, setKind] = useState<CategoryKind>('expense');
  useFocusEffect(useCallback(() => { bumpRevision(); }, [bumpRevision]));

  const tree = useMemo(() => loadCategoryTreeView(db, kind, revision), [db, kind, revision]);

  return (
    <View style={styles.screen}>
      <View style={styles.segmentWrap}>
        <SegmentedControl options={KIND_OPTIONS} value={kind} onChange={setKind} />
      </View>
      <ScrollView contentContainerStyle={styles.content}>
        {tree.length === 0 ? (
          <EmptyState icon="🏷️" title={`还没有${CATEGORY_KIND_LABEL[kind]}分类`} hint="点击下方按钮添加一个分类" />
        ) : (
          tree.map((parent) => (
            <View key={parent.id} style={styles.group}>
              <Pressable
                accessibilityRole="button"
                android_ripple={{ color: colors.border }}
                accessibilityLabel={parent.archived ? `${parent.name}（已隐藏）` : undefined}
                style={[styles.row, parent.archived && styles.rowArchived]}
                onPress={() => go({ pathname: '/category-edit', params: { id: parent.id } })}
              >
                <CategoryIcon icon={parent.icon} color={parent.color} />
                <Text style={styles.name}>{parent.name}</Text>
                {parent.archived ? <Text style={styles.hiddenTag}>已隐藏</Text> : null}
                <Text style={styles.chevron}>›</Text>
              </Pressable>
              {parent.children.map((child) => (
                <Pressable
                  key={child.id}
                  accessibilityRole="button"
                  android_ripple={{ color: colors.border }}
                  accessibilityLabel={child.archived ? `${child.name}（已隐藏）` : undefined}
                  style={[styles.row, styles.childRow, child.archived && styles.rowArchived]}
                  onPress={() => go({ pathname: '/category-edit', params: { id: child.id } })}
                >
                  <View style={styles.childDot} />
                  <Text style={styles.childName}>{child.name}</Text>
                  {child.archived ? <Text style={styles.hiddenTag}>已隐藏</Text> : null}
                  <Text style={styles.chevron}>›</Text>
                </Pressable>
              ))}
            </View>
          ))
        )}
      </ScrollView>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="新增分类"
        android_ripple={{ color: colors.border }}
        style={[styles.addBtn, { marginBottom: spacing.lg + insets.bottom }]}
        onPress={() => go({ pathname: '/category-edit', params: { kind } })}
      >
        <Text style={styles.addText}>+ 新增{CATEGORY_KIND_LABEL[kind]}分类</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  segmentWrap: { padding: spacing.lg },
  content: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xl, gap: spacing.md },
  group: { backgroundColor: colors.card, borderRadius: radius.lg, paddingHorizontal: spacing.lg },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.md },
  rowArchived: { opacity: 0.5 },
  childRow: { paddingLeft: spacing.xl },
  childDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.border },
  name: { flex: 1, fontSize: 15, color: colors.text, fontWeight: '500' },
  childName: { flex: 1, fontSize: 14, color: colors.text },
  hiddenTag: { fontSize: 11, color: colors.textSecondary, backgroundColor: colors.bg, paddingHorizontal: spacing.sm, paddingVertical: 2, borderRadius: radius.full, overflow: 'hidden' },
  chevron: { fontSize: 18, color: colors.textSecondary },
  addBtn: { margin: spacing.lg, paddingVertical: spacing.md, borderRadius: radius.full, backgroundColor: colors.primary, alignItems: 'center' },
  addText: { fontSize: 15, fontWeight: '600', color: '#FFFFFF' },
});
