import { toLocalIso } from '../../lib/date';
import { parseYuanToCents } from '../../lib/money';

export type CsvBillSource = 'wechat' | 'alipay';

export interface ParsedBillRow {
  line: number;
  occurredAt: string;
  type: 'expense' | 'income';
  amount: number;
  merchant: string | null;
  note: string | null;
  externalId: string;
}

export interface ImportFailure {
  line: number;
  reason: string;
}

export interface ParsedBill {
  source: CsvBillSource;
  rows: ParsedBillRow[];
  failures: ImportFailure[];
  skipped: number;
}

/** 解析 CSV 文本为二维数组：支持双引号字段、字段内逗号/换行与双引号转义。 */
export function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function normalizeHeader(value: string): string {
  return value.replace(/^﻿/, '').replace(/\s+/g, '').replace(/（/g, '(').replace(/）/g, ')');
}

function cleanText(value: string | undefined): string | null {
  const raw = (value ?? '').replace(/ /g, ' ').trim();
  if (!raw || raw === '/' || raw === '-' || raw === '--') return null;
  return raw;
}

function cleanExternalId(value: string | undefined): string {
  return (value ?? '').replace(/^[\t'=]+/, '').replace(/\s+/g, '').trim();
}

function parseAmountCell(value: string | undefined): number | null {
  const cleaned = (value ?? '').replace(/[¥￥,\s]/g, '').replace(/^\+/, '');
  if (!cleaned) return null;
  const cents = parseYuanToCents(cleaned.replace(/^-/, ''));
  if (cents === null || cents <= 0) return null;
  return cents;
}

function parseBillTime(value: string | undefined): string | null {
  const raw = (value ?? '').trim().replace(/\//g, '-');
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(raw);
  if (!match) return null;
  const [, year, month, day, hour, minute, second = '00'] = match;
  const iso = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}T${hour.padStart(2, '0')}:${minute}:${second}`;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return toLocalIso(date) === iso ? iso : null;
}

interface HeaderInfo {
  index: number;
  source: CsvBillSource;
  cells: string[];
}

function locateHeader(rows: string[][]): HeaderInfo | null {
  for (let index = 0; index < Math.min(rows.length, 40); index += 1) {
    const cells = rows[index].map(normalizeHeader);
    const hasDirection = cells.some((c) => c === '收/支');
    const hasAmount = cells.some((c) => c.startsWith('金额'));
    const hasWechatTime = cells.some((c) => c === '交易时间');
    const hasAlipayTime = cells.some((c) => c === '交易创建时间' || c === '付款时间');
    if (hasDirection && hasAmount && (hasWechatTime || hasAlipayTime)) {
      return { index, source: hasWechatTime ? 'wechat' : 'alipay', cells };
    }
  }
  return null;
}

function columnIndex(cells: string[], names: string[]): number {
  for (const name of names) {
    const index = cells.indexOf(name);
    if (index >= 0) return index;
  }
  return -1;
}

function amountColumnIndex(cells: string[]): number {
  return cells.findIndex((c) => c.startsWith('金额'));
}

function statusOf(row: string[], statusIndex: number): string {
  if (statusIndex < 0) return '';
  return cleanText(row[statusIndex]) ?? '';
}

/** 解析微信/支付宝导出的账单 CSV；无法识别格式或编码异常时抛出中文错误。 */
export function parseBillCsv(text: string): ParsedBill {
  if (text.includes('�')) {
    throw new Error('文件编码无法识别，请导出 UTF-8 编码的 CSV 账单后再导入');
  }
  const rows = parseCsvRows(text.replace(/^﻿/, ''));
  const header = locateHeader(rows);
  if (!header) throw new Error('无法识别的账单格式，请选择微信或支付宝导出的 CSV 账单');
  const { cells, source } = header;
  const directionIndex = cells.indexOf('收/支');
  const amountIndex = amountColumnIndex(cells);
  const timeIndex = columnIndex(cells, source === 'wechat' ? ['交易时间'] : ['付款时间', '交易创建时间', '交易时间']);
  const merchantIndex = columnIndex(cells, ['交易对方']);
  const goodsIndex = columnIndex(cells, ['商品', '商品名称', '商品说明']);
  const noteIndex = columnIndex(cells, ['备注']);
  const externalIdIndex = columnIndex(cells, ['交易单号', '交易号']);
  const statusIndex = columnIndex(cells, ['当前状态', '交易状态']);

  const parsedRows: ParsedBillRow[] = [];
  const failures: ImportFailure[] = [];
  let skipped = 0;

  for (let i = header.index + 1; i < rows.length; i += 1) {
    const row = rows[i];
    if (row.every((cell) => !cell.trim())) continue;
    const line = i + 1;
    const direction = (row[directionIndex] ?? '').trim();
    if (!direction) continue;
    if (direction.includes('不计收支') || direction.includes('中性交易')) {
      skipped += 1;
      continue;
    }
    let type: 'expense' | 'income';
    if (direction.includes('支出')) type = 'expense';
    else if (direction.includes('收入')) type = 'income';
    else {
      skipped += 1;
      continue;
    }
    const status = statusOf(row, statusIndex);
    if (/(交易关闭|已关闭|未支付|待付款|等待付款)/.test(status)) {
      skipped += 1;
      continue;
    }
    const occurredAt = parseBillTime(row[timeIndex]);
    if (!occurredAt) {
      failures.push({ line, reason: '交易时间格式无法识别' });
      continue;
    }
    const amount = parseAmountCell(row[amountIndex]);
    if (amount === null) {
      failures.push({ line, reason: '金额格式无法识别' });
      continue;
    }
    const externalId = cleanExternalId(row[externalIdIndex]);
    if (!externalId) {
      failures.push({ line, reason: '缺少交易单号' });
      continue;
    }
    const merchant = merchantIndex >= 0 ? cleanText(row[merchantIndex]) : null;
    const goods = goodsIndex >= 0 ? cleanText(row[goodsIndex]) : null;
    const remark = noteIndex >= 0 ? cleanText(row[noteIndex]) : null;
    const noteParts = [goods, remark && remark !== goods ? remark : null].filter((part): part is string => Boolean(part));
    parsedRows.push({
      line,
      occurredAt,
      type,
      amount,
      merchant,
      note: noteParts.length > 0 ? noteParts.join(' · ') : null,
      externalId,
    });
  }

  return { source, rows: parsedRows, failures, skipped };
}
