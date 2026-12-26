import type { NativeAutoEntryEvent } from '../../../modules/auto-entry';
import { toLocalIso } from '../../lib/date';
import type { AutoEntryEvent } from './types';

/** 原生通知事件 → 流水线事件。postedAt 为毫秒时间戳，缺失/非法时用当前时间。 */
export function toAutoEntryEvent(native: NativeAutoEntryEvent): AutoEntryEvent {
  const postedAt = typeof native.postedAt === 'number' && Number.isFinite(native.postedAt) ? native.postedAt : Date.now();
  return {
    channel: 'notification',
    packageName: native.packageName ?? null,
    title: native.title ?? '',
    text: native.text ?? '',
    postedAt: toLocalIso(new Date(postedAt)),
    eventId: native.key ?? null,
  };
}
