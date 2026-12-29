import type { PendingEntryType } from '../../../db/types';
import type { ParsedCandidate } from '../types';

export type Direction = 'expense' | 'income' | 'refund' | 'pending' | 'unknown';
export type RedPacketStage = 'sent' | 'detail';

const RED_PACKET_SENT_RE = /(?:你发了一个红包|你发了.{0,4}红包|红包已发出|已发出红包|发出红包|红包已发送|发了个红包)/;
const RED_PACKET_DETAIL_RE = /(?:红包金额.{0,12}元|等待对方领取|待对方领取|红包待领取|未领取的红包|已被领完|已被领取|已领完|领取了你的红包|未被领取)/;

/** 区分「发出红包成功」事件与「红包详情页」事件：两笔同金额红包各自发出都应各记一条，详情页点击不能重复记账。 */
export function detectRedPacketStage(text: string): RedPacketStage | null {
  if (RED_PACKET_SENT_RE.test(text)) return 'sent';
  if (RED_PACKET_DETAIL_RE.test(text)) return 'detail';
  if (/红包/.test(text) && /(?:的红包|恭喜发财|大吉大利)/.test(text)) return 'detail';
  return null;
}

export function normalizeText(value: string): string {
  return value.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
}

const AMOUNT_RE = /(?:[¥￥]\s*|(?:RMB|CNY)\s*)([0-9][0-9,]*(?:\.[0-9]{1,2})?)(?![0-9.])|([0-9][0-9,]*(?:\.[0-9]{1,2})?)(?![0-9.])\s*元/;
/** 账单详情页可能只显示「-5.00」这种不带 ¥/元 的两位小数金额；排除日期与时间中的数字。 */
const BARE_AMOUNT_RE = /(?<![0-9A-Za-z.:])(?:[-−–－]\s*)?([0-9][0-9,]*\.[0-9]{2})(?![0-9.])/;

function rawAmountToCents(raw: string): number | null {
  const [yuanPart, fracPart = ''] = raw.replace(/,/g, '').split('.');
  const cents = Number(yuanPart) * 100 + Number(fracPart.padEnd(2, '0'));
  if (!Number.isSafeInteger(cents) || cents <= 0) return null;
  return cents;
}

/** 从通知文本提取第一处金额并转为整数「分」；无金额或非法返回 null。 */
export function extractAmountToCents(text: string): number | null {
  const match = AMOUNT_RE.exec(text);
  const raw = match?.[1] ?? match?.[2];
  if (!raw) return null;
  return rawAmountToCents(raw);
}

/** 提取账单页不带 ¥/元 的两位小数金额（如「-5.00」）；用于节点文本缺少货币符号的详情页。 */
export function extractBareAmountToCents(text: string): number | null {
  const match = BARE_AMOUNT_RE.exec(text);
  const raw = match?.[1];
  if (!raw) return null;
  return rawAmountToCents(raw);
}

const EXTERNAL_ID_PATTERNS: RegExp[] = [
  /(?:交易单号|订单号|交易号|流水号|凭证号|转账单号|红包单号|收款单号|单号)[:：\s]*([A-Za-z0-9]{6,})/,
];

export function extractExternalId(text: string): string | null {
  for (const pattern of EXTERNAL_ID_PATTERNS) {
    const match = pattern.exec(text);
    if (match?.[1]) return match[1];
  }
  return null;
}

const PENDING_RECEIPT_RE = /(请收款|待收款|等待(?:你|您)?(?:确认)?收款|待你收款|待你确认收款|等待你确认收款|待确认收款|待你收钱|等待你收钱)/;
const REFUND_RE = /(已退回|已退还|退回|退还|退款)/;
/** 明确表示退款已经发生的措辞；「将退回零钱 / 将原路退回」等将来时不算。 */
const REFUND_EXPLICIT_DONE_RE = /(已退回|已退还|已被?退还|已被?退回|退款成功|已退款|退款到账|已发起退款)/;
const PENDING_OUTGOING_TRANSFER_RE = /(待对方(?:确认)?收[款钱]|等待对方(?:确认)?收[款钱])/;
const PENDING_RED_PACKET_RE = /(等待对方领取|待对方领取|红包待领取|未领取的红包)/;
/** 红包/转账尚未领取时的「过期后将退回」提示，不是已经发生的退款。 */
const FUTURE_REFUND_RE = /(?:将于.{0,16}(?:发起退款|退回|退还)|(?:超时|逾期|到期)未领取|\d+\s*(?:小时|天)后.{0,16}?(?:发起退款|退回|退还|退款)|未领取.{0,16}?(?:退回|退还|发起退款))/;
const OUTGOING_RED_PACKET_RE = /(你发了一个红包|你发了.{0,4}红包|红包已发出|已发出红包|发出红包|红包已发送|发了个红包|等待对方领取|待对方领取|红包待领取|领取了你的红包|已被领完|已被领取|已领完|未领取的红包|未被领取)/;
const SENDER_RED_PACKET_DETAIL_RE = /(红包金额.{0,12}元|等待对方领取|待对方领取|红包待领取|领取了你的红包|已被领完|已被领取|已领完|未被领取|未领取的红包)/;
const COUNTERPARTY_RECEIVED_RE = /(对方已(?:收款|收钱|确认收款))/;
/** 当前正在展示的发出红包详情页状态（等待/领完），出现这些文案时不可能是旧的转账退款通知。 */
const ACTIVE_OUTGOING_RED_PACKET_RE = /(红包金额.{0,12}元|等待对方领取|待对方领取|红包待领取|领取了你的红包|已被领完|已被领取|已领完)/;
/** 红包已真正过期退款的明确结果文案；只有这些出现时才把红包退款判为 refund。 */
const RED_PACKET_REFUND_DONE_RE = /(已发起退款|已退回零钱|已退还零钱|退款成功|已退款|退款到账|原路退回|红包已过期|已过期)/;
const INCOME_RE = /(收款到账|成功收款|已收款|已收钱|收款成功|已存入零钱|已领取|领取成功|领取了.{0,12}红包|红包到账|收到.{0,12}?(?:转账|付款|红包)|向你转账|给你转账|转账给你|向我转账|给我转账|向你付款|给你付款|已收到|到账|入账|收入|转入|来自.+?的(?:付款|转账|红包)|收款\s*(?:[¥￥]\s*[0-9]|[0-9][0-9,]*\.[0-9]{1,2}|[0-9][0-9,]*\s*元))/;
const EXPENSE_RE = /(已支付|支付成功|付款成功|已付款|已扣款|扣款成功|消费|支出|付款|还款|转账|已转账|转出|取现|提现|你已转账|付款给|红包已发出|已发出红包|发出红包|红包已发送|你发了一个红包|你发了.{0,4}红包|发了个红包|红包金额|等待对方领取|待对方领取|红包待领取)/;

const STRONG_EXPENSE_RE = /(已支付|支付成功|付款成功|已付款|已扣款|扣款成功|交易成功)/;

/** 方向映射：待收款 / 退回 / 明确的支付成功 / 对方已收款（转出方） / 发出红包 / 收入 / 支出，按此优先级匹配。 */
export function classifyDirection(text: string): Direction {
  if (PENDING_RECEIPT_RE.test(text)) return 'pending';
  // 发出红包详情页的当前状态（等待领取/已被领完/领取了你的红包）优先于混合文本里旧转账卡片/其他窗口的「已退还」等退款字眼；
  // 真正过期退款页会带「已过期 / 已发起退款 / 已退回零钱」等明确结果文案。
  if (ACTIVE_OUTGOING_RED_PACKET_RE.test(text) && !RED_PACKET_REFUND_DONE_RE.test(text)
    && !/(?:已存入零钱|已存入钱包|已存入零钱通)/.test(text)) return 'expense';
  let futureRefundOnly = false;
  if (REFUND_RE.test(text)) {
    // 「待对方确认收款」转账页与未领取红包详情页可能同时出现「超时未领取将退回 / 将于24小时后发起退款」提示，
    // 即使 OCR 漏读了「等待对方领取」等状态词，只要仍是将来时退款提示且没有已退款结果词，也不能判为退款。
    futureRefundOnly = (PENDING_OUTGOING_TRANSFER_RE.test(text) || PENDING_RED_PACKET_RE.test(text) || FUTURE_REFUND_RE.test(text))
      && !REFUND_EXPLICIT_DONE_RE.test(text);
    if (!futureRefundOnly) return 'refund';
  }
  if (/红包/.test(text) && /(?:已过期|过期)/.test(text) && /(?:已存入零钱|已退回|已退还|退回零钱|退还零钱)/.test(text)) return 'refund';
  if (STRONG_EXPENSE_RE.test(text)) return 'expense';
  if (COUNTERPARTY_RECEIVED_RE.test(text)) return 'expense';
  // 发出的红包详情页（无论待领取还是已被领完/已领取）都是支出；收款方结果页带「已存入零钱」仍按收入。
  if (SENDER_RED_PACKET_DETAIL_RE.test(text) && !/(?:已存入零钱|已存入钱包|已存入零钱通)/.test(text)) return 'expense';
  if (
    /红包/.test(text)
    && /(?:的红包|红包金额|恭喜发财|大吉大利)/.test(text)
    && !/(?:已存入零钱|已存入钱包|已存入零钱通)/.test(text)
    && !/你领取了/.test(text)
  ) return 'expense';
  if (OUTGOING_RED_PACKET_RE.test(text)) return 'expense';
  if (/红包/.test(text) && REFUND_RE.test(text) && !RED_PACKET_REFUND_DONE_RE.test(text)) return 'expense';
  if (futureRefundOnly) return INCOME_RE.test(text) ? 'income' : 'expense';
  if (INCOME_RE.test(text)) return 'income';
  if (EXPENSE_RE.test(text)) return 'expense';
  return 'unknown';
}

export function cleanMerchant(raw: string): string | null {
  let value = raw.replace(/^[「“"'【\[]+|[」”"'】\]]+$/g, '').trim();
  value = value.replace(/(?:的)?(?:转账|付款|支付)$/, '').trim();
  value = value.replace(/的$/, '').trim();
  if (!value || value === '你' || value === '我' || value === '您') return null;
  return value.length > 30 ? value.slice(0, 30) : value;
}

export function extractByPatterns(text: string, patterns: RegExp[]): string | null {
  for (const pattern of patterns) {
    const match = pattern.exec(text);
    const raw = match?.[1]?.trim();
    if (!raw) continue;
    const cleaned = cleanMerchant(raw);
    if (cleaned) return cleaned;
  }
  return null;
}

const SELF_TRANSFER_DIRECT_RE = /(还款|提现|本人|转入余额宝|转出余额宝|余额宝转入|余额宝转出|转入零钱通|转出零钱通|零钱通转入|零钱通转出)/;

/** 本人账户关键词 → 内部划转。对「余额宝/零钱通/花呗/信用卡」做语境收敛，避免把日常消费误判为转账。 */
export function detectSelfTransfer(text: string, merchant: string | null): boolean {
  const combined = `${text} ${merchant ?? ''}`;
  if (SELF_TRANSFER_DIRECT_RE.test(combined)) return true;
  if (/花呗/.test(combined) && /(还款|转入|转出|充值)/.test(combined) && !/花呗(付款|支付|消费)/.test(combined)) return true;
  if (/信用卡/.test(combined) && /(转账|转入|转出|充值)/.test(combined)) return true;
  return false;
}

export interface BuildCandidateParams {
  direction: Direction;
  amount: number;
  merchant: string | null;
  externalId: string | null;
  text: string;
}

export function buildCandidate(params: BuildCandidateParams): ParsedCandidate | null {
  const { direction, amount, merchant, externalId, text } = params;
  if (!Number.isSafeInteger(amount) || amount <= 0) return null;
  if (direction === 'refund') return { type: 'refund', amount, merchant, externalId, categoryHint: '退款' };
  if (direction === 'income') return { type: 'income', amount, merchant, externalId, categoryHint: null };
  if (direction === 'expense') {
    if (detectSelfTransfer(text, merchant)) return { type: 'transfer', amount, merchant, externalId, categoryHint: '转账与往来' };
    return {
      type: 'expense', amount, merchant, externalId,
      categoryHint: /(转账(?!成功)|汇款)/.test(text) ? '转账与往来' : null,
    };
  }
  return null;
}

export interface CandidateFromTextParams {
  text: string;
  merchantPatterns: RegExp[];
}

/** 解析器公共收尾：提取金额/方向/商户/单号并构造候选；不满足条件返回 null。 */
export function buildCandidateFromText(params: CandidateFromTextParams): ParsedCandidate | null {
  const { text, merchantPatterns } = params;
  const amount = extractAmountToCents(text);
  if (amount === null) return null;
  const direction = classifyDirection(text);
  if (direction === 'unknown' || direction === 'pending') return null;
  const merchant = extractByPatterns(text, merchantPatterns);
  const externalId = extractExternalId(text);
  return buildCandidate({ direction, amount, merchant, externalId, text });
}

export function toDedupeType(type: ParsedCandidate['type']): PendingEntryType {
  return type === 'refund' ? 'income' : type;
}
