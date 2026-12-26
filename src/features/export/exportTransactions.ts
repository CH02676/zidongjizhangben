import { listTransactionsByRange } from '../../db/repositories/transactions';
import type { AppDb } from '../../db/types';
import { monthRange } from '../../lib/date';
import { buildTransactionsCsv } from './csv';

const MIN_ISO = '0000-01-01T00:00:00';
const MAX_ISO = '9999-12-31T23:59:59';
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export interface TransactionsExportResult {
  filename: string;
  csv: string;
  count: number;
}

/** 导出流水 CSV；month 为空导出全部。按发生时间升序输出。 */
export function exportTransactionsCsv(db: AppDb, options: { month?: string | null } = {}): TransactionsExportResult {
  const month = options.month ?? null;
  if (month !== null && !MONTH_RE.test(month)) throw new Error('月份格式不正确');
  const range = month ? monthRange(month) : { startIso: MIN_ISO, endIso: MAX_ISO };
  const rows = listTransactionsByRange(db, range.startIso, range.endIso).slice().reverse();
  return {
    filename: month ? `jishib-transactions-${month}.csv` : 'jishib-transactions-all.csv',
    csv: buildTransactionsCsv(rows),
    count: rows.length,
  };
}
