import {
  createTransaction, deleteTransaction, getMonthSummary, getTransaction, listTransactionsByRange, restoreTransaction, updateTransaction,
} from '../src/db/repositories/transactions';
import { createAccount, setAccountArchived } from '../src/db/repositories/accounts';
import { createCategory, setCategoryArchived } from '../src/db/repositories/categories';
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
    expect(card).toBeTruthy();
  });

  it('校验交易类型、金额与发生时间格式', async () => {
    const { db, cash, food } = await setup();
    const valid = { type: 'expense' as const, amount: 100, categoryId: food.id, accountId: cash.id, toAccountId: null, occurredAt: '2026-12-25T12:00:00' };
    expect(() => createTransaction(db, { ...valid, type: 'refund' as never })).toThrow('交易类型不正确');
    for (const amount of [-1, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1]) {
      expect(() => createTransaction(db, { ...valid, amount })).toThrow('金额必须大于 0');
    }
    for (const occurredAt of ['', '2026-12-25', '2026-12-25 12:00:00', '2026-12-25T12:00:00Z', '2026-12-25T12:00']) {
      expect(() => createTransaction(db, { ...valid, occurredAt })).toThrow(/发生时间/);
    }
  });

  it('校验账户与分类的存在性及分类类型匹配', async () => {
    const { db, cash, card, food, salary } = await setup();
    const valid = { type: 'expense' as const, amount: 100, categoryId: food.id, accountId: cash.id, toAccountId: null, occurredAt: '2026-12-25T12:00:00' };
    expect(() => createTransaction(db, { ...valid, accountId: '' })).toThrow('请选择账户');
    expect(() => createTransaction(db, { ...valid, accountId: 'missing' })).toThrow('账户不存在');
    expect(() => createTransaction(db, { ...valid, categoryId: 'missing' })).toThrow('分类不存在');
    expect(() => createTransaction(db, { ...valid, categoryId: salary.id })).toThrow('分类类型与交易类型不匹配');
    expect(() => createTransaction(db, { ...valid, type: 'income', categoryId: food.id })).toThrow('分类类型与交易类型不匹配');
    // 收入与收入分类匹配
    const income = createTransaction(db, { ...valid, type: 'income', categoryId: salary.id });
    expect(income.categoryId).toBe(salary.id);
    // 转账账户必须存在且不同
    const transfer = { type: 'transfer' as const, amount: 100, categoryId: null, accountId: cash.id, toAccountId: card.id, occurredAt: '2026-12-25T12:00:00' };
    expect(() => createTransaction(db, { ...transfer, accountId: '' })).toThrow('请选择转出账户');
    expect(() => createTransaction(db, { ...transfer, accountId: 'missing' })).toThrow('账户不存在');
    expect(() => createTransaction(db, { ...transfer, toAccountId: 'missing' })).toThrow('账户不存在');
    const ok = createTransaction(db, { ...transfer, categoryId: food.id });
    expect(ok.categoryId).toBeNull();
  });

  it('允许使用已归档的账户与分类记账和编辑历史记录', async () => {
    const { db, cash, food } = await setup();
    const tx = createTransaction(db, { type: 'expense', amount: 100, categoryId: food.id, accountId: cash.id, toAccountId: null, occurredAt: '2026-12-25T12:00:00' });
    setAccountArchived(db, cash.id, true);
    setCategoryArchived(db, food.id, true);
    updateTransaction(db, tx.id, { type: 'expense', amount: 200, categoryId: food.id, accountId: cash.id, toAccountId: null, occurredAt: '2026-12-25T13:00:00' });
    expect(getTransaction(db, tx.id)).toMatchObject({ amount: 200, accountId: cash.id, categoryId: food.id });
    const another = createTransaction(db, { type: 'expense', amount: 300, categoryId: food.id, accountId: cash.id, toAccountId: null, occurredAt: '2026-12-25T14:00:00' });
    expect(another.accountId).toBe(cash.id);
  });

  it('更新与删除不存在的记录时抛出「记录不存在」', async () => {
    const { db, cash, food } = await setup();
    expect(() => updateTransaction(db, 'missing', { type: 'expense', amount: 100, categoryId: food.id, accountId: cash.id, toAccountId: null, occurredAt: '2026-12-25T12:00:00' })).toThrow('记录不存在');
    expect(() => deleteTransaction(db, 'missing')).toThrow('记录不存在');
  });

  it('更新时同样校验输入（含分类类型不匹配）', async () => {
    const { db, cash, card, food, salary } = await setup();
    const tx = createTransaction(db, { type: 'expense', amount: 100, categoryId: food.id, accountId: cash.id, toAccountId: null, occurredAt: '2026-12-25T12:00:00' });
    expect(() => updateTransaction(db, tx.id, { type: 'expense', amount: 100, categoryId: salary.id, accountId: cash.id, toAccountId: null, occurredAt: '2026-12-25T12:00:00' })).toThrow('分类类型与交易类型不匹配');
    expect(() => updateTransaction(db, tx.id, { type: 'expense', amount: 100, categoryId: food.id, accountId: cash.id, toAccountId: null, occurredAt: 'bad' })).toThrow('发生时间格式不正确');
    expect(() => updateTransaction(db, tx.id, { type: 'transfer', amount: 100, categoryId: null, accountId: cash.id, toAccountId: card.id, occurredAt: '2026-12-25T12:00:00' })).not.toThrow();
    expect(getTransaction(db, tx.id)).toMatchObject({ type: 'transfer', categoryId: null, toAccountId: card.id });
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

  it('范围查询与月度汇总遵循左闭右开边界', async () => {
    const { db, cash, food } = await setup();
    const base = { type: 'expense' as const, categoryId: food.id, accountId: cash.id, toAccountId: null };
    const prev = createTransaction(db, { ...base, amount: 10, occurredAt: '2026-11-30T23:59:59' });
    const start = createTransaction(db, { ...base, amount: 100, occurredAt: '2026-12-01T00:00:00' });
    const last = createTransaction(db, { ...base, amount: 200, occurredAt: '2026-12-31T23:59:59' });
    const next = createTransaction(db, { ...base, amount: 400, occurredAt: '2027-01-01T00:00:00' });

    const dec = listTransactionsByRange(db, '2026-12-01T00:00:00', '2027-01-01T00:00:00');
    expect(dec.map((i) => i.id).sort()).toEqual([start.id, last.id].sort());
    expect(getMonthSummary(db, '2026-12')).toEqual({ income: 0, expense: 300, balance: -300 });

    const jan = listTransactionsByRange(db, '2027-01-01T00:00:00', '2027-02-01T00:00:00');
    expect(jan.map((i) => i.id)).toEqual([next.id]);
    const nov = listTransactionsByRange(db, '2026-11-01T00:00:00', '2026-12-01T00:00:00');
    expect(nov.map((i) => i.id)).toEqual([prev.id]);
  });

  it('按月汇总时排除边界外的记录', async () => {
    const { db, cash, food } = await setup();
    createTransaction(db, { type: 'expense', amount: 50, categoryId: food.id, accountId: cash.id, toAccountId: null, occurredAt: '2026-12-01T00:00:00' });
    createTransaction(db, { type: 'expense', amount: 70, categoryId: food.id, accountId: cash.id, toAccountId: null, occurredAt: '2027-01-01T00:00:00' });
    expect(getMonthSummary(db, '2026-12').expense).toBe(50);
  });

  it('删除后可原样恢复流水（保留 id、来源、单号与状态），重复恢复报错', async () => {
    const { db, cash, food } = await setup();
    const tx = createTransaction(db, {
      type: 'expense', amount: 1990, categoryId: food.id, accountId: cash.id, toAccountId: null,
      occurredAt: '2026-12-26T12:00:00', note: '退款', merchant: '美团', source: 'wechat', externalId: 'ext-1',
    });
    deleteTransaction(db, tx.id);
    expect(getTransaction(db, tx.id)).toBeNull();
    restoreTransaction(db, tx);
    expect(getTransaction(db, tx.id)).toEqual(tx);
    expect(() => restoreTransaction(db, tx)).toThrow('记录已存在');
  });
});
