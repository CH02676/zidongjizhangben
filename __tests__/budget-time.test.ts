import { formatReminderTime, nextReminderDate, parseReminderTime } from '../src/features/budget/time';

describe('parseReminderTime / formatReminderTime', () => {
  it('解析合法的 HH:mm', () => {
    expect(parseReminderTime('20:00')).toEqual({ hour: 20, minute: 0 });
    expect(parseReminderTime(' 9:05 ')).toEqual({ hour: 9, minute: 5 });
    expect(parseReminderTime('00:00')).toEqual({ hour: 0, minute: 0 });
    expect(parseReminderTime('23:59')).toEqual({ hour: 23, minute: 59 });
  });

  it.each(['', '24:00', '20:60', '-1:00', '20', '20:0', 'abc', '12:345'])('拒绝非法输入 %s', (input) => {
    expect(parseReminderTime(input)).toBeNull();
  });

  it('格式化补零', () => {
    expect(formatReminderTime({ hour: 9, minute: 5 })).toBe('09:05');
    expect(formatReminderTime({ hour: 20, minute: 0 })).toBe('20:00');
  });
});

describe('nextReminderDate', () => {
  const time = { hour: 20, minute: 0 };

  it('当天提醒时间还没到 → 当天', () => {
    const now = new Date(2026, 11, 25, 9, 30, 0);
    expect(nextReminderDate(now, time)).toEqual(new Date(2026, 11, 25, 20, 0, 0, 0));
  });

  it('当天提醒时间已过 → 次日', () => {
    const now = new Date(2026, 11, 25, 21, 0, 0);
    expect(nextReminderDate(now, time)).toEqual(new Date(2026, 11, 26, 20, 0, 0, 0));
  });

  it('恰好等于提醒时间 → 次日', () => {
    const now = new Date(2026, 11, 25, 20, 0, 0);
    expect(nextReminderDate(now, time)).toEqual(new Date(2026, 11, 26, 20, 0, 0, 0));
  });

  it('跨月跨年', () => {
    const now = new Date(2026, 11, 31, 22, 0, 0);
    expect(nextReminderDate(now, time)).toEqual(new Date(2027, 0, 1, 20, 0, 0, 0));
  });
});
