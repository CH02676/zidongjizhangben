import { monthMatrix, shiftCalendarMonth, WEEKDAY_HEADERS } from '../src/lib/calendar';

describe('calendar', () => {
  it('星期表头从周一开始', () => {
    expect(WEEKDAY_HEADERS).toEqual(['一', '二', '三', '四', '五', '六', '日']);
  });

  it('2026 年 12 月：1 号周二，31 号周四', () => {
    expect(monthMatrix(2026, 12)).toEqual([
      [null, 1, 2, 3, 4, 5, 6],
      [7, 8, 9, 10, 11, 12, 13],
      [14, 15, 16, 17, 18, 19, 20],
      [21, 22, 23, 24, 25, 26, 27],
      [28, 29, 30, 31, null, null, null],
    ]);
  });

  it('2026 年 2 月从周日开始，28 天', () => {
    const weeks = monthMatrix(2026, 2);
    expect(weeks[0]).toEqual([null, null, null, null, null, null, 1]);
    expect(weeks.length).toBe(5);
    expect(weeks[4]).toEqual([23, 24, 25, 26, 27, 28, null]);
  });

  it('shiftCalendarMonth 跨年', () => {
    expect(shiftCalendarMonth(2026, 12, 1)).toEqual({ year: 2027, month: 1 });
    expect(shiftCalendarMonth(2026, 1, -1)).toEqual({ year: 2025, month: 12 });
  });
});
