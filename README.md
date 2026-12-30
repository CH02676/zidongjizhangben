# 记账本（Android）

本地优先、隐私优先的 Android 自动记账本。设计文档见 `docs/superpowers/specs/2026-12-25-expense-tracker-design.md`。

## 环境要求

- Node ≥ 22.13（或当前 LTS 24+；测试数据库助手使用 Node 内置的 `node:sqlite`，需 22.5+ 且 22.13 起无需实验标志）
- JDK 17
- Android SDK（`ANDROID_HOME` 指向 SDK 目录）

> 每个新开的 Git Bash 都需要显式导出环境变量（例如 `export ANDROID_HOME="/c/Users/<用户名>/AppData/Local/Android/Sdk"`、`export JAVA_HOME="/c/Program Files/Eclipse Adoptium/jdk-17.0.21.10002-hotspot"`）。用 `setx` 写入的环境变量只对之后新开的 shell 生效，不会传播到已打开的窗口；调用 `sdkmanager.bat` 时需使用 Windows 风格的 `JAVA_HOME`/`ANDROID_HOME`（如 `C:\Program Files\...`）。

## 常用命令

先安装依赖（依赖变更后也需重新执行）：

```bash
npm install
```

| 命令 | 作用 |
|---|---|
| `npm test` | 运行 Jest 测试 |
| `npm run typecheck` | TypeScript 类型检查 |
| `npm start` | 启动 Metro |
| `npm run android` | 构建并安装 development build 到连接的设备 |
| `npm run check:permissions` | 校验 `prebuild` 生成的 release 权限基线（release 不申请 INTERNET 等权限，主 manifest `allowBackup="false"`） |
| `npm run db:generate` | 修改 `src/db/schema.ts` 后生成 Drizzle 迁移 |

## Android 构建

```bash
npx expo prebuild --platform android --clean
cd android && ./gradlew assembleDebug
cd .. && npm run check:permissions
```

- 最低支持 Android 8.0（API 26），由 `app.json` 中 `expo-build-properties` 的 `android.minSdkVersion` 设置；`android.allowBackup` 为 `false`。
- 构建配置通过仓库内配置固化，`prebuild --clean` 后自动写入 `android/gradle.properties`、`android/app/build.gradle` 与 `android/app/src/release/AndroidManifest.xml`：
  - `expo-build-properties`：`minSdkVersion: 26`、`cmakeVersion: "3.31.6"`（自带支持 Windows 长路径的 Ninja，需 `sdkmanager "cmake;3.31.6"` 安装）、`buildArchs: ["arm64-v8a"]`
  - `plugins/with-android-build-config.js`：低内存 Gradle 参数（`-Xmx1536m`、`org.gradle.parallel=false`、`workers.max=1`、`kotlin.compiler.execution.strategy=in-process`），并为 app 模块的 CMake/Ninja 设置编译并发上限（写入生成的 `android/app/build.gradle` 的 `defaultConfig.externalNativeBuild.cmake.arguments`：`CMAKE_JOB_POOLS=compile=2` + `CMAKE_JOB_POOL_COMPILE=compile`，避免 12 核机器默认 14 路并行编译 C++ 耗尽提交内存）。**默认仅在 Windows 上启用**，其它平台自动跳过。可通过环境变量覆盖：`JISHIB_GRADLE_LOW_MEMORY=1|0` 强制开启/关闭，`JISHIB_GRADLE_JVM_ARGS` 覆盖 JVM 堆参数（例如 release R8 构建需要更多堆时可设 `JISHIB_GRADLE_JVM_ARGS="-Xmx3g -XX:MaxMetaspaceSize=768m"`，或在命令行传 `-Dorg.gradle.jvmargs="-Xmx3g"`）
  - `plugins/with-android-release-manifest.js`：生成 `android/app/src/release/AndroidManifest.xml`，用 `tools:node="remove"` 仅从 release 变体移除 `INTERNET`、`READ_EXTERNAL_STORAGE`、`WRITE_EXTERNAL_STORAGE`、`SYSTEM_ALERT_WINDOW`；debug/development 构建仍保留 `INTERNET` 以连接 Metro
- 默认只构建 `arm64-v8a`（覆盖现代真机）。如需其它 ABI（如 x86_64 模拟器），可在命令行覆盖：`./gradlew assembleDebug -PreactNativeArchitectures=arm64-v8a,x86_64`；内存紧张时建议逐个 ABI 构建。

## 目录约定

- `src/app/` expo-router 页面与路由
- `src/features/` 业务用例与纯逻辑（解析器、去重、统计、周期账单等）
- `src/lib/` 通用纯函数（金额、日期等）
- `src/db/` 数据库 schema、迁移、repository
- `src/components/` 设计系统组件
- `src/components/charts/` 图表组件（react-native-gifted-charts）
- `src/features/budget/` 预算提醒、通知与时间工具
- `src/features/auto-entry/` 自动记账：解析器 `parsers/`、渠道过滤 `packages.ts`、去重 `dedupe.ts`、规则匹配 `rules.ts`、默认归类 `defaults.ts`、流水线 `pipeline.ts`、确认/忽略动作 `actions.ts`、根布局监听组件 `AutoEntryListener.tsx`
- `modules/auto-entry/` 通知监听原生模块（Kotlin `NotificationListenerService`）：只转发微信/支付宝/银行 App 白名单包名的通知，内存队列有界（50 条、不落盘），通过 `onAutoEntryEvent` 事件交给 JS；不解析、不保存原文
- `src/theme/` 设计 token（颜色、间距、圆角）
- `src/stores/` Zustand 状态
- `modules/` 本地 Expo 原生模块（Kotlin）
- `plugins/` Expo config plugins（Gradle 构建配置、release manifest 权限基线）
- `scripts/` 校验脚本（如 release 权限检查）
- `docs/` 设计文档、实施计划、合规草案；升级迭代规范与记录见 `docs/upgrade-iteration.md`（每次新增功能或修复问题不得影响已有功能）

## M3 通知监听自动记账

- 入口：「我的 → 自动记账」查看通知使用权状态、开启「去开启通知使用权」、切换通知监听捕获开关，以及进入待确认与规则管理。
- 首页有待确认时顶部显示入口条；捕获通知后在页面顶部出现 2.5 秒轻提示（已自动记账 / 已捕获待确认）。
- 处理流程：渠道过滤 → 解析（微信、支付宝、银行 App 通知、常用消费类 App 通知）→ 去重（不同渠道 + 同来源组 + 同金额 + 流出方向 + 90 秒内合并未确认待确认；同渠道同金额视为两笔真实支付；支付宝/微信与银行 App 通知卡扣款同金额 90 秒内跨来源合并；无障碍同页面多次快照合并；`external_id` 按单号全局去重；已落账流水不按金额/时间合并）→ 规则匹配（退款通知按普通收入处理，不改动原支出流水；ignore 丢弃；命中规则直接落账并累加命中次数）→ 未命中进待确认。
- 待确认支持逐条确认、修改分类/账户（转账可选择转出/转入账户）、忽略、全部确认；确认后学习商户规则，忽略后写入 ignore 规则；规则管理页可修改分类/账户/忽略或删除规则。
- 隐私边界：原生层只转发白名单应用的通知（微信、支付宝、银行 App，以及美团/大众点评/饿了么/淘宝/天猫/京东/拼多多/唯品会/抖音等常用消费类 App）；通知原文只在内存中参与解析，不落盘、不写日志；数据库只保存金额、商户摘要、单号等解析结果。
- 消费类 App 通知（来源 `app`）：仅解析带明确支付/退款语义且有金额的通知，营销、物流、待支付类通知会被过滤；「退款已受理」类通知不入账，等真正的退款通知到达后按普通收入进入待确认（分类提示「退款」），不改动原支出流水；商户取文案中的 App 名称（否则按包名映射）。
- 已知限制（M3）：微信关闭「通知显示消息详情」时系统通知不含金额，无法解析；退款消息若只在微信内出现、未弹出系统通知，M3 不捕获。以上场景计划在 M4 由无障碍服务读取支付/退款页面文本兜底。
- 测试：`npm test -- --maxWorkers=2`、`npm run typecheck`、`npm run check:permissions`。

### M3 真机验收清单（红米 K70 / Android 16）

1. 安装 debug APK（`adb install -r android/app/build/outputs/apk/debug/app-debug.apk`），Metro 可加载 JS（开发包使用 `adb reverse tcp:8081 tcp:8090` 指向本机 Metro 8090）。
2. 「我的 → 自动记账」点击「去开启通知使用权」，在系统「通知使用权」页开启「记账本自动记账」；返回页面状态变为「已开启」。
3. 用微信向个人或商户支付 0.01 元（或在微信支付服务号生成一条支付通知）：页面顶部出现「已捕获 ¥0.01，请确认」，首页出现「1 笔待确认」入口条。
4. 进入待确认：点「确认」→ 生成流水、规则列表出现该商户规则；再次产生同一商户通知 → 直接落账并提示「已自动记账 ¥x.xx」，规则命中次数 +1。
5. 进入待确认：点「修改」→ 改分类/账户后「确认并保存」；另起一笔新商户通知 → 点「忽略」→ 规则列表出现「直接忽略」规则；再产生同一商户通知不再进入待确认。
6. 退款场景：产生「已退回/已退款」或美团「退款通知」→ 按普通收入进入待确认（分类提示「退款」），不改动原支出流水。
7. 转账场景：向个人转账通知首笔进入待确认，默认分类「转账与往来」；信用卡还款/零钱提现等通知记为转账类型，可在待确认编辑页选择转出/转入账户。
8. 关闭「通知监听捕获」开关后再产生通知 → 不捕获、不提示；重新打开恢复。
9. 隐私核对：`adb exec-out run-as com.jishib.app cat files/SQLite/jishib.db > .git/sdd/jishib-device.db` 后检查 `pending_entries` / `transactions` 只有解析后的金额、商户、单号，无通知原文；`.git/sdd/` 下的数据库文件不提交。
10. 重复安装/升级后数据库迁移 0002 成功（应用不崩溃，原有流水保留）。

## M4 无障碍、权限引导与保活

- 无障碍通道：原生 `SelectToSpeakService`（兼容入口类名 `com.google.android.accessibility.selecttospeak.SelectToSpeakService`）仅加载微信、支付宝两个包名：支付宝与可暴露节点的微信页面沿用节点文本读取；微信不暴露节点时（实测红米 K70 / Android 16 / 微信 8.0.80 根节点无子节点），仅在微信页面且非聊天/主界面（跳过 `LauncherUI`、`TmplWebView`、扫码、相册等类名）时用 Android 11+ 截屏 + 本机 ML Kit 中文 OCR 兜底。截屏只在内存识别并立即回收，不保存截图与原文、不写日志；OCR 文本按行交给微信专用解析规则（支持裸金额、负数/破折号金额、优惠行排除、金额消歧、账单详情商户与交易单号、支付时间、「摇一摇+完成」结果页兜底）。账单详情页的支付时间会作为发生时间；超过 7 天的历史账单忽略，若有同来源/同金额/同方向且时间接近的已落账流水（或相同交易单号）则判为重复，避免翻旧账单重复入账；OCR 识别结果仍进入待确认流程。同一笔支付的通知与无障碍事件在 90 秒内跨渠道合并并补全商户/单号；支付宝路径保持不变。
- 授权入口：「我的 → 自动记账」展示通知监听、无障碍读取、后台保活三项状态与独立开关，可进入「权限引导」页（通知使用权 → 微信通知显示详情 → 无障碍服务 → 后台保活 → 测试验证），也可从状态页去开启无障碍、设置电池优化/自启动。
- 微信通知详情提示：微信关闭「通知显示消息详情」后系统通知不含金额，无法仅靠通知记账；自动记账页与权限引导页均有「微信通知显示详情」提示与「打开微信」按钮，并列出开启路径（我 → 设置 → 新消息通知 → 通知显示消息详情）。当捕获到「1个联系人发来1条消息」这类隐藏通知时记录本地标记（仅布尔值），提示状态变为「检测到已关闭」；之后收到可见微信支付通知自动清除。关闭通知详情时，付款后停留在微信支付成功页或交易详情/账单详情页，无障碍截屏 OCR 仍可补记。
- 同渠道短窗口去重：同一来源渠道 3 秒内出现同金额、方向为支出/转账且商户兼容的重复推送合并为一笔，并补全商户；超过 3 秒、不同单号、商户冲突或收入仍按两笔处理。
- 支付宝账单详情页：支持「交易成功」+ 不带 ¥/元 的裸金额（如「-5.00」）与「收款方全称」商户提取，支付宝扫地铁等延迟扣款进入账单详情页后可识别；支付宝节点文本只读取当前活动窗口。
- 微信转账/收账/红包/退款识别：支持「张三向你转账」「收到…的转账」「领取了…的红包」「红包已存入零钱/已领取」「发红包/红包已发出」「已退还/已退回/退款成功」「待对方确认收款」「对方已收款」等文案（通知与 OCR 同步）；转出方「待对方确认收款」页按转账支出记录，收方「确认收款/待你确认收款」页不记录；「已退还」等转账退款页支持转账时间与转账单号；OCR 不再因页面残留「开红包」「确认收款」文案而漏识别；不同页面（不同 event key）的同金额收入/转账不再互相去重，同一页面的重复快照仍合并。待确认表新增 `event_key`（迁移 `0004_pending_event_key.sql`，旧备份自动兼容）。
- 发红包即时记账：原生无障碍在发红包输入页暂存金额（仅内存），检测到支付确认并返回聊天页/出现支付成功页后补发「红包已发出¥x」事件，发出红包后无需点详情即生成一条支出（输入页与支付确认页本身不记账）。每次发红包按 `sent` 阶段独立入账，同一账号 10 分钟内连发两笔同金额红包会各记一条；点开红包详情（`detail` 阶段）只合并到已有红包支出，不重复新增。
- 红包详情防混窗与落账去重：微信节点文本只读取当前活动窗口，避免后台聊天页旧转账退款卡片（「已退还」等）与红包详情页文本混在一起被误判为退款收入；发出红包详情当前状态优先于旧退款字眼，真正过期退款需带「已过期/已发起退款/已退回零钱/退款成功/已退款」等完成文案。10 分钟内已落账的红包支出再次点开详情不再新增记录，待确认中的红包仍按同金额合并。
- 红包重复点开与领取后识别：发出的红包详情页（含等待领取、未领取、已被领完、已被领取、领取了你的红包等状态，以及 `xx的红包 / 恭喜发财` 等线索）统一按红包支出识别并把商户置空，OCR 误读的祝福语不会成为商户；收款方结果页带「已存入零钱」仍按收入。同一红包在 10 分钟内反复点开（含领取前后状态变化）按同金额+支出+红包提示合并，只生成 1 条待确认；普通连续同金额支付与红包收支仍各自入账。
- 发出的红包详情页与联系人退款通知：发出红包的聊天卡片不显示金额，点开红包详情页后 OCR 识别「红包金额0.01元，等待对方领取」等文案按红包支出入账（「未领取的红包，将于24小时后发起退款」不会提前误判为退款，即使 OCR 漏读状态词只剩「未领取 / 24小时后发起退款 / 将退回零钱」也按红包支出；过期后显示「已发起退款/已退回零钱/已退回」才按退款）；联系人会话标题下的「[转账] ¥x 已退还/已被退还」强语义通知也允许识别，普通聊天消息仍忽略。留在微信聊天页内时微信不会弹出系统通知，转账退款需点开转账卡片详情页或离开聊天页等待通知。
- 后台保活：`AutoEntryKeepAliveService` 为前台常驻服务（低优先级常驻通知「记账本自动记账运行中」，不含交易信息），`AutoEntryBootReceiver` 在开机后重新拉起；提供电池优化白名单与厂商自启动设置入口。
- 掉线提示：通知监听或无障碍已授权但实际未连接时，首页顶部显示黄色提示条「自动记账服务已断开，点击恢复」，点击进入自动记账页。
- 隐私边界：无障碍仅微信/支付宝；通知文本只在内存解析，不落盘、不写日志；数据库仍只保存金额、商户、单号等解析结果。银行短信通道已按需求移除（不申请 `RECEIVE_SMS` 权限、不注册短信广播接收器）。
- 无障碍已知限制（实测红米 K70 / Android 16 / 微信 8.0.80）：微信不向无障碍服务暴露界面节点（窗口事件有回调，但根节点无子节点、文本长度为 0），现由微信专用截屏 + 本机中文 OCR 兜底；微信聊天页、支付消息列表、小程序/扫码/相册等页面不截屏识别，避免把历史支付卡片或二维码内容误记；仍需保持微信「通知显示消息详情」开启才能从通知直接入账（不打开支付页也能记）。支付宝、美团等消费类 App 通知与银行 App 通知不受影响。
- 测试：`npm test -- --maxWorkers=2`、`npm run typecheck`、`npm run check:permissions`。

### M4 真机验收清单（红米 K70 / Android 16）

1. 安装 debug APK 后，在「我的 → 自动记账 → 权限引导」依次完成：通知使用权、微信通知显示详情确认（可点「打开微信」进入设置）、无障碍服务、后台保活（电池优化白名单 / 自启动）；返回各步状态变为已开启，页面不再出现银行短信项。
2. 关闭微信「通知显示消息详情」后付款：通知不含金额被忽略；停留在微信支付成功页或打开支付凭证/交易详情/账单详情页时由无障碍（微信专用截屏 OCR）捕获进入待确认（可识别金额、收款方/商户、交易单号）。
3. 微信内出现退款消息且无系统通知：打开微信支付对话页/退款详情页，无障碍识别「退款成功/已退回」并按收入进入待确认（聊天页本身不截屏识别）。
4. 美团等消费类 App 订单支付通知与微信支付通知合并为一条，商户补齐；美团退款通知按收入进入待确认。
5. 从最近任务划掉应用或重启手机后，保活前台服务仍在（通知栏显示运行中），监听与无障碍重新连接；首页在服务断开时显示掉线提示条，点击可进入自动记账页恢复。
6. 隐私核对：数据库 `pending_entries` / `transactions` 只有解析后的金额、商户、单号，无通知/界面原文；无障碍通道无原文日志；应用不申请短信权限。

## M5 周期账单、CSV 导入导出与备份

### 周期账单

- 入口：「我的 → 周期账单」查看规则列表，支持新增/编辑/删除、启用/暂停；支出、收入、转账三种类型均可设置。
- 周期频率：每天、每周、每月、每年；保留时分秒，按月/年遇到月末自动收敛到当月最后一天（如 1 月 31 日 → 2 月 28/29 日）。
- 下次生成日期通过日历选择；保存后立即补生成已到期流水，应用每次启动/回到前台时由 `RecurringRunner` 自动补生成（单条规则一次最多补 366 条，单条失败不影响其它规则）。
- 生成流水在一个事务中写入并推进 `last_run_at` / `next_run_at`，来源记为 `manual`，备注沿用规则备注；周期规则表为 `recurring_rules`（迁移 `0003_recurring.sql`）。

### CSV 导入导出

- 入口：「我的 → 导出与备份」导出流水 CSV（本月 / 全部）或完整备份、从备份恢复；「我的 → CSV 导入」导入微信/支付宝账单。
- 导出 CSV：带 UTF-8 BOM、CRLF 换行与标准 CSV 转义，字段为交易时间、类型、金额(元)、分类、账户、转入账户、商户、备注、来源、交易单号；通过系统分享面板保存或发送。
- 导入账单：支持微信支付账单明细 CSV 与支付宝交易记录明细 CSV（自动识别表头；UTF-8 / GBK / GB18030 编码自动解码）；按交易单号全局去重，导入报告显示新增、重复、失败、跳过条数及失败行原因；不计收支、中性交易、已关闭/未支付记录跳过；默认分类为「其他」/「其他收入」，导入账户可选；写入流水 `source = 'csv'`。
- 依赖：`expo-file-system`、`expo-document-picker`、`expo-sharing`（无网络权限），`iconv-lite` + `buffer` 用于账单单编码解码。

### 备份与恢复

- 导出完整备份 JSON（`format: "jishib-backup"`, `version: 1`）：包含账户、分类、流水、预算、周期账单规则、自动记账规则、待确认与设置；仅保存到本地由系统分享面板选择的位置，不联网。
- 恢复前校验格式、版本与数据引用关系；不兼容版本或坏数据直接拒绝并提示，不改动现有数据；恢复在单个事务中整体替换全部表，失败回滚。
- 测试：`npm test -- --maxWorkers=2`、`npm run typecheck`、`npm run check:permissions`。

### M5 真机验收清单

1. 「我的 → 周期账单」新增一条每月支出并把下次日期设为今天：保存后自动生成一笔流水，规则下次日期推进到下一月；暂停后不再生成。
2. 「我的 → 导出与备份」导出本月 CSV 与全部 CSV，系统分享面板能保存/发送文件，打开后中文与金额格式正常。
3. 导出完整备份后修改/删除一笔流水，再从备份恢复并确认：数据回到备份时刻，额外新增的数据被清除。
4. 用微信/支付宝导出的账单 CSV 导入：识别来源与条数，重复导入时新增为 0、重复计数正确，失败行有原因提示。
5. 隐私核对：导出的 CSV/备份只含解析后的金额、商户、备注、单号等，无通知原文；应用不申请 `INTERNET` 权限。

## M6 隐私中心、协议同意与 release 打磨

### 首启协议同意与协议文档

- 首次启动、协议版本更新或撤回同意后显示协议同意页：可内联查看《隐私政策》《用户协议》，点「同意并开始使用」记录版本（`legal_consent_version`）与时间（`legal_consent_at`）；「不同意」提示需要同意后才能使用。
- 「我的 → 隐私中心」与「我的 → 关于」可再次查看协议文档（`/legal?doc=privacy|terms`）；草案文件在 `docs/legal/privacy-policy.md`、`docs/legal/user-agreement.md`。
- 协议版本常量 `LEGAL_VERSION` 在 `src/features/legal/documents.ts`，版本变化会重新要求同意。

### 隐私中心

- 入口：「我的 → 隐私中心」。展示隐私承诺（本地保存、不联网、不保存通知/界面原文与截图；微信截屏由本机 ML Kit 中文 OCR 离线识别并立即回收）。
- 数据概览：流水、待确认、自动记账规则、预算、周期账单规则、账户、分类、设置项数量与协议同意状态、自动记账通道开关状态。
- 清空数据（均需二次确认）：清空流水、清空待确认、清空自动记账规则、清空全部数据（删除全部业务表与设置后恢复默认账户与分类，并清除协议同意）。
- 撤回自动记账同意：一键关闭通知监听与无障碍通道并清除微信隐藏通知提示标记；撤回协议同意：清除同意记录并回到协议同意页。
- 导出个人数据副本跳转「导出与备份」；提供隐私政策、用户协议入口。

### 关于页与 entitlements 预留

- 「我的 → 关于」：版本（expo-constants）、全部功能已解锁、隐私承诺、第三方 SDK 清单（含本机 ML Kit 中文文字识别）、开源致谢、协议入口与反馈占位。
- `src/features/entitlements/index.ts`：`FREE_LIMITS` 集中配置、`isPro()` 默认全部解锁、`limitFor` / `isWithinLimit`；不写任何支付代码。

### 视觉打磨与延期项

- 账单空状态增加「记第一笔」主按钮。
- 流水行支持左滑露出「删除」按钮与无障碍 `delete` 动作；删除后底部显示「已删除 1 笔流水 · 撤销」5 秒，撤销按原样恢复流水（保留原 id、来源、单号与状态）。
- 保存触感反馈：`src/lib/haptics.ts` 用 `Vibration.vibrate(10)` 在记一笔保存/删除、待确认确认/忽略、账单删除/撤销时触发（不可用时静默忽略）。
- 已知限制：深色模式未实现（各页面使用静态浅色 token）；分类拖拽排序未做（已有新增/编辑/隐藏）。

### 后台保活与 MIUI 注意

- 应用回到前台/首页/自动记账页时若发现通知监听已授权但未连接，会调用原生 `requestNotificationRebind`（`NotificationListenerService.requestRebind`）主动请求系统重绑；自动记账页与引导页同时显示「已开启 · 未连接」并提供「重新连接通知监听」「去系统设置重新开关通知使用权」入口（部分小米/红米机型需要重新开关一次通知使用权）。
- 保活前台服务 `AutoEntryKeepAliveService` 增加 `onTaskRemoved` 重新拉起；**小米/红米（MIUI）上滑清理后台会强停应用并关闭无障碍服务**，需在最近任务里长按或下拉记账本卡片「锁定」，并在自启动管理中允许记账本自启动、省电策略设为「无限制」。权限引导页与自动记账页已写入该说明。
- 进程存活但界面被划掉时，原生事件先进入内存队列（不落盘），下次打开应用会补处理入账/待确认；若进程被系统彻底杀掉则该期间无法捕获。

### release APK 构建（本机内存受限时）

```bash
export PATH="/d/node:$PATH"
export ANDROID_HOME="/c/Users/Administrator/AppData/Local/Android/Sdk"
export JAVA_HOME="/c/Program Files/Eclipse Adoptium/jdk-17.0.21.10002-hotspot"
cd android && ./gradlew assembleRelease --no-daemon --max-workers=1 \
  -Dorg.gradle.jvmargs="-Xmx1280m -XX:MaxMetaspaceSize=512m -XX:ReservedCodeCacheSize=128m" \
  -Pandroid.enableMinifyInReleaseBuilds=false \
  -x lintVitalAnalyzeRelease -x lintVitalReportRelease -x lintVitalRelease --console=plain
```

- 产物：`android/app/build/outputs/apk/release/app-release.apk`（约 53.5MB，arm64-v8a，内置 JS，与 debug 同签名可覆盖安装）。
- 构建前可关闭闲置 Metro（8081/8099）腾出内存；避免同时运行多个 `export:embed` 进程争抢 Metro 缓存。
- release 安装后 `npm run check:permissions` 通过：已移除 `INTERNET`、`READ_EXTERNAL_STORAGE`、`WRITE_EXTERNAL_STORAGE`、`SYSTEM_ALERT_WINDOW`；`POST_NOTIFICATIONS`（预算提醒）与 `VIBRATE` 保留。

### M6 真机验收清单

1. 覆盖安装 release 后首次打开出现协议同意页；可查看隐私政策/用户协议并返回，「同意并开始使用」后进入首页；不同意时提示需同意。
2. 「我的 → 隐私中心」统计数量正确；清空待确认/流水/规则经二次确认后生效；清空全部数据后恢复默认账户与分类；撤回自动记账同意后两个通道显示已关闭；撤回协议同意后回到同意页。
3. 「我的 → 关于」显示版本号、全部功能已解锁、SDK 清单（含本机 ML Kit）与协议入口。
4. 账单页空状态点「记第一笔」进入记一笔；流水左滑露出删除，删除后出现撤销条，点撤销恢复原流水；无障碍删除动作可用。
5. 记一笔保存、待确认确认/忽略时手机有轻震动反馈。
6. 预算提醒通知权限（Android 13+ `POST_NOTIFICATIONS`）可正常弹出并收到本地提醒；自动记账保活前台通知正常。
7. 自动记账与权限引导页隐私文案包含截屏 OCR 由本机 ML Kit 离线识别、截屏立即回收的说明。

**验收记录**：2026-12-26 用户真机实测通过（红米 K70 / Android 16 / MIUI），包括协议同意、隐私中心、关于页、空状态按钮、左滑删除与撤销、保存震动、通知权限；后台/上滑锁定后仍可捕获；微信主界面与聊天页不再产生乱码待确认，正常付款捕获不受影响。

## 日结余（每日只读汇总）

- 首页直接展示「今日日结余」卡片：今日收入、今日支出、日结余，以及当日转账笔数提示（不计入日结余）；点「查看明细」进入完整日结余页。
- 账单列表每个日期分组标题直接显示当日「结余 ¥x」（收入 - 支出，转账不计入），与「支 / 收」合计并排展示；日结余金额统一用蓝色，避免和红色支出混淆。
- 其它入口：账单首页右上角「日结余 ›」或「我的 → 日结余」。
- 展示选定日期的当日收入、当日支出、日结余（当日收入 - 当日支出）与当日流水明细；转账单独统计提示，不计入当日收支与日结余。
- 支持上一天/下一天切换、日历选择日期与「回到今天」；不能切换到未来日期。
- 只读页面，不修改任何流水，也不影响首页记账与删除；空日期显示「当天还没有记账」。
- 逻辑位于 `src/features/daily-summary/summary.ts`（`loadDailySummary(db, dayKey, revision)`），日期工具 `shiftDay` / `dayRange` 位于 `src/lib/date.ts`。
- 测试：`npm test -- --maxWorkers=2`、`npm run typecheck`。
