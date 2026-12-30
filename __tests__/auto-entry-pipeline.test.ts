import { createAccount } from '../src/db/repositories/accounts';
import { createCategory, setCategoryArchived } from '../src/db/repositories/categories';
import { getAutoImportRule, listAutoImportRules, upsertAutoImportRule } from '../src/db/repositories/autoImportRules';
import { listPendingEntries } from '../src/db/repositories/pendingEntries';
import { getSetting } from '../src/db/repositories/settings';
import { createTransaction, getTransaction, listTransactionsByRange } from '../src/db/repositories/transactions';
import { confirmPendingEntry } from '../src/features/auto-entry/actions';
import { processAutoEntryEvent } from '../src/features/auto-entry/pipeline';
import type { AutoEntryEvent } from '../src/features/auto-entry/types';
import { createTestDb } from './helpers/testDb';

function wechatEvent(overrides: Partial<AutoEntryEvent> = {}): AutoEntryEvent {
  return {
    channel: 'notification', packageName: 'com.tencent.mm', title: '微信支付',
    text: '已支付¥12.50', postedAt: '2026-12-25T12:00:00', eventId: 'k1', ...overrides,
  };
}

async function setup() {
  const { db } = await createTestDb();
  const wechat = createAccount(db, { name: '微信零钱', type: 'wechat', initialBalance: 0 });
  const alipay = createAccount(db, { name: '支付宝余额', type: 'alipay', initialBalance: 0 });
  const debit = createAccount(db, { name: '银行卡', type: 'debit', initialBalance: 0 });
  const credit = createAccount(db, { name: '信用卡', type: 'credit', initialBalance: 0 });
  const other = createCategory(db, { name: '其他', kind: 'expense' });
  const transferCat = createCategory(db, { name: '转账与往来', kind: 'expense' });
  const otherIncome = createCategory(db, { name: '其他收入', kind: 'income' });
  const refundCat = createCategory(db, { name: '退款', kind: 'income' });
  return { db, wechat, alipay, debit, credit, other, transferCat, otherIncome, refundCat };
}

describe('自动记账流水线', () => {
  it('未命中规则的微信支付通知进入待确认', async () => {
    const { db } = await setup();
    const outcome = processAutoEntryEvent(db, wechatEvent());
    expect(outcome).toMatchObject({ kind: 'pending', amount: 1250, type: 'expense' });
    const pending = listPendingEntries(db, 'pending');
    expect(pending).toHaveLength(1);
    expect(pending[0]).toMatchObject({
      source: 'wechat', channel: 'notification', type: 'expense', amount: 1250, merchant: null,
      occurredAt: '2026-12-25T12:00:00', externalId: null, categoryHint: null, status: 'pending',
    });
  });

  it('非白名单包名或解析失败的通知被忽略', async () => {
    const { db } = await setup();
    expect(processAutoEntryEvent(db, wechatEvent({ packageName: 'com.other.app' }))).toEqual({ kind: 'ignored', reason: 'filtered' });
    expect(processAutoEntryEvent(db, wechatEvent({ text: '晚上吃什么' }))).toEqual({ kind: 'ignored', reason: 'unparsed' });
    expect(listPendingEntries(db)).toHaveLength(0);
  });

  it('同渠道同金额通知 90 秒内视为两笔，各自进入待确认', async () => {
    const { db } = await setup();
    processAutoEntryEvent(db, wechatEvent());
    expect(processAutoEntryEvent(db, wechatEvent({ postedAt: '2026-12-25T12:00:30' }))).toMatchObject({ kind: 'pending' });
    expect(listPendingEntries(db, 'pending')).toHaveLength(2);
  });

  it('同一渠道 3 秒内同金额重复通知合并为一条并补全商户', async () => {
    const { db } = await setup();
    processAutoEntryEvent(db, wechatEvent({ text: '已支付¥23.80', postedAt: '2026-12-29T18:45:10' }));
    expect(processAutoEntryEvent(db, wechatEvent({ text: '向美团付款¥23.80', postedAt: '2026-12-29T18:45:12' }))).toEqual({ kind: 'ignored', reason: 'duplicate' });
    const pending = listPendingEntries(db, 'pending');
    expect(pending).toHaveLength(1);
    expect(pending[0]).toMatchObject({ channel: 'notification', type: 'expense', amount: 2380, merchant: '美团' });
    // 超过 3 秒的同渠道同金额通知仍视为两笔真实支付
    expect(processAutoEntryEvent(db, wechatEvent({ text: '已支付¥23.80', postedAt: '2026-12-29T18:45:15' }))).toMatchObject({ kind: 'pending' });
    expect(listPendingEntries(db, 'pending')).toHaveLength(2);
  });

  it('跨渠道同金额 90 秒内视为同一笔并补全信息', async () => {
    const { db } = await setup();
    processAutoEntryEvent(db, wechatEvent({ text: '已支付¥12.50', channel: 'notification' }));
    expect(processAutoEntryEvent(db, wechatEvent({ text: '向美团付款¥12.50', channel: 'accessibility', postedAt: '2026-12-25T12:00:30' }))).toEqual({ kind: 'ignored', reason: 'duplicate' });
    const pending = listPendingEntries(db, 'pending');
    expect(pending).toHaveLength(1);
    expect(pending[0]).toMatchObject({ merchant: '美团', channel: 'notification' });
  });

  it('同金额同对方 90 秒内不同单号视为两笔', async () => {
    const { db } = await setup();
    processAutoEntryEvent(db, wechatEvent({ text: '向美团付款¥12.50，交易单号 420000000001' }));
    const second = processAutoEntryEvent(db, wechatEvent({ text: '向美团付款¥12.50，交易单号 420000000002', postedAt: '2026-12-25T12:00:20' }));
    expect(second).toMatchObject({ kind: 'pending' });
    expect(listPendingEntries(db, 'pending')).toHaveLength(2);
  });

  it('同单号重复通知被忽略', async () => {
    const { db } = await setup();
    processAutoEntryEvent(db, wechatEvent({ text: '向美团付款¥12.50，交易单号 420000000001' }));
    expect(processAutoEntryEvent(db, wechatEvent({ text: '向美团付款¥12.50，交易单号 420000000001', postedAt: '2026-12-25T12:05:00' }))).toEqual({ kind: 'ignored', reason: 'duplicate' });
    expect(listPendingEntries(db, 'pending')).toHaveLength(1);
  });

  it('同金额历史流水不再按时间合并；单号与历史流水重复仍忽略', async () => {
    const { db, wechat, other } = await setup();
    createTransaction(db, {
      type: 'expense', amount: 1250, categoryId: other.id, accountId: wechat.id, toAccountId: null,
      occurredAt: '2026-12-25T11:58:00', source: 'wechat', merchant: null,
    });
    expect(processAutoEntryEvent(db, wechatEvent({ postedAt: '2026-12-25T12:00:00' }))).toMatchObject({ kind: 'pending' });
    expect(listPendingEntries(db, 'pending')).toHaveLength(1);

    createTransaction(db, {
      type: 'expense', amount: 8800, categoryId: other.id, accountId: wechat.id, toAccountId: null,
      occurredAt: '2026-12-20T10:00:00', source: 'wechat', externalId: '420000999999', merchant: null,
    });
    expect(processAutoEntryEvent(db, wechatEvent({ text: '已支付¥88.00，交易单号 420000999999' }))).toEqual({ kind: 'ignored', reason: 'duplicate' });
  });

  it('已确认的同金额流水不会吞掉 5 分钟内的下一笔同金额支付', async () => {
    const { db } = await setup();
    const first = processAutoEntryEvent(db, wechatEvent({ postedAt: '2026-12-25T12:00:00' }));
    expect(first).toMatchObject({ kind: 'pending' });
    confirmPendingEntry(db, first.kind === 'pending' ? first.pendingId : '');
    const second = processAutoEntryEvent(db, wechatEvent({ postedAt: '2026-12-25T12:04:00' }));
    expect(second).toMatchObject({ kind: 'pending', amount: 1250, type: 'expense' });
    expect(listPendingEntries(db, 'pending')).toHaveLength(1);
  });

  it('待确认先缺商户后补全：不同渠道重复通知合并时保留更完整信息', async () => {
    const { db } = await setup();
    processAutoEntryEvent(db, wechatEvent({ text: '已支付¥12.50', channel: 'notification' }));
    expect(processAutoEntryEvent(db, wechatEvent({ text: '向美团付款¥12.50', channel: 'accessibility', postedAt: '2026-12-25T12:00:30' }))).toEqual({ kind: 'ignored', reason: 'duplicate' });
    const pending = listPendingEntries(db, 'pending');
    expect(pending).toHaveLength(1);
    expect(pending[0]).toMatchObject({ merchant: '美团', channel: 'notification' });
  });

  it('命中 ignore 规则直接丢弃', async () => {
    const { db } = await setup();
    upsertAutoImportRule(db, { source: 'wechat', matchType: 'merchant', matchValue: '美团', categoryId: null, accountId: null, ignore: true });
    expect(processAutoEntryEvent(db, wechatEvent({ text: '向美团付款¥35.00' }))).toEqual({ kind: 'ignored', reason: 'rule' });
    expect(listPendingEntries(db)).toHaveLength(0);
    expect(listPendingEntries(db, 'pending')).toHaveLength(0);
  });

  it('命中分类规则直接落库并累加 hitCount，账户为空时用来源默认账户', async () => {
    const { db, wechat, transferCat } = await setup();
    const rule = upsertAutoImportRule(db, { source: 'wechat', matchType: 'merchant', matchValue: '美团', categoryId: transferCat.id, accountId: null, ignore: false });
    const outcome = processAutoEntryEvent(db, wechatEvent({ text: '向美团付款¥35.00' }));
    expect(outcome).toMatchObject({ kind: 'recorded', amount: 3500, type: 'expense' });
    const tx = getTransaction(db, outcome.kind === 'recorded' ? outcome.transactionId : '');
    expect(tx).toMatchObject({
      type: 'expense', amount: 3500, categoryId: transferCat.id, accountId: wechat.id,
      source: 'wechat', merchant: '美团', status: 'normal', externalId: null, relatedId: null,
    });
    expect(getAutoImportRule(db, rule.id)?.hitCount).toBe(2);
    expect(listPendingEntries(db, 'pending')).toHaveLength(0);
  });

  it('规则指定的账户优先于来源默认账户', async () => {
    const { db, alipay, transferCat } = await setup();
    upsertAutoImportRule(db, { source: 'wechat', matchType: 'merchant', matchValue: '美团', categoryId: transferCat.id, accountId: alipay.id, ignore: false });
    const outcome = processAutoEntryEvent(db, wechatEvent({ text: '向美团付款¥35.00' }));
    const tx = getTransaction(db, outcome.kind === 'recorded' ? outcome.transactionId : '');
    expect(tx?.accountId).toBe(alipay.id);
  });

  it('规则指向已归档分类时降级进待确认且不累加 hitCount', async () => {
    const { db, other, wechat } = await setup();
    const rule = upsertAutoImportRule(db, { source: 'wechat', matchType: 'merchant', matchValue: '美团', categoryId: other.id, accountId: null, ignore: false });
    setCategoryArchived(db, other.id, true);
    expect(processAutoEntryEvent(db, wechatEvent({ text: '向美团付款¥35.00' }))).toMatchObject({ kind: 'pending' });
    expect(getAutoImportRule(db, rule.id)?.hitCount).toBe(1);
    expect(listPendingEntries(db, 'pending')[0]).toMatchObject({ merchant: '美团' });
  });

  it('转账规则命中时生成账户间转账', async () => {
    const { db, wechat, credit } = await setup();
    upsertAutoImportRule(db, { source: 'wechat', matchType: 'merchant', matchValue: '招行信用卡', categoryId: null, accountId: wechat.id, ignore: false });
    const outcome = processAutoEntryEvent(db, wechatEvent({ text: '信用卡还款成功¥500.00，商户：招行信用卡' }));
    expect(outcome).toMatchObject({ kind: 'recorded', amount: 50000, type: 'transfer' });
    const tx = getTransaction(db, outcome.kind === 'recorded' ? outcome.transactionId : '');
    expect(tx).toMatchObject({ type: 'transfer', categoryId: null, accountId: wechat.id, toAccountId: credit.id, merchant: '招行信用卡' });
  });

  it('退款通知按普通收入进入待确认，不改动原支出流水', async () => {
    const { db, wechat, other } = await setup();
    const original = createTransaction(db, {
      type: 'expense', amount: 1200, categoryId: other.id, accountId: wechat.id, toAccountId: null,
      occurredAt: '2026-12-20T10:00:00', source: 'wechat', merchant: '美团',
    });
    const outcome = processAutoEntryEvent(db, wechatEvent({ text: '已退款¥12.00' }));
    expect(outcome).toMatchObject({ kind: 'pending', type: 'income', amount: 1200 });
    expect(getTransaction(db, original.id)?.status).toBe('normal');
    const pending = listPendingEntries(db, 'pending');
    expect(pending).toHaveLength(1);
    expect(pending[0]).toMatchObject({ type: 'income', amount: 1200, categoryHint: '退款', source: 'wechat' });
  });

  it('美团订单支付通知与微信支付通知跨来源合并，补齐商户', async () => {
    const { db } = await setup();
    processAutoEntryEvent(db, wechatEvent({ text: '已支付¥60.10', postedAt: '2026-12-26T12:00:00' }));
    const appOutcome = processAutoEntryEvent(db, {
      channel: 'notification', packageName: 'com.sankuai.meituan',
      title: '您已成功付款60.10元', text: '您的美团订单已支付成功，点击查看详情>', postedAt: '2026-12-26T12:00:03',
    });
    expect(appOutcome).toEqual({ kind: 'ignored', reason: 'duplicate' });
    const pending = listPendingEntries(db, 'pending');
    expect(pending).toHaveLength(1);
    expect(pending[0]).toMatchObject({ source: 'wechat', type: 'expense', amount: 6010, merchant: '美团' });
  });

  it('已确认的微信支付流水不会因美团订单通知重复记账', async () => {
    const { db } = await setup();
    const first = processAutoEntryEvent(db, wechatEvent({ text: '已支付¥60.10', postedAt: '2026-12-26T12:00:00' }));
    expect(first).toMatchObject({ kind: 'pending' });
    confirmPendingEntry(db, first.kind === 'pending' ? first.pendingId : '');
    const appOutcome = processAutoEntryEvent(db, {
      channel: 'notification', packageName: 'com.sankuai.meituan',
      title: '您已成功付款60.10元', text: '您的美团订单已支付成功，点击查看详情>', postedAt: '2026-12-26T12:00:20',
    });
    expect(appOutcome).toEqual({ kind: 'ignored', reason: 'duplicate' });
    expect(listTransactionsByRange(db, '2026-12-26T00:00:00', '2026-12-27T00:00:00')).toHaveLength(1);
  });

  it('消费类 App 退款通知按收入进入待确认，不改动原支出流水', async () => {
    const { db, wechat, other } = await setup();
    const original = createTransaction(db, {
      type: 'expense', amount: 6010, categoryId: other.id, accountId: wechat.id, toAccountId: null,
      occurredAt: '2026-12-26T11:50:00', source: 'wechat', merchant: null,
    });
    const outcome = processAutoEntryEvent(db, {
      channel: 'notification', packageName: 'com.sankuai.meituan', title: '退款通知',
      text: '您有一笔60.10元的退款，点击查看详情！', postedAt: '2026-12-26T11:55:00',
    });
    expect(outcome).toMatchObject({ kind: 'pending', type: 'income', amount: 6010 });
    expect(getTransaction(db, original.id)?.status).toBe('normal');
    const pending = listPendingEntries(db, 'pending');
    expect(pending).toHaveLength(1);
    expect(pending[0]).toMatchObject({
      source: 'app', type: 'income', amount: 6010, merchant: '美团', categoryHint: '退款',
    });
  });

  it('微信 OCR 账单详情使用支付时间入待确认；同一账单再次打开不重复', async () => {
    const { db } = await setup();
    const text = [
      '交易详情', '美团', '-59.90', '当前状态', '支付成功',
      '支付时间', '2026年12月26日 14:20:00', '交易单号', '450000238202612265890895525',
    ].join('\n');
    const first = processAutoEntryEvent(db, {
      channel: 'accessibility', packageName: 'com.tencent.mm', title: '', text,
      postedAt: '2026-12-26T15:07:00',
    });
    expect(first).toMatchObject({ kind: 'pending', type: 'expense', amount: 5990 });
    expect(listPendingEntries(db, 'pending')[0]).toMatchObject({
      source: 'wechat', channel: 'accessibility', amount: 5990, merchant: '美团',
      occurredAt: '2026-12-26T14:20:00', externalId: '450000238202612265890895525',
    });
    expect(processAutoEntryEvent(db, {
      channel: 'accessibility', packageName: 'com.tencent.mm', title: '', text,
      postedAt: '2026-12-26T15:08:00',
    })).toEqual({ kind: 'ignored', reason: 'duplicate' });
    expect(listPendingEntries(db, 'pending')).toHaveLength(1);
  });

  it('同一笔 OCR 后续补全支付时间与单号时更新已有待确认', async () => {
    const { db } = await setup();
    processAutoEntryEvent(db, {
      channel: 'accessibility', packageName: 'com.tencent.mm', title: '',
      text: ['支付成功', '¥59.90', '收款方', '美团'].join('\n'),
      postedAt: '2026-12-26T15:23:48',
    });
    const full = [
      '交易详情', '美团', '-59.90', '当前状态', '支付成功',
      '支付时间', '2026年12月26日 15:23:40', '交易单号', '4500000623202612262846144229',
    ].join('\n');
    expect(processAutoEntryEvent(db, {
      channel: 'accessibility', packageName: 'com.tencent.mm', title: '', text: full,
      postedAt: '2026-12-26T15:23:52',
    })).toEqual({ kind: 'ignored', reason: 'duplicate' });
    const pending = listPendingEntries(db, 'pending');
    expect(pending).toHaveLength(1);
    expect(pending[0]).toMatchObject({
      amount: 5990, merchant: '美团', occurredAt: '2026-12-26T15:23:40', externalId: '4500000623202612262846144229',
    });
  });

  it('微信 OCR 旧账单：超过 7 天忽略；已落账同金额同时间流水不重复生成', async () => {
    const { db, wechat, other } = await setup();
    const oldText = [
      '交易详情', '美团', '-11.00', '当前状态', '支付成功',
      '支付时间', '2026年12月10日 08:00:00',
    ].join('\n');
    expect(processAutoEntryEvent(db, {
      channel: 'accessibility', packageName: 'com.tencent.mm', title: '', text: oldText,
      postedAt: '2026-12-26T15:07:00',
    })).toEqual({ kind: 'ignored', reason: 'stale' });

    createTransaction(db, {
      type: 'expense', amount: 5990, categoryId: other.id, accountId: wechat.id, toAccountId: null,
      occurredAt: '2026-12-26T14:20:05', note: null, merchant: '美团', source: 'wechat',
    });
    const billText = [
      '交易详情', '美团', '-59.90', '当前状态', '支付成功',
      '支付时间', '2026年12月26日 14:20:00',
    ].join('\n');
    expect(processAutoEntryEvent(db, {
      channel: 'accessibility', packageName: 'com.tencent.mm', title: '', text: billText,
      postedAt: '2026-12-26T15:07:00',
    })).toEqual({ kind: 'ignored', reason: 'duplicate' });
    expect(listPendingEntries(db, 'pending')).toHaveLength(0);
    expect(listTransactionsByRange(db, '2026-12-26T00:00:00', '2026-12-27T00:00:00')).toHaveLength(1);
  });

  it('退款通知即使命中已有规则也强制进入待确认，不自动落账', async () => {
    const { db, refundCat, debit } = await setup();
    const rule = upsertAutoImportRule(db, {
      source: 'app', matchType: 'merchant', matchValue: '美团', categoryId: refundCat.id, accountId: debit.id, ignore: false,
    });
    const hitsBefore = rule.hitCount;
    const outcome = processAutoEntryEvent(db, {
      channel: 'notification', packageName: 'com.sankuai.meituan', title: '退款通知',
      text: '您有一笔59.90元的退款，点击查看详情！', postedAt: '2026-12-26T15:10:00',
    });
    expect(outcome).toMatchObject({ kind: 'pending', type: 'income', amount: 5990 });
    expect(listTransactionsByRange(db, '2026-12-26T00:00:00', '2026-12-27T00:00:00')).toHaveLength(0);
    expect(listAutoImportRules(db).find((r) => r.source === 'app')?.hitCount).toBe(hitsBefore);
    expect(listPendingEntries(db, 'pending')[0]).toMatchObject({ source: 'app', merchant: '美团', categoryHint: '退款' });
  });

  it('退款通知与微信/支付宝退款页面同金额 90 秒内跨来源不重复', async () => {
    const { db, wechat, otherIncome } = await setup();
    processAutoEntryEvent(db, {
      channel: 'notification', packageName: 'com.sankuai.meituan', title: '退款通知',
      text: '您有一笔59.90元的退款，点击查看详情！', postedAt: '2026-12-26T15:24:29',
    });
    const wechatRefund = processAutoEntryEvent(db, {
      channel: 'accessibility', packageName: 'com.tencent.mm', title: '',
      text: ['退款成功', '-59.90', '支付时间', '2026年12月26日 15:24:29'].join('\n'),
      postedAt: '2026-12-26T15:25:33',
    });
    expect(wechatRefund).toEqual({ kind: 'ignored', reason: 'duplicate' });
    expect(listPendingEntries(db, 'pending')).toHaveLength(1);

    // 已确认的退款流水同样能与稍后打开的退款页面合并
    const pending = listPendingEntries(db, 'pending')[0];
    confirmPendingEntry(db, pending.id, { categoryId: otherIncome.id, accountId: wechat.id, learn: false });
    const again = processAutoEntryEvent(db, {
      channel: 'accessibility', packageName: 'com.tencent.mm', title: '',
      text: ['退款成功', '-59.90', '支付时间', '2026年12月26日 15:24:29'].join('\n'),
      postedAt: '2026-12-26T15:25:40',
    });
    expect(again).toEqual({ kind: 'ignored', reason: 'duplicate' });
    expect(listTransactionsByRange(db, '2026-12-26T00:00:00', '2026-12-27T00:00:00')).toHaveLength(1);
  });

  it('消费类 App 退款找不到原流水时按收入进入待确认', async () => {
    const { db } = await setup();
    const outcome = processAutoEntryEvent(db, {
      channel: 'notification', packageName: 'com.sankuai.meituan', title: '退款通知',
      text: '您有一笔60.10元的退款，点击查看详情！', postedAt: '2026-12-26T11:55:00',
    });
    expect(outcome).toMatchObject({ kind: 'pending', type: 'income', amount: 6010 });
    expect(listPendingEntries(db, 'pending')[0]).toMatchObject({
      source: 'app', type: 'income', merchant: '美团', categoryHint: '退款',
    });
  });

  it('检测到微信隐藏通知时记录提示标记，恢复可见支付通知后清除', async () => {
    const { db } = await setup();
    expect(processAutoEntryEvent(db, wechatEvent({ title: '微信', text: '1个联系人发来1条消息' }))).toEqual({ kind: 'ignored', reason: 'unparsed' });
    expect(getSetting(db, 'wechat_notice_hidden_detected')).toBe('1');
    expect(processAutoEntryEvent(db, wechatEvent({ text: '已支付¥0.01' }))).toMatchObject({ kind: 'pending', amount: 1 });
    expect(getSetting(db, 'wechat_notice_hidden_detected')).toBe('0');
  });

  it('微信无障碍 OCR 多行文本（无通知详情）进入待确认', async () => {
    const { db } = await setup();
    const outcome = processAutoEntryEvent(db, {
      channel: 'accessibility', packageName: 'com.tencent.mm', title: '',
      text: ['支付成功', '0.01', '摇一摇,有优惠', '完成', '曹红(*红)'].join('\n'),
      postedAt: '2026-12-26T14:30:00',
    });
    expect(outcome).toMatchObject({ kind: 'pending', type: 'expense', amount: 1 });
    expect(listPendingEntries(db, 'pending')[0]).toMatchObject({
      source: 'wechat', channel: 'accessibility', type: 'expense', amount: 1, merchant: '曹红(*红)',
    });
  });

  it('隐藏通知不解析，无障碍凭证文本兜底进入待确认并学习收款方规则', async () => {
    const { db } = await setup();
    const hidden = processAutoEntryEvent(db, wechatEvent({ title: '微信', text: '1个联系人发来1条消息' }));
    expect(hidden).toEqual({ kind: 'ignored', reason: 'unparsed' });
    const outcome = processAutoEntryEvent(db, {
      channel: 'accessibility', packageName: 'com.tencent.mm', title: '',
      text: '微信支付凭证 使用零钱支付 ¥ 0.01 收款方 曹光乾 交易状态 支付成功，对方已收款 查看账单详情',
      postedAt: '2026-12-26T12:00:05',
    });
    expect(outcome).toMatchObject({ kind: 'pending', amount: 1, type: 'expense' });
    const pending = listPendingEntries(db, 'pending');
    expect(pending).toHaveLength(1);
    expect(pending[0]).toMatchObject({ source: 'wechat', channel: 'accessibility', type: 'expense', amount: 1, merchant: '曹光乾' });
    confirmPendingEntry(db, pending[0].id);
    expect(listAutoImportRules(db)[0]).toMatchObject({ source: 'wechat', matchType: 'merchant', matchValue: '曹光乾' });
  });

  it('通知与无障碍描述同一笔支付时跨渠道合并并补全商户', async () => {
    const { db } = await setup();
    processAutoEntryEvent(db, wechatEvent({ text: '已支付¥0.01', postedAt: '2026-12-26T12:00:00' }));
    const accOutcome = processAutoEntryEvent(db, {
      channel: 'accessibility', packageName: 'com.tencent.mm', title: '',
      text: '微信支付凭证 使用零钱支付 ¥ 0.01 收款方 曹光乾 交易状态 支付成功，对方已收款',
      postedAt: '2026-12-26T12:00:10',
    });
    expect(accOutcome).toEqual({ kind: 'ignored', reason: 'duplicate' });
    const pending = listPendingEntries(db, 'pending');
    expect(pending).toHaveLength(1);
    expect(pending[0]).toMatchObject({ source: 'wechat', channel: 'notification', amount: 1, merchant: '曹光乾' });
  });

  it('支付宝银行卡付款：银行通知 + 支付宝通知 + 两次无障碍快照只生成一条待确认', async () => {
    const { db } = await setup();
    const bank = processAutoEntryEvent(db, {
      channel: 'notification', packageName: 'com.icbc', title: '工商银行',
      text: '您尾号1234的储蓄卡支出人民币0.01元', postedAt: '2026-12-26T13:39:31',
    });
    const alipay = processAutoEntryEvent(db, {
      channel: 'notification', packageName: 'com.eg.android.AlipayGphone', title: '支付宝',
      text: '付款成功¥0.01', postedAt: '2026-12-26T13:39:32',
    });
    const acc1 = processAutoEntryEvent(db, {
      channel: 'accessibility', packageName: 'com.eg.android.AlipayGphone', title: '',
      text: '支付成功 ¥0.01 付款方式 余额宝', postedAt: '2026-12-26T13:39:35',
    });
    const acc2 = processAutoEntryEvent(db, {
      channel: 'accessibility', packageName: 'com.eg.android.AlipayGphone', title: '',
      text: '支付成功 ¥0.01 付款方式 余额宝', postedAt: '2026-12-26T13:39:38',
    });
    expect(bank).toMatchObject({ kind: 'pending', type: 'expense', amount: 1 });
    expect(alipay).toEqual({ kind: 'ignored', reason: 'duplicate' });
    expect(acc1).toEqual({ kind: 'ignored', reason: 'duplicate' });
    expect(acc2).toEqual({ kind: 'ignored', reason: 'duplicate' });
    const pending = listPendingEntries(db, 'pending');
    expect(pending).toHaveLength(1);
    expect(pending[0]).toMatchObject({ source: 'bank', type: 'expense', amount: 1 });
  });

  it('无障碍同页面多次快照（相同 eventKey）合并；不同页面同金额红包各自入待确认', async () => {
    const { db } = await setup();
    const page1 = {
      channel: 'accessibility' as const, packageName: 'com.tencent.mm', title: '',
      text: ['微信红包', '¥0.01', '已存入零钱'].join('\n'), eventId: 'ocr-1-2',
    };
    processAutoEntryEvent(db, { ...page1, postedAt: '2026-12-26T13:40:00' });
    const samePage = processAutoEntryEvent(db, { ...page1, postedAt: '2026-12-26T13:40:05' });
    expect(samePage).toEqual({ kind: 'ignored', reason: 'duplicate' });

    const page2 = processAutoEntryEvent(db, { ...page1, eventId: 'ocr-2-3', postedAt: '2026-12-26T13:40:30' });
    expect(page2).toMatchObject({ kind: 'pending', amount: 1, type: 'income' });
    const pending = listPendingEntries(db, 'pending');
    expect(pending).toHaveLength(2);
    expect(pending.every((p) => p.type === 'income' && p.amount === 1 && p.categoryHint === '红包')).toBe(true);
  });

  it('红包详情页加载抖动/重复点开（含领取状态变化）只生成一条支出待确认', async () => {
    const { db } = await setup();
    const waiting = {
      channel: 'accessibility' as const, packageName: 'com.tencent.mm', title: '',
      text: ['Ttkl的红包', '恭喜发财，大吉大利', '0.01元', '未领取', '未领取的红包，将于24小时后发起退款'].join('\n'),
    };
    const claimed = {
      channel: 'accessibility' as const, packageName: 'com.tencent.mm', title: '',
      text: ['Ttkl的红包', '恭喜发财，大吉大利', '红包金额0.01元', '已被领完', '时天宇领取了你的红包'].join('\n'),
    };
    processAutoEntryEvent(db, { ...waiting, eventId: 'ocr-12771-8', postedAt: '2026-12-28T11:11:21' });
    processAutoEntryEvent(db, { ...waiting, eventId: 'ocr-12775-12', postedAt: '2026-12-28T11:11:38' });
    processAutoEntryEvent(db, { ...claimed, eventId: 'ocr-12787-23', postedAt: '2026-12-28T11:12:03' });
    processAutoEntryEvent(db, { ...waiting, eventId: 'ocr-12791-27', postedAt: '2026-12-28T11:12:11' });
    const pending = listPendingEntries(db, 'pending');
    expect(pending).toHaveLength(1);
    expect(pending[0]).toMatchObject({ type: 'expense', amount: 1, merchant: null, categoryHint: '红包' });
  });

  it('发出红包确认落账后 10 分钟内再点详情不再新增记录；混入旧退款文案也不生成加钱记录', async () => {
    const { db, other, wechat } = await setup();
    const sent = processAutoEntryEvent(db, {
      channel: 'accessibility', packageName: 'com.tencent.mm', title: '',
      text: 'Ttkl的红包 恭喜发财，大吉大利 红包金额0.01元 等待对方领取 未领取的红包，将于24小时后发起退款',
      eventId: '12927-2', postedAt: '2026-12-28T11:34:26',
    });
    expect(sent).toMatchObject({ kind: 'pending', type: 'expense', amount: 1 });
    confirmPendingEntry(db, sent.kind === 'pending' ? sent.pendingId : '', {
      categoryId: other.id, accountId: wechat.id, learn: false,
    });
    // 点击详情：一个事件混入旧转账退款文案，另一个是正常红包页
    processAutoEntryEvent(db, {
      channel: 'accessibility', packageName: 'com.tencent.mm', title: '',
      text: 'Ttkl的红包 恭喜发财，大吉大利 红包金额0.01元 等待对方领取 转账 ¥0.01 已退还',
      eventId: '12958-42', postedAt: '2026-12-28T11:36:38',
    });
    processAutoEntryEvent(db, {
      channel: 'accessibility', packageName: 'com.tencent.mm', title: '',
      text: 'Ttkl的红包 恭喜发财，大吉大利 红包金额0.01元 等待对方领取',
      eventId: '12959-42', postedAt: '2026-12-28T11:36:38',
    });
    expect(listPendingEntries(db, 'pending')).toHaveLength(0);
  });

  it('10 分钟内连发两笔同金额红包各自记账，点开详情页不再新增', async () => {
    const { db } = await setup();
    const first = processAutoEntryEvent(db, {
      channel: 'accessibility', packageName: 'com.tencent.mm', title: '',
      text: '红包已发出¥0.01', eventId: 'rp-1000-1', postedAt: '2026-12-28T13:00:00',
    });
    const second = processAutoEntryEvent(db, {
      channel: 'accessibility', packageName: 'com.tencent.mm', title: '',
      text: '红包已发出¥0.01', eventId: 'rp-2000-2', postedAt: '2026-12-28T13:00:30',
    });
    expect(first).toMatchObject({ kind: 'pending', type: 'expense', amount: 1 });
    expect(second).toMatchObject({ kind: 'pending', type: 'expense', amount: 1 });
    const detail1 = processAutoEntryEvent(db, {
      channel: 'accessibility', packageName: 'com.tencent.mm', title: '',
      text: 'Ttkl的红包 恭喜发财，大吉大利 红包金额0.01元 等待对方领取',
      eventId: '13000-3', postedAt: '2026-12-28T13:00:45',
    });
    const detail2 = processAutoEntryEvent(db, {
      channel: 'accessibility', packageName: 'com.tencent.mm', title: '',
      text: 'Ttkl的红包 恭喜发财，大吉大利 红包金额0.01元 已被领完',
      eventId: '13005-5', postedAt: '2026-12-28T13:01:10',
    });
    expect(detail1).toEqual({ kind: 'ignored', reason: 'duplicate' });
    expect(detail2).toEqual({ kind: 'ignored', reason: 'duplicate' });
    const pending = listPendingEntries(db, 'pending');
    expect(pending).toHaveLength(2);
    expect(pending.every((p) => p.type === 'expense' && p.amount === 1 && p.categoryHint === '红包')).toBe(true);
  });

  it('未领取红包页 OCR 漏读「等待对方领取」只剩未来退款提示时仍只记一条支出，不生成退款收入', async () => {
    const { db } = await setup();
    processAutoEntryEvent(db, {
      channel: 'accessibility', packageName: 'com.tencent.mm', title: '',
      text: ['Ttkl的红包', '0.01元', '未领取', '将于24小时后发起退款'].join('\n'),
      eventId: 'ocr-12865-18', postedAt: '2026-12-28T11:24:57',
    });
    processAutoEntryEvent(db, {
      channel: 'accessibility', packageName: 'com.tencent.mm', title: '',
      text: 'Ttkl的红包 恭喜发财，大吉大利 0.01元 未领取 将于24小时后发起退款',
      eventId: '12870-23', postedAt: '2026-12-28T11:25:06',
    });
    const pending = listPendingEntries(db, 'pending');
    expect(pending).toHaveLength(1);
    expect(pending[0]).toMatchObject({ type: 'expense', amount: 1, merchant: null, categoryHint: '红包' });
  });

  it('无障碍同页面多次快照只生成一条待确认，使用余额宝付款不误判为转账', async () => {
    const { db } = await setup();
    processAutoEntryEvent(db, {
      channel: 'accessibility', packageName: 'com.eg.android.AlipayGphone', title: '',
      text: '支付成功 ¥18.00 付款方式 余额宝 收款方 盒马', postedAt: '2026-12-26T13:40:00',
    });
    const again = processAutoEntryEvent(db, {
      channel: 'accessibility', packageName: 'com.eg.android.AlipayGphone', title: '',
      text: '支付成功 ¥18.00 付款方式 余额宝 收款方 盒马', postedAt: '2026-12-26T13:40:05',
    });
    expect(again).toEqual({ kind: 'ignored', reason: 'duplicate' });
    const pending = listPendingEntries(db, 'pending');
    expect(pending).toHaveLength(1);
    expect(pending[0]).toMatchObject({ source: 'alipay', channel: 'accessibility', type: 'expense', amount: 1800, merchant: '盒马' });
  });

  it('个人转账默认支出进待确认并提示「转账与往来」；本人账户关键词记为 transfer', async () => {
    const { db } = await setup();
    processAutoEntryEvent(db, wechatEvent({ text: '你已转账给张三¥100.00', postedAt: '2026-12-25T12:00:00' }));
    processAutoEntryEvent(db, wechatEvent({ text: '信用卡还款成功¥500.00', postedAt: '2026-12-25T12:10:00' }));
    const pending = listPendingEntries(db, 'pending');
    expect(pending.find((p) => p.amount === 10000)).toMatchObject({ type: 'expense', merchant: '张三', categoryHint: '转账与往来' });
    expect(pending.find((p) => p.amount === 50000)).toMatchObject({ type: 'transfer', categoryHint: '转账与往来' });
  });
});
