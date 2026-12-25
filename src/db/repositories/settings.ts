import { eq, like } from 'drizzle-orm';
import { settings } from '../schema';
import type { AppDb } from '../types';

export function getSetting(db: AppDb, key: string): string | null {
  const row = db.select({ value: settings.value }).from(settings).where(eq(settings.key, key)).get();
  return row?.value ?? null;
}

export function setSetting(db: AppDb, key: string, value: string): void {
  db.insert(settings)
    .values({ key, value })
    .onConflictDoUpdate({ target: settings.key, set: { value } })
    .run();
}

export function deleteSetting(db: AppDb, key: string): void {
  db.delete(settings).where(eq(settings.key, key)).run();
}

/** 列出指定前缀的所有设置项（前缀仅含 [a-z0-9_:-]）。 */
export function listSettingsWithPrefix(db: AppDb, prefix: string): { key: string; value: string }[] {
  return db
    .select({ key: settings.key, value: settings.value })
    .from(settings)
    .where(like(settings.key, `${prefix}%`))
    .all();
}

/** 删除指定前缀的所有设置项。 */
export function deleteSettingsWithPrefix(db: AppDb, prefix: string): void {
  db.delete(settings).where(like(settings.key, `${prefix}%`)).run();
}
