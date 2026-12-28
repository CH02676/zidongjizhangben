import { listTransactionsByRange } from '../../db/repositories/transactions';
import type { AppDb, TransactionListItem } from '../../db/types';
import { dayRange } from '../../lib/date';

export interface DailySummary {
  dayKey: string;
  income: number;
  expense: number;
  /** 日结余 = 当日收入 - 当日支出；转账不计入。 */
  balance: number;
  transferCount: number;
  transferAmount: number;
  items: TransactionListItem[];
}

function emptySummary(dayKey: string): DailySummary {
  return { dayKey, income: 0, expense: 0, balance: 0, transferCount: 0, transferAmount: 0, items: [] };
}

/** 读取某天的只读汇总。revision 必须被函数体真实读取，供 React Compiler 推导缓存依赖。 */
export function loadDailySummary(db: AppDb, dayKey: string, revision: number): DailySummary {
  if (revision < 0) return emptySummary(dayKey);
  const { startIso, endIso } = dayRange(dayKey);
  const items = listTransactionsByRange(db, startIso, endIso);
  let income = 0;
  let expense = 0;
  let transferCount = 0;
  let transferAmount = 0;
  for (const item of items) {
    if (item.type === 'income') income += item.amount;
    else if (item.type === 'expense') expense += item.amount;
    else if (item.type === 'transfer') {
      transferCount += 1;
      transferAmount += item.amount;
    }
  }
  return { dayKey, income, expense, balance: income - expense, transferCount, transferAmount, items };
}
