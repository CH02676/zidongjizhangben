import type { ParsedCandidate, ParserInput } from '../types';
import { buildCandidate, classifyDirection, extractAmountToCents, extractExternalId, normalizeText } from './common';

/** 营销、物流、待支付类通知不参与记账。 */
const APP_NOISE_RE = /(优惠券|优惠|满减|立减|补贴|红包|促销|广告|抽奖|中奖|退订|回复T|会员|签到|积分|秒杀|降价|上新|直播|物流|已发货|派送中|已签收|预计送达|待支付|请尽快付款)/;

/** 「退款已受理/申请中」不代表退款已到账，等真正的退款通知再入账。 */
const REFUND_ACCEPTED_RE = /(退款已受理|受理退款|退款申请|退款处理中|审核中)/;

const PAYMENT_HINT_RE = /(退款|退回|退还|已支付|支付成功|付款成功|扣款|支出|订单支付)/;

const APP_NAME_PATTERNS: RegExp[] = [/(美团|大众点评|饿了么|淘宝|天猫|京东|拼多多|唯品会|抖音)/];

function extractAppName(text: string): string | null {
  for (const pattern of APP_NAME_PATTERNS) {
    const match = pattern.exec(text);
    if (match?.[1]) return match[1];
  }
  return null;
}

/** 消费类 App 通知解析：仅处理带明确支付/退款语义且有金额的通知；商户优先取文案里的 App 名称，否则用包名对应的 App 名称。 */
export function parseAppEvent(input: ParserInput, appName?: string | null): ParsedCandidate | null {
  const title = normalizeText(input.title);
  const text = normalizeText(input.text);
  const combined = `${title} ${text}`.trim();
  if (!combined) return null;
  if (APP_NOISE_RE.test(combined)) return null;
  if (REFUND_ACCEPTED_RE.test(combined)) return null;
  if (!PAYMENT_HINT_RE.test(combined)) return null;
  const amount = extractAmountToCents(combined);
  if (amount === null) return null;
  const direction = classifyDirection(combined);
  if (direction === 'unknown' || direction === 'pending') return null;
  const merchant = extractAppName(combined) ?? appName ?? null;
  const externalId = extractExternalId(combined);
  return buildCandidate({ direction, amount, merchant, externalId, text: combined });
}
