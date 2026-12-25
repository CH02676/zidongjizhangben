import type { TransactionListItem } from '../../db/types';
import { dayKeyOf } from '../../lib/date';

export interface DayGroup {
  day: string;
  income: number;
  expense: number;
  items: TransactionListItem[];
}

/** 把已按时间降序排列的流水按天分组，并累计每日收入与支出（转账不计入）。 */
export function groupTransactionsByDay(items: TransactionListItem[]): DayGroup[] {
  const groups: DayGroup[] = [];
  for (const item of items) {
    const day = dayKeyOf(item.occurredAt);
    let group = groups[groups.length - 1];
    if (!group || group.day !== day) {
      group = { day, income: 0, expense: 0, items: [] };
      groups.push(group);
    }
    group.items.push(item);
    if (item.type === 'income') group.income += item.amount;
    else if (item.type === 'expense') group.expense += item.amount;
  }
  return groups;
}
