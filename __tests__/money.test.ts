import { formatCents, parseYuanToCents } from '../src/lib/money';

describe('parseYuanToCents', () => {
  it.each([
    ['25', 2500],
    ['25.5', 2550],
    ['25.50', 2550],
    ['0.01', 1],
    [' 12.3 ', 1230],
    ['1000', 100000],
    ['0', 0],
  ])('解析 %s 为 %i 分', (input, expected) => {
    expect(parseYuanToCents(input)).toBe(expected);
  });

  it.each(['', '  ', 'abc', '25.555', '-5', '1,000', '25.', '.5', '1e3'])(
    '拒绝非法输入 %s',
    (input) => {
      expect(parseYuanToCents(input)).toBeNull();
    },
  );
});

describe('formatCents', () => {
  it.each([
    [2500, '25.00'],
    [1, '0.01'],
    [123456, '1,234.56'],
    [-123456, '-1,234.56'],
    [0, '0.00'],
    [100000000, '1,000,000.00'],
  ])('格式化 %i 分为 %s', (cents, expected) => {
    expect(formatCents(cents)).toBe(expected);
  });
});
