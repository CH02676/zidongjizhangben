import { sql } from 'drizzle-orm';
import { accounts, categories } from './schema';
import { DEFAULT_ACCOUNTS, DEFAULT_EXPENSE_CATEGORIES, DEFAULT_INCOME_CATEGORIES, type DefaultCategorySeed } from './defaultData';
import type { AppDb, CategoryKind } from './types';
import { newId } from '../lib/id';
import { toLocalIso } from '../lib/date';

export function ensureSeeded(db: AppDb): boolean {
  const accountCount = db.select({ count: sql<number>`count(*)` }).from(accounts).get()?.count ?? 0;
  const categoryCount = db.select({ count: sql<number>`count(*)` }).from(categories).get()?.count ?? 0;
  const seedAccounts = accountCount === 0;
  const seedCategories = categoryCount === 0;
  if (!seedAccounts && !seedCategories) return false;
  const now = toLocalIso(new Date());
  db.transaction((tx) => {
    if (seedAccounts) {
      DEFAULT_ACCOUNTS.forEach((a, i) => {
        tx.insert(accounts).values({
          id: newId(), name: a.name, type: a.type, initialBalance: 0, icon: a.icon, color: a.color,
          sortOrder: i + 1, archived: false, createdAt: now, updatedAt: now,
        }).run();
      });
    }
    if (seedCategories) {
      const insertTree = (seeds: DefaultCategorySeed[], kind: CategoryKind) => {
        seeds.forEach((seed, i) => {
          const parentId = newId();
          tx.insert(categories).values({
            id: parentId, name: seed.name, kind, parentId: null, icon: seed.icon, color: seed.color,
            sortOrder: i + 1, archived: false, isSystem: true, createdAt: now, updatedAt: now,
          }).run();
          (seed.children ?? []).forEach((childName, j) => {
            tx.insert(categories).values({
              id: newId(), name: childName, kind, parentId, icon: seed.icon, color: seed.color,
              sortOrder: j + 1, archived: false, isSystem: true, createdAt: now, updatedAt: now,
            }).run();
          });
        });
      };
      insertTree(DEFAULT_EXPENSE_CATEGORIES, 'expense');
      insertTree(DEFAULT_INCOME_CATEGORIES, 'income');
    }
  });
  return true;
}
