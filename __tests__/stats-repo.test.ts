import { createAccount } from '../src/db/repositories/accounts';
import { createCategory, setCategoryArchived } from '../src/db/repositories/categories';
import {
  getCategoryBreakdown, getDailyExpenseSeries, getMonthlyTrend, listCategoryTransactions,
} from '../src/db/repositories/stats';
import { createTransaction } from '../src/db/repositories/transactions';
import { createTestDb } from './helpers/testDb';

async function setup() {
  const { db } = await createTestDb();
  const cash = createAccount(db, { name: '现金', type: 'cash', initialBalance: 0 });
  const food = createCategory(db, { name: '餐饮', kind: 'expense', icon: '🍜', color: '#F76808' });
  const lunch = createCategory(db, { name: '午餐', kind: 'expense', parentId: food.id });
  const transport = createCategory(db, { name: '交通', kind: 'expense', icon: '🚌', color: '#3B6CF6' });
  const salary = createCategory(db, { name: '工资', kind: 'income' });
  const expense = (amount: number, categoryId: string, occurredAt: string) =>
    createTransaction(db, { type: 'expense', amount, categoryId, accountId: cash.id, toAccountId: null, occurredAt });
  return { db, cash, food, lunch, transport, salary, expense };
}

describe('stats 仓库', () => {
  it('分类占比：二级分类归并到一级、收入/支出分开、按金额降序、百分比保留 1 位', async () => {
    const { db, food, lunch, transport, salary, expense, cash } = await setup();
    expense(2500, lunch.id, '2026-12-01T12:00:00');
    expense(1500, food.id, '2026-12-02T12:00:00');
    expense(1000, transport.id, '2026-12-03T12:00:00');
    createTransaction(db, { type: 'income', amount: 5000, categoryId: salary.id, accountId: cash.id, toAccountId: null, occurredAt: '2026-12-05T09:00:00' });
    expense(999, food.id, '2027-01-01T00:00:00'); // 范围外

    const expenseStats = getCategoryBreakdown(db, '2026-12-01T00:00:00', '2027-01-01T00:00:00', 'expense');
    expect(expenseStats).toEqual([
      { categoryId: food.id, name: '餐饮', icon: '🍜', color: '#F76808', amount: 4000, percent: 80 },
      { categoryId: transport.id, name: '交通', icon: '🚌', color: '#3B6CF6', amount: 1000, percent: 20 },
    ]);
    const incomeStats = getCategoryBreakdown(db, '2026-12-01T00:00:00', '2027-01-01T00:00:00', 'income');
    expect(incomeStats).toHaveLength(1);
    expect(incomeStats[0]).toMatchObject({ categoryId: salary.id, amount: 5000, percent: 100 });
  });

  it('已归档分类的历史流水仍计入占比', async () => {
    const { db, transport, expense } = await setup();
    expense(1000, transport.id, '2026-12-03T12:00:00');
    setCategoryArchived(db, transport.id, true);
    expect(getCategoryBreakdown(db, '2026-12-01T00:00:00', '2027-01-01T00:00:00', 'expense')[0]).toMatchObject({ categoryId: transport.id, amount: 1000 });
  });

  it('月度趋势 12 个月，转账不计入', async () => {
    const { db, food, expense, cash } = await setup();
    const card = createAccount(db, { name: '银行卡', type: 'debit', initialBalance: 0 });
    expense(2500, food.id, '2026-02-10T12:00:00');
    createTransaction(db, { type: 'transfer', amount: 9999, categoryId: null, accountId: cash.id, toAccountId: card.id, occurredAt: '2026-02-11T12:00:00' });
    const trend = getMonthlyTrend(db, '2026');
    expect(trend).toHaveLength(12);
    expect(trend[1]).toEqual({ month: '2026-02', income: 0, expense: 2500 });
    expect(trend[0]).toEqual({ month: '2026-01', income: 0, expense: 0 });
  });

  it('每日支出序列：当月每天一项，只统计支出', async () => {
    const { db, food, expense } = await setup();
    expense(2500, food.id, '2026-12-01T12:00:00');
    expense(500, food.id, '2026-12-01T18:00:00');
    expense(800, food.id, '2026-12-25T08:00:00');
    const series = getDailyExpenseSeries(db, '2026-12');
    expect(series).toHaveLength(31);
    expect(series[0]).toEqual({ day: '1', amount: 3000 });
    expect(series[24]).toEqual({ day: '25', amount: 800 });
    expect(series[30]).toEqual({ day: '31', amount: 0 });
    expect(getDailyExpenseSeries(db, '2026-02')).toHaveLength(28);
  });

  it('分类下钻包含子分类流水且按时间降序', async () => {
    const { db, food, lunch, transport, expense } = await setup();
    const a = expense(2500, lunch.id, '2026-12-01T12:00:00');
    const b = expense(1500, food.id, '2026-12-02T12:00:00');
    expense(1000, transport.id, '2026-12-03T12:00:00');
    const rows = listCategoryTransactions(db, '2026-12-01T00:00:00', '2027-01-01T00:00:00', food.id);
    expect(rows.map((r) => r.id)).toEqual([b.id, a.id]);
  });
});
