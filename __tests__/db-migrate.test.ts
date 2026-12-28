import { migrate } from 'drizzle-orm/expo-sqlite/migrator';
import migrations from '../drizzle/migrations';
import { createTestDb, tableNames } from './helpers/testDb';

describe('数据库迁移', () => {
  it('创建 M1、M2 与 M3 的全部表和索引', async () => {
    const { sqlite } = await createTestDb();
    const names = tableNames(sqlite);
    expect(names).toEqual(expect.arrayContaining([
      'accounts', 'categories', 'transactions', 'settings', 'budgets',
      'pending_entries', 'auto_import_rules', 'recurring_rules', '__drizzle_migrations',
    ]));
    const indexes = (sqlite.prepare("select name from sqlite_master where type = 'index'").all() as { name: string }[]).map((r) => r.name);
    expect(indexes).toEqual(expect.arrayContaining([
      'idx_categories_kind_parent', 'idx_transactions_occurred_at', 'idx_transactions_account_id',
      'idx_transactions_category_id', 'uq_transactions_external_id', 'idx_budgets_month',
      'idx_pending_entries_status', 'idx_pending_entries_occurred_at',
      'uq_auto_import_rules_source_type_value', 'idx_auto_import_rules_match_value',
      'idx_recurring_rules_next_run_at',
    ]));
  });

  it('重复执行迁移是幂等的', async () => {
    const { db } = await createTestDb();
    await expect(migrate(db, migrations)).resolves.toBeUndefined();
  });

  it('pending_entries 迁移包含 event_key 字段', async () => {
    const { sqlite } = await createTestDb();
    const columns = (sqlite.prepare('pragma table_info(pending_entries)').all() as { name: string }[]).map((r) => r.name);
    expect(columns).toContain('event_key');
  });
});
