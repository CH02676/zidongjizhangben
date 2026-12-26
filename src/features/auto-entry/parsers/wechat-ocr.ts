import type { ParsedCandidate, ParserInput } from '../types';
import { toLocalIso } from '../../../lib/date';
import {
  buildCandidate, classifyDirection, cleanMerchant, extractAmountToCents, extractByPatterns,
  extractExternalId, normalizeText,
} from './common';

const OCR_BLOCKED_RE = /(请输入支付密码|输入密码|确认支付|确认付款|确认收款|等待.{0,4}确认收款|待你确认收款|支付失败|付款失败|转账失败|交易失败|交易关闭|待支付|等待付款|加载中|正在加载|待确认|全部确认|自动记账|权限引导|规则管理|按住.{0,8}(?:说话|转文字)|文件传输助手|开红包|(?:\[|【)(?:图片|语音|视频|表情|动画表情|文件|链接|位置)(?:\]|】))/;
const OCR_OUTCOME_RE = /(已支付|支付成功|付款成功|已付款|已扣款|扣款成功|转账成功|已转账|已退回|已退还|退款|收款到账|成功收款|已收款|收款成功|已收钱|已存入零钱|已领取|领取成功|红包到账|到账|入账|收入)/;
const LINE_AMOUNT_EXCLUDED_RE = /(优惠|立减|抵扣|红包抵扣|使用红包|红包优惠|积分|返现|代金券|原价)/;
const LINE_AMOUNT_PREFERRED_RE = /(实付|支付金额|付款金额|转账金额|交易金额)/;
const BARE_AMOUNT_LINE_RE = /^[¥￥\-−–－﹣—~≈]*\s*([0-9][0-9,]*\.[0-9]{2})\s*$/;

const OCR_MERCHANT_PATTERNS: RegExp[] = [
  /(?:商户(?:名称|全称)|收款方(?:名称|全称))[:：\s]+([^，,。;；\s]+)/,
  /商户(?:名称)?[:：]\s*([^，,。;；\s]+)/,
  /收款方(?:[:：]\s*|\s+)([^，,。;；\s]+)/,
  /向([^\s，,。;；]{1,20})(?:付款|转账|支付)/,
  /付款给([^\s，,。;；¥￥]{1,20})(?:[，,。;；\s¥￥]|$)/,
  /转账给([^\s，,。;；¥￥]{1,20})(?:[，,。;；\s¥￥]|$)/,
  /在([^\s，,。;；]{1,20})(?:消费|支付|付款)/,
  /([^你对\s]{1,20})已(?:收款|收钱)/,
  /来自([^\s，,。;；]{1,20})的(?:付款|转账|红包)/,
  /收到([^\s，,。;；]{1,20})的(?:付款|转账|红包)/,
];

const OCR_CHROME_WORDS = [
  '交易详情', '账单详情', '全部账单', '小程序', '喜欢', '优惠', '会员', '服务', '支付分',
  '团购', '外卖', '便宜', '查看', '订单', '扣费', '退款', '商品', '商户', '收单机构',
  '支付方式', '支付时间', '当前状态', '交易单号', '商户单号', '交易服务', '对订单有疑惑',
  '发起群收款', '电子凭证', '在此商户的交易', '此商户的交易', '管理扣费服务', '更多', '摇一摇', '完成',
  '联系人', '现在', '正在加载', '加载中', '收单', '备注', '实付', '金额',
  '申请电子凭证', '联系商家', '商家电话', '公众号', '本服务', '服务由', '财付通', '支付技术',
  '常见问题', '账单分类', '支付奖励', '查看商家订单', '投诉', '已存入零钱', '已领取', '领取成功',
];
const GENERIC_MERCHANTS = new Set(['微信', '微信支付', '微信收款助手', '支付宝', '云闪付', '服务通知', '自动记账']);

function lineAmounts(line: string): number[] {
  const values: number[] = [];
  const currencyAmount = extractAmountToCents(line);
  if (currencyAmount !== null) values.push(currencyAmount);
  const bare = BARE_AMOUNT_LINE_RE.exec(line.trim());
  if (bare?.[1]) {
    const cents = extractAmountToCents(`¥${bare[1]}`);
    if (cents !== null) values.push(cents);
  }
  return values;
}

function extractOcrAmount(lines: string[], text: string): number | null {
  const found: { lineIndex: number; cents: number }[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (LINE_AMOUNT_EXCLUDED_RE.test(line)) continue;
    for (const cents of lineAmounts(line)) found.push({ lineIndex: index, cents });
  }
  if (found.length === 0) return extractAmountToCents(text);
  const distinct = new Set(found.map((item) => item.cents));
  if (distinct.size === 1) return found[0].cents;
  const preferredIndexes = new Set<number>();
  lines.forEach((line, index) => {
    if (LINE_AMOUNT_PREFERRED_RE.test(line)) preferredIndexes.add(index);
  });
  const preferred = found
    .filter((item) => preferredIndexes.has(item.lineIndex) || preferredIndexes.has(item.lineIndex - 1) || preferredIndexes.has(item.lineIndex + 1))
    .map((item) => item.cents);
  const preferredDistinct = new Set(preferred);
  if (preferredDistinct.size === 1) return preferred[0];
  return null;
}

function isOcrMerchantCandidate(candidate: string): boolean {
  const value = candidate.trim();
  if (!value || value.length > 30) return false;
  if (/\s/.test(value)) return false;
  if (!/[\p{L}]/u.test(value)) return false;
  if (/^(?:\d{4}年|\d{1,2}:\d{2})/.test(value)) return false;
  if (OCR_CHROME_WORDS.some((word) => value.includes(word))) return false;
  const normalized = value.toLowerCase().replace(/[\s·•:：()（）]/g, '');
  if (GENERIC_MERCHANTS.has(normalized)) return false;
  if (/(支付成功|付款成功|交易成功|转账成功|已支付|收款方|收款商户)/.test(value)) return false;
  return true;
}

function extractOcrMerchant(lines: string[], amountCents: number): string | null {
  const amountIndex = lines.findIndex((line) => lineAmounts(line).includes(amountCents));
  if (amountIndex < 0) return null;
  for (let i = amountIndex - 1; i >= Math.max(0, amountIndex - 16); i -= 1) {
    if (isOcrMerchantCandidate(lines[i])) return cleanMerchant(lines[i]);
  }
  for (let i = amountIndex + 1; i < Math.min(lines.length, amountIndex + 4); i += 1) {
    if (isOcrMerchantCandidate(lines[i])) return cleanMerchant(lines[i]);
  }
  return null;
}

function extractLongNumericId(lines: string[]): string | null {
  for (const line of lines) {
    const match = /(?<!\d)(\d{16,64})(?!\d)/.exec(line);
    if (match?.[1]) return match[1];
  }
  return null;
}

const CN_TIME_RE = /(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日\s*(\d{1,2})[:：](\d{2})(?::(\d{2}))?/;
const STD_TIME_RE = /(\d{4})[-/](\d{1,2})[-/](\d{1,2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?/;
const PAYMENT_TIME_LABEL_RE = /((?:支付|交易|付款|退款|到账|入账|处理)时[间问])/;
const BILL_MARKER_RE = /(当前状态|支付时[间问]|交易时[间问]|付款时[间问]|退款时[间问]|到账时[间问]|交易单号|商户单号|退款单号)/;

function normalizeOcrTimeText(value: string): string | null {
  const match = CN_TIME_RE.exec(value) ?? STD_TIME_RE.exec(value);
  if (!match) return null;
  const [, year, month, day, hour, minute, second = '00'] = match;
  const iso = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}T${hour.padStart(2, '0')}:${minute}:${second}`;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return toLocalIso(date) === iso ? iso : null;
}

/** 从微信交易详情/账单详情 OCR 行里提取「支付时间」；无该标签时返回 null。 */
export function extractWechatPaymentTime(lines: string[]): string | null {
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const labelMatch = PAYMENT_TIME_LABEL_RE.exec(line);
    if (!labelMatch) continue;
    const label = labelMatch[0];
    const sameLine = normalizeOcrTimeText(line.slice((labelMatch.index ?? 0) + label.length));
    if (sameLine) return sameLine;
    for (let offset = 1; offset <= 3; offset += 1) {
      const next = lines[index + offset];
      if (!next) break;
      if (PAYMENT_TIME_LABEL_RE.test(next)) break;
      const parsed = normalizeOcrTimeText(next);
      if (parsed) return parsed;
    }
  }
  return null;
}

/** 解析微信支付成功页 / 交易详情页的截屏 OCR 多行文本（不依赖通知内容）。 */
export function parseWechatOcrEvent(input: ParserInput): ParsedCandidate | null {
  const text = normalizeText(input.text);
  if (!text) return null;
  const lines = input.text.split(/\r?\n/).map(normalizeText).filter(Boolean);
  if (OCR_BLOCKED_RE.test(text)) return null;
  const cueExpense = /摇一摇/.test(text) && /完成/.test(text) && !/(收款|到账|退款)/.test(text);
  if (!OCR_OUTCOME_RE.test(text) && !cueExpense) return null;
  const amount = extractOcrAmount(lines, text);
  if (amount === null) return null;
  let direction = classifyDirection(text);
  if (direction === 'unknown' && cueExpense) direction = 'expense';
  if (direction === 'unknown' || direction === 'pending') return null;
  const merchant = extractByPatterns(text, OCR_MERCHANT_PATTERNS) ?? extractOcrMerchant(lines, amount);
  const externalId = extractExternalId(text) ?? extractLongNumericId(lines);
  const occurredAt = extractWechatPaymentTime(lines);
  // 交易详情/账单详情/退款详情页一定包含支付或退款时间；未识别到时间说明页面未加载完整或 OCR 漏读，
  // 不生成记录，避免把历史账单按当前时间误记成新交易（即使读到了交易单号也先丢弃）。
  if (BILL_MARKER_RE.test(text) && !occurredAt) return null;
  const candidate = buildCandidate({ direction, amount, merchant, externalId, text });
  if (!candidate) return null;
  // 红包领取/存入零钱结果页：归类提示「红包」，方便用户确认时直接选中红包分类。
  const categoryHint = /红包/.test(text) && candidate.type === 'income' ? '红包' : candidate.categoryHint;
  const result: ParsedCandidate = { ...candidate, categoryHint };
  return occurredAt ? { ...result, occurredAt } : result;
}
