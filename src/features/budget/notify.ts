import { Platform } from 'react-native';
import type { BudgetAlert } from './alerts';
import { nextReminderDate, parseReminderTime } from './time';

type NotificationsModule = typeof import('expo-notifications');

export type NotificationPermissionStatus = 'granted' | 'denied' | 'undetermined' | 'unavailable';

const ALERT_CHANNEL_ID = 'budget-alerts';

let setupConfigured = false;

/** 配置前台通知展示并创建 Android 通知渠道（仅需一次）；失败不影响通知模块加载。 */
async function ensureNotificationSetup(Notifications: NotificationsModule): Promise<void> {
  if (setupConfigured) return;
  try {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
      }),
    });
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync(ALERT_CHANNEL_ID, {
        name: '预算提醒',
        importance: Notifications.AndroidImportance.DEFAULT,
      });
    }
    setupConfigured = true;
  } catch {
    // 配置失败时忽略，后续仍可发送通知
  }
}

async function loadNotifications(): Promise<NotificationsModule | null> {
  let Notifications: NotificationsModule;
  try {
    Notifications = await import('expo-notifications');
  } catch {
    try {
      // Babel 7.29 在 Jest 下不转换动态 import，回退 require（同样可被 jest.mock 拦截）
      Notifications = require('expo-notifications') as NotificationsModule;
    } catch {
      return null;
    }
  }
  await ensureNotificationSetup(Notifications);
  return Notifications;
}

export async function getNotificationPermissionStatus(): Promise<NotificationPermissionStatus> {
  const Notifications = await loadNotifications();
  if (!Notifications) return 'unavailable';
  try {
    const result = await Notifications.getPermissionsAsync();
    if (result.granted) return 'granted';
    return result.status === 'undetermined' ? 'undetermined' : 'denied';
  } catch {
    return 'unavailable';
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
      identifier: `budget-alert:${alert.key}`,
      content: {
        title: alert.title,
        body: alert.body,
        data: { kind: 'budget-alert', key: alert.key, month: alert.month, budgetId: alert.budgetId, level: alert.level },
      },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date, channelId: ALERT_CHANNEL_ID },
    });
    return true;
  } catch {
    return false;
  }
}

export async function cancelBudgetAlertNotifications(filter: { month?: string; exceptKeys?: string[] } = {}): Promise<void> {
  const Notifications = await loadNotifications();
  if (!Notifications) return;
  try {
    const requests = await Notifications.getAllScheduledNotificationsAsync();
    const except = new Set(filter.exceptKeys ?? []);
    for (const request of requests) {
      const data = request.content.data as { kind?: string; key?: string; month?: string } | undefined;
      if (data?.kind !== 'budget-alert') continue;
      if (filter.month !== undefined && data.month !== filter.month) continue;
      if (typeof data.key === 'string' && except.has(data.key)) continue;
      await Notifications.cancelScheduledNotificationAsync(request.identifier);
    }
  } catch {
    // 取消失败不影响主流程
  }
}
