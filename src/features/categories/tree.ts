import type { Category } from '../../db/types';

export type CategoryNode = Category & { children: Category[] };

export function buildCategoryTree(items: Category[]): CategoryNode[] {
  const bySort = (a: Category, b: Category) => a.sortOrder - b.sortOrder;
  return items
    .filter((c) => c.parentId === null)
    .sort(bySort)
    .map((top) => ({ ...top, children: items.filter((c) => c.parentId === top.id).sort(bySort) }));
}
