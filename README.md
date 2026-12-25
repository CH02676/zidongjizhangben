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

## 目录约定

- `src/app/` expo-router 页面与路由
- `src/features/` 业务用例与纯逻辑（解析器、去重、统计等）
- `src/lib/` 通用纯函数（金额、日期等）
- `src/db/` 数据库 schema、迁移、repository
- `src/components/` 设计系统组件
- `src/stores/` Zustand 状态
- `modules/` 本地 Expo 原生模块（Kotlin）
- `docs/` 设计文档、实施计划、合规草案
