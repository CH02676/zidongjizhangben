import type { AppDb } from '../../db/types';
import { getBudgetOverview, type BudgetOverview, type BudgetProgressItem } from '../../db/repositories/budgets';
import { getSetting, setSetting } from '../../db/repositories/settings';
import { formatYuan } from '../../lib/money';

export interface BudgetAlert {
  key: string;
  month: string;
  budgetId: string;
  level: 'warning' | 'exceeded';
  title: string;
  body: string;
}

function labelOf(item: BudgetProgressItem): string {
  return item.category ? `「${item.category.name}」` : '本月总';
}

export function collectBudgetAlerts(overview: BudgetOverview): BudgetAlert[] {
  const items = [...(overview.total ? [overview.total] : []), ...overview.categories];
  const alerts: BudgetAlert[] = [];
  for (const item of items) {
    if (item.status === 'ok') continue;
    const level = item.status;
    const percent = Math.round(item.ratio * 100);
    const body =
      level === 'exceeded'
        ? `${labelOf(item)}预算已超支 ${formatYuan(-item.remaining)}（已用 ${percent}%）`
        : `${labelOf(item)}预算已使用 ${percent}%`;
    alerts.push({
      key: `${overview.month}:${item.budget.id}:${level}`,
      month: overview.month,
      budgetId: item.budget.id,
      level,
      title: '预算提醒',
      body,
    });
  }
  return alerts;
}

export async function checkBudgetAlerts(
  db: AppDb,
  month: string,
  send: (alert: BudgetAlert) => void | Promise<void>,
): Promise<BudgetAlert[]> {
  const sent: BudgetAlert[] = [];
  for (const alert of collectBudgetAlerts(getBudgetOverview(db, month))) {
    const settingKey = `budget_alert:${alert.key}`;
    if (getSetting(db, settingKey) === '1') continue;
    await send(alert);
    setSetting(db, settingKey, '1');
    sent.push(alert);
  }
  return sent;
}
