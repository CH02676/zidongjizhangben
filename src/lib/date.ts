const pad2 = (n: number) => String(n).padStart(2, '0');
const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];

/** 把 Date 转成无时区后缀的本地 ISO 字符串。 */
export function toLocalIso(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}T${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
}

export function monthKeyOf(iso: string): string {
  return iso.slice(0, 7);
}

export function dayKeyOf(iso: string): string {
  return iso.slice(0, 10);
}

/** 在 YYYY-MM-DD 日期键上前后平移天数（跨月/跨年自动进位）。 */
export function shiftDay(dayKey: string, delta: number): string {
  const [year, month, day] = dayKey.split('-').map(Number);
  const d = new Date(year, month - 1, day + delta);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/** 返回某天的 [startIso, endIso) 范围，end 为次日 0 点。 */
export function dayRange(dayKey: string): { startIso: string; endIso: string } {
  return { startIso: `${dayKey}T00:00:00`, endIso: `${shiftDay(dayKey, 1)}T00:00:00` };
}

export function shiftMonth(monthKey: string, delta: number): string {
  const [year, month] = monthKey.split('-').map(Number);
  const d = new Date(year, month - 1 + delta, 1);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
}

/** 返回某月的 [startIso, endIso) 范围，end 为下月 1 日 0 点。 */
export function monthRange(monthKey: string): { startIso: string; endIso: string } {
  const [year, month] = monthKey.split('-').map(Number);
  const next = new Date(year, month, 1);
  return {
    startIso: `${monthKey}-01T00:00:00`,
    endIso: `${next.getFullYear()}-${pad2(next.getMonth() + 1)}-01T00:00:00`,
  };
}

export function formatMonthTitle(monthKey: string): string {
  const [year, month] = monthKey.split('-').map(Number);
  return `${year}年${month}月`;
}

export function formatDayTitle(dayKey: string): string {
  const [year, month, day] = dayKey.split('-').map(Number);
  const weekday = WEEKDAYS[new Date(year, month - 1, day).getDay()];
  return `${month}月${day}日 周${weekday}`;
}

export function formatDateButton(iso: string): string {
  const [year, month, day] = iso.slice(0, 10).split('-').map(Number);
  return `${year}年${month}月${day}日`;
}

export function dayKeyFromParts(year: number, month: number, day: number): string {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

/** 保留 iso 的时间部分，替换日期部分。 */
export function setDatePart(iso: string, dayKey: string): string {
  return `${dayKey}T${iso.slice(11, 19)}`;
}

export function yearKeyOf(iso: string): string {
  return iso.slice(0, 4);
}

export function shiftYear(year: string, delta: number): string {
  return String(Number(year) + delta);
}

/** 返回某年的 [startIso, endIso) 范围。 */
export function yearRange(year: string): { startIso: string; endIso: string } {
  return { startIso: `${year}-01-01T00:00:00`, endIso: `${Number(year) + 1}-01-01T00:00:00` };
}

export function monthKeysOfYear(year: string): string[] {
  return Array.from({ length: 12 }, (_, i) => `${year}-${pad2(i + 1)}`);
}

/** 在本地 ISO 时间上加减秒数（依赖 Date 对无时区 ISO 字符串按本地时间解析）。 */
export function shiftSeconds(iso: string, deltaSeconds: number): string {
  const date = new Date(iso);
  return toLocalIso(new Date(date.getTime() + deltaSeconds * 1000));
}
