const YUAN_PATTERN = /^\d+(\.\d{1,2})?$/;

/** 把「元」字符串解析为整数「分」；非法输入返回 null。不接受逗号、负号、科学计数法、超过两位小数。 */
export function parseYuanToCents(input: string): number | null {
  const trimmed = input.trim();
  if (!YUAN_PATTERN.test(trimmed)) return null;
  const [yuanPart, decimalPart = ''] = trimmed.split('.');
  const cents = Number(yuanPart) * 100 + Number(decimalPart.padEnd(2, '0'));
  if (!Number.isSafeInteger(cents)) return null;
  return cents;
}

/** 把整数「分」格式化为带千分位的「元」字符串，不带货币符号。 */
export function formatCents(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  const yuan = Math.floor(abs / 100);
  const fen = abs % 100;
  const yuanWithSeparators = yuan.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${sign}${yuanWithSeparators}.${fen.toString().padStart(2, '0')}`;
}

/** 把整数「分」格式化为带货币符号的「元」字符串。 */
export function formatYuan(cents: number): string {
  const formatted = formatCents(Math.abs(cents));
  return cents < 0 ? `-¥${formatted}` : `¥${formatted}`;
}

/** 解析可带前导负号的「元」金额（用于账户初始余额）；'-0'、'-0.00' 返回 null。 */
export function parseSignedYuanToCents(input: string): number | null {
  const trimmed = input.trim();
  if (trimmed.startsWith('-')) {
    const abs = parseYuanToCents(trimmed.slice(1));
    return abs === null || abs === 0 ? null : -abs;
  }
  return parseYuanToCents(trimmed);
}
