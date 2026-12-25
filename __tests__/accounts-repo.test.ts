import {
  createAccount, getAccount, listAccounts, listAccountsWithBalances, setAccountArchived, updateAccount,
} from '../src/db/repositories/accounts';
import { transactions } from '../src/db/schema';
import { createTestDb } from './helpers/testDb';

async function setup() {
  const { db } = await createTestDb();
  const a1 = createAccount(db, { name: '现金', type: 'cash', initialBalance: 10000 });
  const a2 = createAccount(db, { name: '银行卡', type: 'debit', initialBalance: 50000 });
  return { db, a1, a2 };
}

function addTx(db: Awaited<ReturnType<typeof setup>>['db'], row: Partial<typeof transactions.$inferInsert>) {
  db.insert(transactions).values({
    id: Math.random().toString(36).slice(2), type: 'expense', amount: 100, accountId: 'x', occurredAt: '2026-12-25T10:00:00',
    createdAt: '2026-12-25T10:00:00', updatedAt: '2026-12-25T10:00:00', ...row,
  }).run();
}

describe('accounts 仓库', () => {
  it('创建账户并自动生成图标、排序号', async () => {
    const { db, a1, a2 } = await setup();
    expect(a1.icon).toBe('💵');
    expect(a1.archived).toBe(false);
    expect(a2.sortOrder).toBeGreaterThan(a1.sortOrder);
    expect(getAccount(db, a1.id)?.name).toBe('现金');
    expect(getAccount(db, 'nope')).toBeNull();
  });

  it('拒绝非法输入', async () => {
    const { db } = await setup();
    expect(() => createAccount(db, { name: '  ', type: 'cash', initialBalance: 0 })).toThrow('请输入账户名称');
    expect(() => createAccount(db, { name: 'x', type: 'bitcoin' as never, initialBalance: 0 })).toThrow('账户类型不正确');
    expect(() => createAccount(db, { name: 'x', type: 'cash', initialBalance: 1.5 })).toThrow('初始余额格式不正确');
    expect(() => updateAccount(db, 'nope', { name: 'x', type: 'cash', initialBalance: 0 })).toThrow('账户不存在');
  });

  it('更新与归档', async () => {
    const { db, a1, a2 } = await setup();
    updateAccount(db, a1.id, { name: '新现金', type: 'cash', initialBalance: -500 });
    const updated = getAccount(db, a1.id);
    expect(updated?.name).toBe('新现金');
    expect(updated?.initialBalance).toBe(-500);
    expect(updated?.icon).toBe('💵');
    setAccountArchived(db, a1.id, true);
    expect(listAccounts(db).map((a) => a.id)).toEqual([a2.id]);
    expect(listAccounts(db, { includeArchived: true }).find((a) => a.id === a1.id)?.archived).toBe(true);
  });

  it('余额 = 初始 + 收入 + 转入 − 支出 − 转出', async () => {
    const { db, a1, a2 } = await setup();
    addTx(db, { type: 'income', amount: 5000, accountId: a1.id });
    addTx(db, { type: 'expense', amount: 2500, accountId: a1.id });
    addTx(db, { type: 'transfer', amount: 3000, accountId: a1.id, toAccountId: a2.id });
    addTx(db, { type: 'transfer', amount: 2000, accountId: a2.id, toAccountId: a1.id });
    const balances = Object.fromEntries(listAccountsWithBalances(db).map((a) => [a.id, a.balance]));
    expect(balances[a1.id]).toBe(10000 + 5000 - 2500 - 3000 + 2000);
    expect(balances[a2.id]).toBe(50000 + 3000 - 2000);
  });

  it('listAccountsWithBalances 默认排除已归档，includeArchived 包含已归档且余额正确', async () => {
    const { db, a1, a2 } = await setup();
    addTx(db, { type: 'expense', amount: 1000, accountId: a1.id });
    setAccountArchived(db, a1.id, true);

    expect(listAccountsWithBalances(db).map((a) => a.id)).toEqual([a2.id]);

    const all = listAccountsWithBalances(db, { includeArchived: true });
    expect(all.map((a) => a.id)).toEqual([a1.id, a2.id]);
    expect(all.find((a) => a.id === a1.id)?.balance).toBe(10000 - 1000);
    expect(all.find((a) => a.id === a1.id)?.archived).toBe(true);
    expect(all.find((a) => a.id === a2.id)?.balance).toBe(50000);
  });
});
