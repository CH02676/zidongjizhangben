import {
  createTransaction, deleteTransaction, getMonthSummary, getTransaction, listTransactionsByRange, updateTransaction,
} from '../src/db/repositories/transactions';
import { createAccount } from '../src/db/repositories/accounts';
import { createCategory } from '../src/db/repositories/categories';
import { createTestDb } from './helpers/testDb';

async function setup() {
  const { db } = await createTestDb();
  const cash = createAccount(db, { name: '现金', type: 'cash', initialBalance: 0 });
  const card = createAccount(db, { name: '银行卡', type: 'debit', initialBalance: 0 });
  const food = createCategory(db, { name: '餐饮', kind: 'expense', icon: '🍜', color: '#F76808' });
  const salary = createCategory(db, { name: '工资', kind: 'income', icon: '💰', color: '#30A46C' });
  return { db, cash, card, food, salary };
}

describe('transactions 仓库', () => {
  it('增删改查一笔支出', async () => {
    const { db, cash, food } = await setup();
    const tx = createTransaction(db, { type: 'expense', amount: 2500, categoryId: food.id, accountId: cash.id, toAccountId: null, occurredAt: '2026-12-25T12:00:00', note: '午饭' });
    expect(tx.source).toBe('manual');
    expect(tx.status).toBe('normal');
    expect(getTransaction(db, tx.id)?.note).toBe('午饭');
    updateTransaction(db, tx.id, { type: 'expense', amount: 2800, categoryId: food.id, accountId: cash.id, toAccountId: null, occurredAt: '2026-12-25T12:30:00', note: null });
    const updated = getTransaction(db, tx.id);
    expect(updated?.amount).toBe(2800);
    expect(updated?.note).toBeNull();
    deleteTransaction(db, tx.id);
    expect(getTransaction(db, tx.id)).toBeNull();
  });

  it('拒绝非法输入', async () => {
    const { db, cash, card, food } = await setup();
    expect(() => createTransaction(db, { type: 'expense', amount: 0, categoryId: food.id, accountId: cash.id, toAccountId: null, occurredAt: '2026-12-25T12:00:00' })).toThrow('金额必须大于 0');
    expect(() => createTransaction(db, { type: 'expense', amount: 100, categoryId: null, accountId: cash.id, toAccountId: null, occurredAt: '2026-12-25T12:00:00' })).toThrow('请选择分类');
    expect(() => createTransaction(db, { type: 'transfer', amount: 100, categoryId: null, accountId: cash.id, toAccountId: cash.id, occurredAt: '2026-12-25T12:00:00' })).toThrow('转出和转入账户不能相同');
    expect(() => createTransaction(db, { type: 'transfer', amount: 100, categoryId: null, accountId: cash.id, toAccountId: null, occurredAt: '2026-12-25T12:00:00' })).toThrow('请选择转入账户');
  });

  it('按范围查询并附带分类、账户、对方账户信息', async () => {
    const { db, cash, card, food } = await setup();
    const inRange = createTransaction(db, { type: 'expense', amount: 2500, categoryId: food.id, accountId: cash.id, toAccountId: null, occurredAt: '2026-12-25T12:00:00' });
    createTransaction(db, { type: 'transfer', amount: 5000, categoryId: null, accountId: cash.id, toAccountId: card.id, occurredAt: '2026-12-25T13:00:00' });
    createTransaction(db, { type: 'expense', amount: 900, categoryId: food.id, accountId: cash.id, toAccountId: null, occurredAt: '2027-01-01T00:00:00' });
    const items = listTransactionsByRange(db, '2026-12-01T00:00:00', '2027-01-01T00:00:00');
    expect(items).toHaveLength(2);
    const transfer = items[0];
    expect(transfer.type).toBe('transfer');
    expect(transfer.categoryName).toBeNull();
    expect(transfer.toAccountName).toBe('银行卡');
    const expense = items.find((i) => i.id === inRange.id);
    expect(expense?.categoryName).toBe('餐饮');
    expect(expense?.categoryIcon).toBe('🍜');
    expect(expense?.accountName).toBe('现金');
    expect(expense?.toAccountName).toBeNull();
  });

  it('月度汇总排除转账', async () => {
    const { db, cash, card, food, salary } = await setup();
    createTransaction(db, { type: 'expense', amount: 2500, categoryId: food.id, accountId: cash.id, toAccountId: null, occurredAt: '2026-12-25T12:00:00' });
    createTransaction(db, { type: 'income', amount: 100000, categoryId: salary.id, accountId: card.id, toAccountId: null, occurredAt: '2026-12-10T09:00:00' });
    createTransaction(db, { type: 'transfer', amount: 5000, categoryId: null, accountId: cash.id, toAccountId: card.id, occurredAt: '2026-12-26T10:00:00' });
    createTransaction(db, { type: 'expense', amount: 999, categoryId: food.id, accountId: cash.id, toAccountId: null, occurredAt: '2027-01-02T10:00:00' });
    expect(getMonthSummary(db, '2026-12')).toEqual({ income: 100000, expense: 2500, balance: 97500 });
    expect(getMonthSummary(db, '2026-11')).toEqual({ income: 0, expense: 0, balance: 0 });
  });
});
