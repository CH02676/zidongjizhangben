# 记账本（Android）

本地优先、隐私优先的 Android 自动记账本。设计文档见 `docs/superpowers/specs/2026-12-25-expense-tracker-design.md`。

## 环境要求

- Node ≥ 20 LTS
- JDK 17
- Android SDK（`ANDROID_HOME` 指向 SDK 目录）

## 常用命令

| 命令 | 作用 |
|---|---|
| `npm test` | 运行 Jest 测试 |
| `npm run typecheck` | TypeScript 类型检查 |
| `npm start` | 启动 Metro |
| `npm run android` | 构建并安装 development build 到连接的设备 |

## Android 构建

```bash
npx expo prebuild --platform android --clean
cd android && ./gradlew assembleDebug
```

- 最低支持 Android 8.0（API 26），由 `app.json` 中 `expo-build-properties` 的 `android.minSdkVersion` 设置。
- 构建配置通过仓库内配置固化，`prebuild --clean` 后自动写入 `android/gradle.properties`：
  - `expo-build-properties`：`minSdkVersion: 26`、`cmakeVersion: "3.31.6"`（自带支持 Windows 长路径的 Ninja，需 `sdkmanager "cmake;3.31.6"` 安装）、`buildArchs: ["arm64-v8a"]`
  - `plugins/with-android-build-config.js`：低内存 Windows 机器所需的 Gradle 内存、单 worker 与 Kotlin in-process 参数
- 默认只构建 `arm64-v8a`（覆盖现代真机）。如需其它 ABI（如 x86_64 模拟器），可在命令行覆盖：`./gradlew assembleDebug -PreactNativeArchitectures=arm64-v8a,x86_64`；内存紧张时建议逐个 ABI 构建。

## 目录约定

- `src/app/` expo-router 页面与路由
- `src/features/` 业务用例与纯逻辑（解析器、去重、统计等）
- `src/lib/` 通用纯函数（金额、日期等）
- `src/db/` 数据库 schema、迁移、repository
- `src/components/` 设计系统组件
- `src/stores/` Zustand 状态
- `modules/` 本地 Expo 原生模块（Kotlin）
- `docs/` 设计文档、实施计划、合规草案
