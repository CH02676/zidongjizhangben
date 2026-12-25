import { createAccount } from '../src/db/repositories/accounts';
import { createCategory } from '../src/db/repositories/categories';
import {
  deleteBudget, getBudget, getBudgetOverview, listBudgets, saveBudget,
} from '../src/db/repositories/budgets';
import { createTransaction } from '../src/db/repositories/transactions';
import { createTestDb } from './helpers/testDb';

async function setup() {
  const { db } = await createTestDb();
  const cash = createAccount(db, { name: '现金', type: 'cash', initialBalance: 0 });
  const food = createCategory(db, { name: '餐饮', kind: 'expense' });
  const lunch = createCategory(db, { name: '午餐', kind: 'expense', parentId: food.id });
  const transport = createCategory(db, { name: '交通', kind: 'expense' });
  const salary = createCategory(db, { name: '工资', kind: 'income' });
  const spend = (amount: number, categoryId: string, occurredAt = '2026-12-10T12:00:00') =>
    createTransaction(db, { type: 'expense', amount, categoryId, accountId: cash.id, toAccountId: null, occurredAt });
  return { db, cash, food, lunch, transport, salary, spend };
}

describe('budgets 仓库', () => {
  it('校验输入', async () => {
    const { db, food, lunch, salary } = await setup();
    expect(() => saveBudget(db, { month: '2026-13', categoryId: null, amount: 100 })).toThrow('月份格式不正确');
    expect(() => saveBudget(db, { month: '2026-12', categoryId: null, amount: 0 })).toThrow('预算金额必须大于 0');
    expect(() => saveBudget(db, { month: '2026-12', categoryId: null, amount: 1.5 })).toThrow('预算金额必须大于 0');
    expect(() => saveBudget(db, { month: '2026-12', categoryId: 'missing', amount: 100 })).toThrow('分类不存在');
    expect(() => saveBudget(db, { month: '2026-12', categoryId: salary.id, amount: 100 })).toThrow('只能为支出分类设置预算');
    expect(() => saveBudget(db, { month: '2026-12', categoryId: lunch.id, amount: 100 })).toThrow('只能为一级支出分类设置预算');
    expect(saveBudget(db, { month: '2026-12', categoryId: null, amount: 100000 }).month).toBe('2026-12');
    expect(listBudgets(db, '2026-12')).toHaveLength(1);
  });

  it('同月同分类重复保存为更新金额；总预算与分类预算互不冲突', async () => {
    const { db, food } = await setup();
    const total = saveBudget(db, { month: '2026-12', categoryId: null, amount: 100000 });
    const again = saveBudget(db, { month: '2026-12', categoryId: null, amount: 200000 });
    expect(again.id).toBe(total.id);
    const cat = saveBudget(db, { month: '2026-12', categoryId: food.id, amount: 50000 });
    expect(listBudgets(db, '2026-12').map((b) => b.id)).toEqual([total.id, cat.id]);
    expect(getBudget(db, total.id)?.amount).toBe(200000);
    expect(saveBudget(db, { month: '2027-01', categoryId: null, amount: 1 })).not.toBeNull();
  });

  it('删除预算；不存在时抛错', async () => {
    const { db } = await setup();
    const b = saveBudget(db, { month: '2026-12', categoryId: null, amount: 1000 });
    deleteBudget(db, b.id);
    expect(getBudget(db, b.id)).toBeNull();
    expect(() => deleteBudget(db, 'missing')).toThrow('预算不存在');
  });

  it('进度：总预算按当月支出，分类预算含子分类，状态阈值正确', async () => {
    const { db, food, lunch, transport, spend } = await setup();
    spend(6000, lunch.id); // 餐饮合计
    spend(4000, food.id);
    spend(3000, transport.id);
    spend(999, food.id, '2027-01-05T12:00:00'); // 范围外
    const total = saveBudget(db, { month: '2026-12', categoryId: null, amount: 20000 });
    const foodBudget = saveBudget(db, { month: '2026-12', categoryId: food.id, amount: 10000 });
    const transportBudget = saveBudget(db, { month: '2026-12', categoryId: transport.id, amount: 1000 });
    const overview = getBudgetOverview(db, '2026-12');
    expect(overview.total?.budget.id).toBe(total.id);
    expect(overview.total).toMatchObject({ spent: 13000, remaining: 7000, status: 'ok' });
    expect(overview.total?.ratio).toBeCloseTo(0.65);
    const foodItem = overview.categories.find((c) => c.budget.id === foodBudget.id);
    expect(foodItem).toMatchObject({ spent: 10000, remaining: 0, ratio: 1, status: 'warning' });
    const transportItem = overview.categories.find((c) => c.budget.id === transportBudget.id);
    expect(transportItem).toMatchObject({ spent: 3000, remaining: -2000, status: 'exceeded' });
  });

  it('达到 80% 为 warning，超过 100% 为 exceeded，无预算时为 null/空', async () => {
    const { db, food, spend } = await setup();
    expect(getBudgetOverview(db, '2026-12')).toEqual({ month: '2026-12', total: null, categories: [] });
    saveBudget(db, { month: '2026-12', categoryId: food.id, amount: 10000 });
    spend(7999, food.id);
    expect(getBudgetOverview(db, '2026-12').categories[0].status).toBe('ok');
    spend(1, food.id);
    expect(getBudgetOverview(db, '2026-12').categories[0].status).toBe('warning');
    spend(2001, food.id);
    expect(getBudgetOverview(db, '2026-12').categories[0].status).toBe('exceeded');
  });
});
