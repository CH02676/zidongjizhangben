import { groupTransactionsByDay } from '../src/features/transactions/groupByDay';
import type { TransactionListItem } from '../src/db/types';

function item(id: string, type: TransactionListItem['type'], amount: number, occurredAt: string): TransactionListItem {
  return {
    id, type, amount, categoryId: null, accountId: 'a1', toAccountId: null, occurredAt, note: null, merchant: null,
    source: 'manual', externalId: null, status: 'normal', relatedId: null,
    createdAt: occurredAt, updatedAt: occurredAt, categoryName: null, categoryIcon: null, categoryColor: null,
    accountName: '现金', toAccountName: null,
  };
}

describe('groupTransactionsByDay', () => {
  it('按天分组并累计当日收支，转账不计入', () => {
    const groups = groupTransactionsByDay([
      item('t1', 'expense', 2500, '2026-12-25T12:00:00'),
      item('t2', 'income', 10000, '2026-12-25T09:00:00'),
      item('t3', 'transfer', 5000, '2026-12-25T08:00:00'),
      item('t4', 'expense', 800, '2026-12-24T20:00:00'),
    ]);
    expect(groups.map((g) => g.day)).toEqual(['2026-12-25', '2026-12-24']);
    expect(groups[0].income).toBe(10000);
    expect(groups[0].expense).toBe(2500);
    expect(groups[0].balance).toBe(7500);
    expect(groups[0].items.map((i) => i.id)).toEqual(['t1', 't2', 't3']);
    expect(groups[1].expense).toBe(800);
    expect(groups[1].income).toBe(0);
    expect(groups[1].balance).toBe(-800);
  });

  it('空列表返回空数组', () => {
    expect(groupTransactionsByDay([])).toEqual([]);
  });
});
