import { parseAutoEntryEvent } from '../src/features/auto-entry/parsers/index';
import { APP_PACKAGES, BANK_PACKAGES, resolveSource, resolveSourceFromPackage } from '../src/features/auto-entry/packages';

describe('渠道过滤', () => {
  it('包名映射到来源，未知包名返回 null', () => {
    expect(resolveSourceFromPackage('com.tencent.mm')).toBe('wechat');
    expect(resolveSourceFromPackage('com.eg.android.AlipayGphone')).toBe('alipay');
    expect(resolveSourceFromPackage('cmb.pb')).toBe('bank');
    expect(resolveSourceFromPackage('com.icbc')).toBe('bank');
    expect(resolveSourceFromPackage('com.example.chat')).toBeNull();
    expect(resolveSourceFromPackage(null)).toBeNull();
    expect(BANK_PACKAGES['cmb.pb']).toBe('招商银行');
  });

  it('常用消费类 App 包名映射为 app 来源', () => {
    expect(resolveSourceFromPackage('com.sankuai.meituan')).toBe('app');
    expect(resolveSourceFromPackage('com.taobao.taobao')).toBe('app');
    expect(resolveSourceFromPackage('com.jingdong.app.mall')).toBe('app');
    expect(resolveSourceFromPackage('com.xunmeng.pinduoduo')).toBe('app');
    expect(APP_PACKAGES['com.sankuai.meituan']).toBe('美团');
    expect(APP_PACKAGES['com.jingdong.app.mall']).toBe('京东');
  });

  it('短信渠道只接受银行发件人；通知/无障碍按包名过滤', () => {
    expect(resolveSource({ channel: 'sms', packageName: null, sender: '95588', text: '支出人民币12.00元' })).toBe('sms');
    expect(resolveSource({ channel: 'sms', packageName: null, sender: '10086', text: '【中国移动】' })).toBeNull();
    expect(resolveSource({ channel: 'notification', packageName: 'com.tencent.mm', text: '' })).toBe('wechat');
    expect(resolveSource({ channel: 'accessibility', packageName: 'com.eg.android.AlipayGphone', text: '' })).toBe('alipay');
    expect(resolveSource({ channel: 'notification', packageName: 'com.other.app', text: '' })).toBeNull();
  });

  it('parseAutoEntryEvent 按来源分发到对应解析器', () => {
    expect(parseAutoEntryEvent({ channel: 'notification', packageName: 'com.tencent.mm', title: '微信支付', text: '已支付¥12.00', postedAt: '2026-12-25T12:00:00' }, 'wechat')).toMatchObject({ type: 'expense', amount: 1200 });
    expect(parseAutoEntryEvent({ channel: 'notification', packageName: 'com.eg.android.AlipayGphone', title: '支付宝', text: '付款成功¥8.00', postedAt: '2026-12-25T12:00:00' }, 'alipay')).toMatchObject({ type: 'expense', amount: 800 });
    expect(parseAutoEntryEvent({ channel: 'notification', packageName: 'cmb.pb', title: '招商银行', text: '您尾号1234的储蓄卡支出人民币9.00元', postedAt: '2026-12-25T12:00:00' }, 'bank')).toMatchObject({ type: 'expense', amount: 900 });
    expect(parseAutoEntryEvent({ channel: 'sms', packageName: null, sender: '95588', title: '', text: '【工商银行】您尾号1234账户支出人民币5.00元', postedAt: '2026-12-25T12:00:00' }, 'sms')).toMatchObject({ type: 'expense', amount: 500 });
    expect(parseAutoEntryEvent({ channel: 'notification', packageName: 'cmb.pb', title: '招商银行', text: '您尾号1234的储蓄卡支出人民币9.00元', postedAt: '2026-12-25T12:00:00' }, 'sms')).toBeNull();
  });

  it('parseAutoEntryEvent 的 app 来源解析消费类 App 通知', () => {
    expect(parseAutoEntryEvent({ channel: 'notification', packageName: 'com.sankuai.meituan', title: '退款通知', text: '您有一笔60.10元的退款，点击查看详情！', postedAt: '2026-12-25T12:00:00' }, 'app')).toEqual({
      type: 'refund', amount: 6010, merchant: '美团', externalId: null, categoryHint: '退款',
    });
  });
});
