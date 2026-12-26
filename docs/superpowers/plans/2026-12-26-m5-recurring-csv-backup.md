# M5 周期账单、CSV 导入导出与备份 Implementation Plan

**目标**：在 M4 自动记账闭环基础上补齐 M5：周期账单自动生成、CSV 导入导出对账、完整备份导出与恢复。

## 全局约束

- 延续前序里程碑：隐私优先（不联网、不存原文）、金额整数分、本地 ISO 时间、TDD、`(db: AppDb, ...)` 签名、React Compiler 刷新规范、提交前缀 `feat:` / `chore:` / `test:` / `docs:`。
- 数据库变更必须生成/维护 `drizzle/000X_*.sql`、`drizzle/meta/_journal.json` 与 `drizzle/migrations.js`，并补迁移测试。
- 文件导出/导入使用 Expo 官方模块（`expo-file-system`、`expo-document-picker`、`expo-sharing`），不申请网络权限。

## Task 1: 周期账单数据层与日期推进

- [x] `src/db/schema.ts` 新增 `recurring_rules` 表（type/amount/category_id/account_id/to_account_id/note/frequency/next_run_at/last_run_at/enabled/created_at/updated_at）与 `idx_recurring_rules_next_run_at` 索引；迁移 `drizzle/0003_recurring.sql`。
- [x] `src/db/types.ts` 增加 `RecurringFrequency`、`RecurringRule`、`RecurringRuleInput`。
- [x] `src/db/repositories/recurringRules.ts`：列表/查询/创建/更新/删除/启停/推进进度；校验金额、分类类型、账户、转出转入账户不同、本地 ISO 时间格式。
- [x] `src/features/recurring/schedule.ts`：`addFrequency`（日/周/月/年，月/年末向上收敛到当月最后一天，保留时分秒）、频率标签、单次补齐上限 366。
- [x] `src/features/recurring/run.ts`：`runDueRecurring` 补生成到期且启用的规则流水，每条规则在事务中写入流水并推进 `last_run_at`/`next_run_at`；单条失败不影响其它规则。
- [x] 测试：`recurring-schedule.test.ts`、`recurring-rules-repo.test.ts`、`recurring-run.test.ts`、`db-migrate.test.ts`（表与索引）。

## Task 2: 周期账单页面与启动补齐

- [x] 根布局挂载 `RecurringRunner`：应用启动与回到前台时补生成到期流水并刷新 revision。
- [x] `src/app/recurring.tsx`：列表展示类型/频率/下次时间/账户/金额，支持启停、进入编辑、新增入口与空状态；`loadRecurringView(db, revision)`。
- [x] `src/app/recurring-edit.tsx`：新增/编辑/删除；支出/收入/转账切换、金额、频率、下次生成日期（CalendarPicker）、分类/账户/转入账户、备注；保存后立即补齐已到期流水。
- [x] 「我的」页增加「周期账单」入口；`_layout.tsx` 注册路由。
- [x] 测试：`recurring-screen.test.tsx`、`recurring-edit.test.tsx`、`recurring-runner.test.tsx`、`mine.test.tsx`、`react-compiler-refresh.test.ts`。

## Task 3: CSV 流水导出

- [x] `src/features/export/csv.ts`：RFC 4180 转义、金额格式化、BOM/CRLF、字段（交易时间、类型、金额、分类、账户、转入账户、商户、备注、来源、交易单号）。
- [x] `src/features/export/exportTransactions.ts`：按月份/全部导出，按发生时间升序；`src/lib/files.ts` 写入缓存并调起系统分享。
- [x] 页面：`src/app/export.tsx`（导出本月/全部 CSV、导出完整备份、从备份恢复），「我的」页加入口。
- [x] 测试：`export-csv.test.ts`、`export-screen.test.tsx`、`mine.test.tsx`、`react-compiler-refresh.test.ts`。

## Task 4: 微信/支付宝 CSV 账单导入对账

- [x] `src/features/csv-import/parse.ts`：CSV 解析状态机、微信/支付宝表头识别、金额/时间/交易号清理、跳过不计收支/关闭行、失败行原因。
- [x] `src/features/csv-import/encoding.ts`：UTF-8 优先、GBK/GB18030 自动回退（iconv-lite + buffer）。
- [x] `src/features/csv-import/import.ts`：按交易单号去重，写入 `source = 'csv'`，默认「其他」/「其他收入」分类，导入报告。
- [x] 页面：`src/app/csv-import.tsx`（选择文件、账户选择、识别摘要、导入报告）。
- [x] 测试：`csv-import-parse.test.ts`、`csv-import-encoding.test.ts`、`csv-import-import.test.ts`、`csv-import-screen.test.tsx`。

## Task 5: 完整备份导出与恢复

- [x] `src/features/backup/backup.ts`：JSON 备份（format/version/exportedAt/全部业务表）、格式/版本/字段/引用校验、单事务整体替换恢复。
- [x] 页面入口「我的 → 导出与备份」与测试：`backup.test.ts`、`export-screen.test.tsx`。
- [x] 测试：导出、恢复、不兼容版本拒绝、坏数据不破坏现有数据、恢复后 revision 刷新。

## Task 6: 全量验证与文档

- [x] 全量测试、`npm run typecheck`、`npm run check:permissions`、`expo prebuild --platform android --clean`、`./gradlew assembleDebug`、`npx expo export --platform android` 通过；新 APK 已安装到设备并确认迁移 0003。
- [x] 更新 README M5 章节与真机验收清单。
- [x] 真机手动验收（红米 K70 / Android 16）：周期账单生成与日期推进、CSV 本月/全部导出分享、完整备份导出/恢复、微信/支付宝 CSV 导入均通过（用户实测确认）。
