export interface ReminderTime {
  hour: number;
  minute: number;
}

/** 解析 HH:mm（也接受 H:mm），非法返回 null。 */
export function parseReminderTime(input: string): ReminderTime | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(input.trim());
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return { hour, minute };
}

export function formatReminderTime(time: ReminderTime): string {
  return `${String(time.hour).padStart(2, '0')}:${String(time.minute).padStart(2, '0')}`;
}

/** 下一次提醒时间：今天该时刻若还没到用今天，否则用明天（恰好等于该时刻也算已过）。 */
export function nextReminderDate(now: Date, time: ReminderTime): Date {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate(), time.hour, time.minute, 0, 0);
  if (next.getTime() <= now.getTime()) next.setDate(next.getDate() + 1);
  return next;
}
