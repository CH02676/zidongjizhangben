import { getAccount } from '../../db/repositories/accounts';
import { listCategories } from '../../db/repositories/categories';
import { createTransaction, getTransactionByExternalId } from '../../db/repositories/transactions';
import type { AppDb, Category } from '../../db/types';
import { errorMessage } from '../../lib/errors';
import type { CsvBillSource, ImportFailure, ParsedBill } from './parse';

export interface CsvImportReport {
  source: CsvBillSource;
  total: number;
  imported: number;
  duplicates: number;
  failed: number;
  skipped: number;
  failures: ImportFailure[];
}

function pickFallbackCategory(categories: Category[], type: 'expense' | 'income'): Category | null {
  const preferredName = type === 'expense' ? '其他' : '其他收入';
  const active = categories.filter((c) => c.kind === type && !c.archived);
  return active.find((c) => c.name === preferredName) ?? active[0] ?? null;
}

/**
 * 把解析后的账单行导入为流水（source = csv）：按交易单号去重，单行失败不中断整批。
 * 分类默认使用「其他」/「其他收入」（缺失时取该类型第一个可用分类）。
 */
export function importParsedBill(db: AppDb, parsed: ParsedBill, accountId: string): CsvImportReport {
  if (!getAccount(db, accountId)) throw new Error('导入账户不存在');
  const categories = listCategories(db);
  const fallbackCategory = {
    expense: pickFallbackCategory(categories, 'expense'),
    income: pickFallbackCategory(categories, 'income'),
  };
  let imported = 0;
  let duplicates = 0;
  const failures: ImportFailure[] = [...parsed.failures];

  for (const row of parsed.rows) {
    if (getTransactionByExternalId(db, row.externalId)) {
      duplicates += 1;
      continue;
    }
    const category = fallbackCategory[row.type];
    if (!category) {
      failures.push({ line: row.line, reason: '缺少可用分类，请先创建分类' });
      continue;
    }
    try {
      createTransaction(db, {
        type: row.type,
        amount: row.amount,
        categoryId: category.id,
        accountId,
        toAccountId: null,
        occurredAt: row.occurredAt,
        note: row.note,
        merchant: row.merchant,
        source: 'csv',
        externalId: row.externalId,
      });
      imported += 1;
    } catch (e) {
      failures.push({ line: row.line, reason: errorMessage(e, '写入失败') });
    }
  }

  return {
    source: parsed.source,
    total: parsed.rows.length + parsed.failures.length,
    imported,
    duplicates,
    failed: failures.length,
    skipped: parsed.skipped,
    failures,
  };
}
