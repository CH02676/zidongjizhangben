import { parseAppEvent } from '../src/features/auto-entry/parsers/app';

describe('消费类 App 通知解析器', () => {
  it('美团退款通知 → 退款并带同时提取 App 名称', () => {
    expect(parseAppEvent({ title: '退款通知', text: '您有一笔60.10元的退款，点击查看详情！' }, '美团')).toEqual({
      type: 'refund', amount: 6010, merchant: '美团', externalId: null, categoryHint: '退款',
    });
  });

  it('退款已受理（尚未到账）与营销、物流通知返回 null', () => {
    expect(parseAppEvent({
      title: '退款已受理',
      text: '您的【节假日通用】单人烧烤烤肉畅吃退款美团已受理，退款60.1元预计1～3个工作日内到账',
    }, '美团')).toBeNull();
    expect(parseAppEvent({ title: '美团', text: '您有一张满100减20优惠券即将过期' }, '美团')).toBeNull();
    expect(parseAppEvent({ title: '京东', text: '您的订单已发货，预计送达' }, '京东')).toBeNull();
    expect(parseAppEvent({ title: '拼多多', text: '签到领现金，最高88元' }, '拼多多')).toBeNull();
  });

  it('App 订单支付成功 → 支出并使用 App 名称作为商户', () => {
    expect(parseAppEvent({ title: '订单支付成功', text: '美团订单支付成功¥35.00' }, '美团')).toMatchObject({
      type: 'expense', amount: 3500, merchant: '美团',
    });
    expect(parseAppEvent({ title: '交易提醒', text: '您在淘宝购物支付成功，金额 128.00元' }, '淘宝')).toMatchObject({
      type: 'expense', amount: 12800, merchant: '淘宝',
    });
  });

  it('App 退款到账文案（含「已退回」）识别为退款', () => {
    expect(parseAppEvent({ title: '京东', text: '您的退款￥19.90已退回原支付渠道' }, '京东')).toMatchObject({
      type: 'refund', amount: 1990, merchant: '京东', categoryHint: '退款',
    });
  });
});
