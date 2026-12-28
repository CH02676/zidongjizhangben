import { createAccount } from '../src/db/repositories/accounts';
import { createCategory } from '../src/db/repositories/categories';
import { createTransaction } from '../src/db/repositories/transactions';
import { loadDailySummary } from '../src/features/daily-summary/summary';
import { dayRange, shiftDay } from '../src/lib/date';
import { createTestDb } from './helpers/testDb';

describe('日期键工具', () => {
  it('shiftDay 跨月/跨年正确进位与借位', () => {
    expect(shiftDay('2026-12-28', 1)).toBe('2026-12-29');
    expect(shiftDay('2026-12-31', 1)).toBe('2027-01-01');
    expect(shiftDay('2027-01-01', -1)).toBe('2026-12-31');
    expect(shiftDay('2028-02-28', 1)).toBe('2028-02-29');
    expect(shiftDay('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('dayRange 返回当天 0 点到次日 0 点', () => {
    expect(dayRange('2026-12-31')).toEqual({ startIso: '2026-12-31T00:00:00', endIso: '2027-01-01T00:00:00' });
  });
});

describe('每日只读汇总', () => {
  async function setupDay() {
    const { db } = await createTestDb();
    const cash = createAccount(db, { name: '现金', type: 'cash', initialBalance: 0 });
    const debit = createAccount(db, { name: '储蓄卡', type: 'debit', initialBalance: 0 });
    const food = createCategory(db, { name: '餐饮', kind: 'expense' });
    const salary = createCategory(db, { name: '工资', kind: 'income' });
    return { db, cash, debit, food, salary };
  }

  it('统计当天收入、支出、日结余与转账笔数，不把转账计入收支', async () => {
    const { db, cash, debit, food, salary } = await setupDay();
    createTransaction(db, {
      type: 'expense', amount: 2500, categoryId: food.id, accountId: cash.id, toAccountId: null,
      occurredAt: '2026-12-28T12:00:00', note: '午饭',
    });
    createTransaction(db, {
      type: 'income', amount: 5000, categoryId: salary.id, accountId: cash.id, toAccountId: null,
      occurredAt: '2026-12-28T09:00:00', note: '补贴',
    });
    createTransaction(db, {
      type: 'transfer', amount: 10000, categoryId: null, accountId: cash.id, toAccountId: debit.id,
      occurredAt: '2026-12-28T10:00:00', note: '存钱',
    });
    createTransaction(db, {
      type: 'expense', amount: 1000, categoryId: food.id, accountId: cash.id, toAccountId: null,
      occurredAt: '2026-12-27T08:00:00', note: '昨天早餐',
    });

    const summary = loadDailySummary(db, '2026-12-28', 0);
    expect(summary).toMatchObject({
      dayKey: '2026-12-28', income: 5000, expense: 2500, balance: 2500,
      transferCount: 1, transferAmount: 10000,
    });
    expect(summary.items).toHaveLength(3);
    expect(summary.items.map((i) => i.note)).toEqual(['午饭', '存钱', '补贴']);
  });

  it('当天没有流水时各项为 0', async () => {
    const { db } = await setupDay();
    expect(loadDailySummary(db, '2026-12-28', 0)).toMatchObject({
      income: 0, expense: 0, balance: 0, transferCount: 0, transferAmount: 0, items: [],
    });
  });

  it('revision 无效时返回空汇总', async () => {
    const { db, cash, food } = await setupDay();
    createTransaction(db, {
      type: 'expense', amount: 100, categoryId: food.id, accountId: cash.id, toAccountId: null,
      occurredAt: '2026-12-28T12:00:00',
    });
    expect(loadDailySummary(db, '2026-12-28', -1).items).toEqual([]);
  });
});
