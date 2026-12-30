import type { AutoEntrySource, PendingEntryType } from '../../db/types';

export const DEDUPE_PENDING_WINDOW_MS = 90_000;
/** 同一个页面在加载/多窗口切换/重复点开期间可能以不同 event key 连续触发多次 OCR；短时间内仍视为同一笔。 */
export const ACCESSIBILITY_PAGE_CHURN_WINDOW_MS = 15_000;
/** 同一笔支付偶尔会在几秒内从同一渠道连续推送两条通知（如微信支付与通知重复触发）；极短窗口内同金额流出合并。 */
export const SAME_CHANNEL_OUTFLOW_DEDUPE_WINDOW_MS = 3_000;
/** 红包详情页没有单号/时间，同一红包反复点开（含领完前后）按同金额+红包提示合并的窗口。 */
export const RED_PACKET_DEDUPE_WINDOW_MS = 10 * 60_000;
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
  eventKey?: string | null;
  categoryHint?: string | null;
  redPacketStage?: 'sent' | 'detail' | null;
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
  eventKey?: string | null;
  categoryHint?: string | null;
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

function isOutflowType(type: string): boolean {
  return type === 'expense' || type === 'transfer';
}

/** 支出与转账都属于流出，同一笔支付在通知/无障碍里可能被一方识别为转账（如付款方式里有余额宝字样），视为兼容。 */
function typesCompatible(a: string, b: string): boolean {
  return a === b || (isOutflowType(a) && isOutflowType(b));
}

function isWalletBankPair(a: SourceGroup, b: SourceGroup): boolean {
  const wallet = (g: SourceGroup) => g === 'wechat' || g === 'alipay';
  return (a === 'bank' && wallet(b)) || (b === 'bank' && wallet(a));
}

/**
 * 判断候选与一个已有目标是否重复：
 * - 双方都有单号时以单号为准（相同 → 重复；不同 → 两笔，不按时间/商户合并）；
 * - 消费类 App 订单通知与支付渠道通知描述同一笔流出时合并；
 * - 支付宝/微信与银行通知/短信（银行卡扣款）描述同一笔支付时合并；
 * - 无障碍同一页面的多次快照（同源同渠道）合并；
 * - 其余情况要求同来源组、同渠道、方向兼容、同金额、商户兼容，且时间差在窗口内（同渠道同金额视为两笔）。
 */
export function isDuplicateCandidate(candidate: DedupeCandidate, target: DedupeTarget, windowMs: number): boolean {
  if (candidate.externalId && target.externalId) return candidate.externalId === target.externalId;

  const sameAmount = target.amount === candidate.amount;
  const compatibleMerchant = merchantsCompatible(candidate.merchant, target.merchant);
  const withinWindow = timeDiffMs(candidate.occurredAt, target.occurredAt) <= windowMs;

  // 消费类 App 的订单通知与微信/支付宝/银行的支付通知可能描述同一笔支出：跨来源合并，互补商户信息。
  const appBridge = (candidate.source === 'app') !== (target.source === 'app');
  if (appBridge && isOutflowType(candidate.type) && isOutflowType(target.type)) {
    return sameAmount && compatibleMerchant && withinWindow;
  }

  const cg = sourceGroup(candidate.source);
  const tg = sourceGroup(target.source);
  if (!cg || !tg) return false;

  // 银行卡扣款会同时来支付宝/微信通知和银行通知/短信：跨钱包与银行合并（仅流出，避免两笔到账被误并）。
  if (cg !== tg && isWalletBankPair(cg, tg)) {
    return isOutflowType(candidate.type) && isOutflowType(target.type)
      && sameAmount && compatibleMerchant && withinWindow;
  }

  if (cg !== tg) return false;

  // 无障碍读取同一页面的多次快照（同源同渠道、同页面事件 key）合并；不同页面的同金额收入/转账不能合并，
  // 但页面加载/多窗口切换导致的极短时间不同 key 快照仍合并，避免同一页面出现多条待确认。
  if (candidate.channel === 'accessibility' && target.channel === 'accessibility') {
    // 每次发出红包都是一个独立页面/事件：相同金额的两笔红包必须各自入账，只合并同一事件（相同 event key）的重复快照。
    if (candidate.redPacketStage === 'sent') {
      return typesCompatible(candidate.type, target.type) && sameAmount && compatibleMerchant
        && !!candidate.eventKey && candidate.eventKey === target.eventKey && withinWindow;
    }
    // 发出的红包详情页没有单号/时间：同一红包反复点开（如从「等待领取」到「已被领完」）在 10 分钟内按同金额+支出合并。
    // 但两个独立的「发出红包」事件不会走这一条，避免 10 分钟内两笔同金额红包被误并。
    if (candidate.categoryHint === '红包' && target.categoryHint === '红包'
      && candidate.type === 'expense' && target.type === 'expense' && sameAmount
      && timeDiffMs(candidate.occurredAt, target.occurredAt) <= RED_PACKET_DEDUPE_WINDOW_MS) {
      return true;
    }
    if (candidate.eventKey && target.eventKey && candidate.eventKey !== target.eventKey) {
      return typesCompatible(candidate.type, target.type) && sameAmount && compatibleMerchant
        && timeDiffMs(candidate.occurredAt, target.occurredAt) <= Math.min(windowMs, ACCESSIBILITY_PAGE_CHURN_WINDOW_MS);
    }
    return typesCompatible(candidate.type, target.type) && sameAmount && compatibleMerchant && withinWindow;
  }

  // 同一渠道（例如两条微信通知）在 3 秒内出现同金额流出，视为同一笔支付重复推送；
  // 超过 3 秒仍按两笔真实支付处理，避免连续同金额支付被误合并。
  if (isOutflowType(candidate.type) && isOutflowType(target.type)
    && sameAmount && compatibleMerchant
    && timeDiffMs(candidate.occurredAt, target.occurredAt) <= SAME_CHANNEL_OUTFLOW_DEDUPE_WINDOW_MS) {
    return true;
  }

  // 其余时间窗口合并不用于同渠道同金额：可能是接连发生的两笔真实支付。
  if (candidate.channel && target.channel && candidate.channel === target.channel) return false;
  return typesCompatible(candidate.type, target.type) && sameAmount && compatibleMerchant && withinWindow;
}

export function findDuplicate(candidate: DedupeCandidate, targets: DedupeTarget[], windowMs: number): DedupeTarget | null {
  return targets.find((target) => isDuplicateCandidate(candidate, target, windowMs)) ?? null;
}
