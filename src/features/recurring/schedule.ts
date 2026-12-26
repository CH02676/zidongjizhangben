import { toLocalIso } from '../../lib/date';
import type { RecurringFrequency } from '../../db/types';

export const RECURRING_FREQUENCY_OPTIONS: { value: RecurringFrequency; label: string }[] = [
  { value: 'daily', label: '每天' },
  { value: 'weekly', label: '每周' },
  { value: 'monthly', label: '每月' },
  { value: 'yearly', label: '每年' },
];

export function frequencyLabel(frequency: RecurringFrequency): string {
  return RECURRING_FREQUENCY_OPTIONS.find((option) => option.value === frequency)?.label ?? frequency;
}

function daysInMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}

interface IsoParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

function parseLocalIso(iso: string): IsoParts {
  const [datePart, timePart = '00:00:00'] = iso.split('T');
  const [year, month, day] = datePart.split('-').map(Number);
  const [hour = 0, minute = 0, second = 0] = timePart.split(':').map(Number);
  return { year, month, day, hour, minute, second };
}

function buildIso(parts: IsoParts): string {
  return toLocalIso(new Date(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second));
}

/** 按频率计算下一次触发时间：保留时分秒；按月/年遇到月末（如 1 月 31 日 → 2 月）自动收敛到当月最后一天。 */
export function addFrequency(iso: string, frequency: RecurringFrequency): string {
  const parts = parseLocalIso(iso);
  if (frequency === 'daily') return buildIso({ ...parts, day: parts.day + 1 });
  if (frequency === 'weekly') return buildIso({ ...parts, day: parts.day + 7 });
  if (frequency === 'monthly') {
    const monthIndex = parts.year * 12 + (parts.month - 1) + 1;
    const year = Math.floor(monthIndex / 12);
    const month = (monthIndex % 12) + 1;
    const day = Math.min(parts.day, daysInMonth(year, month));
    return buildIso({ ...parts, year, month, day });
  }
  const year = parts.year + 1;
  const day = Math.min(parts.day, daysInMonth(year, parts.month));
  return buildIso({ ...parts, year, day });
}

/** 本次到期补齐最多生成的流水条数，避免长期未打开应用时一次生成过多。 */
export const MAX_CATCH_UP_PER_RULE = 366;
