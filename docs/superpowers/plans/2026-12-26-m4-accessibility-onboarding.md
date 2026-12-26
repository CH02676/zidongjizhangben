# M4 无障碍采集、权限引导与保活 Implementation Plan

**目标**：在 M3 通知监听基础上补齐无障碍读取微信/支付宝支付与退款页面文本（解决通知被隐藏、微信内无系统通知等场景）、权限引导向导与保活/状态面板。（原计划的银行短信通道已于 2026-12-26 按用户需求取消：用户无开通短信功能的银行卡。）

**范围**：
1. 无障碍原生服务（`AccessibilityService`，仅微信/支付宝包名）+ JS 事件渠道 `accessibility` + 文本解析与去重融合
2. ~~短信广播接收器（`SMS_RECEIVED`）+ 运行时 `RECEIVE_SMS` 权限 + 事件渠道 `sms`~~（已取消并移除）
3. 权限引导向导页（通知使用权 → 微信通知显示详情 → 无障碍 → 保活 → 测试验证）
4. 保活：前台常驻服务、电池优化白名单与自启动设置入口
5. 状态面板：自动记账页展示通知/无障碍/保活三项状态；首页服务掉线提示条
6. 全量验证、构建与 README 更新

**不做**：CSV 导入导出、备份恢复、周期账单（M5）；深色模式、隐私中心、release APK 打磨（M6）。

## 全局约束

- 延续 M3：隐私红线（不保存/不打印原文，只存解析结果）、金额整数分、本地 ISO 时间、TDD、`(db: AppDb, ...)` 签名、React Compiler 刷新规范（模块级 load 函数真实读取 `revision`、`try` 内不放三元/条件）、提交前缀 `feat:` / `chore:` / `test:` / `docs:`。
- 无障碍仅加载 `com.tencent.mm`、`com.eg.android.AlipayGphone` 两个包名（设计 §6.1/§7.3），文本只在内存解析、不落盘、不写日志。
- 原生层只负责采集与转发；解析、去重、落库全在 TS 层（可单测）。
- Node 在 `/d/node`；测试用 `npm test -- --maxWorkers=2`；Android 环境变量见 README。
- 新增路由后需要重新生成 typed routes（`CI=1 timeout 30 npx expo start --port 8099`），`.expo/` 不提交。

## Task 1: 无障碍原生服务与 JS 渠道

- [x] `AutoEntryAccessibilityService.kt`：监听 `TYPE_WINDOW_STATE_CHANGED|TYPE_WINDOW_CONTENT_CHANGED`，仅白名单包名；递归收集可见节点文本；仅当文本同时含支付/退款关键词与金额时发事件；同签名 15 秒内节流；`channel="accessibility"`、`title=""`、`text` 合并文本、`postedAt` 毫秒、`key` 为窗口 id；不写日志、不落盘。
- [x] `res/xml/auto_entry_accessibility_config.xml` 与 Manifest 注册（`BIND_ACCESSIBILITY_SERVICE`、packageNames 仅微信/支付宝）。
- [x] `AutoEntryModule.kt` / `AutoEntryModule.ts`：新增 `isAccessibilityEnabled`、`openAccessibilitySettings`。
- [x] 原生通知事件补充 `channel="notification"`；`NativeAutoEntryEvent` 增加可选 `channel` / `sender`。
- [x] `src/lib/auto-entry.ts`：`readAccessibilityEnabled`、`openAccessibilitySettings`（安全降级）。
- [x] `events.ts`：`toAutoEntryEvent` 透传 `channel`（缺省 `notification`）。
- [x] `parsers/index.ts`：无障碍事件按来源合成解析器标题（微信→「微信支付」、支付宝→「支付宝」）。
- [x] `parsers/common.ts`：明确的支付成功短语（已支付/支付成功/付款成功/已付款/已扣款/扣款成功）优先判为支出，避免「支付成功，对方已收款」被误判为收入。
- [x] `parsers/wechat.ts` / `alipay.ts`：`收款方` 支持冒号或空白分隔（适配界面文本拼接）。
- [x] 测试：`__tests__/auto-entry-accessibility.test.ts`、`__tests__/auto-entry-events.test.ts`、`__tests__/auto-entry-bridge.test.ts`、`__tests__/auto-entry-parser-wechat.test.ts`。
- [x] 监听组件按事件渠道读取对应开关（`auto_entry_channel_accessibility`，缺省开启）。

## Task 2: 无障碍状态入口与解析联调

- [x] 自动记账页新增「无障碍读取」卡片：状态「无障碍已开启/无障碍未开启」、未开启时显示「去开启无障碍」按钮（调 `openAccessibilitySettings`，失败回退 `Linking.openSettings`）。
- [x] 测试：`__tests__/auto-entry-screen.test.tsx` 覆盖状态展示与跳转。
- [x] 流水线测试：隐藏通知（`1个联系人发来1条消息`）忽略 → 无障碍凭证页文本进入待确认（含商户「曹光乾」）→ 确认学习规则；通知与无障碍同一笔 90 秒内跨渠道合并并补全商户。

## Task 3: 银行短信广播接收器（已取消并移除）

> 2026-12-26：用户确认没有开通短信功能的银行卡，取消银行短信通道。`AutoEntrySmsReceiver.kt`、`RECEIVE_SMS` 权限、`parsers/sms.ts`、`hasSmsPermission`/`requestSmsPermission`、状态页卡片与引导步骤均已移除；`sms` 仅作为数据库历史兼容值保留，不再产生新事件。

- [x] ~~`AutoEntrySmsReceiver.kt`：`SMS_RECEIVED` 广播……~~（已删除）
- [x] ~~Manifest 注册 receiver 与 `RECEIVE_SMS` 权限……~~（已移除）
- [x] ~~`NativeAutoEntryEvent` 增加 `sender`；`events.ts` 透传 `sender`。~~（已移除）
- [x] ~~JS 侧 `hasSmsPermission` / `requestSmsPermission` 与 `auto_entry_channel_sms` 开关。~~（已移除）
- [x] ~~测试：短信事件转换、监听组件按渠道开关过滤。~~（已删除短信相关用例）
- [x] ~~真机验证需运行时授权 RECEIVE_SMS。~~（不再需要）

## Task 4: 保活（前台常驻服务 + 电池白名单/自启动入口）

- [x] `AutoEntryKeepAliveService.kt`：前台服务（常驻通知「记账本自动记账运行中」），`startForeground` 使用低优先级通知渠道；`START_STICKY`。
- [x] `AutoEntryBootReceiver.kt`：`BOOT_COMPLETED` 后启动前台服务（需要 `RECEIVE_BOOT_COMPLETED`）。
- [x] 模块接口：`startKeepAlive`、`isIgnoringBatteryOptimizations`、`openBatteryOptimizationSettings`、`openAutoStartSettings`（厂商 Intent 依次尝试，失败回退应用详情页）。
- [x] 根布局监听组件挂载时尝试启动保活服务（失败吞掉，不影响其它功能）。
- [x] 状态面板展示保活状态（电池优化白名单 / 服务运行中）。
- [x] 测试：JS 桥接安全降级测试；原生构建通过。

## Task 5: 权限引导向导页与状态面板

- [x] 新增 `src/app/auto-entry-guide.tsx`：步骤卡片（通知使用权 → 微信通知显示详情 → 无障碍 → 保活 → 测试验证；原短信步骤已移除），每步显示当前状态 ✓/✗、一键跳转按钮、返回自动检测（`useFocusEffect` 刷新）；底部可跳过。
- [x] 微信通知显示详情提示：状态页与引导页展示开启路径与「打开微信」按钮；捕获到隐藏微信通知（「N个联系人发来N条消息」）时记录 `wechat_notice_hidden_detected=1`，状态显示「检测到已关闭」，之后收到可见微信支付通知清除为 `0`（不保存通知原文）。
- [x] 自动记账状态页改为三项状态：通知监听、无障碍、保活，各自 ✓/✗；提供「权限引导」入口；保留通知监听捕获开关与无障碍通道开关。
- [x] 首页服务掉线提示条：当通知监听已授权但未连接、或无障碍已授权但未连接时显示黄色提示条「自动记账服务已断开，点击恢复」，点击进入自动记账页。
- [x] 测试：向导页状态与跳转、状态页四项状态、首页掉线提示条。

## Task 6: 全量验证与文档

- [x] `npm test -- --maxWorkers=2` 全绿、`npm run typecheck` 0、`npx expo prebuild --platform android --clean`、`npm run check:permissions`、`./gradlew assembleDebug`、`npx expo export`。
- [x] 更新 README：M4 说明、目录约定、真机验收清单（无障碍授权、隐藏通知/退款页面捕获、保活、掉线条；银行短信已移除）。
- [x] 真机验收（红米 K70）：通知监听与支付宝无障碍通道捕获、去重合并、保活与状态面板、数据库无原文均已验证；微信 8.0.80 不暴露无障碍节点（已记录为已知限制），改为状态页与引导页展示「微信通知显示详情」提示并检测隐藏通知；银行短信通道已按需求移除。
