# M3 通知监听与自动记账 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** 交付通知监听自动记账闭环：原生 `NotificationListenerService` 采集微信/支付宝/银行 App 通知 → 纯函数解析器 → 去重 → 规则匹配（忽略/自动落账）→ 未命中进入待确认 → 待确认页确认/修改/忽略/批量确认 → 规则学习与规则管理；首页待确认入口条；捕获轻提示；自动记账状态页。

**Architecture:** 新增 `pending_entries` 与 `auto_import_rules` 两张表（迁移 0002）。纯逻辑全部放 `src/features/auto-entry/`：`parsers/*` 按渠道解析为 `ParsedCandidate`，`dedupe.ts` 做 90 秒待确认 / 5 分钟流水去重，`rules.ts` 做规则匹配，`defaults.ts` 解析默认账户/分类，`pipeline.ts` 串起「渠道过滤 → 解析 → 去重 → 退回冲正 → 规则 → 落库或待确认」，`actions.ts` 负责确认/忽略/批量确认与规则学习。原生层只做「白名单包名采集 + 有界内存队列 + 事件转发」，不解析、不落盘原文；JS 层通过 `src/lib/auto-entry.ts` 安全封装原生模块，根布局挂载 `AutoEntryListener` 订阅事件并显示轻提示。页面新增 `pending`、`pending-edit`、`auto-entry`、`auto-rules`、`auto-rule-edit` 五个模态页，首页顶部待确认入口条，「我的」页加自动记账/规则管理入口。页面刷新沿用 revision 模式：**加载函数必须是模块级函数、把 `revision` 作为实参并在函数体内真实读取**（React Compiler 会裁剪未真实读取的依赖）。

**Tech Stack:** Expo SDK 58、expo-router、TypeScript strict、expo-sqlite + Drizzle ORM、zustand、Expo Modules API（Kotlin，本地模块 `modules/auto-entry`）、Jest + jest-expo + @testing-library/react-native 14（`render`/`fireEvent.*` 均为异步，必须 `await`）。

## Global Constraints

- 目标平台 Android，最低 API 26；应用名「记账本」，包名 `com.jishib.app`，scheme `jishib`
- 全部界面文案使用简体中文
- 金额一律用整数「分」存储与计算；金额字符串转「分」用整数运算，不得把浮点数写回数据库
- 时间一律为本地时间 ISO 8601 字符串 `YYYY-MM-DDTHH:mm:ss`（无时区后缀）
- 源码在 `src/` 下，导入用 `@/*` 别名（`@/* -> ./src/*`）；路由在 `src/app/`
- 纯逻辑必须 TDD：先写失败测试，再写实现
- 仓库层函数签名一律 `(db: AppDb, ...)`，不在仓库内创建数据库连接
- **隐私红线**：不保存通知原文/短信全文/界面原文，不打印原文日志；原生内存队列有界（最多 50 条）且不落盘；通知只转发白名单包名（微信、支付宝、银行 App）；数据库只存解析后的金额、商户摘要、单号
- 原生层只负责采集与转发；解析、去重、落库规则全在 TypeScript 层（可单测）
- 页面读取数据库必须用模块级加载函数并把 `revision` 作为实参真实读取（参考 `src/app/(tabs)/index.tsx` 的 `loadMonthView`），否则 React Compiler 会省略该依赖导致不刷新
- 注意 React Compiler 限制：`try {}` 块内不要出现三元表达式或条件分支（会导致整文件放弃编译），需要时先算好布尔值再进 `try`（参考 `src/app/(tabs)/budget.tsx`）
- 提交信息使用 `feat:` / `chore:` / `test:` / `docs:` 前缀（不要用 `fix:`）
- 不新增任何需要 `INTERNET` 权限的依赖；release 不申请网络权限的约束不变
- Node 在 `/d/node`（v26.15.1）；每个 Bash 调用都要先 `export PATH="/d/node:$PATH"`；全量测试用 `npm test -- --maxWorkers=2`（Metro/Gradle 守护进程占内存时默认多 worker 会崩）
- 新增路由后如 `npm run typecheck` 报 typed routes 缺少路由，运行 `CI=1 timeout 30 npx expo start --port 8099` 重新生成 `.expo/types/router.d.ts`（该文件被 gitignore，不提交）
- 新增原生代码后，在 `android/` 目录运行 Gradle 时先导出：`export ANDROID_HOME="/c/Users/Administrator/AppData/Local/Android/Sdk"; export JAVA_HOME="/c/Program Files/Eclipse Adoptium/jdk-17.0.21.10002-hotspot"; export PATH="$ANDROID_HOME/platform-tools:$PATH"`；Gradle 用 `--no-daemon --max-workers=2 --console=plain`

## M3 范围

做：

- 迁移 0002：`pending_entries`、`auto_import_rules` 表与索引
- 解析器：微信、支付宝、银行 App 通知、银行短信（纯函数 + 真实文案 fixtures）；渠道/包名白名单过滤
- 规范化：金额转分、方向映射、商户/单号提取、本人账户关键词判定转账
- 去重：同来源组 + 同金额 + 同方向 + 90 秒（待确认）/ 5 分钟（流水）；`external_id` 以单号为准；同金额不同单号视为两笔；合并时补全缺失的商户/单号/分类提示
- 规则匹配与学习：命中 `ignore` 丢弃；命中分类规则直接落库并累加 `hit_count`；未命中进待确认；确认/修改后写入规则；忽略时写入 ignore 规则
- 退回冲正：`已退回/已退还/退款` 关联原支出流水 → 原流水 `status = refunded` + 生成反向收入记录（`related_id` 指向原流水）；找不到原流水时按普通收入进规则/待确认
- 转账：个人转账默认支出、分类「转账与往来」（首笔进待确认）；命中本人账户关键词（还款/提现/本人/余额宝/零钱通，以及「信用卡/花呗」在还款或账户划转语境）记为 `transfer` 类型
- 原生 `NotificationListenerService` + 有界内存事件队列 + Expo Module 事件（`onAutoEntryEvent`）+ `getStatus`/`drainEvents`/`openNotificationListenerSettings`
- JS 监听组件 `AutoEntryListener`：启动时冲刷队列、订阅原生事件、调用流水线、捕获轻提示、按设置 `auto_entry_channel_notification` 开关
- 页面：首页待确认入口条（有数据才显示）；待确认列表页（逐条确认/修改/忽略/全部确认）；待确认编辑页（改分类/账户/转账账户）；自动记账页（通知监听状态、去开启、通道开关、待确认/规则入口）；规则管理页与规则编辑页（改分类/账户/忽略、删除）；「我的」页入口
- 测试：解析器、去重、规则匹配、流水线、确认动作、原生桥接安全降级、监听组件、各页面

明确不做（留待后续里程碑）：

- 无障碍服务 `AccessibilityService` 与短信广播接收器原生实现（解析器与渠道过滤本里程碑已备好，M4 接原生）
- 权限引导向导、保活、状态面板的完整形态（M4）
- CSV 导入导出、备份恢复、周期账单（M5）
- 深色模式、隐私中心、release APK 打磨（M6）
- 手动新增规则入口（规则只通过确认/忽略学习产生，可编辑/删除）
- 关键词规则在规则管理页的创建入口（纯函数已支持 keyword 匹配，供后续使用）

## 文件结构总览

```
drizzle/0002_auto_import.sql (+ meta, migrations.js)   两张新表迁移（drizzle-kit 生成）
src/db/schema.ts                    + pendingEntries、autoImportRules
src/db/types.ts                     + AutoEntrySource/Channel、PendingEntry*、AutoImportRule*；TransactionInput 扩展可选 source/externalId/merchant/status/relatedId
src/db/repositories/transactions.ts createTransaction 写入扩展字段；getTransactionByExternalId / setTransactionStatus
src/db/repositories/pendingEntries.ts  create/get/list/count/setStatus/enrichPendingEntry
src/db/repositories/autoImportRules.ts list/get/upsert/update/incrementHit/delete
src/lib/date.ts                     + shiftSeconds
src/lib/auto-entry.ts               扩展原生桥：drainAutoEntryEvents / openNotificationListenerSettings / subscribeAutoEntryEvents（安全降级）
src/features/auto-entry/types.ts    ParserInput / ParsedCandidate / AutoEntryEvent / PipelineOutcome
src/features/auto-entry/labels.ts   来源/类型/时间展示文案
src/features/auto-entry/parsers/common.ts   金额/单号/方向/商户/本人划转/候选构造
src/features/auto-entry/parsers/wechat.ts / alipay.ts / bank.ts / sms.ts / index.ts
src/features/auto-entry/packages.ts 包名白名单与 resolveSource
src/features/auto-entry/dedupe.ts   来源组、90s/300s 去重查找
src/features/auto-entry/rules.ts    规则匹配纯函数
src/features/auto-entry/defaults.ts 默认账户/分类、转账目标账户
src/features/auto-entry/pipeline.ts  processAutoEntryEvent
src/features/auto-entry/actions.ts  confirmPendingEntry / ignorePendingEntry / confirmPendingEntries / getPendingDefaults
src/features/auto-entry/events.ts   NativeAutoEntryEvent → AutoEntryEvent
src/features/auto-entry/AutoEntryListener.tsx 根布局监听组件 + 轻提示
modules/auto-entry/src/AutoEntryModule.ts   原生模块 JS 包装（事件/队列/打开设置）
modules/auto-entry/android/src/main/java/expo/modules/autoentry/AutoEntryPackages.kt
modules/auto-entry/android/src/main/java/expo/modules/autoentry/AutoEntryEventBus.kt
modules/auto-entry/android/src/main/java/expo/modules/autoentry/AutoEntryNotificationListener.kt
modules/auto-entry/android/src/main/java/expo/modules/autoentry/AutoEntryModule.kt
modules/auto-entry/android/src/main/AndroidManifest.xml 声明 NotificationListenerService
src/app/_layout.tsx                 挂载 AutoEntryListener + 注册 5 个新模态页
src/app/(tabs)/index.tsx            首页待确认入口条（loadMonthView + pendingCount）
src/app/(tabs)/mine.tsx             + 自动记账 / 规则管理入口
src/app/pending.tsx / pending-edit.tsx / auto-entry.tsx / auto-rules.tsx / auto-rule-edit.tsx
README.md                           M3 说明与真机验收清单
```

---

### Task 1: 迁移 0002、类型与交易仓储扩展

**Files:**
- Modify: `src/db/schema.ts`、`src/db/types.ts`、`src/db/repositories/transactions.ts`
- Create: `drizzle/0002_auto_import.sql`、`drizzle/meta/0002_snapshot.json`（drizzle-kit 生成）
- Modify: `drizzle/meta/_journal.json`、`drizzle/migrations.js`（drizzle-kit 生成）
- Modify: `__tests__/db-migrate.test.ts`
- Create: `__tests__/transactions-auto-fields.test.ts`

**Interfaces:**
- Produces: 表 `pending_entries(id, source, channel, type, amount, merchant, occurred_at, external_id, category_hint, status, created_at, updated_at)` + 索引 `idx_pending_entries_status`、`idx_pending_entries_occurred_at`；表 `auto_import_rules(id, source, match_type, match_value, category_id, account_id, ignore, hit_count, created_at, updated_at)` + 唯一索引 `uq_auto_import_rules_source_type_value`、索引 `idx_auto_import_rules_match_value`
- Produces 类型：`AutoEntrySource = 'wechat' | 'alipay' | 'bank' | 'sms'`、`AutoEntryChannel = 'notification' | 'accessibility' | 'sms'`、`PendingEntryType = 'expense' | 'income' | 'transfer'`、`PendingEntryStatus = 'pending' | 'confirmed' | 'ignored'`、`AutoImportRuleSource = AutoEntrySource | 'any'`、`AutoImportMatchType = 'merchant' | 'keyword'`、`PendingEntry`、`PendingEntryInput`、`AutoImportRule`、`AutoImportRuleInput`
- Produces 交易仓储：`TransactionInput` 增加可选字段 `source?`、`externalId?`、`merchant?`、`status?`、`relatedId?`；`getTransactionByExternalId(db, externalId): Transaction | null`；`setTransactionStatus(db, id, status): void`
- 说明：`pending_entries` 比设计文档多一列 `category_hint`（解析得到的分类名提示，如「转账与往来」「退款」），用于确认时的默认分类与待确认展示；仍不存任何原文

- [x] **Step 1: 在 src/db/schema.ts 末尾追加两张表**

在 `schema.ts` 的 import 中已包含 `index, integer, sqliteTable, text, uniqueIndex`，无需新增 import。在 `budgets` 定义后追加：

```ts
export const pendingEntries = sqliteTable(
  'pending_entries',
  {
    id: text('id').primaryKey(),
    source: text('source', { enum: ['wechat', 'alipay', 'bank', 'sms'] }).notNull(),
    channel: text('channel', { enum: ['notification', 'accessibility', 'sms'] }).notNull(),
    type: text('type', { enum: ['expense', 'income', 'transfer'] }).notNull(),
    amount: integer('amount').notNull(),
    merchant: text('merchant'),
    occurredAt: text('occurred_at').notNull(),
    externalId: text('external_id'),
    categoryHint: text('category_hint'),
    status: text('status', { enum: ['pending', 'confirmed', 'ignored'] }).notNull().default('pending'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [
    index('idx_pending_entries_status').on(t.status),
    index('idx_pending_entries_occurred_at').on(t.occurredAt),
  ],
);

export const autoImportRules = sqliteTable(
  'auto_import_rules',
  {
    id: text('id').primaryKey(),
    source: text('source', { enum: ['wechat', 'alipay', 'bank', 'sms', 'any'] }).notNull(),
    matchType: text('match_type', { enum: ['merchant', 'keyword'] }).notNull(),
    matchValue: text('match_value').notNull(),
    categoryId: text('category_id'),
    accountId: text('account_id'),
    ignore: integer('ignore', { mode: 'boolean' }).notNull().default(false),
    hitCount: integer('hit_count').notNull().default(0),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('uq_auto_import_rules_source_type_value').on(t.source, t.matchType, t.matchValue),
    index('idx_auto_import_rules_match_value').on(t.matchValue),
  ],
);
```

- [x] **Step 2: 在 src/db/types.ts 追加类型并扩展 TransactionInput**

把 `TransactionInput` 替换为：

```ts
export interface TransactionInput {
  type: TransactionType;
  amount: number;
  categoryId: string | null;
  accountId: string;
  toAccountId: string | null;
  occurredAt: string;
  note?: string | null;
  source?: string;
  externalId?: string | null;
  merchant?: string | null;
  status?: string;
  relatedId?: string | null;
}
```

在文件末尾追加：

```ts
export type AutoEntrySource = 'wechat' | 'alipay' | 'bank' | 'sms';
export type AutoEntryChannel = 'notification' | 'accessibility' | 'sms';
export type PendingEntryType = 'expense' | 'income' | 'transfer';
export type PendingEntryStatus = 'pending' | 'confirmed' | 'ignored';
export type AutoImportRuleSource = AutoEntrySource | 'any';
export type AutoImportMatchType = 'merchant' | 'keyword';

export interface PendingEntry {
  id: string;
  source: AutoEntrySource;
  channel: AutoEntryChannel;
  type: PendingEntryType;
  amount: number;
  merchant: string | null;
  occurredAt: string;
  externalId: string | null;
  categoryHint: string | null;
  status: PendingEntryStatus;
  createdAt: string;
  updatedAt: string;
}

export interface PendingEntryInput {
  source: AutoEntrySource;
  channel: AutoEntryChannel;
  type: PendingEntryType;
  amount: number;
  merchant: string | null;
  occurredAt: string;
  externalId: string | null;
  categoryHint?: string | null;
}

export interface AutoImportRule {
  id: string;
  source: AutoImportRuleSource;
  matchType: AutoImportMatchType;
  matchValue: string;
  categoryId: string | null;
  accountId: string | null;
  ignore: boolean;
  hitCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface AutoImportRuleInput {
  source: AutoImportRuleSource;
  matchType: AutoImportMatchType;
  matchValue: string;
  categoryId: string | null;
  accountId: string | null;
  ignore: boolean;
}
```

- [x] **Step 3: 扩展 src/db/repositories/transactions.ts**

在 `TRANSACTION_TYPES` 常量下方新增：

```ts
const TRANSACTION_SOURCES: readonly string[] = ['manual', 'wechat', 'alipay', 'bank', 'sms', 'csv'];
const TRANSACTION_STATUSES: readonly string[] = ['normal', 'pending_receipt', 'refunded'];
```

在 `assertValidInput` 中，于 `if (!OCCURRED_AT_RE.test(input.occurredAt)) ...` 之后追加：

```ts
  if (input.source !== undefined && !TRANSACTION_SOURCES.includes(input.source)) throw new Error('来源不正确');
  if (input.status !== undefined && !TRANSACTION_STATUSES.includes(input.status)) throw new Error('状态不正确');
  if (input.externalId !== undefined && input.externalId !== null && !input.externalId.trim()) throw new Error('交易单号格式不正确');
```

把 `createTransaction` 替换为：

```ts
export function createTransaction(db: AppDb, input: TransactionInput): Transaction {
  assertValidInput(db, input);
  const externalId = input.externalId ?? null;
  if (externalId && getTransactionByExternalId(db, externalId)) throw new Error('交易单号已存在');
  const now = toLocalIso(new Date());
  const row: Transaction = {
    id: newId(), type: input.type, amount: input.amount,
    categoryId: input.type === 'transfer' ? null : input.categoryId,
    accountId: input.accountId,
    toAccountId: input.type === 'transfer' ? input.toAccountId : null,
    occurredAt: input.occurredAt, note: input.note ?? null,
    merchant: input.merchant ?? null,
    source: input.source ?? 'manual', externalId, status: input.status ?? 'normal', relatedId: input.relatedId ?? null,
    createdAt: now, updatedAt: now,
  };
  db.insert(transactions).values(row).run();
  return row;
}
```

在 `getTransaction` 后追加：

```ts
export function getTransactionByExternalId(db: AppDb, externalId: string): Transaction | null {
  if (!externalId) return null;
  return (db.select().from(transactions).where(eq(transactions.externalId, externalId)).get() as Transaction | undefined) ?? null;
}

export function setTransactionStatus(db: AppDb, id: string, status: string): void {
  if (!TRANSACTION_STATUSES.includes(status)) throw new Error('状态不正确');
  if (!getTransaction(db, id)) throw new Error('记录不存在');
  db.update(transactions).set({ status, updatedAt: toLocalIso(new Date()) }).where(eq(transactions.id, id)).run();
}
```

- [x] **Step 4: 生成迁移**

Run:
```bash
export PATH="/d/node:$PATH"
cd /d/jishib
npx drizzle-kit generate --name auto_import
```
Expected: 新增 `drizzle/0002_auto_import.sql`（含 `CREATE TABLE pending_entries`、`CREATE TABLE auto_import_rules`、两个 pending 索引、`CREATE UNIQUE INDEX uq_auto_import_rules_source_type_value`、`idx_auto_import_rules_match_value`）；生成 `drizzle/meta/0002_snapshot.json`；`drizzle/meta/_journal.json` 与 `drizzle/migrations.js` 包含 `m0002`。若 drizzle-kit 未自动更新 `drizzle/migrations.js`，按现有格式补上 `import m0002 from './0002_auto_import.sql';` 与 `m0002`。

- [x] **Step 5: 更新迁移测试**

把 `__tests__/db-migrate.test.ts` 的第一个用例替换为：

```ts
  it('创建 M1、M2 与 M3 的全部表和索引', async () => {
    const { sqlite } = await createTestDb();
    const names = tableNames(sqlite);
    expect(names).toEqual(expect.arrayContaining([
      'accounts', 'categories', 'transactions', 'settings', 'budgets',
      'pending_entries', 'auto_import_rules', '__drizzle_migrations',
    ]));
    const indexes = (sqlite.prepare("select name from sqlite_master where type = 'index'").all() as { name: string }[]).map((r) => r.name);
    expect(indexes).toEqual(expect.arrayContaining([
      'idx_categories_kind_parent', 'idx_transactions_occurred_at', 'idx_transactions_account_id',
      'idx_transactions_category_id', 'uq_transactions_external_id', 'idx_budgets_month',
      'idx_pending_entries_status', 'idx_pending_entries_occurred_at',
      'uq_auto_import_rules_source_type_value', 'idx_auto_import_rules_match_value',
    ]));
  });
```

- [x] **Step 6: 写交易仓储扩展的失败测试**

创建 `__tests__/transactions-auto-fields.test.ts`：

```ts
import {
  createTransaction, getTransaction, getTransactionByExternalId, setTransactionStatus,
} from '../src/db/repositories/transactions';
import { createAccount } from '../src/db/repositories/accounts';
import { createCategory } from '../src/db/repositories/categories';
import { createTestDb } from './helpers/testDb';

async function setup() {
  const { db } = await createTestDb();
  const wechat = createAccount(db, { name: '微信零钱', type: 'wechat', initialBalance: 0 });
  const food = createCategory(db, { name: '餐饮', kind: 'expense' });
  return { db, wechat, food };
}

describe('transactions 自动记账字段', () => {
  it('写入 source/externalId/merchant/status/relatedId，默认仍为 manual/normal', async () => {
    const { db, wechat, food } = await setup();
    const manual = createTransaction(db, { type: 'expense', amount: 100, categoryId: food.id, accountId: wechat.id, toAccountId: null, occurredAt: '2026-12-25T12:00:00' });
    expect(manual).toMatchObject({ source: 'manual', externalId: null, merchant: null, status: 'normal', relatedId: null });

    const auto = createTransaction(db, {
      type: 'expense', amount: 2500, categoryId: food.id, accountId: wechat.id, toAccountId: null,
      occurredAt: '2026-12-25T12:00:00', source: 'wechat', externalId: 'wx-001', merchant: '美团', status: 'normal', relatedId: null,
    });
    expect(getTransaction(db, auto.id)).toMatchObject({ source: 'wechat', externalId: 'wx-001', merchant: '美团' });
    expect(getTransactionByExternalId(db, 'wx-001')?.id).toBe(auto.id);
  });

  it('按单号查重：重复单号抛错，空单号返回 null', async () => {
    const { db, wechat, food } = await setup();
    expect(getTransactionByExternalId(db, '')).toBeNull();
    expect(getTransactionByExternalId(db, 'missing')).toBeNull();
    const base = { type: 'expense' as const, amount: 100, categoryId: food.id, accountId: wechat.id, toAccountId: null, occurredAt: '2026-12-25T12:00:00' };
    createTransaction(db, { ...base, source: 'alipay', externalId: 'ali-1' });
    expect(() => createTransaction(db, { ...base, source: 'alipay', externalId: 'ali-1' })).toThrow('交易单号已存在');
  });

  it('校验来源与状态白名单', async () => {
    const { db, wechat, food } = await setup();
    const base = { type: 'expense' as const, amount: 100, categoryId: food.id, accountId: wechat.id, toAccountId: null, occurredAt: '2026-12-25T12:00:00' };
    expect(() => createTransaction(db, { ...base, source: 'unknown' })).toThrow('来源不正确');
    expect(() => createTransaction(db, { ...base, status: 'weird' })).toThrow('状态不正确');
    expect(() => createTransaction(db, { ...base, externalId: '   ' })).toThrow('交易单号格式不正确');
  });

  it('setTransactionStatus 更新状态并校验存在性与状态值', async () => {
    const { db, wechat, food } = await setup();
    const tx = createTransaction(db, { type: 'expense', amount: 100, categoryId: food.id, accountId: wechat.id, toAccountId: null, occurredAt: '2026-12-25T12:00:00' });
    setTransactionStatus(db, tx.id, 'refunded');
    expect(getTransaction(db, tx.id)?.status).toBe('refunded');
    expect(() => setTransactionStatus(db, tx.id, 'weird')).toThrow('状态不正确');
    expect(() => setTransactionStatus(db, 'missing', 'refunded')).toThrow('记录不存在');
  });
});
```

- [x] **Step 7: 运行测试与类型检查并提交**

Run: `npx jest __tests__/db-migrate.test.ts __tests__/transactions-auto-fields.test.ts __tests__/transactions-repo.test.ts && npm run typecheck`
Expected: 全部 PASS，typecheck 退出码 0（既有的 `expense-analysis` 等测试若不涉及新字段应仍然通过；`createTransaction` 旧行为不变）

```bash
git add -A && git commit -m "feat: 添加待确认与自动导入规则表及迁移 0002"
```

---

### Task 2: 待确认仓储与自动导入规则仓储

**Files:**
- Create: `src/db/repositories/pendingEntries.ts`、`src/db/repositories/autoImportRules.ts`
- Create: `__tests__/pending-entries-repo.test.ts`、`__tests__/auto-import-rules-repo.test.ts`

**Interfaces:**
- Produces `pendingEntries.ts`：
  - `createPendingEntry(db, input: PendingEntryInput): PendingEntry`
  - `getPendingEntry(db, id): PendingEntry | null`
  - `listPendingEntries(db, status?: PendingEntryStatus): PendingEntry[]`（不传 status 返回全部；按 `occurredAt` 降序、`createdAt` 降序）
  - `countPendingEntries(db): number`（仅 pending）
  - `setPendingEntryStatus(db, id, status: PendingEntryStatus): void`
  - `enrichPendingEntry(db, id, patch: { merchant?: string | null; externalId?: string | null; categoryHint?: string | null }): void`（只补全缺失字段，不覆盖已有值）
- Produces `autoImportRules.ts`：
  - `listAutoImportRules(db): AutoImportRule[]`（`hitCount` 降序、`updatedAt` 降序）
  - `getAutoImportRule(db, id): AutoImportRule | null`
  - `upsertAutoImportRule(db, input: AutoImportRuleInput): AutoImportRule`（同 source+matchType+matchValue 已存在则更新并 `hitCount + 1`，否则插入 `hitCount = 1`；`ignore` 为 true 时清空 categoryId/accountId；`matchValue` 去除首尾空格后不能为空；categoryId/accountId 非空时必须存在）
  - `updateAutoImportRule(db, id, patch: { categoryId: string | null; accountId: string | null; ignore: boolean }): void`（`ignore` 为 true 时清空 categoryId/accountId）
  - `incrementAutoImportRuleHit(db, id): void`
  - `deleteAutoImportRule(db, id): void`

- [x] **Step 1: 写 pendingEntries 仓储测试**

创建 `__tests__/pending-entries-repo.test.ts`：

```ts
import {
  countPendingEntries, createPendingEntry, enrichPendingEntry, getPendingEntry, listPendingEntries, setPendingEntryStatus,
} from '../src/db/repositories/pendingEntries';
import { createTestDb } from './helpers/testDb';

const base = {
  source: 'wechat' as const,
  channel: 'notification' as const,
  type: 'expense' as const,
  amount: 1250,
  merchant: '美团',
  occurredAt: '2026-12-25T12:00:00',
  externalId: null,
  categoryHint: null,
};

describe('pendingEntries 仓库', () => {
  it('创建待确认并读取，默认 status=pending', async () => {
    const { db } = await createTestDb();
    const row = createPendingEntry(db, base);
    expect(row).toMatchObject({ ...base, status: 'pending', categoryHint: null });
    expect(row.id).toBeTruthy();
    expect(getPendingEntry(db, row.id)).toEqual(row);
    expect(getPendingEntry(db, 'missing')).toBeNull();
  });

  it('按状态列出与统计待确认数量，按发生时间倒序', async () => {
    const { db } = await createTestDb();
    const older = createPendingEntry(db, { ...base, merchant: '旧', occurredAt: '2026-12-25T10:00:00' });
    const newer = createPendingEntry(db, { ...base, merchant: '新', occurredAt: '2026-12-25T12:00:00' });
    createPendingEntry(db, { ...base, merchant: '已忽略', occurredAt: '2026-12-25T13:00:00' });
    const ignored = listPendingEntries(db)[0];
    setPendingEntryStatus(db, ignored.id, 'ignored');

    expect(countPendingEntries(db)).toBe(2);
    const pending = listPendingEntries(db, 'pending');
    expect(pending.map((p) => p.merchant)).toEqual(['新', '旧']);
    expect(pending.map((p) => p.id)).toEqual([newer.id, older.id]);
    expect(listPendingEntries(db, 'ignored').map((p) => p.id)).toEqual([ignored.id]);
    expect(listPendingEntries(db)).toHaveLength(3);
  });

  it('更新状态并校验', async () => {
    const { db } = await createTestDb();
    const row = createPendingEntry(db, base);
    setPendingEntryStatus(db, row.id, 'confirmed');
    expect(getPendingEntry(db, row.id)?.status).toBe('confirmed');
    expect(() => setPendingEntryStatus(db, 'missing', 'ignored')).toThrow('待确认记录不存在');
    expect(() => setPendingEntryStatus(db, row.id, 'weird' as never)).toThrow('状态不正确');
  });

  it('enrichPendingEntry 只补全缺失字段，不覆盖已有值', async () => {
    const { db } = await createTestDb();
    const row = createPendingEntry(db, { ...base, merchant: null, externalId: null, categoryHint: null });
    enrichPendingEntry(db, row.id, { merchant: '美团', externalId: 'wx-1', categoryHint: '转账与往来' });
    expect(getPendingEntry(db, row.id)).toMatchObject({ merchant: '美团', externalId: 'wx-1', categoryHint: '转账与往来' });

    enrichPendingEntry(db, row.id, { merchant: '饿了么', externalId: 'wx-2', categoryHint: '餐饮' });
    expect(getPendingEntry(db, row.id)).toMatchObject({ merchant: '美团', externalId: 'wx-1', categoryHint: '转账与往来' });

    enrichPendingEntry(db, 'missing', { merchant: 'x' });
    expect(getPendingEntry(db, row.id)?.merchant).toBe('美团');
  });
});
```

- [x] **Step 2: 运行确认失败**

Run: `npx jest __tests__/pending-entries-repo.test.ts`
Expected: FAIL，找不到模块 `../src/db/repositories/pendingEntries`

- [x] **Step 3: 实现 src/db/repositories/pendingEntries.ts**

```ts
import { asc, desc, eq, sql } from 'drizzle-orm';
import { pendingEntries } from '../schema';
import type { AppDb, PendingEntry, PendingEntryInput, PendingEntryStatus } from '../types';
import { newId } from '../../lib/id';
import { toLocalIso } from '../../lib/date';

const SOURCES: readonly string[] = ['wechat', 'alipay', 'bank', 'sms'];
const CHANNELS: readonly string[] = ['notification', 'accessibility', 'sms'];
const TYPES: readonly string[] = ['expense', 'income', 'transfer'];
const STATUSES: readonly string[] = ['pending', 'confirmed', 'ignored'];
const OCCURRED_AT_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/;

function assertPendingInput(input: PendingEntryInput): void {
  if (!SOURCES.includes(input.source)) throw new Error('来源不正确');
  if (!CHANNELS.includes(input.channel)) throw new Error('渠道不正确');
  if (!TYPES.includes(input.type)) throw new Error('交易类型不正确');
  if (!Number.isSafeInteger(input.amount) || input.amount <= 0) throw new Error('金额必须大于 0');
  if (!OCCURRED_AT_RE.test(input.occurredAt)) throw new Error('发生时间格式不正确');
}

export function createPendingEntry(db: AppDb, input: PendingEntryInput): PendingEntry {
  assertPendingInput(input);
  const now = toLocalIso(new Date());
  const row: PendingEntry = {
    id: newId(), source: input.source, channel: input.channel, type: input.type, amount: input.amount,
    merchant: input.merchant, occurredAt: input.occurredAt, externalId: input.externalId,
    categoryHint: input.categoryHint ?? null, status: 'pending', createdAt: now, updatedAt: now,
  };
  db.insert(pendingEntries).values(row).run();
  return row;
}

export function getPendingEntry(db: AppDb, id: string): PendingEntry | null {
  return (db.select().from(pendingEntries).where(eq(pendingEntries.id, id)).get() as PendingEntry | undefined) ?? null;
}

export function listPendingEntries(db: AppDb, status?: PendingEntryStatus): PendingEntry[] {
  const query = db.select().from(pendingEntries);
  const rows = status
    ? query.where(eq(pendingEntries.status, status)).orderBy(desc(pendingEntries.occurredAt), desc(pendingEntries.createdAt)).all()
    : query.orderBy(desc(pendingEntries.occurredAt), desc(pendingEntries.createdAt)).all();
  return rows as PendingEntry[];
}

export function countPendingEntries(db: AppDb): number {
  const row = db
    .select({ count: sql<number>`count(*)` })
    .from(pendingEntries)
    .where(eq(pendingEntries.status, 'pending'))
    .get();
  return row?.count ?? 0;
}

export function setPendingEntryStatus(db: AppDb, id: string, status: PendingEntryStatus): void {
  if (!STATUSES.includes(status)) throw new Error('状态不正确');
  if (!getPendingEntry(db, id)) throw new Error('待确认记录不存在');
  db.update(pendingEntries).set({ status, updatedAt: toLocalIso(new Date()) }).where(eq(pendingEntries.id, id)).run();
}

export interface PendingEntryEnrichPatch {
  merchant?: string | null;
  externalId?: string | null;
  categoryHint?: string | null;
}

/** 去重合并时补全缺失信息：已有值不覆盖。 */
export function enrichPendingEntry(db: AppDb, id: string, patch: PendingEntryEnrichPatch): void {
  const existing = getPendingEntry(db, id);
  if (!existing) return;
  const next = {
    merchant: existing.merchant ?? patch.merchant ?? null,
    externalId: existing.externalId ?? patch.externalId ?? null,
    categoryHint: existing.categoryHint ?? patch.categoryHint ?? null,
  };
  if (next.merchant === existing.merchant && next.externalId === existing.externalId && next.categoryHint === existing.categoryHint) return;
  db.update(pendingEntries).set({ ...next, updatedAt: toLocalIso(new Date()) }).where(eq(pendingEntries.id, id)).run();
}
```

- [x] **Step 4: 写 autoImportRules 仓储测试**

创建 `__tests__/auto-import-rules-repo.test.ts`：

```ts
import {
  deleteAutoImportRule, getAutoImportRule, incrementAutoImportRuleHit, listAutoImportRules,
  updateAutoImportRule, upsertAutoImportRule,
} from '../src/db/repositories/autoImportRules';
import { createAccount } from '../src/db/repositories/accounts';
import { createCategory } from '../src/db/repositories/categories';
import { createTestDb } from './helpers/testDb';

async function setup() {
  const { db } = await createTestDb();
  const wechat = createAccount(db, { name: '微信零钱', type: 'wechat', initialBalance: 0 });
  const food = createCategory(db, { name: '餐饮', kind: 'expense' });
  return { db, wechat, food };
}

describe('autoImportRules 仓库', () => {
  it('upsert 新建规则 hitCount=1，同商户再次 upsert 累加 hitCount 并更新目标', async () => {
    const { db, wechat, food } = await setup();
    const first = upsertAutoImportRule(db, {
      source: 'wechat', matchType: 'merchant', matchValue: ' 美团 ', categoryId: food.id, accountId: wechat.id, ignore: false,
    });
    expect(first).toMatchObject({ matchValue: '美团', hitCount: 1, ignore: false, categoryId: food.id, accountId: wechat.id });

    const second = upsertAutoImportRule(db, {
      source: 'wechat', matchType: 'merchant', matchValue: '美团', categoryId: null, accountId: null, ignore: false,
    });
    expect(second.id).toBe(first.id);
    expect(second.hitCount).toBe(2);
    expect(second.categoryId).toBeNull();
    expect(listAutoImportRules(db)).toHaveLength(1);
  });

  it('ignore 规则清空分类与账户', async () => {
    const { db, wechat, food } = await setup();
    const rule = upsertAutoImportRule(db, {
      source: 'sms', matchType: 'merchant', matchValue: '广告', categoryId: food.id, accountId: wechat.id, ignore: true,
    });
    expect(rule).toMatchObject({ ignore: true, categoryId: null, accountId: null });
  });

  it('校验匹配值、分类、账户与来源', async () => {
    const { db, wechat, food } = await setup();
    expect(() => upsertAutoImportRule(db, { source: 'wechat', matchType: 'merchant', matchValue: '  ', categoryId: null, accountId: null, ignore: false })).toThrow('匹配内容不能为空');
    expect(() => upsertAutoImportRule(db, { source: 'wechat', matchType: 'merchant', matchValue: 'a', categoryId: 'missing', accountId: null, ignore: false })).toThrow('分类不存在');
    expect(() => upsertAutoImportRule(db, { source: 'wechat', matchType: 'merchant', matchValue: 'a', categoryId: food.id, accountId: 'missing', ignore: false })).toThrow('账户不存在');
    expect(() => upsertAutoImportRule(db, { source: 'bad' as never, matchType: 'merchant', matchValue: 'a', categoryId: null, accountId: null, ignore: false })).toThrow('来源不正确');
  });

  it('list 按命中次数降序；incrementHit、update、delete', async () => {
    const { db, wechat, food } = await setup();
    const a = upsertAutoImportRule(db, { source: 'wechat', matchType: 'merchant', matchValue: 'A', categoryId: food.id, accountId: wechat.id, ignore: false });
    const b = upsertAutoImportRule(db, { source: 'wechat', matchType: 'merchant', matchValue: 'B', categoryId: food.id, accountId: wechat.id, ignore: false });
    incrementAutoImportRuleHit(db, b.id);
    incrementAutoImportRuleHit(db, b.id);
    expect(listAutoImportRules(db).map((r) => r.matchValue)).toEqual(['B', 'A']);
    expect(getAutoImportRule(db, b.id)?.hitCount).toBe(3);

    updateAutoImportRule(db, a.id, { categoryId: null, accountId: null, ignore: true });
    expect(getAutoImportRule(db, a.id)).toMatchObject({ ignore: true, categoryId: null, accountId: null });
    expect(() => incrementAutoImportRuleHit(db, 'missing')).toThrow('规则不存在');
    expect(() => updateAutoImportRule(db, 'missing', { categoryId: null, accountId: null, ignore: true })).toThrow('规则不存在');

    deleteAutoImportRule(db, b.id);
    expect(getAutoImportRule(db, b.id)).toBeNull();
    expect(() => deleteAutoImportRule(db, b.id)).toThrow('规则不存在');
  });
});
```

- [x] **Step 5: 运行确认失败**

Run: `npx jest __tests__/auto-import-rules-repo.test.ts`
Expected: FAIL，找不到模块

- [x] **Step 6: 实现 src/db/repositories/autoImportRules.ts**

```ts
import { and, desc, eq } from 'drizzle-orm';
import { autoImportRules } from '../schema';
import { getAccount } from './accounts';
import { getCategory } from './categories';
import type { AppDb, AutoImportRule, AutoImportRuleInput, AutoImportRuleSource, AutoImportMatchType } from '../types';
import { newId } from '../../lib/id';
import { toLocalIso } from '../../lib/date';

const RULE_SOURCES: readonly string[] = ['wechat', 'alipay', 'bank', 'sms', 'any'];
const MATCH_TYPES: readonly string[] = ['merchant', 'keyword'];

function assertRuleInput(db: AppDb, input: AutoImportRuleInput): string {
  if (!RULE_SOURCES.includes(input.source)) throw new Error('来源不正确');
  if (!MATCH_TYPES.includes(input.matchType)) throw new Error('匹配类型不正确');
  const value = input.matchValue.trim();
  if (!value) throw new Error('匹配内容不能为空');
  if (!input.ignore) {
    if (input.categoryId && !getCategory(db, input.categoryId)) throw new Error('分类不存在');
    if (input.accountId && !getAccount(db, input.accountId)) throw new Error('账户不存在');
  }
  return value;
}

export function listAutoImportRules(db: AppDb): AutoImportRule[] {
  return db
    .select()
    .from(autoImportRules)
    .orderBy(desc(autoImportRules.hitCount), desc(autoImportRules.updatedAt))
    .all() as AutoImportRule[];
}

export function getAutoImportRule(db: AppDb, id: string): AutoImportRule | null {
  return (db.select().from(autoImportRules).where(eq(autoImportRules.id, id)).get() as AutoImportRule | undefined) ?? null;
}

export function upsertAutoImportRule(db: AppDb, input: AutoImportRuleInput): AutoImportRule {
  const value = assertRuleInput(db, input);
  const now = toLocalIso(new Date());
  const existing = db
    .select()
    .from(autoImportRules)
    .where(and(
      eq(autoImportRules.source, input.source),
      eq(autoImportRules.matchType, input.matchType),
      eq(autoImportRules.matchValue, value),
    ))
    .get() as AutoImportRule | undefined;
  const categoryId = input.ignore ? null : input.categoryId;
  const accountId = input.ignore ? null : input.accountId;
  if (existing) {
    const next = { categoryId, accountId, ignore: input.ignore, hitCount: existing.hitCount + 1, updatedAt: now };
    db.update(autoImportRules).set(next).where(eq(autoImportRules.id, existing.id)).run();
    return { ...existing, ...next };
  }
  const row: AutoImportRule = {
    id: newId(), source: input.source, matchType: input.matchType, matchValue: value,
    categoryId, accountId, ignore: input.ignore, hitCount: 1, createdAt: now, updatedAt: now,
  };
  db.insert(autoImportRules).values(row).run();
  return row;
}

export interface AutoImportRulePatch {
  categoryId: string | null;
  accountId: string | null;
  ignore: boolean;
}

export function updateAutoImportRule(db: AppDb, id: string, patch: AutoImportRulePatch): void {
  const existing = getAutoImportRule(db, id);
  if (!existing) throw new Error('规则不存在');
  if (!patch.ignore) {
    if (patch.categoryId && !getCategory(db, patch.categoryId)) throw new Error('分类不存在');
    if (patch.accountId && !getAccount(db, patch.accountId)) throw new Error('账户不存在');
  }
  const categoryId = patch.ignore ? null : patch.categoryId;
  const accountId = patch.ignore ? null : patch.accountId;
  db.update(autoImportRules)
    .set({ categoryId, accountId, ignore: patch.ignore, updatedAt: toLocalIso(new Date()) })
    .where(eq(autoImportRules.id, id))
    .run();
}

export function incrementAutoImportRuleHit(db: AppDb, id: string): void {
  const existing = getAutoImportRule(db, id);
  if (!existing) throw new Error('规则不存在');
  db.update(autoImportRules)
    .set({ hitCount: existing.hitCount + 1, updatedAt: toLocalIso(new Date()) })
    .where(eq(autoImportRules.id, id))
    .run();
}

export function deleteAutoImportRule(db: AppDb, id: string): void {
  if (!getAutoImportRule(db, id)) throw new Error('规则不存在');
  db.delete(autoImportRules).where(eq(autoImportRules.id, id)).run();
}
```

注意：`assertRuleInput` 返回校验后的 `matchValue`，`upsertAutoImportRule` 用它作为唯一键值；`upsert` 时 `ignore` 规则不校验 categoryId/accountId（会被清空）。测试里 `upsert` 的 `source: 'bad' as never` 会先抛「来源不正确」。

- [x] **Step 7: 运行测试与类型检查并提交**

Run: `npx jest __tests__/pending-entries-repo.test.ts __tests__/auto-import-rules-repo.test.ts && npm run typecheck`
Expected: PASS，typecheck 0

```bash
git add -A && git commit -m "feat: 添加待确认与自动导入规则仓储"
```

---

### Task 3: 解析器公共工具与微信/支付宝解析器

**Files:**
- Create: `src/features/auto-entry/types.ts`
- Create: `src/features/auto-entry/parsers/common.ts`、`src/features/auto-entry/parsers/wechat.ts`、`src/features/auto-entry/parsers/alipay.ts`
- Create: `__tests__/auto-entry-parser-common.test.ts`、`__tests__/auto-entry-parser-wechat.test.ts`、`__tests__/auto-entry-parser-alipay.test.ts`

**Interfaces:**
- Produces `types.ts`：`ParsedEntryType = PendingEntryType | 'refund'`、`ParserInput { title; text; sender? }`、`ParsedCandidate { type; amount; merchant; externalId; categoryHint }`、`AutoEntryEvent { channel; packageName; title; text; sender?; postedAt; eventId? }`、`PipelineOutcome`（见代码）
- Produces `common.ts`：`normalizeText`、`extractAmountToCents`、`extractExternalId`、`classifyDirection`（`'expense' | 'income' | 'refund' | 'pending' | 'unknown'`）、`cleanMerchant`、`extractByPatterns`、`detectSelfTransfer`、`buildCandidate`、`buildCandidateFromText`、`toDedupeType`
- Produces `wechat.ts`：`parseWechatEvent(input: ParserInput): ParsedCandidate | null`（仅当标题匹配 `/微信(支付|收款|转账|退款)/` 时解析，过滤聊天消息）
- Produces `alipay.ts`：`parseAlipayEvent(input: ParserInput): ParsedCandidate | null`（标题匹配 `/支付宝|付款成功|收款到账|转账成功|退款/`）
- 说明：本人账户关键词判定做了语境收敛（避免把「信用卡消费」「花呗付款」误判为转账）：「还款/提现/余额宝/零钱通/本人」直接命中；「花呗」仅在不含「花呗付款/花呗支付/花呗消费」时命中；「信用卡」仅在同时出现「转账/转入/转出/充值」时命中（`信用卡还款` 由「还款」命中）

- [x] **Step 1: 创建 src/features/auto-entry/types.ts**

```ts
import type { PendingEntryType } from '../../db/types';

export type ParsedEntryType = PendingEntryType | 'refund';

export interface ParserInput {
  title: string;
  text: string;
  sender?: string | null;
}

export interface ParsedCandidate {
  type: ParsedEntryType;
  amount: number;
  merchant: string | null;
  externalId: string | null;
  categoryHint: string | null;
}

export interface AutoEntryEvent {
  channel: 'notification' | 'accessibility' | 'sms';
  packageName: string | null;
  title: string;
  text: string;
  sender?: string | null;
  postedAt: string;
  eventId?: string | null;
}

export type PipelineOutcome =
  | { kind: 'ignored'; reason: 'filtered' | 'unparsed' | 'duplicate' | 'rule' }
  | { kind: 'pending'; pendingId: string; amount: number; type: PendingEntryType }
  | { kind: 'recorded'; transactionId: string; amount: number; type: PendingEntryType }
  | { kind: 'refunded'; transactionId: string; originalId: string; amount: number }
  | { kind: 'failed'; error: string };
```

- [x] **Step 2: 写公共解析工具测试**

创建 `__tests__/auto-entry-parser-common.test.ts`：

```ts
import {
  buildCandidate, buildCandidateFromText, classifyDirection, cleanMerchant, detectSelfTransfer,
  extractAmountToCents, extractByPatterns, extractExternalId, normalizeText, toDedupeType,
} from '../src/features/auto-entry/parsers/common';

describe('解析器公共工具', () => {
  it('normalizeText 压缩空白与不换行空格', () => {
    expect(normalizeText(' 已支付\u00a0¥12.00\n\n  ')).toBe('已支付 ¥12.00');

  });
  it('extractAmountToCents 支持 ¥ / ￥ / 元 / 千分位 / 一位小数', () => {
    expect(extractAmountToCents('已支付¥12.50')).toBe(1250);
    expect(extractAmountToCents('付款成功 ￥1,234.56')).toBe(123456);
    expect(extractAmountToCents('支出人民币12.00元')).toBe(1200);
    expect(extractAmountToCents('收款12.5元')).toBe(1250);
    expect(extractAmountToCents('优惠0.01元')).toBe(1);
    expect(extractAmountToCents('RMB 88')).toBe(8800);
  });

  it('extractAmountToCents 无金额或非法金额返回 null', () => {
    expect(extractAmountToCents('您尾号1234的储蓄卡支出')).toBeNull();
    expect(extractAmountToCents('金额 12:30')).toBeNull();
    expect(extractAmountToCents('¥0.00')).toBeNull();
    expect(extractAmountToCents('¥12.345')).toBeNull();
    expect(extractAmountToCents('')).toBeNull();
  });

  it('extractExternalId 提取常见单号', () => {
    expect(extractExternalId('向美团付款¥35.00，交易单号 4200001234567890')).toBe('4200001234567890');
    expect(extractExternalId('订单号：2026122512345678')).toBe('2026122512345678');
    expect(extractExternalId('交易号 A1B2C3D4E5')).toBe('A1B2C3D4E5');
    expect(extractExternalId('流水号:123456')).toBe('123456');
    expect(extractExternalId('没有单号')).toBeNull();
    expect(extractExternalId('单号：12')).toBeNull();
  });

  it('classifyDirection 优先顺序：待收款 → 退回 → 收入 → 支出', () => {
    expect(classifyDirection('请收款¥50.00')).toBe('pending');
    expect(classifyDirection('待收款 ¥50.00')).toBe('pending');
    expect(classifyDirection('已退回¥100.00')).toBe('refund');
    expect(classifyDirection('退款成功¥19.90已退回余额')).toBe('refund');
    expect(classifyDirection('收款到账¥50.00')).toBe('income');
    expect(classifyDirection('已收款¥30.00')).toBe('income');
    expect(classifyDirection('张三已收钱¥100.00')).toBe('income');
    expect(classifyDirection('您尾号1234账户收入人民币500.00元')).toBe('income');
    expect(classifyDirection('已支付¥12.50')).toBe('expense');
    expect(classifyDirection('付款成功¥18.00')).toBe('expense');
    expect(classifyDirection('转账成功¥100.00')).toBe('expense');
    expect(classifyDirection('信用卡还款成功¥500.00')).toBe('expense');
    expect(classifyDirection('今天天气不错')).toBe('unknown');
  });

  it('extractByPatterns 与 cleanMerchant 清理首尾符号和尾缀', () => {
    expect(cleanMerchant('「美团」')).toBe('美团');
    expect(cleanMerchant('张三的转账')).toBe('张三');
    expect(cleanMerchant('   ')).toBeNull();
    expect(extractByPatterns('向美团付款¥35.00', [/向(.+?)(?:付款|转账|支付)/])).toBe('美团');
    expect(extractByPatterns('无商户信息', [/商户[:：]\s*(.+)/])).toBeNull();
    expect(cleanMerchant('超长商户名称'.repeat(10))).toHaveLength(30);
  });

  it('detectSelfTransfer 语境判定', () => {
    expect(detectSelfTransfer('信用卡还款成功¥500.00', null)).toBe(true);
    expect(detectSelfTransfer('零钱提现¥100.00', null)).toBe(true);
    expect(detectSelfTransfer('转入余额宝¥200.00', null)).toBe(true);
    expect(detectSelfTransfer('花呗还款成功¥300.00', null)).toBe(true);
    expect(detectSelfTransfer('本人账户转账¥100.00', null)).toBe(true);
    expect(detectSelfTransfer('花呗付款成功¥20.00', null)).toBe(false);
    expect(detectSelfTransfer('您尾号1234的信用卡消费人民币88.00元', '京东商城')).toBe(false);
    expect(detectSelfTransfer('向美团付款¥35.00', '美团')).toBe(false);
  });

  it('buildCandidate 映射方向、分类提示与本人划转', () => {
    expect(buildCandidate({ direction: 'refund', amount: 100, merchant: '美团', externalId: null, text: '已退款¥1.00' })).toEqual({
      type: 'refund', amount: 100, merchant: '美团', externalId: null, categoryHint: '退款',
    });
    expect(buildCandidate({ direction: 'income', amount: 100, merchant: null, externalId: null, text: '收款到账¥1.00' })).toEqual({
      type: 'income', amount: 100, merchant: null, externalId: null, categoryHint: null,
    });
    expect(buildCandidate({ direction: 'expense', amount: 100, merchant: '张三', externalId: null, text: '向张三转账¥1.00' })).toEqual({
      type: 'expense', amount: 100, merchant: '张三', externalId: null, categoryHint: '转账与往来',
    });
    expect(buildCandidate({ direction: 'expense', amount: 100, merchant: null, externalId: null, text: '信用卡还款成功¥1.00' })).toEqual({
      type: 'transfer', amount: 100, merchant: null, externalId: null, categoryHint: '转账与往来',
    });
    expect(buildCandidate({ direction: 'expense', amount: 100, merchant: '美团', externalId: null, text: '向美团付款¥1.00' })).toEqual({
      type: 'expense', amount: 100, merchant: '美团', externalId: null, categoryHint: null,
    });
    expect(buildCandidate({ direction: 'pending', amount: 100, merchant: null, externalId: null, text: '请收款¥1.00' })).toBeNull();
    expect(buildCandidate({ direction: 'unknown', amount: 100, merchant: null, externalId: null, text: 'x' })).toBeNull();
  });

  it('buildCandidateFromText 无金额、待收款、方向未知返回 null', () => {
    expect(buildCandidateFromText({ text: '请收款¥50.00', merchantPatterns: [] })).toBeNull();
    expect(buildCandidateFromText({ text: '已支付', merchantPatterns: [] })).toBeNull();
    expect(buildCandidateFromText({ text: '你好', merchantPatterns: [] })).toBeNull();
    expect(buildCandidateFromText({ text: '已支付¥12.50', merchantPatterns: [] })).toMatchObject({ type: 'expense', amount: 1250 });
  });

  it('toDedupeType 把 refund 归为 income', () => {
    expect(toDedupeType('refund')).toBe('income');
    expect(toDedupeType('transfer')).toBe('transfer');
    expect(toDedupeType('expense')).toBe('expense');
  });
});
```

- [x] **Step 3: 写微信与支付宝解析器测试**

创建 `__tests__/auto-entry-parser-wechat.test.ts`：

```ts
import { parseWechatEvent } from '../src/features/auto-entry/parsers/wechat';

describe('微信通知解析器', () => {
  it('已支付 → 支出', () => {
    expect(parseWechatEvent({ title: '微信支付', text: '已支付¥12.50' })).toEqual({
      type: 'expense', amount: 1250, merchant: null, externalId: null, categoryHint: null,
    });
  });

  it('向商户付款 → 支出并提取商户与单号', () => {
    expect(parseWechatEvent({ title: '微信支付', text: '微信支付凭证：向美团付款¥35.00，交易单号 4200001234567890' })).toMatchObject({
      type: 'expense', amount: 3500, merchant: '美团', externalId: '4200001234567890', categoryHint: null,
    });
  });

  it('在商户消费、商户名称字段 → 支出', () => {
    expect(parseWechatEvent({ title: '微信支付', text: '在星巴克消费¥32.00' })).toMatchObject({ type: 'expense', amount: 3200, merchant: '星巴克' });
    expect(parseWechatEvent({ title: '微信支付', text: '付款成功¥25.00，商户名称：瑞幸咖啡' })).toMatchObject({ type: 'expense', amount: 2500, merchant: '瑞幸咖啡' });
  });

  it('向个人转账默认按支出、分类提示「转账与往来」', () => {
    expect(parseWechatEvent({ title: '微信转账', text: '你已转账给张三¥100.00' })).toEqual({
      type: 'expense', amount: 10000, merchant: '张三', externalId: null, categoryHint: '转账与往来',
    });
    expect(parseWechatEvent({ title: '微信支付', text: '向李四转账¥200.00' })).toMatchObject({
      type: 'expense', amount: 20000, merchant: '李四', categoryHint: '转账与往来',
    });
  });

  it('收款到账 / 已收款 / 对方已收钱 → 收入', () => {
    expect(parseWechatEvent({ title: '微信收款助手', text: '收款到账¥50.00' })).toEqual({
      type: 'income', amount: 5000, merchant: null, externalId: null, categoryHint: null,
    });
    expect(parseWechatEvent({ title: '微信支付', text: '已收款¥30.00' })).toMatchObject({ type: 'income', amount: 3000, merchant: null });
    expect(parseWechatEvent({ title: '微信支付', text: '张三已收钱¥100.00' })).toMatchObject({ type: 'income', amount: 10000, merchant: '张三' });
    expect(parseWechatEvent({ title: '微信支付', text: '收款¥50.00' })).toMatchObject({ type: 'income', amount: 5000 });
    expect(parseWechatEvent({ title: '微信支付', text: '来自王五的转账¥66.00' })).toMatchObject({ type: 'income', amount: 6600, merchant: '王五' });
  });

  it('退回/退款 → refund 并带「退款」提示', () => {
    expect(parseWechatEvent({ title: '微信支付', text: '已退款¥25.00，原路退回' })).toEqual({
      type: 'refund', amount: 2500, merchant: null, externalId: null, categoryHint: '退款',
    });
    expect(parseWechatEvent({ title: '微信支付', text: '已退回¥100.00' })).toMatchObject({ type: 'refund', amount: 10000 });
  });

  it('本人账户关键词命中 → transfer', () => {
    expect(parseWechatEvent({ title: '微信支付', text: '信用卡还款成功¥500.00' })).toMatchObject({ type: 'transfer', amount: 50000, categoryHint: '转账与往来' });
    expect(parseWechatEvent({ title: '微信支付', text: '零钱提现¥100.00' })).toMatchObject({ type: 'transfer', amount: 10000 });
  });

  it('请收款/待收款、聊天消息、无关通知、缺金额返回 null', () => {
    expect(parseWechatEvent({ title: '微信支付', text: '请收款¥50.00' })).toBeNull();
    expect(parseWechatEvent({ title: '张三', text: '晚上吃饭吗' })).toBeNull();
    expect(parseWechatEvent({ title: '张三', text: '我已支付¥12.00' })).toBeNull();
    expect(parseWechatEvent({ title: '微信支付', text: '已支付' })).toBeNull();
    expect(parseWechatEvent({ title: '', text: '已支付¥12.00' })).toBeNull();
  });
});
```

创建 `__tests__/auto-entry-parser-alipay.test.ts`：

```ts
import { parseAlipayEvent } from '../src/features/auto-entry/parsers/alipay';

describe('支付宝通知解析器', () => {
  it('付款成功 → 支出', () => {
    expect(parseAlipayEvent({ title: '支付宝', text: '付款成功¥18.00' })).toEqual({
      type: 'expense', amount: 1800, merchant: null, externalId: null, categoryHint: null,
    });
  });

  it('向商户付款、在商户消费 → 支出并提取商户', () => {
    expect(parseAlipayEvent({ title: '支付宝服务', text: '你已成功向饿了么付款¥42.50' })).toMatchObject({ type: 'expense', amount: 4250, merchant: '饿了么' });
    expect(parseAlipayEvent({ title: '支付宝', text: '在盒马消费¥66.00，订单号：2026122512345678' })).toMatchObject({
      type: 'expense', amount: 6600, merchant: '盒马', externalId: '2026122512345678',
    });
  });

  it('转账成功默认按支出；个人转账提示「转账与往来」', () => {
    expect(parseAlipayEvent({ title: '支付宝', text: '转账成功¥100.00' })).toMatchObject({ type: 'expense', amount: 10000, categoryHint: null });
    expect(parseAlipayEvent({ title: '支付宝', text: '向张三转账¥100.00' })).toMatchObject({ type: 'expense', amount: 10000, merchant: '张三', categoryHint: '转账与往来' });
  });

  it('收款到账 → 收入', () => {
    expect(parseAlipayEvent({ title: '支付宝', text: '收款到账¥88.00' })).toEqual({
      type: 'income', amount: 8800, merchant: null, externalId: null, categoryHint: null,
    });
    expect(parseAlipayEvent({ title: '收款到账', text: '你已收款¥20.00' })).toMatchObject({ type: 'income', amount: 2000 });
  });

  it('退款 → refund', () => {
    expect(parseAlipayEvent({ title: '支付宝', text: '退款成功¥19.90已退回余额' })).toEqual({
      type: 'refund', amount: 1990, merchant: null, externalId: null, categoryHint: '退款',
    });
  });

  it('花呗还款 → transfer；花呗付款 → 普通支出；请收款返回 null', () => {
    expect(parseAlipayEvent({ title: '支付宝', text: '花呗还款成功¥300.00' })).toMatchObject({ type: 'transfer', amount: 30000 });
    expect(parseAlipayEvent({ title: '支付宝', text: '花呗付款成功¥20.00' })).toMatchObject({ type: 'expense', amount: 2000 });
    expect(parseAlipayEvent({ title: '支付宝', text: '请收款¥66.00' })).toBeNull();
  });

  it('标题不相关或缺少金额返回 null', () => {
    expect(parseAlipayEvent({ title: '朋友', text: '已支付¥10.00' })).toBeNull();
    expect(parseAlipayEvent({ title: '支付宝', text: '付款成功' })).toBeNull();
  });
});
```

- [x] **Step 4: 运行确认失败**

Run: `npx jest __tests__/auto-entry-parser-common.test.ts __tests__/auto-entry-parser-wechat.test.ts __tests__/auto-entry-parser-alipay.test.ts`
Expected: FAIL，模块不存在

- [x] **Step 5: 实现 src/features/auto-entry/parsers/common.ts**

```ts
import type { PendingEntryType } from '../../../db/types';
import type { ParsedCandidate } from '../types';

export type Direction = 'expense' | 'income' | 'refund' | 'pending' | 'unknown';

export function normalizeText(value: string): string {
  return value.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
}

const AMOUNT_RE = /(?:[¥￥]\s*|(?:RMB|CNY)\s*)([0-9][0-9,]*(?:\.[0-9]{1,2})?)|([0-9][0-9,]*(?:\.[0-9]{1,2})?)\s*元/;

/** 从通知文本提取第一处金额并转为整数「分」；无金额或非法返回 null。 */
export function extractAmountToCents(text: string): number | null {
  const match = AMOUNT_RE.exec(text);
  const raw = match?.[1] ?? match?.[2];
  if (!raw) return null;
  const [yuanPart, fracPart = ''] = raw.replace(/,/g, '').split('.');
  const cents = Number(yuanPart) * 100 + Number(fracPart.padEnd(2, '0'));
  if (!Number.isSafeInteger(cents) || cents <= 0) return null;
  return cents;
}

const EXTERNAL_ID_PATTERNS: RegExp[] = [
  /(?:交易单号|订单号|交易号|流水号|凭证号|单号)[:：\s]*([A-Za-z0-9]{6,})/,
];

export function extractExternalId(text: string): string | null {
  for (const pattern of EXTERNAL_ID_PATTERNS) {
    const match = pattern.exec(text);
    if (match?.[1]) return match[1];
  }
  return null;
}

const PENDING_RECEIPT_RE = /(请收款|待收款|等待.{0,4}收款|待你收款|待确认收款)/;
const REFUND_RE = /(已退回|已退还|退回|退还|退款)/;
const INCOME_RE = /(收款到账|已收款|已收钱|收款成功|收到(?:一笔)?(?:转账|付款|红包)|已收到|入账|收入|转入|来自.+?的(?:付款|转账|红包)|收款\s*[¥￥])/;
const EXPENSE_RE = /(已支付|支付成功|付款成功|已付款|已扣款|扣款成功|消费|支出|付款|还款|转账成功|已转账|转账给|转出|取现|提现|你已转账|付款给)/;

/** 方向映射：待收款 / 退回 / 收入 / 支出，按此优先级匹配。 */
export function classifyDirection(text: string): Direction {
  if (PENDING_RECEIPT_RE.test(text)) return 'pending';
  if (REFUND_RE.test(text)) return 'refund';
  if (INCOME_RE.test(text)) return 'income';
  if (EXPENSE_RE.test(text)) return 'expense';
  return 'unknown';
}

export function cleanMerchant(raw: string): string | null {
  let value = raw.replace(/^[「“"'【\[]+|[」”"'】\]]+$/g, '').trim();
  value = value.replace(/(?:的)?(?:转账|付款|支付)$/, '').trim();
  if (!value) return null;
  return value.length > 30 ? value.slice(0, 30) : value;
}

export function extractByPatterns(text: string, patterns: RegExp[]): string | null {
  for (const pattern of patterns) {
    const match = pattern.exec(text);
    const raw = match?.[1]?.trim();
    if (!raw) continue;
    const cleaned = cleanMerchant(raw);
    if (cleaned) return cleaned;
  }
  return null;
}

const SELF_TRANSFER_DIRECT_RE = /(还款|提现|余额宝|零钱通|本人)/;

/** 本人账户关键词 → 内部划转。对「信用卡/花呗」做语境收敛，避免把日常消费误判为转账。 */
export function detectSelfTransfer(text: string, merchant: string | null): boolean {
  const combined = `${text} ${merchant ?? ''}`;
  if (SELF_TRANSFER_DIRECT_RE.test(combined)) return true;
  if (/花呗/.test(combined) && !/花呗(付款|支付|消费)/.test(combined)) return true;
  if (/信用卡/.test(combined) && /(转账|转入|转出|充值)/.test(combined)) return true;
  return false;
}

export interface BuildCandidateParams {
  direction: Direction;
  amount: number;
  merchant: string | null;
  externalId: string | null;
  text: string;
}

export function buildCandidate(params: BuildCandidateParams): ParsedCandidate | null {
  const { direction, amount, merchant, externalId, text } = params;
  if (!Number.isSafeInteger(amount) || amount <= 0) return null;
  if (direction === 'refund') return { type: 'refund', amount, merchant, externalId, categoryHint: '退款' };
  if (direction === 'income') return { type: 'income', amount, merchant, externalId, categoryHint: null };
  if (direction === 'expense') {
    if (detectSelfTransfer(text, merchant)) return { type: 'transfer', amount, merchant, externalId, categoryHint: '转账与往来' };
    return {
      type: 'expense', amount, merchant, externalId,
      categoryHint: /(转账|汇款)/.test(text) ? '转账与往来' : null,
    };
  }
  return null;
}

export interface CandidateFromTextParams {
  text: string;
  merchantPatterns: RegExp[];
}

/** 解析器公共收尾：提取金额/方向/商户/单号并构造候选；不满足条件返回 null。 */
export function buildCandidateFromText(params: CandidateFromTextParams): ParsedCandidate | null {
  const { text, merchantPatterns } = params;
  const amount = extractAmountToCents(text);
  if (amount === null) return null;
  const direction = classifyDirection(text);
  if (direction === 'unknown' || direction === 'pending') return null;
  const merchant = extractByPatterns(text, merchantPatterns);
  const externalId = extractExternalId(text);
  return buildCandidate({ direction, amount, merchant, externalId, text });
}

export function toDedupeType(type: ParsedCandidate['type']): PendingEntryType {
  return type === 'refund' ? 'income' : type;
}
```

- [x] **Step 6: 实现微信与支付宝解析器**

`src/features/auto-entry/parsers/wechat.ts`：

```ts
import type { ParsedCandidate, ParserInput } from '../types';
import { buildCandidateFromText, normalizeText } from './common';

const WECHAT_TITLE_RE = /微信(支付|收款|转账|退款)/;

const MERCHANT_PATTERNS: RegExp[] = [
  /商户(?:名称)?[:：]\s*([^，,。;；\s]+)/,
  /收款方[:：]\s*([^，,。;；\s]+)/,
  /向(.+?)(?:付款|转账|支付)/,
  /付款给(.+?)(?:[，,。;；\s¥￥]|$)/,
  /转账给(.+?)(?:[，,。;；\s¥￥]|$)/,
  /在(.+?)(?:消费|支付|付款)/,
  /([^你对\s]{1,20})已(?:收款|收钱)/,
  /来自(.+?)的(?:付款|转账|红包)/,
  /收到(.+?)的(?:付款|转账|红包)/,
];

/** 仅解析微信支付/收款/转账/退款类通知；普通聊天消息（标题为联系人）直接忽略。 */
export function parseWechatEvent(input: ParserInput): ParsedCandidate | null {
  const title = normalizeText(input.title);
  const text = normalizeText(input.text);
  if (!title || !WECHAT_TITLE_RE.test(title)) return null;
  if (!text) return null;
  return buildCandidateFromText({ text, merchantPatterns: MERCHANT_PATTERNS });
}
```

`src/features/auto-entry/parsers/alipay.ts`：

```ts
import type { ParsedCandidate, ParserInput } from '../types';
import { buildCandidateFromText, normalizeText } from './common';

const ALIPAY_TITLE_RE = /支付宝|付款成功|收款到账|转账成功|退款/;

const MERCHANT_PATTERNS: RegExp[] = [
  /商户(?:名称)?[:：]\s*([^，,。;；\s]+)/,
  /收款方[:：]\s*([^，,。;；\s]+)/,
  /向(.+?)(?:付款|转账|支付)/,
  /付款给(.+?)(?:[，,。;；\s¥￥]|$)/,
  /转账给(.+?)(?:[，,。;；\s¥￥]|$)/,
  /在(.+?)(?:消费|支付|付款)/,
  /来自(.+?)的(?:付款|转账|红包)/,
  /收到(.+?)的(?:付款|转账|红包)/,
];

export function parseAlipayEvent(input: ParserInput): ParsedCandidate | null {
  const title = normalizeText(input.title);
  const text = normalizeText(input.text);
  if (!title || !ALIPAY_TITLE_RE.test(title)) return null;
  if (!text) return null;
  return buildCandidateFromText({ text, merchantPatterns: MERCHANT_PATTERNS });
}
```

- [x] **Step 7: 运行测试与类型检查并提交**

Run: `npx jest __tests__/auto-entry-parser-common.test.ts __tests__/auto-entry-parser-wechat.test.ts __tests__/auto-entry-parser-alipay.test.ts && npm run typecheck`
Expected: PASS，typecheck 0

```bash
git add -A && git commit -m "feat: 添加微信与支付宝通知解析器"
```

---

### Task 4: 银行/短信解析器、渠道过滤与解析分发

**Files:**
- Create: `src/features/auto-entry/parsers/bank.ts`、`src/features/auto-entry/parsers/sms.ts`、`src/features/auto-entry/parsers/index.ts`、`src/features/auto-entry/packages.ts`
- Create: `__tests__/auto-entry-parser-bank.test.ts`、`__tests__/auto-entry-parser-sms.test.ts`、`__tests__/auto-entry-packages.test.ts`

**Interfaces:**
- Produces `bank.ts`：`BANK_NOISE_RE`、`parseBankEvent(input: ParserInput): ParsedCandidate | null`
- Produces `sms.ts`：`SMS_NOISE_RE`、`isBankSmsSender(sender: string, text?: string): boolean`、`parseSmsEvent(input: ParserInput): ParsedCandidate | null`
- Produces `parsers/index.ts`：`parseAutoEntryEvent(event: AutoEntryEvent, source: AutoEntrySource): ParsedCandidate | null`
- Produces `packages.ts`：`WECHAT_PACKAGE`、`ALIPAY_PACKAGE`、`BANK_PACKAGES`、`resolveSourceFromPackage(packageName): AutoEntrySource | null`、`resolveSource(event: Pick<AutoEntryEvent, 'channel' | 'packageName' | 'sender' | 'text'>): AutoEntrySource | null`
- 包名前缀与 Kotlin 侧 `AutoEntryPackages` 保持一致（Task 9）

- [ ] **Step 1: 写银行通知解析器测试**

创建 `__tests__/auto-entry-parser-bank.test.ts`：

```ts
import { parseBankEvent } from '../src/features/auto-entry/parsers/bank';

describe('银行 App 通知解析器', () => {
  it('储蓄卡支出（含尾号、日期时间、余额）→ 支出', () => {
    expect(parseBankEvent({
      title: '招商银行',
      text: '您尾号1234的储蓄卡12月25日12:30支出人民币12.00元，余额1000.00元',
    })).toEqual({ type: 'expense', amount: 1200, merchant: null, externalId: null, categoryHint: null });
  });

  it('信用卡消费 + 商户 → 支出且不误判为本人划转', () => {
    expect(parseBankEvent({
      title: '招商银行',
      text: '您尾号1234的信用卡消费人民币88.00元，商户：京东商城',
    })).toMatchObject({ type: 'expense', amount: 8800, merchant: '京东商城', categoryHint: null });
  });

  it('收入入账 + 对方户名 → 收入', () => {
    expect(parseBankEvent({
      title: '工商银行',
      text: '您尾号1234的账户收入人民币500.00元，对方户名：张三',
    })).toMatchObject({ type: 'income', amount: 50000, merchant: '张三' });
  });

  it('转账支出 → 支出提示「转账与往来」；信用卡还款 → transfer', () => {
    expect(parseBankEvent({ title: '建设银行', text: '您尾号1234的账户转账支出人民币200.00元' })).toMatchObject({
      type: 'expense', amount: 20000, categoryHint: '转账与往来',
    });
    expect(parseBankEvent({ title: '招商银行', text: '您尾号1234的信用卡还款人民币500.00元' })).toMatchObject({ type: 'transfer', amount: 50000 });
  });

  it('退款 → refund；验证码/营销/无金额 → null', () => {
    expect(parseBankEvent({ title: '农业银行', text: '您尾号1234的账户退款人民币25.00元' })).toMatchObject({ type: 'refund', amount: 2500 });
    expect(parseBankEvent({ title: '工商银行', text: '验证码123456，您正在进行支付，请勿泄露' })).toBeNull();
    expect(parseBankEvent({ title: '招商银行', text: '信用卡账单已出，点击查看' })).toBeNull();
    expect(parseBankEvent({ title: '招商银行', text: '您尾号1234的储蓄卡支出人民币10.00元' })).toMatchObject({ type: 'expense', amount: 1000 });
  });
});
```

- [ ] **Step 2: 写短信解析器测试**

创建 `__tests__/auto-entry-parser-sms.test.ts`：

```ts
import { isBankSmsSender, parseSmsEvent } from '../src/features/auto-entry/parsers/sms';

describe('银行短信解析器', () => {
  it('识别银行短号与带银行签名的长号码', () => {
    expect(isBankSmsSender('95588')).toBe(true);
    expect(isBankSmsSender('95555', '')).toBe(true);
    expect(isBankSmsSender('10690001', '【招商银行】您尾号1234账户支出人民币10.00元')).toBe(true);
    expect(isBankSmsSender('10086', '【中国移动】您的话费')).toBe(false);
    expect(isBankSmsSender('', '【招商银行】')).toBe(false);
    expect(isBankSmsSender('10690001', '【某某科技】验证码123456')).toBe(false);
  });

  it('支出（消费）→ 支出', () => {
    expect(parseSmsEvent({
      title: '', sender: '95588',
      text: '【工商银行】您尾号1234账户12月25日12:30支出(消费)人民币12.00元，余额5678.90元',
    })).toEqual({ type: 'expense', amount: 1200, merchant: null, externalId: null, categoryHint: null });
  });

  it('收入入账 + 对方户名 → 收入', () => {
    expect(parseSmsEvent({
      title: '', sender: '95555', text: '【招商银行】您尾号1234账户收入人民币500.00元，对方户名：李四',
    })).toMatchObject({ type: 'income', amount: 50000, merchant: '李四' });
  });

  it('转账支出 → 支出提示「转账与往来」；退款 → refund；信用卡还款 → transfer', () => {
    expect(parseSmsEvent({
      title: '', sender: '95533', text: '【建设银行】您尾号1234账户转账支出人民币200.00元',
    })).toMatchObject({ type: 'expense', amount: 20000, categoryHint: '转账与往来' });
    expect(parseSmsEvent({
      title: '', sender: '95599', text: '【农业银行】您尾号1234账户退款收入人民币25.00元',
    })).toMatchObject({ type: 'refund', amount: 2500, categoryHint: '退款' });
    expect(parseSmsEvent({
      title: '', sender: '95588', text: '【工商银行】您尾号1234信用卡还款人民币500.00元',
    })).toMatchObject({ type: 'transfer', amount: 50000 });
  });

  it('带单号的短信提取单号', () => {
    expect(parseSmsEvent({
      title: '', sender: '95588', text: '【工商银行】您尾号1234账户支出人民币12.00元，流水号：202612250001',
    })).toMatchObject({ type: 'expense', amount: 1200, externalId: '202612250001' });
  });

  it('验证码、营销、非银行号码、缺金额 → null', () => {
    expect(parseSmsEvent({ title: '', sender: '95588', text: '【工商银行】验证码123456，您正在登录，请勿泄露' })).toBeNull();
    expect(parseSmsEvent({ title: '', sender: '95555', text: '【招商银行】账单分期优惠活动，回复T退订' })).toBeNull();
    expect(parseSmsEvent({ title: '', sender: '10086', text: '【中国移动】您的话费支出人民币10.00元' })).toBeNull();
    expect(parseSmsEvent({ title: '', sender: '95588', text: '【工商银行】您尾号1234账户支出人民币' })).toBeNull();
    expect(parseSmsEvent({ title: '', sender: '', text: '【工商银行】您尾号1234账户支出人民币12.00元' })).toBeNull();
  });
});
```

- [ ] **Step 3: 写渠道过滤与分发测试**

创建 `__tests__/auto-entry-packages.test.ts`：

```ts
import { parseAutoEntryEvent } from '../src/features/auto-entry/parsers/index';
import { BANK_PACKAGES, resolveSource, resolveSourceFromPackage } from '../src/features/auto-entry/packages';

describe('渠道过滤', () => {
  it('包名映射到来源，未知包名返回 null', () => {
    expect(resolveSourceFromPackage('com.tencent.mm')).toBe('wechat');
    expect(resolveSourceFromPackage('com.eg.android.AlipayGphone')).toBe('alipay');
    expect(resolveSourceFromPackage('cmb.pb')).toBe('bank');
    expect(resolveSourceFromPackage('com.icbc')).toBe('bank');
    expect(resolveSourceFromPackage('com.example.chat')).toBeNull();
    expect(resolveSourceFromPackage(null)).toBeNull();
    expect(BANK_PACKAGES['cmb.pb']).toBe('招商银行');
  });

  it('短信渠道只接受银行发件人；通知/无障碍按包名过滤', () => {
    expect(resolveSource({ channel: 'sms', packageName: null, sender: '95588', text: '支出人民币12.00元' })).toBe('sms');
    expect(resolveSource({ channel: 'sms', packageName: null, sender: '10086', text: '【中国移动】' })).toBeNull();
    expect(resolveSource({ channel: 'notification', packageName: 'com.tencent.mm', text: '' })).toBe('wechat');
    expect(resolveSource({ channel: 'accessibility', packageName: 'com.eg.android.AlipayGphone', text: '' })).toBe('alipay');
    expect(resolveSource({ channel: 'notification', packageName: 'com.other.app', text: '' })).toBeNull();
  });

  it('parseAutoEntryEvent 按来源分发到对应解析器', () => {
    expect(parseAutoEntryEvent({ channel: 'notification', packageName: 'com.tencent.mm', title: '微信支付', text: '已支付¥12.00', postedAt: '2026-12-25T12:00:00' }, 'wechat')).toMatchObject({ type: 'expense', amount: 1200 });
    expect(parseAutoEntryEvent({ channel: 'notification', packageName: 'com.eg.android.AlipayGphone', title: '支付宝', text: '付款成功¥8.00', postedAt: '2026-12-25T12:00:00' }, 'alipay')).toMatchObject({ type: 'expense', amount: 800 });
    expect(parseAutoEntryEvent({ channel: 'notification', packageName: 'cmb.pb', title: '招商银行', text: '您尾号1234的储蓄卡支出人民币9.00元', postedAt: '2026-12-25T12:00:00' }, 'bank')).toMatchObject({ type: 'expense', amount: 900 });
    expect(parseAutoEntryEvent({ channel: 'sms', packageName: null, sender: '95588', title: '', text: '【工商银行】您尾号1234账户支出人民币5.00元', postedAt: '2026-12-25T12:00:00' }, 'sms')).toMatchObject({ type: 'expense', amount: 500 });
    expect(parseAutoEntryEvent({ channel: 'notification', packageName: 'cmb.pb', title: '招商银行', text: '您尾号1234的储蓄卡支出人民币9.00元', postedAt: '2026-12-25T12:00:00' }, 'sms')).toBeNull();
  });
});
```

- [ ] **Step 4: 运行确认失败**

Run: `npx jest __tests__/auto-entry-parser-bank.test.ts __tests__/auto-entry-parser-sms.test.ts __tests__/auto-entry-packages.test.ts`
Expected: FAIL，模块不存在

- [ ] **Step 5: 实现 bank.ts、sms.ts、parsers/index.ts、packages.ts**

`src/features/auto-entry/parsers/bank.ts`：

```ts
import type { ParsedCandidate, ParserInput } from '../types';
import { buildCandidateFromText, normalizeText } from './common';

export const BANK_NOISE_RE = /(验证码|校验码|动态码|密码|营销|退订|回复T|优惠券|优惠活动|立减|满减|抽奖|中奖|还款提醒|账单已出|最低还款|分期|促销|广告)/;

const MERCHANT_PATTERNS: RegExp[] = [
  /对方户名[:：]?\s*([^，,。;；\s]+)/,
  /商户(?:名称)?[:：]\s*([^，,。;；\s]+)/,
  /收款方[:：]\s*([^，,。;；\s]+)/,
  /在(.+?)(?:消费|支付|付款)/,
  /向(.+?)(?:转账|付款|支付)/,
  /转账给(.+?)(?:[，,。;；\s¥￥]|$)/,
  /来自(.+?)的(?:付款|转账|红包)/,
];

export function parseBankEvent(input: ParserInput): ParsedCandidate | null {
  const title = normalizeText(input.title);
  const text = normalizeText(input.text);
  const combined = `${title} ${text}`.trim();
  if (!combined) return null;
  if (BANK_NOISE_RE.test(combined)) return null;
  return buildCandidateFromText({ text: combined, merchantPatterns: MERCHANT_PATTERNS });
}
```

`src/features/auto-entry/parsers/sms.ts`：

```ts
import type { ParsedCandidate, ParserInput } from '../types';
import { buildCandidateFromText, normalizeText } from './common';

const BANK_SMS_SHORT_CODE_RE = /^95\d{3}$/;
const BANK_SIGNATURE_RE = /[【\[]([^】\]]*银行[^】\]]*)[】\]]/;

export const SMS_NOISE_RE = /(验证码|校验码|动态码|密码|登录|注册|营销|退订|回复T|回复TD|优惠|活动|立减|满减|抽奖|中奖|积分|还款提醒|账单已出|最低还款|分期|促销|广告|流量|话费)/;

/** 银行短信发件人：95xxx 银行短号，或正文带「【XX银行】」签名。 */
export function isBankSmsSender(sender: string, text = ''): boolean {
  const value = sender.trim();
  if (!value) return false;
  if (BANK_SMS_SHORT_CODE_RE.test(value)) return true;
  return BANK_SIGNATURE_RE.test(text);
}

const MERCHANT_PATTERNS: RegExp[] = [
  /对方户名[:：]?\s*([^，,。;；\s]+)/,
  /商户(?:名称)?[:：]\s*([^，,。;；\s]+)/,
  /收款方[:：]\s*([^，,。;；\s]+)/,
  /在(.+?)(?:消费|支付|付款)/,
  /向(.+?)(?:转账|付款|支付)/,
  /来自(.+?)的(?:付款|转账|红包)/,
];

export function parseSmsEvent(input: ParserInput): ParsedCandidate | null {
  const sender = (input.sender ?? '').trim();
  const text = normalizeText(input.text);
  if (!sender || !text) return null;
  if (!isBankSmsSender(sender, text)) return null;
  if (SMS_NOISE_RE.test(text)) return null;
  return buildCandidateFromText({ text, merchantPatterns: MERCHANT_PATTERNS });
}
```

`src/features/auto-entry/parsers/index.ts`：

```ts
import type { AutoEntrySource } from '../../../db/types';
import type { AutoEntryEvent, ParsedCandidate } from '../types';
import { parseAlipayEvent } from './alipay';
import { parseBankEvent } from './bank';
import { parseSmsEvent } from './sms';
import { parseWechatEvent } from './wechat';

export function parseAutoEntryEvent(event: AutoEntryEvent, source: AutoEntrySource): ParsedCandidate | null {
  const input = { title: event.title, text: event.text, sender: event.sender ?? null };
  switch (source) {
    case 'wechat': return parseWechatEvent(input);
    case 'alipay': return parseAlipayEvent(input);
    case 'bank': return parseBankEvent(input);
    case 'sms': return parseSmsEvent(input);
    default: return null;
  }
}
```

`src/features/auto-entry/packages.ts`：

```ts
import type { AutoEntryChannel, AutoEntrySource } from '../../db/types';
import { isBankSmsSender } from './parsers/sms';

export const WECHAT_PACKAGE = 'com.tencent.mm';
export const ALIPAY_PACKAGE = 'com.eg.android.AlipayGphone';

/** 与 Kotlin 侧 AutoEntryPackages.BANK_PACKAGES 保持一致。 */
export const BANK_PACKAGES: Record<string, string> = {
  'cmb.pb': '招商银行',
  'com.icbc': '工商银行',
  'com.chinamworld.main': '建设银行',
  'com.android.bankabc': '农业银行',
  'com.chinamworld.bocmbci': '中国银行',
  'com.bankcomm.Bankcomm': '交通银行',
  'com.yitong.mbank.psbc': '邮储银行',
  'com.ecitic.bank.mobile': '中信银行',
  'cn.com.spdb.mobilebank.per': '浦发银行',
  'com.cib.cibmb': '兴业银行',
  'cn.com.cmbc.newmbank': '民生银行',
  'com.cebbank.mobile.cemb': '光大银行',
  'com.pingan.paces.ccms': '平安银行',
  'com.cgbchina.xpt': '广发银行',
};

export function resolveSourceFromPackage(packageName: string | null | undefined): AutoEntrySource | null {
  if (!packageName) return null;
  if (packageName === WECHAT_PACKAGE) return 'wechat';
  if (packageName === ALIPAY_PACKAGE) return 'alipay';
  if (packageName in BANK_PACKAGES) return 'bank';
  return null;
}

export interface SourceResolveEvent {
  channel: AutoEntryChannel;
  packageName: string | null;
  sender?: string | null;
  text: string;
}

export function resolveSource(event: SourceResolveEvent): AutoEntrySource | null {
  if (event.channel === 'sms') return isBankSmsSender(event.sender ?? '', event.text) ? 'sms' : null;
  return resolveSourceFromPackage(event.packageName);
}
```

- [ ] **Step 6: 运行测试与类型检查并提交**

Run: `npx jest __tests__/auto-entry-parser-bank.test.ts __tests__/auto-entry-parser-sms.test.ts __tests__/auto-entry-packages.test.ts && npm run typecheck`
Expected: PASS，typecheck 0

```bash
git add -A && git commit -m "feat: 添加银行与短信解析器及渠道过滤"
```

---

### Task 5: 去重纯函数

**Files:**
- Create: `src/features/auto-entry/dedupe.ts`
- Create: `__tests__/auto-entry-dedupe.test.ts`

**Interfaces:**
- Produces:
  - `DEDUPE_PENDING_WINDOW_MS = 90_000`、`DEDUPE_TRANSACTION_WINDOW_MS = 300_000`
  - `SourceGroup = 'wechat' | 'alipay' | 'bank'`
  - `DedupeCandidate { source: AutoEntrySource; type: PendingEntryType; amount; merchant; externalId; occurredAt }`
  - `DedupeTarget { id: string; source: string; type: string; amount; merchant; externalId; occurredAt }`
  - `sourceGroup(source: string): SourceGroup | null`（wechat→wechat；alipay→alipay；bank/sms→bank；其它→null）
  - `isDuplicateCandidate(candidate, target, windowMs: number): boolean`
  - `findDuplicate(candidate, targets: DedupeTarget[], windowMs: number): DedupeTarget | null`
- 规则：候选与目标都有 `externalId` 时只按单号判定（相同→重复，不同→两笔，不受时间和商户影响）；否则须同来源组、同类型、同金额、商户兼容（任一方为空视为兼容，双方非空需忽略大小写/首尾空格后相等）、发生时间差 ≤ `windowMs`

- [ ] **Step 1: 写去重测试**

创建 `__tests__/auto-entry-dedupe.test.ts`：

```ts
import {
  DEDUPE_PENDING_WINDOW_MS, DEDUPE_TRANSACTION_WINDOW_MS, findDuplicate, isDuplicateCandidate, sourceGroup,
  type DedupeCandidate, type DedupeTarget,
} from '../src/features/auto-entry/dedupe';

function target(overrides: Partial<DedupeTarget> = {}): DedupeTarget {
  return {
    id: 't1', source: 'wechat', type: 'expense', amount: 1250, merchant: '美团',
    externalId: null, occurredAt: '2026-12-25T12:00:00', ...overrides,
  };
}

function candidate(overrides: Partial<DedupeCandidate> = {}): DedupeCandidate {
  return {
    source: 'wechat', type: 'expense', amount: 1250, merchant: '美团',
    externalId: null, occurredAt: '2026-12-25T12:01:00', ...overrides,
  };
}

describe('去重规则', () => {
  it('来源分组：微信系 / 支付宝系 / 银行-SMS 系；manual 无分组', () => {
    expect(sourceGroup('wechat')).toBe('wechat');
    expect(sourceGroup('alipay')).toBe('alipay');
    expect(sourceGroup('bank')).toBe('bank');
    expect(sourceGroup('sms')).toBe('bank');
    expect(sourceGroup('manual')).toBeNull();
    expect(sourceGroup('csv')).toBeNull();
  });

  it('同来源组、同金额、同方向、90 秒内视为同一笔', () => {
    expect(isDuplicateCandidate(candidate(), target(), DEDUPE_PENDING_WINDOW_MS)).toBe(true);
    expect(isDuplicateCandidate(candidate({ source: 'bank' }), target({ source: 'sms' }), DEDUPE_PENDING_WINDOW_MS)).toBe(true);
  });

  it('90 秒边界：恰好 90 秒算重复，91 秒不算', () => {
    expect(isDuplicateCandidate(candidate({ occurredAt: '2026-12-25T12:01:30' }), target(), DEDUPE_PENDING_WINDOW_MS)).toBe(true);
    expect(isDuplicateCandidate(candidate({ occurredAt: '2026-12-25T12:01:31' }), target(), DEDUPE_PENDING_WINDOW_MS)).toBe(false);
  });

  it('5 分钟流水窗口', () => {
    expect(isDuplicateCandidate(candidate({ occurredAt: '2026-12-25T12:05:00' }), target(), DEDUPE_TRANSACTION_WINDOW_MS)).toBe(true);
    expect(isDuplicateCandidate(candidate({ occurredAt: '2026-12-25T12:05:01' }), target(), DEDUPE_TRANSACTION_WINDOW_MS)).toBe(false);
  });

  it('来源组、方向、金额、商户任一不匹配则不合并', () => {
    expect(isDuplicateCandidate(candidate({ source: 'alipay' }), target(), DEDUPE_PENDING_WINDOW_MS)).toBe(false);
    expect(isDuplicateCandidate(candidate({ type: 'income' }), target(), DEDUPE_PENDING_WINDOW_MS)).toBe(false);
    expect(isDuplicateCandidate(candidate({ amount: 1251 }), target(), DEDUPE_PENDING_WINDOW_MS)).toBe(false);
    expect(isDuplicateCandidate(candidate({ merchant: '饿了么' }), target(), DEDUPE_PENDING_WINDOW_MS)).toBe(false);
  });

  it('商户为空视为兼容；大小写与首尾空格归一化', () => {
    expect(isDuplicateCandidate(candidate({ merchant: null }), target(), DEDUPE_PENDING_WINDOW_MS)).toBe(true);
    expect(isDuplicateCandidate(candidate({ merchant: ' 美团 ' }), target({ merchant: '美团' }), DEDUPE_PENDING_WINDOW_MS)).toBe(true);
    expect(isDuplicateCandidate(candidate({ merchant: 'Starbucks' }), target({ merchant: 'starbucks' }), DEDUPE_PENDING_WINDOW_MS)).toBe(true);
  });

  it('有单号时以单号为准：同单号跨时间重复，不同单号 90 秒内也视为两笔', () => {
    expect(isDuplicateCandidate(candidate({ externalId: 'wx-1', occurredAt: '2026-12-25T15:00:00' }), target({ externalId: 'wx-1' }), DEDUPE_PENDING_WINDOW_MS)).toBe(true);
    expect(isDuplicateCandidate(candidate({ externalId: 'wx-2' }), target({ externalId: 'wx-1' }), DEDUPE_PENDING_WINDOW_MS)).toBe(false);
    expect(isDuplicateCandidate(candidate({ externalId: 'wx-1' }), target({ externalId: null }), DEDUPE_PENDING_WINDOW_MS)).toBe(true);
    expect(isDuplicateCandidate(candidate({ externalId: null }), target({ externalId: 'wx-1' }), DEDUPE_PENDING_WINDOW_MS)).toBe(true);
  });

  it('来源为 manual/csv 的流水不参与去重', () => {
    expect(isDuplicateCandidate(candidate(), target({ source: 'manual' }), DEDUPE_PENDING_WINDOW_MS)).toBe(false);
    expect(isDuplicateCandidate(candidate({ source: 'wechat' }), target({ source: 'csv' }), DEDUPE_TRANSACTION_WINDOW_MS)).toBe(false);
  });

  it('findDuplicate 返回首个命中的目标（保留 id 供补全信息）', () => {
    const targets = [
      target({ id: 'a', amount: 999 }),
      target({ id: 'b' }),
      target({ id: 'c' }),
    ];
    expect(findDuplicate(candidate(), targets, DEDUPE_PENDING_WINDOW_MS)?.id).toBe('b');
    expect(findDuplicate(candidate({ amount: 1 }), targets, DEDUPE_PENDING_WINDOW_MS)).toBeNull();
    expect(findDuplicate(candidate(), [], DEDUPE_PENDING_WINDOW_MS)).toBeNull();
  });
});
```

- [ ] **Step 2: 运行确认失败**

Run: `npx jest __tests__/auto-entry-dedupe.test.ts`
Expected: FAIL，模块不存在

- [ ] **Step 3: 实现 src/features/auto-entry/dedupe.ts**

```ts
import type { AutoEntrySource, PendingEntryType } from '../../db/types';

export const DEDUPE_PENDING_WINDOW_MS = 90_000;
export const DEDUPE_TRANSACTION_WINDOW_MS = 300_000;

export type SourceGroup = 'wechat' | 'alipay' | 'bank';

export interface DedupeCandidate {
  source: AutoEntrySource;
  type: PendingEntryType;
  amount: number;
  merchant: string | null;
  externalId: string | null;
  occurredAt: string;
}

export interface DedupeTarget {
  id: string;
  source: string;
  type: string;
  amount: number;
  merchant: string | null;
  externalId: string | null;
  occurredAt: string;
}

/** 微信系 / 支付宝系 / 银行-SMS 系分开去重；manual、csv 返回 null（不参与去重）。 */
export function sourceGroup(source: string): SourceGroup | null {
  if (source === 'wechat') return 'wechat';
  if (source === 'alipay') return 'alipay';
  if (source === 'bank' || source === 'sms') return 'bank';
  return null;
}

function normalizeMerchant(value: string | null): string | null {
  const trimmed = value?.trim().toLowerCase();
  return trimmed ? trimmed : null;
}

function merchantsCompatible(a: string | null, b: string | null): boolean {
  const na = normalizeMerchant(a);
  const nb = normalizeMerchant(b);
  if (!na || !nb) return true;
  return na === nb;
}

function timeDiffMs(a: string, b: string): number {
  return Math.abs(new Date(a).getTime() - new Date(b).getTime());
}

/**
 * 判断候选与一个已有目标是否重复：
 * - 双方都有单号时以单号为准（相同 → 重复；不同 → 两笔，不按时间/商户合并）；
 * - 否则要求同来源组、同方向、同金额、商户兼容，且时间差在窗口内。
 */
export function isDuplicateCandidate(candidate: DedupeCandidate, target: DedupeTarget, windowMs: number): boolean {
  if (candidate.externalId && target.externalId) return candidate.externalId === target.externalId;
  const group = sourceGroup(candidate.source);
  if (!group || sourceGroup(target.source) !== group) return false;
  if (target.type !== candidate.type) return false;
  if (target.amount !== candidate.amount) return false;
  if (!merchantsCompatible(candidate.merchant, target.merchant)) return false;
  return timeDiffMs(candidate.occurredAt, target.occurredAt) <= windowMs;
}

export function findDuplicate(candidate: DedupeCandidate, targets: DedupeTarget[], windowMs: number): DedupeTarget | null {
  return targets.find((target) => isDuplicateCandidate(candidate, target, windowMs)) ?? null;
}
```

- [ ] **Step 4: 运行测试与类型检查并提交**

Run: `npx jest __tests__/auto-entry-dedupe.test.ts && npm run typecheck`
Expected: PASS，typecheck 0

```bash
git add -A && git commit -m "feat: 添加自动记账去重规则"
```

---

### Task 6: 规则匹配与默认归类

**Files:**
- Create: `src/features/auto-entry/rules.ts`、`src/features/auto-entry/defaults.ts`
- Create: `__tests__/auto-entry-rules.test.ts`、`__tests__/auto-entry-defaults.test.ts`

**Interfaces:**
- Produces `rules.ts`：
  - `normalizeMatchValue(value: string): string`（trim + 小写）
  - `ruleMatchesEntry(rule: Pick<AutoImportRule, 'source' | 'matchType' | 'matchValue'>, entry: { source: AutoEntrySource; merchant: string | null }): boolean`
  - `findMatchingRule<T extends Pick<AutoImportRule, 'source' | 'matchType' | 'matchValue' | 'hitCount'>>(rules: T[], entry): T | null`（排序：merchant 精确优先 → 同源规则优先于 any → hitCount 高优先 → matchValue 长优先）
- Produces `defaults.ts`：
  - `resolveDefaultAccountId(db, source: AutoEntrySource): string | null`（wechat→`wechat` 类型账户；alipay→`alipay`；bank/sms→`debit`；缺失时回退第一个 debit，再回退第一个未归档账户，无则 null）
  - `resolveDefaultCategoryId(db, kind: 'expense' | 'income', hint: string | null): string | null`（先按 hint 名称匹配未归档分类，再回退 expense→「其他」、income→「其他收入」，再无则取第一个未归档一级分类，最后取第一个未归档分类，无则 null）
  - `suggestTransferTargetId(db, fromAccountId: string | null, merchant: string | null): string | null`（商户含 信用卡/花呗/还款 → 优先 credit；含 提现/余额宝/零钱通/本人 → 优先 debit；否则取第一个非 from 的未归档账户）
  - `getPendingDefaults(db, pending: PendingEntry): { categoryId: string | null; accountId: string | null; toAccountId: string | null }`
- 说明：规则匹配的关键词（keyword）类型对 `merchant` 做包含匹配；暂不存原文，故不匹配通知全文

- [ ] **Step 1: 写规则匹配测试**

创建 `__tests__/auto-entry-rules.test.ts`：

```ts
import { findMatchingRule, normalizeMatchValue, ruleMatchesEntry } from '../src/features/auto-entry/rules';

function rule(overrides: Partial<{ id: string; source: 'wechat' | 'alipay' | 'bank' | 'sms' | 'any'; matchType: 'merchant' | 'keyword'; matchValue: string; hitCount: number }> = {}) {
  return { id: 'r1', source: 'wechat' as const, matchType: 'merchant' as const, matchValue: '美团', hitCount: 1, ...overrides };
}

describe('规则匹配', () => {
  it('normalizeMatchValue 去空白并小写', () => {
    expect(normalizeMatchValue('  MeiTuan ')).toBe('meituan');
  });

  it('商户精确匹配（忽略大小写/首尾空格）', () => {
    expect(ruleMatchesEntry(rule(), { source: 'wechat', merchant: ' 美团 ' })).toBe(true);
    expect(ruleMatchesEntry(rule({ matchValue: 'Starbucks' }), { source: 'wechat', merchant: 'starbucks' })).toBe(true);
    expect(ruleMatchesEntry(rule(), { source: 'wechat', merchant: '美团外卖' })).toBe(false);
    expect(ruleMatchesEntry(rule(), { source: 'wechat', merchant: null })).toBe(false);
  });

  it('关键词匹配为包含匹配', () => {
    const keyword = rule({ matchType: 'keyword', matchValue: '美团' });
    expect(ruleMatchesEntry(keyword, { source: 'wechat', merchant: '美团外卖' })).toBe(true);
    expect(ruleMatchesEntry(keyword, { source: 'wechat', merchant: '饿了么' })).toBe(false);
  });

  it('source 需一致或为 any', () => {
    expect(ruleMatchesEntry(rule(), { source: 'alipay', merchant: '美团' })).toBe(false);
    expect(ruleMatchesEntry(rule({ source: 'any' }), { source: 'alipay', merchant: '美团' })).toBe(true);
    expect(ruleMatchesEntry(rule(), { source: 'alipay', merchant: '美团' })).toBe(false);
    expect(ruleMatchesEntry(rule({ matchValue: '  ' }), { source: 'wechat', merchant: '美团' })).toBe(false);
  });

  it('findMatchingRule 排序：merchant 优先于 keyword，同源优先 any，hitCount 高优先，matchValue 长优先', () => {
    const rules = [
      rule({ id: 'kw', matchType: 'keyword', matchValue: '美团', hitCount: 100 }),
      rule({ id: 'any', source: 'any', hitCount: 50 }),
      rule({ id: 'low', hitCount: 1 }),
      rule({ id: 'high', hitCount: 9 }),
    ];
    expect(findMatchingRule(rules, { source: 'wechat', merchant: '美团' })?.id).toBe('high');

    const anyVsSource = [rule({ id: 'any', source: 'any', hitCount: 99 }), rule({ id: 'src', hitCount: 1 })];
    expect(findMatchingRule(anyVsSource, { source: 'wechat', merchant: '美团' })?.id).toBe('src');

    const lenRules = [
      rule({ id: 'short', matchType: 'keyword', matchValue: '美团' }),
      rule({ id: 'long', matchType: 'keyword', matchValue: '美团外卖' }),
    ];
    expect(findMatchingRule(lenRules, { source: 'wechat', merchant: '美团外卖' })?.id).toBe('long');
  });

  it('无匹配返回 null', () => {
    expect(findMatchingRule([rule()], { source: 'wechat', merchant: '饿了么' })).toBeNull();
    expect(findMatchingRule([], { source: 'wechat', merchant: '美团' })).toBeNull();
  });
});
```

- [ ] **Step 2: 写默认归类测试**

创建 `__tests__/auto-entry-defaults.test.ts`：

```ts
import { createAccount } from '../src/db/repositories/accounts';
import { createCategory, setCategoryArchived } from '../src/db/repositories/categories';
import { createPendingEntry } from '../src/db/repositories/pendingEntries';
import {
  getPendingDefaults, resolveDefaultAccountId, resolveDefaultCategoryId, suggestTransferTargetId,
} from '../src/features/auto-entry/defaults';
import { createTestDb } from './helpers/testDb';

async function setup() {
  const { db } = await createTestDb();
  const cash = createAccount(db, { name: '现金', type: 'cash', initialBalance: 0 });
  const wechat = createAccount(db, { name: '微信零钱', type: 'wechat', initialBalance: 0 });
  const alipay = createAccount(db, { name: '支付宝余额', type: 'alipay', initialBalance: 0 });
  const debit = createAccount(db, { name: '银行卡', type: 'debit', initialBalance: 0 });
  const credit = createAccount(db, { name: '信用卡', type: 'credit', initialBalance: 0 });
  const other = createCategory(db, { name: '其他', kind: 'expense' });
  const transfer = createCategory(db, { name: '转账与往来', kind: 'expense' });
  const otherIncome = createCategory(db, { name: '其他收入', kind: 'income' });
  const refund = createCategory(db, { name: '退款', kind: 'income' });
  return { db, cash, wechat, alipay, debit, credit, other, transfer, otherIncome, refund };
}

describe('默认归类', () => {
  it('按来源选默认账户，缺失时回退', async () => {
    const { db, cash, wechat, alipay, debit } = await setup();
    expect(resolveDefaultAccountId(db, 'wechat')).toBe(wechat.id);
    expect(resolveDefaultAccountId(db, 'alipay')).toBe(alipay.id);
    expect(resolveDefaultAccountId(db, 'bank')).toBe(debit.id);
    expect(resolveDefaultAccountId(db, 'sms')).toBe(debit.id);

    const { db: empty } = await createTestDb();
    expect(resolveDefaultAccountId(empty, 'wechat')).toBeNull();
    const onlyCash = createAccount(empty, { name: '现金', type: 'cash', initialBalance: 0 });
    expect(resolveDefaultAccountId(empty, 'wechat')).toBe(onlyCash.id);
    expect(cash).toBeTruthy();
  });

  it('按分类提示与类型选默认分类，归档分类不参与', async () => {
    const { db, other, transfer, otherIncome, refund } = await setup();
    expect(resolveDefaultCategoryId(db, 'expense', '转账与往来')).toBe(transfer.id);
    expect(resolveDefaultCategoryId(db, 'expense', null)).toBe(other.id);
    expect(resolveDefaultCategoryId(db, 'expense', '不存在的分类')).toBe(other.id);
    expect(resolveDefaultCategoryId(db, 'income', '退款')).toBe(refund.id);
    expect(resolveDefaultCategoryId(db, 'income', null)).toBe(otherIncome.id);

    setCategoryArchived(db, other.id, true);
    expect(resolveDefaultCategoryId(db, 'expense', null)).toBe(transfer.id);
  });

  it('无分类时返回 null', async () => {
    const { db } = await createTestDb();
    expect(resolveDefaultCategoryId(db, 'expense', null)).toBeNull();
    expect(resolveDefaultCategoryId(db, 'income', '退款')).toBeNull();
  });

  it('suggestTransferTargetId：还款/信用卡 → 优先信用账户；提现/余额宝/零钱通 → 优先借记卡；排除转出账户', async () => {
    const { db, wechat, debit, credit } = await setup();
    expect(suggestTransferTargetId(db, wechat.id, '信用卡还款')).toBe(credit.id);
    expect(suggestTransferTargetId(db, wechat.id, '零钱提现')).toBe(debit.id);
    expect(suggestTransferTargetId(db, credit.id, '信用卡还款')).not.toBe(credit.id);
    const fallback = suggestTransferTargetId(db, wechat.id, '张三');
    expect(fallback).toBeTruthy();
    expect(fallback).not.toBe(wechat.id);
    expect(suggestTransferTargetId(db, wechat.id, null)).toBe(fallback);
  });

  it('suggestTransferTargetId 没有其它账户时返回 null', async () => {
    const { db } = await createTestDb();
    const only = createAccount(db, { name: '微信零钱', type: 'wechat', initialBalance: 0 });
    expect(suggestTransferTargetId(db, only.id, '还款')).toBeNull();
  });

  it('getPendingDefaults 覆盖支出/收入/转账', async () => {
    const { db, wechat, transfer, otherIncome, credit } = await setup();
    const expense = createPendingEntry(db, {
      source: 'wechat', channel: 'notification', type: 'expense', amount: 100, merchant: '张三',
      occurredAt: '2026-12-25T12:00:00', externalId: null, categoryHint: '转账与往来',
    });
    expect(getPendingDefaults(db, expense)).toEqual({ categoryId: transfer.id, accountId: wechat.id, toAccountId: null });

    const income = createPendingEntry(db, {
      source: 'wechat', channel: 'notification', type: 'income', amount: 100, merchant: null,
      occurredAt: '2026-12-25T12:00:00', externalId: null, categoryHint: null,
    });
    expect(getPendingDefaults(db, income)).toEqual({ categoryId: otherIncome.id, accountId: wechat.id, toAccountId: null });

    const transferPending = createPendingEntry(db, {
      source: 'wechat', channel: 'notification', type: 'transfer', amount: 100, merchant: '信用卡还款',
      occurredAt: '2026-12-25T12:00:00', externalId: null, categoryHint: '转账与往来',
    });
    expect(getPendingDefaults(db, transferPending)).toEqual({ categoryId: null, accountId: wechat.id, toAccountId: credit.id });
  });
});
```

- [ ] **Step 3: 运行确认失败**

Run: `npx jest __tests__/auto-entry-rules.test.ts __tests__/auto-entry-defaults.test.ts`
Expected: FAIL，模块不存在

- [ ] **Step 4: 实现 rules.ts 与 defaults.ts**

`src/features/auto-entry/rules.ts`：

```ts
import type { AutoEntrySource, AutoImportRule } from '../../db/types';

export interface RuleMatchEntry {
  source: AutoEntrySource;
  merchant: string | null;
}

export function normalizeMatchValue(value: string): string {
  return value.trim().toLowerCase();
}

export function ruleMatchesEntry(
  rule: Pick<AutoImportRule, 'source' | 'matchType' | 'matchValue'>,
  entry: RuleMatchEntry,
): boolean {
  if (rule.source !== 'any' && rule.source !== entry.source) return false;
  if (!entry.merchant) return false;
  const value = normalizeMatchValue(rule.matchValue);
  if (!value) return false;
  const merchant = normalizeMatchValue(entry.merchant);
  if (rule.matchType === 'merchant') return merchant === value;
  return merchant.includes(value);
}

/** 返回最匹配的规则：商户精确匹配优先于关键词；同源规则优先于 any；同类型命中次数高者优先，其次匹配值更长者。 */
export function findMatchingRule<T extends Pick<AutoImportRule, 'source' | 'matchType' | 'matchValue' | 'hitCount'>>(
  rules: T[],
  entry: RuleMatchEntry,
): T | null {
  const matched = rules.filter((rule) => ruleMatchesEntry(rule, entry));
  if (matched.length === 0) return null;
  matched.sort((a, b) => {
    if (a.matchType !== b.matchType) return a.matchType === 'merchant' ? -1 : 1;
    const sourceA = a.source === entry.source ? 0 : 1;
    const sourceB = b.source === entry.source ? 0 : 1;
    if (sourceA !== sourceB) return sourceA - sourceB;
    if (a.hitCount !== b.hitCount) return b.hitCount - a.hitCount;
    return b.matchValue.length - a.matchValue.length;
  });
  return matched[0];
}
```

`src/features/auto-entry/defaults.ts`：

```ts
import type { AccountType, AppDb, AutoEntrySource, CategoryKind, PendingEntry } from '../../db/types';
import { listAccounts } from '../../db/repositories/accounts';
import { listCategories } from '../../db/repositories/categories';

const SOURCE_ACCOUNT_TYPE: Record<AutoEntrySource, AccountType> = {
  wechat: 'wechat',
  alipay: 'alipay',
  bank: 'debit',
  sms: 'debit',
};

export function resolveDefaultAccountId(db: AppDb, source: AutoEntrySource): string | null {
  const accounts = listAccounts(db);
  const preferredType = SOURCE_ACCOUNT_TYPE[source];
  const preferred = accounts.find((a) => a.type === preferredType);
  if (preferred) return preferred.id;
  const debit = accounts.find((a) => a.type === 'debit');
  return debit?.id ?? accounts[0]?.id ?? null;
}

export function resolveDefaultCategoryId(db: AppDb, kind: CategoryKind, hint: string | null): string | null {
  const categories = listCategories(db, kind).filter((c) => !c.archived);
  if (hint) {
    const hinted = categories.find((c) => c.name === hint && c.parentId === null) ?? categories.find((c) => c.name === hint);
    if (hinted) return hinted.id;
  }
  const fallbackName = kind === 'expense' ? '其他' : '其他收入';
  const fallback = categories.find((c) => c.name === fallbackName && c.parentId === null) ?? categories.find((c) => c.name === fallbackName);
  if (fallback) return fallback.id;
  const topLevel = categories.find((c) => c.parentId === null);
  return topLevel?.id ?? categories[0]?.id ?? null;
}

const CREDIT_TARGET_RE = /(信用卡|花呗|还款)/;
const DEBIT_TARGET_RE = /(提现|余额宝|零钱通|本人)/;

export function suggestTransferTargetId(db: AppDb, fromAccountId: string | null, merchant: string | null): string | null {
  const accounts = listAccounts(db).filter((a) => a.id !== fromAccountId);
  if (accounts.length === 0) return null;
  const text = merchant ?? '';
  if (CREDIT_TARGET_RE.test(text)) {
    const credit = accounts.find((a) => a.type === 'credit');
    if (credit) return credit.id;
  }
  if (DEBIT_TARGET_RE.test(text)) {
    const debit = accounts.find((a) => a.type === 'debit');
    if (debit) return debit.id;
  }
  return accounts[0].id;
}

export interface PendingDefaults {
  categoryId: string | null;
  accountId: string | null;
  toAccountId: string | null;
}

export function getPendingDefaults(db: AppDb, pending: PendingEntry): PendingDefaults {
  const accountId = resolveDefaultAccountId(db, pending.source);
  if (pending.type === 'transfer') {
    return { categoryId: null, accountId, toAccountId: suggestTransferTargetId(db, accountId, pending.merchant) };
  }
  return {
    categoryId: resolveDefaultCategoryId(db, pending.type, pending.categoryHint),
    accountId,
    toAccountId: null,
  };
}
```

- [ ] **Step 5: 运行测试与类型检查并提交**

Run: `npx jest __tests__/auto-entry-rules.test.ts __tests__/auto-entry-defaults.test.ts && npm run typecheck`
Expected: PASS，typecheck 0

```bash
git add -A && git commit -m "feat: 添加自动记账规则匹配与默认归类"
```

---

### Task 7: 日期加秒工具与自动记账流水线

**Files:**
- Modify: `src/lib/date.ts`
- Create: `src/features/auto-entry/pipeline.ts`
- Create: `__tests__/date-shift.test.ts`、`__tests__/auto-entry-pipeline.test.ts`

**Interfaces:**
- Produces `shiftSeconds(iso: string, deltaSeconds: number): string`（本地 ISO 加减秒数，跨日/跨年正确）
- Produces `processAutoEntryEvent(db: AppDb, event: AutoEntryEvent): PipelineOutcome`（同步纯流程 + DB 写入；任何异常捕获为 `{ kind: 'failed'; error }`，不抛出）
  - 流程：渠道过滤（`resolveSource`）→ 解析（`parseAutoEntryEvent`）→ 同单号查流水 → 待确认 90s 去重（命中时补全缺失商户/单号/提示）→ 最近 5 分钟流水去重 → 退回冲正（回溯 7 天找同来源组、同金额、状态 normal 的支出流水；找不到或缺少收入分类「退款」则按普通收入继续规则/待确认）→ 规则匹配（ignore 丢弃；命中且分类/账户有效则落库并 `hitCount + 1`；分类被归档/不存在 → 降级待确认）→ 未命中创建待确认
  - 规则落库时：expense/income 用规则分类（为空则用默认归类）；account 为规则账户（为空则按来源默认账户）；transfer 从 `rule.accountId`（或默认账户）转出，目标账户用 `suggestTransferTargetId`
  - 转入待确认的类型：`refund` 转为 `income` 且 `categoryHint = '退款'`
- 不产生日志、不存原文

- [ ] **Step 1: 写 shiftSeconds 测试**

创建 `__tests__/date-shift.test.ts`：

```ts
import { shiftSeconds } from '../src/lib/date';

describe('shiftSeconds', () => {
  it('加减秒数保持本地 ISO 格式', () => {
    expect(shiftSeconds('2026-12-25T12:00:00', -90)).toBe('2026-12-25T11:58:30');
    expect(shiftSeconds('2026-12-25T12:00:00', 300)).toBe('2026-12-25T12:05:00');
    expect(shiftSeconds('2026-12-25T12:00:00', 0)).toBe('2026-12-25T12:00:00');
  });

  it('跨日、跨月、跨年', () => {
    expect(shiftSeconds('2026-12-31T23:59:30', 60)).toBe('2027-01-01T00:00:30');
    expect(shiftSeconds('2026-03-01T00:00:10', -30)).toBe('2026-02-28T23:59:40');
  });

  it('跨 7 天回溯', () => {
    expect(shiftSeconds('2026-12-25T12:00:00', -7 * 24 * 3600)).toBe('2026-12-18T12:00:00');
  });
});
```

- [ ] **Step 2: 写流水线测试**

创建 `__tests__/auto-entry-pipeline.test.ts`：

```ts
import { createAccount } from '../src/db/repositories/accounts';
import { createCategory, setCategoryArchived } from '../src/db/repositories/categories';
import { getAutoImportRule, upsertAutoImportRule } from '../src/db/repositories/autoImportRules';
import { listPendingEntries } from '../src/db/repositories/pendingEntries';
import { createTransaction, getTransaction } from '../src/db/repositories/transactions';
import { processAutoEntryEvent } from '../src/features/auto-entry/pipeline';
import type { AutoEntryEvent } from '../src/features/auto-entry/types';
import { createTestDb } from './helpers/testDb';

function wechatEvent(overrides: Partial<AutoEntryEvent> = {}): AutoEntryEvent {
  return {
    channel: 'notification', packageName: 'com.tencent.mm', title: '微信支付',
    text: '已支付¥12.50', postedAt: '2026-12-25T12:00:00', eventId: 'k1', ...overrides,
  };
}

async function setup() {
  const { db } = await createTestDb();
  const wechat = createAccount(db, { name: '微信零钱', type: 'wechat', initialBalance: 0 });
  const alipay = createAccount(db, { name: '支付宝余额', type: 'alipay', initialBalance: 0 });
  const debit = createAccount(db, { name: '银行卡', type: 'debit', initialBalance: 0 });
  const credit = createAccount(db, { name: '信用卡', type: 'credit', initialBalance: 0 });
  const other = createCategory(db, { name: '其他', kind: 'expense' });
  const transferCat = createCategory(db, { name: '转账与往来', kind: 'expense' });
  const otherIncome = createCategory(db, { name: '其他收入', kind: 'income' });
  const refundCat = createCategory(db, { name: '退款', kind: 'income' });
  return { db, wechat, alipay, debit, credit, other, transferCat, otherIncome, refundCat };
}

describe('自动记账流水线', () => {
  it('未命中规则的微信支付通知进入待确认', async () => {
    const { db } = await setup();
    const outcome = processAutoEntryEvent(db, wechatEvent());
    expect(outcome).toMatchObject({ kind: 'pending', amount: 1250, type: 'expense' });
    const pending = listPendingEntries(db, 'pending');
    expect(pending).toHaveLength(1);
    expect(pending[0]).toMatchObject({
      source: 'wechat', channel: 'notification', type: 'expense', amount: 1250, merchant: null,
      occurredAt: '2026-12-25T12:00:00', externalId: null, categoryHint: null, status: 'pending',
    });
  });

  it('非白名单包名或解析失败的通知被忽略', async () => {
    const { db } = await setup();
    expect(processAutoEntryEvent(db, wechatEvent({ packageName: 'com.other.app' }))).toEqual({ kind: 'ignored', reason: 'filtered' });
    expect(processAutoEntryEvent(db, wechatEvent({ text: '晚上吃什么' }))).toEqual({ kind: 'ignored', reason: 'unparsed' });
    expect(listPendingEntries(db)).toHaveLength(0);
  });

  it('90 秒内同金额同来源重复通知合并，超过 90 秒重新进入待确认', async () => {
    const { db } = await setup();
    processAutoEntryEvent(db, wechatEvent());
    expect(processAutoEntryEvent(db, wechatEvent({ postedAt: '2026-12-25T12:00:30' }))).toEqual({ kind: 'ignored', reason: 'duplicate' });
    expect(listPendingEntries(db, 'pending')).toHaveLength(1);
    expect(processAutoEntryEvent(db, wechatEvent({ postedAt: '2026-12-25T12:02:00' }))).toMatchObject({ kind: 'pending' });
    expect(listPendingEntries(db, 'pending')).toHaveLength(2);
  });

  it('同金额同对方 90 秒内不同单号视为两笔', async () => {
    const { db } = await setup();
    processAutoEntryEvent(db, wechatEvent({ text: '向美团付款¥12.50，交易单号 420000000001' }));
    const second = processAutoEntryEvent(db, wechatEvent({ text: '向美团付款¥12.50，交易单号 420000000002', postedAt: '2026-12-25T12:00:20' }));
    expect(second).toMatchObject({ kind: 'pending' });
    expect(listPendingEntries(db, 'pending')).toHaveLength(2);
  });

  it('同单号重复通知被忽略', async () => {
    const { db } = await setup();
    processAutoEntryEvent(db, wechatEvent({ text: '向美团付款¥12.50，交易单号 420000000001' }));
    expect(processAutoEntryEvent(db, wechatEvent({ text: '向美团付款¥12.50，交易单号 420000000001', postedAt: '2026-12-25T12:05:00' }))).toEqual({ kind: 'ignored', reason: 'duplicate' });
    expect(listPendingEntries(db, 'pending')).toHaveLength(1);
  });

  it('与最近 5 分钟流水去重；单号与历史流水重复也忽略', async () => {
    const { db, wechat, other } = await setup();
    createTransaction(db, {
      type: 'expense', amount: 1250, categoryId: other.id, accountId: wechat.id, toAccountId: null,
      occurredAt: '2026-12-25T11:58:00', source: 'wechat', merchant: null,
    });
    expect(processAutoEntryEvent(db, wechatEvent({ postedAt: '2026-12-25T12:00:00' }))).toEqual({ kind: 'ignored', reason: 'duplicate' });
    expect(listPendingEntries(db, 'pending')).toHaveLength(0);

    createTransaction(db, {
      type: 'expense', amount: 8800, categoryId: other.id, accountId: wechat.id, toAccountId: null,
      occurredAt: '2026-12-20T10:00:00', source: 'wechat', externalId: '420000999999', merchant: null,
    });
    expect(processAutoEntryEvent(db, wechatEvent({ text: '已支付¥88.00，交易单号 420000999999' }))).toEqual({ kind: 'ignored', reason: 'duplicate' });
  });

  it('待确认先缺商户后补全：重复通知合并时保留更完整信息', async () => {
    const { db } = await setup();
    processAutoEntryEvent(db, wechatEvent({ text: '已支付¥12.50' }));
    expect(processAutoEntryEvent(db, wechatEvent({ text: '向美团付款¥12.50', postedAt: '2026-12-25T12:00:30' }))).toEqual({ kind: 'ignored', reason: 'duplicate' });
    const pending = listPendingEntries(db, 'pending');
    expect(pending).toHaveLength(1);
    expect(pending[0]).toMatchObject({ merchant: '美团' });
  });

  it('命中 ignore 规则直接丢弃', async () => {
    const { db } = await setup();
    upsertAutoImportRule(db, { source: 'wechat', matchType: 'merchant', matchValue: '美团', categoryId: null, accountId: null, ignore: true });
    expect(processAutoEntryEvent(db, wechatEvent({ text: '向美团付款¥35.00' }))).toEqual({ kind: 'ignored', reason: 'rule' });
    expect(listPendingEntries(db)).toHaveLength(0);
    expect(listPendingEntries(db, 'pending')).toHaveLength(0);
  });

  it('命中分类规则直接落库并累加 hitCount，账户为空时用来源默认账户', async () => {
    const { db, wechat, transferCat } = await setup();
    const rule = upsertAutoImportRule(db, { source: 'wechat', matchType: 'merchant', matchValue: '美团', categoryId: transferCat.id, accountId: null, ignore: false });
    const outcome = processAutoEntryEvent(db, wechatEvent({ text: '向美团付款¥35.00' }));
    expect(outcome).toMatchObject({ kind: 'recorded', amount: 3500, type: 'expense' });
    const tx = getTransaction(db, outcome.kind === 'recorded' ? outcome.transactionId : '');
    expect(tx).toMatchObject({
      type: 'expense', amount: 3500, categoryId: transferCat.id, accountId: wechat.id,
      source: 'wechat', merchant: '美团', status: 'normal', externalId: null, relatedId: null,
    });
    expect(getAutoImportRule(db, rule.id)?.hitCount).toBe(2);
    expect(listPendingEntries(db, 'pending')).toHaveLength(0);
  });

  it('规则指定的账户优先于来源默认账户', async () => {
    const { db, alipay, transferCat } = await setup();
    upsertAutoImportRule(db, { source: 'wechat', matchType: 'merchant', matchValue: '美团', categoryId: transferCat.id, accountId: alipay.id, ignore: false });
    const outcome = processAutoEntryEvent(db, wechatEvent({ text: '向美团付款¥35.00' }));
    const tx = getTransaction(db, outcome.kind === 'recorded' ? outcome.transactionId : '');
    expect(tx?.accountId).toBe(alipay.id);
  });

  it('规则指向已归档分类时降级进待确认且不累加 hitCount', async () => {
    const { db, other } = await setup();
    const rule = upsertAutoImportRule(db, { source: 'wechat', matchType: 'merchant', matchValue: '美团', categoryId: other.id, accountId: null, ignore: false });
    setCategoryArchived(db, other.id, true);
    expect(processAutoEntryEvent(db, wechatEvent({ text: '向美团付款¥35.00' }))).toMatchObject({ kind: 'pending' });
    expect(getAutoImportRule(db, rule.id)?.hitCount).toBe(1);
    expect(listPendingEntries(db, 'pending')[0]).toMatchObject({ merchant: '美团' });
  });

  it('转账规则命中时生成账户间转账', async () => {
    const { db, wechat, credit } = await setup();
    upsertAutoImportRule(db, { source: 'wechat', matchType: 'merchant', matchValue: '招行信用卡', categoryId: null, accountId: wechat.id, ignore: false });
    const outcome = processAutoEntryEvent(db, wechatEvent({ text: '信用卡还款成功¥500.00，商户：招行信用卡' }));
    expect(outcome).toMatchObject({ kind: 'recorded', amount: 50000, type: 'transfer' });
    const tx = getTransaction(db, outcome.kind === 'recorded' ? outcome.transactionId : '');
    expect(tx).toMatchObject({ type: 'transfer', categoryId: null, accountId: wechat.id, toAccountId: credit.id, merchant: '招行信用卡' });
  });

  it('退回冲正：原流水标记 refunded 并生成反向收入记录', async () => {
    const { db, wechat, other, refundCat } = await setup();
    const original = createTransaction(db, {
      type: 'expense', amount: 1200, categoryId: other.id, accountId: wechat.id, toAccountId: null,
      occurredAt: '2026-12-20T10:00:00', source: 'wechat', merchant: '美团',
    });
    const outcome = processAutoEntryEvent(db, wechatEvent({ text: '已退款¥12.00' }));
    expect(outcome).toMatchObject({ kind: 'refunded', originalId: original.id, amount: 1200 });
    expect(getTransaction(db, original.id)?.status).toBe('refunded');
    const reversal = getTransaction(db, outcome.kind === 'refunded' ? outcome.transactionId : '');
    expect(reversal).toMatchObject({
      type: 'income', amount: 1200, relatedId: original.id, categoryId: refundCat.id,
      accountId: wechat.id, source: 'wechat', merchant: '美团', status: 'normal',
    });
  });

  it('退回找不到原流水时按收入进入待确认并提示「退款」', async () => {
    const { db } = await setup();
    const outcome = processAutoEntryEvent(db, wechatEvent({ text: '已退款¥12.00' }));
    expect(outcome).toMatchObject({ kind: 'pending', type: 'income', amount: 1200 });
    expect(listPendingEntries(db, 'pending')[0]).toMatchObject({ type: 'income', categoryHint: '退款' });
  });

  it('个人转账默认支出进待确认并提示「转账与往来」；本人账户关键词记为 transfer', async () => {
    const { db } = await setup();
    processAutoEntryEvent(db, wechatEvent({ text: '你已转账给张三¥100.00', postedAt: '2026-12-25T12:00:00' }));
    processAutoEntryEvent(db, wechatEvent({ text: '信用卡还款成功¥500.00', postedAt: '2026-12-25T12:10:00' }));
    const pending = listPendingEntries(db, 'pending');
    expect(pending.find((p) => p.amount === 10000)).toMatchObject({ type: 'expense', merchant: '张三', categoryHint: '转账与往来' });
    expect(pending.find((p) => p.amount === 50000)).toMatchObject({ type: 'transfer', categoryHint: '转账与往来' });
  });
});
```

- [ ] **Step 3: 运行确认失败**

Run: `npx jest __tests__/date-shift.test.ts __tests__/auto-entry-pipeline.test.ts`
Expected: FAIL（`shiftSeconds` 与 `pipeline.ts` 不存在）

- [ ] **Step 4: 在 src/lib/date.ts 末尾追加 shiftSeconds**

```ts
/** 在本地 ISO 时间上加减秒数（依赖 Date 对无时区 ISO 字符串按本地时间解析）。 */
export function shiftSeconds(iso: string, deltaSeconds: number): string {
  const date = new Date(iso);
  return toLocalIso(new Date(date.getTime() + deltaSeconds * 1000));
}
```

- [ ] **Step 5: 实现 src/features/auto-entry/pipeline.ts**

```ts
import type { AppDb, AutoEntrySource, AutoImportRule, PendingEntry, PendingEntryType, Transaction } from '../../db/types';
import { getAccount } from '../../db/repositories/accounts';
import { incrementAutoImportRuleHit, listAutoImportRules } from '../../db/repositories/autoImportRules';
import { getCategory } from '../../db/repositories/categories';
import { createPendingEntry, enrichPendingEntry, listPendingEntries } from '../../db/repositories/pendingEntries';
import { createTransaction, getTransactionByExternalId, listTransactionsByRange, setTransactionStatus } from '../../db/repositories/transactions';
import { shiftSeconds } from '../../lib/date';
import { errorMessage } from '../../lib/errors';
import {
  DEDUPE_PENDING_WINDOW_MS, DEDUPE_TRANSACTION_WINDOW_MS, findDuplicate, sourceGroup,
  type DedupeCandidate, type DedupeTarget,
} from './dedupe';
import { resolveDefaultAccountId, resolveDefaultCategoryId, suggestTransferTargetId } from './defaults';
import { parseAutoEntryEvent } from './parsers/index';
import { toDedupeType } from './parsers/common';
import { resolveSource } from './packages';
import { findMatchingRule, normalizeMatchValue } from './rules';
import type { AutoEntryEvent, ParsedCandidate, PipelineOutcome } from './types';

export type { PipelineOutcome };

const REFUND_LOOKBACK_SECONDS = 7 * 24 * 3600;

interface RuleEntry {
  source: AutoEntrySource;
  type: PendingEntryType;
  amount: number;
  merchant: string | null;
  externalId: string | null;
  occurredAt: string;
  categoryHint: string | null;
}

function toPendingTarget(entry: PendingEntry): DedupeTarget {
  return {
    id: entry.id, source: entry.source, type: entry.type, amount: entry.amount,
    merchant: entry.merchant, externalId: entry.externalId, occurredAt: entry.occurredAt,
  };
}

function toTransactionTarget(tx: Transaction): DedupeTarget {
  return {
    id: tx.id, source: tx.source, type: tx.type, amount: tx.amount,
    merchant: tx.merchant, externalId: tx.externalId, occurredAt: tx.occurredAt,
  };
}

function enrichFromCandidate(db: AppDb, pending: PendingEntry, candidate: ParsedCandidate): void {
  enrichPendingEntry(db, pending.id, {
    merchant: candidate.merchant,
    externalId: candidate.externalId,
    categoryHint: candidate.categoryHint,
  });
}

/** 回溯 7 天找同来源组、同金额、状态正常的支出流水；商户匹配优先，其次时间最近。 */
function findRefundOriginal(db: AppDb, candidate: ParsedCandidate, source: AutoEntrySource, occurredAt: string) {
  const group = sourceGroup(source);
  if (!group) return null;
  const startIso = shiftSeconds(occurredAt, -REFUND_LOOKBACK_SECONDS);
  const endIso = shiftSeconds(occurredAt, 1);
  const rows = listTransactionsByRange(db, startIso, endIso).filter(
    (t) => t.type === 'expense' && t.status === 'normal' && sourceGroup(t.source) === group && t.amount === candidate.amount,
  );
  if (rows.length === 0) return null;
  if (candidate.merchant) {
    const expected = normalizeMatchValue(candidate.merchant);
    const preferred = rows.find((t) => t.merchant && normalizeMatchValue(t.merchant) === expected);
    if (preferred) return preferred;
  }
  return rows[0];
}

function resolveRuleCategoryId(db: AppDb, type: 'expense' | 'income', ruleCategoryId: string | null, hint: string | null): string | null {
  if (ruleCategoryId) {
    const category = getCategory(db, ruleCategoryId);
    if (!category || category.kind !== type || category.archived) return null;
    return category.id;
  }
  return resolveDefaultCategoryId(db, type, hint);
}

function resolveRuleAccountId(db: AppDb, source: AutoEntrySource, ruleAccountId: string | null): string | null {
  if (ruleAccountId) {
    const account = getAccount(db, ruleAccountId);
    if (!account || account.archived) return null;
    return account.id;
  }
  return resolveDefaultAccountId(db, source);
}

/** 按规则直接落库；规则指向的分类/账户失效时返回 null（降级进待确认）。 */
function recordWithRule(db: AppDb, entry: RuleEntry, rule: AutoImportRule): Transaction | null {
  if (entry.type === 'transfer') {
    const fromAccountId = resolveRuleAccountId(db, entry.source, rule.accountId);
    if (!fromAccountId) return null;
    const toAccountId = suggestTransferTargetId(db, fromAccountId, entry.merchant);
    if (!toAccountId || toAccountId === fromAccountId) return null;
    return createTransaction(db, {
      type: 'transfer', amount: entry.amount, categoryId: null, accountId: fromAccountId, toAccountId,
      occurredAt: entry.occurredAt, note: null, merchant: entry.merchant, source: entry.source,
      externalId: entry.externalId, status: 'normal', relatedId: null,
    });
  }
  const categoryId = resolveRuleCategoryId(db, entry.type, rule.categoryId, entry.categoryHint);
  const accountId = resolveRuleAccountId(db, entry.source, rule.accountId);
  if (!categoryId || !accountId) return null;
  return createTransaction(db, {
    type: entry.type, amount: entry.amount, categoryId, accountId, toAccountId: null,
    occurredAt: entry.occurredAt, note: null, merchant: entry.merchant, source: entry.source,
    externalId: entry.externalId, status: 'normal', relatedId: null,
  });
}

/**
 * 自动记账主流水线：渠道过滤 → 解析 → 去重 → 退回冲正 → 规则 → 落库或待确认。
 * 任何异常都转为 failed，不影响其它通知与手动记账。
 */
export function processAutoEntryEvent(db: AppDb, event: AutoEntryEvent): PipelineOutcome {
  try {
    const source = resolveSource(event);
    if (!source) return { kind: 'ignored', reason: 'filtered' };
    const candidate = parseAutoEntryEvent(event, source);
    if (!candidate) return { kind: 'ignored', reason: 'unparsed' };
    const occurredAt = event.postedAt;
    const dedupeCandidate: DedupeCandidate = {
      source, type: toDedupeType(candidate.type), amount: candidate.amount,
      merchant: candidate.merchant, externalId: candidate.externalId, occurredAt,
    };

    if (candidate.externalId && getTransactionByExternalId(db, candidate.externalId)) {
      return { kind: 'ignored', reason: 'duplicate' };
    }

    const pendingEntries = listPendingEntries(db, 'pending');
    const pendingDup = findDuplicate(dedupeCandidate, pendingEntries.map(toPendingTarget), DEDUPE_PENDING_WINDOW_MS);
    if (pendingDup) {
      const existing = pendingEntries.find((p) => p.id === pendingDup.id);
      if (existing) enrichFromCandidate(db, existing, candidate);
      return { kind: 'ignored', reason: 'duplicate' };
    }

    const windowSeconds = DEDUPE_TRANSACTION_WINDOW_MS / 1000;
    const recent = listTransactionsByRange(
      db,
      shiftSeconds(occurredAt, -windowSeconds - 1),
      shiftSeconds(occurredAt, windowSeconds + 1),
    );
    if (findDuplicate(dedupeCandidate, recent.map(toTransactionTarget), DEDUPE_TRANSACTION_WINDOW_MS)) {
      return { kind: 'ignored', reason: 'duplicate' };
    }

    if (candidate.type === 'refund') {
      const original = findRefundOriginal(db, candidate, source, occurredAt);
      if (original) {
        const categoryId = resolveDefaultCategoryId(db, 'income', '退款');
        if (categoryId) {
          setTransactionStatus(db, original.id, 'refunded');
          const tx = createTransaction(db, {
            type: 'income', amount: candidate.amount, categoryId, accountId: original.accountId, toAccountId: null,
            occurredAt, note: null, merchant: candidate.merchant ?? original.merchant, source,
            externalId: candidate.externalId, status: 'normal', relatedId: original.id,
          });
          return { kind: 'refunded', transactionId: tx.id, originalId: original.id, amount: tx.amount };
        }
      }
    }

    const entryType: PendingEntryType = candidate.type === 'refund' ? 'income' : candidate.type;
    const categoryHint = candidate.categoryHint ?? (candidate.type === 'refund' ? '退款' : null);
    const ruleEntry: RuleEntry = {
      source, type: entryType, amount: candidate.amount, merchant: candidate.merchant,
      externalId: candidate.externalId, occurredAt, categoryHint,
    };
    const rule = findMatchingRule(listAutoImportRules(db), { source, merchant: candidate.merchant });
    if (rule?.ignore) return { kind: 'ignored', reason: 'rule' };
    if (rule) {
      const recorded = recordWithRule(db, ruleEntry, rule);
      if (recorded) {
        incrementAutoImportRuleHit(db, rule.id);
        return { kind: 'recorded', transactionId: recorded.id, amount: recorded.amount, type: entryType };
      }
    }

    const pending = createPendingEntry(db, {
      source, channel: event.channel, type: entryType, amount: candidate.amount, merchant: candidate.merchant,
      occurredAt, externalId: candidate.externalId, categoryHint,
    });
    return { kind: 'pending', pendingId: pending.id, amount: pending.amount, type: pending.type };
  } catch (error) {
    return { kind: 'failed', error: errorMessage(error, '自动记账失败') };
  }
}
```

- [ ] **Step 6: 运行测试与类型检查并提交**

Run: `npx jest __tests__/date-shift.test.ts __tests__/auto-entry-pipeline.test.ts && npm run typecheck`
Expected: PASS，typecheck 0

```bash
git add -A && git commit -m "feat: 实现自动记账处理流水线"
```

---

### Task 8: 待确认确认、忽略、批量确认与规则学习

**Files:**
- Create: `src/features/auto-entry/actions.ts`
- Create: `__tests__/auto-entry-actions.test.ts`

**Interfaces:**
- Produces：
  - `ConfirmPendingOptions { categoryId?: string | null; accountId?: string | null; toAccountId?: string | null; learn?: boolean }`
  - `confirmPendingEntry(db, pendingId: string, options?: ConfirmPendingOptions): Transaction`
    - 校验 pending 存在且状态为 `pending`；未传的分类/账户用 `getPendingDefaults` 补全；transfer 需要转出与转入账户；`learn !== false` 且 `merchant` 非空时 `upsertAutoImportRule`（source=待确认来源，matchType=merchant，matchValue=merchant.trim()，categoryId=transfer 时 null 否则 tx.categoryId，accountId=tx.accountId，ignore=false）；学习失败被吞掉，不影响已确认流水
  - `ignorePendingEntry(db, pendingId: string): void`（状态置 `ignored`；merchant 非空时写入 ignore 规则，categoryId/accountId 为 null；规则写入失败被吞掉）
  - `BatchConfirmResult { confirmed: number; failed: number }`
  - `confirmPendingEntries(db, ids?: string[]): BatchConfirmResult`（不传 ids 确认全部 pending；逐条 try/catch 计数）

- [ ] **Step 1: 写确认动作测试**

创建 `__tests__/auto-entry-actions.test.ts`：

```ts
import { createAccount } from '../src/db/repositories/accounts';
import { createCategory } from '../src/db/repositories/categories';
import { listAutoImportRules } from '../src/db/repositories/autoImportRules';
import { createPendingEntry, getPendingEntry } from '../src/db/repositories/pendingEntries';
import { getTransaction } from '../src/db/repositories/transactions';
import {
  confirmPendingEntries, confirmPendingEntry, ignorePendingEntry,
} from '../src/features/auto-entry/actions';
import { getPendingDefaults } from '../src/features/auto-entry/defaults';
import { createTestDb } from './helpers/testDb';

const base = {
  source: 'wechat' as const,
  channel: 'notification' as const,
  type: 'expense' as const,
  amount: 10000,
  merchant: '张三',
  occurredAt: '2026-12-25T12:00:00',
  externalId: null,
  categoryHint: '转账与往来',
};

async function setup() {
  const { db } = await createTestDb();
  const wechat = createAccount(db, { name: '微信零钱', type: 'wechat', initialBalance: 0 });
  const alipay = createAccount(db, { name: '支付宝余额', type: 'alipay', initialBalance: 0 });
  const debit = createAccount(db, { name: '银行卡', type: 'debit', initialBalance: 0 });
  const credit = createAccount(db, { name: '信用卡', type: 'credit', initialBalance: 0 });
  const other = createCategory(db, { name: '其他', kind: 'expense' });
  const food = createCategory(db, { name: '餐饮', kind: 'expense' });
  const transferCat = createCategory(db, { name: '转账与往来', kind: 'expense' });
  const otherIncome = createCategory(db, { name: '其他收入', kind: 'income' });
  return { db, wechat, alipay, debit, credit, other, food, transferCat, otherIncome };
}

describe('待确认动作', () => {
  it('默认确认支出：按提示分类与来源账户落库，并学习规则', async () => {
    const { db, wechat, transferCat } = await setup();
    const pending = createPendingEntry(db, base);
    const tx = confirmPendingEntry(db, pending.id);
    expect(tx).toMatchObject({
      type: 'expense', amount: 10000, categoryId: transferCat.id, accountId: wechat.id,
      merchant: '张三', source: 'wechat', status: 'normal', externalId: null, relatedId: null,
    });
    expect(getTransaction(db, tx.id)?.id).toBe(tx.id);
    expect(getPendingEntry(db, pending.id)?.status).toBe('confirmed');
    const rules = listAutoImportRules(db);
    expect(rules).toHaveLength(1);
    expect(rules[0]).toMatchObject({
      source: 'wechat', matchType: 'merchant', matchValue: '张三',
      categoryId: transferCat.id, accountId: wechat.id, ignore: false, hitCount: 1,
    });
  });

  it('指定分类与账户时使用指定值并写入规则', async () => {
    const { db, alipay, food } = await setup();
    const pending = createPendingEntry(db, { ...base, merchant: '美团', categoryHint: null });
    const tx = confirmPendingEntry(db, pending.id, { categoryId: food.id, accountId: alipay.id });
    expect(tx).toMatchObject({ categoryId: food.id, accountId: alipay.id });
    expect(listAutoImportRules(db)[0]).toMatchObject({ matchValue: '美团', categoryId: food.id, accountId: alipay.id });
  });

  it('默认确认收入使用「其他收入」分类', async () => {
    const { db, wechat, otherIncome } = await setup();
    const pending = createPendingEntry(db, { ...base, type: 'income', merchant: null, categoryHint: null });
    const tx = confirmPendingEntry(db, pending.id);
    expect(tx).toMatchObject({ type: 'income', categoryId: otherIncome.id, accountId: wechat.id });
    expect(listAutoImportRules(db)).toHaveLength(0);
  });

  it('默认确认转账：按商户推荐目标账户，规则记录转出账户且无分类', async () => {
    const { db, wechat, credit } = await setup();
    const pending = createPendingEntry(db, {
      ...base, type: 'transfer', merchant: '信用卡还款', amount: 50000, categoryHint: '转账与往来',
    });
    const tx = confirmPendingEntry(db, pending.id);
    expect(tx).toMatchObject({ type: 'transfer', accountId: wechat.id, toAccountId: credit.id, categoryId: null });
    expect(listAutoImportRules(db)[0]).toMatchObject({ matchValue: '信用卡还款', categoryId: null, accountId: wechat.id });
  });

  it('learn=false 时不写规则', async () => {
    const { db } = await setup();
    const pending = createPendingEntry(db, base);
    confirmPendingEntry(db, pending.id, { learn: false });
    expect(listAutoImportRules(db)).toHaveLength(0);
  });

  it('同商户再次确认时规则 hitCount 累加', async () => {
    const { db } = await setup();
    const first = createPendingEntry(db, { ...base, occurredAt: '2026-12-25T10:00:00' });
    const second = createPendingEntry(db, { ...base, occurredAt: '2026-12-25T11:00:00' });
    confirmPendingEntry(db, first.id);
    confirmPendingEntry(db, second.id);
    const rules = listAutoImportRules(db);
    expect(rules).toHaveLength(1);
    expect(rules[0].hitCount).toBe(2);
    expect(rules[0].categoryId).toBeTruthy();
  });

  it('确认校验：不存在、已处理、缺少账户/分类', async () => {
    const { db, wechat } = await setup();
    expect(() => confirmPendingEntry(db, 'missing')).toThrow('待确认记录不存在');
    const pending = createPendingEntry(db, base);
    confirmPendingEntry(db, pending.id);
    expect(() => confirmPendingEntry(db, pending.id)).toThrow('该记录已处理');

    const onlyAccount = await createTestDb();
    const single = createAccount(onlyAccount.db, { name: '微信零钱', type: 'wechat', initialBalance: 0 });
    const transfer = createPendingEntry(onlyAccount.db, {
      ...base, type: 'transfer', merchant: '信用卡还款',
    });
    expect(getPendingDefaults(onlyAccount.db, transfer)).toEqual({ categoryId: null, accountId: single.id, toAccountId: null });
    expect(() => confirmPendingEntry(onlyAccount.db, transfer.id)).toThrow('请选择转入账户');
    expect(getPendingEntry(onlyAccount.db, transfer.id)?.status).toBe('pending');

    const sameAccountPending = createPendingEntry(db, { ...base, type: 'transfer', merchant: null });
    expect(() => confirmPendingEntry(db, sameAccountPending.id, { toAccountId: wechat.id })).toThrow('转出和转入账户不能相同');
    expect(getPendingEntry(db, sameAccountPending.id)?.status).toBe('pending');
  });

  it('忽略待确认：状态置 ignored 并写入 ignore 规则；无商户时不写规则', async () => {
    const { db } = await setup();
    const pending = createPendingEntry(db, { ...base, merchant: '广告商户' });
    ignorePendingEntry(db, pending.id);
    expect(getPendingEntry(db, pending.id)?.status).toBe('ignored');
    expect(listAutoImportRules(db)[0]).toMatchObject({
      source: 'wechat', matchType: 'merchant', matchValue: '广告商户', ignore: true, categoryId: null, accountId: null, hitCount: 1,
    });

    const noMerchant = createPendingEntry(db, { ...base, merchant: null, occurredAt: '2026-12-25T13:00:00' });
    ignorePendingEntry(db, noMerchant.id);
    expect(getPendingEntry(db, noMerchant.id)?.status).toBe('ignored');
    expect(listAutoImportRules(db)).toHaveLength(1);

    expect(() => ignorePendingEntry(db, 'missing')).toThrow('待确认记录不存在');
    expect(() => ignorePendingEntry(db, pending.id)).toThrow('该记录已处理');
  });

  it('批量确认全部：成功与失败分别计数，失败项保持 pending', async () => {
    const { db } = await createTestDb();
    createAccount(db, { name: '微信零钱', type: 'wechat', initialBalance: 0 });
    createCategory(db, { name: '其他', kind: 'expense' });
    createCategory(db, { name: '其他收入', kind: 'income' });
    const okExpense = createPendingEntry(db, { ...base, merchant: '美团', categoryHint: null });
    const okIncome = createPendingEntry(db, { ...base, type: 'income', merchant: null, amount: 500, occurredAt: '2026-12-25T11:00:00', categoryHint: null });
    const badTransfer = createPendingEntry(db, { ...base, type: 'transfer', merchant: '信用卡还款', occurredAt: '2026-12-25T10:00:00' });

    expect(confirmPendingEntries(db)).toEqual({ confirmed: 2, failed: 1 });
    expect(getPendingEntry(db, okExpense.id)?.status).toBe('confirmed');
    expect(getPendingEntry(db, okIncome.id)?.status).toBe('confirmed');
    expect(getPendingEntry(db, badTransfer.id)?.status).toBe('pending');
  });

  it('批量确认可只确认指定 id', async () => {
    const { db } = await setup();
    const first = createPendingEntry(db, { ...base, merchant: '美团', categoryHint: null });
    const second = createPendingEntry(db, { ...base, merchant: '饿了么', categoryHint: null, occurredAt: '2026-12-25T11:00:00' });
    expect(confirmPendingEntries(db, [first.id])).toEqual({ confirmed: 1, failed: 0 });
    expect(getPendingEntry(db, first.id)?.status).toBe('confirmed');
    expect(getPendingEntry(db, second.id)?.status).toBe('pending');
  });
});
```

- [ ] **Step 2: 运行确认失败**

Run: `npx jest __tests__/auto-entry-actions.test.ts`
Expected: FAIL，模块不存在

- [ ] **Step 3: 实现 src/features/auto-entry/actions.ts**

```ts
import type { AppDb, PendingEntry, Transaction } from '../../db/types';
import { upsertAutoImportRule } from '../../db/repositories/autoImportRules';
import { getPendingEntry, listPendingEntries, setPendingEntryStatus } from '../../db/repositories/pendingEntries';
import { createTransaction } from '../../db/repositories/transactions';
import { getPendingDefaults } from './defaults';

export interface ConfirmPendingOptions {
  categoryId?: string | null;
  accountId?: string | null;
  toAccountId?: string | null;
  learn?: boolean;
}

function learnRuleFromPending(db: AppDb, pending: PendingEntry, tx: Transaction): void {
  const merchant = pending.merchant?.trim();
  if (!merchant) return;
  try {
    upsertAutoImportRule(db, {
      source: pending.source,
      matchType: 'merchant',
      matchValue: merchant,
      categoryId: pending.type === 'transfer' ? null : tx.categoryId,
      accountId: tx.accountId,
      ignore: false,
    });
  } catch {
    // 规则学习失败不影响已确认的流水
  }
}

/** 确认待确认：按指定值或默认归类生成正式流水，并学习商户规则。 */
export function confirmPendingEntry(db: AppDb, pendingId: string, options: ConfirmPendingOptions = {}): Transaction {
  const pending = getPendingEntry(db, pendingId);
  if (!pending) throw new Error('待确认记录不存在');
  if (pending.status !== 'pending') throw new Error('该记录已处理');
  const defaults = getPendingDefaults(db, pending);
  const accountId = options.accountId ?? defaults.accountId;
  if (!accountId) throw new Error('请选择账户');

  let tx: Transaction;
  if (pending.type === 'transfer') {
    const toAccountId = options.toAccountId ?? defaults.toAccountId;
    if (!toAccountId) throw new Error('请选择转入账户');
    tx = createTransaction(db, {
      type: 'transfer', amount: pending.amount, categoryId: null, accountId, toAccountId,
      occurredAt: pending.occurredAt, note: null, merchant: pending.merchant,
      source: pending.source, externalId: pending.externalId, status: 'normal', relatedId: null,
    });
  } else {
    const categoryId = options.categoryId ?? defaults.categoryId;
    if (!categoryId) throw new Error('请选择分类');
    tx = createTransaction(db, {
      type: pending.type, amount: pending.amount, categoryId, accountId, toAccountId: null,
      occurredAt: pending.occurredAt, note: null, merchant: pending.merchant,
      source: pending.source, externalId: pending.externalId, status: 'normal', relatedId: null,
    });
  }

  setPendingEntryStatus(db, pending.id, 'confirmed');
  if (options.learn !== false) learnRuleFromPending(db, pending, tx);
  return tx;
}

/** 忽略待确认：状态置 ignored，并按商户写入 ignore 规则。 */
export function ignorePendingEntry(db: AppDb, pendingId: string): void {
  const pending = getPendingEntry(db, pendingId);
  if (!pending) throw new Error('待确认记录不存在');
  if (pending.status !== 'pending') throw new Error('该记录已处理');
  setPendingEntryStatus(db, pending.id, 'ignored');
  const merchant = pending.merchant?.trim();
  if (!merchant) return;
  try {
    upsertAutoImportRule(db, {
      source: pending.source,
      matchType: 'merchant',
      matchValue: merchant,
      categoryId: null,
      accountId: null,
      ignore: true,
    });
  } catch {
    // 忽略规则写入失败不影响忽略
  }
}

export interface BatchConfirmResult {
  confirmed: number;
  failed: number;
}

/** 批量确认全部（或指定 id 的）待确认，默认归类失败的单条计入 failed 并保持 pending。 */
export function confirmPendingEntries(db: AppDb, ids?: string[]): BatchConfirmResult {
  const pending = listPendingEntries(db, 'pending');
  const targets = ids ? pending.filter((p) => ids.includes(p.id)) : pending;
  let confirmed = 0;
  let failed = 0;
  for (const entry of targets) {
    try {
      confirmPendingEntry(db, entry.id);
      confirmed += 1;
    } catch {
      failed += 1;
    }
  }
  return { confirmed, failed };
}
```

- [ ] **Step 4: 运行测试与类型检查并提交**

Run: `npx jest __tests__/auto-entry-actions.test.ts __tests__/auto-entry-pipeline.test.ts && npm run typecheck`
Expected: PASS，typecheck 0

```bash
git add -A && git commit -m "feat: 实现待确认确认、忽略与规则学习"
```

---

### Task 9: 原生通知监听服务与 Expo 模块事件桥

**Files:**
- Create: `modules/auto-entry/android/src/main/java/expo/modules/autoentry/AutoEntryPackages.kt`、`AutoEntryEventBus.kt`、`AutoEntryNotificationListener.kt`
- Modify: `modules/auto-entry/android/src/main/java/expo/modules/autoentry/AutoEntryModule.kt`
- Modify: `modules/auto-entry/android/src/main/AndroidManifest.xml`
- Modify: `modules/auto-entry/src/AutoEntryModule.ts`
- Modify: `src/lib/auto-entry.ts`
- Create: `__tests__/auto-entry-bridge.test.ts`

**Interfaces:**
- Produces 原生事件 `onAutoEntryEvent`，payload `{ packageName: string, title: string, text: string, postedAt: number（epoch 毫秒）, key: string | null }`
- Produces 原生函数：`getStatus(): { supported: true, enabled: boolean }`；`drainEvents(): Array<payload>`；`openNotificationListenerSettings(): boolean`
- Produces 原生服务 `expo.modules.autoentry.AutoEntryNotificationListener`（`BIND_NOTIFICATION_LISTENER_SERVICE`），白名单包名与 `packages.ts` 一致，最多缓存 50 条事件在内存（不落盘），跳过 group summary 与 ongoing 通知
- Produces `modules/auto-entry` JS 导出：`getAutoEntryStatus`、`drainAutoEntryNativeEvents`、`openNotificationListenerSettings`、`subscribeAutoEntryNativeEvents`、`NativeAutoEntryEvent` 类型
- Produces `src/lib/auto-entry.ts` 安全封装：`readAutoEntryStatus`（保持旧行为）、`drainAutoEntryEvents()`（异常/缺失返回 `[]`）、`openNotificationListenerSettings()`（异常/缺失返回 `false`）、`subscribeAutoEntryEvents(listener)`（异常/缺失返回空订阅 `{ remove() {} }`）

- [ ] **Step 1: 写原生桥 JS 封装测试**

创建 `__tests__/auto-entry-bridge.test.ts`：

```ts
type MockState = {
  throwOnRequire?: Error;
  status?: () => { supported: boolean; enabled: boolean };
  drain?: () => unknown;
  open?: () => boolean;
  subscribe?: (listener: (event: unknown) => void) => { remove: () => void };
};

const mockState: MockState = {};

jest.mock('../modules/auto-entry', () => {
  if (mockState.throwOnRequire) throw mockState.throwOnRequire;
  return {
    getAutoEntryStatus: () => (mockState.status ?? (() => ({ supported: true, enabled: true })))(),
    drainAutoEntryNativeEvents: () => (mockState.drain ?? (() => []))(),
    openNotificationListenerSettings: () => (mockState.open ?? (() => true))(),
    subscribeAutoEntryNativeEvents: (listener: (event: unknown) => void) =>
      (mockState.subscribe ?? (() => ({ remove: () => {} })))(listener),
  };
});

import {
  drainAutoEntryEvents, openNotificationListenerSettings, readAutoEntryStatus,
  subscribeAutoEntryEvents, type NativeAutoEntryEvent,
} from '../src/lib/auto-entry';

const event: NativeAutoEntryEvent = {
  packageName: 'com.tencent.mm', title: '微信支付', text: '已支付¥12.00', postedAt: 1798179820938, key: 'k1',
};

describe('auto-entry 原生桥', () => {
  beforeEach(() => {
    jest.resetModules();
    delete mockState.throwOnRequire;
    delete mockState.status;
    delete mockState.drain;
    delete mockState.open;
    delete mockState.subscribe;
  });

  it('drainAutoEntryEvents 返回事件数组，异常、非数组或缺失返回空数组', () => {
    mockState.drain = () => [event];
    expect(drainAutoEntryEvents()).toEqual([event]);
    mockState.drain = () => { throw new Error('boom'); };
    expect(drainAutoEntryEvents()).toEqual([]);
    mockState.drain = () => 'not-array';
    expect(drainAutoEntryEvents()).toEqual([]);
    mockState.throwOnRequire = new Error('missing');
    expect(drainAutoEntryEvents()).toEqual([]);
  });

  it('openNotificationListenerSettings 透传布尔值，异常或缺失返回 false', () => {
    expect(openNotificationListenerSettings()).toBe(true);
    mockState.open = () => false;
    expect(openNotificationListenerSettings()).toBe(false);
    mockState.open = () => { throw new Error('no activity'); };
    expect(openNotificationListenerSettings()).toBe(false);
    mockState.throwOnRequire = new Error('missing');
    expect(openNotificationListenerSettings()).toBe(false);
  });

  it('subscribeAutoEntryEvents 转发事件并支持取消订阅', () => {
    const remove = jest.fn();
    const listeners: ((event: unknown) => void)[] = [];
    mockState.subscribe = (listener) => { listeners.push(listener); return { remove }; };
    const received: NativeAutoEntryEvent[] = [];
    const subscription = subscribeAutoEntryEvents((e) => received.push(e));
    listeners[0](event);
    expect(received).toEqual([event]);
    subscription.remove();
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it('原生模块缺失或订阅/取消订阅抛错时都安全降级', () => {
    mockState.throwOnRequire = new Error('missing');
    expect(() => subscribeAutoEntryEvents(() => {})).not.toThrow();
    delete mockState.throwOnRequire;
    mockState.subscribe = () => { throw new Error('subscribe failed'); };
    const broken = subscribeAutoEntryEvents(() => {});
    expect(() => broken.remove()).not.toThrow();
    mockState.subscribe = () => ({ remove: () => { throw new Error('remove failed'); } });
    const brokenRemove = subscribeAutoEntryEvents(() => {});
    expect(() => brokenRemove.remove()).not.toThrow();
  });

  it('readAutoEntryStatus 保持既有行为并读取新状态', () => {
    expect(readAutoEntryStatus()).toEqual({ loaded: true, supported: true, enabled: true });
    mockState.status = () => ({ supported: true, enabled: false });
    expect(readAutoEntryStatus()).toEqual({ loaded: true, supported: true, enabled: false });
  });
});
```

- [ ] **Step 2: 运行确认失败**

Run: `npx jest __tests__/auto-entry-bridge.test.ts`
Expected: FAIL（`drainAutoEntryEvents` 等未导出）

- [ ] **Step 3: 更新 modules/auto-entry/src/AutoEntryModule.ts**

```ts
import { NativeModule, requireNativeModule } from 'expo';

export type NativeAutoEntryEvent = {
  packageName: string;
  title: string;
  text: string;
  postedAt: number;
  key: string | null;
};

type AutoEntryModuleEvents = {
  onAutoEntryEvent: (event: NativeAutoEntryEvent) => void;
};

declare class AutoEntryModule extends NativeModule<AutoEntryModuleEvents> {
  getStatus(): { supported: boolean; enabled: boolean };
  drainEvents(): NativeAutoEntryEvent[];
  openNotificationListenerSettings(): boolean;
}

const AutoEntry = requireNativeModule<AutoEntryModule>('AutoEntry');

export function getAutoEntryStatus(): { supported: boolean; enabled: boolean } {
  return AutoEntry.getStatus();
}

export function drainAutoEntryNativeEvents(): NativeAutoEntryEvent[] {
  return AutoEntry.drainEvents();
}

export function openNotificationListenerSettings(): boolean {
  return AutoEntry.openNotificationListenerSettings();
}

export function subscribeAutoEntryNativeEvents(listener: (event: NativeAutoEntryEvent) => void): { remove: () => void } {
  return AutoEntry.addListener('onAutoEntryEvent', listener);
}

export default AutoEntry;
```

- [ ] **Step 4: 重写 src/lib/auto-entry.ts**

```ts
import type { NativeAutoEntryEvent } from '../../modules/auto-entry';

export type { NativeAutoEntryEvent };

export type AutoEntryStatus = {
  loaded: boolean;
  supported: boolean;
  enabled: boolean;
  error?: string;
};

interface AutoEntryNativeModule {
  getAutoEntryStatus?: () => { supported: boolean; enabled: boolean };
  drainAutoEntryNativeEvents?: () => NativeAutoEntryEvent[];
  openNotificationListenerSettings?: () => boolean;
  subscribeAutoEntryNativeEvents?: (listener: (event: NativeAutoEntryEvent) => void) => { remove: () => void };
}

function loadNativeModule(): AutoEntryNativeModule | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('../../modules/auto-entry') as AutoEntryNativeModule;
  } catch {
    return null;
  }
}

export function readAutoEntryStatus(): AutoEntryStatus {
  const mod = loadNativeModule();
  if (!mod) return { loaded: false, supported: false, enabled: false };
  if (!mod.getAutoEntryStatus) return { loaded: true, supported: false, enabled: false, error: '原生模块缺少状态接口' };
  try {
    const status = mod.getAutoEntryStatus();
    return { loaded: true, supported: status.supported, enabled: status.enabled };
  } catch (error) {
    return {
      loaded: true,
      supported: false,
      enabled: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/** 取出原生内存队列里暂存的通知事件；原生不可用时返回空数组。 */
export function drainAutoEntryEvents(): NativeAutoEntryEvent[] {
  const mod = loadNativeModule();
  if (!mod?.drainAutoEntryNativeEvents) return [];
  try {
    const events = mod.drainAutoEntryNativeEvents();
    return Array.isArray(events) ? events : [];
  } catch {
    return [];
  }
}

/** 打开系统「通知使用权」设置页；打不开返回 false，由调用方回退到应用设置页。 */
export function openNotificationListenerSettings(): boolean {
  const mod = loadNativeModule();
  if (!mod?.openNotificationListenerSettings) return false;
  try {
    return Boolean(mod.openNotificationListenerSettings());
  } catch {
    return false;
  }
}

export function subscribeAutoEntryEvents(listener: (event: NativeAutoEntryEvent) => void): { remove: () => void } {
  const mod = loadNativeModule();
  if (!mod?.subscribeAutoEntryNativeEvents) return { remove: () => {} };
  try {
    const subscription = mod.subscribeAutoEntryNativeEvents(listener);
    return {
      remove: () => {
        try {
          subscription.remove();
        } catch {
          // 取消订阅失败可忽略
        }
      },
    };
  } catch {
    return { remove: () => {} };
  }
}
```

- [ ] **Step 5: 创建 Kotlin 侧文件并重写 AutoEntryModule.kt**

`modules/auto-entry/android/src/main/java/expo/modules/autoentry/AutoEntryPackages.kt`：

```kotlin
package expo.modules.autoentry

/** 原生层只转发白名单应用的通知，避免其它应用的通知内容进入 JS 层。与 TS 侧 packages.ts 保持一致。 */
object AutoEntryPackages {
  const val WECHAT = "com.tencent.mm"
  const val ALIPAY = "com.eg.android.AlipayGphone"

  val BANK_PACKAGES: Set<String> = setOf(
    "cmb.pb",
    "com.icbc",
    "com.chinamworld.main",
    "com.android.bankabc",
    "com.chinamworld.bocmbci",
    "com.bankcomm.Bankcomm",
    "com.yitong.mbank.psbc",
    "com.ecitic.bank.mobile",
    "cn.com.spdb.mobilebank.per",
    "com.cib.cibmb",
    "cn.com.cmbc.newmbank",
    "com.cebbank.mobile.cemb",
    "com.pingan.paces.ccms",
    "com.cgbchina.xpt"
  )

  val ALLOWED: Set<String> = BANK_PACKAGES + setOf(WECHAT, ALIPAY)

  fun isAllowed(packageName: String?): Boolean = packageName != null && packageName in ALLOWED
}
```

`modules/auto-entry/android/src/main/java/expo/modules/autoentry/AutoEntryEventBus.kt`：

```kotlin
package expo.modules.autoentry

/** 原生层与 JS 之间的有界内存事件队列（最多 50 条，不落盘）；JS 未订阅时暂存，订阅时冲刷。 */
object AutoEntryEventBus {
  private const val MAX_QUEUE = 50
  private val queue = ArrayDeque<Map<String, Any?>>()
  private var listener: ((Map<String, Any?>) -> Unit)? = null

  @Synchronized
  fun emit(event: Map<String, Any?>) {
    val current = listener
    if (current != null) {
      current(event)
    } else {
      if (queue.size >= MAX_QUEUE) queue.removeFirst()
      queue.addLast(event)
    }
  }

  @Synchronized
  fun attach(newListener: (Map<String, Any?>) -> Unit) {
    listener = newListener
    while (queue.isNotEmpty()) newListener(queue.removeFirst())
  }

  @Synchronized
  fun detach() {
    listener = null
  }

  @Synchronized
  fun drain(): List<Map<String, Any?>> {
    val events = queue.toList()
    queue.clear()
    return events
  }
}
```

`modules/auto-entry/android/src/main/java/expo/modules/autoentry/AutoEntryNotificationListener.kt`：

```kotlin
package expo.modules.autoentry

import android.app.Notification
import android.content.ComponentName
import android.content.Context
import android.provider.Settings
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification

class AutoEntryNotificationListener : NotificationListenerService() {
  override fun onNotificationPosted(sbn: StatusBarNotification?) {
    if (sbn == null) return
    try {
      val notification = sbn.notification ?: return
      if (!AutoEntryPackages.isAllowed(sbn.packageName)) return
      if ((notification.flags and Notification.FLAG_GROUP_SUMMARY) != 0) return
      if (sbn.isOngoing) return
      val extras = notification.extras ?: return
      val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString().orEmpty()
      val bigText = extras.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString()
      val text = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString()
      val lines = extras.getCharSequenceArray(Notification.EXTRA_TEXT_LINES)?.joinToString(" ") { it.toString() }
      val body = listOf(bigText, text, lines).firstOrNull { !it.isNullOrBlank() }.orEmpty()
      if (title.isBlank() && body.isBlank()) return
      AutoEntryEventBus.emit(
        mapOf(
          "packageName" to sbn.packageName,
          "title" to title,
          "text" to body,
          "postedAt" to sbn.postTime.toDouble(),
          "key" to sbn.key
        )
      )
    } catch (_: Throwable) {
      // 单个通知解析异常不影响监听服务
    }
  }

  companion object {
    /** 读取系统「通知使用权」白名单，判断本应用的监听服务是否已开启。 */
    fun isListenerEnabled(context: Context?): Boolean {
      if (context == null) return false
      val enabled = Settings.Secure.getString(context.contentResolver, "enabled_notification_listeners") ?: return false
      val component = ComponentName(context, AutoEntryNotificationListener::class.java)
      return enabled.split(":").any { ComponentName.unflattenFromString(it) == component }
    }
  }
}
```

`modules/auto-entry/android/src/main/java/expo/modules/autoentry/AutoEntryModule.kt`（整文件替换）：

```kotlin
package expo.modules.autoentry

import android.content.Intent
import android.provider.Settings
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.lang.ref.WeakReference

class AutoEntryModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("AutoEntry")

    Events("onAutoEntryEvent")

    OnStartObserving("onAutoEntryEvent") {
      val weakModule = WeakReference(this@AutoEntryModule)
      AutoEntryEventBus.attach { event ->
        weakModule.get()?.sendEvent("onAutoEntryEvent", event)
      }
    }

    OnStopObserving("onAutoEntryEvent") {
      AutoEntryEventBus.detach()
    }

    Function("getStatus") {
      mapOf(
        "supported" to true,
        "enabled" to AutoEntryNotificationListener.isListenerEnabled(this@AutoEntryModule.appContext.reactContext)
      )
    }

    Function("drainEvents") {
      AutoEntryEventBus.drain()
    }

    Function("openNotificationListenerSettings") {
      val context = this@AutoEntryModule.appContext.reactContext
      if (context == null) {
        false
      } else {
        try {
          val intent = Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          context.startActivity(intent)
          true
        } catch (_: Throwable) {
          false
        }
      }
    }
  }
}
```

`modules/auto-entry/android/src/main/AndroidManifest.xml`（整文件替换）：

```xml
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
  <application>
    <service
      android:name="expo.modules.autoentry.AutoEntryNotificationListener"
      android:label="记账本自动记账"
      android:permission="android.permission.BIND_NOTIFICATION_LISTENER_SERVICE"
      android:exported="true">
      <intent-filter>
        <action android:name="android.service.notification.NotificationListenerService" />
      </intent-filter>
    </service>
  </application>
</manifest>
```

- [ ] **Step 6: 运行 JS 测试与类型检查**

Run: `npx jest __tests__/auto-entry.test.ts __tests__/auto-entry-bridge.test.ts && npm run typecheck`
Expected: PASS，typecheck 0

- [ ] **Step 7: 编译 Kotlin 模块**

Run（环境变量按 Global Constraints 导出）：
```bash
export PATH="/d/node:$PATH"
export ANDROID_HOME="/c/Users/Administrator/AppData/Local/Android/Sdk"
export JAVA_HOME="/c/Program Files/Eclipse Adoptium/jdk-17.0.21.10002-hotspot"
export PATH="$ANDROID_HOME/platform-tools:$PATH"
cd /d/jishib/android
./gradlew :auto-entry:compileDebugKotlin --no-daemon --max-workers=2 --console=plain
```
Expected: `BUILD SUCCESSFUL`。若任务名不存在（autolinking 项目名变化），改用 `./gradlew :app:compileDebugKotlin --no-daemon --max-workers=2 --console=plain`（会一并编译 `auto-entry`）。若遇到 Kotlin/Android API 名称差异，按实际 SDK 修正并保持行为不变；不要改动白名单、队列上限与 payload 字段。

- [ ] **Step 8: 提交**

```bash
git add -A && git commit -m "feat: 实现通知监听原生服务与事件桥接"
```

---

### Task 10: JS 事件转换、监听组件与根布局接入

**Files:**
- Create: `src/features/auto-entry/events.ts`
- Create: `src/features/auto-entry/AutoEntryListener.tsx`
- Modify: `src/app/_layout.tsx`（在 `DbProvider` 内、`Stack` 之前挂载 `<AutoEntryListener />`）
- Create: `__tests__/auto-entry-events.test.ts`、`__tests__/auto-entry-listener.test.tsx`

**Interfaces:**
- Produces `events.ts`：`toAutoEntryEvent(native: NativeAutoEntryEvent): AutoEntryEvent`（`channel: 'notification'`，`postedAt` 为 ISO 本地时间，`eventId` 取 `key`）
- Produces `AutoEntryListener.tsx`：
  - `export function outcomeToastText(outcome: PipelineOutcome): string | null`（recorded → `已自动记账 ¥x.xx`；pending → `已捕获 ¥x.xx，请确认`；refunded → `已记录退回 ¥x.xx`；其它 → null）
  - `export function AutoEntryListener()`：挂载时 `drainAutoEntryEvents()` 逐个处理 → `subscribeAutoEntryEvents(handleEvent)`；卸载时取消订阅并清理计时器；`getSetting(db, 'auto_entry_channel_notification') === '0'` 时跳过；出提示时 `bumpRevision()`；轻提示 2.5 秒后消失（`accessibilityRole="alert"`）；任何异常吞掉

- [ ] **Step 1: 写事件转换测试**

创建 `__tests__/auto-entry-events.test.ts`：

```ts
import { toAutoEntryEvent } from '../src/features/auto-entry/events';

describe('toAutoEntryEvent', () => {
  it('把原生事件转成流水线事件：毫秒时间戳转本地 ISO，key 转 eventId', () => {
    const postedAt = new Date(2026, 11, 25, 12, 30, 0).getTime();
    expect(toAutoEntryEvent({ packageName: 'com.tencent.mm', title: '微信支付', text: '已支付¥12.00', postedAt, key: 'k1' })).toEqual({
      channel: 'notification',
      packageName: 'com.tencent.mm',
      title: '微信支付',
      text: '已支付¥12.00',
      postedAt: '2026-12-25T12:30:00',
      eventId: 'k1',
    });
  });

  it('字段缺失时给安全默认值', () => {
    const event = toAutoEntryEvent({
      packageName: '', title: '', text: '', postedAt: Number.NaN, key: null,
    } as never);
    expect(event.channel).toBe('notification');
    expect(event.packageName).toBe('');
    expect(event.eventId).toBeNull();
    expect(event.postedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/);
  });
});
```

注意：`packageName ?? null` 会保留空字符串 `''`，`resolveSourceFromPackage('')` 返回 null；测试期望 `packageName: ''`。

- [ ] **Step 2: 写监听组件测试**

创建 `__tests__/auto-entry-listener.test.tsx`：

```tsx
import { act, render, screen } from '@testing-library/react-native';
import { DbProvider } from '../src/db/DbProvider';
import { AutoEntryListener } from '../src/features/auto-entry/AutoEntryListener';
import { createAccount } from '../src/db/repositories/accounts';
import { createCategory } from '../src/db/repositories/categories';
import { upsertAutoImportRule } from '../src/db/repositories/autoImportRules';
import { listPendingEntries } from '../src/db/repositories/pendingEntries';
import { setSetting } from '../src/db/repositories/settings';
import { createTransaction, listTransactionsByRange } from '../src/db/repositories/transactions';
import type { NativeAutoEntryEvent } from '../src/lib/auto-entry';
import { createTestDb } from './helpers/testDb';

const mockDrain = jest.fn();
const mockSubscribe = jest.fn();
const mockRemove = jest.fn();
let mockActiveListener: ((event: NativeAutoEntryEvent) => void) | null = null;

jest.mock('../src/lib/auto-entry', () => ({
  drainAutoEntryEvents: () => mockDrain(),
  subscribeAutoEntryEvents: (listener: (event: NativeAutoEntryEvent) => void) => {
    mockActiveListener = listener;
    mockSubscribe(listener);
    return { remove: mockRemove };
  },
}));

async function setup() {
  const { db } = await createTestDb();
  const wechat = createAccount(db, { name: '微信零钱', type: 'wechat', initialBalance: 0 });
  const other = createCategory(db, { name: '其他', kind: 'expense' });
  const transferCat = createCategory(db, { name: '转账与往来', kind: 'expense' });
  createCategory(db, { name: '其他收入', kind: 'income' });
  createCategory(db, { name: '退款', kind: 'income' });
  return { db, wechat, other, transferCat };
}

function nativeEvent(overrides: Partial<NativeAutoEntryEvent> = {}): NativeAutoEntryEvent {
  return {
    packageName: 'com.tencent.mm', title: '微信支付', text: '已支付¥12.50',
    postedAt: new Date(2026, 11, 25, 12, 0, 0).getTime(), key: 'k1', ...overrides,
  };
}

async function emit(event: NativeAutoEntryEvent) {
  await act(async () => { mockActiveListener?.(event); });
}

describe('AutoEntryListener', () => {
  beforeEach(() => {
    mockActiveListener = null;
    mockDrain.mockReset().mockReturnValue([]);
    mockSubscribe.mockReset();
    mockRemove.mockReset();
  });

  it('订阅原生事件，未命中规则时创建待确认并显示捕获提示', async () => {
    const { db } = await setup();
    await render(<DbProvider db={db}><AutoEntryListener /></DbProvider>);
    expect(mockSubscribe).toHaveBeenCalledTimes(1);
    expect(mockActiveListener).toBeTruthy();
    await emit(nativeEvent());
    expect(screen.getByText('已捕获 ¥12.50，请确认')).toBeTruthy();
    expect(listPendingEntries(db, 'pending')).toHaveLength(1);
  });

  it('命中规则时自动落账并提示', async () => {
    const { db, wechat, transferCat } = await setup();
    upsertAutoImportRule(db, { source: 'wechat', matchType: 'merchant', matchValue: '美团', categoryId: transferCat.id, accountId: wechat.id, ignore: false });
    await render(<DbProvider db={db}><AutoEntryListener /></DbProvider>);
    await emit(nativeEvent({ text: '向美团付款¥35.00' }));
    expect(screen.getByText('已自动记账 ¥35.00')).toBeTruthy();
    expect(listPendingEntries(db, 'pending')).toHaveLength(0);
    expect(listTransactionsByRange(db, '2026-12-25T00:00:00', '2026-12-26T00:00:00')).toHaveLength(1);
  });

  it('重复通知不重复入队也不提示', async () => {
    const { db } = await setup();
    await render(<DbProvider db={db}><AutoEntryListener /></DbProvider>);
    await emit(nativeEvent());
    await emit(nativeEvent({ postedAt: new Date(2026, 11, 25, 12, 0, 30).getTime() }));
    expect(listPendingEntries(db, 'pending')).toHaveLength(1);
    expect(screen.queryByText(/已捕获/)).toBeNull();
  });

  it('挂载时冲刷原生队列里的事件', async () => {
    const { db } = await setup();
    mockDrain.mockReturnValue([nativeEvent()]);
    await render(<DbProvider db={db}><AutoEntryListener /></DbProvider>);
    expect(listPendingEntries(db, 'pending')).toHaveLength(1);
    expect(screen.getByText('已捕获 ¥12.50，请确认')).toBeTruthy();
  });

  it('关闭通知监听捕获开关后不处理事件', async () => {
    const { db } = await setup();
    setSetting(db, 'auto_entry_channel_notification', '0');
    await render(<DbProvider db={db}><AutoEntryListener /></DbProvider>);
    await emit(nativeEvent());
    expect(listPendingEntries(db, 'pending')).toHaveLength(0);
    expect(screen.queryByText(/已捕获/)).toBeNull();
  });

  it('退款冲正提示「已记录退回」', async () => {
    const { db, wechat, other } = await setup();
    createTransaction(db, {
      type: 'expense', amount: 1200, categoryId: other.id, accountId: wechat.id, toAccountId: null,
      occurredAt: '2026-12-20T10:00:00', source: 'wechat', merchant: '美团',
    });
    await render(<DbProvider db={db}><AutoEntryListener /></DbProvider>);
    await emit(nativeEvent({ text: '已退款¥12.00' }));
    expect(screen.getByText('已记录退回 ¥12.00')).toBeTruthy();
  });

  it('卸载时取消订阅', async () => {
    const { db } = await setup();
    const { unmount } = await render(<DbProvider db={db}><AutoEntryListener /></DbProvider>);
    await unmount();
    expect(mockRemove).toHaveBeenCalledTimes(1);
  });
});
```

- [ ] **Step 3: 运行确认失败**

Run: `npx jest __tests__/auto-entry-events.test.ts __tests__/auto-entry-listener.test.tsx`
Expected: FAIL，模块不存在

- [ ] **Step 4: 实现 events.ts 与 AutoEntryListener.tsx**

`src/features/auto-entry/events.ts`：

```ts
import type { NativeAutoEntryEvent } from '../../../modules/auto-entry';
import { toLocalIso } from '../../lib/date';
import type { AutoEntryEvent } from './types';

/** 原生通知事件 → 流水线事件。postedAt 为毫秒时间戳，缺失/非法时用当前时间。 */
export function toAutoEntryEvent(native: NativeAutoEntryEvent): AutoEntryEvent {
  const postedAt = typeof native.postedAt === 'number' && Number.isFinite(native.postedAt) ? native.postedAt : Date.now();
  return {
    channel: 'notification',
    packageName: native.packageName ?? null,
    title: native.title ?? '',
    text: native.text ?? '',
    postedAt: toLocalIso(new Date(postedAt)),
    eventId: native.key ?? null,
  };
}
```

`src/features/auto-entry/AutoEntryListener.tsx`：

```tsx
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useDb } from '../../db/DbProvider';
import { getSetting } from '../../db/repositories/settings';
import { drainAutoEntryEvents, subscribeAutoEntryEvents, type NativeAutoEntryEvent } from '../../lib/auto-entry';
import { formatYuan } from '../../lib/money';
import { useLedgerStore } from '../../stores/ledger';
import { radius, spacing } from '../../theme/tokens';
import { toAutoEntryEvent } from './events';
import { processAutoEntryEvent } from './pipeline';
import type { PipelineOutcome } from './types';

const TOAST_DURATION_MS = 2500;

export function outcomeToastText(outcome: PipelineOutcome): string | null {
  if (outcome.kind === 'recorded') return `已自动记账 ${formatYuan(outcome.amount)}`;
  if (outcome.kind === 'pending') return `已捕获 ${formatYuan(outcome.amount)}，请确认`;
  if (outcome.kind === 'refunded') return `已记录退回 ${formatYuan(outcome.amount)}`;
  return null;
}

/** 根布局常驻：订阅原生通知事件 → 流水线 → 捕获轻提示；不渲染任何原文。 */
export function AutoEntryListener() {
  const db = useDb();
  const bumpRevision = useLedgerStore((s) => s.bumpRevision);
  const [toast, setToast] = useState<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);

  const handleEvent = useCallback((native: NativeAutoEntryEvent) => {
    try {
      if (getSetting(db, 'auto_entry_channel_notification') === '0') return;
      const outcome = processAutoEntryEvent(db, toAutoEntryEvent(native));
      const text = outcomeToastText(outcome);
      if (!text) return;
      bumpRevision();
      if (!mountedRef.current) return;
      setToast(text);
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        if (mountedRef.current) setToast(null);
      }, TOAST_DURATION_MS);
    } catch {
      // 自动记账失败不影响应用其它功能
    }
  }, [db, bumpRevision]);

  useEffect(() => {
    mountedRef.current = true;
    drainAutoEntryEvents().forEach(handleEvent);
    const subscription = subscribeAutoEntryEvents(handleEvent);
    return () => {
      mountedRef.current = false;
      if (timerRef.current) clearTimeout(timerRef.current);
      subscription.remove();
    };
  }, [handleEvent]);

  if (!toast) return null;
  return (
    <View pointerEvents="none" style={styles.wrap}>
      <View accessibilityRole="alert" style={styles.toast}>
        <Text style={styles.text}>{toast}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', top: 64, left: spacing.lg, right: spacing.lg, alignItems: 'center', zIndex: 100, elevation: 8 },
  toast: { backgroundColor: 'rgba(26,29,33,0.92)', borderRadius: radius.full, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  text: { color: '#FFFFFF', fontSize: 13, fontWeight: '500' },
});
```

说明：`PipelineOutcome` 类型从 `./types` 导入；`pipeline.ts` 额外 `export type { PipelineOutcome };` 方便其它模块从 `./pipeline` 取类型。

- [ ] **Step 5: 在 src/app/_layout.tsx 挂载监听组件**

在 import 区加入 `import { AutoEntryListener } from '@/features/auto-entry/AutoEntryListener';`，并把 `DbProvider` 内容改为：

```tsx
      <DbProvider db={db}>
        <AutoEntryListener />
        <Stack screenOptions={{ headerShown: false }}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="entry" options={{ presentation: 'fullScreenModal' }} />
          <Stack.Screen name="accounts" options={{ presentation: 'modal', headerShown: true, title: '账户管理' }} />
          <Stack.Screen name="account-edit" options={{ presentation: 'modal', headerShown: true, title: '编辑账户' }} />
          <Stack.Screen name="categories" options={{ presentation: 'modal', headerShown: true, title: '分类管理' }} />
          <Stack.Screen name="category-edit" options={{ presentation: 'modal', headerShown: true, title: '编辑分类' }} />
          <Stack.Screen name="stats-detail" options={{ presentation: 'modal', headerShown: true, title: '分类明细' }} />
          <Stack.Screen name="budget-edit" options={{ presentation: 'modal', headerShown: true, title: '预算' }} />
        </Stack>
      </DbProvider>
```

（新页面路由在 Task 12、Task 13 中再注册。）

- [ ] **Step 6: 运行测试与类型检查并提交**

Run: `npx jest __tests__/auto-entry-events.test.ts __tests__/auto-entry-listener.test.tsx __tests__/auto-entry.test.ts && npm run typecheck`
Expected: PASS，typecheck 0

```bash
git add -A && git commit -m "feat: 接入通知监听事件并显示捕获提示"
```

---

### Task 11: 待确认列表页与确认编辑页

**Files:**
- Create: `src/features/auto-entry/labels.ts`
- Create: `src/app/pending.tsx`、`src/app/pending-edit.tsx`
- Modify: `src/app/_layout.tsx`（注册 `pending`、`pending-edit` 两个模态页）
- Modify: `__tests__/react-compiler-refresh.test.ts`（it.each 加 `['src/app/pending.tsx', 'loadPendingView']`）
- Create: `__tests__/pending-screen.test.tsx`、`__tests__/pending-edit.test.tsx`

**Interfaces:**
- Produces `labels.ts`：`SOURCE_LABELS`、`PENDING_TYPE_LABELS`、`sourceLabel(source: string): string`（wechat→微信、alipay→支付宝、bank→银行、sms→短信、any→任意，未知原样返回）、`pendingTypeLabel(type: string): string`（expense→支出、income→收入、transfer→转账）、`formatPendingTime(iso: string): string`（`MM-DD HH:mm`）
- Produces `pending.tsx`：`loadPendingView(db: AppDb, revision: number): { items: PendingEntry[] }`（`revision < 0` 返回空；否则 `listPendingEntries(db, 'pending')`）
  - UI：工具栏 `共 N 笔待确认` + `全部确认`；卡片显示商户（空则`未知商户`）、金额（支出 `-¥`、收入 `+¥`、转账无符号）、`来源 · 类型 · 时间`；按钮 忽略 / 修改 / 确认，a11y label 分别为 `忽略 ${title}`、`修改 ${title}`、`确认 ${title}`；空态标题 `没有待确认的账单`；操作失败显示中文错误并保留记录；批量确认有失败时显示 `已确认 X 笔，Y 笔需手动处理`，全部成功显示 `已确认 X 笔`
- Produces `pending-edit.tsx`：标题 `确认账单`；展示摘要与分类/账户选择（转账类型显示转出账户与转入账户）；初始值用 `getPendingDefaults`；分类 chip a11y `分类：${name}`、账户 `账户：${name}`、转账 `转出账户：${name}` / `转入账户：${name}`；保存按钮 a11y `确认并保存`，调用 `confirmPendingEntry(db, id, { categoryId, accountId, toAccountId })` 后 `bumpRevision()` + `router.back()`；校验失败或写入失败显示错误且不关闭；记录不存在/已处理显示 `记录不存在或已处理` + `返回`

- [ ] **Step 1: 创建 labels.ts**

```ts
export const SOURCE_LABELS: Record<string, string> = {
  wechat: '微信',
  alipay: '支付宝',
  bank: '银行',
  sms: '短信',
  any: '任意',
};

export const PENDING_TYPE_LABELS: Record<string, string> = {
  expense: '支出',
  income: '收入',
  transfer: '转账',
};

export function sourceLabel(source: string): string {
  return SOURCE_LABELS[source] ?? source;
}

export function pendingTypeLabel(type: string): string {
  return PENDING_TYPE_LABELS[type] ?? type;
}

/** 12-25 12:00 */
export function formatPendingTime(iso: string): string {
  return `${iso.slice(5, 10)} ${iso.slice(11, 16)}`;
}
```

- [ ] **Step 2: 写待确认页测试**

创建 `__tests__/pending-screen.test.tsx`：

```tsx
import { fireEvent, render, screen } from '@testing-library/react-native';
import { DbProvider } from '../src/db/DbProvider';
import PendingScreen from '../src/app/pending';
import { createAccount } from '../src/db/repositories/accounts';
import { createCategory } from '../src/db/repositories/categories';
import { listAutoImportRules } from '../src/db/repositories/autoImportRules';
import { createPendingEntry, getPendingEntry } from '../src/db/repositories/pendingEntries';
import { listTransactionsByRange } from '../src/db/repositories/transactions';
import type { PendingEntryInput } from '../src/db/types';
import { useLedgerStore } from '../src/stores/ledger';
import { createTestDb } from './helpers/testDb';

const mockNavigate = jest.fn();

jest.mock('expo-router', () => {
  const React = require('react');
  return {
    useRouter: () => ({ push: jest.fn(), navigate: mockNavigate, back: jest.fn() }),
    useFocusEffect: (effect: () => void | (() => void)) => {
      React.useEffect(effect, [effect]);
    },
  };
});

async function setup() {
  const { db } = await createTestDb();
  const wechat = createAccount(db, { name: '微信零钱', type: 'wechat', initialBalance: 0 });
  createAccount(db, { name: '支付宝余额', type: 'alipay', initialBalance: 0 });
  createAccount(db, { name: '银行卡', type: 'debit', initialBalance: 0 });
  createAccount(db, { name: '信用卡', type: 'credit', initialBalance: 0 });
  createCategory(db, { name: '其他', kind: 'expense' });
  const transferCat = createCategory(db, { name: '转账与往来', kind: 'expense' });
  createCategory(db, { name: '其他收入', kind: 'income' });
  createCategory(db, { name: '退款', kind: 'income' });
  return { db, wechat, transferCat };
}

function pendingInput(overrides: Partial<PendingEntryInput> = {}): PendingEntryInput {
  return {
    source: 'wechat', channel: 'notification', type: 'expense', amount: 1250,
    merchant: '美团', occurredAt: '2026-12-25T12:00:00', externalId: null, categoryHint: null, ...overrides,
  };
}

describe('待确认页', () => {
  beforeEach(() => {
    mockNavigate.mockClear();
    useLedgerStore.setState({ revision: 0 });
  });

  it('无待确认时显示空态', async () => {
    const { db } = await setup();
    await render(<DbProvider db={db}><PendingScreen /></DbProvider>);
    expect(screen.getByText('没有待确认的账单')).toBeTruthy();
  });

  it('展示商户、来源、类型、时间与金额；点击确认生成流水并学习规则', async () => {
    const { db, transferCat } = await setup();
    const entry = createPendingEntry(db, { ...pendingInput(), categoryHint: '转账与往来' });
    await render(<DbProvider db={db}><PendingScreen /></DbProvider>);
    expect(screen.getByText('美团')).toBeTruthy();
    expect(screen.getByText('微信 · 支出 · 12-25 12:00')).toBeTruthy();
    expect(screen.getByText('-¥12.50')).toBeTruthy();

    await fireEvent.press(screen.getByLabelText('确认 美团'));
    expect(getPendingEntry(db, entry.id)?.status).toBe('confirmed');
    expect(listTransactionsByRange(db, '2026-12-25T00:00:00', '2026-12-26T00:00:00')).toHaveLength(1);
    expect(listAutoImportRules(db)[0]).toMatchObject({ matchValue: '美团', categoryId: transferCat.id });
    expect(screen.queryByText('美团')).toBeNull();
    expect(screen.getByText('没有待确认的账单')).toBeTruthy();
  });

  it('点击忽略置为 ignored 并写入 ignore 规则', async () => {
    const { db } = await setup();
    const entry = createPendingEntry(db, pendingInput());
    await render(<DbProvider db={db}><PendingScreen /></DbProvider>);
    await fireEvent.press(screen.getByLabelText('忽略 美团'));
    expect(getPendingEntry(db, entry.id)?.status).toBe('ignored');
    expect(listAutoImportRules(db)[0]).toMatchObject({ matchValue: '美团', ignore: true });
  });

  it('点击修改跳转到确认编辑页', async () => {
    const { db } = await setup();
    const entry = createPendingEntry(db, pendingInput());
    await render(<DbProvider db={db}><PendingScreen /></DbProvider>);
    await fireEvent.press(screen.getByLabelText('修改 美团'));
    expect(mockNavigate).toHaveBeenCalledWith({ pathname: '/pending-edit', params: { id: entry.id } });
  });

  it('全部确认：成功项落库，失败项保留并提示数量', async () => {
    const { db } = await createTestDb();
    createAccount(db, { name: '微信零钱', type: 'wechat', initialBalance: 0 });
    createCategory(db, { name: '其他', kind: 'expense' });
    createCategory(db, { name: '其他收入', kind: 'income' });
    const ok = createPendingEntry(db, pendingInput());
    const bad = createPendingEntry(db, { ...pendingInput(), type: 'transfer', merchant: '信用卡还款', occurredAt: '2026-12-25T11:00:00' });
    await render(<DbProvider db={db}><PendingScreen /></DbProvider>);
    await fireEvent.press(screen.getByLabelText('全部确认'));
    expect(getPendingEntry(db, ok.id)?.status).toBe('confirmed');
    expect(getPendingEntry(db, bad.id)?.status).toBe('pending');
    expect(screen.getByText('已确认 1 笔，1 笔需手动处理')).toBeTruthy();
  });

  it('确认失败时显示错误且保留待确认', async () => {
    const { db } = await createTestDb();
    createAccount(db, { name: '微信零钱', type: 'wechat', initialBalance: 0 });
    const entry = createPendingEntry(db, pendingInput());
    await render(<DbProvider db={db}><PendingScreen /></DbProvider>);
    await fireEvent.press(screen.getByLabelText('确认 美团'));
    expect(screen.getByText('请选择分类')).toBeTruthy();
    expect(getPendingEntry(db, entry.id)?.status).toBe('pending');
  });

  it('未知商户显示兜底标题', async () => {
    const { db } = await setup();
    createPendingEntry(db, { ...pendingInput(), merchant: null });
    await render(<DbProvider db={db}><PendingScreen /></DbProvider>);
    expect(screen.getByText('未知商户')).toBeTruthy();
    expect(screen.getByLabelText('确认 未知商户')).toBeTruthy();
  });
});
```

- [ ] **Step 3: 写确认编辑页测试**

创建 `__tests__/pending-edit.test.tsx`：

```tsx
import { fireEvent, render, screen } from '@testing-library/react-native';
import { DbProvider } from '../src/db/DbProvider';
import PendingEditScreen from '../src/app/pending-edit';
import { createAccount } from '../src/db/repositories/accounts';
import { createCategory } from '../src/db/repositories/categories';
import { createPendingEntry, getPendingEntry } from '../src/db/repositories/pendingEntries';
import { listTransactionsByRange } from '../src/db/repositories/transactions';
import { useLedgerStore } from '../src/stores/ledger';
import { createTestDb } from './helpers/testDb';

const mockBack = jest.fn();
let mockParams: { id?: string } = {};

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), navigate: jest.fn(), back: mockBack }),
  useLocalSearchParams: () => mockParams,
  Stack: { Screen: () => null },
}));

async function setup() {
  const { db } = await createTestDb();
  createAccount(db, { name: '现金', type: 'cash', initialBalance: 0 });
  const wechat = createAccount(db, { name: '微信零钱', type: 'wechat', initialBalance: 0 });
  createAccount(db, { name: '银行卡', type: 'debit', initialBalance: 0 });
  const credit = createAccount(db, { name: '信用卡', type: 'credit', initialBalance: 0 });
  const other = createCategory(db, { name: '其他', kind: 'expense' });
  const food = createCategory(db, { name: '餐饮', kind: 'expense' });
  const transferCat = createCategory(db, { name: '转账与往来', kind: 'expense' });
  createCategory(db, { name: '其他收入', kind: 'income' });
  return { db, wechat, credit, other, food, transferCat };
}

const base = {
  source: 'wechat' as const, channel: 'notification' as const, type: 'expense' as const, amount: 2500,
  merchant: '美团', occurredAt: '2026-12-25T12:00:00', externalId: null, categoryHint: null,
};

describe('确认编辑页', () => {
  beforeEach(() => {
    mockBack.mockClear();
    mockParams = {};
    useLedgerStore.setState({ revision: 0 });
  });

  it('默认使用建议分类与账户，直接保存生成流水并返回', async () => {
    const { db, wechat, other } = await setup();
    const entry = createPendingEntry(db, base);
    mockParams = { id: entry.id };
    await render(<DbProvider db={db}><PendingEditScreen /></DbProvider>);
    expect(screen.getByText('美团')).toBeTruthy();
    expect(screen.getByText('¥25.00')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('确认并保存'));
    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(getPendingEntry(db, entry.id)?.status).toBe('confirmed');
    const txs = listTransactionsByRange(db, '2026-12-25T00:00:00', '2026-12-26T00:00:00');
    expect(txs).toHaveLength(1);
    expect(txs[0]).toMatchObject({ type: 'expense', amount: 2500, categoryId: other.id, accountId: wechat.id, merchant: '美团', source: 'wechat' });
  });

  it('修改分类与账户后保存使用新值', async () => {
    const { db, cash, food } = await setup();
    const entry = createPendingEntry(db, base);
    mockParams = { id: entry.id };
    await render(<DbProvider db={db}><PendingEditScreen /></DbProvider>);
    await fireEvent.press(screen.getByLabelText('分类：餐饮'));
    await fireEvent.press(screen.getByLabelText('账户：现金'));
    await fireEvent.press(screen.getByLabelText('确认并保存'));
    const txs = listTransactionsByRange(db, '2026-12-25T00:00:00', '2026-12-26T00:00:00');
    expect(txs[0]).toMatchObject({ categoryId: food.id, accountId: cash.id });
    expect(getPendingEntry(db, entry.id)?.status).toBe('confirmed');
  });

  it('转账类型显示转出/转入账户并保存为转账流水', async () => {
    const { db, wechat, credit } = await setup();
    const entry = createPendingEntry(db, { ...base, type: 'transfer', amount: 50000, merchant: '信用卡还款' });
    mockParams = { id: entry.id };
    await render(<DbProvider db={db}><PendingEditScreen /></DbProvider>);
    expect(screen.getByText('转出账户')).toBeTruthy();
    expect(screen.getByText('转入账户')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('转入账户：信用卡'));
    await fireEvent.press(screen.getByLabelText('确认并保存'));
    const txs = listTransactionsByRange(db, '2026-12-25T00:00:00', '2026-12-26T00:00:00');
    expect(txs[0]).toMatchObject({ type: 'transfer', amount: 50000, accountId: wechat.id, toAccountId: credit.id, categoryId: null });
  });

  it('转出与转入账户相同时提示错误且不关闭', async () => {
    const { db } = await setup();
    const entry = createPendingEntry(db, { ...base, type: 'transfer', amount: 50000, merchant: '信用卡还款' });
    mockParams = { id: entry.id };
    await render(<DbProvider db={db}><PendingEditScreen /></DbProvider>);
    await fireEvent.press(screen.getByLabelText('转出账户：信用卡'));
    await fireEvent.press(screen.getByLabelText('转入账户：信用卡'));
    await fireEvent.press(screen.getByLabelText('确认并保存'));
    expect(screen.getByText('转出和转入账户不能相同')).toBeTruthy();
    expect(mockBack).not.toHaveBeenCalled();
    expect(getPendingEntry(db, entry.id)?.status).toBe('pending');
  });

  it('转账缺少可用转入账户时提示；确认失败不关闭', async () => {
    const { db } = await createTestDb();
    createAccount(db, { name: '微信零钱', type: 'wechat', initialBalance: 0 });
    const entry = createPendingEntry(db, { ...base, type: 'transfer', amount: 50000, merchant: '信用卡还款' });
    mockParams = { id: entry.id };
    await render(<DbProvider db={db}><PendingEditScreen /></DbProvider>);
    await fireEvent.press(screen.getByLabelText('确认并保存'));
    expect(screen.getByText('请选择转出和转入账户')).toBeTruthy();
    expect(mockBack).not.toHaveBeenCalled();
    expect(getPendingEntry(db, entry.id)?.status).toBe('pending');
  });

  it('记录不存在或已处理时显示提示并可返回', async () => {
    const { db } = await setup();
    mockParams = { id: 'missing' };
    await render(<DbProvider db={db}><PendingEditScreen /></DbProvider>);
    expect(screen.getByText('记录不存在或已处理')).toBeTruthy();
    await fireEvent.press(screen.getByText('返回'));
    expect(mockBack).toHaveBeenCalledTimes(1);
  });
});
```

- [ ] **Step 4: 运行确认失败**

Run: `npx jest __tests__/pending-screen.test.tsx __tests__/pending-edit.test.tsx`
Expected: FAIL，模块不存在

- [ ] **Step 5: 实现 src/app/pending.tsx**

```tsx
import { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { EmptyState } from '@/components/EmptyState';
import { useDb } from '@/db/DbProvider';
import { listPendingEntries } from '@/db/repositories/pendingEntries';
import type { AppDb, PendingEntry } from '@/db/types';
import { confirmPendingEntries, confirmPendingEntry, ignorePendingEntry } from '@/features/auto-entry/actions';
import { formatPendingTime, pendingTypeLabel, sourceLabel } from '@/features/auto-entry/labels';
import { errorMessage } from '@/lib/errors';
import { formatYuan } from '@/lib/money';
import { useTapGuard } from '@/lib/useTapGuard';
import { useLedgerStore } from '@/stores/ledger';
import { colors, radius, spacing } from '@/theme/tokens';

export interface PendingView {
  items: PendingEntry[];
}

/** 待确认列表读取。revision 必须被函数体真实读取，供 React Compiler 推导缓存依赖。 */
export function loadPendingView(db: AppDb, revision: number): PendingView {
  if (revision < 0) return { items: [] };
  return { items: listPendingEntries(db, 'pending') };
}

function amountColor(type: PendingEntry['type']): string {
  if (type === 'expense') return colors.expense;
  if (type === 'income') return colors.income;
  return colors.transfer;
}

function amountText(entry: PendingEntry): string {
  const yuan = formatYuan(entry.amount);
  if (entry.type === 'expense') return `-${yuan}`;
  if (entry.type === 'income') return `+${yuan}`;
  return yuan;
}

function titleOf(entry: PendingEntry): string {
  return entry.merchant?.trim() || '未知商户';
}

export default function PendingScreen() {
  const db = useDb();
  const router = useRouter();
  const allowTap = useTapGuard();
  const revision = useLedgerStore((s) => s.revision);
  const bumpRevision = useLedgerStore((s) => s.bumpRevision);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  useFocusEffect(useCallback(() => { bumpRevision(); }, [bumpRevision]));
  const { items } = useMemo(() => loadPendingView(db, revision), [db, revision]);

  const onConfirm = (id: string) => {
    try {
      confirmPendingEntry(db, id);
      setError('');
      setMessage('');
      bumpRevision();
    } catch (e) {
      setMessage('');
      setError(errorMessage(e));
    }
  };

  const onIgnore = (id: string) => {
    try {
      ignorePendingEntry(db, id);
      setError('');
      setMessage('');
      bumpRevision();
    } catch (e) {
      setMessage('');
      setError(errorMessage(e));
    }
  };

  const onConfirmAll = () => {
    try {
      const result = confirmPendingEntries(db);
      setError('');
      setMessage(result.failed > 0 ? `已确认 ${result.confirmed} 笔，${result.failed} 笔需手动处理` : `已确认 ${result.confirmed} 笔`);
      bumpRevision();
    } catch (e) {
      setMessage('');
      setError(errorMessage(e));
    }
  };

  const onEdit = (entry: PendingEntry) => {
    const key = `/pending-edit:${entry.id}`;
    if (allowTap(key)) router.navigate({ pathname: '/pending-edit', params: { id: entry.id } });
  };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {message ? <Text style={styles.message}>{message}</Text> : null}
      {items.length === 0 ? (
        <EmptyState icon="📥" title="没有待确认的账单" hint="自动捕获的新商户会先出现在这里" />
      ) : (
        <>
          <View style={styles.toolbar}>
            <Text style={styles.count}>共 {items.length} 笔待确认</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="全部确认" style={styles.confirmAllBtn} onPress={onConfirmAll}>
              <Text style={styles.confirmAllText}>全部确认</Text>
            </Pressable>
          </View>
          {items.map((entry) => {
            const title = titleOf(entry);
            return (
              <View key={entry.id} style={styles.card}>
                <View style={styles.cardHeader}>
                  <Text style={styles.title} numberOfLines={1}>{title}</Text>
                  <Text style={[styles.amount, { color: amountColor(entry.type) }]}>{amountText(entry)}</Text>
                </View>
                <Text style={styles.sub}>
                  {sourceLabel(entry.source)} · {pendingTypeLabel(entry.type)} · {formatPendingTime(entry.occurredAt)}
                </Text>
                <View style={styles.actions}>
                  <Pressable accessibilityRole="button" accessibilityLabel={`忽略 ${title}`} style={[styles.actionBtn, styles.actionGhost]} onPress={() => onIgnore(entry.id)}>
                    <Text style={styles.actionGhostText}>忽略</Text>
                  </Pressable>
                  <Pressable accessibilityRole="button" accessibilityLabel={`修改 ${title}`} style={[styles.actionBtn, styles.actionGhost]} onPress={() => onEdit(entry)}>
                    <Text style={styles.actionGhostText}>修改</Text>
                  </Pressable>
                  <Pressable accessibilityRole="button" accessibilityLabel={`确认 ${title}`} style={[styles.actionBtn, styles.actionPrimary]} onPress={() => onConfirm(entry.id)}>
                    <Text style={styles.actionPrimaryText}>确认</Text>
                  </Pressable>
                </View>
              </View>
            );
          })}
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xl },
  error: { fontSize: 13, color: colors.danger },
  message: { fontSize: 13, color: colors.primary },
  toolbar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  count: { fontSize: 13, color: colors.textSecondary },
  confirmAllBtn: { paddingHorizontal: spacing.md, paddingVertical: spacing.xs, borderRadius: radius.full, backgroundColor: colors.primary },
  confirmAllText: { fontSize: 13, fontWeight: '600', color: '#FFFFFF' },
  card: { backgroundColor: colors.card, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.sm },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  title: { flex: 1, fontSize: 16, fontWeight: '600', color: colors.text },
  amount: { fontSize: 16, fontWeight: '700', fontVariant: ['tabular-nums'] },
  sub: { fontSize: 12, color: colors.textSecondary },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm, marginTop: spacing.xs },
  actionBtn: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderRadius: radius.full },
  actionGhost: { backgroundColor: colors.bg },
  actionGhostText: { fontSize: 13, color: colors.text },
  actionPrimary: { backgroundColor: colors.primary },
  actionPrimaryText: { fontSize: 13, fontWeight: '600', color: '#FFFFFF' },
});
```

- [ ] **Step 6: 实现 src/app/pending-edit.tsx**

```tsx
import { useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { CategoryIcon } from '@/components/CategoryIcon';
import { useDb } from '@/db/DbProvider';
import { listAccounts } from '@/db/repositories/accounts';
import { listCategories } from '@/db/repositories/categories';
import { getPendingEntry } from '@/db/repositories/pendingEntries';
import { confirmPendingEntry } from '@/features/auto-entry/actions';
import { getPendingDefaults } from '@/features/auto-entry/defaults';
import { formatPendingTime, pendingTypeLabel, sourceLabel } from '@/features/auto-entry/labels';
import { errorMessage } from '@/lib/errors';
import { formatYuan } from '@/lib/money';
import { useLedgerStore } from '@/stores/ledger';
import { colors, radius, spacing } from '@/theme/tokens';

function first(v: string | string[] | undefined): string {
  return Array.isArray(v) ? v[0] ?? '' : v ?? '';
}

export default function PendingEditScreen() {
  const db = useDb();
  const router = useRouter();
  const bumpRevision = useLedgerStore((s) => s.bumpRevision);
  const params = useLocalSearchParams<{ id?: string }>();
  const rawId = first(params.id);
  const [pending] = useState(() => (rawId ? getPendingEntry(db, rawId) : null));
  const notFound = Boolean(rawId) && (!pending || pending.status !== 'pending');
  const defaults = useMemo(
    () => (pending ? getPendingDefaults(db, pending) : { categoryId: null, accountId: null, toAccountId: null }),
    [db, pending],
  );
  const [categoryId, setCategoryId] = useState<string | null>(defaults.categoryId);
  const [accountId, setAccountId] = useState<string | null>(defaults.accountId);
  const [toAccountId, setToAccountId] = useState<string | null>(defaults.toAccountId);
  const [error, setError] = useState('');
  const savedRef = useRef(false);

  if (notFound || !pending) {
    return (
      <View style={styles.center}>
        <Stack.Screen options={{ title: '确认账单' }} />
        <Text style={styles.notFound}>记录不存在或已处理</Text>
        <Pressable accessibilityRole="button" style={styles.saveBtn} onPress={() => router.back()}>
          <Text style={styles.saveText}>返回</Text>
        </Pressable>
      </View>
    );
  }

  const accounts = listAccounts(db);
  const isTransfer = pending.type === 'transfer';
  const categoryKind: 'expense' | 'income' = pending.type === 'income' ? 'income' : 'expense';
  const categories = isTransfer ? [] : listCategories(db, categoryKind).filter((c) => !c.archived);

  const onSave = () => {
    if (savedRef.current) return;
    if (isTransfer) {
      if (!accountId || !toAccountId) {
        setError('请选择转出和转入账户');
        return;
      }
      if (accountId === toAccountId) {
        setError('转出和转入账户不能相同');
        return;
      }
    } else {
      if (!categoryId) {
        setError('请选择分类');
        return;
      }
      if (!accountId) {
        setError('请选择账户');
        return;
      }
    }
    savedRef.current = true;
    try {
      confirmPendingEntry(db, pending.id, {
        categoryId: isTransfer ? null : categoryId,
        accountId,
        toAccountId: isTransfer ? toAccountId : null,
      });
      bumpRevision();
      router.back();
    } catch (e) {
      savedRef.current = false;
      setError(errorMessage(e));
    }
  };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <View style={styles.card}>
        <View style={styles.summaryRow}>
          <Text style={styles.merchant} numberOfLines={1}>{pending.merchant?.trim() || '未知商户'}</Text>
          <Text style={styles.amount}>{formatYuan(pending.amount)}</Text>
        </View>
        <Text style={styles.sub}>
          {sourceLabel(pending.source)} · {pendingTypeLabel(pending.type)} · {formatPendingTime(pending.occurredAt)}
        </Text>
      </View>

      {isTransfer ? (
        <>
          <Text style={styles.label}>转出账户</Text>
          <View style={styles.chipWrap}>
            {accounts.map((a) => {
              const active = a.id === accountId;
              return (
                <Pressable key={a.id} accessibilityRole="button" accessibilityLabel={`转出账户：${a.name}`} accessibilityState={{ selected: active }} style={[styles.chip, active && styles.chipActive]} onPress={() => { setAccountId(a.id); setError(''); }}>
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>{a.name}</Text>
                </Pressable>
              );
            })}
          </View>
          <Text style={styles.label}>转入账户</Text>
          <View style={styles.chipWrap}>
            {accounts.map((a) => {
              const active = a.id === toAccountId;
              return (
                <Pressable key={a.id} accessibilityRole="button" accessibilityLabel={`转入账户：${a.name}`} accessibilityState={{ selected: active }} style={[styles.chip, active && styles.chipActive]} onPress={() => { setToAccountId(a.id); setError(''); }}>
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>{a.name}</Text>
                </Pressable>
              );
            })}
          </View>
        </>
      ) : (
        <>
          <Text style={styles.label}>分类</Text>
          <View style={styles.chipWrap}>
            {categories.map((c) => {
              const active = c.id === categoryId;
              return (
                <Pressable key={c.id} accessibilityRole="button" accessibilityLabel={`分类：${c.name}`} accessibilityState={{ selected: active }} style={[styles.chip, active && styles.chipActive]} onPress={() => { setCategoryId(c.id); setError(''); }}>
                  <CategoryIcon icon={c.icon} color={c.color} size={22} />
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>{c.name}</Text>
                </Pressable>
              );
            })}
          </View>
          <Text style={styles.label}>账户</Text>
          <View style={styles.chipWrap}>
            {accounts.map((a) => {
              const active = a.id === accountId;
              return (
                <Pressable key={a.id} accessibilityRole="button" accessibilityLabel={`账户：${a.name}`} accessibilityState={{ selected: active }} style={[styles.chip, active && styles.chipActive]} onPress={() => { setAccountId(a.id); setError(''); }}>
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>{a.name}</Text>
                </Pressable>
              );
            })}
          </View>
        </>
      )}

      {error ? <Text style={styles.error}>{error}</Text> : null}
      <Pressable accessibilityRole="button" accessibilityLabel="确认并保存" style={styles.saveBtn} onPress={onSave}>
        <Text style={styles.saveText}>确认并保存</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: spacing.lg, gap: spacing.sm },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.lg, backgroundColor: colors.bg, padding: spacing.xl },
  notFound: { fontSize: 15, color: colors.text },
  card: { backgroundColor: colors.card, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.xs, marginBottom: spacing.sm },
  summaryRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  merchant: { flex: 1, fontSize: 17, fontWeight: '600', color: colors.text },
  amount: { fontSize: 17, fontWeight: '700', color: colors.text, fontVariant: ['tabular-nums'] },
  sub: { fontSize: 12, color: colors.textSecondary },
  label: { fontSize: 13, color: colors.textSecondary, marginTop: spacing.md },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: radius.full, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border },
  chipActive: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
  chipText: { fontSize: 13, color: colors.text },
  chipTextActive: { color: colors.primary, fontWeight: '600' },
  error: { fontSize: 12, color: colors.danger },
  saveBtn: { marginTop: spacing.lg, paddingVertical: spacing.md, paddingHorizontal: spacing.xl, borderRadius: radius.full, backgroundColor: colors.primary, alignItems: 'center' },
  saveText: { fontSize: 16, fontWeight: '600', color: '#FFFFFF' },
});
```

注意：`pending-edit.tsx` 中 `useState(() => getPendingEntry(...))` 之后调用了 `useMemo`/`useState`，再条件 return，hooks 顺序稳定。

- [ ] **Step 7: 在 src/app/_layout.tsx 注册两个模态页并更新 React Compiler 测试**

在 `Stack` 内、`budget-edit` 之后追加：

```tsx
          <Stack.Screen name="pending" options={{ presentation: 'modal', headerShown: true, title: '待确认' }} />
          <Stack.Screen name="pending-edit" options={{ presentation: 'modal', headerShown: true, title: '确认账单' }} />
```

在 `__tests__/react-compiler-refresh.test.ts` 的 `it.each` 列表末尾追加：

```ts
    ['src/app/pending.tsx', 'loadPendingView'],
```

- [ ] **Step 8: 重新生成 typed routes 并运行测试**

Run:
```bash
export PATH="/d/node:$PATH"
cd /d/jishib
CI=1 timeout 30 npx expo start --port 8099 || true
npx jest __tests__/pending-screen.test.tsx __tests__/pending-edit.test.tsx __tests__/react-compiler-refresh.test.ts && npm run typecheck
```
Expected: 3 个测试文件 PASS，typecheck 0（若 `.expo/types/router.d.ts` 还没有 `/pending`、`/pending-edit`，多等几秒或重跑一次生成命令）

```bash
git add -A && git commit -m "feat: 添加待确认列表页与确认编辑页"
```

---

### Task 12: 自动记账状态页、规则管理页与规则编辑页

**Files:**
- Create: `src/app/auto-entry.tsx`、`src/app/auto-rules.tsx`、`src/app/auto-rule-edit.tsx`
- Modify: `src/app/_layout.tsx`（注册 `auto-entry`、`auto-rules`、`auto-rule-edit` 三个模态页）
- Modify: `__tests__/react-compiler-refresh.test.ts`（it.each 追加 `['src/app/auto-entry.tsx', 'loadAutoEntryView']`、`['src/app/auto-rules.tsx', 'loadAutoRulesView']`）
- Create: `__tests__/auto-entry-screen.test.tsx`、`__tests__/auto-rules.test.tsx`、`__tests__/auto-rule-edit.test.tsx`

**Interfaces:**
- Produces `auto-entry.tsx`：
  - `loadAutoEntryView(db: AppDb, revision: number): { enabled: boolean; pendingCount: number }`（enabled = `getSetting(db, 'auto_entry_channel_notification') !== '0'`；`revision < 0` 返回 `{ enabled: true, pendingCount: 0 }`）
  - 聚焦时 `bumpRevision()` + `readAutoEntryStatus()`；状态文案：`status.supported === false` → `当前环境不支持通知监听`；否则 `status.enabled ? '已开启' : '未开启'`；仅 `supported && !enabled` 时显示按钮 a11y `去开启`（调用 `openNotificationListenerSettings()`，返回 false 时回退 `Linking.openSettings()`）
  - Switch a11y `通知监听捕获开关`，写入设置 `auto_entry_channel_notification`（`'1'`/`'0'`），失败显示错误并保留原值；设置按钮外先算 `const value = next ? '1' : '0';` 再进 try（React Compiler 限制）
  - 入口行 a11y `待确认`（文案 `待确认` 或 `待确认（N）`）→ `/pending`；a11y `规则管理` → `/auto-rules`
- Produces `auto-rules.tsx`：`loadAutoRulesView(db, revision): { items: AutoRuleListItem[] }`，`AutoRuleListItem { rule; categoryName; accountName }`；行 a11y `规则 ${matchValue}`，副标题 `${sourceLabel} · ${ignore ? '直接忽略' : `${categoryName ?? '默认分类'} · ${accountName ?? '默认账户'}`} · 命中 ${hitCount} 次`；空态标题 `还没有规则`；点击 → `/auto-rule-edit?id=`
- Produces `auto-rule-edit.tsx`：标题 `编辑规则`；摘要显示匹配内容、来源与命中次数；Switch a11y `忽略该商户`；非忽略时显示 支出/收入 `SegmentedControl`（切换类型且当前分类类型不匹配时清空 categoryId）、分类 chips a11y `规则分类：${name}`、账户 chips（`规则账户：默认` + `规则账户：${name}`）；保存 a11y `保存规则`：非忽略且未选分类 → 错误 `请选择分类`；成功 `updateAutoImportRule(db, id, { categoryId, accountId, ignore })` + `bumpRevision()` + `router.back()`；删除 a11y `删除规则`：`Alert.alert('删除规则？', '删除后该商户会重新进入待确认', [取消, 删除])` → `deleteAutoImportRule` + `bumpRevision()` + back；规则不存在显示 `规则不存在` + `返回`

- [ ] **Step 1: 写自动记账页测试**

创建 `__tests__/auto-entry-screen.test.tsx`：

```tsx
import { Linking } from 'react-native';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { DbProvider } from '../src/db/DbProvider';
import AutoEntryScreen from '../src/app/auto-entry';
import { createPendingEntry } from '../src/db/repositories/pendingEntries';
import { getSetting, setSetting } from '../src/db/repositories/settings';
import * as settingsRepo from '../src/db/repositories/settings';
import * as autoEntryLib from '../src/lib/auto-entry';
import { useLedgerStore } from '../src/stores/ledger';
import { createTestDb } from './helpers/testDb';

const mockNavigate = jest.fn();

jest.mock('expo-router', () => {
  const React = require('react');
  return {
    useRouter: () => ({ push: jest.fn(), navigate: mockNavigate, back: jest.fn() }),
    useFocusEffect: (effect: () => void | (() => void)) => { React.useEffect(effect, [effect]); },
  };
});
jest.mock('../src/lib/auto-entry', () => ({
  readAutoEntryStatus: jest.fn(),
  openNotificationListenerSettings: jest.fn(),
}));

const mockReadStatus = autoEntryLib.readAutoEntryStatus as jest.Mock;
const mockOpen = autoEntryLib.openNotificationListenerSettings as jest.Mock;

describe('自动记账页', () => {
  beforeEach(() => {
    mockNavigate.mockClear();
    useLedgerStore.setState({ revision: 0 });
    mockReadStatus.mockReset().mockReturnValue({ loaded: true, supported: true, enabled: true });
    mockOpen.mockReset().mockReturnValue(true);
  });

  it('已开启时显示「已开启」，展示待确认数量并可跳转待确认与规则管理', async () => {
    const { db } = await createTestDb();
    createPendingEntry(db, { source: 'wechat', channel: 'notification', type: 'expense', amount: 100, merchant: 'A', occurredAt: '2026-12-25T12:00:00', externalId: null, categoryHint: null });
    createPendingEntry(db, { source: 'alipay', channel: 'notification', type: 'expense', amount: 200, merchant: 'B', occurredAt: '2026-12-25T12:00:00', externalId: null, categoryHint: null });
    await render(<DbProvider db={db}><AutoEntryScreen /></DbProvider>);
    expect(screen.getByText('已开启')).toBeTruthy();
    expect(screen.queryByLabelText('去开启')).toBeNull();
    expect(screen.getByText('待确认（2）')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('待确认'));
    expect(mockNavigate).toHaveBeenCalledWith('/pending');
    await fireEvent.press(screen.getByLabelText('规则管理'));
    expect(mockNavigate).toHaveBeenCalledWith('/auto-rules');
  });

  it('未开启时显示「未开启」并可跳转系统通知使用权设置', async () => {
    const { db } = await createTestDb();
    mockReadStatus.mockReturnValue({ loaded: true, supported: true, enabled: false });
    const openSpy = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined as never);
    await render(<DbProvider db={db}><AutoEntryScreen /></DbProvider>);
    expect(screen.getByText('未开启')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('去开启'));
    expect(mockOpen).toHaveBeenCalledTimes(1);
    expect(openSpy).not.toHaveBeenCalled();
    openSpy.mockRestore();
  });

  it('原生打不开设置页时回退到应用设置', async () => {
    const { db } = await createTestDb();
    mockReadStatus.mockReturnValue({ loaded: true, supported: true, enabled: false });
    mockOpen.mockReturnValue(false);
    const openSpy = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined as never);
    await render(<DbProvider db={db}><AutoEntryScreen /></DbProvider>);
    await fireEvent.press(screen.getByLabelText('去开启'));
    await waitFor(() => expect(openSpy).toHaveBeenCalledTimes(1));
    openSpy.mockRestore();
  });

  it('不支持通知监听时显示提示且不显示去开启', async () => {
    const { db } = await createTestDb();
    mockReadStatus.mockReturnValue({ loaded: false, supported: false, enabled: false });
    await render(<DbProvider db={db}><AutoEntryScreen /></DbProvider>);
    expect(screen.getByText('当前环境不支持通知监听')).toBeTruthy();
    expect(screen.queryByLabelText('去开启')).toBeNull();
  });

  it('切换通知监听捕获开关写入设置，失败时显示错误并保留原值', async () => {
    const { db } = await createTestDb();
    await render(<DbProvider db={db}><AutoEntryScreen /></DbProvider>);
    await fireEvent(screen.getByLabelText('通知监听捕获开关'), 'valueChange', false);
    expect(getSetting(db, 'auto_entry_channel_notification')).toBe('0');

    const spy = jest.spyOn(settingsRepo, 'setSetting').mockImplementation(() => { throw new Error('写入失败'); });
    await fireEvent(screen.getByLabelText('通知监听捕获开关'), 'valueChange', true);
    expect(screen.getByText('写入失败')).toBeTruthy();
    expect(getSetting(db, 'auto_entry_channel_notification')).toBe('0');
    spy.mockRestore();

    await fireEvent(screen.getByLabelText('通知监听捕获开关'), 'valueChange', true);
    expect(getSetting(db, 'auto_entry_channel_notification')).toBe('1');
    expect(screen.queryByText('写入失败')).toBeNull();
    setSetting(db, 'auto_entry_channel_notification', '1');
  });
});
```

- [ ] **Step 2: 写规则管理页与规则编辑页测试**

创建 `__tests__/auto-rules.test.tsx`：

```tsx
import { fireEvent, render, screen } from '@testing-library/react-native';
import { DbProvider } from '../src/db/DbProvider';
import AutoRulesScreen from '../src/app/auto-rules';
import { createAccount } from '../src/db/repositories/accounts';
import { createCategory } from '../src/db/repositories/categories';
import { upsertAutoImportRule } from '../src/db/repositories/autoImportRules';
import { useLedgerStore } from '../src/stores/ledger';
import { createTestDb } from './helpers/testDb';

const mockNavigate = jest.fn();

jest.mock('expo-router', () => {
  const React = require('react');
  return {
    useRouter: () => ({ push: jest.fn(), navigate: mockNavigate, back: jest.fn() }),
    useFocusEffect: (effect: () => void | (() => void)) => { React.useEffect(effect, [effect]); },
  };
});

describe('规则管理页', () => {
  beforeEach(() => {
    mockNavigate.mockClear();
    useLedgerStore.setState({ revision: 0 });
  });

  it('没有规则时显示空态', async () => {
    const { db } = await createTestDb();
    await render(<DbProvider db={db}><AutoRulesScreen /></DbProvider>);
    expect(screen.getByText('还没有规则')).toBeTruthy();
  });

  it('展示来源、目标分类/账户、忽略标记与命中次数，点击进入编辑', async () => {
    const { db } = await createTestDb();
    const wechat = createAccount(db, { name: '微信零钱', type: 'wechat', initialBalance: 0 });
    const food = createCategory(db, { name: '餐饮', kind: 'expense' });
    const auto = upsertAutoImportRule(db, { source: 'wechat', matchType: 'merchant', matchValue: '美团', categoryId: food.id, accountId: wechat.id, ignore: false });
    upsertAutoImportRule(db, { source: 'sms', matchType: 'merchant', matchValue: '广告', categoryId: null, accountId: null, ignore: true });
    await render(<DbProvider db={db}><AutoRulesScreen /></DbProvider>);
    expect(screen.getByText('美团')).toBeTruthy();
    expect(screen.getByText('微信 · 餐饮 · 微信零钱 · 命中 1 次')).toBeTruthy();
    expect(screen.getByText('广告')).toBeTruthy();
    expect(screen.getByText('短信 · 直接忽略 · 命中 1 次')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('规则 美团'));
    expect(mockNavigate).toHaveBeenCalledWith({ pathname: '/auto-rule-edit', params: { id: auto.id } });
  });

  it('规则未指定分类/账户时显示默认兜底文案', async () => {
    const { db } = await createTestDb();
    upsertAutoImportRule(db, { source: 'wechat', matchType: 'merchant', matchValue: '张三', categoryId: null, accountId: null, ignore: false });
    await render(<DbProvider db={db}><AutoRulesScreen /></DbProvider>);
    expect(screen.getByText('微信 · 默认分类 · 默认账户 · 命中 1 次')).toBeTruthy();
  });
});
```

创建 `__tests__/auto-rule-edit.test.tsx`：

```tsx
import { Alert } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { DbProvider } from '../src/db/DbProvider';
import AutoRuleEditScreen from '../src/app/auto-rule-edit';
import { createAccount } from '../src/db/repositories/accounts';
import { createCategory } from '../src/db/repositories/categories';
import { getAutoImportRule, upsertAutoImportRule } from '../src/db/repositories/autoImportRules';
import { useLedgerStore } from '../src/stores/ledger';
import { createTestDb } from './helpers/testDb';

const mockBack = jest.fn();
let mockParams: { id?: string } = {};

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), navigate: jest.fn(), back: mockBack }),
  useLocalSearchParams: () => mockParams,
  Stack: { Screen: () => null },
}));

async function setup() {
  const { db } = await createTestDb();
  const wechat = createAccount(db, { name: '微信零钱', type: 'wechat', initialBalance: 0 });
  const alipay = createAccount(db, { name: '支付宝余额', type: 'alipay', initialBalance: 0 });
  const food = createCategory(db, { name: '餐饮', kind: 'expense' });
  const shopping = createCategory(db, { name: '购物', kind: 'expense' });
  const salary = createCategory(db, { name: '工资', kind: 'income' });
  return { db, wechat, alipay, food, shopping, salary };
}

describe('规则编辑页', () => {
  beforeEach(() => {
    mockBack.mockClear();
    mockParams = {};
    useLedgerStore.setState({ revision: 0 });
  });

  it('修改分类与账户后保存并返回', async () => {
    const { db, wechat, food, shopping, alipay } = await setup();
    const rule = upsertAutoImportRule(db, { source: 'wechat', matchType: 'merchant', matchValue: '美团', categoryId: food.id, accountId: wechat.id, ignore: false });
    mockParams = { id: rule.id };
    await render(<DbProvider db={db}><AutoRuleEditScreen /></DbProvider>);
    expect(screen.getByText('美团')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('规则分类：购物'));
    await fireEvent.press(screen.getByLabelText('规则账户：支付宝余额'));
    await fireEvent.press(screen.getByLabelText('保存规则'));
    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(getAutoImportRule(db, rule.id)).toMatchObject({ categoryId: shopping.id, accountId: alipay.id, ignore: false });
  });

  it('切换收入分类后保存使用收入分类；账户可选默认', async () => {
    const { db, food, salary } = await setup();
    const rule = upsertAutoImportRule(db, { source: 'wechat', matchType: 'merchant', matchValue: '兼职', categoryId: food.id, accountId: null, ignore: false });
    mockParams = { id: rule.id };
    await render(<DbProvider db={db}><AutoRuleEditScreen /></DbProvider>);
    await fireEvent.press(screen.getByText('收入'));
    await fireEvent.press(screen.getByLabelText('规则分类：工资'));
    await fireEvent.press(screen.getByLabelText('保存规则'));
    expect(getAutoImportRule(db, rule.id)).toMatchObject({ categoryId: salary.id, accountId: null });
  });

  it('开启忽略后保存清空分类与账户', async () => {
    const { db, wechat, food } = await setup();
    const rule = upsertAutoImportRule(db, { source: 'wechat', matchType: 'merchant', matchValue: '美团', categoryId: food.id, accountId: wechat.id, ignore: false });
    mockParams = { id: rule.id };
    await render(<DbProvider db={db}><AutoRuleEditScreen /></DbProvider>);
    await fireEvent(screen.getByLabelText('忽略该商户'), 'valueChange', true);
    await fireEvent.press(screen.getByLabelText('保存规则'));
    expect(getAutoImportRule(db, rule.id)).toMatchObject({ ignore: true, categoryId: null, accountId: null });
  });

  it('未选择分类时提示错误且不关闭', async () => {
    const { db, wechat } = await setup();
    const rule = upsertAutoImportRule(db, { source: 'wechat', matchType: 'merchant', matchValue: '美团', categoryId: null, accountId: wechat.id, ignore: false });
    mockParams = { id: rule.id };
    await render(<DbProvider db={db}><AutoRuleEditScreen /></DbProvider>);
    await fireEvent.press(screen.getByLabelText('保存规则'));
    expect(screen.getByText('请选择分类')).toBeTruthy();
    expect(mockBack).not.toHaveBeenCalled();
  });

  it('删除规则：确认后删除并返回', async () => {
    const { db, wechat, food } = await setup();
    const rule = upsertAutoImportRule(db, { source: 'wechat', matchType: 'merchant', matchValue: '美团', categoryId: food.id, accountId: wechat.id, ignore: false });
    mockParams = { id: rule.id };
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation((_title, _msg, buttons) => {
      buttons?.find((b) => b.style === 'destructive')?.onPress?.();
    });
    await render(<DbProvider db={db}><AutoRuleEditScreen /></DbProvider>);
    await fireEvent.press(screen.getByLabelText('删除规则'));
    expect(alertSpy).toHaveBeenCalled();
    expect(getAutoImportRule(db, rule.id)).toBeNull();
    expect(mockBack).toHaveBeenCalledTimes(1);
    alertSpy.mockRestore();
  });

  it('规则不存在时显示提示并可返回', async () => {
    const { db } = await setup();
    mockParams = { id: 'missing' };
    await render(<DbProvider db={db}><AutoRuleEditScreen /></DbProvider>);
    expect(screen.getByText('规则不存在')).toBeTruthy();
    await fireEvent.press(screen.getByText('返回'));
    expect(mockBack).toHaveBeenCalledTimes(1);
  });
});
```

- [ ] **Step 3: 运行确认失败**

Run: `npx jest __tests__/auto-entry-screen.test.tsx __tests__/auto-rules.test.tsx __tests__/auto-rule-edit.test.tsx`
Expected: FAIL，模块不存在

- [ ] **Step 4: 实现 src/app/auto-entry.tsx**

```tsx
import { useCallback, useMemo, useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useDb } from '@/db/DbProvider';
import { countPendingEntries } from '@/db/repositories/pendingEntries';
import { getSetting, setSetting } from '@/db/repositories/settings';
import type { AppDb } from '@/db/types';
import { openNotificationListenerSettings, readAutoEntryStatus, type AutoEntryStatus } from '@/lib/auto-entry';
import { errorMessage } from '@/lib/errors';
import { useTapGuard } from '@/lib/useTapGuard';
import { useLedgerStore } from '@/stores/ledger';
import { colors, radius, spacing } from '@/theme/tokens';

export interface AutoEntryView {
  enabled: boolean;
  pendingCount: number;
}

/** 自动记账视图读取。revision 必须被函数体真实读取，供 React Compiler 推导缓存依赖。 */
export function loadAutoEntryView(db: AppDb, revision: number): AutoEntryView {
  if (revision < 0) return { enabled: true, pendingCount: 0 };
  return {
    enabled: getSetting(db, 'auto_entry_channel_notification') !== '0',
    pendingCount: countPendingEntries(db),
  };
}

export default function AutoEntryScreen() {
  const db = useDb();
  const router = useRouter();
  const allowTap = useTapGuard();
  const revision = useLedgerStore((s) => s.revision);
  const bumpRevision = useLedgerStore((s) => s.bumpRevision);
  const [status, setStatus] = useState<AutoEntryStatus>(() => readAutoEntryStatus());
  const [settingError, setSettingError] = useState('');

  const refreshStatus = useCallback(() => { setStatus(readAutoEntryStatus()); }, []);

  useFocusEffect(useCallback(() => {
    bumpRevision();
    refreshStatus();
  }, [bumpRevision, refreshStatus]));

  const view = useMemo(() => loadAutoEntryView(db, revision), [db, revision]);

  const go = (href: Parameters<typeof router.navigate>[0], key: string) => {
    if (allowTap(key)) router.navigate(href);
  };

  const onToggle = (next: boolean) => {
    const value = next ? '1' : '0';
    try {
      setSetting(db, 'auto_entry_channel_notification', value);
      setSettingError('');
      bumpRevision();
    } catch (e) {
      setSettingError(errorMessage(e, '保存失败，请重试'));
    }
  };

  const onOpenSettings = () => {
    const opened = openNotificationListenerSettings();
    if (!opened) {
      Promise.resolve(Linking.openSettings()).catch(() => {});
    }
  };

  const statusText = !status.supported ? '当前环境不支持通知监听' : status.enabled ? '已开启' : '未开启';

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <View style={styles.card}>
        <Text style={styles.cardTitle}>通知监听</Text>
        <View style={styles.row}>
          <Text style={styles.label}>通知使用权</Text>
          <Text style={[styles.value, status.enabled ? styles.valueOk : styles.valueOff]}>{statusText}</Text>
        </View>
        {status.supported && !status.enabled ? (
          <Pressable accessibilityRole="button" accessibilityLabel="去开启" style={styles.primaryBtn} onPress={onOpenSettings}>
            <Text style={styles.primaryText}>去开启通知使用权</Text>
          </Pressable>
        ) : null}
        <View style={styles.row}>
          <Text style={styles.label}>通知监听捕获</Text>
          <Switch accessibilityLabel="通知监听捕获开关" value={view.enabled} onValueChange={onToggle} />
        </View>
        {settingError ? <Text style={styles.error}>{settingError}</Text> : null}
        <Text style={styles.hint}>开启后自动识别微信支付、支付宝与银行 App 的付款通知；解析与去重只在本机完成，不保存通知原文。</Text>
      </View>

      <View style={styles.card}>
        <Pressable accessibilityRole="button" accessibilityLabel="待确认" android_ripple={{ color: colors.border }} style={styles.linkRow} onPress={() => go('/pending', '/pending')}>
          <Text style={styles.label}>{`待确认${view.pendingCount > 0 ? `（${view.pendingCount}）` : ''}`}</Text>
          <Text style={styles.chevron}>›</Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="规则管理" android_ripple={{ color: colors.border }} style={styles.linkRow} onPress={() => go('/auto-rules', '/auto-rules')}>
          <Text style={styles.label}>规则管理</Text>
          <Text style={styles.chevron}>›</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: spacing.lg, gap: spacing.md },
  card: { backgroundColor: colors.card, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.md },
  cardTitle: { fontSize: 16, fontWeight: '600', color: colors.text },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  linkRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: spacing.xs },
  label: { fontSize: 15, color: colors.text },
  value: { fontSize: 14, fontWeight: '600' },
  valueOk: { color: colors.income },
  valueOff: { color: colors.warning },
  primaryBtn: { paddingVertical: spacing.md, borderRadius: radius.full, backgroundColor: colors.primary, alignItems: 'center' },
  primaryText: { fontSize: 14, fontWeight: '600', color: '#FFFFFF' },
  hint: { fontSize: 12, color: colors.textSecondary },
  error: { fontSize: 12, color: colors.danger },
  chevron: { fontSize: 20, color: colors.textSecondary },
});
```

- [ ] **Step 5: 实现 src/app/auto-rules.tsx**

```tsx
import { useCallback, useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { EmptyState } from '@/components/EmptyState';
import { useDb } from '@/db/DbProvider';
import { listAccounts } from '@/db/repositories/accounts';
import { listAutoImportRules } from '@/db/repositories/autoImportRules';
import { listCategories } from '@/db/repositories/categories';
import type { AppDb, AutoImportRule } from '@/db/types';
import { sourceLabel } from '@/features/auto-entry/labels';
import { useTapGuard } from '@/lib/useTapGuard';
import { useLedgerStore } from '@/stores/ledger';
import { colors, radius, spacing } from '@/theme/tokens';

export interface AutoRuleListItem {
  rule: AutoImportRule;
  categoryName: string | null;
  accountName: string | null;
}

export interface AutoRulesView {
  items: AutoRuleListItem[];
}

/** 规则列表读取。revision 必须被函数体真实读取，供 React Compiler 推导缓存依赖。 */
export function loadAutoRulesView(db: AppDb, revision: number): AutoRulesView {
  if (revision < 0) return { items: [] };
  const categories = listCategories(db);
  const accounts = listAccounts(db, { includeArchived: true });
  const items = listAutoImportRules(db).map((rule) => ({
    rule,
    categoryName: rule.categoryId ? categories.find((c) => c.id === rule.categoryId)?.name ?? null : null,
    accountName: rule.accountId ? accounts.find((a) => a.id === rule.accountId)?.name ?? null : null,
  }));
  return { items };
}

function ruleSummary(item: AutoRuleListItem): string {
  if (item.rule.ignore) return '直接忽略';
  const category = item.categoryName ?? '默认分类';
  const account = item.accountName ?? '默认账户';
  return `${category} · ${account}`;
}

export default function AutoRulesScreen() {
  const db = useDb();
  const router = useRouter();
  const allowTap = useTapGuard();
  const revision = useLedgerStore((s) => s.revision);
  const bumpRevision = useLedgerStore((s) => s.bumpRevision);

  useFocusEffect(useCallback(() => { bumpRevision(); }, [bumpRevision]));
  const { items } = useMemo(() => loadAutoRulesView(db, revision), [db, revision]);

  if (items.length === 0) {
    return (
      <View style={styles.emptyWrap}>
        <EmptyState icon="🧠" title="还没有规则" hint="在待确认里确认或忽略一笔后会自动生成规则" />
      </View>
    );
  }

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      {items.map((item) => (
        <Pressable
          key={item.rule.id}
          accessibilityRole="button"
          accessibilityLabel={`规则 ${item.rule.matchValue}`}
          android_ripple={{ color: colors.border }}
          style={styles.card}
          onPress={() => { const key = `/auto-rule-edit:${item.rule.id}`; if (allowTap(key)) router.navigate({ pathname: '/auto-rule-edit', params: { id: item.rule.id } }); }}
        >
          <View style={styles.mid}>
            <Text style={styles.title} numberOfLines={1}>{item.rule.matchValue}</Text>
            <Text style={styles.sub} numberOfLines={1}>{sourceLabel(item.rule.source)} · {ruleSummary(item)} · 命中 {item.rule.hitCount} 次</Text>
          </View>
          <Text style={styles.chevron}>›</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  emptyWrap: { flex: 1, backgroundColor: colors.bg, justifyContent: 'center' },
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xl },
  card: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: colors.card, borderRadius: radius.lg, padding: spacing.lg },
  mid: { flex: 1, gap: 2 },
  title: { fontSize: 15, fontWeight: '600', color: colors.text },
  sub: { fontSize: 12, color: colors.textSecondary },
  chevron: { fontSize: 20, color: colors.textSecondary },
});
```

- [ ] **Step 6: 实现 src/app/auto-rule-edit.tsx**

```tsx
import { useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { CategoryIcon } from '@/components/CategoryIcon';
import { SegmentedControl } from '@/components/SegmentedControl';
import { useDb } from '@/db/DbProvider';
import { listAccounts } from '@/db/repositories/accounts';
import { deleteAutoImportRule, getAutoImportRule, updateAutoImportRule } from '@/db/repositories/autoImportRules';
import { getCategory, listCategories } from '@/db/repositories/categories';
import { sourceLabel } from '@/features/auto-entry/labels';
import { errorMessage } from '@/lib/errors';
import { useLedgerStore } from '@/stores/ledger';
import { colors, radius, spacing } from '@/theme/tokens';

type RuleKind = 'expense' | 'income';

const KIND_OPTIONS: { value: RuleKind; label: string }[] = [
  { value: 'expense', label: '支出' },
  { value: 'income', label: '收入' },
];

function first(v: string | string[] | undefined): string {
  return Array.isArray(v) ? v[0] ?? '' : v ?? '';
}

export default function AutoRuleEditScreen() {
  const db = useDb();
  const router = useRouter();
  const bumpRevision = useLedgerStore((s) => s.bumpRevision);
  const params = useLocalSearchParams<{ id?: string }>();
  const rawId = first(params.id);
  const [rule] = useState(() => (rawId ? getAutoImportRule(db, rawId) : null));
  const notFound = Boolean(rawId) && !rule;
  const [ignore, setIgnore] = useState(rule?.ignore ?? false);
  const [kind, setKind] = useState<RuleKind>(() => {
    if (rule?.categoryId) {
      const category = getCategory(db, rule.categoryId);
      if (category) return category.kind;
    }
    return 'expense';
  });
  const [categoryId, setCategoryId] = useState<string | null>(rule?.categoryId ?? null);
  const [accountId, setAccountId] = useState<string | null>(rule?.accountId ?? null);
  const [error, setError] = useState('');
  const savedRef = useRef(false);
  const deletedRef = useRef(false);

  if (notFound || !rule) {
    return (
      <View style={styles.center}>
        <Stack.Screen options={{ title: '编辑规则' }} />
        <Text style={styles.notFound}>规则不存在</Text>
        <Pressable accessibilityRole="button" style={styles.saveBtn} onPress={() => router.back()}>
          <Text style={styles.saveText}>返回</Text>
        </Pressable>
      </View>
    );
  }

  const accounts = listAccounts(db);
  const categories = listCategories(db, kind).filter((c) => !c.archived);

  const onChangeKind = (next: RuleKind) => {
    setKind(next);
    const current = categoryId ? getCategory(db, categoryId) : null;
    if (!current || current.kind !== next) setCategoryId(null);
    setError('');
  };

  const onSave = () => {
    if (savedRef.current) return;
    if (!ignore && !categoryId) {
      setError('请选择分类');
      return;
    }
    savedRef.current = true;
    try {
      updateAutoImportRule(db, rule.id, {
        categoryId: ignore ? null : categoryId,
        accountId: ignore ? null : accountId,
        ignore,
      });
      bumpRevision();
      router.back();
    } catch (e) {
      savedRef.current = false;
      setError(errorMessage(e));
    }
  };

  const onDelete = () => {
    if (deletedRef.current) return;
    Alert.alert('删除规则？', '删除后该商户会重新进入待确认', [
      { text: '取消', style: 'cancel' },
      {
        text: '删除',
        style: 'destructive',
        onPress: () => {
          if (deletedRef.current) return;
          deletedRef.current = true;
          try {
            deleteAutoImportRule(db, rule.id);
            bumpRevision();
            router.back();
          } catch (e) {
            deletedRef.current = false;
            Alert.alert('删除失败', errorMessage(e));
          }
        },
      },
    ]);
  };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Stack.Screen options={{ title: '编辑规则' }} />
      <View style={styles.card}>
        <Text style={styles.matchValue} numberOfLines={1}>{rule.matchValue}</Text>
        <Text style={styles.sub}>来源：{sourceLabel(rule.source)} · 命中 {rule.hitCount} 次</Text>
      </View>

      <View style={styles.switchRow}>
        <Text style={styles.label}>忽略该商户</Text>
        <Switch accessibilityLabel="忽略该商户" value={ignore} onValueChange={(next) => { setIgnore(next); setError(''); }} />
      </View>

      {ignore ? (
        <Text style={styles.hint}>开启后，该商户的同类通知将直接被忽略，不再进入待确认。</Text>
      ) : (
        <>
          <Text style={styles.label}>分类类型</Text>
          <SegmentedControl options={KIND_OPTIONS} value={kind} onChange={onChangeKind} />
          <Text style={styles.label}>分类</Text>
          <View style={styles.chipWrap}>
            {categories.map((c) => {
              const active = c.id === categoryId;
              return (
                <Pressable key={c.id} accessibilityRole="button" accessibilityLabel={`规则分类：${c.name}`} accessibilityState={{ selected: active }} style={[styles.chip, active && styles.chipActive]} onPress={() => { setCategoryId(c.id); setError(''); }}>
                  <CategoryIcon icon={c.icon} color={c.color} size={22} />
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>{c.name}</Text>
                </Pressable>
              );
            })}
          </View>
          <Text style={styles.label}>账户（可不选，使用来源默认账户）</Text>
          <View style={styles.chipWrap}>
            <Pressable accessibilityRole="button" accessibilityLabel="规则账户：默认" accessibilityState={{ selected: accountId === null }} style={[styles.chip, accountId === null && styles.chipActive]} onPress={() => { setAccountId(null); setError(''); }}>
              <Text style={[styles.chipText, accountId === null && styles.chipTextActive]}>默认账户</Text>
            </Pressable>
            {accounts.map((a) => {
              const active = a.id === accountId;
              return (
                <Pressable key={a.id} accessibilityRole="button" accessibilityLabel={`规则账户：${a.name}`} accessibilityState={{ selected: active }} style={[styles.chip, active && styles.chipActive]} onPress={() => { setAccountId(a.id); setError(''); }}>
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>{a.name}</Text>
                </Pressable>
              );
            })}
          </View>
        </>
      )}

      {error ? <Text style={styles.error}>{error}</Text> : null}
      <Pressable accessibilityRole="button" accessibilityLabel="保存规则" style={styles.saveBtn} onPress={onSave}>
        <Text style={styles.saveText}>保存</Text>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="删除规则" style={styles.deleteBtn} onPress={onDelete}>
        <Text style={styles.deleteText}>删除规则</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: spacing.lg, gap: spacing.sm, paddingBottom: spacing.xl },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.lg, backgroundColor: colors.bg, padding: spacing.xl },
  notFound: { fontSize: 15, color: colors.text },
  card: { backgroundColor: colors.card, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.xs },
  matchValue: { fontSize: 17, fontWeight: '600', color: colors.text },
  sub: { fontSize: 12, color: colors.textSecondary },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: spacing.xs },
  label: { fontSize: 13, color: colors.textSecondary, marginTop: spacing.md },
  hint: { fontSize: 12, color: colors.textSecondary },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: radius.full, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border },
  chipActive: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
  chipText: { fontSize: 13, color: colors.text },
  chipTextActive: { color: colors.primary, fontWeight: '600' },
  error: { fontSize: 12, color: colors.danger },
  saveBtn: { marginTop: spacing.lg, paddingVertical: spacing.md, paddingHorizontal: spacing.xl, borderRadius: radius.full, backgroundColor: colors.primary, alignItems: 'center' },
  saveText: { fontSize: 16, fontWeight: '600', color: '#FFFFFF' },
  deleteBtn: { marginTop: spacing.md, paddingVertical: spacing.md, alignItems: 'center' },
  deleteText: { fontSize: 14, color: colors.danger },
});
```

- [ ] **Step 7: 在 src/app/_layout.tsx 注册三个模态页并更新 React Compiler 测试**

在 `pending-edit` 之后追加：

```tsx
          <Stack.Screen name="auto-entry" options={{ presentation: 'modal', headerShown: true, title: '自动记账' }} />
          <Stack.Screen name="auto-rules" options={{ presentation: 'modal', headerShown: true, title: '规则管理' }} />
          <Stack.Screen name="auto-rule-edit" options={{ presentation: 'modal', headerShown: true, title: '编辑规则' }} />
```

在 `__tests__/react-compiler-refresh.test.ts` 的 `it.each` 列表末尾追加：

```ts
    ['src/app/auto-entry.tsx', 'loadAutoEntryView'],
    ['src/app/auto-rules.tsx', 'loadAutoRulesView'],
```

- [ ] **Step 8: 重新生成 typed routes 并运行测试**

Run:
```bash
export PATH="/d/node:$PATH"
cd /d/jishib
CI=1 timeout 30 npx expo start --port 8099 || true
npx jest __tests__/auto-entry-screen.test.tsx __tests__/auto-rules.test.tsx __tests__/auto-rule-edit.test.tsx __tests__/react-compiler-refresh.test.ts && npm run typecheck
```
Expected: 4 个测试文件 PASS，typecheck 0

```bash
git add -A && git commit -m "feat: 添加自动记账状态页与规则管理页"
```

---

### Task 13: 首页待确认入口条与「我的」页入口

**Files:**
- Modify: `src/app/(tabs)/index.tsx`
- Modify: `src/app/(tabs)/mine.tsx`
- Modify: `__tests__/bill-home.test.tsx`、`__tests__/mine.test.tsx`

**Interfaces:**
- Produces：`loadMonthView(db, month, revision)` 返回值增加 `pendingCount: number`（`countPendingEntries(db)`）；空视图 `pendingCount: 0`
- UI：`pendingCount > 0` 时在汇总卡与流水列表之间显示入口条（`accessibilityLabel={`待确认 ${pendingCount} 笔`}`，文案 `${pendingCount} 笔待确认` + `去确认 ›`，红点），点击经 `useTapGuard` 跳转 `/pending`；无待确认时不渲染
- 「我的」页 ITEMS 追加：`{ icon: '🤖', label: '自动记账', href: '/auto-entry' }`、`{ icon: '🧠', label: '规则管理', href: '/auto-rules' }`

- [ ] **Step 1: 更新 bill-home 测试**

在 `__tests__/bill-home.test.tsx` 顶部：
- 新增 `const mockNavigate = jest.fn();`
- 把 `useRouter` mock 改为 `useRouter: () => ({ push: jest.fn(), navigate: mockNavigate, back: jest.fn() })`
- 在 `beforeEach` 中加 `mockNavigate.mockClear();`
- import 区新增 `import { createPendingEntry } from '../src/db/repositories/pendingEntries';`

在 `describe('账单首页', ...)` 末尾追加两个用例：

```ts
  it('有待确认时显示入口条，点击进入待确认页', async () => {
    const { db } = await createTestDb();
    createPendingEntry(db, {
      source: 'wechat', channel: 'notification', type: 'expense', amount: 1250, merchant: '美团',
      occurredAt: toLocalIso(new Date()), externalId: null, categoryHint: null,
    });
    createPendingEntry(db, {
      source: 'alipay', channel: 'notification', type: 'income', amount: 500, merchant: null,
      occurredAt: toLocalIso(new Date()), externalId: null, categoryHint: null,
    });
    await render(<DbProvider db={db}><BillHomeScreen /></DbProvider>);
    expect(screen.getByText('2 笔待确认')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('待确认 2 笔'));
    expect(mockNavigate).toHaveBeenCalledWith('/pending');
  });

  it('没有待确认时不显示入口条，已忽略的不计入', async () => {
    const { db } = await createTestDb();
    await render(<DbProvider db={db}><BillHomeScreen /></DbProvider>);
    expect(screen.queryByText(/笔待确认/)).toBeNull();
  });
```

（第二个用例可再覆写：创建一条 pending 后调用 `ignorePendingEntry(db, id)` 再渲染，确认不显示入口条。）

- [ ] **Step 2: 更新 mine 测试**

在 `__tests__/mine.test.tsx` 末尾追加：

```ts
  it('点击自动记账与规则管理分别跳转', async () => {
    await render(<MineScreen />);
    await fireEvent.press(screen.getByText('自动记账'));
    expect(mockNavigate).toHaveBeenCalledWith('/auto-entry');
    await fireEvent.press(screen.getByText('规则管理'));
    expect(mockNavigate).toHaveBeenCalledWith('/auto-rules');
  });
```

- [ ] **Step 3: 运行确认失败**

Run: `npx jest __tests__/bill-home.test.tsx __tests__/mine.test.tsx`
Expected: FAIL（入口条与入口项不存在；`loadMonthView` 无 pendingCount 不影响编译，测试失败在断言）

- [ ] **Step 4: 修改首页 index.tsx**

- import 区新增 `import { countPendingEntries } from '@/db/repositories/pendingEntries';`
- 把 `MonthView` 与 `EMPTY_MONTH_VIEW` 替换为：

```ts
interface MonthView {
  summary: { income: number; expense: number; balance: number };
  sections: Section[];
  pendingCount: number;
}

const EMPTY_MONTH_VIEW: MonthView = {
  summary: { income: 0, expense: 0, balance: 0 },
  sections: [],
  pendingCount: 0,
};
```

- `loadMonthView` 返回值改为：

```ts
  return {
    summary: getMonthSummary(db, month),
    sections: groups.map((g) => ({ ...g, data: g.items })),
    pendingCount: countPendingEntries(db),
  };
```

- 组件里 `const { summary, sections, pendingCount } = useMemo(() => loadMonthView(db, month, revision), [db, month, revision]);`
- 在 `summaryCard` 的 `</View>` 之后、`<SectionList` 之前插入：

```tsx
      {pendingCount > 0 ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`待确认 ${pendingCount} 笔`}
          android_ripple={{ color: colors.border }}
          style={styles.pendingBanner}
          onPress={() => { if (allowTap('/pending')) router.navigate('/pending'); }}
        >
          <View style={styles.pendingDot} />
          <Text style={styles.pendingText}>{pendingCount} 笔待确认</Text>
          <Text style={styles.pendingAction}>去确认 ›</Text>
        </Pressable>
      ) : null}
```

- `styles` 追加：

```ts
  pendingBanner: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginHorizontal: spacing.lg, marginBottom: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, backgroundColor: colors.card, borderRadius: radius.lg },
  pendingDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.danger },
  pendingText: { flex: 1, fontSize: 14, fontWeight: '600', color: colors.text },
  pendingAction: { fontSize: 13, fontWeight: '600', color: colors.primary },
```

- [ ] **Step 5: 修改 mine.tsx**

把 `ITEMS` 替换为：

```ts
const ITEMS = [
  { icon: '🏦', label: '账户管理', href: '/accounts' },
  { icon: '🏷️', label: '分类管理', href: '/categories' },
  { icon: '🤖', label: '自动记账', href: '/auto-entry' },
  { icon: '🧠', label: '规则管理', href: '/auto-rules' },
] as const;
```

- [ ] **Step 6: 运行测试与类型检查并提交**

Run: `npx jest __tests__/bill-home.test.tsx __tests__/mine.test.tsx && npm run typecheck`
Expected: PASS，typecheck 0

```bash
git add -A && git commit -m "feat: 首页添加待确认入口条与我的页自动记账入口"
```

---

### Task 14: 全量验证、构建与 README 验收清单

**Files:**
- Modify: `README.md`
- 验证产物（不提交）：`.git/sdd/task-14-*.log`

**Interfaces:**
- Produces：可通过全量测试、类型检查、prebuild、release 权限基线检查、Gradle debug 构建与 `expo export` 的 M3 分支
- Produces：README 的 M3 说明与真机验收清单

- [ ] **Step 1: 全量测试与类型检查**

Run:
```bash
export PATH="/d/node:$PATH"
cd /d/jishib
npm test -- --maxWorkers=2 2>&1 | tee .git/sdd/task-14-test.log
npm run typecheck 2>&1 | tee .git/sdd/task-14-typecheck.log
```
Expected: 全部测试套件通过（包含原有 46 套件与 M3 新增解析/去重/规则/流水线/动作/桥接/页面测试）；typecheck 退出码 0。若失败，修复后重跑，不要跳过。

- [ ] **Step 2: prebuild 与权限基线检查**

Run（环境变量同 Task 9）：
```bash
export PATH="/d/node:$PATH"
export ANDROID_HOME="/c/Users/Administrator/AppData/Local/Android/Sdk"
export JAVA_HOME="/c/Program Files/Eclipse Adoptium/jdk-17.0.21.10002-hotspot"
export PATH="$ANDROID_HOME/platform-tools:$PATH"
cd /d/jishib
npx expo prebuild --platform android --clean 2>&1 | tee .git/sdd/task-14-prebuild.log
npm run check:permissions 2>&1 | tee .git/sdd/task-14-permissions.log
```
Expected: prebuild 成功；`check:permissions` 输出「release 权限基线检查通过」。

- [ ] **Step 3: 确认合并后的 manifest 包含 NotificationListenerService 且 release 不申请 INTERNET**

Run:
```bash
cd /d/jishib/android
./gradlew :app:processDebugManifest --no-daemon --max-workers=2 --console=plain > ../.git/sdd/task-14-manifest.log 2>&1
grep -rn "AutoEntryNotificationListener\|BIND_NOTIFICATION_LISTENER_SERVICE" app/build/intermediates/merged_manifest/debug/processDebugMainManifest/AndroidManifest.xml 2>/dev/null || grep -rn "AutoEntryNotificationListener" app/build/intermediates/merged_manifests/debug/processDebugManifest/AndroidManifest.xml 2>/dev/null
```
Expected: 合并后的 debug manifest 中出现 `expo.modules.autoentry.AutoEntryNotificationListener` 与 `android.permission.BIND_NOTIFICATION_LISTENER_SERVICE`。若路径不同，用 `find app/build/intermediates -name AndroidManifest.xml | xargs grep -l AutoEntryNotificationListener` 查找到实际路径；记录结果即可。

- [ ] **Step 4: 构建 debug APK 并导出 JS bundle**

Run:
```bash
cd /d/jishib/android
./gradlew assembleDebug --no-daemon --max-workers=2 --console=plain 2>&1 | tee ../.git/sdd/task-14-gradle.log
ls -l app/build/outputs/apk/debug/app-debug.apk
cd /d/jishib
npx expo export --platform android --output-dir .git/sdd/export-m3 2>&1 | tee .git/sdd/task-14-export.log
```
Expected: `BUILD SUCCESSFUL`；APK 存在；export 成功。若 Gradle 因内存失败（paging file / OOM），重试一次 `--no-daemon --max-workers=2`；仍失败则记录完整日志并汇报（不要修改业务代码）。

- [ ] **Step 5: 更新 README**

在 `README.md` 的「目录约定」中追加（或更新）以下条目：

```md
- `src/features/auto-entry/` 自动记账：解析器 `parsers/`、渠道过滤 `packages.ts`、去重 `dedupe.ts`、规则匹配 `rules.ts`、默认归类 `defaults.ts`、流水线 `pipeline.ts`、确认/忽略动作 `actions.ts`、根布局监听组件 `AutoEntryListener.tsx`
- `modules/auto-entry/` 通知监听原生模块（Kotlin `NotificationListenerService`）：只转发微信/支付宝/银行 App 白名单包名的通知，内存队列有界（50 条、不落盘），通过 `onAutoEntryEvent` 事件交给 JS；不解析、不保存原文
```

并在文末追加 M3 章节：

```md
## M3 通知监听自动记账

- 入口：「我的 → 自动记账」查看通知使用权状态、开启「去开启通知使用权」、切换通知监听捕获开关，以及进入待确认与规则管理。
- 首页有待确认时顶部显示入口条；捕获通知后在页面顶部出现 2.5 秒轻提示（已自动记账 / 已捕获待确认 / 已记录退回）。
- 处理流程：渠道过滤 → 解析（微信、支付宝、银行 App 通知、银行短信）→ 去重（同来源组 + 同金额 + 同方向 + 90 秒；流水 5 分钟；`external_id` 以单号为准）→ 退回冲正 → 规则匹配（ignore 丢弃；命中规则直接落账并累加命中次数）→ 未命中进待确认。
- 待确认支持逐条确认、修改分类/账户（转账可选择转出/转入账户）、忽略、全部确认；确认后学习商户规则，忽略后写入 ignore 规则；规则管理页可修改分类/账户/忽略或删除规则。
- 隐私边界：原生层只转发白名单应用通知；通知原文只在内存中参与解析，不落盘、不写日志；数据库只保存金额、商户摘要、单号等解析结果。
- 测试：`npm test -- --maxWorkers=2`、`npm run typecheck`、`npm run check:permissions`。

### M3 真机验收清单（红米 K70 / Android 16）

1. 安装 debug APK（`adb install -r android/app/build/outputs/apk/debug/app-debug.apk`），Metro 可加载 JS（开发包使用 `adb reverse tcp:8081 tcp:8090` 指向本机 Metro 8090）。
2. 「我的 → 自动记账」点击「去开启通知使用权」，在系统「通知使用权」页开启「记账本自动记账」；返回页面状态变为「已开启」。
3. 用微信向个人或商户支付 0.01 元（或在微信支付服务号生成一条支付通知）：页面顶部出现「已捕获 ¥0.01，请确认」，首页出现「1 笔待确认」入口条。
4. 进入待确认：点「确认」→ 生成流水、规则列表出现该商户规则；再次产生同一商户通知 → 直接落账并提示「已自动记账 ¥x.xx」，规则命中次数 +1。
5. 进入待确认：点「修改」→ 改分类/账户后「确认并保存」；另起一笔新商户通知 → 点「忽略」→ 规则列表出现「直接忽略」规则；再产生同一商户通知不再进入待确认。
6. 退款场景：对已落账的微信支出产生「已退回/已退款」通知 → 原流水状态变为已退回，并出现一笔关联的「退款」收入流水。
7. 转账场景：向个人转账通知首笔进入待确认，默认分类「转账与往来」；信用卡还款/零钱提现等通知记为转账类型，可在待确认编辑页选择转出/转入账户。
8. 关闭「通知监听捕获」开关后再产生通知 → 不捕获、不提示；重新打开恢复。
9. 隐私核对：`adb exec-out run-as com.jishib.app cat files/SQLite/jishib.db > .git/sdd/jishib-device.db` 后检查 `pending_entries` / `transactions` 只有解析后的金额、商户、单号，无通知原文；`.git/sdd/` 下的数据库文件不提交。
10. 重复安装/升级后数据库迁移 0002 成功（应用不崩溃，原有流水保留）。
```

- [ ] **Step 6: 提交 README 变更与验证记录**

```bash
cd /d/jishib
git add README.md
git commit -m "docs: 更新 M3 说明与真机验收清单"
git status --short
```
Expected: 工作区干净（`android/` 为 gitignore，无需提交）。

---

## M3 完成标准

- 所有任务提交完成，`npm test -- --maxWorkers=2` 全绿，`npm run typecheck` 退出码 0
- `expo prebuild` 与 `npm run check:permissions` 通过；Gradle debug 构建成功；合并后的 debug manifest 含 `AutoEntryNotificationListener`
- README 包含 M3 说明与真机验收清单
- 后续进入整分支审查（whole-branch review）与真机验收（通知使用权授权 + 微信/支付宝实际付款通知验证）


