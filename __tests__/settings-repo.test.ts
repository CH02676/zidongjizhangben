import {
  deleteSetting,
  deleteSettingsWithPrefix,
  getSetting,
  listSettingsWithPrefix,
  setSetting,
} from '../src/db/repositories/settings';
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

  it('按前缀列出与删除设置，保留不匹配的键', async () => {
    const { db } = await createTestDb();
    setSetting(db, 'budget_alert:2026-12:b1:warning', '1');
    setSetting(db, 'budget_alert:2026-12:b2:exceeded', '1');
    setSetting(db, 'budget_alert:2026-11:b1:warning', '1');
    setSetting(db, 'budget_reminder_enabled', '1');
    setSetting(db, 'other:key', 'x');

    const listed = listSettingsWithPrefix(db, 'budget_alert:2026-12:').sort((a, b) => a.key.localeCompare(b.key));
    expect(listed).toEqual([
      { key: 'budget_alert:2026-12:b1:warning', value: '1' },
      { key: 'budget_alert:2026-12:b2:exceeded', value: '1' },
    ]);

    deleteSettingsWithPrefix(db, 'budget_alert:2026-12:');
    expect(listSettingsWithPrefix(db, 'budget_alert:2026-12:')).toEqual([]);
    expect(getSetting(db, 'budget_alert:2026-11:b1:warning')).toBe('1');
    expect(getSetting(db, 'budget_reminder_enabled')).toBe('1');
    expect(getSetting(db, 'other:key')).toBe('x');
  });
});
