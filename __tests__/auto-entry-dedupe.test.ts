import {
  DEDUPE_PENDING_WINDOW_MS, DEDUPE_TRANSACTION_WINDOW_MS, SAME_CHANNEL_OUTFLOW_DEDUPE_WINDOW_MS,
  findDuplicate, isDuplicateCandidate, sourceGroup, type DedupeCandidate, type DedupeTarget,
} from '../src/features/auto-entry/dedupe';

function target(overrides: Partial<DedupeTarget> = {}): DedupeTarget {
  return {
    id: 't1', source: 'wechat', type: 'expense', amount: 1250, merchant: '美团',
    externalId: null, occurredAt: '2026-12-25T12:00:00', ...overrides,
  };
}

function candidate(overrides: Partial<DedupeCandidate> = {}): DedupeCandidate {
  return {
    source: 'wechat', type: 'expense', amount: 1250, merchant: '美团',
    externalId: null, occurredAt: '2026-12-25T12:01:00', ...overrides,
  };
}

describe('去重规则', () => {
  it('来源分组：微信系 / 支付宝系 / 银行-SMS 系；manual 无分组', () => {
    expect(sourceGroup('wechat')).toBe('wechat');
    expect(sourceGroup('alipay')).toBe('alipay');
    expect(sourceGroup('bank')).toBe('bank');
    expect(sourceGroup('sms')).toBe('bank');
    expect(sourceGroup('manual')).toBeNull();
    expect(sourceGroup('csv')).toBeNull();
  });

  it('同来源组、同金额、同方向、90 秒内视为同一笔', () => {
    expect(isDuplicateCandidate(candidate(), target(), DEDUPE_PENDING_WINDOW_MS)).toBe(true);
    expect(isDuplicateCandidate(candidate({ source: 'bank' }), target({ source: 'sms' }), DEDUPE_PENDING_WINDOW_MS)).toBe(true);
  });

  it('90 秒边界：恰好 90 秒算重复，91 秒不算', () => {
    expect(isDuplicateCandidate(candidate({ occurredAt: '2026-12-25T12:01:30' }), target(), DEDUPE_PENDING_WINDOW_MS)).toBe(true);
    expect(isDuplicateCandidate(candidate({ occurredAt: '2026-12-25T12:01:31' }), target(), DEDUPE_PENDING_WINDOW_MS)).toBe(false);
  });

  it('5 分钟流水窗口', () => {
    expect(isDuplicateCandidate(candidate({ occurredAt: '2026-12-25T12:05:00' }), target(), DEDUPE_TRANSACTION_WINDOW_MS)).toBe(true);
    expect(isDuplicateCandidate(candidate({ occurredAt: '2026-12-25T12:05:01' }), target(), DEDUPE_TRANSACTION_WINDOW_MS)).toBe(false);
  });

  it('来源组、方向、金额、商户任一不匹配则不合并', () => {
    expect(isDuplicateCandidate(candidate({ source: 'alipay' }), target(), DEDUPE_PENDING_WINDOW_MS)).toBe(false);
    expect(isDuplicateCandidate(candidate({ type: 'income' }), target(), DEDUPE_PENDING_WINDOW_MS)).toBe(false);
    expect(isDuplicateCandidate(candidate({ amount: 1251 }), target(), DEDUPE_PENDING_WINDOW_MS)).toBe(false);
    expect(isDuplicateCandidate(candidate({ merchant: '饿了么' }), target(), DEDUPE_PENDING_WINDOW_MS)).toBe(false);
  });

  it('商户为空视为兼容；大小写与首尾空格归一化', () => {
    expect(isDuplicateCandidate(candidate({ merchant: null }), target(), DEDUPE_PENDING_WINDOW_MS)).toBe(true);
    expect(isDuplicateCandidate(candidate({ merchant: ' 美团 ' }), target({ merchant: '美团' }), DEDUPE_PENDING_WINDOW_MS)).toBe(true);
    expect(isDuplicateCandidate(candidate({ merchant: 'Starbucks' }), target({ merchant: 'starbucks' }), DEDUPE_PENDING_WINDOW_MS)).toBe(true);
  });

  it('有单号时以单号为准：同单号跨时间重复，不同单号 90 秒内也视为两笔', () => {
    expect(isDuplicateCandidate(candidate({ externalId: 'wx-1', occurredAt: '2026-12-25T15:00:00' }), target({ externalId: 'wx-1' }), DEDUPE_PENDING_WINDOW_MS)).toBe(true);
    expect(isDuplicateCandidate(candidate({ externalId: 'wx-2' }), target({ externalId: 'wx-1' }), DEDUPE_PENDING_WINDOW_MS)).toBe(false);
    expect(isDuplicateCandidate(candidate({ externalId: 'wx-1' }), target({ externalId: null }), DEDUPE_PENDING_WINDOW_MS)).toBe(true);
    expect(isDuplicateCandidate(candidate({ externalId: null }), target({ externalId: 'wx-1' }), DEDUPE_PENDING_WINDOW_MS)).toBe(true);
  });

  it('同渠道同金额不按时间合并，跨渠道才按时间合并', () => {
    expect(isDuplicateCandidate(candidate({ channel: 'notification' }), target({ channel: 'notification' }), DEDUPE_PENDING_WINDOW_MS)).toBe(false);
    expect(isDuplicateCandidate(candidate({ channel: 'accessibility' }), target({ channel: 'notification' }), DEDUPE_PENDING_WINDOW_MS)).toBe(true);
  });

  it('同一渠道 3 秒内同金额流出视为重复推送；超 3 秒、商户冲突、收入或不同单号仍为两笔', () => {
    const candidateAt = (occurredAt: string, overrides: Partial<DedupeCandidate> = {}) =>
      candidate({ channel: 'notification', occurredAt, ...overrides });
    const targetAt = (overrides: Partial<DedupeTarget> = {}) =>
      target({ channel: 'notification', occurredAt: '2026-12-29T18:45:10', ...overrides });
    expect(SAME_CHANNEL_OUTFLOW_DEDUPE_WINDOW_MS).toBe(3000);
    expect(isDuplicateCandidate(candidateAt('2026-12-29T18:45:11'), targetAt(), DEDUPE_PENDING_WINDOW_MS)).toBe(true);
    expect(isDuplicateCandidate(candidateAt('2026-12-29T18:45:12', { merchant: null }), targetAt({ merchant: '美团' }), DEDUPE_PENDING_WINDOW_MS)).toBe(true);
    expect(isDuplicateCandidate(candidateAt('2026-12-29T18:45:13'), targetAt(), DEDUPE_PENDING_WINDOW_MS)).toBe(true);
    expect(isDuplicateCandidate(candidateAt('2026-12-29T18:45:14'), targetAt(), DEDUPE_PENDING_WINDOW_MS)).toBe(false);
    expect(isDuplicateCandidate(candidateAt('2026-12-29T18:45:11', { merchant: '饿了么' }), targetAt({ merchant: '美团' }), DEDUPE_PENDING_WINDOW_MS)).toBe(false);
    expect(isDuplicateCandidate(candidateAt('2026-12-29T18:45:11', { type: 'income' }), targetAt({ type: 'income' }), DEDUPE_PENDING_WINDOW_MS)).toBe(false);
    expect(isDuplicateCandidate(candidateAt('2026-12-29T18:45:11', { externalId: 'a1' }), targetAt({ externalId: 'a2' }), DEDUPE_PENDING_WINDOW_MS)).toBe(false);
  });

  it('无障碍同页面多次快照合并，且支出/转账互相兼容', () => {
    expect(isDuplicateCandidate(
      candidate({ channel: 'accessibility' }), target({ channel: 'accessibility' }), DEDUPE_PENDING_WINDOW_MS,
    )).toBe(true);
    expect(isDuplicateCandidate(
      candidate({ channel: 'accessibility', eventKey: 'ocr-1-2' }), target({ channel: 'accessibility', eventKey: 'ocr-1-2' }), DEDUPE_PENDING_WINDOW_MS,
    )).toBe(true);
    // 不同页面、间隔较久（>15 秒）的同金额收入/转账不合并，避免连续两笔 0.01 红包被吞。
    expect(isDuplicateCandidate(
      candidate({ channel: 'accessibility', type: 'income', eventKey: 'ocr-1-2' }),
      target({ channel: 'accessibility', type: 'income', eventKey: 'ocr-2-3' }),
      DEDUPE_PENDING_WINDOW_MS,
    )).toBe(false);
    // 同一页面加载/多窗口切换/重复点开在极短时间内产生不同 eventKey 快照仍合并（如红包详情页 1 秒内多次 OCR）。
    expect(isDuplicateCandidate(
      candidate({ channel: 'accessibility', eventKey: '12716-14' }),
      target({ channel: 'accessibility', eventKey: '12715-15', occurredAt: '2026-12-25T12:00:59' }),
      DEDUPE_PENDING_WINDOW_MS,
    )).toBe(true);
    // 红包详情页没有单号/时间：10 分钟内反复点开（含领取状态变化、不同 eventKey）同金额同类型合并且忽略商户差异。
    expect(isDuplicateCandidate(
      candidate({ channel: 'accessibility', categoryHint: '红包', merchant: '未领取', eventKey: 'ocr-12791-27', occurredAt: '2026-12-25T12:08:00' }),
      target({ channel: 'accessibility', categoryHint: '红包', merchant: null, eventKey: 'ocr-12771-8' }),
      DEDUPE_PENDING_WINDOW_MS,
    )).toBe(true);
    expect(isDuplicateCandidate(
      candidate({ channel: 'accessibility', categoryHint: '红包', type: 'income' }),
      target({ channel: 'accessibility', categoryHint: '红包', type: 'expense' }),
      DEDUPE_PENDING_WINDOW_MS,
    )).toBe(false);
    // 两个独立的「发出红包」事件即使同金额、间隔很短也各自入账；同一事件重复快照仍合并。
    const sent = { channel: 'accessibility' as const, categoryHint: '红包', amount: 1, merchant: null, eventKey: 'rp-1', redPacketStage: 'sent' as const };
    expect(isDuplicateCandidate(
      { ...candidate(sent), occurredAt: '2026-12-25T12:01:00' },
      target({ ...sent, occurredAt: '2026-12-25T12:00:00' }),
      DEDUPE_PENDING_WINDOW_MS,
    )).toBe(true);
    expect(isDuplicateCandidate(
      { ...candidate({ ...sent, eventKey: 'rp-2' }), occurredAt: '2026-12-25T12:00:10' },
      target({ ...sent, occurredAt: '2026-12-25T12:00:00' }),
      DEDUPE_PENDING_WINDOW_MS,
    )).toBe(false);
    // 详情页反复点开应合并到已发出的红包支出上。
    expect(isDuplicateCandidate(
      candidate({ channel: 'accessibility', categoryHint: '红包', amount: 1, merchant: null, eventKey: 'ocr-13000-5', redPacketStage: 'detail', occurredAt: '2026-12-25T12:01:00' }),
      target({ channel: 'accessibility', categoryHint: '红包', amount: 1, merchant: null, eventKey: 'rp-1', occurredAt: '2026-12-25T12:00:00' }),
      DEDUPE_PENDING_WINDOW_MS,
    )).toBe(true);
    expect(isDuplicateCandidate(
      candidate({ channel: 'accessibility', type: 'transfer' }), target({ channel: 'notification', type: 'expense' }), DEDUPE_PENDING_WINDOW_MS,
    )).toBe(true);
    expect(isDuplicateCandidate(
      candidate({ channel: 'accessibility', type: 'income' }), target({ channel: 'notification', type: 'expense' }), DEDUPE_PENDING_WINDOW_MS,
    )).toBe(false);
  });

  it('支付宝/微信与银行通知/短信跨来源合并同一笔流出，收入不合并', () => {
    expect(isDuplicateCandidate(
      candidate({ source: 'alipay', channel: 'notification' }), target({ source: 'bank', channel: 'notification' }), DEDUPE_PENDING_WINDOW_MS,
    )).toBe(true);
    expect(isDuplicateCandidate(
      candidate({ source: 'alipay', channel: 'accessibility' }), target({ source: 'sms', channel: 'sms', type: 'expense' }), DEDUPE_PENDING_WINDOW_MS,
    )).toBe(true);
    expect(isDuplicateCandidate(
      candidate({ source: 'alipay', type: 'income' }), target({ source: 'bank', type: 'income' }), DEDUPE_PENDING_WINDOW_MS,
    )).toBe(false);
    expect(isDuplicateCandidate(
      candidate({ source: 'alipay', merchant: '美团' }), target({ source: 'bank', merchant: '京东' }), DEDUPE_PENDING_WINDOW_MS,
    )).toBe(false);
    expect(isDuplicateCandidate(
      candidate({ source: 'alipay', occurredAt: '2026-12-25T12:01:31' }), target({ source: 'bank' }), DEDUPE_PENDING_WINDOW_MS,
    )).toBe(false);
  });

  it('来源为 manual/csv 的流水不参与去重', () => {
    expect(isDuplicateCandidate(candidate(), target({ source: 'manual' }), DEDUPE_PENDING_WINDOW_MS)).toBe(false);
    expect(isDuplicateCandidate(candidate({ source: 'wechat' }), target({ source: 'csv' }), DEDUPE_TRANSACTION_WINDOW_MS)).toBe(false);
  });

  it('findDuplicate 返回首个命中的目标（保留 id 供补全信息）', () => {
    const targets = [
      target({ id: 'a', amount: 999 }),
      target({ id: 'b' }),
      target({ id: 'c' }),
    ];
    expect(findDuplicate(candidate(), targets, DEDUPE_PENDING_WINDOW_MS)?.id).toBe('b');
    expect(findDuplicate(candidate({ amount: 1 }), targets, DEDUPE_PENDING_WINDOW_MS)).toBeNull();
    expect(findDuplicate(candidate(), [], DEDUPE_PENDING_WINDOW_MS)).toBeNull();
  });
});
