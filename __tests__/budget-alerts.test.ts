import { createAccount } from '../src/db/repositories/accounts';
import { createCategory } from '../src/db/repositories/categories';
import { getBudgetOverview, saveBudget } from '../src/db/repositories/budgets';
import { createTransaction } from '../src/db/repositories/transactions';
import { checkBudgetAlerts, collectBudgetAlerts } from '../src/features/budget/alerts';
import { createTestDb } from './helpers/testDb';

async function setup() {
  const { db } = await createTestDb();
  const cash = createAccount(db, { name: '现金', type: 'cash', initialBalance: 0 });
  const food = createCategory(db, { name: '餐饮', kind: 'expense' });
  const spend = (amount: number, categoryId: string) =>
    createTransaction(db, { type: 'expense', amount, categoryId, accountId: cash.id, toAccountId: null, occurredAt: '2026-12-10T12:00:00' });
  return { db, cash, food, spend };
}

describe('预算提醒', () => {
  it('80% 预警与超支文案', async () => {
    const { db, food, spend } = await setup();
    saveBudget(db, { month: '2026-12', categoryId: null, amount: 10000 });
    saveBudget(db, { month: '2026-12', categoryId: food.id, amount: 10000 });
    spend(8500, food.id);
    const alerts = collectBudgetAlerts(getBudgetOverview(db, '2026-12'));
    expect(alerts).toHaveLength(2);
    expect(alerts[0]).toMatchObject({ level: 'warning', title: '预算提醒', body: '本月总预算已使用 85%' });
    expect(alerts[1].body).toBe('「餐饮」预算已使用 85%');
    spend(3000, food.id); // 合计 11500 → 总预算 115% 超支、餐饮 115% 超支
    const over = collectBudgetAlerts(getBudgetOverview(db, '2026-12'));
    expect(over.map((a) => a.level)).toEqual(['exceeded', 'exceeded']);
    expect(over[0].body).toBe('本月总预算已超支 ¥15.00（已用 115%）');
    expect(over[1].body).toBe('「餐饮」预算已超支 ¥15.00（已用 115%）');
  });

  it('同一阈值只发送一次；升级到超支再发一次', async () => {
    const { db, food, spend } = await setup();
    saveBudget(db, { month: '2026-12', categoryId: null, amount: 10000 });
    spend(8500, food.id);
    const send = jest.fn();
    const first = await checkBudgetAlerts(db, '2026-12', send);
    expect(first).toHaveLength(1);
    expect(send).toHaveBeenCalledTimes(1);
    expect(await checkBudgetAlerts(db, '2026-12', send)).toHaveLength(0);
    expect(send).toHaveBeenCalledTimes(1);
    spend(2000, food.id);
    const second = await checkBudgetAlerts(db, '2026-12', send);
    expect(second).toHaveLength(1);
    expect(second[0].level).toBe('exceeded');
    expect(send).toHaveBeenCalledTimes(2);
    expect(await checkBudgetAlerts(db, '2026-12', send)).toHaveLength(0);
  });

  it('没有预算或未触发阈值时不发送', async () => {
    const { db, food, spend } = await setup();
    const send = jest.fn();
    expect(await checkBudgetAlerts(db, '2026-12', send)).toHaveLength(0);
    saveBudget(db, { month: '2026-12', categoryId: food.id, amount: 10000 });
    spend(5000, food.id);
    expect(await checkBudgetAlerts(db, '2026-12', send)).toHaveLength(0);
    expect(send).not.toHaveBeenCalled();
  });
});
