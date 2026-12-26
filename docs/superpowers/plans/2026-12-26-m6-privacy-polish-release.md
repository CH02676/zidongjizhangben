# M6 隐私中心、协议同意、关于页与 release 打磨 Implementation Plan

**目标**：补齐上线前合规与打磨项：首启协议同意、隐私中心（查看/清空/撤回/导出）、关于页与 SDK 清单、隐私文案更新（截屏 OCR/ML Kit 本地识别）、entitlements 预留、账单空状态与左滑删除撤销、保存触感反馈、通知权限与 release APK 真机验收。

## 全局约束

- 延续前序里程碑：隐私优先（不联网、不存原文）、金额整数分、本地 ISO 时间、TDD、`(db: AppDb, ...)` 签名、React Compiler 刷新规范、提交前缀 `feat:` / `chore:` / `test:` / `docs:`。
- 不新增原生依赖；本次只改 JS/TS 与文档，release APK 重新打包即可。
- 清空/撤回等破坏性操作必须二次确认（`Alert.alert`），并与现有页面交互风格一致。

## Task 1: 法律文档与首启协议同意

- [x] `docs/legal/privacy-policy.md`、`docs/legal/user-agreement.md`：隐私政策与用户协议草案（本地优先、无网络权限、通知/界面文本仅内存解析、微信截屏 OCR 由 ML Kit 在本机离线识别并立即回收、不保存截图与原文、不写日志、数据导出与清空方式）。
- [x] `src/features/legal/documents.ts`：`LEGAL_VERSION`、`LEGAL_DOCUMENTS`（privacy / terms 标题、版本、章节正文）。
- [x] `src/features/legal/consent.ts`：设置键 `legal_consent_version`、`legal_consent_at`；`hasAcceptedLegal`、`acceptLegal`、`revokeLegalConsent`、`getLegalConsentInfo`。
- [x] `src/components/LegalGate.tsx`：未同意当前版本时显示协议同意页（可内联查看隐私政策/用户协议；「同意并开始使用」写入版本与时间；「不同意」提示无法使用并保留查看入口）；已同意时渲染子节点。
- [x] `_layout.tsx` 接入 `LegalGate`，注册 `/legal` 页面（`src/app/legal.tsx`，通过 `doc` 参数展示隐私政策或用户协议）。
- [x] 测试：`legal.test.ts`、`legal-gate.test.tsx`、`legal-screen.test.tsx`、`react-compiler-refresh.test.ts`。

## Task 2: 隐私中心

- [x] `src/features/privacy/privacyCenter.ts`：`loadPrivacySummary(db, revision)`（流水、待确认、自动规则、预算、周期规则、账户、分类、设置条数，自动记账渠道开关与协议同意信息）；`clearPrivacyData(db, scope)`（`transactions` / `pending` / `autoRules` / `all`，`all` 清空业务表后重新种子默认账户与分类）；`revokeAutoEntryConsent(db)`（关闭通知与无障碍通道、清除微信隐藏提示标记）。
- [x] `src/app/privacy.tsx`：隐私承诺与采集说明（含截屏 OCR 本地识别）；数据概览；清空流水/待确认/自动规则/全部数据（二次确认）；撤回自动记账同意（关闭通道）；撤回协议同意（回到同意页）；导出个人数据副本（跳转导出与备份）；隐私政策/用户协议入口；操作结果/错误提示。
- [x] 「我的」页增加「隐私中心」入口，`_layout.tsx` 注册路由。
- [x] 测试：`privacy-center.test.ts`、`privacy-screen.test.tsx`、`mine.test.tsx`、`react-compiler-refresh.test.ts`。

## Task 3: 关于页与 entitlements 预留

- [x] `src/features/entitlements/index.ts`：`FREE_LIMITS` 集中配置、`isPro(state?)` 默认全部解锁、`getEntitlementSummary()`；不写任何支付代码。
- [x] `src/app/about.tsx`：版本号（expo-constants）、隐私承诺、第三方 SDK 清单（expo-sqlite、expo-notifications、expo-file-system、expo-document-picker、expo-sharing、ML Kit 中文文字识别）、开源致谢、联系反馈占位、隐私政策/用户协议入口。
- [x] 「我的」页增加「关于」入口，注册路由。
- [x] 测试：`entitlements.test.ts`、`about-screen.test.tsx`、`mine.test.tsx`。

## Task 4: 隐私文案更新

- [x] 权限引导页、自动记账状态页、隐私中心统一说明：微信截屏仅在本机由 ML Kit 离线中文 OCR 识别、立即回收，不保存截图与原文、不写日志；通知/界面文本只在内存解析。
- [x] README 补充 M6 章节与隐私承诺/已知限制。

## Task 5: 视觉打磨与延期项

- [x] `EmptyState` 支持可选主按钮；账单首页空状态增加「记第一笔」主按钮。
- [x] 账单流水左滑删除带撤销：`TransactionRow` 支持左滑露出删除按钮与无障碍 `delete` 动作；删除后底部显示「已删除 · 撤销」5 秒，撤销时恢复原流水（`restoreTransaction`）。
- [x] 保存触感反馈：`src/lib/haptics.ts`（`Vibration.vibrate` 包装，异常吞掉），在记一笔保存/删除、待确认确认/忽略、流水删除时触发。
- [x] 测试：`components.test.tsx` / `bill-home.test.tsx`、`transactions-repo.test.ts`、`haptics.test.ts`、`entry.test.tsx`、`pending-edit.test.tsx`。

## Task 6: 全量验证、release APK 与真机验收

- [x] 全量测试、`npm run typecheck`、`npm run check:permissions` 通过。
- [x] 构建 release APK（JS 重新打包；跳过 lintVital 与 R8 以适配本机内存），覆盖安装到红米 K70。
- [x] 真机验收：首启协议同意（升级后首次弹出，同意后进入首页）、隐私中心数据统计与清空/撤回、关于页、左滑删除与撤销、保存触感、预算提醒通知权限（POST_NOTIFICATIONS）与保活通知仍正常。
- [x] 更新 README M6 章节与真机验收清单，完成本计划勾选。

## 延后/已知限制

- 深色模式：当前各页面使用静态浅色 token（32 个文件），本轮不做全量深色 token 重构；保持浅色视觉，系统深色下应用仍为浅色界面。
- 分类排序与删除：M1 延期项仍未做拖拽排序（已有隐藏/恢复与新增/编辑）。
