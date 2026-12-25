# M2 统计与预算 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 交付统计与预算闭环：月/年收支统计（趋势柱状图、分类占比环形图、分类排行、分类下钻）、月度总预算与分类预算（进度条、超支标红）、预算超支/80% 本地通知提醒（提醒时间可配置，默认 20:00）。

**Architecture:** 新增 `budgets` 表（迁移 0001）与 `settings` 仓库；统计与预算计算放 `src/db/repositories/{stats,budgets,settings}.ts` + `src/features/{stats,budget}/*` 纯函数；图表用 `react-native-gifted-charts`（依赖 `react-native-svg`），本地通知用 `expo-notifications`（放在 `features/budget/notify.ts` 里动态导入，方便测试 mock 且通知失败不影响记账）；底部 Tab 扩为 4 个（账单/统计/预算/我的），新增 `stats-detail`、`budget-edit` 两个模态页。页面刷新沿用 M1 的 revision 模式：**加载函数必须是模块级函数、把 `revision` 作为实参并在函数体内真实读取**（React Compiler 会裁剪未真实读取的依赖）。

**Tech Stack:** Expo SDK 58、expo-router、TypeScript strict、expo-sqlite + Drizzle ORM、zustand、react-native-svg 15、react-native-gifted-charts 1.4.x、expo-notifications 58、Jest + jest-expo + @testing-library/react-native 14（`render`/`fireEvent.*` 均为异步，必须 `await`）。

## Global Constraints

- 目标平台 Android，最低 API 26；应用名「记账本」，包名 `com.jishib.app`，scheme `jishib`
- 全部界面文案使用简体中文
- 金额一律用整数「分」存储与计算；仅图表库入参在 `features/stats/chartData.ts` 中换算为元（`cents / 100`），不得把浮点数写回数据库
- 时间一律为本地时间 ISO 8601 字符串 `YYYY-MM-DDTHH:mm:ss`
- 源码在 `src/` 下，导入用 `@/*` 别名（`@/* -> ./src/*`）；路由在 `src/app/`
- 纯逻辑必须 TDD：先写失败测试，再写实现
- 仓库层函数签名一律 `(db: AppDb, ...)`，不在仓库内创建数据库连接
- 页面读取数据库必须用模块级加载函数并把 `revision` 作为实参真实读取（参考 `src/app/(tabs)/index.tsx` 的 `loadMonthView`），否则 React Compiler 会省略该依赖导致不刷新
- 提交信息使用 `feat:` / `chore:` / `test:` / `docs:` 前缀（不要用 `fix:`）
- 不新增任何需要 `INTERNET` 权限的依赖；release 不申请网络权限的约束不变
- Node 在 `/d/node`（v26.15.1）；每个 Bash 调用都要先 `export PATH="/d/node:$PATH"`；全量测试用 `npm test -- --maxWorkers=2`（Metro/Gradle 守护进程占内存时默认多 worker 会崩）

## M2 范围

做：`budgets` 表与迁移、`settings` 仓库、统计聚合（月/年趋势、分类占比、分类排行、分类下钻）、预算仓储与进度计算、预算提醒（80% / 超支，可配置时间，默认 20:00）、统计页、预算页、预算编辑页、统计下钻页、4 Tab 布局、记一笔保存/删除后触发预算检查。

明确不做（留待后续）：多账本、分账本、深浅色主题、周期账单、自动记账、导入导出、备份、桌面小组件、图表点击交互（点到某根柱子筛选）。

## 文件结构总览

```
drizzle/0001_budgets.sql (+ meta, migrations.js)      budgets 表迁移（drizzle-kit 生成）
src/db/schema.ts            + budgets； src/db/types.ts + Budget / BudgetInput
src/db/repositories/settings.ts      get/set/deleteSetting
src/db/repositories/stats.ts         getCategoryBreakdown / getMonthlyTrend / getDailyExpenseSeries / listCategoryTransactions
src/db/repositories/budgets.ts       list/get/save/deleteBudget + getBudgetOverview
src/features/stats/chartData.ts      toMonthlyBarData / toDailyBarData / toPieData
src/features/budget/time.ts          parseReminderTime / formatReminderTime / nextReminderDate
src/features/budget/alerts.ts        collectBudgetAlerts / checkBudgetAlerts
src/features/budget/notify.ts        ensureNotificationPermission / sendBudgetAlertNotification（动态导入 expo-notifications）
src/features/budget/trigger.ts       triggerBudgetAlerts（入口：读设置 → 调 alerts → 调 notify，异常吞掉）
src/components/ProgressBar.tsx
src/components/charts/TrendBarChart.tsx、CategoryPieChart.tsx
src/app/(tabs)/_layout.tsx           改为 4 Tab
src/app/(tabs)/stats.tsx             统计页
src/app/(tabs)/budget.tsx            预算页
src/app/stats-detail.tsx             分类下钻页（模态）
src/app/budget-edit.tsx              预算编辑页（模态）
src/app/_layout.tsx                  注册 stats-detail / budget-edit
src/app/entry.tsx                    保存/删除后调用 triggerBudgetAlerts
src/features/categories/tree.ts      + categoryWithDescendantIds
src/db/repositories/transactions.ts  listTransactionsByRange 增加可选过滤 { categoryIds?, type? }
src/theme/tokens.ts                  + colors.warning
```

---

### Task 1: 安装依赖与配置

**Files:**
- Modify: `app.json`、`package.json`（由安装命令改写）

**Interfaces:**
- Produces: `react-native-gifted-charts` 的 `BarChart`、`PieChart` 可在源码导入；`expo-notifications` 已在 native 依赖中（重装 development build 后生效）

- [ ] **Step 1: 安装运行时依赖**

Run:
```bash
export PATH="/d/node:$PATH"
cd /d/jishib
npx expo install react-native-svg expo-notifications
npm install react-native-gifted-charts
```
Expected: `package.json` 的 `dependencies` 出现 `react-native-svg`（`15.16.x`）、`expo-notifications`（`~58.1.x`）、`react-native-gifted-charts`（`^1.4.x`）；`app.json` 的 `plugins` 被 expo 自动加入 `"expo-notifications"`（如未自动加入，手动追加到 `plugins` 数组末尾）。

- [ ] **Step 2: 确认插件与依赖**

Run:
```bash
grep -n "expo-notifications\|react-native-svg\|gifted" package.json app.json
```
Expected: `app.json` 的 `plugins` 含 `"expo-notifications"`；`package.json` 三个包都在 `dependencies`。若 `expo-notifications` 没有进 `plugins`，手动把字符串 `"expo-notifications"` 加到 `app.json` 的 `plugins` 数组。

- [ ] **Step 3: 验证现有测试与类型检查**

Run: `npm test -- --maxWorkers=2 && npm run typecheck`
Expected: 31 套件 226 测试全部通过，类型检查退出码 0

- [ ] **Step 4: 提交**

```bash
git add -A && git commit -m "chore: 添加图表、SVG 与本地通知依赖"
```

---

### Task 2: `budgets` 表与迁移 0001

**Files:**
- Modify: `src/db/schema.ts`、`src/db/types.ts`
- Create: `drizzle/0001_budgets.sql`、`drizzle/meta/0001_snapshot.json`（drizzle-kit 生成）、`drizzle/migrations.js`（重新生成）
- Modify: `__tests__/db-migrate.test.ts`

**Interfaces:**
- Produces: 表 `budgets(id, month, category_id, amount, created_at, updated_at)` + 索引 `idx_budgets_month`；类型 `Budget`、`BudgetInput { month: string; categoryId: string | null; amount: number }`

- [ ] **Step 1: 在 src/db/schema.ts 末尾追加 budgets 表**

```ts
export const budgets = sqliteTable(
  'budgets',
  {
    id: text('id').primaryKey(),
    month: text('month').notNull(),
    categoryId: text('category_id'),
    amount: integer('amount').notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [index('idx_budgets_month').on(t.month)],
);
```

- [ ] **Step 2: 在 src/db/types.ts 追加类型**

```ts
export interface Budget {
  id: string;
  month: string;
  categoryId: string | null;
  amount: number;
  createdAt: string;
  updatedAt: string;
}

export interface BudgetInput {
  month: string;
  categoryId: string | null;
  amount: number;
}
```

- [ ] **Step 3: 生成迁移**

Run: `npx drizzle-kit generate --name budgets`
Expected: 新增 `drizzle/0001_budgets.sql`（含 `CREATE TABLE budgets` 与 `CREATE INDEX idx_budgets_month`）、`drizzle/meta/0001_snapshot.json`；`drizzle/meta/_journal.json` 与 `drizzle/migrations.js` 被更新为包含 `m0000` 和 `m0001`

- [ ] **Step 4: 扩展迁移测试**

把 `__tests__/db-migrate.test.ts` 的第一个用例替换为：
```ts
  it('创建 M1 与 M2 的全部表和索引', async () => {
    const { sqlite } = await createTestDb();
    const names = tableNames(sqlite);
    expect(names).toEqual(expect.arrayContaining(['accounts', 'categories', 'transactions', 'settings', 'budgets', '__drizzle_migrations']));
    const indexes = (sqlite.prepare("select name from sqlite_master where type = 'index'").all() as { name: string }[]).map((r) => r.name);
    expect(indexes).toEqual(expect.arrayContaining([
      'idx_categories_kind_parent', 'idx_transactions_occurred_at', 'idx_transactions_account_id',
      'idx_transactions_category_id', 'uq_transactions_external_id', 'idx_budgets_month',
    ]));
  });
```

- [ ] **Step 5: 运行并提交**

Run: `npx jest __tests__/db-migrate.test.ts && npm run typecheck`
Expected: PASS

```bash
git add -A && git commit -m "feat: 添加 budgets 表与迁移 0001"
```

---

### Task 3: 日期扩展与预算时间纯函数

**Files:**
- Modify: `src/lib/date.ts`
- Create: `src/features/budget/time.ts`
- Create: `__tests__/date-year.test.ts`、`__tests__/budget-time.test.ts`

**Interfaces:**
- Produces:
  - `yearKeyOf(iso: string): string`、`shiftYear(year: string, delta: number): string`、`yearRange(year: string): { startIso: string; endIso: string }`、`monthKeysOfYear(year: string): string[]`
  - `interface ReminderTime { hour: number; minute: number }`、`parseReminderTime(input: string): ReminderTime | null`、`formatReminderTime(time: ReminderTime): string`、`nextReminderDate(now: Date, time: ReminderTime): Date`

- [ ] **Step 1: 写日期扩展的失败测试**

`__tests__/date-year.test.ts`：
```ts
import { monthKeysOfYear, shiftYear, yearKeyOf, yearRange } from '../src/lib/date';

describe('年份日期工具', () => {
  it('yearKeyOf 取前 4 位', () => {
    expect(yearKeyOf('2026-12-25T09:05:03')).toBe('2026');
  });

  it('shiftYear 加减年份', () => {
    expect(shiftYear('2026', 1)).toBe('2027');
    expect(shiftYear('2026', -1)).toBe('2025');
  });

  it('yearRange 左闭右开', () => {
    expect(yearRange('2026')).toEqual({ startIso: '2026-01-01T00:00:00', endIso: '2027-01-01T00:00:00' });
  });

  it('monthKeysOfYear 返回 12 个月', () => {
    const keys = monthKeysOfYear('2026');
    expect(keys).toHaveLength(12);
    expect(keys[0]).toBe('2026-01');
    expect(keys[11]).toBe('2026-12');
  });
});
```

- [ ] **Step 2: 写预算时间测试**

`__tests__/budget-time.test.ts`：
```ts
import { formatReminderTime, nextReminderDate, parseReminderTime } from '../src/features/budget/time';

describe('parseReminderTime / formatReminderTime', () => {
  it('解析合法的 HH:mm', () => {
    expect(parseReminderTime('20:00')).toEqual({ hour: 20, minute: 0 });
    expect(parseReminderTime(' 9:05 ')).toEqual({ hour: 9, minute: 5 });
    expect(parseReminderTime('00:00')).toEqual({ hour: 0, minute: 0 });
    expect(parseReminderTime('23:59')).toEqual({ hour: 23, minute: 59 });
  });

  it.each(['', '24:00', '20:60', '-1:00', '20', '20:0', 'abc', '12:345'])('拒绝非法输入 %s', (input) => {
    expect(parseReminderTime(input)).toBeNull();
  });

  it('格式化补零', () => {
    expect(formatReminderTime({ hour: 9, minute: 5 })).toBe('09:05');
    expect(formatReminderTime({ hour: 20, minute: 0 })).toBe('20:00');
  });
});

describe('nextReminderDate', () => {
  const time = { hour: 20, minute: 0 };

  it('当天提醒时间还没到 → 当天', () => {
    const now = new Date(2026, 11, 25, 9, 30, 0);
    expect(nextReminderDate(now, time)).toEqual(new Date(2026, 11, 25, 20, 0, 0, 0));
  });

  it('当天提醒时间已过 → 次日', () => {
    const now = new Date(2026, 11, 25, 21, 0, 0);
    expect(nextReminderDate(now, time)).toEqual(new Date(2026, 11, 26, 20, 0, 0, 0));
  });

  it('恰好等于提醒时间 → 次日', () => {
    const now = new Date(2026, 11, 25, 20, 0, 0);
    expect(nextReminderDate(now, time)).toEqual(new Date(2026, 11, 26, 20, 0, 0, 0));
  });

  it('跨月跨年', () => {
    const now = new Date(2026, 11, 31, 22, 0, 0);
    expect(nextReminderDate(now, time)).toEqual(new Date(2027, 0, 1, 20, 0, 0, 0));
  });
});
```

- [ ] **Step 3: 运行确认失败**

Run: `npx jest __tests__/date-year.test.ts __tests__/budget-time.test.ts`
Expected: FAIL，模块/导出不存在

- [ ] **Step 4: 实现**

在 `src/lib/date.ts` 末尾追加：
```ts
export function yearKeyOf(iso: string): string {
  return iso.slice(0, 4);
}

export function shiftYear(year: string, delta: number): string {
  return String(Number(year) + delta);
}

/** 返回某年的 [startIso, endIso) 范围。 */
export function yearRange(year: string): { startIso: string; endIso: string } {
  return { startIso: `${year}-01-01T00:00:00`, endIso: `${Number(year) + 1}-01-01T00:00:00` };
}

export function monthKeysOfYear(year: string): string[] {
  return Array.from({ length: 12 }, (_, i) => `${year}-${pad2(i + 1)}`);
}
```

`src/features/budget/time.ts`：
```ts
export interface ReminderTime {
  hour: number;
  minute: number;
}

/** 解析 HH:mm（也接受 H:mm），非法返回 null。 */
export function parseReminderTime(input: string): ReminderTime | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(input.trim());
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return { hour, minute };
}

export function formatReminderTime(time: ReminderTime): string {
  return `${String(time.hour).padStart(2, '0')}:${String(time.minute).padStart(2, '0')}`;
}

/** 下一次提醒时间：今天该时刻若还没到用今天，否则用明天（恰好等于该时刻也算已过）。 */
export function nextReminderDate(now: Date, time: ReminderTime): Date {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate(), time.hour, time.minute, 0, 0);
  if (next.getTime() <= now.getTime()) next.setDate(next.getDate() + 1);
  return next;
}
```

- [ ] **Step 5: 运行并提交**

Run: `npx jest __tests__/date-year.test.ts __tests__/budget-time.test.ts && npm run typecheck`
Expected: PASS

```bash
git add -A && git commit -m "feat: 添加年份日期工具与预算提醒时间纯函数"
```

---

### Task 4: 设置仓库（settings）

**Files:**
- Create: `src/db/repositories/settings.ts`、`__tests__/settings-repo.test.ts`

**Interfaces:**
- Consumes: `settings` 表、`createTestDb`
- Produces: `getSetting(db, key): string | null`、`setSetting(db, key, value): void`、`deleteSetting(db, key): void`

- [ ] **Step 1: 写失败测试**

`__tests__/settings-repo.test.ts`：
```ts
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
```

- [ ] **Step 2: 运行确认失败**

Run: `npx jest __tests__/settings-repo.test.ts`
Expected: FAIL，模块不存在

- [ ] **Step 3: 实现 src/db/repositories/settings.ts**

```ts
import { eq } from 'drizzle-orm';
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
```

- [ ] **Step 4: 运行并提交**

Run: `npx jest __tests__/settings-repo.test.ts && npm run typecheck`
Expected: PASS

```bash
git add -A && git commit -m "feat: 添加 settings 键值仓库"
```

---

### Task 5: 统计查询、分类下钻与图表数据

**Files:**
- Modify: `src/features/categories/tree.ts`、`src/db/repositories/transactions.ts`
- Create: `src/db/repositories/stats.ts`、`src/features/stats/chartData.ts`
- Create: `__tests__/stats-repo.test.ts`、`__tests__/chart-data.test.ts`

**Interfaces:**
- Produces:
  - `categoryWithDescendantIds(categories: Category[], rootId: string): string[]`（`[rootId, ...直接子分类 id]`）
  - `listTransactionsByRange(db, startIso, endIso, filter?: { categoryIds?: string[]; type?: 'expense' | 'income' })`（向后兼容：不传 filter 行为不变；`categoryIds` 用 `inArray`，`type` 用等值）
  - `interface CategoryStat { categoryId: string | null; name: string; icon: string; color: string; amount: number; percent: number }`
  - `interface MonthTrendPoint { month: string; income: number; expense: number }`
  - `interface DailyPoint { day: string; amount: number }`
  - `getCategoryBreakdown(db, startIso, endIso, kind: CategoryKind): CategoryStat[]`（二级分类金额归并到所属一级分类；无分类归为「未分类」`categoryId: null`；按金额降序；`percent` 保留 1 位小数）
  - `getMonthlyTrend(db, year): MonthTrendPoint[]`（12 个月）
  - `getDailyExpenseSeries(db, monthKey): DailyPoint[]`（当月每天，`day` 为 '1'..'31' 不补零）
  - `listCategoryTransactions(db, startIso, endIso, rootCategoryId): TransactionListItem[]`
  - `interface BarDatum { value: number; label: string }`、`toMonthlyBarData(points, kind): BarDatum[]`、`toDailyBarData(points): BarDatum[]`（值为元）
  - `interface PieSlice { value: number; color: string; text: string; name: string; percent: number }`、`toPieData(stats, maxSlices = 5): PieSlice[]`（超过 maxSlices 时末尾合并为「其他」灰色 `#6B7280`）

- [ ] **Step 1: 写统计仓库测试**

`__tests__/stats-repo.test.ts`：
```ts
import { createAccount } from '../src/db/repositories/accounts';
import { createCategory, setCategoryArchived } from '../src/db/repositories/categories';
import {
  getCategoryBreakdown, getDailyExpenseSeries, getMonthlyTrend, listCategoryTransactions,
} from '../src/db/repositories/stats';
import { createTransaction } from '../src/db/repositories/transactions';
import { createTestDb } from './helpers/testDb';

async function setup() {
  const { db } = await createTestDb();
  const cash = createAccount(db, { name: '现金', type: 'cash', initialBalance: 0 });
  const food = createCategory(db, { name: '餐饮', kind: 'expense', icon: '🍜', color: '#F76808' });
  const lunch = createCategory(db, { name: '午餐', kind: 'expense', parentId: food.id });
  const transport = createCategory(db, { name: '交通', kind: 'expense', icon: '🚌', color: '#3B6CF6' });
  const salary = createCategory(db, { name: '工资', kind: 'income' });
  const expense = (amount: number, categoryId: string, occurredAt: string) =>
    createTransaction(db, { type: 'expense', amount, categoryId, accountId: cash.id, toAccountId: null, occurredAt });
  return { db, cash, food, lunch, transport, salary, expense };
}

describe('stats 仓库', () => {
  it('分类占比：二级分类归并到一级、收入/支出分开、按金额降序、百分比保留 1 位', async () => {
    const { db, food, lunch, transport, salary, expense, cash } = await setup();
    expense(2500, lunch.id, '2026-12-01T12:00:00');
    expense(1500, food.id, '2026-12-02T12:00:00');
    expense(1000, transport.id, '2026-12-03T12:00:00');
    createTransaction(db, { type: 'income', amount: 5000, categoryId: salary.id, accountId: cash.id, toAccountId: null, occurredAt: '2026-12-05T09:00:00' });
    expense(999, food.id, '2027-01-01T00:00:00'); // 范围外

    const expenseStats = getCategoryBreakdown(db, '2026-12-01T00:00:00', '2027-01-01T00:00:00', 'expense');
    expect(expenseStats).toEqual([
      { categoryId: food.id, name: '餐饮', icon: '🍜', color: '#F76808', amount: 4000, percent: 80 },
      { categoryId: transport.id, name: '交通', icon: '🚌', color: '#3B6CF6', amount: 1000, percent: 20 },
    ]);
    const incomeStats = getCategoryBreakdown(db, '2026-12-01T00:00:00', '2027-01-01T00:00:00', 'income');
    expect(incomeStats).toHaveLength(1);
    expect(incomeStats[0]).toMatchObject({ categoryId: salary.id, amount: 5000, percent: 100 });
  });

  it('已归档分类的历史流水仍计入占比', async () => {
    const { db, transport, expense } = await setup();
    expense(1000, transport.id, '2026-12-03T12:00:00');
    setCategoryArchived(db, transport.id, true);
    expect(getCategoryBreakdown(db, '2026-12-01T00:00:00', '2027-01-01T00:00:00', 'expense')[0]).toMatchObject({ categoryId: transport.id, amount: 1000 });
  });

  it('月度趋势 12 个月，转账不计入', async () => {
    const { db, food, expense, cash } = await setup();
    const card = createAccount(db, { name: '银行卡', type: 'debit', initialBalance: 0 });
    expense(2500, food.id, '2026-02-10T12:00:00');
    createTransaction(db, { type: 'transfer', amount: 9999, categoryId: null, accountId: cash.id, toAccountId: card.id, occurredAt: '2026-02-11T12:00:00' });
    const trend = getMonthlyTrend(db, '2026');
    expect(trend).toHaveLength(12);
    expect(trend[1]).toEqual({ month: '2026-02', income: 0, expense: 2500 });
    expect(trend[0]).toEqual({ month: '2026-01', income: 0, expense: 0 });
  });

  it('每日支出序列：当月每天一项，只统计支出', async () => {
    const { db, food, expense } = await setup();
    expense(2500, food.id, '2026-12-01T12:00:00');
    expense(500, food.id, '2026-12-01T18:00:00');
    expense(800, food.id, '2026-12-25T08:00:00');
    const series = getDailyExpenseSeries(db, '2026-12');
    expect(series).toHaveLength(31);
    expect(series[0]).toEqual({ day: '1', amount: 3000 });
    expect(series[24]).toEqual({ day: '25', amount: 800 });
    expect(series[30]).toEqual({ day: '31', amount: 0 });
    expect(getDailyExpenseSeries(db, '2026-02')).toHaveLength(28);
  });

  it('分类下钻包含子分类流水且按时间降序', async () => {
    const { db, food, lunch, transport, expense } = await setup();
    const a = expense(2500, lunch.id, '2026-12-01T12:00:00');
    const b = expense(1500, food.id, '2026-12-02T12:00:00');
    expense(1000, transport.id, '2026-12-03T12:00:00');
    const rows = listCategoryTransactions(db, '2026-12-01T00:00:00', '2027-01-01T00:00:00', food.id);
    expect(rows.map((r) => r.id)).toEqual([b.id, a.id]);
  });
});
```

- [ ] **Step 2: 写图表数据测试**

`__tests__/chart-data.test.ts`：
```ts
import { toDailyBarData, toMonthlyBarData, toPieData } from '../src/features/stats/chartData';

describe('chartData', () => {
  it('月度柱状图：分转元，标签为 N月', () => {
    const data = toMonthlyBarData(
      Array.from({ length: 12 }, (_, i) => ({ month: `2026-${String(i + 1).padStart(2, '0')}`, income: 0, expense: (i + 1) * 100 })),
      'expense',
    );
    expect(data).toHaveLength(12);
    expect(data[0]).toEqual({ value: 1, label: '1月' });
    expect(data[11]).toEqual({ value: 12, label: '12月' });
  });

  it('收入口径', () => {
    expect(toMonthlyBarData([{ month: '2026-01', income: 2550, expense: 0 }], 'income')[0]).toEqual({ value: 25.5, label: '1月' });
  });

  it('每日柱状图：只在 1 号和 5 的倍数给标签', () => {
    const data = toDailyBarData(Array.from({ length: 7 }, (_, i) => ({ day: String(i + 1), amount: 100 })));
    expect(data.map((d) => d.label)).toEqual(['1', '', '', '', '5', '', '']);
    expect(data[0].value).toBe(1);
  });

  it('分类饼图：不超过上限时全部保留', () => {
    const slices = toPieData([
      { categoryId: 'a', name: '餐饮', icon: '🍜', color: '#F76808', amount: 3000, percent: 60 },
      { categoryId: 'b', name: '交通', icon: '🚌', color: '#3B6CF6', amount: 2000, percent: 40 },
    ]);
    expect(slices).toEqual([
      { value: 30, color: '#F76808', text: '60%', name: '餐饮', percent: 60 },
      { value: 20, color: '#3B6CF6', text: '40%', name: '交通', percent: 40 },
    ]);
  });

  it('分类饼图：超过上限时末尾合并为其他', () => {
    const stats = ['A', 'B', 'C', 'D', 'E', 'F'].map((name, i) => ({
      categoryId: name, name, icon: '📦', color: '#111111', amount: (6 - i) * 1000, percent: (6 - i) * 100 / 21,
    }));
    const slices = toPieData(stats, 4);
    expect(slices).toHaveLength(4);
    expect(slices.slice(0, 3).map((s) => s.name)).toEqual(['A', 'B', 'C']);
    expect(slices[3]).toMatchObject({ name: '其他', color: '#6B7280', value: 60 });
    expect(slices[3].percent).toBeCloseTo((3 + 2 + 1) * 100 / 21, 0);
  });
});
```

- [ ] **Step 3: 运行确认失败**

Run: `npx jest __tests__/stats-repo.test.ts __tests__/chart-data.test.ts`
Expected: FAIL，模块不存在

- [ ] **Step 4: 实现**

`src/features/categories/tree.ts` 追加：
```ts
export function categoryWithDescendantIds(categories: Category[], rootId: string): string[] {
  return [rootId, ...categories.filter((c) => c.parentId === rootId).map((c) => c.id)];
}
```

`src/db/repositories/transactions.ts`：`listTransactionsByRange` 改为带可选过滤（其余逻辑不变）：
```ts
import { and, desc, eq, gte, inArray, lt, sql } from 'drizzle-orm';

export interface TransactionRangeFilter {
  categoryIds?: string[];
  type?: 'expense' | 'income';
}

export function listTransactionsByRange(
  db: AppDb,
  startIso: string,
  endIso: string,
  filter: TransactionRangeFilter = {},
): TransactionListItem[] {
  const conditions = [gte(transactions.occurredAt, startIso), lt(transactions.occurredAt, endIso)];
  if (filter.type) conditions.push(eq(transactions.type, filter.type));
  if (filter.categoryIds && filter.categoryIds.length > 0) conditions.push(inArray(transactions.categoryId, filter.categoryIds));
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
    .where(and(...conditions))
    .orderBy(desc(transactions.occurredAt), desc(transactions.createdAt))
    .all() as TransactionListItem[];
}
```
（如果 `filter.categoryIds` 为空数组，不要加条件，避免 `inArray` 空列表语义问题。）

`src/db/repositories/stats.ts`：
```ts
import { and, eq, gte, lt } from 'drizzle-orm';
import { transactions } from '../schema';
import type { AppDb, CategoryKind, TransactionListItem } from '../types';
import { listCategories } from './categories';
import { listTransactionsByRange, getMonthSummary } from './transactions';
import { categoryWithDescendantIds } from '../../features/categories/tree';
import { monthRange } from '../../lib/date';

export interface CategoryStat {
  categoryId: string | null;
  name: string;
  icon: string;
  color: string;
  amount: number;
  percent: number;
}

export interface MonthTrendPoint {
  month: string;
  income: number;
  expense: number;
}

export interface DailyPoint {
  day: string;
  amount: number;
}

export function getCategoryBreakdown(db: AppDb, startIso: string, endIso: string, kind: CategoryKind): CategoryStat[] {
  const allCategories = listCategories(db);
  const byId = new Map(allCategories.map((c) => [c.id, c]));
  const rows = db
    .select({ amount: transactions.amount, categoryId: transactions.categoryId })
    .from(transactions)
    .where(and(eq(transactions.type, kind), gte(transactions.occurredAt, startIso), lt(transactions.occurredAt, endIso)))
    .all();
  const totals = new Map<string, number>();
  let total = 0;
  for (const row of rows) {
    const cat = row.categoryId ? byId.get(row.categoryId) : undefined;
    const root = cat ? (cat.parentId ? byId.get(cat.parentId) ?? cat : cat) : undefined;
    const key = root ? root.id : '__none__';
    totals.set(key, (totals.get(key) ?? 0) + row.amount);
    total += row.amount;
  }
  return [...totals.entries()]
    .map(([key, amount]) => {
      const root = key === '__none__' ? undefined : byId.get(key);
      return {
        categoryId: root ? root.id : null,
        name: root ? root.name : '未分类',
        icon: root ? root.icon : '📦',
        color: root ? root.color : '#6B7280',
        amount,
        percent: total > 0 ? Math.round((amount / total) * 1000) / 10 : 0,
      };
    })
    .sort((a, b) => b.amount - a.amount);
}

export function getMonthlyTrend(db: AppDb, year: string): MonthTrendPoint[] {
  return Array.from({ length: 12 }, (_, i) => {
    const month = `${year}-${String(i + 1).padStart(2, '0')}`;
    const summary = getMonthSummary(db, month);
    return { month, income: summary.income, expense: summary.expense };
  });
}

export function getDailyExpenseSeries(db: AppDb, monthKey: string): DailyPoint[] {
  const { startIso, endIso } = monthRange(monthKey);
  const rows = db
    .select({ occurredAt: transactions.occurredAt, amount: transactions.amount })
    .from(transactions)
    .where(and(eq(transactions.type, 'expense'), gte(transactions.occurredAt, startIso), lt(transactions.occurredAt, endIso)))
    .all();
  const daysInMonth = new Date(Number(monthKey.slice(0, 4)), Number(monthKey.slice(5, 7)), 0).getDate();
  const sums = new Array<number>(daysInMonth).fill(0);
  for (const row of rows) {
    const day = Number(row.occurredAt.slice(8, 10));
    if (day >= 1 && day <= daysInMonth) sums[day - 1] += row.amount;
  }
  return sums.map((amount, i) => ({ day: String(i + 1), amount }));
}

export function listCategoryTransactions(db: AppDb, startIso: string, endIso: string, rootCategoryId: string): TransactionListItem[] {
  const ids = categoryWithDescendantIds(listCategories(db), rootCategoryId);
  return listTransactionsByRange(db, startIso, endIso, { categoryIds: ids });
}
```

`src/features/stats/chartData.ts`：
```ts
import type { CategoryStat, DailyPoint, MonthTrendPoint } from '../../db/repositories/stats';

export interface BarDatum {
  value: number;
  label: string;
}

/** 图表库入参使用「元」：这里把整数分换算成元（仅展示用，不回写数据库）。 */
export function toMonthlyBarData(points: MonthTrendPoint[], kind: 'income' | 'expense'): BarDatum[] {
  return points.map((p) => ({ value: p[kind] / 100, label: `${Number(p.month.slice(5, 7))}月` }));
}

export function toDailyBarData(points: DailyPoint[]): BarDatum[] {
  return points.map((p) => ({
    value: p.amount / 100,
    label: p.day === '1' || Number(p.day) % 5 === 0 ? p.day : '',
  }));
}

export interface PieSlice {
  value: number;
  color: string;
  text: string;
  name: string;
  percent: number;
}

export function toPieData(stats: CategoryStat[], maxSlices = 5): PieSlice[] {
  if (stats.length <= maxSlices) {
    return stats.map((s) => ({ value: s.amount / 100, color: s.color, text: `${s.percent}%`, name: s.name, percent: s.percent }));
  }
  const head = stats.slice(0, maxSlices - 1);
  const rest = stats.slice(maxSlices - 1);
  const restAmount = rest.reduce((sum, s) => sum + s.amount, 0);
  const restPercent = Math.round(rest.reduce((sum, s) => sum + s.percent, 0) * 10) / 10;
  return [
    ...head.map((s) => ({ value: s.amount / 100, color: s.color, text: `${s.percent}%`, name: s.name, percent: s.percent })),
    { value: restAmount / 100, color: '#6B7280', text: `${restPercent}%`, name: '其他', percent: restPercent },
  ];
}
```

- [ ] **Step 5: 运行并提交**

Run: `npx jest __tests__/stats-repo.test.ts __tests__/chart-data.test.ts __tests__/transactions-repo.test.ts && npm run typecheck`
Expected: PASS

```bash
git add -A && git commit -m "feat: 添加统计查询、分类下钻与图表数据转换"
```

---

### Task 6: 预算仓库与进度计算

**Files:**
- Create: `src/db/repositories/budgets.ts`、`__tests__/budgets-repo.test.ts`

**Interfaces:**
- Consumes: `budgets` 表、`getMonthSummary`/`listTransactionsByRange`（带 `type: 'expense'`）、`listCategories`/`getCategory`
- Produces:
  - `type BudgetStatus = 'ok' | 'warning' | 'exceeded'`
  - `interface BudgetProgressItem { budget: Budget; category: Category | null; spent: number; remaining: number; ratio: number; status: BudgetStatus }`
  - `interface BudgetOverview { month: string; total: BudgetProgressItem | null; categories: BudgetProgressItem[] }`
  - `listBudgets(db, month): Budget[]`（总预算在前，其余按创建时间）
  - `getBudget(db, id): Budget | null`
  - `saveBudget(db, input): Budget`（校验：月份 `YYYY-MM`、金额正整数分、分类存在 / 为支出分类 / 为一级分类；同月同分类（含 `categoryId = null` 的总预算）已存在则更新金额，否则插入）
  - `deleteBudget(db, id): void`（不存在抛 `预算不存在`）
  - `getBudgetOverview(db, month): BudgetOverview`（总预算 spent = 当月支出总额；分类预算 spent = 该一级分类及其直接子分类的当月支出之和；`status`：`spent > amount` → `exceeded`，否则 `ratio >= 0.8` → `warning`，否则 `ok`；`remaining = amount - spent` 可为负）

- [ ] **Step 1: 写失败测试**

`__tests__/budgets-repo.test.ts`：
```ts
import { createAccount } from '../src/db/repositories/accounts';
import { createCategory } from '../src/db/repositories/categories';
import {
  deleteBudget, getBudget, getBudgetOverview, listBudgets, saveBudget,
} from '../src/db/repositories/budgets';
import { createTransaction } from '../src/db/repositories/transactions';
import { createTestDb } from './helpers/testDb';

async function setup() {
  const { db } = await createTestDb();
  const cash = createAccount(db, { name: '现金', type: 'cash', initialBalance: 0 });
  const food = createCategory(db, { name: '餐饮', kind: 'expense' });
  const lunch = createCategory(db, { name: '午餐', kind: 'expense', parentId: food.id });
  const transport = createCategory(db, { name: '交通', kind: 'expense' });
  const salary = createCategory(db, { name: '工资', kind: 'income' });
  const spend = (amount: number, categoryId: string, occurredAt = '2026-12-10T12:00:00') =>
    createTransaction(db, { type: 'expense', amount, categoryId, accountId: cash.id, toAccountId: null, occurredAt });
  return { db, cash, food, lunch, transport, salary, spend };
}

describe('budgets 仓库', () => {
  it('校验输入', async () => {
    const { db, food, lunch, salary } = await setup();
    expect(() => saveBudget(db, { month: '2026-13', categoryId: null, amount: 100 })).toThrow('月份格式不正确');
    expect(() => saveBudget(db, { month: '2026-12', categoryId: null, amount: 0 })).toThrow('预算金额必须大于 0');
    expect(() => saveBudget(db, { month: '2026-12', categoryId: null, amount: 1.5 })).toThrow('预算金额必须大于 0');
    expect(() => saveBudget(db, { month: '2026-12', categoryId: 'missing', amount: 100 })).toThrow('分类不存在');
    expect(() => saveBudget(db, { month: '2026-12', categoryId: salary.id, amount: 100 })).toThrow('只能为支出分类设置预算');
    expect(() => saveBudget(db, { month: '2026-12', categoryId: lunch.id, amount: 100 })).toThrow('只能为一级支出分类设置预算');
    expect(saveBudget(db, { month: '2026-12', categoryId: null, amount: 100000 }).month).toBe('2026-12');
    expect(listBudgets(db, '2026-12')).toHaveLength(1);
  });

  it('同月同分类重复保存为更新金额；总预算与分类预算互不冲突', async () => {
    const { db, food } = await setup();
    const total = saveBudget(db, { month: '2026-12', categoryId: null, amount: 100000 });
    const again = saveBudget(db, { month: '2026-12', categoryId: null, amount: 200000 });
    expect(again.id).toBe(total.id);
    const cat = saveBudget(db, { month: '2026-12', categoryId: food.id, amount: 50000 });
    expect(listBudgets(db, '2026-12').map((b) => b.id)).toEqual([total.id, cat.id]);
    expect(getBudget(db, total.id)?.amount).toBe(200000);
    expect(saveBudget(db, { month: '2027-01', categoryId: null, amount: 1 })).not.toBeNull();
  });

  it('删除预算；不存在时抛错', async () => {
    const { db } = await setup();
    const b = saveBudget(db, { month: '2026-12', categoryId: null, amount: 1000 });
    deleteBudget(db, b.id);
    expect(getBudget(db, b.id)).toBeNull();
    expect(() => deleteBudget(db, 'missing')).toThrow('预算不存在');
  });

  it('进度：总预算按当月支出，分类预算含子分类，状态阈值正确', async () => {
    const { db, food, lunch, transport, spend } = await setup();
    spend(6000, lunch.id); // 餐饮合计
    spend(4000, food.id);
    spend(3000, transport.id);
    spend(999, food.id, '2027-01-05T12:00:00'); // 范围外
    const total = saveBudget(db, { month: '2026-12', categoryId: null, amount: 20000 });
    const foodBudget = saveBudget(db, { month: '2026-12', categoryId: food.id, amount: 10000 });
    const transportBudget = saveBudget(db, { month: '2026-12', categoryId: transport.id, amount: 1000 });
    const overview = getBudgetOverview(db, '2026-12');
    expect(overview.total?.budget.id).toBe(total.id);
    expect(overview.total).toMatchObject({ spent: 13000, remaining: 7000, status: 'ok' });
    expect(overview.total?.ratio).toBeCloseTo(0.65);
    const foodItem = overview.categories.find((c) => c.budget.id === foodBudget.id);
    expect(foodItem).toMatchObject({ spent: 10000, remaining: 0, ratio: 1, status: 'warning' });
    const transportItem = overview.categories.find((c) => c.budget.id === transportBudget.id);
    expect(transportItem).toMatchObject({ spent: 3000, remaining: -2000, status: 'exceeded' });
  });

  it('达到 80% 为 warning，超过 100% 为 exceeded，无预算时为 null/空', async () => {
    const { db, food, spend } = await setup();
    expect(getBudgetOverview(db, '2026-12')).toEqual({ month: '2026-12', total: null, categories: [] });
    saveBudget(db, { month: '2026-12', categoryId: food.id, amount: 10000 });
    spend(7999, food.id);
    expect(getBudgetOverview(db, '2026-12').categories[0].status).toBe('ok');
    spend(1, food.id);
    expect(getBudgetOverview(db, '2026-12').categories[0].status).toBe('warning');
    spend(2001, food.id);
    expect(getBudgetOverview(db, '2026-12').categories[0].status).toBe('exceeded');
  });
});
```

- [ ] **Step 2: 运行确认失败**

Run: `npx jest __tests__/budgets-repo.test.ts`
Expected: FAIL，模块不存在

- [ ] **Step 3: 实现 src/db/repositories/budgets.ts**

```ts
import { and, eq, isNull } from 'drizzle-orm';
import { budgets } from '../schema';
import type { AppDb, Budget, BudgetInput, Category } from '../types';
import { newId } from '../../lib/id';
import { monthRange, toLocalIso } from '../../lib/date';
import { getCategory, listCategories } from './categories';
import { listTransactionsByRange } from './transactions';

export type BudgetStatus = 'ok' | 'warning' | 'exceeded';

export interface BudgetProgressItem {
  budget: Budget;
  category: Category | null;
  spent: number;
  remaining: number;
  ratio: number;
  status: BudgetStatus;
}

export interface BudgetOverview {
  month: string;
  total: BudgetProgressItem | null;
  categories: BudgetProgressItem[];
}

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export function listBudgets(db: AppDb, month: string): Budget[] {
  const rows = db.select().from(budgets).where(eq(budgets.month, month)).all() as Budget[];
  return rows.sort(
    (a, b) => Number(a.categoryId !== null) - Number(b.categoryId !== null) || a.createdAt.localeCompare(b.createdAt),
  );
}

export function getBudget(db: AppDb, id: string): Budget | null {
  return (db.select().from(budgets).where(eq(budgets.id, id)).get() as Budget | undefined) ?? null;
}

export function saveBudget(db: AppDb, input: BudgetInput): Budget {
  if (!MONTH_RE.test(input.month)) throw new Error('月份格式不正确');
  if (!Number.isSafeInteger(input.amount) || input.amount <= 0) throw new Error('预算金额必须大于 0');
  if (input.categoryId) {
    const category = getCategory(db, input.categoryId);
    if (!category) throw new Error('分类不存在');
    if (category.kind !== 'expense') throw new Error('只能为支出分类设置预算');
    if (category.parentId !== null) throw new Error('只能为一级支出分类设置预算');
  }
  const existing = db
    .select()
    .from(budgets)
    .where(
      and(
        eq(budgets.month, input.month),
        input.categoryId ? eq(budgets.categoryId, input.categoryId) : isNull(budgets.categoryId),
      ),
    )
    .get() as Budget | undefined;
  const now = toLocalIso(new Date());
  if (existing) {
    db.update(budgets).set({ amount: input.amount, updatedAt: now }).where(eq(budgets.id, existing.id)).run();
    return { ...existing, amount: input.amount, updatedAt: now };
  }
  const row: Budget = {
    id: newId(), month: input.month, categoryId: input.categoryId, amount: input.amount, createdAt: now, updatedAt: now,
  };
  db.insert(budgets).values(row).run();
  return row;
}

export function deleteBudget(db: AppDb, id: string): void {
  const existing = getBudget(db, id);
  if (!existing) throw new Error('预算不存在');
  db.delete(budgets).where(eq(budgets.id, id)).run();
}

function buildProgress(budget: Budget, category: Category | null, spent: number): BudgetProgressItem {
  const ratio = budget.amount > 0 ? spent / budget.amount : 0;
  const status: BudgetStatus = spent > budget.amount ? 'exceeded' : ratio >= 0.8 ? 'warning' : 'ok';
  return { budget, category, spent, remaining: budget.amount - spent, ratio, status };
}

export function getBudgetOverview(db: AppDb, month: string): BudgetOverview {
  const list = listBudgets(db, month);
  const { startIso, endIso } = monthRange(month);
  const expenseItems = listTransactionsByRange(db, startIso, endIso, { type: 'expense' });
  const expenseCategories = listCategories(db, 'expense');
  const byId = new Map(expenseCategories.map((c) => [c.id, c]));
  let totalExpense = 0;
  const spentByRoot = new Map<string, number>();
  for (const item of expenseItems) {
    totalExpense += item.amount;
    const cat = item.categoryId ? byId.get(item.categoryId) : undefined;
    const rootId = cat ? cat.parentId ?? cat.id : null;
    if (rootId) spentByRoot.set(rootId, (spentByRoot.get(rootId) ?? 0) + item.amount);
  }
  let total: BudgetProgressItem | null = null;
  const categories: BudgetProgressItem[] = [];
  for (const budget of list) {
    if (budget.categoryId === null) {
      total = buildProgress(budget, null, totalExpense);
    } else {
      categories.push(buildProgress(budget, getCategory(db, budget.categoryId), spentByRoot.get(budget.categoryId) ?? 0));
    }
  }
  return { month, total, categories };
}
```

- [ ] **Step 4: 运行并提交**

Run: `npx jest __tests__/budgets-repo.test.ts && npm run typecheck`
Expected: PASS

```bash
git add -A && git commit -m "feat: 添加预算仓库与进度计算"
```

---

### Task 7: 预算提醒（阈值告警、通知与入口）

**Files:**
- Create: `src/features/budget/alerts.ts`、`notify.ts`、`trigger.ts`
- Create: `__tests__/budget-alerts.test.ts`、`__tests__/budget-trigger.test.ts`

**Interfaces:**
- Consumes: `getBudgetOverview`、`getSetting`/`setSetting`、`formatYuan`
- Produces:
  - `interface BudgetAlert { key: string; budgetId: string; level: 'warning' | 'exceeded'; title: string; body: string }`
  - `collectBudgetAlerts(overview: BudgetOverview): BudgetAlert[]`（只对 `status` 为 warning/exceeded 的项各产出一条；key 为 `${month}:${budgetId}:${level}`；标题 `预算提醒`；正文：超标 `本月总预算已超支 ¥xx.xx（已用 120%）` / `「餐饮」预算已超支 ¥xx.xx（已用 130%）`，预警 `本月总预算已使用 85%` / `「餐饮」预算已使用 85%`，百分比四舍五入取整）
  - `checkBudgetAlerts(db, month, send): Promise<BudgetAlert[]>`（逐条检查 settings 键 `budget_alert:${alert.key}`，未发送过则 `await send(alert)` 后写入 `'1'`；已发送过跳过）
  - `ensureNotificationPermission(): Promise<boolean>`、`sendBudgetAlertNotification(alert, reminderTime, now?): Promise<boolean>`（动态 `import('expo-notifications')`，任何异常返回 false；用 `getPermissionsAsync` 判断已授权后 `scheduleNotificationAsync`，trigger `{ type: SchedulableTriggerInputTypes.DATE, date }`，`date = nextReminderDate(now, parseReminderTime(reminderTime))`，时间非法则用 `now`）
  - `DEFAULT_REMINDER_TIME = '20:00'`、`triggerBudgetAlerts(db, month, now?): Promise<number>`（`budget_reminder_enabled === '0'` 直接返回 0；读 `budget_reminder_time` 默认 20:00；动态导入 `./notify` 并调用 `checkBudgetAlerts`；整体 try/catch 吞掉异常返回 0）

- [ ] **Step 1: 写告警测试**

`__tests__/budget-alerts.test.ts`：
```ts
import { createAccount } from '../src/db/repositories/accounts';
import { createCategory } from '../src/db/repositories/categories';
import { getBudgetOverview, saveBudget } from '../src/db/repositories/budgets';
import { createTransaction } from '../src/db/repositories/transactions';
import { checkBudgetAlerts, collectBudgetAlerts } from '../src/features/budget/alerts';
import { createTestDb } from './helpers/testDb';

async function setup() {
  const { db } = await createTestDb();
  const cash = createAccount(db, { name: '现金', type: 'cash', initialBalance: 0 });
  const food = createCategory(db, { name: '餐饮', kind: 'expense' });
  const spend = (amount: number, categoryId: string) =>
    createTransaction(db, { type: 'expense', amount, categoryId, accountId: cash.id, toAccountId: null, occurredAt: '2026-12-10T12:00:00' });
  return { db, cash, food, spend };
}

describe('预算提醒', () => {
  it('80% 预警与超支文案', async () => {
    const { db, food, spend } = await setup();
    saveBudget(db, { month: '2026-12', categoryId: null, amount: 10000 });
    saveBudget(db, { month: '2026-12', categoryId: food.id, amount: 10000 });
    spend(8500, food.id);
    const alerts = collectBudgetAlerts(getBudgetOverview(db, '2026-12'));
    expect(alerts).toHaveLength(2);
    expect(alerts[0]).toMatchObject({ level: 'warning', title: '预算提醒', body: '本月总预算已使用 85%' });
    expect(alerts[1].body).toBe('「餐饮」预算已使用 85%');
    spend(3000, food.id); // 合计 11500 → 总预算 115% 超支、餐饮 115% 超支
    const over = collectBudgetAlerts(getBudgetOverview(db, '2026-12'));
    expect(over.map((a) => a.level)).toEqual(['exceeded', 'exceeded']);
    expect(over[0].body).toBe('本月总预算已超支 ¥15.00（已用 115%）');
    expect(over[1].body).toBe('「餐饮」预算已超支 ¥15.00（已用 115%）');
  });

  it('同一阈值只发送一次；升级到超支再发一次', async () => {
    const { db, food, spend } = await setup();
    saveBudget(db, { month: '2026-12', categoryId: null, amount: 10000 });
    spend(8500, food.id);
    const send = jest.fn();
    const first = await checkBudgetAlerts(db, '2026-12', send);
    expect(first).toHaveLength(1);
    expect(send).toHaveBeenCalledTimes(1);
    expect(await checkBudgetAlerts(db, '2026-12', send)).toHaveLength(0);
    expect(send).toHaveBeenCalledTimes(1);
    spend(2000, food.id);
    const second = await checkBudgetAlerts(db, '2026-12', send);
    expect(second).toHaveLength(1);
    expect(second[0].level).toBe('exceeded');
    expect(send).toHaveBeenCalledTimes(2);
    expect(await checkBudgetAlerts(db, '2026-12', send)).toHaveLength(0);
  });

  it('没有预算或未触发阈值时不发送', async () => {
    const { db, food, spend } = await setup();
    const send = jest.fn();
    expect(await checkBudgetAlerts(db, '2026-12', send)).toHaveLength(0);
    saveBudget(db, { month: '2026-12', categoryId: food.id, amount: 10000 });
    spend(5000, food.id);
    expect(await checkBudgetAlerts(db, '2026-12', send)).toHaveLength(0);
    expect(send).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: 写入口测试**

`__tests__/budget-trigger.test.ts`：
```ts
import { createAccount } from '../src/db/repositories/accounts';
import { createCategory } from '../src/db/repositories/categories';
import { saveBudget } from '../src/db/repositories/budgets';
import { setSetting, getSetting } from '../src/db/repositories/settings';
import { createTransaction } from '../src/db/repositories/transactions';
import { triggerBudgetAlerts } from '../src/features/budget/trigger';
import { createTestDb } from './helpers/testDb';

const mockSend = jest.fn();
jest.mock('../src/features/budget/notify', () => ({
  sendBudgetAlertNotification: (...args: unknown[]) => mockSend(...args),
}));

describe('triggerBudgetAlerts', () => {
  beforeEach(() => mockSend.mockReset().mockResolvedValue(true));

  it('超过阈值时调用通知并记录已提醒；关闭提醒时不发送', async () => {
    const { db } = await createTestDb();
    const cash = createAccount(db, { name: '现金', type: 'cash', initialBalance: 0 });
    const food = createCategory(db, { name: '餐饮', kind: 'expense' });
    createTransaction(db, { type: 'expense', amount: 9000, categoryId: food.id, accountId: cash.id, toAccountId: null, occurredAt: '2026-12-10T12:00:00' });
    saveBudget(db, { month: '2026-12', categoryId: null, amount: 10000 });
    expect(await triggerBudgetAlerts(db, '2026-12')).toBe(1);
    expect(mockSend).toHaveBeenCalledTimes(1);
    expect(mockSend.mock.calls[0][1]).toBe('20:00');
    expect(getSetting(db, 'budget_alert:2026-12:' + (await import('../src/db/repositories/budgets')).listBudgets(db, '2026-12')[0].id + ':warning')).toBe('1');
    expect(await triggerBudgetAlerts(db, '2026-12')).toBe(0);
  });

  it('读取自定义提醒时间；关闭开关后不发送', async () => {
    const { db } = await createTestDb();
    const cash = createAccount(db, { name: '现金', type: 'cash', initialBalance: 0 });
    const food = createCategory(db, { name: '餐饮', kind: 'expense' });
    createTransaction(db, { type: 'expense', amount: 9000, categoryId: food.id, accountId: cash.id, toAccountId: null, occurredAt: '2026-12-10T12:00:00' });
    saveBudget(db, { month: '2026-12', categoryId: null, amount: 10000 });
    setSetting(db, 'budget_reminder_time', '09:30');
    setSetting(db, 'budget_reminder_enabled', '0');
    expect(await triggerBudgetAlerts(db, '2026-12')).toBe(0);
    expect(mockSend).not.toHaveBeenCalled();
    setSetting(db, 'budget_reminder_enabled', '1');
    expect(await triggerBudgetAlerts(db, '2026-12')).toBe(1);
    expect(mockSend.mock.calls[0][1]).toBe('09:30');
  });
});
```

- [ ] **Step 3: 运行确认失败**

Run: `npx jest __tests__/budget-alerts.test.ts __tests__/budget-trigger.test.ts`
Expected: FAIL，模块不存在

- [ ] **Step 4: 实现三个文件**

`src/features/budget/alerts.ts`：
```ts
import type { AppDb } from '../../db/types';
import { getBudgetOverview, type BudgetOverview, type BudgetProgressItem } from '../../db/repositories/budgets';
import { getSetting, setSetting } from '../../db/repositories/settings';
import { formatYuan } from '../../lib/money';

export interface BudgetAlert {
  key: string;
  budgetId: string;
  level: 'warning' | 'exceeded';
  title: string;
  body: string;
}

function labelOf(item: BudgetProgressItem): string {
  return item.category ? `「${item.category.name}」` : '本月总';
}

export function collectBudgetAlerts(overview: BudgetOverview): BudgetAlert[] {
  const items = [...(overview.total ? [overview.total] : []), ...overview.categories];
  const alerts: BudgetAlert[] = [];
  for (const item of items) {
    if (item.status === 'ok') continue;
    const level = item.status;
    const percent = Math.round(item.ratio * 100);
    const body =
      level === 'exceeded'
        ? `${labelOf(item)}预算已超支 ${formatYuan(-item.remaining)}（已用 ${percent}%）`
        : `${labelOf(item)}预算已使用 ${percent}%`;
    alerts.push({
      key: `${overview.month}:${item.budget.id}:${level}`,
      budgetId: item.budget.id,
      level,
      title: '预算提醒',
      body,
    });
  }
  return alerts;
}

export async function checkBudgetAlerts(
  db: AppDb,
  month: string,
  send: (alert: BudgetAlert) => void | Promise<void>,
): Promise<BudgetAlert[]> {
  const sent: BudgetAlert[] = [];
  for (const alert of collectBudgetAlerts(getBudgetOverview(db, month))) {
    const settingKey = `budget_alert:${alert.key}`;
    if (getSetting(db, settingKey) === '1') continue;
    await send(alert);
    setSetting(db, settingKey, '1');
    sent.push(alert);
  }
  return sent;
}
```

`src/features/budget/notify.ts`：
```ts
import type { BudgetAlert } from './alerts';
import { nextReminderDate, parseReminderTime } from './time';

type NotificationsModule = typeof import('expo-notifications');

async function loadNotifications(): Promise<NotificationsModule | null> {
  try {
    return await import('expo-notifications');
  } catch {
    return null;
  }
}

export async function ensureNotificationPermission(): Promise<boolean> {
  const Notifications = await loadNotifications();
  if (!Notifications) return false;
  try {
    const current = await Notifications.getPermissionsAsync();
    if (current.granted) return true;
    const requested = await Notifications.requestPermissionsAsync();
    return requested.granted;
  } catch {
    return false;
  }
}

export async function sendBudgetAlertNotification(alert: BudgetAlert, reminderTime: string, now: Date = new Date()): Promise<boolean> {
  const Notifications = await loadNotifications();
  if (!Notifications) return false;
  try {
    const permissions = await Notifications.getPermissionsAsync();
    if (!permissions.granted) return false;
    const parsed = parseReminderTime(reminderTime);
    const date = parsed ? nextReminderDate(now, parsed) : now;
    await Notifications.scheduleNotificationAsync({
      content: { title: alert.title, body: alert.body },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date },
    });
    return true;
  } catch {
    return false;
  }
}
```

`src/features/budget/trigger.ts`：
```ts
import type { AppDb } from '../../db/types';
import { getSetting } from '../../db/repositories/settings';
import { checkBudgetAlerts } from './alerts';

export const DEFAULT_REMINDER_TIME = '20:00';

/** 预算提醒入口：任何异常都不影响记账主流程。 */
export async function triggerBudgetAlerts(db: AppDb, month: string, now: Date = new Date()): Promise<number> {
  try {
    if (getSetting(db, 'budget_reminder_enabled') === '0') return 0;
    const reminderTime = getSetting(db, 'budget_reminder_time') ?? DEFAULT_REMINDER_TIME;
    const { sendBudgetAlertNotification } = await import('./notify');
    const sent = await checkBudgetAlerts(db, month, async (alert) => {
      await sendBudgetAlertNotification(alert, reminderTime, now);
    });
    return sent.length;
  } catch {
    return 0;
  }
}
```

- [ ] **Step 5: 运行并提交**

Run: `npx jest __tests__/budget-alerts.test.ts __tests__/budget-trigger.test.ts && npm run typecheck`
Expected: PASS

```bash
git add -A && git commit -m "feat: 添加预算阈值告警、本地通知与触发入口"
```

---

### Task 8: 进度条、图表组件与 token

**Files:**
- Modify: `src/theme/tokens.ts`（`colors` 增加 `warning: '#F76808'`）
- Create: `src/components/ProgressBar.tsx`、`src/components/charts/TrendBarChart.tsx`、`src/components/charts/CategoryPieChart.tsx`
- Create: `__tests__/progress-bar.test.tsx`、`__tests__/charts.test.tsx`

**Interfaces:**
- Produces: `ProgressBar({ ratio, color, height? })`；`TrendBarChart({ data, color?, height? })`；`CategoryPieChart({ slices, radius? })`

- [ ] **Step 1: 写组件测试**

`__tests__/progress-bar.test.tsx`：
```tsx
import { render, screen } from '@testing-library/react-native';
import { ProgressBar } from '../src/components/ProgressBar';

describe('ProgressBar', () => {
  it('按比例显示进度与无障碍值', async () => {
    await render(<ProgressBar ratio={0.5} color="#3B6CF6" />);
    expect(screen.getByRole('progressbar').props.accessibilityValue).toEqual({ min: 0, max: 100, now: 50 });
  });

  it('超过 100% 钳制为 100%，非法值按 0', async () => {
    await render(<ProgressBar ratio={1.6} color="#E5484D" />);
    expect(screen.getByRole('progressbar').props.accessibilityValue.now).toBe(100);
  });

  it('NaN 比例为 0', async () => {
    await render(<ProgressBar ratio={Number.NaN} color="#E5484D" />);
    expect(screen.getByRole('progressbar').props.accessibilityValue.now).toBe(0);
  });
});
```

`__tests__/charts.test.tsx`：
```tsx
import { render, screen } from '@testing-library/react-native';
import { TrendBarChart } from '../src/components/charts/TrendBarChart';
import { CategoryPieChart } from '../src/components/charts/CategoryPieChart';

jest.mock('react-native-gifted-charts', () => {
  const React = require('react');
  const { Text } = require('react-native');
  return {
    BarChart: (props: { data: { value: number; label: string }[] }) =>
      React.createElement(Text, { testID: 'bar-chart' }, JSON.stringify(props.data)),
    PieChart: (props: { data: { value: number; color: string }[] }) =>
      React.createElement(Text, { testID: 'pie-chart' }, JSON.stringify(props.data)),
  };
});

describe('图表组件', () => {
  it('TrendBarChart 把数据传给 BarChart', async () => {
    await render(<TrendBarChart data={[{ value: 25, label: '1月' }]} />);
    expect(screen.getByTestId('bar-chart').props.children).toBe(JSON.stringify([{ value: 25, label: '1月' }]));
  });

  it('CategoryPieChart 把占比数据传给 PieChart', async () => {
    await render(<CategoryPieChart slices={[{ value: 30, color: '#F76808', text: '60%', name: '餐饮', percent: 60 }]} />);
    const pie = JSON.parse(screen.getByTestId('pie-chart').props.children);
    expect(pie[0]).toEqual({ value: 30, color: '#F76808', text: '60%' });
  });
});
```

- [ ] **Step 2: 运行确认失败**

Run: `npx jest __tests__/progress-bar.test.tsx __tests__/charts.test.tsx`
Expected: FAIL，模块不存在

- [ ] **Step 3: 实现**

`src/theme/tokens.ts` 的 `colors` 对象里加一行 `warning: '#F76808',`。

`src/components/ProgressBar.tsx`：
```tsx
import { StyleSheet, View } from 'react-native';
import { colors } from '@/theme/tokens';

export function ProgressBar({ ratio, color, height = 8 }: { ratio: number; color: string; height?: number }) {
  const safe = Number.isFinite(ratio) ? Math.max(0, Math.min(1, ratio)) : 0;
  const pct = Math.round(safe * 100);
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: 100, now: pct }}
      style={[styles.track, { height, borderRadius: height / 2 }]}
    >
      <View style={[styles.fill, { width: `${pct}%`, backgroundColor: color, borderRadius: height / 2 }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  track: { width: '100%', backgroundColor: colors.border, overflow: 'hidden' },
  fill: { height: '100%' },
});
```

`src/components/charts/TrendBarChart.tsx`：
```tsx
import { BarChart } from 'react-native-gifted-charts';
import type { BarDatum } from '@/features/stats/chartData';
import { colors } from '@/theme/tokens';

export function TrendBarChart({ data, color = colors.primary, height = 170 }: { data: BarDatum[]; color?: string; height?: number }) {
  const count = Math.max(data.length, 1);
  const spacing = count > 20 ? 1 : 8;
  const barWidth = Math.max(3, Math.floor((260 - (count - 1) * spacing) / count));
  return (
    <BarChart
      data={data}
      width={280}
      height={height}
      barWidth={barWidth}
      spacing={spacing}
      initialSpacing={6}
      frontColor={color}
      barBorderRadius={4}
      noOfSections={3}
      yAxisThickness={0}
      xAxisThickness={1}
      xAxisColor={colors.border}
      yAxisTextStyle={{ color: colors.textSecondary, fontSize: 10 }}
      xAxisLabelTextStyle={{ color: colors.textSecondary, fontSize: 10 }}
      rulesColor={colors.border}
      disablePress
    />
  );
}
```
（如果 gifted-charts 的 props 类型对某个字段报错，按 `node_modules/react-native-gifted-charts/dist/...d.ts` 的实际类型做最小调整并在报告里写明。）

`src/components/charts/CategoryPieChart.tsx`：
```tsx
import { PieChart } from 'react-native-gifted-charts';
import type { PieSlice } from '@/features/stats/chartData';

export function CategoryPieChart({ slices, radius = 80 }: { slices: PieSlice[]; radius?: number }) {
  const data = slices.map((s) => ({ value: s.value, color: s.color, text: s.text }));
  return <PieChart data={data} donut radius={radius} innerRadius={radius * 0.58} showText={false} />;
}
```

- [ ] **Step 4: 运行并提交**

Run: `npx jest __tests__/progress-bar.test.tsx __tests__/charts.test.tsx && npm run typecheck`
Expected: PASS

```bash
git add -A && git commit -m "feat: 添加进度条与统计图表组件"
```

---

### Task 9: 统计页、下钻页与 4 Tab 布局

**Files:**
- Modify: `src/app/(tabs)/_layout.tsx`、`src/app/_layout.tsx`
- Create: `src/app/(tabs)/stats.tsx`、`src/app/stats-detail.tsx`
- Create: `__tests__/stats-screen.test.tsx`、`__tests__/stats-detail.test.tsx`
- Modify: `__tests__/react-compiler-refresh.test.ts`（把统计页/预算页的加载函数加入缓存条件断言）

**Interfaces:**
- Consumes: `getCategoryBreakdown`、`getMonthlyTrend`、`getDailyExpenseSeries`、`listCategoryTransactions`、`getMonthSummary`、`toDailyBarData`、`toMonthlyBarData`、`toPieData`、`TrendBarChart`、`CategoryPieChart`、`ProgressBar`、`SegmentedControl`、`CategoryIcon`、`EmptyState`、`TransactionRow`、`useTapGuard`
- Produces: 路由 `/stats`（Tab）、`/budget`（Tab）、`/stats-detail`（模态，query：`startIso`、`endIso`、`categoryId`、`name`）

- [ ] **Step 1: 更新 Tab 布局**

`src/app/(tabs)/_layout.tsx` 的 `<Tabs>` 子节点改为四个（顺序：账单、统计、预算、我的）：
```tsx
<Tabs.Screen name="index" options={{ title: '账单', tabBarIcon: () => <TabIcon emoji="📒" /> }} />
<Tabs.Screen name="stats" options={{ title: '统计', tabBarIcon: () => <TabIcon emoji="📊" /> }} />
<Tabs.Screen name="budget" options={{ title: '预算', tabBarIcon: () => <TabIcon emoji="🎯" /> }} />
<Tabs.Screen name="mine" options={{ title: '我的', tabBarIcon: () => <TabIcon emoji="👤" /> }} />
```

`src/app/_layout.tsx` 的 `<Stack>` 里追加：
```tsx
<Stack.Screen name="stats-detail" options={{ presentation: 'modal', headerShown: true, title: '分类明细' }} />
<Stack.Screen name="budget-edit" options={{ presentation: 'modal', headerShown: true, title: '预算' }} />
```
（`budget-edit.tsx` 由 Task 10 创建；提前声明 Stack.Screen 不影响类型检查。）

- [ ] **Step 2: 写统计页**

`src/app/(tabs)/stats.tsx`：
```tsx
import { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AmountText } from '@/components/AmountText';
import { CategoryIcon } from '@/components/CategoryIcon';
import { EmptyState } from '@/components/EmptyState';
import { SegmentedControl } from '@/components/SegmentedControl';
import { CategoryPieChart } from '@/components/charts/CategoryPieChart';
import { TrendBarChart } from '@/components/charts/TrendBarChart';
import { useDb } from '@/db/DbProvider';
import { getCategoryBreakdown, getDailyExpenseSeries, getMonthlyTrend, type CategoryStat } from '@/db/repositories/stats';
import { getMonthSummary } from '@/db/repositories/transactions';
import type { AppDb, CategoryKind } from '@/db/types';
import { toDailyBarData, toMonthlyBarData, toPieData, type BarDatum, type PieSlice } from '@/features/stats/chartData';
import { formatMonthTitle, monthKeyOf, monthRange, shiftMonth, shiftYear, toLocalIso, yearKeyOf, yearRange } from '@/lib/date';
import { formatYuan } from '@/lib/money';
import { useTapGuard } from '@/lib/useTapGuard';
import { useLedgerStore } from '@/stores/ledger';
import { colors, radius, spacing } from '@/theme/tokens';

export type StatsMode = 'month' | 'year';

export interface StatsView {
  summary: { income: number; expense: number; balance: number };
  barData: BarDatum[];
  slices: PieSlice[];
  breakdown: CategoryStat[];
  title: string;
  range: { startIso: string; endIso: string };
}

export const EMPTY_STATS_VIEW: StatsView = {
  summary: { income: 0, expense: 0, balance: 0 },
  barData: [],
  slices: [],
  breakdown: [],
  title: '',
  range: { startIso: '', endIso: '' },
};

/** 统计视图读取。revision 必须被函数体真实读取，供 React Compiler 推导缓存依赖。 */
export function loadStatsView(db: AppDb, mode: StatsMode, cursorKey: string, kind: CategoryKind, revision: number): StatsView {
  if (revision < 0) return EMPTY_STATS_VIEW;
  if (mode === 'month') {
    const range = monthRange(cursorKey);
    const summary = getMonthSummary(db, cursorKey);
    const breakdown = getCategoryBreakdown(db, range.startIso, range.endIso, kind);
    return {
      summary,
      barData: toDailyBarData(getDailyExpenseSeries(db, cursorKey)),
      slices: toPieData(breakdown),
      breakdown,
      title: formatMonthTitle(cursorKey),
      range,
    };
  }
  const year = cursorKey;
  const trend = getMonthlyTrend(db, year);
  const summary = trend.reduce(
    (acc, p) => ({ income: acc.income + p.income, expense: acc.expense + p.expense, balance: acc.balance + p.income - p.expense }),
    { income: 0, expense: 0, balance: 0 },
  );
  const range = yearRange(year);
  const breakdown = getCategoryBreakdown(db, range.startIso, range.endIso, kind);
  return {
    summary,
    barData: toMonthlyBarData(trend, 'expense'),
    slices: toPieData(breakdown),
    breakdown,
    title: `${year}年`,
    range,
  };
}

const MODE_OPTIONS: { value: StatsMode; label: string }[] = [
  { value: 'month', label: '月' },
  { value: 'year', label: '年' },
];
const KIND_OPTIONS: { value: CategoryKind; label: string }[] = [
  { value: 'expense', label: '支出' },
  { value: 'income', label: '收入' },
];

export default function StatsScreen() {
  const db = useDb();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const allowTap = useTapGuard();
  const revision = useLedgerStore((s) => s.revision);
  const bumpRevision = useLedgerStore((s) => s.bumpRevision);
  const [mode, setMode] = useState<StatsMode>('month');
  const [month, setMonth] = useState(() => monthKeyOf(toLocalIso(new Date())));
  const [year, setYear] = useState(() => yearKeyOf(toLocalIso(new Date())));
  const [kind, setKind] = useState<CategoryKind>('expense');
  useFocusEffect(useCallback(() => { bumpRevision(); }, [bumpRevision]));

  const view = useMemo(
    () => loadStatsView(db, mode, mode === 'month' ? month : year, kind, revision),
    [db, mode, month, year, kind, revision],
  );

  const shiftPeriod = (delta: number) => {
    if (mode === 'month') setMonth((m) => shiftMonth(m, delta));
    else setYear((y) => shiftYear(y, delta));
  };

  const openDetail = (stat: CategoryStat) => {
    const key = `/stats-detail:${view.range.startIso}:${view.range.endIso}:${stat.categoryId ?? 'none'}`;
    if (!allowTap(key)) return;
    router.navigate({
      pathname: '/stats-detail',
      params: {
        startIso: view.range.startIso,
        endIso: view.range.endIso,
        categoryId: stat.categoryId ?? '',
        name: stat.name,
      },
    });
  };

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={[styles.content, { paddingTop: insets.top + spacing.lg }]}>
        <Text style={styles.pageTitle}>统计</Text>

        <View style={styles.controls}>
          <SegmentedControl options={MODE_OPTIONS} value={mode} onChange={setMode} />
        </View>
        <View style={styles.periodRow}>
          <Pressable accessibilityRole="button" accessibilityLabel={mode === 'month' ? '上个月' : '上一年'} hitSlop={12} onPress={() => shiftPeriod(-1)}>
            <Text style={styles.arrow}>‹</Text>
          </Pressable>
          <Text style={styles.periodText}>{view.title}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel={mode === 'month' ? '下个月' : '下一年'} hitSlop={12} onPress={() => shiftPeriod(1)}>
            <Text style={styles.arrow}>›</Text>
          </Pressable>
        </View>

        <View style={styles.summaryCard}>
          <View style={styles.summaryItem}><Text style={styles.summaryLabel}>支出</Text><AmountText cents={view.summary.expense} style={styles.summaryExpense} /></View>
          <View style={styles.summaryItem}><Text style={styles.summaryLabel}>收入</Text><AmountText cents={view.summary.income} style={styles.summaryIncome} /></View>
          <View style={styles.summaryItem}><Text style={styles.summaryLabel}>结余</Text><AmountText cents={view.summary.balance} style={styles.summaryBalance} /></View>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>{mode === 'month' ? '每日支出趋势' : '每月支出趋势'}</Text>
          <TrendBarChart data={view.barData} color={colors.expense} />
        </View>

        <View style={styles.controls}>
          <SegmentedControl options={KIND_OPTIONS} value={kind} onChange={setKind} />
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>{kind === 'expense' ? '支出' : '收入'}分类占比</Text>
          {view.breakdown.length === 0 ? (
            <EmptyState icon="📊" title="还没有数据" hint="这个时间段还没有记账记录" />
          ) : (
            <>
              <View style={styles.chartWrap}>
                <CategoryPieChart slices={view.slices} />
              </View>
              {view.breakdown.map((stat) => (
                <Pressable
                  key={stat.categoryId ?? 'none'}
                  accessibilityRole="button"
                  accessibilityLabel={`${stat.name}，${stat.percent}%，${formatYuan(stat.amount)}`}
                  android_ripple={{ color: colors.border }}
                  style={styles.rankRow}
                  onPress={() => openDetail(stat)}
                >
                  <CategoryIcon icon={stat.icon} color={stat.color} size={34} />
                  <View style={styles.rankMid}>
                    <Text style={styles.rankName}>{stat.name}</Text>
                    <View style={styles.rankBarTrack}>
                      <View style={[styles.rankBarFill, { width: `${Math.max(2, stat.percent)}%`, backgroundColor: stat.color }]} />
                    </View>
                  </View>
                  <View style={styles.rankRight}>
                    <AmountText cents={stat.amount} style={styles.rankAmount} />
                    <Text style={styles.rankPercent}>{stat.percent}%</Text>
                  </View>
                </Pressable>
              ))}
            </>
          )}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xl, gap: spacing.md },
  pageTitle: { fontSize: 26, fontWeight: '700', color: colors.text },
  controls: { marginTop: spacing.xs },
  periodRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xl },
  arrow: { fontSize: 26, color: colors.text, lineHeight: 28 },
  periodText: { fontSize: 17, fontWeight: '600', color: colors.text },
  summaryCard: { flexDirection: 'row', backgroundColor: colors.card, borderRadius: radius.lg, paddingVertical: spacing.lg },
  summaryItem: { flex: 1, alignItems: 'center', gap: spacing.xs },
  summaryLabel: { fontSize: 12, color: colors.textSecondary },
  summaryExpense: { fontSize: 16, fontWeight: '700', color: colors.expense },
  summaryIncome: { fontSize: 16, fontWeight: '700', color: colors.income },
  summaryBalance: { fontSize: 16, fontWeight: '700', color: colors.primary },
  card: { backgroundColor: colors.card, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.sm },
  cardTitle: { fontSize: 14, fontWeight: '600', color: colors.text },
  chartWrap: { alignItems: 'center', paddingVertical: spacing.sm },
  rankRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm },
  rankMid: { flex: 1, gap: spacing.xs },
  rankName: { fontSize: 14, color: colors.text },
  rankBarTrack: { height: 4, borderRadius: 2, backgroundColor: colors.border, overflow: 'hidden' },
  rankBarFill: { height: 4, borderRadius: 2 },
  rankRight: { alignItems: 'flex-end' },
  rankAmount: { fontSize: 14, fontWeight: '600', color: colors.text },
  rankPercent: { fontSize: 11, color: colors.textSecondary },
});
```

- [ ] **Step 3: 写分类下钻页**

`src/app/stats-detail.tsx`：
```tsx
import { useMemo } from 'react';
import { SectionList, StyleSheet, Text, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { EmptyState } from '@/components/EmptyState';
import { TransactionRow } from '@/components/TransactionRow';
import { useDb } from '@/db/DbProvider';
import { listCategoryTransactions } from '@/db/repositories/stats';
import type { TransactionListItem } from '@/db/types';
import { groupTransactionsByDay, type DayGroup } from '@/features/transactions/groupByDay';
import { formatDayTitle } from '@/lib/date';
import { formatYuan } from '@/lib/money';
import { colors, spacing } from '@/theme/tokens';

type Section = DayGroup & { data: TransactionListItem[] };

function first(v: string | string[] | undefined): string {
  return Array.isArray(v) ? v[0] ?? '' : v ?? '';
}

export default function StatsDetailScreen() {
  const db = useDb();
  const router = useRouter();
  const params = useLocalSearchParams<{ startIso?: string; endIso?: string; categoryId?: string; name?: string }>();
  const startIso = first(params.startIso);
  const endIso = first(params.endIso);
  const categoryId = first(params.categoryId);
  const name = first(params.name) || '分类明细';

  const items = useMemo(
    () => (categoryId && startIso && endIso ? listCategoryTransactions(db, startIso, endIso, categoryId) : []),
    [db, categoryId, startIso, endIso],
  );
  const sections = useMemo<Section[]>(
    () => groupTransactionsByDay(items).map((g) => ({ ...g, data: g.items })),
    [items],
  );
  const total = items.reduce((sum, item) => sum + item.amount, 0);

  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: name }} />
      <View style={styles.summary}>
        <Text style={styles.summaryText}>{`共 ${items.length} 笔`}</Text>
        <Text style={styles.summaryTotal}>{`合计 ${formatYuan(total)}`}</Text>
      </View>
      <SectionList<TransactionListItem, Section>
        sections={sections}
        keyExtractor={(item) => item.id}
        contentContainerStyle={sections.length === 0 ? styles.empty : styles.list}
        ListEmptyComponent={<EmptyState icon="🧾" title="没有相关记录" />}
        renderSectionHeader={({ section }) => (
          <View style={styles.dayHeader}>
            <Text style={styles.dayTitle}>{formatDayTitle(section.day)}</Text>
            <Text style={styles.dayTotal}>{formatYuan(section.expense + section.income)}</Text>
          </View>
        )}
        renderItem={({ item }) => (
          <TransactionRow item={item} onPress={() => router.navigate({ pathname: '/entry', params: { id: item.id } })} />
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  summary: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingVertical: spacing.md, backgroundColor: colors.card, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  summaryText: { fontSize: 13, color: colors.textSecondary },
  summaryTotal: { fontSize: 14, fontWeight: '600', color: colors.text, fontVariant: ['tabular-nums'] },
  list: { paddingBottom: spacing.xl },
  empty: { flexGrow: 1, justifyContent: 'center' },
  dayHeader: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingTop: spacing.md, paddingBottom: spacing.xs, backgroundColor: colors.bg },
  dayTitle: { fontSize: 13, color: colors.textSecondary },
  dayTotal: { fontSize: 12, color: colors.textSecondary },
});
```

- [ ] **Step 4: 更新 React Compiler 回归测试**

`__tests__/react-compiler-refresh.test.ts` 的 `it.each` 列表补两行：
```ts
['src/app/(tabs)/stats.tsx', 'loadStatsView'],
['src/app/(tabs)/budget.tsx', 'loadBudgetView'],
```
（`budget.tsx` 在 Task 10 才创建——本任务先加 `stats.tsx` 一行，`budget.tsx` 那行留到 Task 10 再加。）

- [ ] **Step 5: 写统计页与下钻页测试**

`__tests__/stats-screen.test.tsx`：
```tsx
import { fireEvent, render, screen } from '@testing-library/react-native';
import { DbProvider } from '../src/db/DbProvider';
import StatsScreen from '../src/app/(tabs)/stats';
import { createAccount } from '../src/db/repositories/accounts';
import { createCategory } from '../src/db/repositories/categories';
import { createTransaction } from '../src/db/repositories/transactions';
import { toLocalIso } from '../src/lib/date';
import { createTestDb } from './helpers/testDb';

const mockNavigate = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), navigate: mockNavigate, back: jest.fn() }),
  useFocusEffect: jest.fn(),
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('react-native-gifted-charts', () => {
  const React = require('react');
  const { Text } = require('react-native');
  return {
    BarChart: (props: { data: unknown }) => React.createElement(Text, { testID: 'bar-chart' }, JSON.stringify(props.data)),
    PieChart: (props: { data: unknown }) => React.createElement(Text, { testID: 'pie-chart' }, JSON.stringify(props.data)),
  };
});

async function setup() {
  const { db } = await createTestDb();
  const cash = createAccount(db, { name: '现金', type: 'cash', initialBalance: 0 });
  const food = createCategory(db, { name: '餐饮', kind: 'expense', icon: '🍜', color: '#F76808' });
  const lunch = createCategory(db, { name: '午餐', kind: 'expense', parentId: food.id });
  const transport = createCategory(db, { name: '交通', kind: 'expense', icon: '🚌', color: '#3B6CF6' });
  const now = toLocalIso(new Date());
  createTransaction(db, { type: 'expense', amount: 3000, categoryId: lunch.id, accountId: cash.id, toAccountId: null, occurredAt: now });
  createTransaction(db, { type: 'expense', amount: 1000, categoryId: transport.id, accountId: cash.id, toAccountId: null, occurredAt: now });
  return { db };
}

describe('统计页', () => {
  beforeEach(() => mockNavigate.mockClear());

  it('显示分类排行，点击分类跳转到下钻页并带参数', async () => {
    const { db } = await setup();
    await render(<DbProvider db={db}><StatsScreen /></DbProvider>);
    expect(screen.getByText('餐饮')).toBeTruthy();
    expect(screen.getByText('75%')).toBeTruthy();
    expect(screen.getByText('交通')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText(/餐饮，75%/));
    expect(mockNavigate).toHaveBeenCalledTimes(1);
    const arg = mockNavigate.mock.calls[0][0];
    expect(arg.pathname).toBe('/stats-detail');
    expect(arg.params.name).toBe('餐饮');
    expect(arg.params.startIso).toMatch(/^\d{4}-\d{2}-01T00:00:00$/);
  });

  it('月/年、支出/收入切换与期间切换', async () => {
    const { db } = await setup();
    await render(<DbProvider db={db}><StatsScreen /></DbProvider>);
    expect(screen.getByText('每日支出趋势')).toBeTruthy();
    expect(JSON.parse(screen.getByTestId('bar-chart').props.children).length).toBeGreaterThanOrEqual(28);
    await fireEvent.press(screen.getByText('年'));
    expect(screen.getByText('每月支出趋势')).toBeTruthy();
    expect(JSON.parse(screen.getByTestId('bar-chart').props.children)).toHaveLength(12);
    // 汇总卡也有「收入」文字，取最后一个（分类口径切换控件）
    const incomeLabels = screen.getAllByText('收入');
    await fireEvent.press(incomeLabels[incomeLabels.length - 1]);
    expect(screen.getByText('还没有数据')).toBeTruthy();
  });
});
```

`__tests__/stats-detail.test.tsx`：
```tsx
import { render, screen } from '@testing-library/react-native';
import { DbProvider } from '../src/db/DbProvider';
import StatsDetailScreen from '../src/app/stats-detail';
import { createAccount } from '../src/db/repositories/accounts';
import { createCategory } from '../src/db/repositories/categories';
import { createTransaction } from '../src/db/repositories/transactions';
import { createTestDb } from './helpers/testDb';

let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), navigate: jest.fn(), back: jest.fn() }),
  useLocalSearchParams: () => mockParams,
  Stack: { Screen: () => null },
}));

describe('分类下钻页', () => {
  it('展示该分类及其子分类的流水与合计', async () => {
    const { db } = await createTestDb();
    const cash = createAccount(db, { name: '现金', type: 'cash', initialBalance: 0 });
    const food = createCategory(db, { name: '餐饮', kind: 'expense' });
    const lunch = createCategory(db, { name: '午餐', kind: 'expense', parentId: food.id });
    const transport = createCategory(db, { name: '交通', kind: 'expense' });
    createTransaction(db, { type: 'expense', amount: 3000, categoryId: lunch.id, accountId: cash.id, toAccountId: null, occurredAt: '2026-12-10T12:00:00' });
    createTransaction(db, { type: 'expense', amount: 1000, categoryId: transport.id, accountId: cash.id, toAccountId: null, occurredAt: '2026-12-10T13:00:00' });
    mockParams = { startIso: '2026-12-01T00:00:00', endIso: '2027-01-01T00:00:00', categoryId: food.id, name: '餐饮' };
    await render(<DbProvider db={db}><StatsDetailScreen /></DbProvider>);
    expect(screen.getByText('共 1 笔')).toBeTruthy();
    expect(screen.getByText('合计 ¥30.00')).toBeTruthy();
    expect(screen.getByText('午餐')).toBeTruthy();
    expect(screen.queryByText('交通')).toBeNull();
  });
});
```

- [ ] **Step 6: 运行并提交**

Run: `npx jest __tests__/stats-screen.test.tsx __tests__/stats-detail.test.tsx __tests__/react-compiler-refresh.test.ts && npm run typecheck`
Expected: PASS（`budget.tsx` 尚未创建，Tab 里 `budget` 路由找不到时 Jest 测试不涉及导航容器；如 typecheck 对 `budget` 路由无报错即可）

```bash
git add -A && git commit -m "feat: 添加统计页、分类下钻页与四 Tab 布局"
```

---

### Task 10: 预算页、预算编辑页与记账后触发

**Files:**
- Create: `src/app/(tabs)/budget.tsx`、`src/app/budget-edit.tsx`
- Modify: `src/app/entry.tsx`、`__tests__/react-compiler-refresh.test.ts`
- Create: `__tests__/budget-screen.test.tsx`、`__tests__/budget-edit.test.tsx`

**Interfaces:**
- Consumes: `getBudgetOverview`、`getBudget`、`saveBudget`、`deleteBudget`、`getSetting`/`setSetting`、`triggerBudgetAlerts`、`ensureNotificationPermission`、`parseReminderTime`/`formatReminderTime`、`ProgressBar`、`CategoryIcon`、`SegmentedControl`、`EmptyState`、`AmountText`、`monthKeyOf`/`monthRange`/`shiftMonth`/`toLocalIso`、`formatYuan`、`parseYuanToCents`、`errorMessage`
- Produces: 路由 `/budget`（Tab）、`/budget-edit`（模态：query `id` 编辑，或 `month` 新建）；`entry.tsx` 保存/删除成功后调用 `triggerBudgetAlerts(db, 月份)`

- [ ] **Step 1: 写预算页**

`src/app/(tabs)/budget.tsx`：
```tsx
import { useCallback, useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CategoryIcon } from '@/components/CategoryIcon';
import { EmptyState } from '@/components/EmptyState';
import { ProgressBar } from '@/components/ProgressBar';
import { useDb } from '@/db/DbProvider';
import { getBudgetOverview, type BudgetOverview, type BudgetProgressItem } from '@/db/repositories/budgets';
import { getSetting, setSetting } from '@/db/repositories/settings';
import type { AppDb } from '@/db/types';
import { DEFAULT_REMINDER_TIME } from '@/features/budget/trigger';
import { formatReminderTime, parseReminderTime } from '@/features/budget/time';
import { ensureNotificationPermission } from '@/features/budget/notify';
import { formatMonthTitle, monthKeyOf, shiftMonth, toLocalIso } from '@/lib/date';
import { formatYuan } from '@/lib/money';
import { useTapGuard } from '@/lib/useTapGuard';
import { useLedgerStore } from '@/stores/ledger';
import { colors, radius, spacing } from '@/theme/tokens';

export interface BudgetView {
  overview: BudgetOverview;
  reminderEnabled: boolean;
  reminderTime: string;
}

/** 预算视图读取。revision 必须被函数体真实读取，供 React Compiler 推导缓存依赖。 */
export function loadBudgetView(db: AppDb, month: string, revision: number): BudgetView {
  if (revision < 0) return { overview: { month, total: null, categories: [] }, reminderEnabled: true, reminderTime: DEFAULT_REMINDER_TIME };
  return {
    overview: getBudgetOverview(db, month),
    reminderEnabled: getSetting(db, 'budget_reminder_enabled') !== '0',
    reminderTime: getSetting(db, 'budget_reminder_time') ?? DEFAULT_REMINDER_TIME,
  };
}

function statusColor(item: BudgetProgressItem): string {
  if (item.status === 'exceeded') return colors.expense;
  if (item.status === 'warning') return colors.warning;
  return colors.primary;
}

export default function BudgetScreen() {
  const db = useDb();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const allowTap = useTapGuard();
  const revision = useLedgerStore((s) => s.revision);
  const bumpRevision = useLedgerStore((s) => s.bumpRevision);
  const [month, setMonth] = useState(() => monthKeyOf(toLocalIso(new Date())));
  const [timeModalOpen, setTimeModalOpen] = useState(false);
  const [timeDraft, setTimeDraft] = useState('');
  const [timeError, setTimeError] = useState('');
  useFocusEffect(useCallback(() => { bumpRevision(); }, [bumpRevision]));

  const view = useMemo(() => loadBudgetView(db, month, revision), [db, month, revision]);
  const { overview, reminderEnabled, reminderTime } = view;

  const go = (href: Parameters<typeof router.navigate>[0], key: string) => {
    if (allowTap(key)) router.navigate(href);
  };

  const item = (entry: BudgetProgressItem, onPress?: () => void) => {
    const color = statusColor(entry);
    const title = entry.category ? entry.category.name : '总预算';
    return (
      <Pressable
        key={entry.budget.id}
        accessibilityRole="button"
        accessibilityLabel={`预算：${title}`}
        android_ripple={{ color: colors.border }}
        style={styles.item}
        onPress={onPress}
      >
        <View style={styles.itemHeader}>
          {entry.category ? <CategoryIcon icon={entry.category.icon} color={entry.category.color} size={34} /> : <CategoryIcon icon="🎯" color={colors.primary} size={34} />}
          <Text style={styles.itemTitle}>{title}</Text>
          <Text style={[styles.itemStatus, { color }]}>
            {entry.status === 'exceeded' ? `超支 ${formatYuan(-entry.remaining)}` : `剩余 ${formatYuan(entry.remaining)}`}
          </Text>
        </View>
        <ProgressBar ratio={entry.ratio} color={color} />
        <View style={styles.itemFooter}>
          <Text style={styles.itemSub}>已用 {formatYuan(entry.spent)}</Text>
          <Text style={styles.itemSub}>预算 {formatYuan(entry.budget.amount)}</Text>
        </View>
      </Pressable>
    );
  };

  const hasBudgets = Boolean(overview.total) || overview.categories.length > 0;

  const onToggleReminder = (next: boolean) => {
    setSetting(db, 'budget_reminder_enabled', next ? '1' : '0');
    bumpRevision();
    if (next) {
      // 权限申请失败不影响开关状态
      ensureNotificationPermission().catch(() => {});
    }
  };

  const onSaveTime = () => {
    const parsed = parseReminderTime(timeDraft);
    if (!parsed) {
      setTimeError('请输入 00:00 到 23:59 之间的时间');
      return;
    }
    setSetting(db, 'budget_reminder_time', formatReminderTime(parsed));
    setTimeError('');
    setTimeModalOpen(false);
    bumpRevision();
  };

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={[styles.content, { paddingTop: insets.top + spacing.lg }]}>
        <Text style={styles.pageTitle}>预算</Text>
        <View style={styles.periodRow}>
          <Pressable accessibilityRole="button" accessibilityLabel="上个月" hitSlop={12} onPress={() => setMonth((m) => shiftMonth(m, -1))}>
            <Text style={styles.arrow}>‹</Text>
          </Pressable>
          <Text style={styles.periodText}>{formatMonthTitle(month)}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="下个月" hitSlop={12} onPress={() => setMonth((m) => shiftMonth(m, 1))}>
            <Text style={styles.arrow}>›</Text>
          </Pressable>
        </View>

        {!hasBudgets ? (
          <EmptyState icon="🎯" title="还没有预算" hint="点击下方按钮设置月度总预算或分类预算" />
        ) : (
          <View style={styles.card}>
            {overview.total ? item(overview.total, () => go({ pathname: '/budget-edit', params: { id: overview.total!.budget.id } }, `/budget-edit:${overview.total!.budget.id}`)) : null}
            {overview.categories.map((entry) =>
              item(entry, () => go({ pathname: '/budget-edit', params: { id: entry.budget.id } }, `/budget-edit:${entry.budget.id}`)),
            )}
          </View>
        )}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="新增预算"
          android_ripple={{ color: colors.border }}
          style={styles.addBtn}
          onPress={() => go({ pathname: '/budget-edit', params: { month } }, `/budget-edit:new:${month}`)}
        >
          <Text style={styles.addText}>+ 设置预算</Text>
        </Pressable>

        <View style={styles.card}>
          <View style={styles.reminderRow}>
            <Text style={styles.reminderLabel}>预算提醒</Text>
            <Switch value={reminderEnabled} onValueChange={onToggleReminder} />
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="提醒时间"
            style={styles.reminderRow}
            onPress={() => { setTimeDraft(reminderTime); setTimeError(''); setTimeModalOpen(true); }}
          >
            <Text style={styles.reminderLabel}>提醒时间</Text>
            <Text style={styles.reminderValue}>{reminderTime} ›</Text>
          </Pressable>
          <Text style={styles.hint}>达到预算 80% 或超支时，在提醒时间发送本地通知</Text>
        </View>
      </ScrollView>

      <Modal visible={timeModalOpen} transparent animationType="fade" onRequestClose={() => setTimeModalOpen(false)}>
        <Pressable style={styles.backdrop} accessible={false} onPress={() => setTimeModalOpen(false)}>
          <Pressable style={styles.modalCard} accessible={false} onPress={() => {}}>
            <Text style={styles.modalTitle}>提醒时间（HH:mm）</Text>
            <TextInput
              accessibilityLabel="提醒时间输入"
              style={styles.input}
              value={timeDraft}
              onChangeText={(t) => { setTimeDraft(t); setTimeError(''); }}
              placeholder="20:00"
              placeholderTextColor={colors.textSecondary}
              maxLength={5}
            />
            <View style={styles.presetRow}>
              {['09:00', '12:00', '20:00'].map((preset) => (
                <Pressable key={preset} accessibilityRole="button" style={styles.preset} onPress={() => { setTimeDraft(preset); setTimeError(''); }}>
                  <Text style={styles.presetText}>{preset}</Text>
                </Pressable>
              ))}
            </View>
            {timeError ? <Text style={styles.error}>{timeError}</Text> : null}
            <Pressable accessibilityRole="button" accessibilityLabel="保存提醒时间" style={styles.saveBtn} onPress={onSaveTime}>
              <Text style={styles.saveText}>保存</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xl, gap: spacing.md },
  pageTitle: { fontSize: 26, fontWeight: '700', color: colors.text },
  periodRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xl },
  arrow: { fontSize: 26, color: colors.text, lineHeight: 28 },
  periodText: { fontSize: 17, fontWeight: '600', color: colors.text },
  card: { backgroundColor: colors.card, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.md },
  item: { gap: spacing.sm },
  itemHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  itemTitle: { flex: 1, fontSize: 15, fontWeight: '600', color: colors.text },
  itemStatus: { fontSize: 13, fontWeight: '600' },
  itemFooter: { flexDirection: 'row', justifyContent: 'space-between' },
  itemSub: { fontSize: 12, color: colors.textSecondary },
  addBtn: { paddingVertical: spacing.md, borderRadius: radius.full, backgroundColor: colors.primary, alignItems: 'center' },
  addText: { fontSize: 15, fontWeight: '600', color: '#FFFFFF' },
  reminderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: spacing.xs },
  reminderLabel: { fontSize: 15, color: colors.text },
  reminderValue: { fontSize: 15, color: colors.primary },
  hint: { fontSize: 12, color: colors.textSecondary },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', alignItems: 'center', justifyContent: 'center', padding: spacing.xl },
  modalCard: { width: '100%', maxWidth: 360, backgroundColor: colors.card, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.md },
  modalTitle: { fontSize: 16, fontWeight: '600', color: colors.text },
  input: { backgroundColor: colors.bg, borderRadius: radius.md, paddingHorizontal: spacing.md, paddingVertical: spacing.md, fontSize: 15, color: colors.text },
  presetRow: { flexDirection: 'row', gap: spacing.sm },
  preset: { paddingHorizontal: spacing.md, paddingVertical: spacing.xs, borderRadius: radius.full, backgroundColor: colors.bg },
  presetText: { fontSize: 13, color: colors.text },
  error: { fontSize: 12, color: colors.danger },
  saveBtn: { paddingVertical: spacing.md, borderRadius: radius.full, backgroundColor: colors.primary, alignItems: 'center' },
  saveText: { fontSize: 16, fontWeight: '600', color: '#FFFFFF' },
});
```
（说明：`item()` 里的 `onPress` 可传 `undefined`——这里都传了函数；若类型检查要求必填，把参数改成可选或全部传函数即可。）

- [ ] **Step 2: 写预算编辑页**

`src/app/budget-edit.tsx`：
```tsx
import { useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { CategoryIcon } from '@/components/CategoryIcon';
import { SegmentedControl } from '@/components/SegmentedControl';
import { useDb } from '@/db/DbProvider';
import { deleteBudget, getBudget, saveBudget } from '@/db/repositories/budgets';
import { listCategories } from '@/db/repositories/categories';
import { triggerBudgetAlerts } from '@/features/budget/trigger';
import { formatMonthTitle, monthKeyOf, toLocalIso } from '@/lib/date';
import { errorMessage } from '@/lib/errors';
import { formatCents, parseYuanToCents } from '@/lib/money';
import { useLedgerStore } from '@/stores/ledger';
import { colors, radius, spacing } from '@/theme/tokens';

type BudgetType = 'total' | 'category';

const TYPE_OPTIONS: { value: BudgetType; label: string }[] = [
  { value: 'total', label: '总预算' },
  { value: 'category', label: '分类预算' },
];

function first(v: string | string[] | undefined): string {
  return Array.isArray(v) ? v[0] ?? '' : v ?? '';
}

export default function BudgetEditScreen() {
  const db = useDb();
  const router = useRouter();
  const bumpRevision = useLedgerStore((s) => s.bumpRevision);
  const params = useLocalSearchParams<{ id?: string; month?: string }>();
  const rawId = first(params.id);
  const [editing] = useState(() => (rawId ? getBudget(db, rawId) : null));
  const notFound = Boolean(rawId) && !editing;
  const month = editing?.month ?? first(params.month) ?? monthKeyOf(toLocalIso(new Date()));
  const monthValue = /^\d{4}-\d{2}$/.test(month) ? month : monthKeyOf(toLocalIso(new Date()));

  const [type, setType] = useState<BudgetType>(editing && editing.categoryId !== null ? 'category' : 'total');
  const [categoryId, setCategoryId] = useState<string | null>(editing?.categoryId ?? null);
  const [amountText, setAmountText] = useState(() => (editing ? formatCents(editing.amount).replace(/,/g, '').replace(/\.00$/, '') : ''));
  const [error, setError] = useState('');
  const savedRef = useRef(false);
  const deleteRef = useRef(false);

  const categories = listCategories(db, 'expense').filter((c) => c.parentId === null && !c.archived);

  const onSave = () => {
    if (savedRef.current) return;
    const cents = parseYuanToCents(amountText);
    if (cents === null || cents <= 0) {
      setError('请输入大于 0 的金额');
      return;
    }
    if (type === 'category' && !categoryId) {
      setError('请选择分类');
      return;
    }
    savedRef.current = true;
    try {
      saveBudget(db, { month: monthValue, categoryId: type === 'category' ? categoryId : null, amount: cents });
      bumpRevision();
      void triggerBudgetAlerts(db, monthValue);
      router.back();
    } catch (e) {
      savedRef.current = false;
      setError(errorMessage(e));
    }
  };

  const onDelete = () => {
    if (!editing || deleteRef.current) return;
    Alert.alert('删除预算？', '删除后不再统计该预算', [
      { text: '取消', style: 'cancel' },
      {
        text: '删除',
        style: 'destructive',
        onPress: () => {
          if (deleteRef.current) return;
          deleteRef.current = true;
          try {
            deleteBudget(db, editing.id);
            bumpRevision();
            router.back();
          } catch (e) {
            deleteRef.current = false;
            Alert.alert('删除失败', errorMessage(e));
          }
        },
      },
    ]);
  };

  if (notFound) {
    return (
      <View style={styles.center}>
        <Stack.Screen options={{ title: '预算' }} />
        <Text style={styles.notFound}>预算不存在</Text>
        <Pressable accessibilityRole="button" style={styles.saveBtn} onPress={() => router.back()}>
          <Text style={styles.saveText}>返回</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Stack.Screen options={{ title: editing ? '编辑预算' : '新增预算' }} />
      <Text style={styles.monthText}>预算月份：{formatMonthTitle(monthValue)}</Text>

      {!editing ? (
        <>
          <Text style={styles.label}>预算类型</Text>
          <SegmentedControl options={TYPE_OPTIONS} value={type} onChange={(next) => { setType(next); setError(''); }} />
        </>
      ) : null}

      {type === 'category' ? (
        <>
          <Text style={styles.label}>选择支出分类（一级分类，含其子分类）</Text>
          <View style={styles.chipWrap}>
            {categories.map((c) => {
              const active = c.id === categoryId;
              return (
                <Pressable
                  key={c.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  style={[styles.chip, active && styles.chipActive]}
                  onPress={() => { setCategoryId(c.id); setError(''); }}
                >
                  <CategoryIcon icon={c.icon} color={c.color} size={22} />
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>{c.name}</Text>
                </Pressable>
              );
            })}
          </View>
        </>
      ) : null}

      <Text style={styles.label}>预算金额（元）</Text>
      <TextInput
        accessibilityLabel="预算金额"
        style={styles.input}
        value={amountText}
        onChangeText={(t) => { setAmountText(t); setError(''); }}
        placeholder="0.00"
        placeholderTextColor={colors.textSecondary}
        keyboardType="decimal-pad"
      />

      {error ? <Text style={styles.error}>{error}</Text> : null}

      <Pressable accessibilityRole="button" accessibilityLabel="保存预算" style={styles.saveBtn} onPress={onSave}>
        <Text style={styles.saveText}>保存</Text>
      </Pressable>
      {editing ? (
        <Pressable accessibilityRole="button" accessibilityLabel="删除预算" style={styles.deleteBtn} onPress={onDelete}>
          <Text style={styles.deleteText}>删除预算</Text>
        </Pressable>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: spacing.lg, gap: spacing.sm },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.lg, backgroundColor: colors.bg, padding: spacing.xl },
  notFound: { fontSize: 15, color: colors.text },
  monthText: { fontSize: 13, color: colors.textSecondary },
  label: { fontSize: 13, color: colors.textSecondary, marginTop: spacing.md },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: radius.full, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border },
  chipActive: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
  chipText: { fontSize: 13, color: colors.text },
  chipTextActive: { color: colors.primary, fontWeight: '600' },
  input: { backgroundColor: colors.card, borderRadius: radius.md, paddingHorizontal: spacing.md, paddingVertical: spacing.md, fontSize: 15, color: colors.text },
  error: { fontSize: 12, color: colors.danger },
  saveBtn: { marginTop: spacing.lg, paddingVertical: spacing.md, paddingHorizontal: spacing.xl, borderRadius: radius.full, backgroundColor: colors.primary, alignItems: 'center' },
  saveText: { fontSize: 16, fontWeight: '600', color: '#FFFFFF' },
  deleteBtn: { marginTop: spacing.md, paddingVertical: spacing.md, alignItems: 'center' },
  deleteText: { fontSize: 14, color: colors.danger },
});
```

- [ ] **Step 3: 记一笔保存/删除后触发预算检查**

`src/app/entry.tsx`：
- 顶部 import 增加：`import { monthKeyOf } from '@/lib/date';`（与现有 `formatDateButton, setDatePart, toLocalIso` 同一行导入）和 `import { triggerBudgetAlerts } from '@/features/budget/trigger';`
- `onSave` 中在 `createTransaction`/`updateTransaction` 之后、`bumpRevision()` 之前加：`void triggerBudgetAlerts(db, monthKeyOf(occurredAt));`
- `onDelete` 的确认回调里在 `deleteTransaction(db, editing.id)` 之后加：`void triggerBudgetAlerts(db, monthKeyOf(editing.occurredAt));`

- [ ] **Step 4: React Compiler 回归测试加入预算页**

`__tests__/react-compiler-refresh.test.ts` 的 `it.each` 列表加上 `['src/app/(tabs)/budget.tsx', 'loadBudgetView']`。

- [ ] **Step 5: 写预算页与预算编辑页测试**

`__tests__/budget-screen.test.tsx`：
```tsx
import { fireEvent, render, screen } from '@testing-library/react-native';
import { DbProvider } from '../src/db/DbProvider';
import BudgetScreen from '../src/app/(tabs)/budget';
import { createAccount } from '../src/db/repositories/accounts';
import { createCategory } from '../src/db/repositories/categories';
import { saveBudget } from '../src/db/repositories/budgets';
import { getSetting, setSetting } from '../src/db/repositories/settings';
import { createTransaction } from '../src/db/repositories/transactions';
import { toLocalIso } from '../src/lib/date';
import { createTestDb } from './helpers/testDb';

const mockNavigate = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), navigate: mockNavigate, back: jest.fn() }),
  useFocusEffect: jest.fn(),
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('../src/features/budget/notify', () => ({
  ensureNotificationPermission: jest.fn().mockResolvedValue(true),
  sendBudgetAlertNotification: jest.fn().mockResolvedValue(true),
}));

async function setup() {
  const { db } = await createTestDb();
  const cash = createAccount(db, { name: '现金', type: 'cash', initialBalance: 0 });
  const food = createCategory(db, { name: '餐饮', kind: 'expense', icon: '🍜', color: '#F76808' });
  const now = toLocalIso(new Date());
  const month = now.slice(0, 7);
  saveBudget(db, { month, categoryId: null, amount: 20000 });
  saveBudget(db, { month, categoryId: food.id, amount: 1000 });
  createTransaction(db, { type: 'expense', amount: 2500, categoryId: food.id, accountId: cash.id, toAccountId: null, occurredAt: now });
  return { db, month };
}

describe('预算页', () => {
  beforeEach(() => mockNavigate.mockClear());

  it('显示总预算与分类预算进度，超支标红', async () => {
    const { db } = await setup();
    await render(<DbProvider db={db}><BudgetScreen /></DbProvider>);
    expect(screen.getByText('总预算')).toBeTruthy();
    expect(screen.getAllByText('餐饮').length).toBeGreaterThan(0);
    expect(screen.getByText('超支 ¥15.00')).toBeTruthy();
    expect(screen.getAllByRole('progressbar')).toHaveLength(2);
  });

  it('点击预算进入编辑、点击设置预算进入新增', async () => {
    const { db, month } = await setup();
    await render(<DbProvider db={db}><BudgetScreen /></DbProvider>);
    await fireEvent.press(screen.getByLabelText('预算：总预算'));
    expect(mockNavigate.mock.calls[0][0].pathname).toBe('/budget-edit');
    expect(mockNavigate.mock.calls[0][0].params.id).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('新增预算'));
    expect(mockNavigate.mock.calls[1][0]).toEqual({ pathname: '/budget-edit', params: { month } });
  });

  it('切换提醒开关与修改提醒时间会写入设置', async () => {
    const { db } = await setup();
    await render(<DbProvider db={db}><BudgetScreen /></DbProvider>);
    await fireEvent(screen.getByRole('switch'), 'valueChange', false);
    expect(getSetting(db, 'budget_reminder_enabled')).toBe('0');
    await fireEvent.press(screen.getByLabelText('提醒时间'));
    await fireEvent.changeText(screen.getByLabelText('提醒时间输入'), '09:30');
    await fireEvent.press(screen.getByLabelText('保存提醒时间'));
    expect(getSetting(db, 'budget_reminder_time')).toBe('09:30');
    setSetting(db, 'budget_reminder_enabled', '1');
  });
});
```
（注意：`fetch` `getByRole('switch')` 若 RNTL 对 Switch 角色不识别，可改用 `UNSAFE_getByType(Switch)` 或给 Switch 加 `accessibilityLabel="预算提醒开关"` 后用 `getByLabelText`——以实际渲染结果为准做最小调整并写进报告。）

`__tests__/budget-edit.test.tsx`：
```tsx
import { fireEvent, render, screen } from '@testing-library/react-native';
import { DbProvider } from '../src/db/DbProvider';
import BudgetEditScreen from '../src/app/budget-edit';
import { createCategory } from '../src/db/repositories/categories';
import { listBudgets, saveBudget } from '../src/db/repositories/budgets';
import { createTestDb } from './helpers/testDb';

const mockBack = jest.fn();
let mockParams: { id?: string; month?: string } = {};

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), navigate: jest.fn(), back: mockBack }),
  useLocalSearchParams: () => mockParams,
  Stack: { Screen: () => null },
}));
jest.mock('../src/features/budget/notify', () => ({
  ensureNotificationPermission: jest.fn().mockResolvedValue(true),
  sendBudgetAlertNotification: jest.fn().mockResolvedValue(true),
}));

describe('预算编辑页', () => {
  beforeEach(() => { mockBack.mockClear(); mockParams = { month: '2026-12' }; });

  it('新增总预算', async () => {
    const { db } = await createTestDb();
    await render(<DbProvider db={db}><BudgetEditScreen /></DbProvider>);
    await fireEvent.changeText(screen.getByLabelText('预算金额'), '500');
    await fireEvent.press(screen.getByLabelText('保存预算'));
    expect(mockBack).toHaveBeenCalledTimes(1);
    const rows = listBudgets(db, '2026-12');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ categoryId: null, amount: 50000 });
  });

  it('新增分类预算；金额非法时提示且不关闭', async () => {
    const { db } = await createTestDb();
    const food = createCategory(db, { name: '餐饮', kind: 'expense' });
    await render(<DbProvider db={db}><BudgetEditScreen /></DbProvider>);
    await fireEvent.press(screen.getByText('分类预算'));
    await fireEvent.press(screen.getByText('餐饮'));
    await fireEvent.changeText(screen.getByLabelText('预算金额'), 'abc');
    await fireEvent.press(screen.getByLabelText('保存预算'));
    expect(screen.getByText('请输入大于 0 的金额')).toBeTruthy();
    expect(mockBack).not.toHaveBeenCalled();
    await fireEvent.changeText(screen.getByLabelText('预算金额'), '300');
    await fireEvent.press(screen.getByLabelText('保存预算'));
    expect(listBudgets(db, '2026-12')[0]).toMatchObject({ categoryId: food.id, amount: 30000 });
  });

  it('编辑已有预算并保存', async () => {
    const { db } = await createTestDb();
    const budget = saveBudget(db, { month: '2026-12', categoryId: null, amount: 10000 });
    mockParams = { id: budget.id };
    await render(<DbProvider db={db}><BudgetEditScreen /></DbProvider>);
    expect(screen.getByDisplayValue('100')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('预算金额'), '800');
    await fireEvent.press(screen.getByLabelText('保存预算'));
    expect(listBudgets(db, '2026-12')[0].amount).toBe(80000);
  });
});
```

- [ ] **Step 6: 运行并提交**

Run: `npx jest __tests__/budget-screen.test.tsx __tests__/budget-edit.test.tsx __tests__/react-compiler-refresh.test.ts __tests__/entry.test.tsx && npm run typecheck`
Expected: PASS

```bash
git add -A && git commit -m "feat: 添加预算页、预算编辑页与记账后预算提醒触发"
```

---

### Task 11: 收尾验证与文档

**Files:**
- Modify: `README.md`（可选：目录说明加图表/通知说明）
- 无新代码

- [ ] **Step 1: 全量测试与类型检查**

Run:
```bash
export PATH="/d/node:$PATH"
npm test -- --maxWorkers=2 && npm run typecheck
```
Expected: 所有套件通过（约 37 套件 / 270+ 测试），类型检查退出码 0

- [ ] **Step 2: 原生构建验证（新增了 expo-notifications 原生模块，必须重新构建 dev build）**

Run:
```bash
export PATH="/d/node:$PATH"
export ANDROID_HOME="/c/Users/Administrator/AppData/Local/Android/Sdk"
export JAVA_HOME="/c/Program Files/Eclipse Adoptium/jdk-17.0.21.10002-hotspot"
export PATH="$ANDROID_HOME/platform-tools:$PATH"
npx expo prebuild --platform android --clean
npm run check:permissions
cd android && ./gradlew assembleDebug --console=plain
```
Expected: `prebuild` 成功；`check:permissions` 通过（release overlay 仍移除 INTERNET 等 4 项且 `allowBackup="false"`）；`BUILD SUCCESSFUL`；`aapt dump badging android/app/build/outputs/apk/debug/app-debug.apk | grep -E "package:|sdkVersion"` 显示 `com.jishib.app` 与 `sdkVersion:'26'`

- [ ] **Step 3: Metro 打包校验**

Run: `npx expo export --platform android --output-dir /tmp/jishib-export-m2`
Expected: 导出成功（确认 gifted-charts、react-native-svg、expo-notifications 与所有新页面都能被打包）；完成后删除导出目录

- [ ] **Step 4: （可选）真机安装验证**

USB 连接设备后 `adb install -r android/app/build/outputs/apk/debug/app-debug.apk`，手机打开记账本，按真机验收清单检查统计页、预算页、预算提醒（首台设备需在应用内授予通知权限）。无设备时记录“已构建 APK，待设备验证”。

- [ ] **Step 5: README 补充并提交**

在 `README.md` 的目录约定中补充：
```markdown
- `src/components/charts/` 图表组件（react-native-gifted-charts）
- `src/features/budget/` 预算提醒、通知与时间工具
```
```bash
git add -A && git commit -m "docs: 补充 M2 图表与预算目录说明"
```
