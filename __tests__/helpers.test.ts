import { eq } from 'drizzle-orm';
import { accounts, categories, transactions } from '../src/db/schema';
import { createTestDb } from './helpers/testDb';

const NOW = '2026-01-01T00:00:00.000Z';

function account(id: string) {
  return { id, name: `账户-${id}`, type: 'cash' as const, createdAt: NOW, updatedAt: NOW };
}

function transaction(id: string, overrides: Partial<typeof transactions.$inferInsert> = {}) {
  return {
    id,
    type: 'expense' as const,
    amount: 100,
    accountId: 'acc-1',
    occurredAt: NOW,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

describe('测试数据库伪客户端', () => {
  it('insert ... returning().get() 只执行一次并返回插入行', async () => {
    const { db, sqlite } = await createTestDb();

    const row = db.insert(accounts).values(account('acc-1')).returning().get();
    expect(row).toMatchObject({ id: 'acc-1', name: '账户-acc-1', type: 'cash' });

    const countRows = () =>
      (sqlite.prepare('select count(*) as c from accounts').get() as { c: number }).c;
    expect(countRows()).toBe(1);

    expect(() =>
      db.insert(accounts).values(account('acc-1')).returning().get(),
    ).toThrow(/UNIQUE constraint failed: accounts\.id/);
    expect(countRows()).toBe(1);

    const deleted = db.delete(accounts).where(eq(accounts.id, 'acc-1')).returning().all();
    expect(deleted).toHaveLength(1);
    expect(deleted[0]).toMatchObject({ id: 'acc-1' });
    expect(countRows()).toBe(0);
  });

  it('join 重名列时按位置保留全部字段', async () => {
    const { db } = await createTestDb();

    await db.insert(accounts).values([account('acc-1'), account('acc-2')]).run();
    await db
      .insert(categories)
      .values({ id: 'cat-1', name: '餐饮', kind: 'expense', createdAt: NOW, updatedAt: NOW })
      .run();
    await db
      .insert(transactions)
      .values([
        transaction('tx-1', { categoryId: 'cat-1' }),
        transaction('tx-2', { accountId: 'acc-2', categoryId: null }),
      ])
      .run();

    const rows = db
      .select({ accountId: accounts.id, categoryId: categories.id })
      .from(transactions)
      .innerJoin(accounts, eq(transactions.accountId, accounts.id))
      .leftJoin(categories, eq(transactions.categoryId, categories.id))
      .orderBy(transactions.id)
      .all();

    expect(rows).toEqual([
      { accountId: 'acc-1', categoryId: 'cat-1' },
      { accountId: 'acc-2', categoryId: null },
    ]);
  });

  it('unique 索引拒绝重复的非 NULL external_id，但允许多个 NULL', async () => {
    const { db } = await createTestDb();
    await db.insert(accounts).values(account('acc-1')).run();

    await db
      .insert(transactions)
      .values([
        transaction('tx-1', { externalId: 'ext-1' }),
        transaction('tx-2', { externalId: null }),
        transaction('tx-3', { externalId: null }),
      ])
      .run();

    expect(() =>
      db
        .insert(transactions)
        .values(transaction('tx-4', { externalId: 'ext-1' }))
        .returning()
        .get(),
    ).toThrow(/UNIQUE constraint failed: transactions\.external_id/);
  });

  it('最小插入使用 schema 默认值并可正确往返', async () => {
    const { db } = await createTestDb();

    const insertedAccount = db.insert(accounts).values(account('acc-1')).returning().get();
    expect(insertedAccount).toMatchObject({
      initialBalance: 0,
      icon: '💰',
      color: '#3B6CF6',
      sortOrder: 0,
      archived: false,
    });
    const selectedAccount = db.select().from(accounts).where(eq(accounts.id, 'acc-1')).get();
    expect(selectedAccount).toEqual(insertedAccount);
    expect(selectedAccount?.archived).toBe(false);

    const insertedTx = db.insert(transactions).values(transaction('tx-1')).returning().get();
    expect(insertedTx).toMatchObject({
      source: 'manual',
      status: 'normal',
      categoryId: null,
      toAccountId: null,
      note: null,
      merchant: null,
      externalId: null,
      relatedId: null,
    });
    const selectedTx = db.select().from(transactions).where(eq(transactions.id, 'tx-1')).get();
    expect(selectedTx).toEqual(insertedTx);
  });
});

describe('测试数据库事务', () => {
  it('db.transaction 内出现约束错误时回滚此前插入的行', async () => {
    const { db } = await createTestDb();
    expect(() =>
      db.transaction((tx) => {
        tx.insert(accounts).values(account('acc-1')).run();
        tx.insert(accounts).values(account('acc-1')).run();
      }),
    ).toThrow(/UNIQUE constraint failed: accounts\.id/);
    expect(db.select().from(accounts).all()).toEqual([]);
  });

  it('事务内无错误时提交全部写入', async () => {
    const { db } = await createTestDb();
    db.transaction((tx) => {
      tx.insert(accounts).values(account('acc-1')).run();
      tx.insert(accounts).values(account('acc-2')).run();
    });
    expect(db.select().from(accounts).all()).toHaveLength(2);
  });
});
