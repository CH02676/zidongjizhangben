import {
  countPendingEntries, createPendingEntry, enrichPendingEntry, getPendingEntry, listPendingEntries, setPendingEntryStatus,
} from '../src/db/repositories/pendingEntries';
import { createTestDb } from './helpers/testDb';

const base = {
  source: 'wechat' as const,
  channel: 'notification' as const,
  type: 'expense' as const,
  amount: 1250,
  merchant: '美团',
  occurredAt: '2026-12-25T12:00:00',
  externalId: null,
  categoryHint: null,
};

describe('pendingEntries 仓库', () => {
  it('创建待确认并读取，默认 status=pending', async () => {
    const { db } = await createTestDb();
    const row = createPendingEntry(db, base);
    expect(row).toMatchObject({ ...base, status: 'pending', categoryHint: null });
    expect(row.id).toBeTruthy();
    expect(getPendingEntry(db, row.id)).toEqual(row);
    expect(getPendingEntry(db, 'missing')).toBeNull();
  });

  it('按状态列出与统计待确认数量，按发生时间倒序', async () => {
    const { db } = await createTestDb();
    const older = createPendingEntry(db, { ...base, merchant: '旧', occurredAt: '2026-12-25T10:00:00' });
    const newer = createPendingEntry(db, { ...base, merchant: '新', occurredAt: '2026-12-25T12:00:00' });
    createPendingEntry(db, { ...base, merchant: '已忽略', occurredAt: '2026-12-25T13:00:00' });
    const ignored = listPendingEntries(db)[0];
    setPendingEntryStatus(db, ignored.id, 'ignored');

    expect(countPendingEntries(db)).toBe(2);
    const pending = listPendingEntries(db, 'pending');
    expect(pending.map((p) => p.merchant)).toEqual(['新', '旧']);
    expect(pending.map((p) => p.id)).toEqual([newer.id, older.id]);
    expect(listPendingEntries(db, 'ignored').map((p) => p.id)).toEqual([ignored.id]);
    expect(listPendingEntries(db)).toHaveLength(3);
  });

  it('更新状态并校验', async () => {
    const { db } = await createTestDb();
    const row = createPendingEntry(db, base);
    setPendingEntryStatus(db, row.id, 'confirmed');
    expect(getPendingEntry(db, row.id)?.status).toBe('confirmed');
    expect(() => setPendingEntryStatus(db, 'missing', 'ignored')).toThrow('待确认记录不存在');
    expect(() => setPendingEntryStatus(db, row.id, 'weird' as never)).toThrow('状态不正确');
  });

  it('enrichPendingEntry 只补全缺失字段，不覆盖已有值', async () => {
    const { db } = await createTestDb();
    const row = createPendingEntry(db, { ...base, merchant: null, externalId: null, categoryHint: null });
    enrichPendingEntry(db, row.id, { merchant: '美团', externalId: 'wx-1', categoryHint: '转账与往来' });
    expect(getPendingEntry(db, row.id)).toMatchObject({ merchant: '美团', externalId: 'wx-1', categoryHint: '转账与往来' });

    enrichPendingEntry(db, row.id, { merchant: '饿了么', externalId: 'wx-2', categoryHint: '餐饮' });
    expect(getPendingEntry(db, row.id)).toMatchObject({ merchant: '美团', externalId: 'wx-1', categoryHint: '转账与往来' });

    enrichPendingEntry(db, 'missing', { merchant: 'x' });
    expect(getPendingEntry(db, row.id)?.merchant).toBe('美团');
  });
});
