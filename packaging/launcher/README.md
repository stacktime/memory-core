# Memory Core Launcher（Windows）

轻量 Windows 启动器，负责“环境管理 + 服务管理”，不再把 Node、模型、依赖打进安装包。

## 产物

`memory-core-launcher-<version>-windows-x64.exe`（Electron portable，约 100MB）。

## 功能

- 检查 Node/npm/dsh/模型/服务状态；Node 可从 nodejs.org 下载 24.22.3（推荐）或 26.13.1；
- 从 GitHub tag 下载 core 源码，从 npm registry 安装依赖，不内置 `node_modules`；
- Qwen3-Embedding-0.6B 模型可选下载（601MB），跳过则 FTS-only；
- DSH 自动扫描 + 手动选择 `dsh`；
- 安装/更新、卸载（保留数据）、端口/数据库/token 配置并检查；
- 开启/关闭 Windows 登录自启动；
- 无 DSH 时可只安装核心服务。

## 依赖来源

- Node：`https://nodejs.org/dist/`
- core 源码：GitHub tag archive
- 插件：GitHub Release 的 `dsh-memory-core-<version>.tgz`
- 模型：Hugging Face / hf-mirror
- JS 依赖：npm registry

## 边界

- 仅 Windows x64；Linux/macOS 仍使用现有安装器。
- 启动器本身使用 Electron 运行时，但不再包含业务 Node/模型/依赖。
- 卸载默认停止服务并关闭自启动，保留安装目录和数据；删除数据需手动处理或后续加选项。
- 未签名，SmartScreen 可能提示。
