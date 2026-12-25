import {
  dayKeyFromParts, dayKeyOf, formatDateButton, formatDayTitle, formatMonthTitle,
  monthKeyOf, monthRange, setDatePart, shiftMonth, toLocalIso,
} from '../src/lib/date';

describe('date 工具', () => {
  it('toLocalIso 输出本地时间 YYYY-MM-DDTHH:mm:ss', () => {
    expect(toLocalIso(new Date(2026, 11, 25, 9, 5, 3))).toBe('2026-12-25T09:05:03');
  });

  it('monthKeyOf / dayKeyOf 截取', () => {
    expect(monthKeyOf('2026-12-25T09:05:03')).toBe('2026-12');
    expect(dayKeyOf('2026-12-25T09:05:03')).toBe('2026-12-25');
  });

  it('shiftMonth 跨年', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(shiftMonth('2026-12', -11)).toBe('2026-01');
  });

  it('monthRange 左闭右开', () => {
    expect(monthRange('2026-12')).toEqual({
      startIso: '2026-12-01T00:00:00',
      endIso: '2027-01-01T00:00:00',
    });
  });

  it('格式化标题', () => {
    expect(formatMonthTitle('2026-12')).toBe('2026年12月');
    expect(formatDayTitle('2026-12-25')).toBe('12月25日 周五');
    expect(formatDateButton('2026-12-25T09:05:03')).toBe('2026年12月25日');
  });

  it('dayKeyFromParts 补零', () => {
    expect(dayKeyFromParts(2026, 1, 5)).toBe('2026-01-05');
  });

  it('setDatePart 只替换日期部分', () => {
    expect(setDatePart('2026-12-25T09:05:03', '2026-12-01')).toBe('2026-12-01T09:05:03');
  });
});
