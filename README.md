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
- `src/features/` 业务用例与纯逻辑（解析器、去重、统计等）
- `src/lib/` 通用纯函数（金额、日期等）
- `src/db/` 数据库 schema、迁移、repository
- `src/components/` 设计系统组件
- `src/components/charts/` 图表组件（react-native-gifted-charts）
- `src/features/budget/` 预算提醒、通知与时间工具
- `src/theme/` 设计 token（颜色、间距、圆角）
- `src/stores/` Zustand 状态
- `modules/` 本地 Expo 原生模块（Kotlin）
- `plugins/` Expo config plugins（Gradle 构建配置、release manifest 权限基线）
- `scripts/` 校验脚本（如 release 权限检查）
- `docs/` 设计文档、实施计划、合规草案
