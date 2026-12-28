import type { AppDb, AutoEntrySource, AutoImportRule, PendingEntry, PendingEntryType, Transaction } from '../../db/types';
import { getAccount } from '../../db/repositories/accounts';
import { incrementAutoImportRuleHit, listAutoImportRules } from '../../db/repositories/autoImportRules';
import { getCategory } from '../../db/repositories/categories';
import { createPendingEntry, enrichPendingEntry, listPendingEntries } from '../../db/repositories/pendingEntries';
import { getSetting, setSetting } from '../../db/repositories/settings';
import { createTransaction, getTransactionByExternalId, listTransactionsByRange } from '../../db/repositories/transactions';
import { shiftSeconds } from '../../lib/date';
import { errorMessage } from '../../lib/errors';
import {
  DEDUPE_PENDING_WINDOW_MS, RED_PACKET_DEDUPE_WINDOW_MS, findDuplicate, isPaymentSource, sourceGroup,
  type DedupeCandidate, type DedupeTarget,
} from './dedupe';
import { resolveDefaultAccountId, resolveDefaultCategoryId, suggestTransferTargetId } from './defaults';
import { parseAutoEntryEvent } from './parsers/index';
import { toDedupeType } from './parsers/common';
import { resolveSource } from './packages';
import { findMatchingRule } from './rules';
import type { AutoEntryEvent, ParsedCandidate, PipelineOutcome } from './types';
import { WECHAT_NOTICE_HIDDEN_SETTING, isWechatHiddenNoticeText } from './wechat-notice';

export type { PipelineOutcome };

interface RuleEntry {
  source: AutoEntrySource;
  type: PendingEntryType;
  amount: number;
  merchant: string | null;
  externalId: string | null;
  occurredAt: string;
  categoryHint: string | null;
}

/** 账单详情 OCR 可回溯的最大时长；更早的历史账单打开时不生成待确认。 */
const STALE_BILL_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const FUTURE_BILL_MAX_SKEW_MS = 5 * 60 * 1000;
const PARSED_TIME_TX_DEDUPE_WINDOW_MS = 180_000;

function merchantsCompatible(a: string | null, b: string | null): boolean {
  const na = a?.trim().toLowerCase() || null;
  const nb = b?.trim().toLowerCase() || null;
  if (!na || !nb) return true;
  return na === nb;
}

function toPendingTarget(entry: PendingEntry): DedupeTarget {
  return {
    id: entry.id, source: entry.source, type: entry.type, amount: entry.amount,
    merchant: entry.merchant, externalId: entry.externalId, occurredAt: entry.occurredAt,
    channel: entry.channel, eventKey: entry.eventKey, categoryHint: entry.categoryHint,
  };
}

function enrichFromCandidate(db: AppDb, pending: PendingEntry, candidate: ParsedCandidate): void {
  enrichPendingEntry(db, pending.id, {
    merchant: candidate.merchant,
    externalId: candidate.externalId,
    categoryHint: candidate.categoryHint,
    occurredAt: candidate.occurredAt ?? null,
  });
}

function resolveRuleCategoryId(db: AppDb, type: 'expense' | 'income', ruleCategoryId: string | null, hint: string | null): string | null {
  if (ruleCategoryId) {
    const category = getCategory(db, ruleCategoryId);
    if (!category || category.kind !== type || category.archived) return null;
    return category.id;
  }
  return resolveDefaultCategoryId(db, type, hint);
}

function resolveRuleAccountId(db: AppDb, source: AutoEntrySource, ruleAccountId: string | null): string | null {
  if (ruleAccountId) {
    const account = getAccount(db, ruleAccountId);
    if (!account || account.archived) return null;
    return account.id;
  }
  return resolveDefaultAccountId(db, source);
}

/** 按规则直接落库；规则指向的分类/账户失效时返回 null（降级进待确认）。 */
function recordWithRule(db: AppDb, entry: RuleEntry, rule: AutoImportRule): Transaction | null {
  if (entry.type === 'transfer') {
    const fromAccountId = resolveRuleAccountId(db, entry.source, rule.accountId);
    if (!fromAccountId) return null;
    const toAccountId = suggestTransferTargetId(db, fromAccountId, entry.merchant);
    if (!toAccountId || toAccountId === fromAccountId) return null;
    return createTransaction(db, {
      type: 'transfer', amount: entry.amount, categoryId: null, accountId: fromAccountId, toAccountId,
      occurredAt: entry.occurredAt, note: null, merchant: entry.merchant, source: entry.source,
      externalId: entry.externalId, status: 'normal', relatedId: null,
    });
  }
  const categoryId = resolveRuleCategoryId(db, entry.type, rule.categoryId, entry.categoryHint);
  const accountId = resolveRuleAccountId(db, entry.source, rule.accountId);
  if (!categoryId || !accountId) return null;
  return createTransaction(db, {
    type: entry.type, amount: entry.amount, categoryId, accountId, toAccountId: null,
    occurredAt: entry.occurredAt, note: null, merchant: entry.merchant, source: entry.source,
    externalId: entry.externalId, status: 'normal', relatedId: null,
  });
}

/**
 * 自动记账主流水线：渠道过滤 → 解析 → 去重 → 规则 → 落库或待确认；退款按普通收入处理，不改动原支出流水。
 * 任何异常都转为 failed，不影响其它通知与手动记账。
 */
export function processAutoEntryEvent(db: AppDb, event: AutoEntryEvent): PipelineOutcome {
  try {
    const source = resolveSource(event);
    if (!source) return { kind: 'ignored', reason: 'filtered' };
    const wechatNotification = source === 'wechat' && event.channel === 'notification';
    if (wechatNotification && isWechatHiddenNoticeText(event.text)) {
      setSetting(db, WECHAT_NOTICE_HIDDEN_SETTING, '1');
    }
    const candidate = parseAutoEntryEvent(event, source);
    if (!candidate) return { kind: 'ignored', reason: 'unparsed' };
    if (wechatNotification && getSetting(db, WECHAT_NOTICE_HIDDEN_SETTING) === '1') {
      setSetting(db, WECHAT_NOTICE_HIDDEN_SETTING, '0');
    }
    const nowMs = new Date(event.postedAt).getTime();
    if (candidate.occurredAt) {
      const parsedMs = new Date(candidate.occurredAt).getTime();
      if (Number.isNaN(parsedMs)) return { kind: 'ignored', reason: 'stale' };
      const ageMs = nowMs - parsedMs;
      if (ageMs > STALE_BILL_MAX_AGE_MS || ageMs < -FUTURE_BILL_MAX_SKEW_MS) {
        return { kind: 'ignored', reason: 'stale' };
      }
    }
    const occurredAt = candidate.occurredAt ?? event.postedAt;
    const dedupeCandidate: DedupeCandidate = {
      source, type: toDedupeType(candidate.type), amount: candidate.amount,
      merchant: candidate.merchant, externalId: candidate.externalId, occurredAt, channel: event.channel,
      eventKey: event.eventId ?? null, categoryHint: candidate.categoryHint, redPacketStage: candidate.redPacketStage ?? null,
    };

    if (candidate.externalId && getTransactionByExternalId(db, candidate.externalId)) {
      return { kind: 'ignored', reason: 'duplicate' };
    }
    // 界面 OCR 带明确支付时间时，补查同来源、同金额、同方向、商户兼容且时间接近的已落账流水，
    // 避免打开历史账单详情页重复生成待确认（旧流水可能没有交易单号）。
    if (candidate.occurredAt) {
      const windowSeconds = PARSED_TIME_TX_DEDUPE_WINDOW_MS / 1000;
      const entryTypeForDup: PendingEntryType = candidate.type === 'refund' ? 'income' : candidate.type;
      const existing = listTransactionsByRange(
        db,
        shiftSeconds(candidate.occurredAt, -windowSeconds),
        shiftSeconds(candidate.occurredAt, windowSeconds + 1),
      ).find((tx) => tx.source === source && tx.type === entryTypeForDup
        && tx.amount === candidate.amount
        && merchantsCompatible(tx.merchant, candidate.merchant));
      if (existing) return { kind: 'ignored', reason: 'duplicate' };
    }

    const pendingEntries = listPendingEntries(db, 'pending');
    const pendingDup = findDuplicate(dedupeCandidate, pendingEntries.map(toPendingTarget), DEDUPE_PENDING_WINDOW_MS);
    if (pendingDup) {
      const existing = pendingEntries.find((p) => p.id === pendingDup.id);
      if (existing) enrichFromCandidate(db, existing, candidate);
      return { kind: 'ignored', reason: 'duplicate' };
    }
    // 退款可能同时出现在 App 通知与微信/支付宝退款页面：不同来源、同金额且 90 秒内的退款视为同一笔。
    if (candidate.type === 'refund') {
      const windowSeconds = DEDUPE_PENDING_WINDOW_MS / 1000;
      const sameRefundPending = pendingEntries.some((p) => p.type === 'income' && p.categoryHint === '退款'
        && p.amount === candidate.amount
        && sourceGroup(p.source) !== sourceGroup(source)
        && Math.abs(new Date(p.occurredAt).getTime() - new Date(occurredAt).getTime()) <= DEDUPE_PENDING_WINDOW_MS);
      const sameRefundTx = listTransactionsByRange(
        db, shiftSeconds(occurredAt, -windowSeconds - 1), shiftSeconds(occurredAt, windowSeconds + 1),
      ).some((tx) => tx.type === 'income' && tx.amount === candidate.amount
        && sourceGroup(tx.source) !== sourceGroup(source)
        && Math.abs(new Date(tx.occurredAt).getTime() - new Date(occurredAt).getTime()) <= DEDUPE_PENDING_WINDOW_MS);
      if (sameRefundPending || sameRefundTx) return { kind: 'ignored', reason: 'duplicate' };
    }

    // 发出红包详情页没有单号/时间：10 分钟内同来源同金额的红包支出若已确认落账，再次点开详情不再重复生成（也不叠加退款收入）。
    if (candidate.type === 'expense' && candidate.categoryHint === '红包' && source === 'wechat'
      && candidate.redPacketStage === 'detail') {
      const windowSeconds = RED_PACKET_DEDUPE_WINDOW_MS / 1000;
      const recentRedPacketTx = listTransactionsByRange(
        db, shiftSeconds(occurredAt, -windowSeconds), shiftSeconds(occurredAt, windowSeconds + 1),
      ).find((tx) => tx.source === source && tx.type === 'expense' && tx.amount === candidate.amount);
      if (recentRedPacketTx) return { kind: 'ignored', reason: 'duplicate' };
    }
    // 只按单号与未确认待确认去重；同金额的下一笔支付可能是真实交易，不能按时间窗口吞掉。
    // 例外：消费类 App 订单通知与微信/支付宝/银行支付通知描述同一笔支出时，已落账的也不再重复记账。
    if (candidate.type !== 'refund' && (isPaymentSource(source) || source === 'app')) {
      const windowSeconds = DEDUPE_PENDING_WINDOW_MS / 1000;
      const crossApp = listTransactionsByRange(
        db,
        shiftSeconds(occurredAt, -windowSeconds - 1),
        shiftSeconds(occurredAt, windowSeconds + 1),
      ).find((t) => {
        const crossSource = (source === 'app' && isPaymentSource(t.source)) || (t.source === 'app' && isPaymentSource(source));
        return crossSource && t.type === dedupeCandidate.type && t.amount === candidate.amount;
      });
      if (crossApp) return { kind: 'ignored', reason: 'duplicate' };
    }
    const entryType: PendingEntryType = candidate.type === 'refund' ? 'income' : candidate.type;
    const categoryHint = candidate.categoryHint ?? (candidate.type === 'refund' ? '退款' : null);
    const ruleEntry: RuleEntry = {
      source, type: entryType, amount: candidate.amount, merchant: candidate.merchant,
      externalId: candidate.externalId, occurredAt, categoryHint,
    };
    // 退款通知不命中自动规则、不自动落账，始终进入待确认由用户确认。
    if (candidate.type !== 'refund') {
      const rule = findMatchingRule(listAutoImportRules(db), { source, merchant: candidate.merchant });
      if (rule?.ignore) return { kind: 'ignored', reason: 'rule' };
      if (rule) {
        const recorded = recordWithRule(db, ruleEntry, rule);
        if (recorded) {
          incrementAutoImportRuleHit(db, rule.id);
          return { kind: 'recorded', transactionId: recorded.id, amount: recorded.amount, type: entryType };
        }
      }
    }

    const pending = createPendingEntry(db, {
      source, channel: event.channel, type: entryType, amount: candidate.amount, merchant: candidate.merchant,
      occurredAt, externalId: candidate.externalId, eventKey: event.eventId ?? null, categoryHint,
    });
    return { kind: 'pending', pendingId: pending.id, amount: pending.amount, type: pending.type };
  } catch (error) {
    return { kind: 'failed', error: errorMessage(error, '自动记账失败') };
  }
}
