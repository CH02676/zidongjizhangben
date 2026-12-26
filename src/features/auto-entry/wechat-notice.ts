import { normalizeText } from './parsers/common';

/** 检测到微信隐藏通知内容时写入的设置标记（仅存布尔值，不保存通知原文）。 */
export const WECHAT_NOTICE_HIDDEN_SETTING = 'wechat_notice_hidden_detected';

export const WECHAT_NOTICE_GUIDE_PATH = '我 → 设置 → 新消息通知 → 通知显示消息详情';

const WECHAT_HIDDEN_NOTICE_RE = /^(?:\d+个联系人发来\d+条消息|你收到(?:了)?[\d一二两三四五六七八九十百]*条?新?消息)$/;

/** 微信关闭「通知显示消息详情」时系统通知只有“N个联系人发来N条消息”这类摘要，不含金额。 */
export function isWechatHiddenNoticeText(text: string): boolean {
  return WECHAT_HIDDEN_NOTICE_RE.test(normalizeText(text));
}
