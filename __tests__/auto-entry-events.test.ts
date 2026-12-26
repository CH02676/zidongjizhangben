import { toAutoEntryEvent } from '../src/features/auto-entry/events';

describe('toAutoEntryEvent', () => {
  it('把原生事件转成流水线事件：毫秒时间戳转本地 ISO，key 转 eventId', () => {
    const postedAt = new Date(2026, 11, 25, 12, 30, 0).getTime();
    expect(toAutoEntryEvent({ packageName: 'com.tencent.mm', title: '微信支付', text: '已支付¥12.00', postedAt, key: 'k1' })).toEqual({
      channel: 'notification',
      packageName: 'com.tencent.mm',
      title: '微信支付',
      text: '已支付¥12.00',
      postedAt: '2026-12-25T12:30:00',
      eventId: 'k1',
    });
  });

  it('字段缺失时给安全默认值', () => {
    const event = toAutoEntryEvent({
      packageName: '', title: '', text: '', postedAt: Number.NaN, key: null,
    } as never);
    expect(event.channel).toBe('notification');
    expect(event.packageName).toBe('');
    expect(event.eventId).toBeNull();
    expect(event.postedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/);
  });

  it('无障碍与短信事件透传 channel 与 sender', () => {
    const postedAt = new Date(2026, 11, 26, 12, 0, 0).getTime();
    expect(toAutoEntryEvent({
      channel: 'accessibility', packageName: 'com.tencent.mm', title: '', text: '支付成功 ¥0.01', postedAt, key: null,
    })).toMatchObject({ channel: 'accessibility', packageName: 'com.tencent.mm', text: '支付成功 ¥0.01' });
    expect(toAutoEntryEvent({
      channel: 'sms', packageName: null, title: '', text: '【工商银行】支出人民币5.00元', sender: '95588', postedAt, key: null,
    })).toMatchObject({ channel: 'sms', sender: '95588', packageName: null });
  });
});
