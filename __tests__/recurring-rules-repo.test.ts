import { createAccount } from '../src/db/repositories/accounts';
import { createCategory } from '../src/db/repositories/categories';
import {
  createRecurringRule, deleteRecurringRule, getRecurringRule, listRecurringRules,
  setRecurringRuleEnabled, updateRecurringRule,
} from '../src/db/repositories/recurringRules';
import { createTestDb } from './helpers/testDb';

async function setup() {
  const { db } = await createTestDb();
  const cash = createAccount(db, { name: '现金', type: 'cash', initialBalance: 0 });
  const debit = createAccount(db, { name: '储蓄卡', type: 'debit', initialBalance: 0 });
  const food = createCategory(db, { name: '餐饮', kind: 'expense' });
  const salary = createCategory(db, { name: '工资', kind: 'income' });
  return { db, cash, debit, food, salary };
}

describe('周期账单仓库', () => {
  it('创建、查询、更新与删除支出规则', async () => {
    const { db, cash, food } = await setup();
    const rule = createRecurringRule(db, {
      type: 'expense', amount: 3500, categoryId: food.id, accountId: cash.id, toAccountId: null,
      note: ' 午饭 ', frequency: 'monthly', nextRunAt: '2026-12-26T09:00:00',
    });
    expect(rule).toMatchObject({
      type: 'expense', amount: 3500, categoryId: food.id, accountId: cash.id, toAccountId: null,
      note: '午饭', frequency: 'monthly', nextRunAt: '2026-12-26T09:00:00', lastRunAt: null, enabled: true,
    });
    expect(listRecurringRules(db)).toHaveLength(1);
    expect(getRecurringRule(db, rule.id)).toMatchObject({ amount: 3500 });

    const updated = updateRecurringRule(db, rule.id, {
      type: 'expense', amount: 4200, categoryId: food.id, accountId: cash.id, toAccountId: null,
      note: null, frequency: 'weekly', nextRunAt: '2026-12-27T08:30:00',
    });
    expect(updated).toMatchObject({ amount: 4200, note: null, frequency: 'weekly', nextRunAt: '2026-12-27T08:30:00' });
    expect(getRecurringRule(db, rule.id)).toMatchObject({ amount: 4200, frequency: 'weekly' });

    setRecurringRuleEnabled(db, rule.id, false);
    expect(getRecurringRule(db, rule.id)?.enabled).toBe(false);

    deleteRecurringRule(db, rule.id);
    expect(getRecurringRule(db, rule.id)).toBeNull();
    expect(listRecurringRules(db)).toHaveLength(0);
  });

  it('转账规则校验转出/转入账户并清空分类', async () => {
    const { db, cash, debit, food } = await setup();
    const rule = createRecurringRule(db, {
      type: 'transfer', amount: 10000, categoryId: food.id, accountId: cash.id, toAccountId: debit.id,
      note: '存钱', frequency: 'monthly', nextRunAt: '2026-12-26T09:00:00',
    });
    expect(rule).toMatchObject({ categoryId: null, accountId: cash.id, toAccountId: debit.id });

    expect(() => createRecurringRule(db, {
      type: 'transfer', amount: 100, categoryId: null, accountId: cash.id, toAccountId: cash.id,
      note: null, frequency: 'monthly', nextRunAt: '2026-12-26T09:00:00',
    })).toThrow('转出和转入账户不能相同');
  });

  it('校验金额、分类类型、账户与时间格式', async () => {
    const { db, cash, food, salary } = await setup();
    const base = {
      type: 'expense' as const, amount: 100, categoryId: food.id, accountId: cash.id, toAccountId: null,
      note: null, frequency: 'monthly' as const, nextRunAt: '2026-12-26T09:00:00',
    };
    expect(() => createRecurringRule(db, { ...base, amount: 0 })).toThrow('金额必须大于 0');
    expect(() => createRecurringRule(db, { ...base, categoryId: salary.id })).toThrow('分类类型与交易类型不匹配');
    expect(() => createRecurringRule(db, { ...base, accountId: 'missing' })).toThrow('账户不存在');
    expect(() => createRecurringRule(db, { ...base, nextRunAt: '2026-02-31T09:00:00' })).toThrow('下次生成时间格式不正确');
    expect(() => createRecurringRule(db, { ...base, nextRunAt: '2026-12-26 09:00' })).toThrow('下次生成时间格式不正确');
  });
});
