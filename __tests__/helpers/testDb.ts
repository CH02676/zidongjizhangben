import { DatabaseSync } from 'node:sqlite';
import type { SQLiteDatabase } from 'expo-sqlite';
import { drizzle } from 'drizzle-orm/expo-sqlite/driver';
import { migrate } from 'drizzle-orm/expo-sqlite/migrator';
import migrations from '../../drizzle/migrations';
import * as schema from '../../src/db/schema';
import type { AppDb } from '../../src/db/types';

function makeFakeClient(sqlite: DatabaseSync) {
  const execute = (sql: string, params: unknown[] = []) => {
    const info = sqlite.prepare(sql).run(...(params as never[]));
    const rows = () => sqlite.prepare(sql).all(...(params as never[])).map((r) => Object.values(r));
    return {
      changes: Number(info.changes),
      lastInsertRowId: Number(info.lastInsertRowid),
      getAllSync: () => rows(),
      getFirstSync: () => rows()[0] ?? null,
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
