import { monthKeysOfYear, shiftYear, yearKeyOf, yearRange } from '../src/lib/date';

describe('年份日期工具', () => {
  it('yearKeyOf 取前 4 位', () => {
    expect(yearKeyOf('2026-12-25T09:05:03')).toBe('2026');
  });

  it('shiftYear 加减年份', () => {
    expect(shiftYear('2026', 1)).toBe('2027');
    expect(shiftYear('2026', -1)).toBe('2025');
  });

  it('yearRange 左闭右开', () => {
    expect(yearRange('2026')).toEqual({ startIso: '2026-01-01T00:00:00', endIso: '2027-01-01T00:00:00' });
  });

  it('monthKeysOfYear 返回 12 个月', () => {
    const keys = monthKeysOfYear('2026');
    expect(keys).toHaveLength(12);
    expect(keys[0]).toBe('2026-01');
    expect(keys[11]).toBe('2026-12');
  });
});
