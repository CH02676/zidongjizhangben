import type { TransactionListItem } from '../../db/types';
import { sourceLabel } from '../auto-entry/labels';

export const TRANSACTION_CSV_HEADER = [
  '交易时间', '类型', '金额(元)', '分类', '账户', '转入账户', '商户', '备注', '来源', '交易单号',
];

const TYPE_LABELS: Record<string, string> = { expense: '支出', income: '收入', transfer: '转账' };

/** 整数「分」转不含千分位的「元」字符串（12.50）。 */
export function formatAmountPlain(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

/** CSV 字段转义：含逗号、引号或换行时用双引号包裹，内部引号翻倍。 */
export function csvEscape(value: string): string {
  if (/[",\r\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

export function transactionToCsvValues(tx: TransactionListItem): string[] {
  return [
    tx.occurredAt.replace('T', ' '),
    TYPE_LABELS[tx.type] ?? tx.type,
    formatAmountPlain(tx.amount),
    tx.categoryName ?? '',
    tx.accountName,
    tx.toAccountName ?? '',
    tx.merchant ?? '',
    tx.note ?? '',
    sourceLabel(tx.source),
    tx.externalId ?? '',
  ];
}

/** 生成带 UTF-8 BOM 的流水 CSV（CRLF 换行，便于 Excel 打开中文）。 */
export function buildTransactionsCsv(rows: TransactionListItem[]): string {
  const lines = [TRANSACTION_CSV_HEADER, ...rows.map(transactionToCsvValues)];
  return `﻿${lines.map((cols) => cols.map(csvEscape).join(',')).join('\r\n')}\r\n`;
}
