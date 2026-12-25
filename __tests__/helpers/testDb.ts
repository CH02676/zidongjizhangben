import { DatabaseSync } from 'node:sqlite';
import type { SQLiteDatabase } from 'expo-sqlite';
import { drizzle } from 'drizzle-orm/expo-sqlite/driver';
import { migrate } from 'drizzle-orm/expo-sqlite/migrator';
import migrations from '../../drizzle/migrations';
import * as schema from '../../src/db/schema';
import type { AppDb } from '../../src/db/types';

const RETURNS_ROWS_RE = /^\s*(select|pragma|with|values)\b|\breturning\b/i;

function makeFakeClient(sqlite: DatabaseSync) {
  const execute = (sql: string, params: unknown[] = []) => {
    const returnsRows = RETURNS_ROWS_RE.test(sql);
    if (returnsRows) {
      const stmt = sqlite.prepare(sql);
      // Return positional arrays so duplicate column names across joins are preserved.
      stmt.setReturnArrays(true);
      const rows = stmt.all(...(params as never[]));
      const meta = sqlite
        .prepare('select changes() as changes, last_insert_rowid() as id')
        .get() as { changes: number; id: number };
      return {
        changes: Number(meta.changes),
        lastInsertRowId: Number(meta.id),
        getAllSync: () => rows,
        getFirstSync: () => rows[0] ?? null,
      };
    }
    const info = sqlite.prepare(sql).run(...(params as never[]));
    return {
      changes: Number(info.changes),
      lastInsertRowId: Number(info.lastInsertRowid),
      getAllSync: () => [],
      getFirstSync: () => null,
    };
  };
  return {
    prepareSync(sql: string) {
      return {
        executeSync: (params?: unknown[]) => execute(sql, params),
        executeForRawResultSync: (params?: unknown[]) => execute(sql, params),
      };
    },
  };
}

export async function createTestDb(): Promise<{ db: AppDb; sqlite: DatabaseSync }> {
  const sqlite = new DatabaseSync(':memory:');
  const db = drizzle(makeFakeClient(sqlite) as unknown as SQLiteDatabase, { schema });
  await migrate(db, migrations);
  return { db, sqlite };
}

export function tableNames(sqlite: DatabaseSync): string[] {
  return (sqlite.prepare("select name from sqlite_master where type = 'table' order by name").all() as { name: string }[]).map((r) => r.name);
}
