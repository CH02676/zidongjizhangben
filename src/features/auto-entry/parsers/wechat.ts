import type { ParsedCandidate, ParserInput } from '../types';
import { buildCandidateFromText, detectRedPacketStage, normalizeText } from './common';
import { parseWechatOcrEvent } from './wechat-ocr';

const WECHAT_TITLE_RE = /(?:微信(?:支付|收款|转账|退款|红包|经营)|服务通知)/;
const MAX_SINGLE_LINE_LENGTH = 400;
const CHAT_ARTIFACT_RE = /(?:\[|【)(?:图片|语音|视频|表情|动画表情|文件|链接|位置)(?:\]|】)/;
const NODE_BLOCKED_RE = /(按住.{0,8}(?:说话|转文字)|待确认|全部确认|自动记账|权限引导|规则管理|加载中|正在加载)/;

const MERCHANT_PATTERNS: RegExp[] = [
  /商户(?:名称)?[:：]\s*([^，,。;；\s]+)/,
  /收款方[:：\s]*([^，,。;；\s]+)/,
  /向([^你\s].*?)(?:付款|转账|支付)/,
  /付款给(.+?)(?:[，,。;；\s¥￥]|$)/,
  /转账给(.+?)(?:[，,。;；\s¥￥]|$)/,
  /在(.+?)(?:消费|支付|付款)/,
  /([^你对\s]{1,20})已(?:收款|收钱)/,
  /(?:来自|收到(?:了)?|领取了?)([^你我]+?)的(?:付款|转账|红包)/,
  /([^，,。;；\s¥￥]{1,20})(?:向你|给你|给我)(?:转账|付款)/,
];

/** 仅解析微信支付/收款/转账/退款/红包类通知；普通聊天消息（标题为联系人）直接忽略。 */
export function parseWechatEvent(input: ParserInput): ParsedCandidate | null {
  const title = normalizeText(input.title);
  const text = normalizeText(input.text);
  if (!title) return null;
  if (!text) return null;
  if (!WECHAT_TITLE_RE.test(title)) {
    // 联系人会话里收到的转账/退款卡片通知（标题是联系人昵称，不是微信支付服务号）：
    // 只在文案同时具备强转账结果语义与金额时才放行，避免把普通聊天内容当成账单。
    const strongTransferNotice = (
      /(?:\[转账\]|转账)/.test(text)
      && /(?:已退还|已被退还|已退回|已被退回|对方已收款|对方已收钱|待对方确认收款|等待对方确认收款)/.test(text)
    ) || /(?:已被退还|已被退回)/.test(text);
    const hasAmount = /(?:[¥￥]\s*[0-9]|[0-9][0-9,]*\.[0-9]{1,2}\s*元)/.test(text);
    if (!strongTransferNotice || !hasAmount) return null;
  }
  // 截屏 OCR 结果按行拼接（含换行）；走微信专用的多行识别规则。
  if (input.text.includes('\n')) return parseWechatOcrEvent(input);
  // 单行节点文本（无障碍读取的整页文本被空格拼成一行）：聊天列表/聊天页常带 [图片] 等占位符，
  // 或整页文本很长，容易把旧消息预览里的「已支付¥xx」误当新付款；这类文本直接忽略。
  if (text.length > MAX_SINGLE_LINE_LENGTH) return null;
  if (CHAT_ARTIFACT_RE.test(text) || NODE_BLOCKED_RE.test(text)) return null;
  const candidate = buildCandidateFromText({ text, merchantPatterns: MERCHANT_PATTERNS });
  if (!candidate) return null;
  const withMerchant = candidate.merchant && /\s/.test(candidate.merchant) ? { ...candidate, merchant: null } : candidate;
  const redPacketCue = /红包/.test(text) || /(?:恭喜发财|大吉大利|已被领完|已被领取|已领完|等待对方领取|待对方领取|领取了你的红包)/.test(text);
  const redPacketStage = withMerchant.type === 'expense' ? detectRedPacketStage(text) : null;
  const result: ParsedCandidate = withMerchant.type !== 'refund' && redPacketCue
    ? {
      ...withMerchant,
      merchant: withMerchant.type === 'expense' ? null : withMerchant.merchant,
      categoryHint: '红包',
    }
    : withMerchant;
  return redPacketStage ? { ...result, redPacketStage } : result;
}
