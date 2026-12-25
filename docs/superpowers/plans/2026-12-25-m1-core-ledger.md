# M1 核心记账层 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 交付可用的手动记账闭环：SQLite 数据库与迁移、默认账户/分类种子、账户与分类仓库、流水仓库、账单首页（月汇总 + 按日分组）、记一笔（支出/收入/转账、编辑、删除）、我的页（账户管理与分类管理）。

**Architecture:** expo-sqlite + Drizzle ORM（`drizzle-orm/expo-sqlite` 同步驱动）；schema 与迁移由 drizzle-kit 生成到 `drizzle/`，`babel-plugin-inline-import` 把 `.sql` 内联进 `drizzle/migrations.js`；`_layout.tsx` 用 `useMigrations` + `ensureSeeded` 作为启动门禁。仓库层函数全部接收 `AppDb` 参数（不依赖模块级单例），Jest 用 `node:sqlite` + 伪 expo-sqlite 客户端构造真实 SQLite 测试库（远端 `drizzle-orm/expo-sqlite/driver` + `migrator` 子路径可绕开 expo-sqlite 原生导入）；纯逻辑（金额、日期、日历、键盘、校验、按日分组、分类树）放 `src/lib` 与 `src/features`，全部 TDD。界面层用 Zustand 的 `revision` 计数在焦点切换/写入后触发重新读取。

**Tech Stack:** Expo SDK 58、expo-router、TypeScript strict、expo-sqlite（~58.0.20）、drizzle-orm 0.45.x、drizzle-kit 0.31.x、zustand 5.x、Jest + jest-expo + @testing-library/react-native 14（`render` 与 `fireEvent.*` 均为异步，必须 `await`）。

## Global Constraints

- 目标平台 Android，最低 API 26；应用名「记账本」，包名 `com.jishib.app`，scheme `jishib`
- 全部界面文案使用简体中文
- 金额一律用整数「分」（`amount`/`initialBalance` 为正整数分）存储与计算，不使用浮点数
- 时间一律为本地时间 ISO 8601 字符串 `YYYY-MM-DDTHH:mm:ss`（无时区后缀，可直接按字符串比较排序）
- 源码在 `src/` 下，导入用 `@/*` 别名（`@/* -> ./src/*`）；路由在 `src/app/`
- 纯逻辑必须 TDD：先写失败测试，再写实现
- 仓库层函数签名一律 `(db: AppDb, ...)`，不在仓库内创建数据库连接
- 提交信息使用 `feat:` / `chore:` / `test:` / `docs:` 前缀（不要用 `fix:`）
- 不新增任何需要 `INTERNET` 权限的依赖；release 不申请网络权限的约束不变
- Node 在 `/d/node`（v26.15.1）；每个 Bash 调用都要先 `export PATH="/d/node:$PATH"`

## 数据模型（M1 子集）

表：`accounts`、`categories`、`transactions`、`settings`（`budgets` / `recurring_rules` / `auto_import_rules` / `pending_entries` 留到 M3–M5 用新迁移追加）。字段与设计文档 §5 一致；M1 额外约定：

- `accounts.archived`、`categories.archived`、`categories.is_system` 在 Drizzle 中为 boolean（SQLite 存 0/1）
- `transactions.external_id` 上建唯一索引（SQLite 允许多个 NULL）
- 分类与账户的 `icon` 存 emoji 字符串（M1 不引入图标字体），`color` 为 6 位十六进制色值

M1 明确不做（留待后续里程碑）：账单筛选与搜索、统计/预算 Tab、预算与周期账单、自动记账与待确认、CSV 导入导出、备份、深色模式、图标字体。

里程碑延期清单：分类删除与排序、左滑删除带撤销、账单空状态主按钮、保存触感反馈 → 延期至 M5/M6（M6 打磨）。

## 文件结构总览

```
babel.config.js / drizzle.config.ts / drizzle/**        迁移与内联配置（drizzle-kit 生成）
src/theme/tokens.ts                                     设计 token（颜色/间距/圆角）
src/lib/money.ts (+formatYuan, parseSignedYuanToCents)  金额
src/lib/id.ts                                           本地 ID
src/lib/date.ts   src/lib/calendar.ts                   日期与日历
src/db/schema.ts  src/db/types.ts  src/db/client.ts  src/db/DbProvider.tsx
src/db/defaultData.ts  src/db/seed.ts
src/db/repositories/{accounts,categories,transactions}.ts
src/features/transactions/{validation,keypad,groupByDay}.ts
src/features/categories/{validation,tree,meta}.ts
src/features/accounts/meta.ts
src/stores/ledger.ts
src/components/{AmountText,CategoryIcon,NumericKeypad,SegmentedControl,EmptyState,TransactionRow,CalendarPicker}.tsx
src/app/_layout.tsx
src/app/(tabs)/_layout.tsx  src/app/(tabs)/index.tsx  src/app/(tabs)/mine.tsx
src/app/entry.tsx
src/app/accounts.tsx  src/app/account-edit.tsx
src/app/categories.tsx  src/app/category-edit.tsx
__tests__/helpers/testDb.ts + 各纯逻辑/仓库测试
```

---

### Task 1: 安装依赖与工程配置

**Files:**
- Create: `babel.config.js`、`drizzle.config.ts`
- Modify: `package.json`

**Interfaces:**
- Produces: `npx drizzle-kit generate` 可用（输出 `drizzle/*.sql`、`drizzle/meta/*`、`drizzle/migrations.js`）；`expo-sqlite`、`drizzle-orm`、`zustand` 可在源码导入

- [ ] **Step 1: 安装运行时依赖**

Run:
```bash
export PATH="/d/node:$PATH"
cd /d/jishib
npx expo install expo-sqlite
npm install drizzle-orm zustand
```
Expected: `package.json` 的 `dependencies` 出现 `expo-sqlite`（`~58.0.20`）、`drizzle-orm`（`^0.45.x`）、`zustand`（`^5.x`）

- [ ] **Step 2: 安装开发依赖**

Run: `npm install --save-dev drizzle-kit babel-plugin-inline-import`
Expected: `devDependencies` 出现 `drizzle-kit`（`^0.31.x`）、`babel-plugin-inline-import`

- [ ] **Step 3: 写 babel.config.js**

```js
module.exports = function (api) {
  api.cache(true);
  return {
    presets: ['babel-preset-expo'],
    plugins: [['inline-import', { extensions: ['.sql'] }]],
  };
};
```

- [ ] **Step 4: 写 drizzle.config.ts**

```ts
import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'sqlite',
  driver: 'expo',
  schema: './src/db/schema.ts',
  out: './drizzle',
});
```

- [ ] **Step 5: 加 npm 脚本**

在 `package.json` 的 `scripts` 中增加：
```json
"db:generate": "drizzle-kit generate"
```

- [ ] **Step 6: 验证现有测试不受 babel 配置影响**

Run: `npm test && npm run typecheck`
Expected: 3 个套件 26 个测试全部通过，类型检查退出码 0（`drizzle.config.ts` 依赖 `drizzle-kit` 类型，需已安装）

- [ ] **Step 7: 提交**

```bash
git add -A && git commit -m "chore: 添加 SQLite、Drizzle 与 Zustand 依赖及工程配置"
```

---

### Task 2: 纯函数扩展（金额、ID、日期、日历）

**Files:**
- Modify: `src/lib/money.ts`
- Create: `src/lib/id.ts`、`src/lib/date.ts`、`src/lib/calendar.ts`
- Create: `__tests__/money-extra.test.ts`、`__tests__/id.test.ts`、`__tests__/date.test.ts`、`__tests__/calendar.test.ts`

**Interfaces:**
- Produces:
  - `formatYuan(cents: number): string` — `2500 → '¥25.00'`，`-123456 → '-¥1,234.56'`
  - `parseSignedYuanToCents(input: string): number | null` — 支持前导 `-`；`'-0'`、`'-0.00'` 返回 `null`
  - `newId(): string` — 形如 `<base36 时间>-<8 位 base36 随机>`
  - `toLocalIso(date: Date): string`、`monthKeyOf(iso)`、`dayKeyOf(iso)`、`shiftMonth(monthKey, delta)`、`monthRange(monthKey): { startIso, endIso }`（end 为下月 1 日 0 点，左闭右开）、`formatMonthTitle(monthKey)`、`formatDayTitle(dayKey)`、`formatDateButton(iso)`、`dayKeyFromParts(y, m, d)`、`setDatePart(iso, dayKey)`
  - `WEEKDAY_HEADERS`、`monthMatrix(year, month): (number | null)[][]`（周一开头）、`shiftCalendarMonth(year, month, delta): { year, month }`

- [ ] **Step 1: 写金额扩展的失败测试**

`__tests__/money-extra.test.ts`：
```ts
import { formatYuan, parseSignedYuanToCents } from '../src/lib/money';

describe('formatYuan', () => {
  it.each([
    [2500, '¥25.00'],
    [0, '¥0.00'],
    [-123456, '-¥1,234.56'],
    [123456, '¥1,234.56'],
  ])('格式化 %i 分为 %s', (cents, expected) => {
    expect(formatYuan(cents)).toBe(expected);
  });
});

describe('parseSignedYuanToCents', () => {
  it.each([
    ['25', 2500],
    ['-25', -2500],
    ['-0.5', -50],
    ['-1234.56', -123456],
    [' 8.8 ', 880],
  ])('解析 %s 为 %i 分', (input, expected) => {
    expect(parseSignedYuanToCents(input)).toBe(expected);
  });

  it.each(['', '-', '-0', '-0.00', '--1', 'abc'])('拒绝非法输入 %s', (input) => {
    expect(parseSignedYuanToCents(input)).toBeNull();
  });
});
```

- [ ] **Step 2: 运行确认失败**

Run: `npx jest __tests__/money-extra.test.ts`
Expected: FAIL，提示 `formatYuan` 不是函数 / 导出不存在

- [ ] **Step 3: 扩展 src/lib/money.ts**

在文件末尾追加：
```ts
/** 把整数「分」格式化为带货币符号的「元」字符串。 */
export function formatYuan(cents: number): string {
  const formatted = formatCents(Math.abs(cents));
  return cents < 0 ? `-¥${formatted}` : `¥${formatted}`;
}

/** 解析可带前导负号的「元」金额（用于账户初始余额）；'-0'、'-0.00' 返回 null。 */
export function parseSignedYuanToCents(input: string): number | null {
  const trimmed = input.trim();
  if (trimmed.startsWith('-')) {
    const abs = parseYuanToCents(trimmed.slice(1));
    return abs === null || abs === 0 ? null : -abs;
  }
  return parseYuanToCents(trimmed);
}
```

- [ ] **Step 4: 运行确认通过**

Run: `npx jest __tests__/money-extra.test.ts`
Expected: PASS

- [ ] **Step 5: 写 ID 的失败测试**

`__tests__/id.test.ts`：
```ts
import { newId } from '../src/lib/id';

describe('newId', () => {
  it('格式为 base36 时间 + 短横线 + 8 位 base36 随机串', () => {
    expect(newId()).toMatch(/^[a-z0-9]+-[a-z0-9]{8}$/);
  });

  it('连续生成 1000 个不重复', () => {
    const ids = new Set(Array.from({ length: 1000 }, () => newId()));
    expect(ids.size).toBe(1000);
  });
});
```

- [ ] **Step 6: 运行确认失败**

Run: `npx jest __tests__/id.test.ts`
Expected: FAIL，`Cannot find module '../src/lib/id'`

- [ ] **Step 7: 实现 src/lib/id.ts**

```ts
/** 生成本地唯一 ID：base36 时间戳 + 8 位 base36 随机串。仅用于本机主键，不用于安全场景。 */
export function newId(): string {
  const time = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 10).padEnd(8, '0');
  return `${time}-${rand}`;
}
```

- [ ] **Step 8: 运行确认通过**

Run: `npx jest __tests__/id.test.ts`
Expected: PASS

- [ ] **Step 9: 写日期与日历的失败测试**

`__tests__/date.test.ts`：
```ts
import {
  dayKeyFromParts, dayKeyOf, formatDateButton, formatDayTitle, formatMonthTitle,
  monthKeyOf, monthRange, setDatePart, shiftMonth, toLocalIso,
} from '../src/lib/date';

describe('date 工具', () => {
  it('toLocalIso 输出本地时间 YYYY-MM-DDTHH:mm:ss', () => {
    expect(toLocalIso(new Date(2026, 11, 25, 9, 5, 3))).toBe('2026-12-25T09:05:03');
  });

  it('monthKeyOf / dayKeyOf 截取', () => {
    expect(monthKeyOf('2026-12-25T09:05:03')).toBe('2026-12');
    expect(dayKeyOf('2026-12-25T09:05:03')).toBe('2026-12-25');
  });

  it('shiftMonth 跨年', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(shiftMonth('2026-12', -11)).toBe('2026-01');
  });

  it('monthRange 左闭右开', () => {
    expect(monthRange('2026-12')).toEqual({
      startIso: '2026-12-01T00:00:00',
      endIso: '2027-01-01T00:00:00',
    });
  });

  it('格式化标题', () => {
    expect(formatMonthTitle('2026-12')).toBe('2026年12月');
    expect(formatDayTitle('2026-12-25')).toBe('12月25日 周五');
    expect(formatDateButton('2026-12-25T09:05:03')).toBe('2026年12月25日');
  });

  it('dayKeyFromParts 补零', () => {
    expect(dayKeyFromParts(2026, 1, 5)).toBe('2026-01-05');
  });

  it('setDatePart 只替换日期部分', () => {
    expect(setDatePart('2026-12-25T09:05:03', '2026-12-01')).toBe('2026-12-01T09:05:03');
  });
});
```

`__tests__/calendar.test.ts`：
```ts
import { monthMatrix, shiftCalendarMonth, WEEKDAY_HEADERS } from '../src/lib/calendar';

describe('calendar', () => {
  it('星期表头从周一开始', () => {
    expect(WEEKDAY_HEADERS).toEqual(['一', '二', '三', '四', '五', '六', '日']);
  });

  it('2026 年 12 月：1 号周二，31 号周四', () => {
    expect(monthMatrix(2026, 12)).toEqual([
      [null, 1, 2, 3, 4, 5, 6],
      [7, 8, 9, 10, 11, 12, 13],
      [14, 15, 16, 17, 18, 19, 20],
      [21, 22, 23, 24, 25, 26, 27],
      [28, 29, 30, 31, null, null, null],
    ]);
  });

  it('2026 年 2 月从周日开始，28 天，占 5 行', () => {
    const weeks = monthMatrix(2026, 2);
    expect(weeks[0]).toEqual([null, null, null, null, null, null, 1]);
    expect(weeks.length).toBe(5);
    expect(weeks[4]).toEqual([23, 24, 25, 26, 27, 28, null]);
  });

  it('shiftCalendarMonth 跨年', () => {
    expect(shiftCalendarMonth(2026, 12, 1)).toEqual({ year: 2027, month: 1 });
    expect(shiftCalendarMonth(2026, 1, -1)).toEqual({ year: 2025, month: 12 });
  });
});
```

- [ ] **Step 10: 运行确认失败**

Run: `npx jest __tests__/date.test.ts __tests__/calendar.test.ts`
Expected: FAIL，模块不存在

- [ ] **Step 11: 实现 src/lib/date.ts 与 src/lib/calendar.ts**

`src/lib/date.ts`：
```ts
const pad2 = (n: number) => String(n).padStart(2, '0');
const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];

/** 把 Date 转成无时区后缀的本地 ISO 字符串。 */
export function toLocalIso(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}T${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
}

export function monthKeyOf(iso: string): string {
  return iso.slice(0, 7);
}

export function dayKeyOf(iso: string): string {
  return iso.slice(0, 10);
}

export function shiftMonth(monthKey: string, delta: number): string {
  const [year, month] = monthKey.split('-').map(Number);
  const d = new Date(year, month - 1 + delta, 1);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
}

/** 返回某月的 [startIso, endIso) 范围，end 为下月 1 日 0 点。 */
export function monthRange(monthKey: string): { startIso: string; endIso: string } {
  const [year, month] = monthKey.split('-').map(Number);
  const next = new Date(year, month, 1);
  return {
    startIso: `${monthKey}-01T00:00:00`,
    endIso: `${next.getFullYear()}-${pad2(next.getMonth() + 1)}-01T00:00:00`,
  };
}

export function formatMonthTitle(monthKey: string): string {
  const [year, month] = monthKey.split('-').map(Number);
  return `${year}年${month}月`;
}

export function formatDayTitle(dayKey: string): string {
  const [year, month, day] = dayKey.split('-').map(Number);
  const weekday = WEEKDAYS[new Date(year, month - 1, day).getDay()];
  return `${month}月${day}日 周${weekday}`;
}

export function formatDateButton(iso: string): string {
  const [year, month, day] = iso.slice(0, 10).split('-').map(Number);
  return `${year}年${month}月${day}日`;
}

export function dayKeyFromParts(year: number, month: number, day: number): string {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

/** 保留 iso 的时间部分，替换日期部分。 */
export function setDatePart(iso: string, dayKey: string): string {
  return `${dayKey}T${iso.slice(11, 19)}`;
}
```

`src/lib/calendar.ts`：
```ts
export const WEEKDAY_HEADERS = ['一', '二', '三', '四', '五', '六', '日'];

/** 生成月历矩阵（周一为每周第一天），空格用 null 填充。 */
export function monthMatrix(year: number, month: number): (number | null)[][] {
  const firstWeekday = (new Date(year, month - 1, 1).getDay() + 6) % 7;
  const daysInMonth = new Date(year, month, 0).getDate();
  const cells: (number | null)[] = [];
  for (let i = 0; i < firstWeekday; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(d);
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks: (number | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

export function shiftCalendarMonth(year: number, month: number, delta: number): { year: number; month: number } {
  const d = new Date(year, month - 1 + delta, 1);
  return { year: d.getFullYear(), month: d.getMonth() + 1 };
}
```

- [ ] **Step 12: 运行全部测试并提交**

Run: `npm test && npm run typecheck`
Expected: 全部通过

```bash
git add -A && git commit -m "feat: 添加金额扩展、本地 ID、日期与日历纯函数"
```

---

### Task 3: Drizzle schema、首个迁移与测试数据库

**Files:**
- Create: `src/db/schema.ts`、`src/db/types.ts`、`drizzle/**`（`drizzle-kit generate` 生成）、`drizzle/migrations.d.ts`
- Create: `__tests__/helpers/testDb.ts`、`__tests__/db-migrate.test.ts`

**Interfaces:**
- Produces: `AppDb` 类型（`ExpoSQLiteDatabase<typeof schema>`）；表 `accounts`、`categories`、`transactions`、`settings`；测试助手 `createTestDb(): Promise<{ db: AppDb; sqlite: DatabaseSync }>`（已应用全部迁移的内存库）
- 类型（`src/db/types.ts`）：
  ```ts
  export type AccountType = 'cash' | 'debit' | 'credit' | 'wechat' | 'alipay' | 'other';
  export type CategoryKind = 'expense' | 'income';
  export type TransactionType = 'expense' | 'income' | 'transfer';
  export interface Account { id: string; name: string; type: AccountType; initialBalance: number; icon: string; color: string; sortOrder: number; archived: boolean; createdAt: string; updatedAt: string; }
  export interface AccountInput { name: string; type: AccountType; initialBalance: number; icon?: string; color?: string; }
  export interface AccountWithBalance extends Account { balance: number; }
  export interface Category { id: string; name: string; kind: CategoryKind; parentId: string | null; icon: string; color: string; sortOrder: number; archived: boolean; isSystem: boolean; createdAt: string; updatedAt: string; }
  export interface CategoryInput { name: string; kind: CategoryKind; parentId?: string | null; icon?: string; color?: string; }
  export interface Transaction { id: string; type: TransactionType; amount: number; categoryId: string | null; accountId: string; toAccountId: string | null; occurredAt: string; note: string | null; merchant: string | null; source: string; externalId: string | null; status: string; relatedId: string | null; createdAt: string; updatedAt: string; }
  export interface TransactionInput { type: TransactionType; amount: number; categoryId: string | null; accountId: string; toAccountId: string | null; occurredAt: string; note?: string | null; }
  export interface TransactionListItem extends Transaction { categoryName: string | null; categoryIcon: string | null; categoryColor: string | null; accountName: string; toAccountName: string | null; }
  ```

- [ ] **Step 1: 写 src/db/schema.ts**

```ts
import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

export const accounts = sqliteTable('accounts', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  type: text('type', { enum: ['cash', 'debit', 'credit', 'wechat', 'alipay', 'other'] }).notNull(),
  initialBalance: integer('initial_balance').notNull().default(0),
  icon: text('icon').notNull().default('💰'),
  color: text('color').notNull().default('#3B6CF6'),
  sortOrder: integer('sort_order').notNull().default(0),
  archived: integer('archived', { mode: 'boolean' }).notNull().default(false),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const categories = sqliteTable(
  'categories',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    kind: text('kind', { enum: ['expense', 'income'] }).notNull(),
    parentId: text('parent_id'),
    icon: text('icon').notNull().default('📦'),
    color: text('color').notNull().default('#6B7280'),
    sortOrder: integer('sort_order').notNull().default(0),
    archived: integer('archived', { mode: 'boolean' }).notNull().default(false),
    isSystem: integer('is_system', { mode: 'boolean' }).notNull().default(false),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [index('idx_categories_kind_parent').on(t.kind, t.parentId)],
);

export const transactions = sqliteTable(
  'transactions',
  {
    id: text('id').primaryKey(),
    type: text('type', { enum: ['expense', 'income', 'transfer'] }).notNull(),
    amount: integer('amount').notNull(),
    categoryId: text('category_id'),
    accountId: text('account_id').notNull(),
    toAccountId: text('to_account_id'),
    occurredAt: text('occurred_at').notNull(),
    note: text('note'),
    merchant: text('merchant'),
    source: text('source').notNull().default('manual'),
    externalId: text('external_id'),
    status: text('status').notNull().default('normal'),
    relatedId: text('related_id'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [
    index('idx_transactions_occurred_at').on(t.occurredAt),
    index('idx_transactions_account_id').on(t.accountId),
    index('idx_transactions_category_id').on(t.categoryId),
    uniqueIndex('uq_transactions_external_id').on(t.externalId),
  ],
);

export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
});
```

- [ ] **Step 2: 写 src/db/types.ts**

```ts
import type { ExpoSQLiteDatabase } from 'drizzle-orm/expo-sqlite/driver';
import type * as schema from './schema';

export type AppDb = ExpoSQLiteDatabase<typeof schema>;

export type AccountType = 'cash' | 'debit' | 'credit' | 'wechat' | 'alipay' | 'other';
export type CategoryKind = 'expense' | 'income';
export type TransactionType = 'expense' | 'income' | 'transfer';

export interface Account {
  id: string;
  name: string;
  type: AccountType;
  initialBalance: number;
  icon: string;
  color: string;
  sortOrder: number;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AccountInput {
  name: string;
  type: AccountType;
  initialBalance: number;
  icon?: string;
  color?: string;
}

export interface AccountWithBalance extends Account {
  balance: number;
}

export interface Category {
  id: string;
  name: string;
  kind: CategoryKind;
  parentId: string | null;
  icon: string;
  color: string;
  sortOrder: number;
  archived: boolean;
  isSystem: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CategoryInput {
  name: string;
  kind: CategoryKind;
  parentId?: string | null;
  icon?: string;
  color?: string;
}

export interface Transaction {
  id: string;
  type: TransactionType;
  amount: number;
  categoryId: string | null;
  accountId: string;
  toAccountId: string | null;
  occurredAt: string;
  note: string | null;
  merchant: string | null;
  source: string;
  externalId: string | null;
  status: string;
  relatedId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TransactionInput {
  type: TransactionType;
  amount: number;
  categoryId: string | null;
  accountId: string;
  toAccountId: string | null;
  occurredAt: string;
  note?: string | null;
}

export interface TransactionListItem extends Transaction {
  categoryName: string | null;
  categoryIcon: string | null;
  categoryColor: string | null;
  accountName: string;
  toAccountName: string | null;
}
```

- [ ] **Step 3: 生成迁移**

Run: `npx drizzle-kit generate --name init`
Expected: 生成 `drizzle/0000_init.sql`、`drizzle/meta/_journal.json`、`drizzle/meta/0000_snapshot.json`、`drizzle/migrations.js`；SQL 中包含 `CREATE TABLE accounts`、`categories`、`transactions`、`settings` 及索引

- [ ] **Step 4: 写迁移类型声明**

`drizzle/migrations.d.ts`：
```ts
declare const migrations: {
  journal: {
    entries: { idx: number; when: number; tag: string; breakpoints: boolean }[];
  };
  migrations: Record<string, string>;
};
export default migrations;
```

- [ ] **Step 5: 写测试数据库助手**

`__tests__/helpers/testDb.ts`：
```ts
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
```

- [ ] **Step 6: 写迁移测试**

`__tests__/db-migrate.test.ts`：
```ts
import { migrate } from 'drizzle-orm/expo-sqlite/migrator';
import migrations from '../drizzle/migrations';
import { createTestDb, tableNames } from './helpers/testDb';

describe('数据库迁移', () => {
  it('创建 M1 的全部表和索引', async () => {
    const { sqlite } = await createTestDb();
    const names = tableNames(sqlite);
    expect(names).toEqual(expect.arrayContaining(['accounts', 'categories', 'transactions', 'settings', '__drizzle_migrations']));
    const indexes = (sqlite.prepare("select name from sqlite_master where type = 'index'").all() as { name: string }[]).map((r) => r.name);
    expect(indexes).toEqual(expect.arrayContaining([
      'idx_categories_kind_parent', 'idx_transactions_occurred_at', 'idx_transactions_account_id',
      'idx_transactions_category_id', 'uq_transactions_external_id',
    ]));
  });

  it('重复执行迁移是幂等的', async () => {
    const { db } = await createTestDb();
    await expect(migrate(db, migrations)).resolves.toBeUndefined();
  });
});
```

- [ ] **Step 7: 运行迁移测试**

Run: `npx jest __tests__/db-migrate.test.ts`
Expected: PASS（若 `.sql` 内联导入报错，检查 `babel.config.js` 的 `inline-import` 插件与 jest 的 transform 是否生效）

- [ ] **Step 8: 全量测试、类型检查并提交**

Run: `npm test && npm run typecheck`
Expected: 全部通过

```bash
git add -A && git commit -m "feat: 添加 Drizzle 数据库 schema、首个迁移与测试数据库助手"
```

---

### Task 4: 交易键盘、交易校验、分类校验（纯逻辑 TDD）

**Files:**
- Create: `src/features/transactions/keypad.ts`、`src/features/transactions/validation.ts`、`src/features/categories/validation.ts`
- Create: `__tests__/keypad.test.ts`、`__tests__/transaction-validation.test.ts`、`__tests__/category-validation.test.ts`

**Interfaces:**
- Produces:
  - `type KeypadKey = '0'|'1'|'2'|'3'|'4'|'5'|'6'|'7'|'8'|'9'|'.'|'backspace'`
  - `applyKeypadKey(current: string, key: KeypadKey): string`
  - `keypadTextToCents(text: string): number | null`
  - `interface TransactionDraft { type: TransactionType; amount: number | null; categoryId: string | null; accountId: string | null; toAccountId: string | null; occurredAt: string; note: string }`
  - `type FieldErrors = Partial<Record<'amount' | 'categoryId' | 'accountId' | 'toAccountId', string>>`
  - `validateTransactionDraft(draft: TransactionDraft): FieldErrors`
  - `interface CategoryDraft { name: string; kind: CategoryKind; parentId: string | null }`
  - `validateCategoryDraft(draft: CategoryDraft): Partial<Record<'name' | 'parentId', string>>`

- [ ] **Step 1: 写键盘测试**

`__tests__/keypad.test.ts`：
```ts
import { applyKeypadKey, keypadTextToCents } from '../src/features/transactions/keypad';

describe('applyKeypadKey', () => {
  it('依次输入数字', () => {
    expect(['1', '2', '.', '5'].reduce(applyKeypadKey, '')).toBe('12.5');
  });

  it('不允许前导零和前导多个零', () => {
    expect(applyKeypadKey('0', '5')).toBe('5');
    expect(applyKeypadKey('0', '0')).toBe('0');
  });

  it('小数点只能有一个，空串输入点变成 0.', () => {
    expect(applyKeypadKey('', '.')).toBe('0.');
    expect(applyKeypadKey('12.', '.')).toBe('12.');
    expect(applyKeypadKey('12.5', '.')).toBe('12.5');
  });

  it('最多两位小数', () => {
    expect(applyKeypadKey('12.5', '5')).toBe('12.55');
    expect(applyKeypadKey('12.55', '5')).toBe('12.55');
  });

  it('整数最多 9 位', () => {
    expect(applyKeypadKey('123456789', '0')).toBe('123456789');
  });

  it('退格删一个字符，空串保持空', () => {
    expect(applyKeypadKey('12.5', 'backspace')).toBe('12.');
    expect(applyKeypadKey('', 'backspace')).toBe('');
  });
});

describe('keypadTextToCents', () => {
  it.each([
    ['25', 2500],
    ['25.', 2500],
    ['0.5', 50],
    ['12.34', 1234],
  ])('%s → %i 分', (text, expected) => {
    expect(keypadTextToCents(text)).toBe(expected);
  });

  it('空串返回 null', () => {
    expect(keypadTextToCents('')).toBeNull();
  });
});
```

- [ ] **Step 2: 写交易校验测试**

`__tests__/transaction-validation.test.ts`：
```ts
import { validateTransactionDraft, type TransactionDraft } from '../src/features/transactions/validation';

const base: TransactionDraft = {
  type: 'expense', amount: 2500, categoryId: 'c1', accountId: 'a1', toAccountId: null,
  occurredAt: '2026-12-25T09:00:00', note: '',
};

describe('validateTransactionDraft', () => {
  it('合法的支出、收入返回空错误', () => {
    expect(validateTransactionDraft(base)).toEqual({});
    expect(validateTransactionDraft({ ...base, type: 'income' })).toEqual({});
  });

  it('合法的转账不要求分类', () => {
    expect(validateTransactionDraft({ ...base, type: 'transfer', categoryId: null, toAccountId: 'a2' })).toEqual({});
  });

  it.each([null, 0, -1, 1.5, Number.NaN])('金额非法 %p', (amount) => {
    expect(validateTransactionDraft({ ...base, amount }).amount).toBeTruthy();
  });

  it('支出/收入缺分类或账户', () => {
    expect(validateTransactionDraft({ ...base, categoryId: null }).categoryId).toBeTruthy();
    expect(validateTransactionDraft({ ...base, accountId: null }).accountId).toBeTruthy();
  });

  it('转账缺账户或转出转入相同', () => {
    const transfer = { ...base, type: 'transfer' as const, categoryId: null, toAccountId: 'a2' };
    expect(validateTransactionDraft({ ...transfer, accountId: null }).accountId).toBeTruthy();
    expect(validateTransactionDraft({ ...transfer, toAccountId: null }).toAccountId).toBeTruthy();
    expect(validateTransactionDraft({ ...transfer, toAccountId: 'a1' }).toAccountId).toBeTruthy();
  });
});
```

- [ ] **Step 3: 写分类校验测试**

`__tests__/category-validation.test.ts`：
```ts
import { validateCategoryDraft } from '../src/features/categories/validation';

describe('validateCategoryDraft', () => {
  it('合法名称通过', () => {
    expect(validateCategoryDraft({ name: ' 餐饮 ', kind: 'expense', parentId: null })).toEqual({});
  });

  it('空名称或超长报错', () => {
    expect(validateCategoryDraft({ name: '  ', kind: 'expense', parentId: null }).name).toBeTruthy();
    expect(validateCategoryDraft({ name: '一'.repeat(21), kind: 'expense', parentId: null }).name).toBeTruthy();
  });
});
```

- [ ] **Step 4: 运行确认全部失败**

Run: `npx jest __tests__/keypad.test.ts __tests__/transaction-validation.test.ts __tests__/category-validation.test.ts`
Expected: FAIL，模块不存在

- [ ] **Step 5: 实现三个模块**

`src/features/transactions/keypad.ts`：
```ts
import { parseYuanToCents } from '../../lib/money';

export type KeypadKey = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '.' | 'backspace';

/** 纯函数键盘状态机：根据当前输入串和按键返回新的输入串。整数最多 9 位、小数最多 2 位。 */
export function applyKeypadKey(current: string, key: KeypadKey): string {
  if (key === 'backspace') return current.slice(0, -1);
  if (key === '.') {
    if (current.includes('.')) return current;
    return current === '' ? '0.' : `${current}.`;
  }
  const [intPart, decPart] = current.split('.');
  if (decPart !== undefined) {
    return decPart.length >= 2 ? current : current + key;
  }
  if (intPart === '0') return key;
  if (intPart.length >= 9) return current;
  return current + key;
}

/** 把键盘输入串转为整数分；空串返回 null；末尾的 '.' 会被忽略。 */
export function keypadTextToCents(text: string): number | null {
  if (text === '') return null;
  const normalized = text.endsWith('.') ? text.slice(0, -1) : text;
  return parseYuanToCents(normalized);
}
```

`src/features/transactions/validation.ts`：
```ts
import type { TransactionType } from '../../db/types';

export interface TransactionDraft {
  type: TransactionType;
  amount: number | null;
  categoryId: string | null;
  accountId: string | null;
  toAccountId: string | null;
  occurredAt: string;
  note: string;
}

export type TransactionField = 'amount' | 'categoryId' | 'accountId' | 'toAccountId';
export type FieldErrors = Partial<Record<TransactionField, string>>;

export function validateTransactionDraft(draft: TransactionDraft): FieldErrors {
  const errors: FieldErrors = {};
  if (draft.amount === null || !Number.isSafeInteger(draft.amount) || draft.amount <= 0) {
    errors.amount = '请输入大于 0 的金额';
  }
  if (draft.type === 'transfer') {
    if (!draft.accountId) errors.accountId = '请选择转出账户';
    if (!draft.toAccountId) errors.toAccountId = '请选择转入账户';
    if (draft.accountId && draft.toAccountId && draft.accountId === draft.toAccountId) {
      errors.toAccountId = '转出和转入账户不能相同';
    }
  } else {
    if (!draft.categoryId) errors.categoryId = '请选择分类';
    if (!draft.accountId) errors.accountId = '请选择账户';
  }
  return errors;
}
```

`src/features/categories/validation.ts`：
```ts
import type { CategoryKind } from '../../db/types';

export interface CategoryDraft {
  name: string;
  kind: CategoryKind;
  parentId: string | null;
}

export type CategoryFieldErrors = Partial<Record<'name' | 'parentId', string>>;

export function validateCategoryDraft(draft: CategoryDraft): CategoryFieldErrors {
  const errors: CategoryFieldErrors = {};
  const name = draft.name.trim();
  if (!name) errors.name = '请输入分类名称';
  else if (name.length > 20) errors.name = '名称不能超过 20 个字';
  return errors;
}
```

- [ ] **Step 6: 运行确认通过并提交**

Run: `npx jest __tests__/keypad.test.ts __tests__/transaction-validation.test.ts __tests__/category-validation.test.ts && npm run typecheck`
Expected: PASS，类型检查通过

```bash
git add -A && git commit -m "feat: 添加记账键盘、交易校验与分类校验纯逻辑"
```

---

### Task 5: 账户元数据与账户仓库（含余额计算）

**Files:**
- Create: `src/features/accounts/meta.ts`、`src/db/repositories/accounts.ts`
- Create: `__tests__/accounts-repo.test.ts`

**Interfaces:**
- Consumes: `AppDb`、`Account`、`AccountInput`、`AccountWithBalance`、`createTestDb`、`newId`、`toLocalIso`
- Produces:
  - `ACCOUNT_TYPES: { type: AccountType; label: string; icon: string }[]`、`ACCOUNT_TYPE_VALUES: AccountType[]`、`accountTypeLabel(type)`、`accountTypeIcon(type)`
  - `listAccounts(db, options?: { includeArchived?: boolean }): Account[]`
  - `getAccount(db, id): Account | null`
  - `createAccount(db, input): Account`（名称空 / 类型非法 / 余额非整数时抛中文 Error）
  - `updateAccount(db, id, input): void`（不存在时抛 `'账户不存在'`）
  - `setAccountArchived(db, id, archived): void`
  - `listAccountsWithBalances(db): AccountWithBalance[]`（只含未归档账户，按 sortOrder 升序；余额 = 初始余额 + 收入 + 转入 − 支出 − 转出）

- [ ] **Step 1: 写账户元数据**

`src/features/accounts/meta.ts`：
```ts
import type { AccountType } from '../../db/types';

export const ACCOUNT_TYPES: { type: AccountType; label: string; icon: string }[] = [
  { type: 'cash', label: '现金', icon: '💵' },
  { type: 'debit', label: '储蓄卡', icon: '🏦' },
  { type: 'credit', label: '信用卡', icon: '💳' },
  { type: 'wechat', label: '微信零钱', icon: '💚' },
  { type: 'alipay', label: '支付宝余额', icon: '💙' },
  { type: 'other', label: '其他', icon: '🪙' },
];

export const ACCOUNT_TYPE_VALUES: AccountType[] = ACCOUNT_TYPES.map((t) => t.type);

export function accountTypeLabel(type: AccountType): string {
  return ACCOUNT_TYPES.find((t) => t.type === type)?.label ?? '其他';
}

export function accountTypeIcon(type: AccountType): string {
  return ACCOUNT_TYPES.find((t) => t.type === type)?.icon ?? '🪙';
}
```

- [ ] **Step 2: 写失败测试**

`__tests__/accounts-repo.test.ts`：
```ts
import {
  createAccount, getAccount, listAccounts, listAccountsWithBalances, setAccountArchived, updateAccount,
} from '../src/db/repositories/accounts';
import { transactions } from '../src/db/schema';
import { createTestDb } from './helpers/testDb';

async function setup() {
  const { db } = await createTestDb();
  const a1 = createAccount(db, { name: '现金', type: 'cash', initialBalance: 10000 });
  const a2 = createAccount(db, { name: '银行卡', type: 'debit', initialBalance: 50000 });
  return { db, a1, a2 };
}

function addTx(db: Awaited<ReturnType<typeof setup>>['db'], row: Partial<typeof transactions.$inferInsert>) {
  db.insert(transactions).values({
    id: Math.random().toString(36).slice(2), type: 'expense', amount: 100, accountId: 'x', occurredAt: '2026-12-25T10:00:00',
    createdAt: '2026-12-25T10:00:00', updatedAt: '2026-12-25T10:00:00', ...row,
  }).run();
}

describe('accounts 仓库', () => {
  it('创建账户并自动生成图标、排序号', async () => {
    const { db, a1, a2 } = await setup();
    expect(a1.icon).toBe('💵');
    expect(a1.archived).toBe(false);
    expect(a2.sortOrder).toBeGreaterThan(a1.sortOrder);
    expect(getAccount(db, a1.id)?.name).toBe('现金');
    expect(getAccount(db, 'nope')).toBeNull();
  });

  it('拒绝非法输入', async () => {
    const { db } = await setup();
    expect(() => createAccount(db, { name: '  ', type: 'cash', initialBalance: 0 })).toThrow('请输入账户名称');
    expect(() => createAccount(db, { name: 'x', type: 'bitcoin' as never, initialBalance: 0 })).toThrow('账户类型不正确');
    expect(() => createAccount(db, { name: 'x', type: 'cash', initialBalance: 1.5 })).toThrow('初始余额格式不正确');
    expect(() => updateAccount(db, 'nope', { name: 'x', type: 'cash', initialBalance: 0 })).toThrow('账户不存在');
  });

  it('更新与归档', async () => {
    const { db, a1, a2 } = await setup();
    updateAccount(db, a1.id, { name: '新现金', type: 'cash', initialBalance: -500 });
    const updated = getAccount(db, a1.id);
    expect(updated?.name).toBe('新现金');
    expect(updated?.initialBalance).toBe(-500);
    expect(updated?.icon).toBe('💵');
    setAccountArchived(db, a1.id, true);
    expect(listAccounts(db).map((a) => a.id)).toEqual([a2.id]);
    expect(listAccounts(db, { includeArchived: true }).find((a) => a.id === a1.id)?.archived).toBe(true);
  });

  it('余额 = 初始 + 收入 + 转入 − 支出 − 转出', async () => {
    const { db, a1, a2 } = await setup();
    addTx(db, { type: 'income', amount: 5000, accountId: a1.id });
    addTx(db, { type: 'expense', amount: 2500, accountId: a1.id });
    addTx(db, { type: 'transfer', amount: 3000, accountId: a1.id, toAccountId: a2.id });
    addTx(db, { type: 'transfer', amount: 2000, accountId: a2.id, toAccountId: a1.id });
    const balances = Object.fromEntries(listAccountsWithBalances(db).map((a) => [a.id, a.balance]));
    expect(balances[a1.id]).toBe(10000 + 5000 - 2500 - 3000 + 2000);
    expect(balances[a2.id]).toBe(50000 + 3000 - 2000);
  });
});
```


- [ ] **Step 3: 运行确认失败**

Run: `npx jest __tests__/accounts-repo.test.ts`
Expected: FAIL，模块不存在

- [ ] **Step 4: 实现 src/db/repositories/accounts.ts**

```ts
import { asc, eq, getTableColumns, sql } from 'drizzle-orm';
import { accounts } from '../schema';
import type { Account, AccountInput, AccountWithBalance, AppDb } from '../types';
import { newId } from '../../lib/id';
import { toLocalIso } from '../../lib/date';
import { ACCOUNT_TYPE_VALUES, accountTypeIcon } from '../../features/accounts/meta';

function assertAccountInput(input: AccountInput): void {
  if (!input.name.trim()) throw new Error('请输入账户名称');
  if (!ACCOUNT_TYPE_VALUES.includes(input.type)) throw new Error('账户类型不正确');
  if (!Number.isSafeInteger(input.initialBalance)) throw new Error('初始余额格式不正确');
}

export function listAccounts(db: AppDb, options: { includeArchived?: boolean } = {}): Account[] {
  const rows = db.select().from(accounts).orderBy(asc(accounts.sortOrder), asc(accounts.createdAt)).all() as Account[];
  return options.includeArchived ? rows : rows.filter((a) => !a.archived);
}

export function getAccount(db: AppDb, id: string): Account | null {
  return (db.select().from(accounts).where(eq(accounts.id, id)).get() as Account | undefined) ?? null;
}

export function createAccount(db: AppDb, input: AccountInput): Account {
  assertAccountInput(input);
  const maxRow = db.select({ max: sql<number>`coalesce(max(${accounts.sortOrder}), 0)` }).from(accounts).get();
  const now = toLocalIso(new Date());
  const row: Account = {
    id: newId(),
    name: input.name.trim(),
    type: input.type,
    initialBalance: input.initialBalance,
    icon: input.icon ?? accountTypeIcon(input.type),
    color: input.color ?? '#3B6CF6',
    sortOrder: (maxRow?.max ?? 0) + 1,
    archived: false,
    createdAt: now,
    updatedAt: now,
  };
  db.insert(accounts).values(row).run();
  return row;
}

export function updateAccount(db: AppDb, id: string, input: AccountInput): void {
  const existing = getAccount(db, id);
  if (!existing) throw new Error('账户不存在');
  assertAccountInput(input);
  db.update(accounts)
    .set({
      name: input.name.trim(),
      type: input.type,
      initialBalance: input.initialBalance,
      icon: input.icon ?? existing.icon,
      color: input.color ?? existing.color,
      updatedAt: toLocalIso(new Date()),
    })
    .where(eq(accounts.id, id))
    .run();
}

export function setAccountArchived(db: AppDb, id: string, archived: boolean): void {
  db.update(accounts).set({ archived, updatedAt: toLocalIso(new Date()) }).where(eq(accounts.id, id)).run();
}

export function listAccountsWithBalances(db: AppDb): AccountWithBalance[] {
  const balance = sql<number>`${accounts.initialBalance} + coalesce((
    select sum(case
      when t.type = 'income' then t.amount
      when t.type = 'expense' then -t.amount
      when t.type = 'transfer' and t.account_id = "accounts"."id" then -t.amount
      when t.type = 'transfer' and t.to_account_id = "accounts"."id" then t.amount
      else 0 end)
    from transactions t
    where t.account_id = "accounts"."id" or t.to_account_id = "accounts"."id"
  ), 0)`;
  return db
    .select({ ...getTableColumns(accounts), balance })
    .from(accounts)
    .where(eq(accounts.archived, false))
    .orderBy(asc(accounts.sortOrder), asc(accounts.createdAt))
    .all() as AccountWithBalance[];
}
```

- [ ] **Step 5: 运行确认通过并提交**

Run: `npx jest __tests__/accounts-repo.test.ts && npm run typecheck`
Expected: PASS

```bash
git add -A && git commit -m "feat: 添加账户仓库与余额计算"
```

---

### Task 6: 分类元数据、分类仓库、默认数据与种子

**Files:**
- Create: `src/features/categories/meta.ts`、`src/features/categories/tree.ts`、`src/db/defaultData.ts`、`src/db/repositories/categories.ts`、`src/db/seed.ts`
- Create: `__tests__/categories-repo.test.ts`、`__tests__/tree.test.ts`、`__tests__/seed.test.ts`

**Interfaces:**
- Consumes: `AppDb`、`Category`、`CategoryInput`、`validateCategoryDraft`、`createTestDb`
- Produces:
  - `CATEGORY_KIND_LABEL: Record<CategoryKind, string>`（`支出` / `收入`）、`CATEGORY_ICON_CHOICES: string[]`、`CATEGORY_COLOR_CHOICES: string[]`
  - `buildCategoryTree(items: Category[]): CategoryNode[]`（`CategoryNode = Category & { children: Category[] }`；顶级按 sortOrder 升序，子级按 sortOrder 升序）
  - `DEFAULT_ACCOUNTS`、`DEFAULT_EXPENSE_CATEGORIES`、`DEFAULT_INCOME_CATEGORIES`、`type DefaultCategorySeed`
  - `listCategories(db, kind?): Category[]`、`getCategory(db, id): Category | null`、`createCategory(db, input): Category`、`updateCategory(db, id, input): void`、`setCategoryArchived(db, id, archived): void`
  - `ensureSeeded(db): boolean`（账户表非空返回 false；否则在一个事务里写入 5 个默认账户 + 全部默认分类并返回 true）

- [ ] **Step 1: 写分类元数据与默认数据**

`src/features/categories/meta.ts`：
```ts
import type { CategoryKind } from '../../db/types';

export const CATEGORY_KIND_LABEL: Record<CategoryKind, string> = { expense: '支出', income: '收入' };

export const CATEGORY_ICON_CHOICES = [
  '🍜', '🍔', '☕', '🚌', '🚕', '🛍️', '🧴', '🏠', '📱', '🎮', '💊', '📚', '🎁', '💸', '📦',
  '💰', '🧧', '💼', '📈', '✨', '✈️', '🎬', '👕', '⚽', '🐱',
];

export const CATEGORY_COLOR_CHOICES = [
  '#E5484D', '#F76808', '#FFB224', '#30A46C', '#12A594', '#3B6CF6', '#8E4EC6', '#E93D82', '#6B7280',
];
```

`src/db/defaultData.ts`：
```ts
import type { AccountType } from './types';

export interface DefaultCategorySeed {
  name: string;
  icon: string;
  color: string;
  children?: string[];
}

export const DEFAULT_ACCOUNTS: { name: string; type: AccountType; icon: string; color: string }[] = [
  { name: '现金', type: 'cash', icon: '💵', color: '#30A46C' },
  { name: '微信零钱', type: 'wechat', icon: '💚', color: '#30A46C' },
  { name: '支付宝余额', type: 'alipay', icon: '💙', color: '#3B6CF6' },
  { name: '银行卡', type: 'debit', icon: '🏦', color: '#3B6CF6' },
  { name: '信用卡', type: 'credit', icon: '💳', color: '#E5484D' },
];

export const DEFAULT_EXPENSE_CATEGORIES: DefaultCategorySeed[] = [
  { name: '餐饮', icon: '🍜', color: '#F76808', children: ['早餐', '午餐', '晚餐', '零食', '饮料'] },
  { name: '交通', icon: '🚌', color: '#3B6CF6', children: ['公交地铁', '打车', '加油', '停车'] },
  { name: '购物', icon: '🛍️', color: '#E93D82' },
  { name: '日用', icon: '🧴', color: '#12A594' },
  { name: '居家', icon: '🏠', color: '#8E4EC6', children: ['房租', '水电燃气', '物业'] },
  { name: '通讯', icon: '📱', color: '#3B6CF6' },
  { name: '娱乐', icon: '🎮', color: '#8E4EC6' },
  { name: '医疗', icon: '💊', color: '#E5484D' },
  { name: '学习', icon: '📚', color: '#FFB224' },
  { name: '人情礼物', icon: '🎁', color: '#E93D82' },
  { name: '转账与往来', icon: '💸', color: '#6B7280', children: ['还款', '人情往来', '红包', '其他往来'] },
  { name: '其他', icon: '📦', color: '#6B7280' },
];

export const DEFAULT_INCOME_CATEGORIES: DefaultCategorySeed[] = [
  { name: '工资', icon: '💰', color: '#30A46C' },
  { name: '奖金', icon: '🧧', color: '#E5484D' },
  { name: '兼职', icon: '💼', color: '#3B6CF6' },
  { name: '理财收益', icon: '📈', color: '#30A46C' },
  { name: '红包', icon: '🧧', color: '#E93D82' },
  { name: '退款', icon: '↩️', color: '#12A594' },
  { name: '其他收入', icon: '✨', color: '#6B7280' },
];
```

- [ ] **Step 2: 写分类树测试**

`__tests__/tree.test.ts`：
```ts
import { buildCategoryTree } from '../src/features/categories/tree';
import type { Category } from '../src/db/types';

function cat(id: string, parentId: string | null, sortOrder: number): Category {
  return {
    id, name: id, kind: 'expense', parentId, icon: '🍜', color: '#000000', sortOrder,
    archived: false, isSystem: false, createdAt: '2026-12-25T00:00:00', updatedAt: '2026-12-25T00:00:00',
  };
}

describe('buildCategoryTree', () => {
  it('按 sortOrder 组装两级分类树', () => {
    const tree = buildCategoryTree([cat('child2', 'food', 2), cat('drink', null, 2), cat('child1', 'food', 1), cat('food', null, 1)]);
    expect(tree.map((n) => n.id)).toEqual(['food', 'drink']);
    expect(tree[0].children.map((c) => c.id)).toEqual(['child1', 'child2']);
    expect(tree[1].children).toEqual([]);
  });
});
```

- [ ] **Step 3: 写分类仓库与种子测试**

`__tests__/categories-repo.test.ts`：
```ts
import {
  createCategory, getCategory, listCategories, setCategoryArchived, updateCategory,
} from '../src/db/repositories/categories';
import { createTestDb } from './helpers/testDb';

describe('categories 仓库', () => {
  it('创建一级与二级分类并校验上级', async () => {
    const { db } = await createTestDb();
    const food = createCategory(db, { name: '餐饮', kind: 'expense', icon: '🍜', color: '#F76808' });
    const lunch = createCategory(db, { name: '午餐', kind: 'expense', parentId: food.id });
    expect(lunch.parentId).toBe(food.id);
    expect(() => createCategory(db, { name: '错误跨类', kind: 'income', parentId: food.id })).toThrow('上级分类的类型必须相同');
    expect(() => createCategory(db, { name: '三级', kind: 'expense', parentId: lunch.id })).toThrow('只能选择一级分类作为上级');
    expect(() => createCategory(db, { name: '', kind: 'expense' })).toThrow('请输入分类名称');
    expect(() => createCategory(db, { name: '无上级', kind: 'expense', parentId: 'missing' })).toThrow('上级分类不存在');
  });

  it('更新、归档与按类型过滤', async () => {
    const { db } = await createTestDb();
    const food = createCategory(db, { name: '餐饮', kind: 'expense' });
    const salary = createCategory(db, { name: '工资', kind: 'income' });
    updateCategory(db, food.id, { name: '吃饭', kind: 'expense' });
    expect(getCategory(db, food.id)?.name).toBe('吃饭');
    setCategoryArchived(db, salary.id, true);
    expect(getCategory(db, salary.id)?.archived).toBe(true);
    expect(listCategories(db, 'expense').map((c) => c.id)).toEqual([food.id]);
    expect(listCategories(db, 'income')).toHaveLength(1);
  });

  it('有子分类的分类不能改为二级分类，也不能把自己设为上级', async () => {
    const { db } = await createTestDb();
    const food = createCategory(db, { name: '餐饮', kind: 'expense' });
    createCategory(db, { name: '午餐', kind: 'expense', parentId: food.id });
    const other = createCategory(db, { name: '其他', kind: 'expense' });
    expect(() => updateCategory(db, food.id, { name: '餐饮', kind: 'expense', parentId: other.id })).toThrow('有子分类的分类不能改为二级分类');
    expect(() => updateCategory(db, other.id, { name: '其他', kind: 'expense', parentId: other.id })).toThrow('不能选择自己作为上级分类');
  });
});
```

`__tests__/seed.test.ts`：
```ts
import { ensureSeeded } from '../src/db/seed';
import { listAccounts } from '../src/db/repositories/accounts';
import { listCategories } from '../src/db/repositories/categories';
import { buildCategoryTree } from '../src/features/categories/tree';
import { createTestDb } from './helpers/testDb';

describe('ensureSeeded', () => {
  it('首次写入默认账户与分类，第二次不重复写入', async () => {
    const { db } = await createTestDb();
    expect(ensureSeeded(db)).toBe(true);
    expect(listAccounts(db).map((a) => a.name)).toEqual(['现金', '微信零钱', '支付宝余额', '银行卡', '信用卡']);
    const expense = listCategories(db, 'expense');
    const income = listCategories(db, 'income');
    expect(expense).toHaveLength(28); // 12 个一级 + 16 个二级
    expect(income).toHaveLength(7);
    expect(expense.every((c) => c.isSystem)).toBe(true);
    const food = buildCategoryTree(expense).find((n) => n.name === '餐饮');
    expect(food?.children.map((c) => c.name)).toEqual(['早餐', '午餐', '晚餐', '零食', '饮料']);
    expect(ensureSeeded(db)).toBe(false);
    expect(listAccounts(db)).toHaveLength(5);
  });
});
```

- [ ] **Step 4: 运行确认失败**

Run: `npx jest __tests__/categories-repo.test.ts __tests__/tree.test.ts __tests__/seed.test.ts`
Expected: FAIL，模块不存在

- [ ] **Step 5: 实现分类树、分类仓库、种子**

`src/features/categories/tree.ts`：
```ts
import type { Category } from '../../db/types';

export type CategoryNode = Category & { children: Category[] };

export function buildCategoryTree(items: Category[]): CategoryNode[] {
  const bySort = (a: Category, b: Category) => a.sortOrder - b.sortOrder;
  return items
    .filter((c) => c.parentId === null)
    .sort(bySort)
    .map((top) => ({ ...top, children: items.filter((c) => c.parentId === top.id).sort(bySort) }));
}
```

`src/db/repositories/categories.ts`：
```ts
import { and, asc, eq, sql } from 'drizzle-orm';
import { categories } from '../schema';
import type { AppDb, Category, CategoryInput, CategoryKind } from '../types';
import { newId } from '../../lib/id';
import { toLocalIso } from '../../lib/date';
import { validateCategoryDraft } from '../../features/categories/validation';

export function listCategories(db: AppDb, kind?: CategoryKind): Category[] {
  const rows = db.select().from(categories).orderBy(asc(categories.kind), asc(categories.sortOrder), asc(categories.createdAt)).all() as Category[];
  return kind ? rows.filter((c) => c.kind === kind) : rows;
}

export function getCategory(db: AppDb, id: string): Category | null {
  return (db.select().from(categories).where(eq(categories.id, id)).get() as Category | undefined) ?? null;
}

function validateParent(db: AppDb, kind: CategoryKind, parentId: string | null, selfId?: string): void {
  if (!parentId) return;
  if (selfId && parentId === selfId) throw new Error('不能选择自己作为上级分类');
  const parent = getCategory(db, parentId);
  if (!parent) throw new Error('上级分类不存在');
  if (parent.kind !== kind) throw new Error('上级分类的类型必须相同');
  if (parent.parentId !== null) throw new Error('只能选择一级分类作为上级');
}

export function createCategory(db: AppDb, input: CategoryInput): Category {
  const parentId = input.parentId ?? null;
  const errors = validateCategoryDraft({ name: input.name, kind: input.kind, parentId });
  if (Object.keys(errors).length > 0) throw new Error(errors.name ?? errors.parentId ?? '分类信息不正确');
  validateParent(db, input.kind, parentId);
  const siblingMax = db
    .select({ max: sql<number>`coalesce(max(${categories.sortOrder}), 0)` })
    .from(categories)
    .where(and(eq(categories.kind, input.kind), parentId ? eq(categories.parentId, parentId) : sql`${categories.parentId} is null`))
    .get();
  const now = toLocalIso(new Date());
  const row: Category = {
    id: newId(), name: input.name.trim(), kind: input.kind, parentId,
    icon: input.icon ?? '📦', color: input.color ?? '#6B7280',
    sortOrder: (siblingMax?.max ?? 0) + 1, archived: false, isSystem: false, createdAt: now, updatedAt: now,
  };
  db.insert(categories).values(row).run();
  return row;
}

export function updateCategory(db: AppDb, id: string, input: CategoryInput): void {
  const existing = getCategory(db, id);
  if (!existing) throw new Error('分类不存在');
  const parentId = input.parentId ?? null;
  const errors = validateCategoryDraft({ name: input.name, kind: input.kind, parentId });
  if (Object.keys(errors).length > 0) throw new Error(errors.name ?? errors.parentId ?? '分类信息不正确');
  validateParent(db, input.kind, parentId, id);
  if (parentId) {
    const childRow = db.select({ count: sql<number>`count(*)` }).from(categories).where(eq(categories.parentId, id)).get();
    if ((childRow?.count ?? 0) > 0) throw new Error('有子分类的分类不能改为二级分类');
  }
  db.update(categories)
    .set({ name: input.name.trim(), kind: input.kind, parentId, icon: input.icon ?? existing.icon, color: input.color ?? existing.color, updatedAt: toLocalIso(new Date()) })
    .where(eq(categories.id, id))
    .run();
}

export function setCategoryArchived(db: AppDb, id: string, archived: boolean): void {
  db.update(categories).set({ archived, updatedAt: toLocalIso(new Date()) }).where(eq(categories.id, id)).run();
}
```

`src/db/seed.ts`：
```ts
import { sql } from 'drizzle-orm';
import { accounts, categories } from './schema';
import { DEFAULT_ACCOUNTS, DEFAULT_EXPENSE_CATEGORIES, DEFAULT_INCOME_CATEGORIES, type DefaultCategorySeed } from './defaultData';
import type { AppDb, CategoryKind } from './types';
import { newId } from '../lib/id';
import { toLocalIso } from '../lib/date';

export function ensureSeeded(db: AppDb): boolean {
  const existing = db.select({ count: sql<number>`count(*)` }).from(accounts).get();
  if ((existing?.count ?? 0) > 0) return false;
  const now = toLocalIso(new Date());
  db.transaction((tx) => {
    DEFAULT_ACCOUNTS.forEach((a, i) => {
      tx.insert(accounts).values({
        id: newId(), name: a.name, type: a.type, initialBalance: 0, icon: a.icon, color: a.color,
        sortOrder: i + 1, archived: false, createdAt: now, updatedAt: now,
      }).run();
    });
    const insertTree = (seeds: DefaultCategorySeed[], kind: CategoryKind) => {
      seeds.forEach((seed, i) => {
        const parentId = newId();
        tx.insert(categories).values({
          id: parentId, name: seed.name, kind, parentId: null, icon: seed.icon, color: seed.color,
          sortOrder: i + 1, archived: false, isSystem: true, createdAt: now, updatedAt: now,
        }).run();
        (seed.children ?? []).forEach((childName, j) => {
          tx.insert(categories).values({
            id: newId(), name: childName, kind, parentId, icon: seed.icon, color: seed.color,
            sortOrder: j + 1, archived: false, isSystem: true, createdAt: now, updatedAt: now,
          }).run();
        });
      });
    };
    insertTree(DEFAULT_EXPENSE_CATEGORIES, 'expense');
    insertTree(DEFAULT_INCOME_CATEGORIES, 'income');
  });
  return true;
}
```

- [ ] **Step 6: 运行确认通过并提交**

Run: `npx jest __tests__/categories-repo.test.ts __tests__/tree.test.ts __tests__/seed.test.ts && npm run typecheck`
Expected: PASS

```bash
git add -A && git commit -m "feat: 添加分类仓库、分类树与默认账户分类种子"
```

---

### Task 7: 流水仓库、月度汇总与按日分组

**Files:**
- Create: `src/db/repositories/transactions.ts`、`src/features/transactions/groupByDay.ts`
- Create: `__tests__/transactions-repo.test.ts`、`__tests__/group-by-day.test.ts`

**Interfaces:**
- Consumes: `AppDb`、`Transaction`、`TransactionInput`、`TransactionListItem`、`monthRange`
- Produces:
  - `createTransaction(db, input): Transaction`、`getTransaction(db, id): Transaction | null`、`updateTransaction(db, id, input): void`、`deleteTransaction(db, id): void`
  - `listTransactionsByRange(db, startIso, endIso): TransactionListItem[]`（`occurred_at >= start AND occurred_at < end`，按 `occurred_at` 降序、`created_at` 降序；左连接分类，内连接转出账户，左连接转入账户）
  - `getMonthSummary(db, monthKey): { income: number; expense: number; balance: number }`（转账不计入收支；balance = income − expense）
  - `interface DayGroup { day: string; income: number; expense: number; items: TransactionListItem[] }`
  - `groupTransactionsByDay(items: TransactionListItem[]): DayGroup[]`（输入已按时间降序时就近分组，保持原顺序；转账不计入当日收支）

- [ ] **Step 1: 写按日分组测试**

`__tests__/group-by-day.test.ts`：
```ts
import { groupTransactionsByDay } from '../src/features/transactions/groupByDay';
import type { TransactionListItem } from '../src/db/types';

function item(id: string, type: TransactionListItem['type'], amount: number, occurredAt: string): TransactionListItem {
  return {
    id, type, amount, categoryId: null, accountId: 'a1', toAccountId: null, occurredAt, note: null, merchant: null,
    source: 'manual', externalId: null, status: 'normal', relatedId: null,
    createdAt: occurredAt, updatedAt: occurredAt, categoryName: null, categoryIcon: null, categoryColor: null,
    accountName: '现金', toAccountName: null,
  };
}

describe('groupTransactionsByDay', () => {
  it('按天分组并累计当日收支，转账不计入', () => {
    const groups = groupTransactionsByDay([
      item('t1', 'expense', 2500, '2026-12-25T12:00:00'),
      item('t2', 'income', 10000, '2026-12-25T09:00:00'),
      item('t3', 'transfer', 5000, '2026-12-25T08:00:00'),
      item('t4', 'expense', 800, '2026-12-24T20:00:00'),
    ]);
    expect(groups.map((g) => g.day)).toEqual(['2026-12-25', '2026-12-24']);
    expect(groups[0].income).toBe(10000);
    expect(groups[0].expense).toBe(2500);
    expect(groups[0].items.map((i) => i.id)).toEqual(['t1', 't2', 't3']);
    expect(groups[1].expense).toBe(800);
    expect(groups[1].income).toBe(0);
  });

  it('空列表返回空数组', () => {
    expect(groupTransactionsByDay([])).toEqual([]);
  });
});
```

- [ ] **Step 2: 写流水仓库测试**

`__tests__/transactions-repo.test.ts`：
```ts
import {
  createTransaction, deleteTransaction, getMonthSummary, getTransaction, listTransactionsByRange, updateTransaction,
} from '../src/db/repositories/transactions';
import { createAccount } from '../src/db/repositories/accounts';
import { createCategory } from '../src/db/repositories/categories';
import { createTestDb } from './helpers/testDb';

async function setup() {
  const { db } = await createTestDb();
  const cash = createAccount(db, { name: '现金', type: 'cash', initialBalance: 0 });
  const card = createAccount(db, { name: '银行卡', type: 'debit', initialBalance: 0 });
  const food = createCategory(db, { name: '餐饮', kind: 'expense', icon: '🍜', color: '#F76808' });
  const salary = createCategory(db, { name: '工资', kind: 'income', icon: '💰', color: '#30A46C' });
  return { db, cash, card, food, salary };
}

describe('transactions 仓库', () => {
  it('增删改查一笔支出', async () => {
    const { db, cash, food } = await setup();
    const tx = createTransaction(db, { type: 'expense', amount: 2500, categoryId: food.id, accountId: cash.id, toAccountId: null, occurredAt: '2026-12-25T12:00:00', note: '午饭' });
    expect(tx.source).toBe('manual');
    expect(tx.status).toBe('normal');
    expect(getTransaction(db, tx.id)?.note).toBe('午饭');
    updateTransaction(db, tx.id, { type: 'expense', amount: 2800, categoryId: food.id, accountId: cash.id, toAccountId: null, occurredAt: '2026-12-25T12:30:00', note: null });
    const updated = getTransaction(db, tx.id);
    expect(updated?.amount).toBe(2800);
    expect(updated?.note).toBeNull();
    deleteTransaction(db, tx.id);
    expect(getTransaction(db, tx.id)).toBeNull();
  });

  it('拒绝非法输入', async () => {
    const { db, cash, card, food } = await setup();
    expect(() => createTransaction(db, { type: 'expense', amount: 0, categoryId: food.id, accountId: cash.id, toAccountId: null, occurredAt: '2026-12-25T12:00:00' })).toThrow('金额必须大于 0');
    expect(() => createTransaction(db, { type: 'expense', amount: 100, categoryId: null, accountId: cash.id, toAccountId: null, occurredAt: '2026-12-25T12:00:00' })).toThrow('请选择分类');
    expect(() => createTransaction(db, { type: 'transfer', amount: 100, categoryId: null, accountId: cash.id, toAccountId: cash.id, occurredAt: '2026-12-25T12:00:00' })).toThrow('转出和转入账户不能相同');
    expect(() => createTransaction(db, { type: 'transfer', amount: 100, categoryId: null, accountId: cash.id, toAccountId: null, occurredAt: '2026-12-25T12:00:00' })).toThrow('请选择转入账户');
  });

  it('按范围查询并附带分类、账户、对方账户信息', async () => {
    const { db, cash, card, food } = await setup();
    const inRange = createTransaction(db, { type: 'expense', amount: 2500, categoryId: food.id, accountId: cash.id, toAccountId: null, occurredAt: '2026-12-25T12:00:00' });
    createTransaction(db, { type: 'transfer', amount: 5000, categoryId: null, accountId: cash.id, toAccountId: card.id, occurredAt: '2026-12-25T13:00:00' });
    createTransaction(db, { type: 'expense', amount: 900, categoryId: food.id, accountId: cash.id, toAccountId: null, occurredAt: '2027-01-01T00:00:00' });
    const items = listTransactionsByRange(db, '2026-12-01T00:00:00', '2027-01-01T00:00:00');
    expect(items).toHaveLength(2);
    const transfer = items[0];
    expect(transfer.type).toBe('transfer');
    expect(transfer.categoryName).toBeNull();
    expect(transfer.toAccountName).toBe('银行卡');
    const expense = items.find((i) => i.id === inRange.id);
    expect(expense?.categoryName).toBe('餐饮');
    expect(expense?.categoryIcon).toBe('🍜');
    expect(expense?.accountName).toBe('现金');
    expect(expense?.toAccountName).toBeNull();
  });

  it('月度汇总排除转账', async () => {
    const { db, cash, card, food, salary } = await setup();
    createTransaction(db, { type: 'expense', amount: 2500, categoryId: food.id, accountId: cash.id, toAccountId: null, occurredAt: '2026-12-25T12:00:00' });
    createTransaction(db, { type: 'income', amount: 100000, categoryId: salary.id, accountId: card.id, toAccountId: null, occurredAt: '2026-12-10T09:00:00' });
    createTransaction(db, { type: 'transfer', amount: 5000, categoryId: null, accountId: cash.id, toAccountId: card.id, occurredAt: '2026-12-26T10:00:00' });
    createTransaction(db, { type: 'expense', amount: 999, categoryId: food.id, accountId: cash.id, toAccountId: null, occurredAt: '2027-01-02T10:00:00' });
    expect(getMonthSummary(db, '2026-12')).toEqual({ income: 100000, expense: 2500, balance: 97500 });
    expect(getMonthSummary(db, '2026-11')).toEqual({ income: 0, expense: 0, balance: 0 });
  });
});
```

- [ ] **Step 3: 运行确认失败**

Run: `npx jest __tests__/transactions-repo.test.ts __tests__/group-by-day.test.ts`
Expected: FAIL，模块不存在

- [ ] **Step 4: 实现 groupByDay 与流水仓库**

`src/features/transactions/groupByDay.ts`：
```ts
import type { TransactionListItem } from '../../db/types';
import { dayKeyOf } from '../../lib/date';

export interface DayGroup {
  day: string;
  income: number;
  expense: number;
  items: TransactionListItem[];
}

/** 把已按时间降序排列的流水按天分组，并累计每日收入与支出（转账不计入）。 */
export function groupTransactionsByDay(items: TransactionListItem[]): DayGroup[] {
  const groups: DayGroup[] = [];
  for (const item of items) {
    const day = dayKeyOf(item.occurredAt);
    let group = groups[groups.length - 1];
    if (!group || group.day !== day) {
      group = { day, income: 0, expense: 0, items: [] };
      groups.push(group);
    }
    group.items.push(item);
    if (item.type === 'income') group.income += item.amount;
    else if (item.type === 'expense') group.expense += item.amount;
  }
  return groups;
}
```

`src/db/repositories/transactions.ts`：
```ts
import { and, desc, eq, gte, lt, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import { accounts, categories, transactions } from '../schema';
import type { AppDb, Transaction, TransactionInput, TransactionListItem } from '../types';
import { newId } from '../../lib/id';
import { monthRange, toLocalIso } from '../../lib/date';

const toAccounts = alias(accounts, 'to_accounts');

function assertValidInput(input: TransactionInput): void {
  if (!Number.isSafeInteger(input.amount) || input.amount <= 0) throw new Error('金额必须大于 0');
  if (!input.occurredAt) throw new Error('缺少发生时间');
  if (input.type === 'transfer') {
    if (!input.toAccountId) throw new Error('请选择转入账户');
    if (input.toAccountId === input.accountId) throw new Error('转出和转入账户不能相同');
  } else if (!input.categoryId) {
    throw new Error('请选择分类');
  }
}

export function createTransaction(db: AppDb, input: TransactionInput): Transaction {
  assertValidInput(input);
  const now = toLocalIso(new Date());
  const row: Transaction = {
    id: newId(), type: input.type, amount: input.amount,
    categoryId: input.type === 'transfer' ? null : input.categoryId,
    accountId: input.accountId,
    toAccountId: input.type === 'transfer' ? input.toAccountId : null,
    occurredAt: input.occurredAt, note: input.note ?? null, merchant: null,
    source: 'manual', externalId: null, status: 'normal', relatedId: null,
    createdAt: now, updatedAt: now,
  };
  db.insert(transactions).values(row).run();
  return row;
}

export function getTransaction(db: AppDb, id: string): Transaction | null {
  return (db.select().from(transactions).where(eq(transactions.id, id)).get() as Transaction | undefined) ?? null;
}

export function updateTransaction(db: AppDb, id: string, input: TransactionInput): void {
  assertValidInput(input);
  db.update(transactions)
    .set({
      type: input.type, amount: input.amount,
      categoryId: input.type === 'transfer' ? null : input.categoryId,
      accountId: input.accountId,
      toAccountId: input.type === 'transfer' ? input.toAccountId : null,
      occurredAt: input.occurredAt, note: input.note ?? null,
      updatedAt: toLocalIso(new Date()),
    })
    .where(eq(transactions.id, id))
    .run();
}

export function deleteTransaction(db: AppDb, id: string): void {
  db.delete(transactions).where(eq(transactions.id, id)).run();
}

export function listTransactionsByRange(db: AppDb, startIso: string, endIso: string): TransactionListItem[] {
  return db
    .select({
      id: transactions.id, type: transactions.type, amount: transactions.amount, categoryId: transactions.categoryId,
      accountId: transactions.accountId, toAccountId: transactions.toAccountId, occurredAt: transactions.occurredAt,
      note: transactions.note, merchant: transactions.merchant, source: transactions.source, externalId: transactions.externalId,
      status: transactions.status, relatedId: transactions.relatedId, createdAt: transactions.createdAt, updatedAt: transactions.updatedAt,
      categoryName: categories.name, categoryIcon: categories.icon, categoryColor: categories.color,
      accountName: accounts.name, toAccountName: toAccounts.name,
    })
    .from(transactions)
    .leftJoin(categories, eq(transactions.categoryId, categories.id))
    .innerJoin(accounts, eq(transactions.accountId, accounts.id))
    .leftJoin(toAccounts, eq(transactions.toAccountId, toAccounts.id))
    .where(and(gte(transactions.occurredAt, startIso), lt(transactions.occurredAt, endIso)))
    .orderBy(desc(transactions.occurredAt), desc(transactions.createdAt))
    .all() as TransactionListItem[];
}

export function getMonthSummary(db: AppDb, monthKey: string): { income: number; expense: number; balance: number } {
  const { startIso, endIso } = monthRange(monthKey);
  const row = db
    .select({
      income: sql<number>`coalesce(sum(case when ${transactions.type} = 'income' then ${transactions.amount} else 0 end), 0)`,
      expense: sql<number>`coalesce(sum(case when ${transactions.type} = 'expense' then ${transactions.amount} else 0 end), 0)`,
    })
    .from(transactions)
    .where(and(gte(transactions.occurredAt, startIso), lt(transactions.occurredAt, endIso)))
    .get();
  const income = row?.income ?? 0;
  const expense = row?.expense ?? 0;
  return { income, expense, balance: income - expense };
}
```

- [ ] **Step 5: 运行确认通过并提交**

Run: `npx jest __tests__/transactions-repo.test.ts __tests__/group-by-day.test.ts && npm run typecheck`
Expected: PASS

```bash
git add -A && git commit -m "feat: 添加流水仓库、月度汇总与按日分组"
```

---

### Task 8: 设计 token 与共享组件

**Files:**
- Create: `src/theme/tokens.ts`
- Create: `src/components/AmountText.tsx`、`CategoryIcon.tsx`、`NumericKeypad.tsx`、`SegmentedControl.tsx`、`EmptyState.tsx`、`CalendarPicker.tsx`
- Create: `__tests__/components.test.tsx`

**Interfaces:**
- Produces: `colors`、`spacing`、`radius` token 对象；`AmountText({ cents, signed?, color?, style? })`；`CategoryIcon({ icon, color, size? })`；`NumericKeypad({ onKey })`；`SegmentedControl<T>({ options, value, onChange })`；`EmptyState({ icon, title, hint? })`；`CalendarPicker({ visible, dayKey, onSelect, onClose })`

- [ ] **Step 1: 写 tokens**

`src/theme/tokens.ts`：
```ts
export const colors = {
  bg: '#F6F7F9',
  card: '#FFFFFF',
  primary: '#3B6CF6',
  primarySoft: '#E8EEFE',
  expense: '#E5484D',
  income: '#30A46C',
  transfer: '#6B7280',
  text: '#1A1D21',
  textSecondary: '#6B7280',
  border: '#E5E7EB',
  danger: '#E5484D',
};

export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 };
export const radius = { sm: 8, md: 12, lg: 16, full: 999 };
```

- [ ] **Step 2: 写组件**

`src/components/AmountText.tsx`：
```tsx
import { Text, type StyleProp, type TextStyle } from 'react-native';
import { formatYuan } from '@/lib/money';

export function AmountText({ cents, signed = false, color, style }: { cents: number; signed?: boolean; color?: string; style?: StyleProp<TextStyle> }) {
  const sign = signed && cents > 0 ? '+' : '';
  return <Text style={[{ fontVariant: ['tabular-nums'], color }, style]}>{sign}{formatYuan(cents)}</Text>;
}
```

`src/components/CategoryIcon.tsx`：
```tsx
import { Text, View } from 'react-native';

export function CategoryIcon({ icon, color, size = 40 }: { icon: string; color: string; size?: number }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: `${color}22`, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ fontSize: size * 0.5 }}>{icon}</Text>
    </View>
  );
}
```

`src/components/NumericKeypad.tsx`：
```tsx
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { KeypadKey } from '@/features/transactions/keypad';
import { colors } from '@/theme/tokens';

const KEYS: KeypadKey[] = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'backspace'];

export function NumericKeypad({ onKey }: { onKey: (key: KeypadKey) => void }) {
  return (
    <View style={styles.grid}>
      {KEYS.map((key) => (
        <Pressable
          key={key}
          accessibilityRole="button"
          accessibilityLabel={key === 'backspace' ? '删除' : key}
          style={styles.key}
          onPress={() => onKey(key)}
        >
          <Text style={styles.keyText}>{key === 'backspace' ? '⌫' : key}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', backgroundColor: colors.card },
  key: { width: '33.333%', height: 56, alignItems: 'center', justifyContent: 'center', borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  keyText: { fontSize: 22, color: colors.text },
});
```

`src/components/SegmentedControl.tsx`：
```tsx
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, radius, spacing } from '@/theme/tokens';

export function SegmentedControl<T extends string>({ options, value, onChange }: { options: { value: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <View style={styles.wrap}>
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <Pressable key={opt.value} accessibilityRole="button" accessibilityState={{ selected: active }} style={[styles.item, active && styles.active]} onPress={() => onChange(opt.value)}>
            <Text style={[styles.label, active && styles.activeLabel]}>{opt.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', backgroundColor: colors.card, borderRadius: radius.full, padding: spacing.xs, gap: spacing.xs },
  item: { flex: 1, paddingVertical: spacing.sm, alignItems: 'center', borderRadius: radius.full },
  active: { backgroundColor: colors.primary },
  label: { fontSize: 15, color: colors.textSecondary },
  activeLabel: { color: '#FFFFFF', fontWeight: '600' },
});
```

`src/components/EmptyState.tsx`：
```tsx
import { StyleSheet, Text, View } from 'react-native';
import { colors, spacing } from '@/theme/tokens';

export function EmptyState({ icon, title, hint }: { icon: string; title: string; hint?: string }) {
  return (
    <View style={styles.wrap}>
      <Text style={styles.icon}>{icon}</Text>
      <Text style={styles.title}>{title}</Text>
      {hint ? <Text style={styles.hint}>{hint}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', paddingVertical: spacing.xl * 2, gap: spacing.sm },
  icon: { fontSize: 44 },
  title: { fontSize: 16, color: colors.text, fontWeight: '600' },
  hint: { fontSize: 13, color: colors.textSecondary },
});
```

`src/components/CalendarPicker.tsx`：
```tsx
import { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { monthMatrix, shiftCalendarMonth, WEEKDAY_HEADERS } from '@/lib/calendar';
import { dayKeyFromParts } from '@/lib/date';
import { colors, radius, spacing } from '@/theme/tokens';

export function CalendarPicker({ visible, dayKey, onSelect, onClose }: { visible: boolean; dayKey: string; onSelect: (dayKey: string) => void; onClose: () => void }) {
  const [view, setView] = useState(() => {
    const [year, month] = dayKey.split('-').map(Number);
    return { year, month };
  });
  const weeks = monthMatrix(view.year, view.month);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={styles.card} onPress={() => {}}>
          <View style={styles.header}>
            <Pressable accessibilityRole="button" accessibilityLabel="上个月" hitSlop={12} onPress={() => setView((v) => shiftCalendarMonth(v.year, v.month, -1))}>
              <Text style={styles.arrow}>‹</Text>
            </Pressable>
            <Text style={styles.title}>{view.year}年{view.month}月</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="下个月" hitSlop={12} onPress={() => setView((v) => shiftCalendarMonth(v.year, v.month, 1))}>
              <Text style={styles.arrow}>›</Text>
            </Pressable>
          </View>
          <View style={styles.weekRow}>
            {WEEKDAY_HEADERS.map((w) => <Text key={w} style={styles.weekday}>{w}</Text>)}
          </View>
          {weeks.map((week, wi) => (
            <View key={wi} style={styles.weekRow}>
              {week.map((day, di) => {
                if (day === null) return <View key={di} style={styles.cell} />;
                const key = dayKeyFromParts(view.year, view.month, day);
                const selected = key === dayKey;
                return (
                  <Pressable key={di} style={styles.cell} onPress={() => { onSelect(key); onClose(); }}>
                    <View style={[styles.dayCircle, selected && styles.dayCircleActive]}>
                      <Text style={[styles.dayText, selected && styles.dayTextActive]}>{day}</Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          ))}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', alignItems: 'center', justifyContent: 'center', padding: spacing.xl },
  card: { width: '100%', maxWidth: 360, backgroundColor: colors.card, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.sm },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: spacing.xs },
  arrow: { fontSize: 24, color: colors.text, paddingHorizontal: spacing.md },
  title: { fontSize: 16, fontWeight: '600', color: colors.text },
  weekRow: { flexDirection: 'row' },
  weekday: { width: '14.285%', textAlign: 'center', fontSize: 12, color: colors.textSecondary, paddingVertical: spacing.xs },
  cell: { width: '14.285%', alignItems: 'center', paddingVertical: spacing.xs },
  dayCircle: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  dayCircleActive: { backgroundColor: colors.primary },
  dayText: { fontSize: 15, color: colors.text },
  dayTextActive: { color: '#FFFFFF', fontWeight: '600' },
});
```

- [ ] **Step 3: 写组件测试**

`__tests__/components.test.tsx`：
```tsx
import { fireEvent, render, screen } from '@testing-library/react-native';
import { AmountText } from '../src/components/AmountText';
import { EmptyState } from '../src/components/EmptyState';
import { NumericKeypad } from '../src/components/NumericKeypad';

describe('共享组件', () => {
  it('AmountText 显示带符号金额', async () => {
    await render(<AmountText cents={2500} signed />);
    expect(screen.getByText('+¥25.00')).toBeTruthy();
  });

  it('AmountText 负数显示负号', async () => {
    await render(<AmountText cents={-123456} />);
    expect(screen.getByText('-¥1,234.56')).toBeTruthy();
  });

  it('EmptyState 显示标题与提示', async () => {
    await render(<EmptyState icon="📒" title="还没有账单" hint="点击右下角 + 记第一笔" />);
    expect(screen.getByText('还没有账单')).toBeTruthy();
    expect(screen.getByText('点击右下角 + 记第一笔')).toBeTruthy();
  });

  it('NumericKeypad 按下按键回调对应值', async () => {
    const onKey = jest.fn();
    await render(<NumericKeypad onKey={onKey} />);
    await fireEvent.press(screen.getByLabelText('7'));
    await fireEvent.press(screen.getByLabelText('删除'));
    expect(onKey).toHaveBeenNthCalledWith(1, '7');
    expect(onKey).toHaveBeenNthCalledWith(2, 'backspace');
  });
});
```

- [ ] **Step 4: 运行并提交**

Run: `npx jest __tests__/components.test.tsx && npm run typecheck && npm test`
Expected: 全部通过

```bash
git add -A && git commit -m "feat: 添加设计 token 与共享组件"
```

---

### Task 9: 应用外壳、数据库启动门禁、账单首页

**Files:**
- Create: `src/db/client.ts`、`src/db/DbProvider.tsx`、`src/stores/ledger.ts`、`src/components/TransactionRow.tsx`
- Modify: `src/app/_layout.tsx`
- Create: `src/app/(tabs)/_layout.tsx`、`src/app/(tabs)/index.tsx`、`src/app/(tabs)/mine.tsx`
- Delete: `src/app/index.tsx`、`__tests__/home.test.tsx`

**Interfaces:**
- Consumes: `db` 单例、`DbProvider`/`useDb`、`useLedgerStore`、`listTransactionsByRange`、`getMonthSummary`、`groupTransactionsByDay`、`formatDayTitle`、`formatMonthTitle`、`monthKeyOf`、`monthRange`、`shiftMonth`、`toLocalIso`、`AmountText`、`CategoryIcon`、`EmptyState`
- Produces: 路由 `/`（账单首页）、`/mine`；根布局完成迁移 + 种子后才渲染 Stack

- [ ] **Step 1: 写数据库客户端与 Provider**

`src/db/client.ts`：
```ts
import { openDatabaseSync } from 'expo-sqlite';
import { drizzle } from 'drizzle-orm/expo-sqlite';
import * as schema from './schema';

export const expoDb = openDatabaseSync('jishib.db');
export const db = drizzle(expoDb, { schema });
```

`src/db/DbProvider.tsx`：
```tsx
import { createContext, useContext, type ReactNode } from 'react';
import type { AppDb } from './types';

const DbContext = createContext<AppDb | null>(null);

export function DbProvider({ db, children }: { db: AppDb; children: ReactNode }) {
  return <DbContext.Provider value={db}>{children}</DbContext.Provider>;
}

export function useDb(): AppDb {
  const db = useContext(DbContext);
  if (!db) throw new Error('useDb 必须在 DbProvider 内使用');
  return db;
}
```

`src/stores/ledger.ts`：
```ts
import { create } from 'zustand';

interface LedgerState {
  revision: number;
  bumpRevision: () => void;
}

export const useLedgerStore = create<LedgerState>((set) => ({
  revision: 0,
  bumpRevision: () => set((s) => ({ revision: s.revision + 1 })),
}));
```

- [ ] **Step 2: 写根布局（迁移 + 种子门禁）**

`src/app/_layout.tsx`：
```tsx
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { Stack } from 'expo-router';
import { useMigrations } from 'drizzle-orm/expo-sqlite/migrator';
import migrations from '../../drizzle/migrations';
import { db } from '@/db/client';
import { DbProvider } from '@/db/DbProvider';
import { ensureSeeded } from '@/db/seed';
import { colors } from '@/theme/tokens';

export default function RootLayout() {
  const { success, error } = useMigrations(db, migrations);
  const [seeded, setSeeded] = useState(false);
  const [seedError, setSeedError] = useState<Error | null>(null);

  useEffect(() => {
    if (!success) return;
    try {
      ensureSeeded(db);
      setSeeded(true);
    } catch (e) {
      setSeedError(e as Error);
    }
  }, [success]);

  const failure = error ?? seedError;
  if (failure) {
    return (
      <View style={styles.center}>
        <Text style={styles.error}>数据库初始化失败：{failure.message}</Text>
      </View>
    );
  }
  if (!success || !seeded) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  return (
    <DbProvider db={db}>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="entry" options={{ presentation: 'fullScreenModal' }} />
        <Stack.Screen name="accounts" options={{ presentation: 'modal', headerShown: true, title: '账户管理' }} />
        <Stack.Screen name="account-edit" options={{ presentation: 'modal', headerShown: true, title: '编辑账户' }} />
        <Stack.Screen name="categories" options={{ presentation: 'modal', headerShown: true, title: '分类管理' }} />
        <Stack.Screen name="category-edit" options={{ presentation: 'modal', headerShown: true, title: '编辑分类' }} />
      </Stack>
    </DbProvider>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg, padding: 24 },
  error: { fontSize: 14, color: colors.danger, textAlign: 'center' },
});
```

- [ ] **Step 3: 写底部 Tab 布局与我的页**

`src/app/(tabs)/_layout.tsx`：
```tsx
import { Tabs } from 'expo-router';
import { Text } from 'react-native';
import { colors } from '@/theme/tokens';

function TabIcon({ emoji }: { emoji: string }) {
  return <Text style={{ fontSize: 20 }}>{emoji}</Text>;
}

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textSecondary,
        tabBarStyle: { backgroundColor: colors.card },
      }}
    >
      <Tabs.Screen name="index" options={{ title: '账单', tabBarIcon: () => <TabIcon emoji="📒" /> }} />
      <Tabs.Screen name="mine" options={{ title: '我的', tabBarIcon: () => <TabIcon emoji="👤" /> }} />
    </Tabs>
  );
}
```

`src/app/(tabs)/mine.tsx`：
```tsx
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, radius, spacing } from '@/theme/tokens';

const ITEMS = [
  { icon: '🏦', label: '账户管理', href: '/accounts' },
  { icon: '🏷️', label: '分类管理', href: '/categories' },
] as const;

export default function MineScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.screen, { paddingTop: insets.top + spacing.lg }]}>
      <Text style={styles.title}>我的</Text>
      <View style={styles.card}>
        {ITEMS.map((item) => (
          <Pressable key={item.href} accessibilityRole="button" style={styles.row} onPress={() => router.push(item.href)}>
            <Text style={styles.icon}>{item.icon}</Text>
            <Text style={styles.label}>{item.label}</Text>
            <Text style={styles.chevron}>›</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg, padding: spacing.lg },
  title: { fontSize: 24, fontWeight: '700', color: colors.text, marginBottom: spacing.lg },
  card: { backgroundColor: colors.card, borderRadius: radius.lg, paddingHorizontal: spacing.lg },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: spacing.lg, gap: spacing.md },
  icon: { fontSize: 20 },
  label: { flex: 1, fontSize: 16, color: colors.text },
  chevron: { fontSize: 20, color: colors.textSecondary },
});
```

- [ ] **Step 4: 写流水行组件**

`src/components/TransactionRow.tsx`：
```tsx
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { TransactionListItem } from '@/db/types';
import { AmountText } from '@/components/AmountText';
import { CategoryIcon } from '@/components/CategoryIcon';
import { colors, spacing } from '@/theme/tokens';

export function TransactionRow({ item, onPress }: { item: TransactionListItem; onPress?: () => void }) {
  const isTransfer = item.type === 'transfer';
  const icon = item.categoryIcon ?? (isTransfer ? '🔄' : '📦');
  const color = item.categoryColor ?? colors.transfer;
  const title = item.categoryName ?? (isTransfer ? `转账到${item.toAccountName ?? '账户'}` : '未分类');
  const subtitle = [item.accountName, item.note].filter(Boolean).join(' · ');
  const signedCents = item.type === 'expense' ? -item.amount : item.amount;
  const amountColor = item.type === 'expense' ? colors.text : item.type === 'income' ? colors.income : colors.transfer;

  return (
    <Pressable accessibilityRole="button" style={styles.row} onPress={onPress}>
      <CategoryIcon icon={icon} color={color} />
      <View style={styles.mid}>
        <Text style={styles.title} numberOfLines={1}>{title}</Text>
        <Text style={styles.subtitle} numberOfLines={1}>{subtitle}</Text>
      </View>
      <AmountText cents={signedCents} signed={!isTransfer} color={amountColor} style={styles.amount} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: spacing.md, paddingHorizontal: spacing.lg, backgroundColor: colors.card, gap: spacing.md },
  mid: { flex: 1, gap: 2 },
  title: { fontSize: 15, color: colors.text, fontWeight: '500' },
  subtitle: { fontSize: 12, color: colors.textSecondary },
  amount: { fontSize: 16, fontWeight: '600' },
});
```

- [ ] **Step 5: 写账单首页并删除旧首页/旧测试**

Run: `rm src/app/index.tsx __tests__/home.test.tsx`

`src/app/(tabs)/index.tsx`：
```tsx
import { useCallback, useMemo, useState } from 'react';
import { Pressable, SectionList, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AmountText } from '@/components/AmountText';
import { EmptyState } from '@/components/EmptyState';
import { TransactionRow } from '@/components/TransactionRow';
import { useDb } from '@/db/DbProvider';
import { getMonthSummary, listTransactionsByRange } from '@/db/repositories/transactions';
import type { TransactionListItem } from '@/db/types';
import { groupTransactionsByDay, type DayGroup } from '@/features/transactions/groupByDay';
import { formatDayTitle, formatMonthTitle, monthKeyOf, monthRange, shiftMonth, toLocalIso } from '@/lib/date';
import { formatYuan } from '@/lib/money';
import { useLedgerStore } from '@/stores/ledger';
import { colors, radius, spacing } from '@/theme/tokens';

type Section = DayGroup & { data: TransactionListItem[] };

export default function BillHomeScreen() {
  const db = useDb();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const revision = useLedgerStore((s) => s.revision);
  const bumpRevision = useLedgerStore((s) => s.bumpRevision);
  const [month, setMonth] = useState(() => monthKeyOf(toLocalIso(new Date())));

  useFocusEffect(
    useCallback(() => {
      bumpRevision();
    }, [bumpRevision]),
  );

  const { summary, sections } = useMemo(() => {
    const { startIso, endIso } = monthRange(month);
    const items = listTransactionsByRange(db, startIso, endIso);
    const groups = groupTransactionsByDay(items);
    return {
      summary: getMonthSummary(db, month),
      sections: groups.map((g) => ({ ...g, data: g.items })),
    };
  }, [db, month, revision]);

  return (
    <View style={styles.screen}>
      <View style={[styles.header, { paddingTop: insets.top + spacing.md }]}>
        <Text style={styles.pageTitle}>账单</Text>
        <View style={styles.monthRow}>
          <Pressable accessibilityRole="button" accessibilityLabel="上个月" hitSlop={12} onPress={() => setMonth((m) => shiftMonth(m, -1))}>
            <Text style={styles.arrow}>‹</Text>
          </Pressable>
          <Text style={styles.monthText}>{formatMonthTitle(month)}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="下个月" hitSlop={12} onPress={() => setMonth((m) => shiftMonth(m, 1))}>
            <Text style={styles.arrow}>›</Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.summaryCard}>
        <View style={styles.summaryItem}>
          <Text style={styles.summaryLabel}>本月支出</Text>
          <AmountText cents={summary.expense} style={styles.summaryExpense} />
        </View>
        <View style={styles.summaryItem}>
          <Text style={styles.summaryLabel}>本月收入</Text>
          <AmountText cents={summary.income} style={styles.summaryIncome} />
        </View>
        <View style={styles.summaryItem}>
          <Text style={styles.summaryLabel}>结余</Text>
          <AmountText cents={summary.balance} style={styles.summaryBalance} />
        </View>
      </View>

      <SectionList<TransactionListItem, Section>
        sections={sections}
        keyExtractor={(item) => item.id}
        contentContainerStyle={sections.length === 0 ? styles.emptyContainer : styles.listContent}
        ListEmptyComponent={<EmptyState icon="📒" title="还没有账单" hint="点击右下角 + 记第一笔" />}
        renderSectionHeader={({ section }) => (
          <View style={styles.dayHeader}>
            <Text style={styles.dayTitle}>{formatDayTitle(section.day)}</Text>
            <View style={styles.dayTotals}>
              {section.expense > 0 ? <Text style={styles.dayTotal}>支 {formatYuan(section.expense)}</Text> : null}
              {section.income > 0 ? <Text style={[styles.dayTotal, styles.dayIncome]}>收 {formatYuan(section.income)}</Text> : null}
            </View>
          </View>
        )}
        renderItem={({ item }) => (
          <TransactionRow item={item} onPress={() => router.push({ pathname: '/entry', params: { id: item.id } })} />
        )}
      />

      <Pressable accessibilityRole="button" accessibilityLabel="记一笔" style={styles.fab} onPress={() => router.push('/entry')}>
        <Text style={styles.fabText}>+</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  header: { paddingHorizontal: spacing.lg, paddingBottom: spacing.md, backgroundColor: colors.bg },
  pageTitle: { fontSize: 26, fontWeight: '700', color: colors.text },
  monthRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginTop: spacing.md, gap: spacing.xl },
  arrow: { fontSize: 26, color: colors.text, lineHeight: 28 },
  monthText: { fontSize: 17, fontWeight: '600', color: colors.text },
  summaryCard: { flexDirection: 'row', backgroundColor: colors.card, marginHorizontal: spacing.lg, borderRadius: radius.lg, paddingVertical: spacing.lg, marginBottom: spacing.sm },
  summaryItem: { flex: 1, alignItems: 'center', gap: spacing.xs },
  summaryLabel: { fontSize: 12, color: colors.textSecondary },
  summaryExpense: { fontSize: 17, fontWeight: '700', color: colors.text },
  summaryIncome: { fontSize: 17, fontWeight: '700', color: colors.income },
  summaryBalance: { fontSize: 17, fontWeight: '700', color: colors.primary },
  listContent: { paddingBottom: 96 },
  emptyContainer: { flexGrow: 1, justifyContent: 'center' },
  dayHeader: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingTop: spacing.md, paddingBottom: spacing.xs, backgroundColor: colors.bg },
  dayTitle: { fontSize: 13, color: colors.textSecondary },
  dayTotals: { flexDirection: 'row', gap: spacing.sm },
  dayTotal: { fontSize: 12, color: colors.textSecondary },
  dayIncome: { color: colors.income },
  fab: { position: 'absolute', right: spacing.xl, bottom: spacing.xl, width: 56, height: 56, borderRadius: 28, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 6, shadowOffset: { width: 0, height: 3 }, elevation: 4 },
  fabText: { fontSize: 30, color: '#FFFFFF', lineHeight: 32 },
});
```

- [ ] **Step 6: 验证并提交**

Run: `npm test && npm run typecheck`
Expected: 全部通过（`/entry`、`/accounts`、`/categories` 三个路由的页面尚未创建，`router.push` 的字面量在 typedRoutes 生成前按字符串放宽，类型检查应通过；若报路由类型错误，见 Task 13 的说明生成 `.expo/types` 后再检查）

```bash
git add -A && git commit -m "feat: 添加应用外壳、迁移种子门禁与账单首页"
```

---

### Task 10: 记一笔页（新增、编辑、删除、日期选择）

**Files:**
- Create: `src/app/entry.tsx`

**Interfaces:**
- Consumes: `useDb`、`listAccounts`、`listCategories`/`buildCategoryTree`、`createTransaction`/`updateTransaction`/`deleteTransaction`/`getTransaction`、`applyKeypadKey`/`keypadTextToCents`、`validateTransactionDraft`、`CalendarPicker`、`NumericKeypad`、`SegmentedControl`、`useLedgerStore`、`formatDateButton`/`setDatePart`/`toLocalIso`、`formatYuan`
- Produces: 路由 `/entry`（可选 query `id` 进入编辑模式）

- [ ] **Step 1: 写 src/app/entry.tsx**

```tsx
import { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { AmountText } from '@/components/AmountText';
import { CalendarPicker } from '@/components/CalendarPicker';
import { CategoryIcon } from '@/components/CategoryIcon';
import { EmptyState } from '@/components/EmptyState';
import { NumericKeypad } from '@/components/NumericKeypad';
import { SegmentedControl } from '@/components/SegmentedControl';
import { useDb } from '@/db/DbProvider';
import { listAccounts } from '@/db/repositories/accounts';
import { buildCategoryTree, listCategories } from '@/db/repositories/categories';
import { createTransaction, deleteTransaction, getTransaction, updateTransaction } from '@/db/repositories/transactions';
import type { TransactionType } from '@/db/types';
import { applyKeypadKey, keypadTextToCents, type KeypadKey } from '@/features/transactions/keypad';
import { validateTransactionDraft, type FieldErrors } from '@/features/transactions/validation';
import { formatDateButton, setDatePart, toLocalIso } from '@/lib/date';
import { formatYuan } from '@/lib/money';
import { useLedgerStore } from '@/stores/ledger';
import { colors, radius, spacing } from '@/theme/tokens';

const TYPE_OPTIONS: { value: TransactionType; label: string }[] = [
  { value: 'expense', label: '支出' },
  { value: 'income', label: '收入' },
  { value: 'transfer', label: '转账' },
];

export default function EntryScreen() {
  const db = useDb();
  const router = useRouter();
  const bumpRevision = useLedgerStore((s) => s.bumpRevision);
  const { id } = useLocalSearchParams<{ id?: string }>();
  const [editing] = useState(() => (id ? getTransaction(db, id) : null));

  const [type, setType] = useState<TransactionType>(editing?.type ?? 'expense');
  const [amountText, setAmountText] = useState(() => {
    if (!editing) return '';
    const yuan = editing.amount / 100;
    return Number.isInteger(yuan) ? String(yuan) : yuan.toFixed(2);
  });
  const [categoryId, setCategoryId] = useState<string | null>(editing?.categoryId ?? null);
  const [accountId, setAccountId] = useState<string | null>(() => editing?.accountId ?? listAccounts(db)[0]?.id ?? null);
  const [toAccountId, setToAccountId] = useState<string | null>(editing?.toAccountId ?? null);
  const [occurredAt, setOccurredAt] = useState(() => editing?.occurredAt ?? toLocalIso(new Date()));
  const [note, setNote] = useState(editing?.note ?? '');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [dateOpen, setDateOpen] = useState(false);

  const accounts = listAccounts(db);
  const tree = type === 'transfer' ? [] : buildCategoryTree(listCategories(db, type).filter((c) => !c.archived));
  const selectedParent = tree.find((p) => p.id === categoryId || p.children.some((c) => c.id === categoryId)) ?? null;
  const amountCents = keypadTextToCents(amountText);

  function onKey(key: KeypadKey) {
    setAmountText((t) => applyKeypadKey(t, key));
  }

  function onChangeType(next: TransactionType) {
    setType(next);
    setCategoryId(null);
    setErrors({});
  }

  function onSelectCategory(nextId: string) {
    setCategoryId(nextId);
    setErrors((e) => ({ ...e, categoryId: undefined }));
  }

  function onSave() {
    const category = type === 'transfer' ? null : categoryId;
    const to = type === 'transfer' ? toAccountId : null;
    const draft = { type, amount: amountCents, categoryId: category, accountId, toAccountId: to, occurredAt, note };
    const nextErrors = validateTransactionDraft(draft);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;
    const input = {
      type,
      amount: amountCents as number,
      categoryId: category,
      accountId: accountId as string,
      toAccountId: to,
      occurredAt,
      note: note.trim() ? note.trim() : null,
    };
    if (editing) updateTransaction(db, editing.id, input);
    else createTransaction(db, input);
    bumpRevision();
    router.back();
  }

  function onDelete() {
    if (!editing) return;
    Alert.alert('删除这笔记录？', '删除后无法恢复', [
      { text: '取消', style: 'cancel' },
      {
        text: '删除',
        style: 'destructive',
        onPress: () => {
          deleteTransaction(db, editing.id);
          bumpRevision();
          router.back();
        },
      },
    ]);
  }

  return (
    <View style={styles.screen}>
      <View style={styles.topBar}>
        <Pressable accessibilityLabel="关闭" hitSlop={12} onPress={() => router.back()}>
          <Text style={styles.topAction}>取消</Text>
        </Pressable>
        <Text style={styles.topTitle}>{editing ? '编辑记录' : '记一笔'}</Text>
        <Pressable accessibilityLabel="删除" hitSlop={12} onPress={onDelete} disabled={!editing}>
          <Text style={[styles.topAction, styles.topDanger, !editing && styles.hidden]}>删除</Text>
        </Pressable>
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
        <View style={styles.segmentWrap}>
          <SegmentedControl options={TYPE_OPTIONS} value={type} onChange={onChangeType} />
        </View>

        <View style={styles.amountBox}>
          <Text style={styles.amountLabel}>{type === 'transfer' ? '转账金额' : type === 'expense' ? '支出金额' : '收入金额'}</Text>
          <AmountText cents={amountCents ?? 0} style={styles.amountValue} />
          {errors.amount ? <Text style={styles.error}>{errors.amount}</Text> : null}
        </View>

        {type !== 'transfer' ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>分类</Text>
            {tree.length === 0 ? (
              <EmptyState icon="🏷️" title="暂无分类" />
            ) : (
              <View style={styles.grid}>
                {tree.map((parent) => {
                  const active = parent.id === categoryId || parent.children.some((c) => c.id === categoryId);
                  return (
                    <Pressable key={parent.id} style={styles.catItem} onPress={() => onSelectCategory(parent.id)}>
                      <View style={[styles.iconRing, active && styles.iconRingActive]}>
                        <CategoryIcon icon={parent.icon} color={parent.color} size={44} />
                      </View>
                      <Text style={[styles.catName, active && styles.catNameActive]}>{parent.name}</Text>
                    </Pressable>
                  );
                })}
              </View>
            )}
            {selectedParent && selectedParent.children.length > 0 ? (
              <View style={styles.chipWrap}>
                {selectedParent.children.filter((c) => !c.archived).map((child) => {
                  const active = child.id === categoryId;
                  return (
                    <Pressable key={child.id} style={[styles.chip, active && styles.chipActive]} onPress={() => onSelectCategory(child.id)}>
                      <Text style={[styles.chipText, active && styles.chipTextActive]}>{child.name}</Text>
                    </Pressable>
                  );
                })}
              </View>
            ) : null}
            {errors.categoryId ? <Text style={styles.error}>{errors.categoryId}</Text> : null}
          </View>
        ) : null}

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>{type === 'transfer' ? '转出账户' : '账户'}</Text>
          <View style={styles.chipWrap}>
            {accounts.map((account) => {
              const active = account.id === accountId;
              return (
                <Pressable key={account.id} style={[styles.chip, active && styles.chipActive]} onPress={() => { setAccountId(account.id); setErrors((e) => ({ ...e, accountId: undefined })); }}>
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>{account.icon} {account.name}</Text>
                </Pressable>
              );
            })}
          </View>
          {errors.accountId ? <Text style={styles.error}>{errors.accountId}</Text> : null}
          {type === 'transfer' ? (
            <>
              <Text style={[styles.sectionTitle, styles.sectionGap]}>转入账户</Text>
              <View style={styles.chipWrap}>
                {accounts.map((account) => {
                  const active = account.id === toAccountId;
                  return (
                    <Pressable key={account.id} style={[styles.chip, active && styles.chipActive]} onPress={() => { setToAccountId(account.id); setErrors((e) => ({ ...e, toAccountId: undefined })); }}>
                      <Text style={[styles.chipText, active && styles.chipTextActive]}>{account.icon} {account.name}</Text>
                    </Pressable>
                  );
                })}
              </View>
              {errors.toAccountId ? <Text style={styles.error}>{errors.toAccountId}</Text> : null}
            </>
          ) : null}
        </View>

        <View style={styles.section}>
          <Pressable style={styles.dateRow} onPress={() => setDateOpen(true)}>
            <Text style={styles.sectionTitle}>日期</Text>
            <Text style={styles.dateValue}>{formatDateButton(occurredAt)} ›</Text>
          </Pressable>
          <TextInput
            style={styles.noteInput}
            placeholder="添加备注…"
            placeholderTextColor={colors.textSecondary}
            value={note}
            onChangeText={setNote}
            maxLength={100}
          />
        </View>
      </ScrollView>

      <View style={styles.bottom}>
        <NumericKeypad onKey={onKey} />
        <Pressable accessibilityLabel="保存" style={styles.saveBtn} onPress={onSave}>
          <Text style={styles.saveText}>保存</Text>
        </Pressable>
      </View>

      <CalendarPicker
        visible={dateOpen}
        dayKey={occurredAt.slice(0, 10)}
        onSelect={(dayKey) => setOccurredAt((iso) => setDatePart(iso, dayKey))}
        onClose={() => setDateOpen(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingTop: 48, paddingBottom: spacing.md },
  topAction: { fontSize: 15, color: colors.textSecondary },
  topDanger: { color: colors.danger },
  hidden: { opacity: 0 },
  topTitle: { fontSize: 17, fontWeight: '600', color: colors.text },
  scroll: { flex: 1 },
  scrollContent: { paddingHorizontal: spacing.lg, paddingBottom: spacing.lg },
  segmentWrap: { marginBottom: spacing.md },
  amountBox: { backgroundColor: colors.card, borderRadius: radius.lg, padding: spacing.lg, alignItems: 'center', gap: spacing.xs },
  amountLabel: { fontSize: 12, color: colors.textSecondary },
  amountValue: { fontSize: 34, fontWeight: '700', color: colors.text },
  section: { marginTop: spacing.lg },
  sectionTitle: { fontSize: 13, color: colors.textSecondary, marginBottom: spacing.sm },
  sectionGap: { marginTop: spacing.lg },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  catItem: { width: '25%', alignItems: 'center', paddingVertical: spacing.sm, gap: spacing.xs },
  iconRing: { padding: 3, borderRadius: 28, borderWidth: 2, borderColor: 'transparent' },
  iconRingActive: { borderColor: colors.primary },
  catName: { fontSize: 12, color: colors.text },
  catNameActive: { color: colors.primary, fontWeight: '600' },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.xs },
  chip: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: radius.full, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border },
  chipActive: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
  chipText: { fontSize: 13, color: colors.text },
  chipTextActive: { color: colors.primary, fontWeight: '600' },
  error: { fontSize: 12, color: colors.danger, marginTop: spacing.xs },
  dateRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: colors.card, borderRadius: radius.md, paddingHorizontal: spacing.md, paddingVertical: spacing.md, marginBottom: spacing.sm },
  dateValue: { fontSize: 14, color: colors.primary },
  noteInput: { backgroundColor: colors.card, borderRadius: radius.md, paddingHorizontal: spacing.md, paddingVertical: spacing.md, fontSize: 14, color: colors.text },
  bottom: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border, backgroundColor: colors.card },
  saveBtn: { margin: spacing.md, paddingVertical: spacing.md, borderRadius: radius.full, backgroundColor: colors.primary, alignItems: 'center' },
  saveText: { fontSize: 16, fontWeight: '600', color: '#FFFFFF' },
});
```

（说明：「日期」小节里的 `sectionTitle` 在 `dateRow` 内带 `marginBottom`，如视觉上不齐可去掉该处的 margin；不影响功能。）

- [ ] **Step 2: 验证并提交**

Run: `npm test && npm run typecheck`
Expected: 全部通过

```bash
git add -A && git commit -m "feat: 添加记一笔页面（新增、编辑、删除、日历选择）"
```

---

### Task 11: 我的 → 账户管理、账户编辑

**Files:**
- Create: `src/app/accounts.tsx`、`src/app/account-edit.tsx`

**Interfaces:**
- Consumes: `useDb`、`listAccountsWithBalances`/`getAccount`/`createAccount`/`updateAccount`/`setAccountArchived`、`ACCOUNT_TYPES`/`accountTypeLabel`、`parseSignedYuanToCents`/`formatCents`、`useLedgerStore`、`AmountText`
- Produces: 路由 `/accounts`、`/account-edit`（可选 query `id`；新建可带 `type` 预选）

- [ ] **Step 1: 写 src/app/accounts.tsx**

```tsx
import { useCallback } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AmountText } from '@/components/AmountText';
import { CategoryIcon } from '@/components/CategoryIcon';
import { EmptyState } from '@/components/EmptyState';
import { useDb } from '@/db/DbProvider';
import { listAccountsWithBalances } from '@/db/repositories/accounts';
import { accountTypeLabel } from '@/features/accounts/meta';
import { useLedgerStore } from '@/stores/ledger';
import { colors, radius, spacing } from '@/theme/tokens';

export default function AccountsScreen() {
  const db = useDb();
  const router = useRouter();
  const revision = useLedgerStore((s) => s.revision);
  const bumpRevision = useLedgerStore((s) => s.bumpRevision);
  useFocusEffect(useCallback(() => { bumpRevision(); }, [bumpRevision]));

  const accounts = listAccountsWithBalances(db);
  void revision;

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        {accounts.length === 0 ? (
          <EmptyState icon="🏦" title="还没有账户" hint="点击下方按钮添加一个账户" />
        ) : (
          <View style={styles.card}>
            {accounts.map((account) => (
              <Pressable key={account.id} style={styles.row} onPress={() => router.push({ pathname: '/account-edit', params: { id: account.id } })}>
                <CategoryIcon icon={account.icon} color={account.color} />
                <View style={styles.mid}>
                  <Text style={styles.name}>{account.name}</Text>
                  <Text style={styles.sub}>{accountTypeLabel(account.type)}</Text>
                </View>
                <AmountText cents={account.balance} style={styles.balance} />
              </Pressable>
            ))}
          </View>
        )}
      </ScrollView>
      <Pressable accessibilityLabel="新增账户" style={styles.addBtn} onPress={() => router.push('/account-edit')}>
        <Text style={styles.addText}>+ 新增账户</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: spacing.lg },
  card: { backgroundColor: colors.card, borderRadius: radius.lg, paddingHorizontal: spacing.lg },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.md },
  mid: { flex: 1, gap: 2 },
  name: { fontSize: 15, color: colors.text, fontWeight: '500' },
  sub: { fontSize: 12, color: colors.textSecondary },
  balance: { fontSize: 15, fontWeight: '600', color: colors.text },
  addBtn: { margin: spacing.lg, paddingVertical: spacing.md, borderRadius: radius.full, backgroundColor: colors.primary, alignItems: 'center' },
  addText: { fontSize: 15, fontWeight: '600', color: '#FFFFFF' },
});
```

- [ ] **Step 2: 写 src/app/account-edit.tsx**

```tsx
import { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useDb } from '@/db/DbProvider';
import { createAccount, getAccount, setAccountArchived, updateAccount } from '@/db/repositories/accounts';
import type { AccountType } from '@/db/types';
import { ACCOUNT_TYPES } from '@/features/accounts/meta';
import { formatCents, parseSignedYuanToCents } from '@/lib/money';
import { useLedgerStore } from '@/stores/ledger';
import { colors, radius, spacing } from '@/theme/tokens';

export default function AccountEditScreen() {
  const db = useDb();
  const router = useRouter();
  const bumpRevision = useLedgerStore((s) => s.bumpRevision);
  const { id } = useLocalSearchParams<{ id?: string }>();
  const [editing] = useState(() => (id ? getAccount(db, id) : null));

  const [name, setName] = useState(editing?.name ?? '');
  const [type, setType] = useState<AccountType>(editing?.type ?? 'cash');
  const [balanceText, setBalanceText] = useState(() => {
    if (!editing) return '';
    return editing.initialBalance < 0 ? `-${formatCents(-editing.initialBalance).replace(/,/g, '')}` : formatCents(editing.initialBalance).replace(/,/g, '');
  });
  const [error, setError] = useState('');

  function onSave() {
    if (!name.trim()) {
      setError('请输入账户名称');
      return;
    }
    const initialBalance = balanceText.trim() === '' ? 0 : parseSignedYuanToCents(balanceText);
    if (initialBalance === null) {
      setError('初始余额格式不正确');
      return;
    }
    if (editing) updateAccount(db, editing.id, { name, type, initialBalance });
    else createAccount(db, { name, type, initialBalance });
    bumpRevision();
    router.back();
  }

  function onArchive() {
    if (!editing) return;
    Alert.alert(editing.archived ? '恢复账户？' : '归档账户？', editing.archived ? '恢复后重新出现在账户列表和记账选择中' : '归档后不再出现在列表和记账选择中，历史流水保留', [
      { text: '取消', style: 'cancel' },
      {
        text: editing.archived ? '恢复' : '归档',
        style: editing.archived ? 'default' : 'destructive',
        onPress: () => {
          setAccountArchived(db, editing.id, !editing.archived);
          bumpRevision();
          router.back();
        },
      },
    ]);
  }

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Text style={styles.label}>账户名称</Text>
      <TextInput style={styles.input} value={name} onChangeText={setName} placeholder="例如：招商银行储蓄卡" placeholderTextColor={colors.textSecondary} maxLength={20} />

      <Text style={styles.label}>账户类型</Text>
      <View style={styles.chipWrap}>
        {ACCOUNT_TYPES.map((t) => {
          const active = t.type === type;
          return (
            <Pressable key={t.type} style={[styles.chip, active && styles.chipActive]} onPress={() => setType(t.type)}>
              <Text style={[styles.chipText, active && styles.chipTextActive]}>{t.icon} {t.label}</Text>
            </Pressable>
          );
        })}
      </View>

      <Text style={styles.label}>初始余额（元，可为负数）</Text>
      <TextInput style={styles.input} value={balanceText} onChangeText={setBalanceText} placeholder="0" placeholderTextColor={colors.textSecondary} keyboardType="numbers-and-punctuation" />

      {error ? <Text style={styles.error}>{error}</Text> : null}

      <Pressable accessibilityLabel="保存账户" style={styles.saveBtn} onPress={onSave}>
        <Text style={styles.saveText}>保存</Text>
      </Pressable>
      {editing ? (
        <Pressable accessibilityLabel="归档账户" style={styles.archiveBtn} onPress={onArchive}>
          <Text style={styles.archiveText}>{editing.archived ? '恢复账户' : '归档账户'}</Text>
        </Pressable>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: spacing.lg, gap: spacing.sm },
  label: { fontSize: 13, color: colors.textSecondary, marginTop: spacing.md },
  input: { backgroundColor: colors.card, borderRadius: radius.md, paddingHorizontal: spacing.md, paddingVertical: spacing.md, fontSize: 15, color: colors.text },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: radius.full, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border },
  chipActive: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
  chipText: { fontSize: 13, color: colors.text },
  chipTextActive: { color: colors.primary, fontWeight: '600' },
  error: { fontSize: 12, color: colors.danger },
  saveBtn: { marginTop: spacing.xl, paddingVertical: spacing.md, borderRadius: radius.full, backgroundColor: colors.primary, alignItems: 'center' },
  saveText: { fontSize: 16, fontWeight: '600', color: '#FFFFFF' },
  archiveBtn: { marginTop: spacing.md, paddingVertical: spacing.md, alignItems: 'center' },
  archiveText: { fontSize: 14, color: colors.danger },
});
```

- [ ] **Step 3: 验证并提交**

Run: `npm test && npm run typecheck`
Expected: 全部通过

```bash
git add -A && git commit -m "feat: 添加账户管理与账户编辑页面"
```

---

### Task 12: 我的 → 分类管理、分类编辑

**Files:**
- Create: `src/app/categories.tsx`、`src/app/category-edit.tsx`

**Interfaces:**
- Consumes: `useDb`、`listCategories`/`getCategory`/`createCategory`/`updateCategory`/`setCategoryArchived`、`buildCategoryTree`、`CATEGORY_KIND_LABEL`/`CATEGORY_ICON_CHOICES`/`CATEGORY_COLOR_CHOICES`、`validateCategoryDraft`、`CategoryIcon`、`SegmentedControl`
- Produces: 路由 `/categories`、`/category-edit`（query：`id` 编辑；`kind` 新建时预选类型）

- [ ] **Step 1: 写 src/app/categories.tsx**

```tsx
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { CategoryIcon } from '@/components/CategoryIcon';
import { SegmentedControl } from '@/components/SegmentedControl';
import { useDb } from '@/db/DbProvider';
import { listCategories } from '@/db/repositories/categories';
import type { CategoryKind } from '@/db/types';
import { buildCategoryTree } from '@/features/categories/tree';
import { CATEGORY_KIND_LABEL } from '@/features/categories/meta';
import { useLedgerStore } from '@/stores/ledger';
import { colors, radius, spacing } from '@/theme/tokens';

const KIND_OPTIONS: { value: CategoryKind; label: string }[] = [
  { value: 'expense', label: '支出' },
  { value: 'income', label: '收入' },
];

export default function CategoriesScreen() {
  const db = useDb();
  const router = useRouter();
  const revision = useLedgerStore((s) => s.revision);
  const bumpRevision = useLedgerStore((s) => s.bumpRevision);
  const [kind, setKind] = useState<CategoryKind>('expense');
  useFocusEffect(useCallback(() => { bumpRevision(); }, [bumpRevision]));

  const tree = buildCategoryTree(listCategories(db, kind));
  void revision;

  return (
    <View style={styles.screen}>
      <View style={styles.segmentWrap}>
        <SegmentedControl options={KIND_OPTIONS} value={kind} onChange={setKind} />
      </View>
      <ScrollView contentContainerStyle={styles.content}>
        {tree.map((parent) => (
          <View key={parent.id} style={styles.group}>
            <Pressable style={styles.row} onPress={() => router.push({ pathname: '/category-edit', params: { id: parent.id } })}>
              <CategoryIcon icon={parent.icon} color={parent.color} />
              <Text style={styles.name}>{parent.name}</Text>
              {parent.archived ? <Text style={styles.hiddenTag}>已隐藏</Text> : null}
              <Text style={styles.chevron}>›</Text>
            </Pressable>
            {parent.children.map((child) => (
              <Pressable key={child.id} style={[styles.row, styles.childRow]} onPress={() => router.push({ pathname: '/category-edit', params: { id: child.id } })}>
                <View style={styles.childDot} />
                <Text style={styles.childName}>{child.name}</Text>
                {child.archived ? <Text style={styles.hiddenTag}>已隐藏</Text> : null}
                <Text style={styles.chevron}>›</Text>
              </Pressable>
            ))}
          </View>
        ))}
      </ScrollView>
      <Pressable accessibilityLabel="新增分类" style={styles.addBtn} onPress={() => router.push({ pathname: '/category-edit', params: { kind } })}>
        <Text style={styles.addText}>+ 新增{CATEGORY_KIND_LABEL[kind]}分类</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  segmentWrap: { padding: spacing.lg },
  content: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xl, gap: spacing.md },
  group: { backgroundColor: colors.card, borderRadius: radius.lg, paddingHorizontal: spacing.lg },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.md },
  childRow: { paddingLeft: spacing.xl },
  childDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.border },
  name: { flex: 1, fontSize: 15, color: colors.text, fontWeight: '500' },
  childName: { flex: 1, fontSize: 14, color: colors.text },
  hiddenTag: { fontSize: 11, color: colors.textSecondary, backgroundColor: colors.bg, paddingHorizontal: spacing.sm, paddingVertical: 2, borderRadius: radius.full, overflow: 'hidden' },
  chevron: { fontSize: 18, color: colors.textSecondary },
  addBtn: { margin: spacing.lg, paddingVertical: spacing.md, borderRadius: radius.full, backgroundColor: colors.primary, alignItems: 'center' },
  addText: { fontSize: 15, fontWeight: '600', color: '#FFFFFF' },
});
```

- [ ] **Step 2: 写 src/app/category-edit.tsx**

```tsx
import { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { CategoryIcon } from '@/components/CategoryIcon';
import { useDb } from '@/db/DbProvider';
import { createCategory, getCategory, listCategories, setCategoryArchived, updateCategory } from '@/db/repositories/categories';
import type { CategoryKind } from '@/db/types';
import { CATEGORY_COLOR_CHOICES, CATEGORY_ICON_CHOICES, CATEGORY_KIND_LABEL } from '@/features/categories/meta';
import { validateCategoryDraft } from '@/features/categories/validation';
import { useLedgerStore } from '@/stores/ledger';
import { colors, radius, spacing } from '@/theme/tokens';

export default function CategoryEditScreen() {
  const db = useDb();
  const router = useRouter();
  const bumpRevision = useLedgerStore((s) => s.bumpRevision);
  const params = useLocalSearchParams<{ id?: string; kind?: string }>();
  const [editing] = useState(() => (params.id ? getCategory(db, params.id) : null));

  const [kind] = useState<CategoryKind>(editing?.kind ?? (params.kind === 'income' ? 'income' : 'expense'));
  const [name, setName] = useState(editing?.name ?? '');
  const [parentId, setParentId] = useState<string | null>(editing?.parentId ?? null);
  const [icon, setIcon] = useState(editing?.icon ?? '📦');
  const [color, setColor] = useState(editing?.color ?? '#6B7280');
  const [error, setError] = useState('');

  const all = listCategories(db, kind);
  const hasChildren = editing ? all.some((c) => c.parentId === editing.id) : false;
  const parentOptions = all.filter((c) => c.parentId === null && c.id !== editing?.id && !c.archived);

  function onSave() {
    const errors = validateCategoryDraft({ name, kind, parentId });
    if (errors.name) {
      setError(errors.name);
      return;
    }
    try {
      if (editing) updateCategory(db, editing.id, { name, kind, parentId: hasChildren ? null : parentId, icon, color });
      else createCategory(db, { name, kind, parentId, icon, color });
      bumpRevision();
      router.back();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  function onArchive() {
    if (!editing) return;
    Alert.alert(editing.archived ? '恢复分类？' : '隐藏分类？', editing.archived ? '恢复后重新出现在记账分类选择中' : '隐藏后不再出现在记账分类选择中，历史流水保留', [
      { text: '取消', style: 'cancel' },
      {
        text: editing.archived ? '恢复' : '隐藏',
        style: editing.archived ? 'default' : 'destructive',
        onPress: () => {
          setCategoryArchived(db, editing.id, !editing.archived);
          bumpRevision();
          router.back();
        },
      },
    ]);
  }

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Text style={styles.label}>分类类型：{CATEGORY_KIND_LABEL[kind]}</Text>
      <Text style={styles.label}>分类名称</Text>
      <TextInput style={styles.input} value={name} onChangeText={setName} placeholder="例如：咖啡" placeholderTextColor={colors.textSecondary} maxLength={20} />

      {!hasChildren ? (
        <>
          <Text style={styles.label}>上级分类（可选）</Text>
          <View style={styles.chipWrap}>
            <Pressable style={[styles.chip, parentId === null && styles.chipActive]} onPress={() => setParentId(null)}>
              <Text style={[styles.chipText, parentId === null && styles.chipTextActive]}>无（一级分类）</Text>
            </Pressable>
            {parentOptions.map((parent) => (
              <Pressable key={parent.id} style={[styles.chip, parentId === parent.id && styles.chipActive]} onPress={() => setParentId(parent.id)}>
                <Text style={[styles.chipText, parentId === parent.id && styles.chipTextActive]}>{parent.icon} {parent.name}</Text>
              </Pressable>
            ))}
          </View>
        </>
      ) : (
        <Text style={styles.hint}>该分类下已有子分类，不能改为二级分类</Text>
      )}

      <Text style={styles.label}>图标</Text>
      <View style={styles.chipWrap}>
        {CATEGORY_ICON_CHOICES.map((choice) => (
          <Pressable key={choice} style={[styles.iconChoice, icon === choice && styles.chipActive]} onPress={() => setIcon(choice)}>
            <Text style={styles.iconText}>{choice}</Text>
          </Pressable>
        ))}
      </View>

      <Text style={styles.label}>颜色</Text>
      <View style={styles.chipWrap}>
        {CATEGORY_COLOR_CHOICES.map((choice) => (
          <Pressable key={choice} accessibilityLabel={`颜色 ${choice}`} style={[styles.colorDot, { backgroundColor: choice }, color === choice && styles.colorActive]} onPress={() => setColor(choice)} />
        ))}
      </View>

      <View style={styles.preview}>
        <CategoryIcon icon={icon} color={color} size={44} />
        <Text style={styles.previewText}>{name.trim() || '分类预览'}</Text>
      </View>

      {error ? <Text style={styles.error}>{error}</Text> : null}

      <Pressable accessibilityLabel="保存分类" style={styles.saveBtn} onPress={onSave}>
        <Text style={styles.saveText}>保存</Text>
      </Pressable>
      {editing ? (
        <Pressable accessibilityLabel="隐藏分类" style={styles.archiveBtn} onPress={onArchive}>
          <Text style={styles.archiveText}>{editing.archived ? '恢复分类' : '隐藏分类'}</Text>
        </Pressable>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: spacing.lg, gap: spacing.sm },
  label: { fontSize: 13, color: colors.textSecondary, marginTop: spacing.md },
  hint: { fontSize: 13, color: colors.textSecondary, marginTop: spacing.md },
  input: { backgroundColor: colors.card, borderRadius: radius.md, paddingHorizontal: spacing.md, paddingVertical: spacing.md, fontSize: 15, color: colors.text },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: radius.full, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border },
  chipActive: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
  chipText: { fontSize: 13, color: colors.text },
  chipTextActive: { color: colors.primary, fontWeight: '600' },
  iconChoice: { width: 44, height: 44, borderRadius: radius.sm, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  iconText: { fontSize: 22 },
  colorDot: { width: 30, height: 30, borderRadius: 15, borderWidth: 3, borderColor: 'transparent' },
  colorActive: { borderColor: colors.text },
  preview: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginTop: spacing.lg, backgroundColor: colors.card, borderRadius: radius.md, padding: spacing.md },
  previewText: { fontSize: 15, color: colors.text },
  error: { fontSize: 12, color: colors.danger },
  saveBtn: { marginTop: spacing.lg, paddingVertical: spacing.md, borderRadius: radius.full, backgroundColor: colors.primary, alignItems: 'center' },
  saveText: { fontSize: 16, fontWeight: '600', color: '#FFFFFF' },
  archiveBtn: { marginTop: spacing.md, paddingVertical: spacing.md, alignItems: 'center' },
  archiveText: { fontSize: 14, color: colors.danger },
});
```

- [ ] **Step 3: 验证并提交**

Run: `npm test && npm run typecheck`
Expected: 全部通过

```bash
git add -A && git commit -m "feat: 添加分类管理与分类编辑页面"
```

---

### Task 13: 收尾验证

**Files:** 无新增（如需，更新 README）

- [ ] **Step 1: 全量测试与类型检查**

Run: `npm test && npm run typecheck`
Expected: 所有套件通过，类型检查退出码 0

- [ ] **Step 2: 原生构建校验（Windows 环境导出见下）**

Run:
```bash
export PATH="/d/node:$PATH"
export ANDROID_HOME="/c/Users/Administrator/AppData/Local/Android/Sdk"
export JAVA_HOME="/c/Program Files/Eclipse Adoptium/jdk-17.0.21.10002-hotspot"
npx expo prebuild --platform android --clean
cd android && ./gradlew assembleDebug --console=plain
```
Expected: `BUILD SUCCESSFUL`；`aapt dump badging android/app/build/outputs/apk/debug/app-debug.apk | grep -E "package:|sdkVersion"` 显示 `com.jishib.app` 与 `sdkVersion:'26'`（如出现 `android.permission.INTERNET` 只应存在于 debug 包，release 仍由插件移除）。

- [ ] **Step 3: Metro 打包校验**

Run:
```bash
cd /d/jishib
npx expo export --platform android --output-dir /tmp/jishib-export-m1
```
Expected: 导出成功（Hermes bundle 生成），确认 Metro 能解析 `drizzle/migrations.js`、`.sql` 内联与所有新页面；完成后删除导出目录。

- [ ] **Step 4: 若类型检查因 typedRoutes 报错**

`.expo/types/router.d.ts` 在 `expo export` 后生成；重新执行 `npm run typecheck`，确认路由字面量（`/entry`、`/accounts`、`/account-edit`、`/categories`、`/category-edit`、`/mine`）类型正确。`.expo/` 不入库。

- [ ] **Step 5: 记录到 README 并提交**

在 `README.md` 的「常用命令」表格追加一行：
```markdown
| `npm run db:generate` | 修改 `src/db/schema.ts` 后生成 Drizzle 迁移 |
```
```bash
git add -A && git commit -m "docs: 补充数据库迁移命令说明"
```
