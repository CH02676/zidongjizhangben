import { and, asc, eq, ne, sql } from 'drizzle-orm';
import { categories } from '../schema';
import type { AppDb, Category, CategoryInput, CategoryKind } from '../types';
import { newId } from '../../lib/id';
import { toLocalIso } from '../../lib/date';
import { validateCategoryDraft } from '../../features/categories/validation';

const CATEGORY_KINDS: readonly string[] = ['expense', 'income'];

function assertKind(kind: CategoryKind): void {
  if (!CATEGORY_KINDS.includes(kind)) throw new Error('分类类型不正确');
}

export function listCategories(db: AppDb, kind?: CategoryKind): Category[] {
  const rows = db.select().from(categories).orderBy(asc(categories.kind), asc(categories.sortOrder), asc(categories.createdAt)).all() as Category[];
  return kind ? rows.filter((c) => c.kind === kind) : rows;
}

export function getCategory(db: AppDb, id: string): Category | null {
  return (db.select().from(categories).where(eq(categories.id, id)).get() as Category | undefined) ?? null;
}

function validateParent(
  db: AppDb,
  kind: CategoryKind,
  parentId: string | null,
  selfId?: string,
  currentParentId: string | null = null,
): void {
  if (!parentId) return;
  if (selfId && parentId === selfId) throw new Error('不能选择自己作为上级分类');
  const parent = getCategory(db, parentId);
  if (!parent) throw new Error('上级分类不存在');
  // 已隐藏的上级不可新选；保留编辑对象的当前上级（即使已隐藏）以便历史分类仍可编辑
  if (parent.archived && parentId !== currentParentId) throw new Error('上级分类已隐藏');
  if (parent.kind !== kind) throw new Error('上级分类的类型必须相同');
  if (parent.parentId !== null) throw new Error('只能选择一级分类作为上级');
}

function nextSortOrder(db: AppDb, kind: CategoryKind, parentId: string | null, excludeId?: string): number {
  const conditions = [
    eq(categories.kind, kind),
    parentId ? eq(categories.parentId, parentId) : sql`${categories.parentId} is null`,
  ];
  if (excludeId) conditions.push(ne(categories.id, excludeId));
  const row = db
    .select({ max: sql<number>`coalesce(max(${categories.sortOrder}), 0)` })
    .from(categories)
    .where(and(...conditions))
    .get();
  return (row?.max ?? 0) + 1;
}

export function createCategory(db: AppDb, input: CategoryInput): Category {
  assertKind(input.kind);
  const parentId = input.parentId || null;
  const errors = validateCategoryDraft({ name: input.name, kind: input.kind, parentId });
  if (Object.keys(errors).length > 0) throw new Error(errors.name ?? errors.parentId ?? '分类信息不正确');
  validateParent(db, input.kind, parentId);
  const now = toLocalIso(new Date());
  const row: Category = {
    id: newId(), name: input.name.trim(), kind: input.kind, parentId,
    icon: input.icon ?? '📦', color: input.color ?? '#6B7280',
    sortOrder: nextSortOrder(db, input.kind, parentId), archived: false, isSystem: false, createdAt: now, updatedAt: now,
  };
  db.insert(categories).values(row).run();
  return row;
}

export function updateCategory(db: AppDb, id: string, input: CategoryInput): void {
  const existing = getCategory(db, id);
  if (!existing) throw new Error('分类不存在');
  assertKind(input.kind);
  // 省略 parentId 表示保持原上级；显式传 null 或 '' 表示清空为一级分类
  const parentId = input.parentId === undefined ? existing.parentId : (input.parentId || null);
  const errors = validateCategoryDraft({ name: input.name, kind: input.kind, parentId });
  if (Object.keys(errors).length > 0) throw new Error(errors.name ?? errors.parentId ?? '分类信息不正确');
  validateParent(db, input.kind, parentId, id, existing.parentId);
  const childRow = db.select({ count: sql<number>`count(*)` }).from(categories).where(eq(categories.parentId, id)).get();
  const hasChildren = (childRow?.count ?? 0) > 0;
  if (input.kind !== existing.kind && hasChildren) throw new Error('有子分类的分类不能修改类型');
  if (parentId && hasChildren) throw new Error('有子分类的分类不能改为二级分类');
  const groupChanged = parentId !== existing.parentId || input.kind !== existing.kind;
  const sortOrder = groupChanged ? nextSortOrder(db, input.kind, parentId, id) : existing.sortOrder;
  db.update(categories)
    .set({
      name: input.name.trim(), kind: input.kind, parentId, sortOrder,
      icon: input.icon ?? existing.icon, color: input.color ?? existing.color,
      updatedAt: toLocalIso(new Date()),
    })
    .where(eq(categories.id, id))
    .run();
}

export function setCategoryArchived(db: AppDb, id: string, archived: boolean): void {
  db.update(categories).set({ archived, updatedAt: toLocalIso(new Date()) }).where(eq(categories.id, id)).run();
}
