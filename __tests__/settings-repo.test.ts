import { deleteSetting, getSetting, setSetting } from '../src/db/repositories/settings';
import { createTestDb } from './helpers/testDb';

describe('settings 仓库', () => {
  it('读取不存在的键返回 null', async () => {
    const { db } = await createTestDb();
    expect(getSetting(db, 'budget_reminder_time')).toBeNull();
  });

  it('写入、覆盖、删除', async () => {
    const { db } = await createTestDb();
    setSetting(db, 'budget_reminder_time', '20:00');
    expect(getSetting(db, 'budget_reminder_time')).toBe('20:00');
    setSetting(db, 'budget_reminder_time', '09:30');
    expect(getSetting(db, 'budget_reminder_time')).toBe('09:30');
    deleteSetting(db, 'budget_reminder_time');
    expect(getSetting(db, 'budget_reminder_time')).toBeNull();
  });
});
