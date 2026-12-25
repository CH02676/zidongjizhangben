import type { ParsedCandidate, ParserInput } from '../types';
import { buildCandidateFromText, normalizeText } from './common';

const BANK_SMS_SHORT_CODE_RE = /^95\d{3}$/;
const BANK_SIGNATURE_RE = /[【\[]([^】\]]*银行[^】\]]*)[】\]]/;

export const SMS_NOISE_RE = /(验证码|校验码|动态码|密码|登录|注册|营销|退订|回复T|回复TD|优惠|活动|立减|满减|抽奖|中奖|积分|还款提醒|账单已出|最低还款|分期|促销|广告|流量|话费)/;

/** 银行短信发件人：95xxx 银行短号，或正文带「【XX银行】」签名。 */
export function isBankSmsSender(sender: string, text = ''): boolean {
  const value = sender.trim();
  if (!value) return false;
  if (BANK_SMS_SHORT_CODE_RE.test(value)) return true;
  return BANK_SIGNATURE_RE.test(text);
}

const MERCHANT_PATTERNS: RegExp[] = [
  /对方户名[:：]?\s*([^，,。;；\s]+)/,
  /商户(?:名称)?[:：]\s*([^，,。;；\s]+)/,
  /收款方[:：]\s*([^，,。;；\s]+)/,
  /在(.+?)(?:消费|支付|付款)/,
  /向(.+?)(?:转账|付款|支付)/,
  /来自(.+?)的(?:付款|转账|红包)/,
];

export function parseSmsEvent(input: ParserInput): ParsedCandidate | null {
  const sender = (input.sender ?? '').trim();
  const text = normalizeText(input.text);
  if (!sender || !text) return null;
  if (!isBankSmsSender(sender, text)) return null;
  if (SMS_NOISE_RE.test(text)) return null;
  return buildCandidateFromText({ text, merchantPatterns: MERCHANT_PATTERNS });
}
