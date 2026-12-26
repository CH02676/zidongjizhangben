import { FREE_LIMITS, getEntitlementSummary, isPro, isWithinLimit, limitFor } from '../src/features/entitlements';

describe('entitlements 预留', () => {
  it('默认全部解锁且免费额度集中配置', () => {
    expect(isPro()).toBe(true);
    expect(isPro({ pro: true })).toBe(true);
    expect(getEntitlementSummary()).toBe('全部功能已解锁');
    expect(getEntitlementSummary({ pro: true })).toBe('全部功能已解锁');
    expect(Object.is(FREE_LIMITS.accounts, Number.POSITIVE_INFINITY)).toBe(true);
    expect(limitFor('accounts')).toBe(Number.POSITIVE_INFINITY);
    expect(isWithinLimit('accounts', 99999)).toBe(true);
  });

  it('显式 pro=false 时按 FREE_LIMITS 限额判断', () => {
    expect(isPro({ pro: false })).toBe(false);
    expect(getEntitlementSummary({ pro: false })).toBe('免费版');
    expect(limitFor('csvImportRowsPerFile', { pro: false })).toBe(FREE_LIMITS.csvImportRowsPerFile);
  });
});
