import { formatYuan, parseSignedYuanToCents } from '../src/lib/money';

describe('formatYuan', () => {
  it.each([
    [2500, '¥25.00'],
    [0, '¥0.00'],
    [-123456, '-¥1,234.56'],
    [123456, '¥1,234.56'],
  ])('格式化 %i 分为 %s', (cents, expected) => {
    expect(formatYuan(cents)).toBe(expected);
  });
});

describe('parseSignedYuanToCents', () => {
  it.each([
    ['25', 2500],
    ['-25', -2500],
    ['-0.5', -50],
    ['-1234.56', -123456],
    [' 8.8 ', 880],
  ])('解析 %s 为 %i 分', (input, expected) => {
    expect(parseSignedYuanToCents(input)).toBe(expected);
  });

  it.each(['', '-', '-0', '-0.00', '--1', 'abc'])('拒绝非法输入 %s', (input) => {
    expect(parseSignedYuanToCents(input)).toBeNull();
  });
});
