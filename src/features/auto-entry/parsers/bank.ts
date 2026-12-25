import type { ParsedCandidate, ParserInput } from '../types';
import { buildCandidateFromText, normalizeText } from './common';

export const BANK_NOISE_RE = /(验证码|校验码|动态码|密码|营销|退订|回复T|优惠券|优惠活动|立减|满减|抽奖|中奖|还款提醒|账单已出|最低还款|分期|促销|广告)/;

const MERCHANT_PATTERNS: RegExp[] = [
  /对方户名[:：]?\s*([^，,。;；\s]+)/,
  /商户(?:名称)?[:：]\s*([^，,。;；\s]+)/,
  /收款方[:：]\s*([^，,。;；\s]+)/,
  /在(.+?)(?:消费|支付|付款)/,
  /向(.+?)(?:转账|付款|支付)/,
  /转账给(.+?)(?:[，,。;；\s¥￥]|$)/,
  /来自(.+?)的(?:付款|转账|红包)/,
];

export function parseBankEvent(input: ParserInput): ParsedCandidate | null {
  const title = normalizeText(input.title);
  const text = normalizeText(input.text);
  const combined = `${title} ${text}`.trim();
  if (!combined) return null;
  if (BANK_NOISE_RE.test(combined)) return null;
  return buildCandidateFromText({ text: combined, merchantPatterns: MERCHANT_PATTERNS });
}
