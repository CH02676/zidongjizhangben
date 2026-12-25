import { ensureSeeded } from '../src/db/seed';
import { createAccount, listAccounts } from '../src/db/repositories/accounts';
import { createCategory, listCategories } from '../src/db/repositories/categories';
import { buildCategoryTree } from '../src/features/categories/tree';
import { createTestDb } from './helpers/testDb';

describe('ensureSeeded', () => {
  it('首次写入默认账户与分类，第二次不重复写入', async () => {
    const { db } = await createTestDb();
    expect(ensureSeeded(db)).toBe(true);
    expect(listAccounts(db).map((a) => a.name)).toEqual(['现金', '微信零钱', '支付宝余额', '银行卡', '信用卡']);
    const expense = listCategories(db, 'expense');
    const income = listCategories(db, 'income');
    expect(expense).toHaveLength(28); // 12 个一级 + 16 个二级
    expect(income).toHaveLength(7);
    expect(expense.every((c) => c.isSystem)).toBe(true);
    const food = buildCategoryTree(expense).find((n) => n.name === '餐饮');
    expect(food?.children.map((c) => c.name)).toEqual(['早餐', '午餐', '晚餐', '零食', '饮料']);
    expect(ensureSeeded(db)).toBe(false);
    expect(listAccounts(db)).toHaveLength(5);
  });

  it('已有账户但分类为空时只补种分类，不重复写账户', async () => {
    const { db } = await createTestDb();
    createAccount(db, { name: '自定义账户', type: 'cash', initialBalance: 0 });

    expect(ensureSeeded(db)).toBe(true);
    expect(listAccounts(db).map((a) => a.name)).toEqual(['自定义账户']);
    expect(listCategories(db, 'expense')).toHaveLength(28);
    expect(listCategories(db, 'income')).toHaveLength(7);
    expect(ensureSeeded(db)).toBe(false);
  });

  it('已有分类但账户为空时只补种账户，不重复写分类', async () => {
    const { db } = await createTestDb();
    createCategory(db, { name: '自定义分类', kind: 'expense' });

    expect(ensureSeeded(db)).toBe(true);
    expect(listAccounts(db)).toHaveLength(5);
    expect(listCategories(db, 'expense').map((c) => c.name)).toEqual(['自定义分类']);
    expect(listCategories(db, 'income')).toHaveLength(0);
    expect(ensureSeeded(db)).toBe(false);
  });

  it('账户与分类都非空时返回 false 且不改动数据', async () => {
    const { db } = await createTestDb();
    createAccount(db, { name: '账户A', type: 'cash', initialBalance: 0 });
    createCategory(db, { name: '分类A', kind: 'income' });

    expect(ensureSeeded(db)).toBe(false);
    expect(listAccounts(db)).toHaveLength(1);
    expect(listCategories(db)).toHaveLength(1);
  });
});
