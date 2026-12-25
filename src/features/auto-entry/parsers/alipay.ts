import type { ParsedCandidate, ParserInput } from '../types';
import { buildCandidateFromText, normalizeText } from './common';

const ALIPAY_TITLE_RE = /支付宝|付款成功|收款到账|转账成功|退款/;

const MERCHANT_PATTERNS: RegExp[] = [
  /商户(?:名称)?[:：]\s*([^，,。;；\s]+)/,
  /收款方[:：]\s*([^，,。;；\s]+)/,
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
  return buildCandidateFromText({ text, merchantPatterns: MERCHANT_PATTERNS });
}
