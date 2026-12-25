import { findMatchingRule, normalizeMatchValue, ruleMatchesEntry } from '../src/features/auto-entry/rules';

function rule(overrides: Partial<{ id: string; source: 'wechat' | 'alipay' | 'bank' | 'sms' | 'any'; matchType: 'merchant' | 'keyword'; matchValue: string; hitCount: number }> = {}) {
  return { id: 'r1', source: 'wechat' as const, matchType: 'merchant' as const, matchValue: '美团', hitCount: 1, ...overrides };
}

describe('规则匹配', () => {
  it('normalizeMatchValue 去空白并小写', () => {
    expect(normalizeMatchValue('  MeiTuan ')).toBe('meituan');
  });

  it('商户精确匹配（忽略大小写/首尾空格）', () => {
    expect(ruleMatchesEntry(rule(), { source: 'wechat', merchant: ' 美团 ' })).toBe(true);
    expect(ruleMatchesEntry(rule({ matchValue: 'Starbucks' }), { source: 'wechat', merchant: 'starbucks' })).toBe(true);
    expect(ruleMatchesEntry(rule(), { source: 'wechat', merchant: '美团外卖' })).toBe(false);
    expect(ruleMatchesEntry(rule(), { source: 'wechat', merchant: null })).toBe(false);
  });

  it('关键词匹配为包含匹配', () => {
    const keyword = rule({ matchType: 'keyword', matchValue: '美团' });
    expect(ruleMatchesEntry(keyword, { source: 'wechat', merchant: '美团外卖' })).toBe(true);
    expect(ruleMatchesEntry(keyword, { source: 'wechat', merchant: '饿了么' })).toBe(false);
  });

  it('source 需一致或为 any', () => {
    expect(ruleMatchesEntry(rule(), { source: 'alipay', merchant: '美团' })).toBe(false);
    expect(ruleMatchesEntry(rule({ source: 'any' }), { source: 'alipay', merchant: '美团' })).toBe(true);
    expect(ruleMatchesEntry(rule(), { source: 'alipay', merchant: '美团' })).toBe(false);
    expect(ruleMatchesEntry(rule({ matchValue: '  ' }), { source: 'wechat', merchant: '美团' })).toBe(false);
  });

  it('findMatchingRule 排序：merchant 优先于 keyword，同源优先 any，hitCount 高优先，matchValue 长优先', () => {
    const rules = [
      rule({ id: 'kw', matchType: 'keyword', matchValue: '美团', hitCount: 100 }),
      rule({ id: 'any', source: 'any', hitCount: 50 }),
      rule({ id: 'low', hitCount: 1 }),
      rule({ id: 'high', hitCount: 9 }),
    ];
    expect(findMatchingRule(rules, { source: 'wechat', merchant: '美团' })?.id).toBe('high');

    const anyVsSource = [rule({ id: 'any', source: 'any', hitCount: 99 }), rule({ id: 'src', hitCount: 1 })];
    expect(findMatchingRule(anyVsSource, { source: 'wechat', merchant: '美团' })?.id).toBe('src');

    const lenRules = [
      rule({ id: 'short', matchType: 'keyword', matchValue: '美团' }),
      rule({ id: 'long', matchType: 'keyword', matchValue: '美团外卖' }),
    ];
    expect(findMatchingRule(lenRules, { source: 'wechat', merchant: '美团外卖' })?.id).toBe('long');
  });

  it('无匹配返回 null', () => {
    expect(findMatchingRule([rule()], { source: 'wechat', merchant: '饿了么' })).toBeNull();
    expect(findMatchingRule([], { source: 'wechat', merchant: '美团' })).toBeNull();
  });
});
