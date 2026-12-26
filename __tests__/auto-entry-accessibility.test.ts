import { parseAutoEntryEvent } from '../src/features/auto-entry/parsers/index';

const postedAt = '2026-12-26T12:00:00';

describe('无障碍界面文本解析', () => {
  it('微信支付凭证对话页文本 → 支出并提取收款方', () => {
    expect(parseAutoEntryEvent({
      channel: 'accessibility', packageName: 'com.tencent.mm', title: '',
      text: '微信支付凭证 使用零钱支付 ¥ 0.01 收款方 曹光乾 交易状态 支付成功，对方已收款 查看账单详情',
      postedAt,
    }, 'wechat')).toEqual({
      type: 'expense', amount: 1, merchant: '曹光乾', externalId: null, categoryHint: null,
    });
  });

  it('支付宝支付成功页文本 → 支出', () => {
    expect(parseAutoEntryEvent({
      channel: 'accessibility', packageName: 'com.eg.android.AlipayGphone', title: '',
      text: '支付成功 ¥18.00 收款方 盒马', postedAt,
    }, 'alipay')).toMatchObject({ type: 'expense', amount: 1800, merchant: '盒马' });
  });

  it('无障碍退款页面文本 → 退款并带「退款」提示', () => {
    expect(parseAutoEntryEvent({
      channel: 'accessibility', packageName: 'com.tencent.mm', title: '',
      text: '退款成功 ¥19.90 已退回零钱', postedAt,
    }, 'wechat')).toMatchObject({ type: 'refund', amount: 1990, categoryHint: '退款' });
  });

  it('无障碍页面无金额或纯聊天文本返回 null', () => {
    expect(parseAutoEntryEvent({
      channel: 'accessibility', packageName: 'com.tencent.mm', title: '', text: '晚上吃饭吗', postedAt,
    }, 'wechat')).toBeNull();
  });
});
