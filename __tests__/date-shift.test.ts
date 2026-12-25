import { shiftSeconds } from '../src/lib/date';

describe('shiftSeconds', () => {
  it('加减秒数保持本地 ISO 格式', () => {
    expect(shiftSeconds('2026-12-25T12:00:00', -90)).toBe('2026-12-25T11:58:30');
    expect(shiftSeconds('2026-12-25T12:00:00', 300)).toBe('2026-12-25T12:05:00');
    expect(shiftSeconds('2026-12-25T12:00:00', 0)).toBe('2026-12-25T12:00:00');
  });

  it('跨日、跨月、跨年', () => {
    expect(shiftSeconds('2026-12-31T23:59:30', 60)).toBe('2027-01-01T00:00:30');
    expect(shiftSeconds('2026-03-01T00:00:10', -30)).toBe('2026-02-28T23:59:40');
  });

  it('跨 7 天回溯', () => {
    expect(shiftSeconds('2026-12-25T12:00:00', -7 * 24 * 3600)).toBe('2026-12-18T12:00:00');
  });
});
