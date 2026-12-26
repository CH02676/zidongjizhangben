import { and, desc, eq } from 'drizzle-orm';
import { autoImportRules } from '../schema';
import { getAccount } from './accounts';
import { getCategory } from './categories';
import type { AppDb, AutoImportRule, AutoImportRuleInput } from '../types';
import { newId } from '../../lib/id';
import { toLocalIso } from '../../lib/date';

const RULE_SOURCES: readonly string[] = ['wechat', 'alipay', 'bank', 'sms', 'app', 'any'];
const MATCH_TYPES: readonly string[] = ['merchant', 'keyword'];

function assertRuleInput(db: AppDb, input: AutoImportRuleInput): string {
  if (!RULE_SOURCES.includes(input.source)) throw new Error('来源不正确');
  if (!MATCH_TYPES.includes(input.matchType)) throw new Error('匹配类型不正确');
  const value = input.matchValue.trim();
  if (!value) throw new Error('匹配内容不能为空');
  if (!input.ignore) {
    if (input.categoryId && !getCategory(db, input.categoryId)) throw new Error('分类不存在');
    if (input.accountId && !getAccount(db, input.accountId)) throw new Error('账户不存在');
  }
  return value;
}

export function listAutoImportRules(db: AppDb): AutoImportRule[] {
  return db
    .select()
    .from(autoImportRules)
    .orderBy(desc(autoImportRules.hitCount), desc(autoImportRules.updatedAt))
    .all() as AutoImportRule[];
}

export function getAutoImportRule(db: AppDb, id: string): AutoImportRule | null {
  return (db.select().from(autoImportRules).where(eq(autoImportRules.id, id)).get() as AutoImportRule | undefined) ?? null;
}

export function upsertAutoImportRule(db: AppDb, input: AutoImportRuleInput): AutoImportRule {
  const value = assertRuleInput(db, input);
  const now = toLocalIso(new Date());
  const existing = db
    .select()
    .from(autoImportRules)
    .where(and(
      eq(autoImportRules.source, input.source),
      eq(autoImportRules.matchType, input.matchType),
      eq(autoImportRules.matchValue, value),
    ))
    .get() as AutoImportRule | undefined;
  const categoryId = input.ignore ? null : input.categoryId;
  const accountId = input.ignore ? null : input.accountId;
  if (existing) {
    const next = { categoryId, accountId, ignore: input.ignore, hitCount: existing.hitCount + 1, updatedAt: now };
    db.update(autoImportRules).set(next).where(eq(autoImportRules.id, existing.id)).run();
    return { ...existing, ...next };
  }
  const row: AutoImportRule = {
    id: newId(), source: input.source, matchType: input.matchType, matchValue: value,
    categoryId, accountId, ignore: input.ignore, hitCount: 1, createdAt: now, updatedAt: now,
  };
  db.insert(autoImportRules).values(row).run();
  return row;
}

export interface AutoImportRulePatch {
  categoryId: string | null;
  accountId: string | null;
  ignore: boolean;
}

export function updateAutoImportRule(db: AppDb, id: string, patch: AutoImportRulePatch): void {
  const existing = getAutoImportRule(db, id);
  if (!existing) throw new Error('规则不存在');
  if (!patch.ignore) {
    if (patch.categoryId && !getCategory(db, patch.categoryId)) throw new Error('分类不存在');
    if (patch.accountId && !getAccount(db, patch.accountId)) throw new Error('账户不存在');
  }
  const categoryId = patch.ignore ? null : patch.categoryId;
  const accountId = patch.ignore ? null : patch.accountId;
  db.update(autoImportRules)
    .set({ categoryId, accountId, ignore: patch.ignore, updatedAt: toLocalIso(new Date()) })
    .where(eq(autoImportRules.id, id))
    .run();
}

export function incrementAutoImportRuleHit(db: AppDb, id: string): void {
  const existing = getAutoImportRule(db, id);
  if (!existing) throw new Error('规则不存在');
  db.update(autoImportRules)
    .set({ hitCount: existing.hitCount + 1, updatedAt: toLocalIso(new Date()) })
    .where(eq(autoImportRules.id, id))
    .run();
}

export function deleteAutoImportRule(db: AppDb, id: string): void {
  if (!getAutoImportRule(db, id)) throw new Error('规则不存在');
  db.delete(autoImportRules).where(eq(autoImportRules.id, id)).run();
}
