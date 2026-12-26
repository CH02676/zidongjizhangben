import { isWechatHiddenNoticeText } from '../src/features/auto-entry/wechat-notice';

describe('微信隐藏通知识别', () => {
  it('识别「N个联系人发来N条消息」等隐藏摘要', () => {
    expect(isWechatHiddenNoticeText('1个联系人发来1条消息')).toBe(true);
    expect(isWechatHiddenNoticeText(' 2个联系人发来3条消息 ')).toBe(true);
    expect(isWechatHiddenNoticeText('你收到了一条消息')).toBe(true);
    expect(isWechatHiddenNoticeText('你收到了2条新消息')).toBe(true);
  });

  it('含金额的可见通知与普通文本不识别为隐藏摘要', () => {
    expect(isWechatHiddenNoticeText('已支付¥12.50')).toBe(false);
    expect(isWechatHiddenNoticeText('微信支付凭证 使用零钱支付 ¥0.01 交易状态 支付成功')).toBe(false);
    expect(isWechatHiddenNoticeText('晚上吃什么')).toBe(false);
    expect(isWechatHiddenNoticeText('')).toBe(false);
  });
});
