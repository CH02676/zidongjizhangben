import type { AutoEntrySource, PendingEntryType } from '../../db/types';

export const DEDUPE_PENDING_WINDOW_MS = 90_000;
/** 历史 5 分钟流水时间窗口常量；主流水线已不再用金额+时间合并已落账流水，仅保留给纯函数测试/后续渠道使用。 */
export const DEDUPE_TRANSACTION_WINDOW_MS = 300_000;

export type SourceGroup = 'wechat' | 'alipay' | 'bank' | 'app';

export interface DedupeCandidate {
  source: AutoEntrySource;
  type: PendingEntryType;
  amount: number;
  merchant: string | null;
  externalId: string | null;
  occurredAt: string;
  channel?: string;
}

export interface DedupeTarget {
  id: string;
  source: string;
  type: string;
  amount: number;
  merchant: string | null;
  externalId: string | null;
  occurredAt: string;
  channel?: string;
}

/** 微信系 / 支付宝系 / 银行-SMS 系分开去重；manual、csv 返回 null（不参与去重）。 */
export function sourceGroup(source: string): SourceGroup | null {
  if (source === 'wechat') return 'wechat';
  if (source === 'alipay') return 'alipay';
  if (source === 'bank' || source === 'sms') return 'bank';
  if (source === 'app') return 'app';
  return null;
}

/** 支付渠道来源（微信/支付宝/银行/短信），用于与消费类 App 订单通知做跨来源去重。 */
export function isPaymentSource(source: string): boolean {
  return source === 'wechat' || source === 'alipay' || source === 'bank' || source === 'sms';
}

function normalizeMerchant(value: string | null): string | null {
  const trimmed = value?.trim().toLowerCase();
  return trimmed ? trimmed : null;
}

function merchantsCompatible(a: string | null, b: string | null): boolean {
  const na = normalizeMerchant(a);
  const nb = normalizeMerchant(b);
  if (!na || !nb) return true;
  return na === nb;
}

function timeDiffMs(a: string, b: string): number {
  return Math.abs(new Date(a).getTime() - new Date(b).getTime());
}

/**
 * 判断候选与一个已有目标是否重复：
 * - 双方都有单号时以单号为准（相同 → 重复；不同 → 两笔，不按时间/商户合并）；
 * - 否则要求同来源组、同方向、同金额、商户兼容，且时间差在窗口内。
 */
export function isDuplicateCandidate(candidate: DedupeCandidate, target: DedupeTarget, windowMs: number): boolean {
  if (candidate.externalId && target.externalId) return candidate.externalId === target.externalId;
  // 消费类 App 的订单通知与微信/支付宝/银行的支付通知可能描述同一笔支出：跨来源合并，互补商户信息。
  if (candidate.type === 'expense' && target.type === 'expense' && (candidate.source === 'app') !== (target.source === 'app')) {
    if (target.amount !== candidate.amount) return false;
    if (!merchantsCompatible(candidate.merchant, target.merchant)) return false;
    return timeDiffMs(candidate.occurredAt, target.occurredAt) <= windowMs;
  }
  // 时间窗口合并只用于跨渠道识别同一笔支付；同渠道同金额可能是接连发生的两笔真实支付。
  if (candidate.channel && target.channel && candidate.channel === target.channel) return false;
  const group = sourceGroup(candidate.source);
  if (!group || sourceGroup(target.source) !== group) return false;
  if (target.type !== candidate.type) return false;
  if (target.amount !== candidate.amount) return false;
  if (!merchantsCompatible(candidate.merchant, target.merchant)) return false;
  return timeDiffMs(candidate.occurredAt, target.occurredAt) <= windowMs;
}

export function findDuplicate(candidate: DedupeCandidate, targets: DedupeTarget[], windowMs: number): DedupeTarget | null {
  return targets.find((target) => isDuplicateCandidate(candidate, target, windowMs)) ?? null;
}
