import type { BudgetAlert } from './alerts';
import { nextReminderDate, parseReminderTime } from './time';

type NotificationsModule = typeof import('expo-notifications');

async function loadNotifications(): Promise<NotificationsModule | null> {
  try {
    return await import('expo-notifications');
  } catch {
    return null;
  }
}

export async function ensureNotificationPermission(): Promise<boolean> {
  const Notifications = await loadNotifications();
  if (!Notifications) return false;
  try {
    const current = await Notifications.getPermissionsAsync();
    if (current.granted) return true;
    const requested = await Notifications.requestPermissionsAsync();
    return requested.granted;
  } catch {
    return false;
  }
}

export async function sendBudgetAlertNotification(alert: BudgetAlert, reminderTime: string, now: Date = new Date()): Promise<boolean> {
  const Notifications = await loadNotifications();
  if (!Notifications) return false;
  try {
    const permissions = await Notifications.getPermissionsAsync();
    if (!permissions.granted) return false;
    const parsed = parseReminderTime(reminderTime);
    const date = parsed ? nextReminderDate(now, parsed) : now;
    await Notifications.scheduleNotificationAsync({
      content: { title: alert.title, body: alert.body },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date },
    });
    return true;
  } catch {
    return false;
  }
}
