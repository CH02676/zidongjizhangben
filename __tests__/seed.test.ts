import { ensureSeeded } from '../src/db/seed';
import { listAccounts } from '../src/db/repositories/accounts';
import { listCategories } from '../src/db/repositories/categories';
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
});
