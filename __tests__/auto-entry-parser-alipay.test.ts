import { parseAlipayEvent } from '../src/features/auto-entry/parsers/alipay';

describe('支付宝通知解析器', () => {
  it('付款成功 → 支出', () => {
    expect(parseAlipayEvent({ title: '支付宝', text: '付款成功¥18.00' })).toEqual({
      type: 'expense', amount: 1800, merchant: null, externalId: null, categoryHint: null,
    });
  });

  it('向商户付款、在商户消费 → 支出并提取商户', () => {
    expect(parseAlipayEvent({ title: '支付宝服务', text: '你已成功向饿了么付款¥42.50' })).toMatchObject({ type: 'expense', amount: 4250, merchant: '饿了么' });
    expect(parseAlipayEvent({ title: '支付宝', text: '在盒马消费¥66.00，订单号：2026122512345678' })).toMatchObject({
      type: 'expense', amount: 6600, merchant: '盒马', externalId: '2026122512345678',
    });
  });

  it('转账成功默认按支出；个人转账提示「转账与往来」', () => {
    expect(parseAlipayEvent({ title: '支付宝', text: '转账成功¥100.00' })).toMatchObject({ type: 'expense', amount: 10000, categoryHint: null });
    expect(parseAlipayEvent({ title: '支付宝', text: '向张三转账¥100.00' })).toMatchObject({ type: 'expense', amount: 10000, merchant: '张三', categoryHint: '转账与往来' });
  });

  it('收款到账 → 收入', () => {
    expect(parseAlipayEvent({ title: '支付宝', text: '收款到账¥88.00' })).toEqual({
      type: 'income', amount: 8800, merchant: null, externalId: null, categoryHint: null,
    });
    expect(parseAlipayEvent({ title: '收款到账', text: '你已收款¥20.00' })).toMatchObject({ type: 'income', amount: 2000 });
    expect(parseAlipayEvent({ title: '支付宝', text: '成功收款0.50元' })).toMatchObject({ type: 'income', amount: 50 });
  });

  it('退款 → refund', () => {
    expect(parseAlipayEvent({ title: '支付宝', text: '退款成功¥19.90已退回余额' })).toEqual({
      type: 'refund', amount: 1990, merchant: null, externalId: null, categoryHint: '退款',
    });
  });

  it('花呗还款 → transfer；花呗付款 → 普通支出；请收款返回 null', () => {
    expect(parseAlipayEvent({ title: '支付宝', text: '花呗还款成功¥300.00' })).toMatchObject({ type: 'transfer', amount: 30000 });
    expect(parseAlipayEvent({ title: '支付宝', text: '花呗付款成功¥20.00' })).toMatchObject({ type: 'expense', amount: 2000 });
    expect(parseAlipayEvent({ title: '支付宝', text: '请收款¥66.00' })).toBeNull();
  });

  it('支付宝账单详情页：交易成功 + 裸金额 -5.00 可识别并提取收款方全称', () => {
    const subway = [
      '账单详情', '全部账单', '大连地铁运营有限公司', '-5.00', '交易成功',
      '支付时间', '2026-12-29 08:09:13', '付款方式', '招商银行储蓄卡(8453)',
      '乘车时间', '2026-12-29 08:09:08', '支付奖励', '立即领取10积分',
      '收款方全称', '大连地铁运营有限公司', '支付宝出行服务', '订单完成',
      '辛寨子——七贤岭', '地铁-辛寨子-2026-12-29 07:17:39-七贤岭-2026-12-29 08:09:08',
    ].join(' ');
    expect(parseAlipayEvent({ title: '支付宝', text: subway })).toMatchObject({
      type: 'expense', amount: 500, merchant: '大连地铁运营有限公司',
    });
    expect(parseAlipayEvent({ title: '支付宝', text: '大连地铁运营有限公司 08:09 付款成功 ¥5.00 付款方式 招商银行储蓄卡(8453) 商品说明 地铁' })).toMatchObject({
      type: 'expense', amount: 500,
    });
    // 日期时间里的数字不会被当成裸金额
    expect(parseAlipayEvent({ title: '支付宝', text: '付款成功 2026-12-29 08:09:08' })).toBeNull();
  });

  it('标题不相关或缺少金额返回 null', () => {
    expect(parseAlipayEvent({ title: '朋友', text: '已支付¥10.00' })).toBeNull();
    expect(parseAlipayEvent({ title: '支付宝', text: '付款成功' })).toBeNull();
  });
});
