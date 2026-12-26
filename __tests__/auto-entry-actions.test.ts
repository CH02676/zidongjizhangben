import { createAccount } from '../src/db/repositories/accounts';
import { createCategory } from '../src/db/repositories/categories';
import { listAutoImportRules } from '../src/db/repositories/autoImportRules';
import { createPendingEntry, getPendingEntry } from '../src/db/repositories/pendingEntries';
import { getTransaction } from '../src/db/repositories/transactions';
import {
  confirmPendingEntries, confirmPendingEntry, ignorePendingEntry,
} from '../src/features/auto-entry/actions';
import { getPendingDefaults } from '../src/features/auto-entry/defaults';
import { createTestDb } from './helpers/testDb';

const base = {
  source: 'wechat' as const,
  channel: 'notification' as const,
  type: 'expense' as const,
  amount: 10000,
  merchant: '张三',
  occurredAt: '2026-12-25T12:00:00',
  externalId: null,
  categoryHint: '转账与往来',
};

async function setup() {
  const { db } = await createTestDb();
  const wechat = createAccount(db, { name: '微信零钱', type: 'wechat', initialBalance: 0 });
  const alipay = createAccount(db, { name: '支付宝余额', type: 'alipay', initialBalance: 0 });
  const debit = createAccount(db, { name: '银行卡', type: 'debit', initialBalance: 0 });
  const credit = createAccount(db, { name: '信用卡', type: 'credit', initialBalance: 0 });
  const other = createCategory(db, { name: '其他', kind: 'expense' });
  const food = createCategory(db, { name: '餐饮', kind: 'expense' });
  const transferCat = createCategory(db, { name: '转账与往来', kind: 'expense' });
  const otherIncome = createCategory(db, { name: '其他收入', kind: 'income' });
  return { db, wechat, alipay, debit, credit, other, food, transferCat, otherIncome };
}

describe('待确认动作', () => {
  it('默认确认支出：按提示分类与来源账户落库，并学习规则', async () => {
    const { db, wechat, transferCat } = await setup();
    const pending = createPendingEntry(db, base);
    const tx = confirmPendingEntry(db, pending.id);
    expect(tx).toMatchObject({
      type: 'expense', amount: 10000, categoryId: transferCat.id, accountId: wechat.id,
      merchant: '张三', source: 'wechat', status: 'normal', externalId: null, relatedId: null,
    });
    expect(getTransaction(db, tx.id)?.id).toBe(tx.id);
    expect(getPendingEntry(db, pending.id)?.status).toBe('confirmed');
    const rules = listAutoImportRules(db);
    expect(rules).toHaveLength(1);
    expect(rules[0]).toMatchObject({
      source: 'wechat', matchType: 'merchant', matchValue: '张三',
      categoryId: transferCat.id, accountId: wechat.id, ignore: false, hitCount: 1,
    });
  });

  it('指定分类与账户时使用指定值并写入规则', async () => {
    const { db, alipay, food } = await setup();
    const pending = createPendingEntry(db, { ...base, merchant: '美团', categoryHint: null });
    const tx = confirmPendingEntry(db, pending.id, { categoryId: food.id, accountId: alipay.id });
    expect(tx).toMatchObject({ categoryId: food.id, accountId: alipay.id });
    expect(listAutoImportRules(db)[0]).toMatchObject({ matchValue: '美团', categoryId: food.id, accountId: alipay.id });
  });

  it('默认确认收入使用「其他收入」分类', async () => {
    const { db, wechat, otherIncome } = await setup();
    const pending = createPendingEntry(db, { ...base, type: 'income', merchant: null, categoryHint: null });
    const tx = confirmPendingEntry(db, pending.id);
    expect(tx).toMatchObject({ type: 'income', categoryId: otherIncome.id, accountId: wechat.id });
    expect(listAutoImportRules(db)).toHaveLength(0);
  });

  it('默认确认转账：按商户推荐目标账户，规则记录转出账户且无分类', async () => {
    const { db, wechat, credit } = await setup();
    const pending = createPendingEntry(db, {
      ...base, type: 'transfer', merchant: '信用卡还款', amount: 50000, categoryHint: '转账与往来',
    });
    const tx = confirmPendingEntry(db, pending.id);
    expect(tx).toMatchObject({ type: 'transfer', accountId: wechat.id, toAccountId: credit.id, categoryId: null });
    expect(listAutoImportRules(db)[0]).toMatchObject({ matchValue: '信用卡还款', categoryId: null, accountId: wechat.id });
  });

  it('退款类待确认确认/忽略都不学习商户规则', async () => {
    const { db, wechat, otherIncome } = await setup();
    const pending = createPendingEntry(db, {
      ...base, source: 'app', type: 'income', amount: 5990, merchant: '美团', categoryHint: '退款',
    });
    const tx = confirmPendingEntry(db, pending.id);
    expect(tx).toMatchObject({ type: 'income', amount: 5990, merchant: '美团', source: 'app' });
    expect(listAutoImportRules(db)).toHaveLength(0);

    const ignored = createPendingEntry(db, {
      ...base, source: 'app', type: 'income', amount: 5990, merchant: '美团', categoryHint: '退款', occurredAt: '2026-12-25T13:00:00',
    });
    ignorePendingEntry(db, ignored.id);
    expect(getPendingEntry(db, ignored.id)?.status).toBe('ignored');
    expect(listAutoImportRules(db)).toHaveLength(0);
  });

  it('learn=false 时不写规则', async () => {
    const { db } = await setup();
    const pending = createPendingEntry(db, base);
    confirmPendingEntry(db, pending.id, { learn: false });
    expect(listAutoImportRules(db)).toHaveLength(0);
  });

  it('同商户再次确认时规则 hitCount 累加', async () => {
    const { db } = await setup();
    const first = createPendingEntry(db, { ...base, occurredAt: '2026-12-25T10:00:00' });
    const second = createPendingEntry(db, { ...base, occurredAt: '2026-12-25T11:00:00' });
    confirmPendingEntry(db, first.id);
    confirmPendingEntry(db, second.id);
    const rules = listAutoImportRules(db);
    expect(rules).toHaveLength(1);
    expect(rules[0].hitCount).toBe(2);
    expect(rules[0].categoryId).toBeTruthy();
  });

  it('确认校验：不存在、已处理、缺少账户/分类', async () => {
    const { db, wechat } = await setup();
    expect(() => confirmPendingEntry(db, 'missing')).toThrow('待确认记录不存在');
    const pending = createPendingEntry(db, base);
    confirmPendingEntry(db, pending.id);
    expect(() => confirmPendingEntry(db, pending.id)).toThrow('该记录已处理');

    const onlyAccount = await createTestDb();
    const single = createAccount(onlyAccount.db, { name: '微信零钱', type: 'wechat', initialBalance: 0 });
    const transfer = createPendingEntry(onlyAccount.db, {
      ...base, type: 'transfer', merchant: '信用卡还款',
    });
    expect(getPendingDefaults(onlyAccount.db, transfer)).toEqual({ categoryId: null, accountId: single.id, toAccountId: null });
    expect(() => confirmPendingEntry(onlyAccount.db, transfer.id)).toThrow('请选择转入账户');
    expect(getPendingEntry(onlyAccount.db, transfer.id)?.status).toBe('pending');

    const sameAccountPending = createPendingEntry(db, { ...base, type: 'transfer', merchant: null });
    expect(() => confirmPendingEntry(db, sameAccountPending.id, { toAccountId: wechat.id })).toThrow('转出和转入账户不能相同');
    expect(getPendingEntry(db, sameAccountPending.id)?.status).toBe('pending');
  });

  it('忽略待确认：状态置 ignored 并写入 ignore 规则；无商户时不写规则', async () => {
    const { db } = await setup();
    const pending = createPendingEntry(db, { ...base, merchant: '广告商户' });
    ignorePendingEntry(db, pending.id);
    expect(getPendingEntry(db, pending.id)?.status).toBe('ignored');
    expect(listAutoImportRules(db)[0]).toMatchObject({
      source: 'wechat', matchType: 'merchant', matchValue: '广告商户', ignore: true, categoryId: null, accountId: null, hitCount: 1,
    });

    const noMerchant = createPendingEntry(db, { ...base, merchant: null, occurredAt: '2026-12-25T13:00:00' });
    ignorePendingEntry(db, noMerchant.id);
    expect(getPendingEntry(db, noMerchant.id)?.status).toBe('ignored');
    expect(listAutoImportRules(db)).toHaveLength(1);

    expect(() => ignorePendingEntry(db, 'missing')).toThrow('待确认记录不存在');
    expect(() => ignorePendingEntry(db, pending.id)).toThrow('该记录已处理');
  });

  it('批量确认全部：成功与失败分别计数，失败项保持 pending', async () => {
    const { db } = await createTestDb();
    createAccount(db, { name: '微信零钱', type: 'wechat', initialBalance: 0 });
    createCategory(db, { name: '其他', kind: 'expense' });
    createCategory(db, { name: '其他收入', kind: 'income' });
    const okExpense = createPendingEntry(db, { ...base, merchant: '美团', categoryHint: null });
    const okIncome = createPendingEntry(db, { ...base, type: 'income', merchant: null, amount: 500, occurredAt: '2026-12-25T11:00:00', categoryHint: null });
    const badTransfer = createPendingEntry(db, { ...base, type: 'transfer', merchant: '信用卡还款', occurredAt: '2026-12-25T10:00:00' });

    expect(confirmPendingEntries(db)).toEqual({ confirmed: 2, failed: 1 });
    expect(getPendingEntry(db, okExpense.id)?.status).toBe('confirmed');
    expect(getPendingEntry(db, okIncome.id)?.status).toBe('confirmed');
    expect(getPendingEntry(db, badTransfer.id)?.status).toBe('pending');
  });

  it('批量确认可只确认指定 id', async () => {
    const { db } = await setup();
    const first = createPendingEntry(db, { ...base, merchant: '美团', categoryHint: null });
    const second = createPendingEntry(db, { ...base, merchant: '饿了么', categoryHint: null, occurredAt: '2026-12-25T11:00:00' });
    expect(confirmPendingEntries(db, [first.id])).toEqual({ confirmed: 1, failed: 0 });
    expect(getPendingEntry(db, first.id)?.status).toBe('confirmed');
    expect(getPendingEntry(db, second.id)?.status).toBe('pending');
  });
});
