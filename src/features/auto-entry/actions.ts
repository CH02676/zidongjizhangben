import type { AppDb, PendingEntry, Transaction } from '../../db/types';
import { upsertAutoImportRule } from '../../db/repositories/autoImportRules';
import { getPendingEntry, listPendingEntries, setPendingEntryStatus } from '../../db/repositories/pendingEntries';
import { createTransaction } from '../../db/repositories/transactions';
import { getPendingDefaults } from './defaults';

export interface ConfirmPendingOptions {
  categoryId?: string | null;
  accountId?: string | null;
  toAccountId?: string | null;
  learn?: boolean;
}

function isRefundPending(pending: PendingEntry): boolean {
  return pending.categoryHint === '退款';
}

function learnRuleFromPending(db: AppDb, pending: PendingEntry, tx: Transaction): void {
  // 退款通知不学习商户规则：App 来源的商户只是 App 名（如美团），学了会把之后的付款也误记成退款。
  if (isRefundPending(pending)) return;
  const merchant = pending.merchant?.trim();
  if (!merchant) return;
  try {
    upsertAutoImportRule(db, {
      source: pending.source,
      matchType: 'merchant',
      matchValue: merchant,
      categoryId: pending.type === 'transfer' ? null : tx.categoryId,
      accountId: tx.accountId,
      ignore: false,
    });
  } catch {
    // 规则学习失败不影响已确认的流水
  }
}

/** 确认待确认：按指定值或默认归类生成正式流水，并学习商户规则。 */
export function confirmPendingEntry(db: AppDb, pendingId: string, options: ConfirmPendingOptions = {}): Transaction {
  const pending = getPendingEntry(db, pendingId);
  if (!pending) throw new Error('待确认记录不存在');
  if (pending.status !== 'pending') throw new Error('该记录已处理');
  const defaults = getPendingDefaults(db, pending);
  const accountId = options.accountId ?? defaults.accountId;
  if (!accountId) throw new Error('请选择账户');

  let tx: Transaction;
  if (pending.type === 'transfer') {
    const toAccountId = options.toAccountId ?? defaults.toAccountId;
    if (!toAccountId) throw new Error('请选择转入账户');
    tx = createTransaction(db, {
      type: 'transfer', amount: pending.amount, categoryId: null, accountId, toAccountId,
      occurredAt: pending.occurredAt, note: null, merchant: pending.merchant,
      source: pending.source, externalId: pending.externalId, status: 'normal', relatedId: null,
    });
  } else {
    const categoryId = options.categoryId ?? defaults.categoryId;
    if (!categoryId) throw new Error('请选择分类');
    tx = createTransaction(db, {
      type: pending.type, amount: pending.amount, categoryId, accountId, toAccountId: null,
      occurredAt: pending.occurredAt, note: null, merchant: pending.merchant,
      source: pending.source, externalId: pending.externalId, status: 'normal', relatedId: null,
    });
  }

  setPendingEntryStatus(db, pending.id, 'confirmed');
  if (options.learn !== false) learnRuleFromPending(db, pending, tx);
  return tx;
}

/** 忽略待确认：状态置 ignored，并按商户写入 ignore 规则。 */
export function ignorePendingEntry(db: AppDb, pendingId: string): void {
  const pending = getPendingEntry(db, pendingId);
  if (!pending) throw new Error('待确认记录不存在');
  if (pending.status !== 'pending') throw new Error('该记录已处理');
  setPendingEntryStatus(db, pending.id, 'ignored');
  // 忽略退款通知不写 ignore 规则，避免把该商户之后的真实消费通知一起吞掉。
  if (isRefundPending(pending)) return;
  const merchant = pending.merchant?.trim();
  if (!merchant) return;
  try {
    upsertAutoImportRule(db, {
      source: pending.source,
      matchType: 'merchant',
      matchValue: merchant,
      categoryId: null,
      accountId: null,
      ignore: true,
    });
  } catch {
    // 忽略规则写入失败不影响忽略
  }
}

export interface BatchConfirmResult {
  confirmed: number;
  failed: number;
}

/** 批量确认全部（或指定 id 的）待确认，默认归类失败的单条计入 failed 并保持 pending。 */
export function confirmPendingEntries(db: AppDb, ids?: string[]): BatchConfirmResult {
  const pending = listPendingEntries(db, 'pending');
  const targets = ids ? pending.filter((p) => ids.includes(p.id)) : pending;
  let confirmed = 0;
  let failed = 0;
  for (const entry of targets) {
    try {
      confirmPendingEntry(db, entry.id);
      confirmed += 1;
    } catch {
      failed += 1;
    }
  }
  return { confirmed, failed };
}
