import type { ParsedCandidate, ParserInput } from '../types';
import { buildCandidateFromText, normalizeText } from './common';
import { parseWechatOcrEvent } from './wechat-ocr';

const WECHAT_TITLE_RE = /微信(支付|收款|转账|退款)/;

const MERCHANT_PATTERNS: RegExp[] = [
  /商户(?:名称)?[:：]\s*([^，,。;；\s]+)/,
  /收款方[:：\s]*([^，,。;；\s]+)/,
  /向(.+?)(?:付款|转账|支付)/,
  /付款给(.+?)(?:[，,。;；\s¥￥]|$)/,
  /转账给(.+?)(?:[，,。;；\s¥￥]|$)/,
  /在(.+?)(?:消费|支付|付款)/,
  /([^你对\s]{1,20})已(?:收款|收钱)/,
  /来自(.+?)的(?:付款|转账|红包)/,
  /收到(.+?)的(?:付款|转账|红包)/,
];

/** 仅解析微信支付/收款/转账/退款类通知；普通聊天消息（标题为联系人）直接忽略。 */
export function parseWechatEvent(input: ParserInput): ParsedCandidate | null {
  const title = normalizeText(input.title);
  const text = normalizeText(input.text);
  if (!title || !WECHAT_TITLE_RE.test(title)) return null;
  if (!text) return null;
  // 截屏 OCR 结果按行拼接（含换行）；走微信专用的多行识别规则，单行通知/节点路径保持不变。
  if (input.text.includes('\n')) return parseWechatOcrEvent(input);
  return buildCandidateFromText({ text, merchantPatterns: MERCHANT_PATTERNS });
}
