import { createAccount } from '../src/db/repositories/accounts';
import { createCategory, setCategoryArchived } from '../src/db/repositories/categories';
import { createPendingEntry } from '../src/db/repositories/pendingEntries';
import {
  getPendingDefaults, resolveDefaultAccountId, resolveDefaultCategoryId, suggestTransferTargetId,
} from '../src/features/auto-entry/defaults';
import { createTestDb } from './helpers/testDb';

async function setup() {
  const { db } = await createTestDb();
  const cash = createAccount(db, { name: '现金', type: 'cash', initialBalance: 0 });
  const wechat = createAccount(db, { name: '微信零钱', type: 'wechat', initialBalance: 0 });
  const alipay = createAccount(db, { name: '支付宝余额', type: 'alipay', initialBalance: 0 });
  const debit = createAccount(db, { name: '银行卡', type: 'debit', initialBalance: 0 });
  const credit = createAccount(db, { name: '信用卡', type: 'credit', initialBalance: 0 });
  const other = createCategory(db, { name: '其他', kind: 'expense' });
  const transfer = createCategory(db, { name: '转账与往来', kind: 'expense' });
  const otherIncome = createCategory(db, { name: '其他收入', kind: 'income' });
  const refund = createCategory(db, { name: '退款', kind: 'income' });
  return { db, cash, wechat, alipay, debit, credit, other, transfer, otherIncome, refund };
}

describe('默认归类', () => {
  it('按来源选默认账户，缺失时回退', async () => {
    const { db, cash, wechat, alipay, debit } = await setup();
    expect(resolveDefaultAccountId(db, 'wechat')).toBe(wechat.id);
    expect(resolveDefaultAccountId(db, 'alipay')).toBe(alipay.id);
    expect(resolveDefaultAccountId(db, 'bank')).toBe(debit.id);
    expect(resolveDefaultAccountId(db, 'sms')).toBe(debit.id);

    const { db: empty } = await createTestDb();
    expect(resolveDefaultAccountId(empty, 'wechat')).toBeNull();
    const onlyCash = createAccount(empty, { name: '现金', type: 'cash', initialBalance: 0 });
    expect(resolveDefaultAccountId(empty, 'wechat')).toBe(onlyCash.id);
    expect(cash).toBeTruthy();
  });

  it('按分类提示与类型选默认分类，归档分类不参与', async () => {
    const { db, other, transfer, otherIncome, refund } = await setup();
    expect(resolveDefaultCategoryId(db, 'expense', '转账与往来')).toBe(transfer.id);
    expect(resolveDefaultCategoryId(db, 'expense', null)).toBe(other.id);
    expect(resolveDefaultCategoryId(db, 'expense', '不存在的分类')).toBe(other.id);
    expect(resolveDefaultCategoryId(db, 'income', '退款')).toBe(refund.id);
    expect(resolveDefaultCategoryId(db, 'income', null)).toBe(otherIncome.id);

    setCategoryArchived(db, other.id, true);
    expect(resolveDefaultCategoryId(db, 'expense', null)).toBe(transfer.id);
  });

  it('无分类时返回 null', async () => {
    const { db } = await createTestDb();
    expect(resolveDefaultCategoryId(db, 'expense', null)).toBeNull();
    expect(resolveDefaultCategoryId(db, 'income', '退款')).toBeNull();
  });

  it('suggestTransferTargetId：还款/信用卡 → 优先信用账户；提现/余额宝/零钱通 → 优先借记卡；排除转出账户', async () => {
    const { db, wechat, debit, credit } = await setup();
    expect(suggestTransferTargetId(db, wechat.id, '信用卡还款')).toBe(credit.id);
    expect(suggestTransferTargetId(db, wechat.id, '零钱提现')).toBe(debit.id);
    expect(suggestTransferTargetId(db, credit.id, '信用卡还款')).not.toBe(credit.id);
    const fallback = suggestTransferTargetId(db, wechat.id, '张三');
    expect(fallback).toBeTruthy();
    expect(fallback).not.toBe(wechat.id);
    expect(suggestTransferTargetId(db, wechat.id, null)).toBe(fallback);
  });

  it('suggestTransferTargetId 没有其它账户时返回 null', async () => {
    const { db } = await createTestDb();
    const only = createAccount(db, { name: '微信零钱', type: 'wechat', initialBalance: 0 });
    expect(suggestTransferTargetId(db, only.id, '还款')).toBeNull();
  });

  it('getPendingDefaults 覆盖支出/收入/转账', async () => {
    const { db, wechat, transfer, otherIncome, credit } = await setup();
    const expense = createPendingEntry(db, {
      source: 'wechat', channel: 'notification', type: 'expense', amount: 100, merchant: '张三',
      occurredAt: '2026-12-25T12:00:00', externalId: null, categoryHint: '转账与往来',
    });
    expect(getPendingDefaults(db, expense)).toEqual({ categoryId: transfer.id, accountId: wechat.id, toAccountId: null });

    const income = createPendingEntry(db, {
      source: 'wechat', channel: 'notification', type: 'income', amount: 100, merchant: null,
      occurredAt: '2026-12-25T12:00:00', externalId: null, categoryHint: null,
    });
    expect(getPendingDefaults(db, income)).toEqual({ categoryId: otherIncome.id, accountId: wechat.id, toAccountId: null });

    const transferPending = createPendingEntry(db, {
      source: 'wechat', channel: 'notification', type: 'transfer', amount: 100, merchant: '信用卡还款',
      occurredAt: '2026-12-25T12:00:00', externalId: null, categoryHint: '转账与往来',
    });
    expect(getPendingDefaults(db, transferPending)).toEqual({ categoryId: null, accountId: wechat.id, toAccountId: credit.id });
  });
});
