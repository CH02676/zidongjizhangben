import type { AutoEntrySource } from '../../../db/types';
import { APP_PACKAGES } from '../packages';
import type { AutoEntryEvent, ParsedCandidate } from '../types';
import { parseAlipayEvent } from './alipay';
import { parseAppEvent } from './app';
import { parseBankEvent } from './bank';
import { parseSmsEvent } from './sms';
import { parseWechatEvent } from './wechat';

export function parseAutoEntryEvent(event: AutoEntryEvent, source: AutoEntrySource): ParsedCandidate | null {
  // 无障碍读取的是支付结果页/凭证页文本，页面标题不是「微信支付」；用来源合成解析器要求的标题。
  const syntheticTitle = source === 'wechat' ? '微信支付' : source === 'alipay' ? '支付宝' : event.title;
  const title = event.channel === 'accessibility' ? syntheticTitle : event.title;
  const input = { title, text: event.text, sender: event.sender ?? null };
  switch (source) {
    case 'wechat': return parseWechatEvent(input);
    case 'alipay': return parseAlipayEvent(input);
    case 'bank': return parseBankEvent(input);
    case 'sms': return parseSmsEvent(input);
    case 'app': return parseAppEvent(input, event.packageName ? APP_PACKAGES[event.packageName] ?? null : null);
    default: return null;
  }
}
