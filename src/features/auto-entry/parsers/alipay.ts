import type { ParsedCandidate, ParserInput } from '../types';
import { buildCandidate, classifyDirection, extractAmountToCents, extractBareAmountToCents, extractByPatterns, extractExternalId, normalizeText } from './common';

const ALIPAY_TITLE_RE = /支付宝|付款成功|收款到账|转账成功|退款/;

const MERCHANT_PATTERNS: RegExp[] = [
  /商户(?:名称)?[:：]\s*([^，,。;；\s]+)/,
  /收款方(?:全称|名称)?[:：\s]*([^，,。;；\s]+)/,
  /向(.+?)(?:付款|转账|支付)/,
  /付款给(.+?)(?:[，,。;；\s¥￥]|$)/,
  /转账给(.+?)(?:[，,。;；\s¥￥]|$)/,
  /在(.+?)(?:消费|支付|付款)/,
  /来自(.+?)的(?:付款|转账|红包)/,
  /收到(.+?)的(?:付款|转账|红包)/,
];

export function parseAlipayEvent(input: ParserInput): ParsedCandidate | null {
  const title = normalizeText(input.title);
  const text = normalizeText(input.text);
  if (!title || !ALIPAY_TITLE_RE.test(title)) return null;
  if (!text) return null;
  const amount = extractAmountToCents(text) ?? extractBareAmountToCents(text);
  if (amount === null) return null;
  const direction = classifyDirection(text);
  if (direction === 'unknown' || direction === 'pending') return null;
  const merchant = extractByPatterns(text, MERCHANT_PATTERNS);
  const externalId = extractExternalId(text);
  return buildCandidate({ direction, amount, merchant, externalId, text });
}
