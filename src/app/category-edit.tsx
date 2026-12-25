import { useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { CategoryIcon } from '@/components/CategoryIcon';
import { useDb } from '@/db/DbProvider';
import { createCategory, getCategory, listCategories, setCategoryArchived, updateCategory } from '@/db/repositories/categories';
import type { CategoryKind } from '@/db/types';
import { CATEGORY_COLOR_CHOICES, CATEGORY_ICON_CHOICES, CATEGORY_KIND_LABEL } from '@/features/categories/meta';
import { validateCategoryDraft } from '@/features/categories/validation';
import { errorMessage } from '@/lib/errors';
import { useLedgerStore } from '@/stores/ledger';
import { colors, radius, spacing } from '@/theme/tokens';

export default function CategoryEditScreen() {
  const db = useDb();
  const router = useRouter();
  const bumpRevision = useLedgerStore((s) => s.bumpRevision);
  const { id, kind: kindParam } = useLocalSearchParams<{ id?: string | string[]; kind?: string | string[] }>();
  const rawId = Array.isArray(id) ? id[0] : id;
  const rawKind = Array.isArray(kindParam) ? kindParam[0] : kindParam;
  const [editing] = useState(() => (rawId ? getCategory(db, rawId) : null));
  const notFound = Boolean(rawId) && !editing;

  const [kind] = useState<CategoryKind>(() => {
    if (editing) return editing.kind;
    return rawKind === 'income' || rawKind === 'expense' ? rawKind : 'expense';
  });
  const [name, setName] = useState(editing?.name ?? '');
  const [parentId, setParentId] = useState<string | null>(editing?.parentId ?? null);
  const [icon, setIcon] = useState(editing?.icon ?? '📦');
  const [color, setColor] = useState(editing?.color ?? '#6B7280');
  const [error, setError] = useState('');
  const savedRef = useRef(false);
  const archiveDoneRef = useRef(false);

  const all = listCategories(db, kind);
  const hasChildren = editing ? all.some((c) => c.parentId === editing.id) : false;
  // 已隐藏的上级不可选；编辑子分类时保留其当前上级（即使已隐藏）以便正确显示选中态
  const parentOptions = all.filter((c) => c.parentId === null && c.id !== editing?.id && (!c.archived || c.id === editing?.parentId));

  const title = rawId ? '编辑分类' : '新增分类';

  function onChangeName(text: string) {
    setName(text);
    if (error) setError('');
  }

  function onChangeParent(next: string | null) {
    setParentId(next);
    if (error) setError('');
  }

  function onSave() {
    if (savedRef.current) return;
    const errors = validateCategoryDraft({ name, kind, parentId });
    if (errors.name) {
      setError(errors.name);
      return;
    }
    savedRef.current = true;
    try {
      if (editing) updateCategory(db, editing.id, { name, kind, parentId: hasChildren ? null : parentId, icon, color });
      else createCategory(db, { name, kind, parentId, icon, color });
      bumpRevision();
      router.back();
    } catch (err) {
      savedRef.current = false;
      setError(errorMessage(err, '保存失败，请重试'));
    }
  }

  function onArchive() {
    if (!editing) return;
    Alert.alert(editing.archived ? '恢复分类？' : '隐藏分类？', editing.archived ? '恢复后重新出现在记账分类选择中' : '隐藏后不再出现在记账分类选择中，历史流水保留', [
      { text: '取消', style: 'cancel' },
      {
        text: editing.archived ? '恢复' : '隐藏',
        style: editing.archived ? 'default' : 'destructive',
        onPress: () => {
          if (archiveDoneRef.current) return;
          archiveDoneRef.current = true;
          try {
            setCategoryArchived(db, editing.id, !editing.archived);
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
        <Text style={styles.notFound}>分类不存在</Text>
      </View>
    );
  }

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Stack.Screen options={{ title }} />
      <Text style={styles.label}>分类类型：{CATEGORY_KIND_LABEL[kind]}</Text>
      <Text style={styles.label}>分类名称</Text>
      <TextInput style={styles.input} value={name} onChangeText={onChangeName} placeholder="例如：咖啡" placeholderTextColor={colors.textSecondary} maxLength={20} />

      {!hasChildren ? (
        <>
          <Text style={styles.label}>上级分类（可选）</Text>
          <View style={styles.chipWrap}>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: parentId === null }}
              style={[styles.chip, parentId === null && styles.chipActive]}
              onPress={() => onChangeParent(null)}
            >
              <Text style={[styles.chipText, parentId === null && styles.chipTextActive]}>无（一级分类）</Text>
            </Pressable>
            {parentOptions.map((parent) => {
              const selected = parentId === parent.id;
              return (
                <Pressable
                  key={parent.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  style={[styles.chip, selected && styles.chipActive]}
                  onPress={() => onChangeParent(parent.id)}
                >
                  <Text style={[styles.chipText, selected && styles.chipTextActive]}>{parent.icon} {parent.name}</Text>
                </Pressable>
              );
            })}
          </View>
        </>
      ) : (
        <Text style={styles.hint}>该分类下已有子分类，不能改为二级分类</Text>
      )}

      <Text style={styles.label}>图标</Text>
      <View style={styles.chipWrap}>
        {CATEGORY_ICON_CHOICES.map((choice) => {
          const selected = icon === choice;
          return (
            <Pressable
              key={choice}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              style={[styles.iconChoice, selected && styles.chipActive]}
              onPress={() => setIcon(choice)}
            >
              <Text style={styles.iconText}>{choice}</Text>
            </Pressable>
          );
        })}
      </View>

      <Text style={styles.label}>颜色</Text>
      <View style={styles.chipWrap}>
        {CATEGORY_COLOR_CHOICES.map((choice) => {
          const selected = color === choice;
          return (
            <Pressable
              key={choice}
              accessibilityRole="button"
              accessibilityLabel={`颜色 ${choice}`}
              accessibilityState={{ selected }}
              style={[styles.colorDot, { backgroundColor: choice }, selected && styles.colorActive]}
              onPress={() => setColor(choice)}
            />
          );
        })}
      </View>

      <View style={styles.preview}>
        <CategoryIcon icon={icon} color={color} size={44} />
        <Text style={styles.previewText}>{name.trim() || '分类预览'}</Text>
      </View>

      {error ? <Text style={styles.error}>{error}</Text> : null}

      <Pressable accessibilityRole="button" accessibilityLabel="保存分类" style={styles.saveBtn} onPress={onSave}>
        <Text style={styles.saveText}>保存</Text>
      </Pressable>
      {editing ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={editing.archived ? '恢复分类' : '隐藏分类'}
          style={styles.archiveBtn}
          onPress={onArchive}
        >
          <Text style={[styles.archiveText, editing.archived ? styles.restoreText : styles.archiveDangerText]}>
            {editing.archived ? '恢复分类' : '隐藏分类'}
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
  hint: { fontSize: 13, color: colors.textSecondary, marginTop: spacing.md },
  input: { backgroundColor: colors.card, borderRadius: radius.md, paddingHorizontal: spacing.md, paddingVertical: spacing.md, fontSize: 15, color: colors.text },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: radius.full, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border },
  chipActive: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
  chipText: { fontSize: 13, color: colors.text },
  chipTextActive: { color: colors.primary, fontWeight: '600' },
  iconChoice: { width: 44, height: 44, borderRadius: radius.sm, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  iconText: { fontSize: 22 },
  colorDot: { width: 30, height: 30, borderRadius: 15, borderWidth: 3, borderColor: 'transparent' },
  colorActive: { borderColor: colors.text },
  preview: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginTop: spacing.lg, backgroundColor: colors.card, borderRadius: radius.md, padding: spacing.md },
  previewText: { fontSize: 15, color: colors.text },
  error: { fontSize: 12, color: colors.danger },
  saveBtn: { marginTop: spacing.lg, paddingVertical: spacing.md, borderRadius: radius.full, backgroundColor: colors.primary, alignItems: 'center' },
  saveText: { fontSize: 16, fontWeight: '600', color: '#FFFFFF' },
  archiveBtn: { marginTop: spacing.md, paddingVertical: spacing.md, alignItems: 'center' },
  archiveText: { fontSize: 14 },
  archiveDangerText: { color: colors.danger },
  restoreText: { color: colors.primary },
});
