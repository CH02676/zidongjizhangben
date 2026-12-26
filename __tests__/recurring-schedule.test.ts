import { addFrequency, frequencyLabel } from '../src/features/recurring/schedule';

describe('周期账单日期推进', () => {
  it('每天、每周保留时分秒', () => {
    expect(addFrequency('2026-12-26T09:15:30', 'daily')).toBe('2026-12-27T09:15:30');
    expect(addFrequency('2026-12-31T23:59:59', 'daily')).toBe('2027-01-01T23:59:59');
    expect(addFrequency('2026-12-26T09:15:30', 'weekly')).toBe('2027-01-02T09:15:30');
  });

  it('每月遇到月末自动收敛到当月最后一天', () => {
    expect(addFrequency('2026-01-31T08:00:00', 'monthly')).toBe('2026-02-28T08:00:00');
    expect(addFrequency('2028-01-31T08:00:00', 'monthly')).toBe('2028-02-29T08:00:00');
    expect(addFrequency('2026-03-31T08:00:00', 'monthly')).toBe('2026-04-30T08:00:00');
    expect(addFrequency('2026-12-15T08:00:00', 'monthly')).toBe('2027-01-15T08:00:00');
  });

  it('每年 2 月 29 日收敛到次年 2 月 28 日', () => {
    expect(addFrequency('2028-02-29T08:00:00', 'yearly')).toBe('2029-02-28T08:00:00');
    expect(addFrequency('2026-12-26T08:00:00', 'yearly')).toBe('2027-12-26T08:00:00');
  });

  it('频率中文标签', () => {
    expect(frequencyLabel('daily')).toBe('每天');
    expect(frequencyLabel('weekly')).toBe('每周');
    expect(frequencyLabel('monthly')).toBe('每月');
    expect(frequencyLabel('yearly')).toBe('每年');
  });
});
