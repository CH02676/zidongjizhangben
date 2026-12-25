import { and, asc, eq, sql } from 'drizzle-orm';
import { categories } from '../schema';
import type { AppDb, Category, CategoryInput, CategoryKind } from '../types';
import { newId } from '../../lib/id';
import { toLocalIso } from '../../lib/date';
import { validateCategoryDraft } from '../../features/categories/validation';

export function listCategories(db: AppDb, kind?: CategoryKind): Category[] {
  const rows = db.select().from(categories).orderBy(asc(categories.kind), asc(categories.sortOrder), asc(categories.createdAt)).all() as Category[];
  return kind ? rows.filter((c) => c.kind === kind) : rows;
}

export function getCategory(db: AppDb, id: string): Category | null {
  return (db.select().from(categories).where(eq(categories.id, id)).get() as Category | undefined) ?? null;
}

function validateParent(db: AppDb, kind: CategoryKind, parentId: string | null, selfId?: string): void {
  if (!parentId) return;
  if (selfId && parentId === selfId) throw new Error('不能选择自己作为上级分类');
  const parent = getCategory(db, parentId);
  if (!parent) throw new Error('上级分类不存在');
  if (parent.kind !== kind) throw new Error('上级分类的类型必须相同');
  if (parent.parentId !== null) throw new Error('只能选择一级分类作为上级');
}

export function createCategory(db: AppDb, input: CategoryInput): Category {
  const parentId = input.parentId ?? null;
  const errors = validateCategoryDraft({ name: input.name, kind: input.kind, parentId });
  if (Object.keys(errors).length > 0) throw new Error(errors.name ?? errors.parentId ?? '分类信息不正确');
  validateParent(db, input.kind, parentId);
  const siblingMax = db
    .select({ max: sql<number>`coalesce(max(${categories.sortOrder}), 0)` })
    .from(categories)
    .where(and(eq(categories.kind, input.kind), parentId ? eq(categories.parentId, parentId) : sql`${categories.parentId} is null`))
    .get();
  const now = toLocalIso(new Date());
  const row: Category = {
    id: newId(), name: input.name.trim(), kind: input.kind, parentId,
    icon: input.icon ?? '📦', color: input.color ?? '#6B7280',
    sortOrder: (siblingMax?.max ?? 0) + 1, archived: false, isSystem: false, createdAt: now, updatedAt: now,
  };
  db.insert(categories).values(row).run();
  return row;
}

export function updateCategory(db: AppDb, id: string, input: CategoryInput): void {
  const existing = getCategory(db, id);
  if (!existing) throw new Error('分类不存在');
  const parentId = input.parentId ?? null;
  const errors = validateCategoryDraft({ name: input.name, kind: input.kind, parentId });
  if (Object.keys(errors).length > 0) throw new Error(errors.name ?? errors.parentId ?? '分类信息不正确');
  validateParent(db, input.kind, parentId, id);
  if (parentId) {
    const childRow = db.select({ count: sql<number>`count(*)` }).from(categories).where(eq(categories.parentId, id)).get();
    if ((childRow?.count ?? 0) > 0) throw new Error('有子分类的分类不能改为二级分类');
  }
  db.update(categories)
    .set({ name: input.name.trim(), kind: input.kind, parentId, icon: input.icon ?? existing.icon, color: input.color ?? existing.color, updatedAt: toLocalIso(new Date()) })
    .where(eq(categories.id, id))
    .run();
}

export function setCategoryArchived(db: AppDb, id: string, archived: boolean): void {
  db.update(categories).set({ archived, updatedAt: toLocalIso(new Date()) }).where(eq(categories.id, id)).run();
}
