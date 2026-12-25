import type { BudgetAlert } from './alerts';
import { nextReminderDate, parseReminderTime } from './time';

type NotificationsModule = typeof import('expo-notifications');

let handlerConfigured = false;

/** 配置前台通知展示（仅需一次）；失败不影响通知模块加载。 */
function ensureNotificationHandler(Notifications: NotificationsModule): void {
  if (handlerConfigured) return;
  try {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
      }),
    });
    handlerConfigured = true;
  } catch {
    // 配置失败时忽略，后续仍可发送通知
  }
}

async function loadNotifications(): Promise<NotificationsModule | null> {
  try {
    const Notifications = await import('expo-notifications');
    ensureNotificationHandler(Notifications);
    return Notifications;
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
