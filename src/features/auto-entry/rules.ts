import type { AutoEntrySource, AutoImportRule } from '../../db/types';

export interface RuleMatchEntry {
  source: AutoEntrySource;
  merchant: string | null;
}

export function normalizeMatchValue(value: string): string {
  return value.trim().toLowerCase();
}

export function ruleMatchesEntry(
  rule: Pick<AutoImportRule, 'source' | 'matchType' | 'matchValue'>,
  entry: RuleMatchEntry,
): boolean {
  if (rule.source !== 'any' && rule.source !== entry.source) return false;
  if (!entry.merchant) return false;
  const value = normalizeMatchValue(rule.matchValue);
  if (!value) return false;
  const merchant = normalizeMatchValue(entry.merchant);
  if (rule.matchType === 'merchant') return merchant === value;
  return merchant.includes(value);
}

/** 返回最匹配的规则：商户精确匹配优先于关键词；同源规则优先于 any；同类型命中次数高者优先，其次匹配值更长者。 */
export function findMatchingRule<T extends Pick<AutoImportRule, 'source' | 'matchType' | 'matchValue' | 'hitCount'>>(
  rules: T[],
  entry: RuleMatchEntry,
): T | null {
  const matched = rules.filter((rule) => ruleMatchesEntry(rule, entry));
  if (matched.length === 0) return null;
  matched.sort((a, b) => {
    if (a.matchType !== b.matchType) return a.matchType === 'merchant' ? -1 : 1;
    const sourceA = a.source === entry.source ? 0 : 1;
    const sourceB = b.source === entry.source ? 0 : 1;
    if (sourceA !== sourceB) return sourceA - sourceB;
    if (a.hitCount !== b.hitCount) return b.hitCount - a.hitCount;
    return b.matchValue.length - a.matchValue.length;
  });
  return matched[0];
}
