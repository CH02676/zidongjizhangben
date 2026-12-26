import { listRecurringRules, updateRecurringRuleRun } from '../../db/repositories/recurringRules';
import { createTransaction } from '../../db/repositories/transactions';
import type { AppDb } from '../../db/types';
import { toLocalIso } from '../../lib/date';
import { MAX_CATCH_UP_PER_RULE, addFrequency } from './schedule';

/**
 * 补生成所有已到期且启用的周期账单流水，返回生成的流水条数。
 * 每条规则在一个事务里写入流水并推进 next_run_at，避免中途失败重复生成。
 */
export function runDueRecurring(db: AppDb, nowIso: string = toLocalIso(new Date())): number {
  const dueRules = listRecurringRules(db).filter((rule) => rule.enabled && rule.nextRunAt <= nowIso);
  let created = 0;
  for (const rule of dueRules) {
    try {
      let cursor = rule.nextRunAt;
      const occurrences: string[] = [];
      while (cursor <= nowIso && occurrences.length < MAX_CATCH_UP_PER_RULE) {
        occurrences.push(cursor);
        cursor = addFrequency(cursor, rule.frequency);
      }
      if (occurrences.length === 0) continue;
      db.transaction((tx) => {
        const txDb = tx as unknown as AppDb;
        for (const occurredAt of occurrences) {
          createTransaction(txDb, {
            type: rule.type,
            amount: rule.amount,
            categoryId: rule.categoryId,
            accountId: rule.accountId,
            toAccountId: rule.toAccountId,
            occurredAt,
            note: rule.note,
            source: 'manual',
          });
        }
        updateRecurringRuleRun(txDb, rule.id, occurrences[occurrences.length - 1], cursor);
      });
      created += occurrences.length;
    } catch {
      // 单条规则生成失败不影响其它规则；下次启动会重试
    }
  }
  return created;
}
