import { desc, eq, sql } from 'drizzle-orm';
import { pendingEntries } from '../schema';
import type { AppDb, PendingEntry, PendingEntryInput, PendingEntryStatus } from '../types';
import { newId } from '../../lib/id';
import { toLocalIso } from '../../lib/date';

const SOURCES: readonly string[] = ['wechat', 'alipay', 'bank', 'sms', 'app'];
const CHANNELS: readonly string[] = ['notification', 'accessibility', 'sms'];
const TYPES: readonly string[] = ['expense', 'income', 'transfer'];
const STATUSES: readonly string[] = ['pending', 'confirmed', 'ignored'];
const OCCURRED_AT_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/;

function assertPendingInput(input: PendingEntryInput): void {
  if (!SOURCES.includes(input.source)) throw new Error('来源不正确');
  if (!CHANNELS.includes(input.channel)) throw new Error('渠道不正确');
  if (!TYPES.includes(input.type)) throw new Error('交易类型不正确');
  if (!Number.isSafeInteger(input.amount) || input.amount <= 0) throw new Error('金额必须大于 0');
  if (!OCCURRED_AT_RE.test(input.occurredAt)) throw new Error('发生时间格式不正确');
}

export function createPendingEntry(db: AppDb, input: PendingEntryInput): PendingEntry {
  assertPendingInput(input);
  const now = toLocalIso(new Date());
  const row: PendingEntry = {
    id: newId(), source: input.source, channel: input.channel, type: input.type, amount: input.amount,
    merchant: input.merchant, occurredAt: input.occurredAt, externalId: input.externalId,
    eventKey: input.eventKey ?? null,
    categoryHint: input.categoryHint ?? null, status: 'pending', createdAt: now, updatedAt: now,
  };
  db.insert(pendingEntries).values(row).run();
  return row;
}

export function getPendingEntry(db: AppDb, id: string): PendingEntry | null {
  return (db.select().from(pendingEntries).where(eq(pendingEntries.id, id)).get() as PendingEntry | undefined) ?? null;
}

export function listPendingEntries(db: AppDb, status?: PendingEntryStatus): PendingEntry[] {
  const query = db.select().from(pendingEntries);
  const rows = status
    ? query.where(eq(pendingEntries.status, status)).orderBy(desc(pendingEntries.occurredAt), desc(pendingEntries.createdAt)).all()
    : query.orderBy(desc(pendingEntries.occurredAt), desc(pendingEntries.createdAt)).all();
  return rows as PendingEntry[];
}

export function countPendingEntries(db: AppDb): number {
  const row = db
    .select({ count: sql<number>`count(*)` })
    .from(pendingEntries)
    .where(eq(pendingEntries.status, 'pending'))
    .get();
  return row?.count ?? 0;
}

export function setPendingEntryStatus(db: AppDb, id: string, status: PendingEntryStatus): void {
  if (!STATUSES.includes(status)) throw new Error('状态不正确');
  if (!getPendingEntry(db, id)) throw new Error('待确认记录不存在');
  db.update(pendingEntries).set({ status, updatedAt: toLocalIso(new Date()) }).where(eq(pendingEntries.id, id)).run();
}

export interface PendingEntryEnrichPatch {
  merchant?: string | null;
  externalId?: string | null;
  categoryHint?: string | null;
  occurredAt?: string | null;
}

/** 去重合并时补全缺失信息：已有值不覆盖；若后续事件解析出账单支付时间则更新发生时间。 */
export function enrichPendingEntry(db: AppDb, id: string, patch: PendingEntryEnrichPatch): void {
  const existing = getPendingEntry(db, id);
  if (!existing) return;
  const next = {
    merchant: existing.merchant ?? patch.merchant ?? null,
    externalId: existing.externalId ?? patch.externalId ?? null,
    categoryHint: existing.categoryHint ?? patch.categoryHint ?? null,
    occurredAt: patch.occurredAt ?? existing.occurredAt,
  };
  if (
    next.merchant === existing.merchant
    && next.externalId === existing.externalId
    && next.categoryHint === existing.categoryHint
    && next.occurredAt === existing.occurredAt
  ) return;
  db.update(pendingEntries).set({ ...next, updatedAt: toLocalIso(new Date()) }).where(eq(pendingEntries.id, id)).run();
}
