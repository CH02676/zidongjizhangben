import type { AutoEntrySource } from '../../../db/types';
import { APP_PACKAGES } from '../packages';
import type { AutoEntryEvent, ParsedCandidate } from '../types';
import { parseAlipayEvent } from './alipay';
import { parseAppEvent } from './app';
import { parseBankEvent } from './bank';
import { parseSmsEvent } from './sms';
import { parseWechatEvent } from './wechat';

export function parseAutoEntryEvent(event: AutoEntryEvent, source: AutoEntrySource): ParsedCandidate | null {
  const input = { title: event.title, text: event.text, sender: event.sender ?? null };
  switch (source) {
    case 'wechat': return parseWechatEvent(input);
    case 'alipay': return parseAlipayEvent(input);
    case 'bank': return parseBankEvent(input);
    case 'sms': return parseSmsEvent(input);
    case 'app': return parseAppEvent(input, event.packageName ? APP_PACKAGES[event.packageName] ?? null : null);
    default: return null;
  }
}
