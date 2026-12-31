# 更新日志

这里记录 Memory Core 的重要变更。Release workflow 会按推送的 `v*` tag 找到对应版本段落，并把中文正文写到 GitHub Release。

## [未发布]

### 新增

- 暂无。

## [0.4.1] - 2026-12-31

### 新增

- Rust/Tauri 启动器同步到 Linux（AppImage）和 macOS arm64（dmg）。
- Linux/macOS 使用 XDG/Application Support 安装目录、系统 Node 检测、Unix 服务停止、XDG autostart/LaunchAgent、tar 解压 Node。
- 三平台 Rust 产物统一命名：`memory-core-launcher-rust-<platform>-<arch>`，Windows 继续保留 Electron 回退。

## [0.4.0] - 2026-12-31

### 新增

- Windows Release 主启动器切换为 Tauri/Rust 版，产物约 11MB，不再依赖 Electron/Chromium。
- Rust 启动器包含体检清单、Node 下载、Agent 平台扫描/手动选择、core 安装、npm 安装、服务启停、自定义目录、自启动、卸载、数据删除、向量模型下载/删除、进度与取消。
- 文件日志、系统代理、OEM 编码解码（中文 cmd 输出不再乱码）、安装完成标记（npm 失败不误绿）。

### 变更

- Electron 启动器保留为 Windows 回退资产，不再作为 Windows 主推荐；Linux/macOS 继续使用现有安装器。

## [0.3.22] - 2026-12-30

### 修复

- Windows 启动器下载改用 Electron `net.fetch`（Chromium 网络栈），跟随 Windows 系统代理/PAC；修复“浏览器能下载、启动器下载失败”。
- 启动时读取系统代理并传给 npm（`HTTP_PROXY` / `HTTPS_PROXY` / npm 配置），避免源码下载成功但依赖安装失败。
- 下载日志会打印实际使用的系统和代理解析结果，方便定位代理认证/网络策略问题。

## [0.3.21] - 2026-12-29

### 修复

- Windows 启动器移除 `adm-zip` 顶层依赖，改用 Windows 自带 `tar` / PowerShell 解压，避免打包缺依赖导致双击后主进程静默退出。
- 新增启动崩溃日志 `%LOCALAPPDATA%\MemoryCore\launcher.log` 和错误弹窗。
- Windows 增加 zip 绿色包（解压后运行 exe），用于排查 portable 自解压包被拦截或无响应的情况。

## [0.3.20] - 2026-12-29

### 新增

- Windows 启动器改为“体检清单”界面：顶部显示还缺几项必需项，下面每项一行显示状态、说明和对应操作。
- Node、DSH、core、服务、模型、自启动各自独立操作；新增“一键修复必需项”，只自动补阻塞项，不隐式下载模型。
- 模型改为独立可选行：显示状态/目录/大小，单独下载；下载后自动重启服务。

### 修复

- 安装/更新 core 时保留 `data` 和 `local.json`，避免覆盖已有数据库与配置。

## [0.3.19] - 2026-12-28

### 变更

- Windows 启动器不再内置 core/插件源码；安装时从 GitHub 下载源码和插件，用户不需要自行准备离线包。
- Qwen3 模型从安装勾选改为独立的“模型管理”卡片：显示大小/路径/状态，单独下载，下载后自动重启服务；安装步骤不再隐式下载模型。
- 模型放到独立目录 `installRoot/models/qwen3-embedding-0.6b`，通过绝对路径写入服务配置；安装/更新 core 时会保留 `data` 和 `local.json`，不再覆盖数据库。

## [0.3.18] - 2026-12-28

### 修复

- Windows 启动器不再从 GitHub `codeload`/Release 下载 core 源码和插件；core 源码与插件源码（约 1MB）随启动器打包，安装时只从 npm registry 安装依赖。
- Node 下载增加 `nodejs.org` → `npmmirror` 镜像兜底；npm install 增加 `registry.npmjs.org` → `registry.npmmirror.com` 兜底；模型继续 Hugging Face / hf-mirror 兜底。
- 安装过程中的 GitHub 网络失败不再阻塞 core 安装，只有 Node/npm/模型下载取决于对应源。
## [0.3.17] - 2026-12-25

### 修复

- Windows 启动器的模型下载改为内置 HTTPS 拉取，Hugging Face / hf-mirror 自动兜底，不再依赖 `curl.cmd`。
- npm/dsh 的 `.cmd` 调用统一走 `cmd.exe /d /s /c` 并正确加引号，避免 Program Files 等含空格路径报错。

## [0.3.16] - 2026-12-25

### 新增

- Windows 改为轻量 Electron 启动器（portable `.exe`），不再内置 Node、模型、`node_modules` 或桌面包 payload；启动器本身约 100MB。
- 启动器支持环境检查/下载（Node 24.22.3 推荐，可选 26.13.1；模型可选；依赖走 npm registry）、DSH 自动扫描/手动选择、安装/卸载服务、端口/数据库/token 配置并检查、自启动开关。
- 没有 DSH 时可只安装核心服务；桥接需要 DSH CLI，启动器会明确说明影响。

### 变更

- Windows 不再发布包含完整依赖的安装向导；Linux/macOS 继续使用现有安装器，后续按同一思路迁移。

## [0.3.15] - 2026-12-25

### 修复

- 安装器增加“手动选择 dsh 可执行文件”入口，自动扫描失败时不再只能跳过桥接。
- DSH 扫描扩展到 pnpm、Volta、asdf、Bun、Scoop、Chocolatey、WinGet Links 和 nvm 常见路径；浅扫描深度从 3 层扩到 4 层。
- 说明 DSH Desktop 若没有暴露 `dsh` CLI，只能先装核心服务；需要 CLI 才能安装桥接插件。

## [0.3.14] - 2026-12-25

### 修复

- 安装器会自动扫描 DSH 的常见位置：PATH、npm 全局目录、Homebrew、`/Applications`、Windows `Program Files` 等；Windows 的 `dsh.cmd` 调用也做了兼容。
- 找不到 DSH 时不再阻止安装：可以只安装核心记忆服务，跳过桥接，并在界面说明“不会自动采集/注入/提供工具”的影响；之后安装 DSH 再重跑安装器即可补装。
- 核心-only 安装会复用本地 token 或生成 token，写入 `config/local.json`，不要求 DSH 凭据存在。

## [0.3.13] - 2026-12-24

### 新增

- 桌面端改为 Electron 安装向导：可直接运行 Windows `.exe`、macOS `.zip`（内含 `.app`）、Linux `.AppImage`，在界面点击“安装并启动”即可。
- 安装器内部继续调用内置 Node 的 bundled installer，负责写入凭据、安装 DSH 插件、复制运行时和注册常驻服务，用户不再需要执行脚本。

### 变更

- 发布资产从便携 `.tar.gz/.zip` 升级为可执行安装器；旧的 portable 包仍保留为构建 payload，但不再作为主要发行物。

## [0.3.12] - 2026-12-24

### 修复

- 插件路由改为等待 `webServer` 服务就绪后再注册；DSH 重启后设置页不会再因为 Host 路由尚未挂载而显示 `not found`。

## [0.3.11] - 2026-12-23

### 新增

- 动态人物线索：查询时从当前工作区和可见性读取 canonical 与别名，名单外但已入库的人也能触发精确人物过滤。
- 保留策略：`active → cold → archived` 分层，冷层正文单独保存，深度查询仍能读到旧记忆；归档天数填 0 表示无上限。
- 设置页维护：备份列表、导出、导入新库、一键换库重启、手动向量重建。
- 桌面打包：自包含 Linux/Windows/macOS 包，以及 GitHub Actions 构建矩阵。

### 变更

- 插件详情描述补全了采集、注入、工具、设置卡片、数据边界、离线行为和限制。
- 移除所有未实现平台入口的措辞，避免让人误解。
- Node 最低要求与 DSH 0.3.0-rc.1 对齐：`^24.22.3 || ^26.13.1`；当前构建使用 Node 24.24.0。
- GitHub Actions 升级到 Node 24 运行时：checkout v7、setup-node v7、cache v6、upload-artifact v7、download-artifact v8、action-gh-release v3。

### 修复

- 三个桌面产物不再向 Release 上传同名的 `SHA256SUMS` 资产。
- `macos-14` runner 退役后，macOS 改为在 Ubuntu 上交叉构建。

## [0.3.10] - 2026-12-23

### 变更

- 插件详情描述扩写为完整的功能、使用和边界说明。
- 增加中英文详情描述，同时按 DSH 规范保留单图详情文档。

## [0.3.9] - 2026-12-22

### 新增

- 首个公开版本：本地记忆服务，包含 SQLite/FTS5、Qwen3 ONNX 向量、FTS + 向量混合检索、引用和工作区/可见性隔离。
- DSH 桥接：回合采集、首步记忆注入、`memory_search` / `memory_health`、设置页、状态面板、定时和保留策略。
- 完整导出/备份、JSONL 导入、安全换库、保留分层和向量重建工具。
- Linux、Windows、macOS 自包含桌面包。
- GitHub Actions 构建工作流：手动产物与 tag 自动发布。

[未发布]: https://github.com/stacktime/memory-core/compare/v0.3.11...HEAD
[0.3.11]: https://github.com/stacktime/memory-core/compare/v0.3.9...v0.3.11
[0.3.10]: https://github.com/stacktime/memory-core/compare/v0.3.9...v0.3.11
[0.3.9]: https://github.com/stacktime/memory-core/releases/tag/v0.3.9
