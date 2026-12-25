import {
  createTransaction, getTransaction, getTransactionByExternalId, setTransactionStatus,
} from '../src/db/repositories/transactions';
import { createAccount } from '../src/db/repositories/accounts';
import { createCategory } from '../src/db/repositories/categories';
import { createTestDb } from './helpers/testDb';

async function setup() {
  const { db } = await createTestDb();
  const wechat = createAccount(db, { name: '微信零钱', type: 'wechat', initialBalance: 0 });
  const food = createCategory(db, { name: '餐饮', kind: 'expense' });
  return { db, wechat, food };
}

describe('transactions 自动记账字段', () => {
  it('写入 source/externalId/merchant/status/relatedId，默认仍为 manual/normal', async () => {
    const { db, wechat, food } = await setup();
    const manual = createTransaction(db, { type: 'expense', amount: 100, categoryId: food.id, accountId: wechat.id, toAccountId: null, occurredAt: '2026-12-25T12:00:00' });
    expect(manual).toMatchObject({ source: 'manual', externalId: null, merchant: null, status: 'normal', relatedId: null });

    const auto = createTransaction(db, {
      type: 'expense', amount: 2500, categoryId: food.id, accountId: wechat.id, toAccountId: null,
      occurredAt: '2026-12-25T12:00:00', source: 'wechat', externalId: 'wx-001', merchant: '美团', status: 'normal', relatedId: null,
    });
    expect(getTransaction(db, auto.id)).toMatchObject({ source: 'wechat', externalId: 'wx-001', merchant: '美团' });
    expect(getTransactionByExternalId(db, 'wx-001')?.id).toBe(auto.id);
  });

  it('按单号查重：重复单号抛错，空单号返回 null', async () => {
    const { db, wechat, food } = await setup();
    expect(getTransactionByExternalId(db, '')).toBeNull();
    expect(getTransactionByExternalId(db, 'missing')).toBeNull();
    const base = { type: 'expense' as const, amount: 100, categoryId: food.id, accountId: wechat.id, toAccountId: null, occurredAt: '2026-12-25T12:00:00' };
    createTransaction(db, { ...base, source: 'alipay', externalId: 'ali-1' });
    expect(() => createTransaction(db, { ...base, source: 'alipay', externalId: 'ali-1' })).toThrow('交易单号已存在');
  });

  it('校验来源与状态白名单', async () => {
    const { db, wechat, food } = await setup();
    const base = { type: 'expense' as const, amount: 100, categoryId: food.id, accountId: wechat.id, toAccountId: null, occurredAt: '2026-12-25T12:00:00' };
    expect(() => createTransaction(db, { ...base, source: 'unknown' })).toThrow('来源不正确');
    expect(() => createTransaction(db, { ...base, status: 'weird' })).toThrow('状态不正确');
    expect(() => createTransaction(db, { ...base, externalId: '   ' })).toThrow('交易单号格式不正确');
  });

  it('setTransactionStatus 更新状态并校验存在性与状态值', async () => {
    const { db, wechat, food } = await setup();
    const tx = createTransaction(db, { type: 'expense', amount: 100, categoryId: food.id, accountId: wechat.id, toAccountId: null, occurredAt: '2026-12-25T12:00:00' });
    setTransactionStatus(db, tx.id, 'refunded');
    expect(getTransaction(db, tx.id)?.status).toBe('refunded');
    expect(() => setTransactionStatus(db, tx.id, 'weird')).toThrow('状态不正确');
    expect(() => setTransactionStatus(db, 'missing', 'refunded')).toThrow('记录不存在');
  });
});
