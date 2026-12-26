export const SOURCE_LABELS: Record<string, string> = {
  manual: '手动',
  csv: 'CSV',
  wechat: '微信',
  alipay: '支付宝',
  bank: '银行',
  sms: '短信',
  app: '应用',
  any: '任意',
};

export const PENDING_TYPE_LABELS: Record<string, string> = {
  expense: '支出',
  income: '收入',
  transfer: '转账',
};

export function sourceLabel(source: string): string {
  return SOURCE_LABELS[source] ?? source;
}

export function pendingTypeLabel(type: string): string {
  return PENDING_TYPE_LABELS[type] ?? type;
}

/** 12-25 12:00 */
export function formatPendingTime(iso: string): string {
  return `${iso.slice(5, 10)} ${iso.slice(11, 16)}`;
}
