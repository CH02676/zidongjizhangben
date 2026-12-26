/**
 * 功能权限（entitlements）预留：集中配置免费额度与 Pro 判定，默认全部功能解锁。
 * 本阶段不接入任何支付或校验代码，后续商业化时只需替换 isPro 的数据来源。
 */
export const FREE_LIMITS = {
  accounts: Number.POSITIVE_INFINITY,
  budgets: Number.POSITIVE_INFINITY,
  recurringRules: Number.POSITIVE_INFINITY,
  categories: Number.POSITIVE_INFINITY,
  csvImportRowsPerFile: Number.POSITIVE_INFINITY,
} as const;

export type EntitlementKey = keyof typeof FREE_LIMITS;

export interface EntitlementState {
  pro?: boolean;
}

/** 默认全部解锁；预留给未来的 Pro 状态注入。 */
export function isPro(state: EntitlementState = {}): boolean {
  return state.pro ?? true;
}

export function limitFor(key: EntitlementKey, state: EntitlementState = {}): number {
  if (isPro(state)) return Number.POSITIVE_INFINITY;
  return FREE_LIMITS[key];
}

export function isWithinLimit(key: EntitlementKey, currentCount: number, state: EntitlementState = {}): boolean {
  return currentCount < limitFor(key, state);
}

export function getEntitlementSummary(state: EntitlementState = {}): string {
  return isPro(state) ? '全部功能已解锁' : '免费版';
}
