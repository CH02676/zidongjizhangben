import type { AppDb } from '../../db/types';
import { deleteSetting, deleteSettingsWithPrefix, getSetting, listSettingsWithPrefix } from '../../db/repositories/settings';
import { getBudgetOverview } from '../../db/repositories/budgets';
import { checkBudgetAlerts, collectBudgetAlerts } from './alerts';

export const DEFAULT_REMINDER_TIME = '20:00';

/** 动态加载通知模块；Jest 的 CJS 环境未启用原生动态 import 时回退到 require（同样可被 jest.mock 拦截）。 */
async function loadNotify(): Promise<typeof import('./notify')> {
  try {
    return await import('./notify');
  } catch {
    return require('./notify') as typeof import('./notify');
  }
}

/** 预算提醒入口：任何异常都不影响记账主流程。 */
export async function triggerBudgetAlerts(db: AppDb, month: string, now: Date = new Date()): Promise<number> {
  try {
    const { sendBudgetAlertNotification, cancelBudgetAlertNotifications } = await loadNotify();
    if (getSetting(db, 'budget_reminder_enabled') === '0') {
      await cancelBudgetAlertNotifications({ month });
      deleteSettingsWithPrefix(db, `budget_alert:${month}:`);
      return 0;
    }
    const reminderTime = getSetting(db, 'budget_reminder_time') || DEFAULT_REMINDER_TIME;
    const currentAlerts = collectBudgetAlerts(getBudgetOverview(db, month));
    const currentKeys = new Set(currentAlerts.map((a) => a.key));
    for (const row of listSettingsWithPrefix(db, `budget_alert:${month}:`)) {
      const key = row.key.slice('budget_alert:'.length);
      if (!currentKeys.has(key)) deleteSetting(db, row.key);
    }
    await cancelBudgetAlertNotifications({ month, exceptKeys: [...currentKeys] });
    const sent = await checkBudgetAlerts(db, month, async (alert) => {
      const ok = await sendBudgetAlertNotification(alert, reminderTime, now);
      if (!ok) throw new Error('通知未发送');
    });
    return sent.length;
  } catch {
    return 0;
  }
}

/** 提醒时间变更后重新调度：取消该月已挂起通知并清除标记，再按当前状态与最新时间重新排期。 */
export async function rescheduleBudgetReminders(db: AppDb, month: string, now: Date = new Date()): Promise<number> {
  try {
    const { cancelBudgetAlertNotifications } = await loadNotify();
    await cancelBudgetAlertNotifications({ month });
  } catch {
    // 取消失败不阻断重新调度
  }
  try {
    deleteSettingsWithPrefix(db, `budget_alert:${month}:`);
  } catch {
    return 0;
  }
  return triggerBudgetAlerts(db, month, now);
}
