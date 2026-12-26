import { createAccount } from '../src/db/repositories/accounts';
import { createCategory } from '../src/db/repositories/categories';
import { createRecurringRule, getRecurringRule, setRecurringRuleEnabled } from '../src/db/repositories/recurringRules';
import { listTransactionsByRange } from '../src/db/repositories/transactions';
import { runDueRecurring } from '../src/features/recurring/run';
import { createTestDb } from './helpers/testDb';

async function setup() {
  const { db } = await createTestDb();
  const cash = createAccount(db, { name: '现金', type: 'cash', initialBalance: 0 });
  const debit = createAccount(db, { name: '储蓄卡', type: 'debit', initialBalance: 0 });
  const food = createCategory(db, { name: '餐饮', kind: 'expense' });
  const salary = createCategory(db, { name: '工资', kind: 'income' });
  return { db, cash, debit, food, salary };
}

describe('周期账单到期生成', () => {
  it('补生成所有已到期流水并推进 last_run_at/next_run_at', async () => {
    const { db, cash, food } = await setup();
    const rule = createRecurringRule(db, {
      type: 'expense', amount: 3500, categoryId: food.id, accountId: cash.id, toAccountId: null,
      note: '房租', frequency: 'monthly', nextRunAt: '2026-10-26T09:00:00',
    });
    const created = runDueRecurring(db, '2026-12-26T12:00:00');
    expect(created).toBe(3);
    const txs = listTransactionsByRange(db, '2026-10-01T00:00:00', '2027-01-01T00:00:00');
    expect(txs.map((t) => t.occurredAt).sort()).toEqual([
      '2026-10-26T09:00:00', '2026-11-26T09:00:00', '2026-12-26T09:00:00',
    ]);
    expect(txs[0]).toMatchObject({ type: 'expense', amount: 3500, categoryId: food.id, accountId: cash.id, note: '房租' });
    expect(getRecurringRule(db, rule.id)).toMatchObject({
      lastRunAt: '2026-12-26T09:00:00', nextRunAt: '2027-01-26T09:00:00',
    });
    expect(runDueRecurring(db, '2026-12-26T12:00:00')).toBe(0);
  });

  it('未到期与暂停的规则不生成', async () => {
    const { db, cash, food } = await setup();
    createRecurringRule(db, {
      type: 'expense', amount: 100, categoryId: food.id, accountId: cash.id, toAccountId: null,
      note: null, frequency: 'daily', nextRunAt: '2026-12-27T09:00:00',
    });
    const paused = createRecurringRule(db, {
      type: 'expense', amount: 200, categoryId: food.id, accountId: cash.id, toAccountId: null,
      note: null, frequency: 'daily', nextRunAt: '2026-12-20T09:00:00',
    });
    setRecurringRuleEnabled(db, paused.id, false);
    expect(runDueRecurring(db, '2026-12-26T12:00:00')).toBe(0);
    expect(listTransactionsByRange(db, '2026-01-01T00:00:00', '2027-01-01T00:00:00')).toHaveLength(0);
  });

  it('转账规则生成转账流水并正确入账', async () => {
    const { db, cash, debit } = await setup();
    createRecurringRule(db, {
      type: 'transfer', amount: 50000, categoryId: null, accountId: cash.id, toAccountId: debit.id,
      note: '每月存钱', frequency: 'monthly', nextRunAt: '2026-12-01T09:00:00',
    });
    expect(runDueRecurring(db, '2026-12-26T12:00:00')).toBe(1);
    const [tx] = listTransactionsByRange(db, '2026-12-01T00:00:00', '2027-01-01T00:00:00');
    expect(tx).toMatchObject({ type: 'transfer', amount: 50000, accountId: cash.id, toAccountId: debit.id, categoryId: null });
  });

  it('收入规则生成收入流水', async () => {
    const { db, debit, salary } = await setup();
    createRecurringRule(db, {
      type: 'income', amount: 800000, categoryId: salary.id, accountId: debit.id, toAccountId: null,
      note: '工资', frequency: 'monthly', nextRunAt: '2026-12-10T09:00:00',
    });
    expect(runDueRecurring(db, '2026-12-26T12:00:00')).toBe(1);
    const [tx] = listTransactionsByRange(db, '2026-12-01T00:00:00', '2027-01-01T00:00:00');
    expect(tx).toMatchObject({ type: 'income', amount: 800000, note: '工资' });
  });
});
