# Memory Core 架构、演进与路线图

> 当前版本：**0.4.0**（Windows 启动器）
> 文档更新：2026-12-25
> 范围：当前实现的架构、已发布版本的关键修改、演进决策，以及后续方向。

## 1. 当前架构

### 1.1 系统定位

Memory Core 是一个**本地优先的个人记忆服务**。它把日常对话整理成 episode，建立 FTS 与向量索引，再通过 DSH 插件把相关记忆注入新会话。核心服务不依赖云数据库，也不要求 LLM 才能运行。

```text
┌──────────────────────┐
│        DSH Host       │
│  systemPrompt/tools   │
│  turn/end 采集        │
└──────────┬───────────┘
           │ 插件 dsh-memory-core
           │ 注入 / 工具 / 设置页
           ▼
┌──────────────────────┐       ┌─────────────────────┐
│  Memory Core Service  │──────▶│  SQLite / FTS5       │
│  127.0.0.1:7801       │       │  episode / inbox     │
│  HTTP API + Scheduler │       │  person / digest     │
└──────────┬───────────┘       └─────────────────────┘
           │
           ├── Qwen3-Embedding ONNX（可选，缺失时 FTS）
           ├── LLM 抽取（可选，失败时规则抽取）
           └── 导出 / 备份 / 冷层 / 归档
```

核心原则：

1. **episode 是唯一事实源**：向量、摘要、FTS、人物关联都是派生索引，可重建。
2. **本地优先**：数据库、模型、备份默认都在本机；服务只监听 loopback。
3. **可见性先于检索**：私密、群聊、公开在 SQL 层硬隔离。
4. **写入只提案**：核心记忆由 proposal/decision 落库，避免模型直接改事实。
5. **DSH 是桥接，不是依赖**：停用插件不会删除 core 的数据；其他框架可通过 HTTP API 接入。

### 1.2 组件分层

| 层 | 组件 | 职责 |
|---|---|---|
| 接入层 | `adapters/dsh/plugin` | DSH 生命周期、首步注入、`turn/end` 采集、`memory_search` / `memory_health`、设置页 |
| 协议层 | `src/http.mjs`、`src/schema.mjs` | `/v1/*` 路由、鉴权、输入校验、错误码 |
| 领域层 | `src/service.mjs`、`src/extract.mjs`、`src/llm.mjs` | 入站、上下文拼装、质量门、抽取、提案、摘要 |
| 检索层 | `src/text.mjs`、`src/embedding.mjs` | 中文 bigram FTS、Qwen3 向量、RRF 融合、硬条件 SQL |
| 存储层 | `src/db.mjs`、`src/migrate.mjs` | SQLite schema、迁移、FTS/向量/冷层/审计 |
| 运维层 | `src/schedule.mjs`、`src/maintenance.mjs`、`src/export.mjs`、`src/import.mjs` | 夜间批次、保留策略、备份导出、导入、换库、向量重建 |
| 入口层 | `bin/server.mjs`、`bin/supervise.mjs`、`bin/install.mjs` | 服务启动、守护、安装、凭据、插件与自启动 |
| 分发层 | `packaging/launcher`、`packaging/desktop` | Windows 启动器；Linux/macOS 安装器 |

### 1.3 运行拓扑

- **核心服务**：Node `node:http` + `node:sqlite`，默认 `127.0.0.1:7801`。
- **DSH 插件**：运行在 DSH Web profile 内，通过 `MEMORY_CORE_TOKEN` 访问 core。
- **常驻**：
  - Windows：当前用户登录启动项 `Startup\memory-core.vbs`，内部 supervisor 守护；
  - Linux：systemd user（不可用时 supervisor）；
  - macOS：`~/Library/LaunchAgents/com.memory-core.service.plist`。
- **进程守护**：`bin/supervise.mjs` 写 `data/supervisor.pid`，子进程退出后重启，日志在 `data/supervisor.log`。

### 1.4 数据模型

主表：

| 表 | 作用 |
|---|---|
| `inbox` | 原始消息、批次归属、pending 状态；`inbox_fts` 让未整理消息可即时检索 |
| `episode` | 整理后的情节：标题、摘要、时间、地点、可见性、工作区、状态 |
| `episode_cold` | 冷层正文；热层只保留摘要和索引 |
| `episode_person` / `person` | 人物 canonical、别名、情节关联 |
| `episode_embedding` | 向量 blob、模型名、维度 |
| `core_memory` | 用户确认的核心记忆 |
| `digest` | 按可见性/工作区生成的摘要 |
| `proposal` / `audit` | 写入提案、决策与审计 |
| `batch_run` / `extraction_log` | 批次状态、抽取质量记录 |
| `edge` / `reflection` | 关系边、结构化反思 |
| `episode_fts` / `inbox_fts` | FTS5 虚表，中文按 bigram 展开 |

关键索引：`episode(started_at)`、`episode(visibility, started_at)`、`episode(place_norm)`、`episode(workspace_key, visibility, started_at)`、`inbox(batch_id, conversation_id, ts)`。

### 1.5 主要数据流

#### 采集

`turn/end` → 插件提取 user/assistant 文本 → `POST /v1/ingest` → `inbox` 幂等写入 → 即时建 `inbox_fts`。

#### 首步注入

会话开始 → 插件取 `session.header.cwd` 作为工作区 → `POST /v1/context` → 可见性 + 工作区过滤 → 核心记忆/摘要/检索情节/引用 → 按 token 预算拼装。

#### 夜间整理

`03:00`（默认）→ `runBatch` → 按 gap 聚合 inbox → 规则或 LLM 抽取 → 质量门/证据引文 → 写 episode、人物、摘要 → 清 pending、建向量。

#### 运维

设置页 → `/v1/admin/*` → 定时/批次/预算/保留配置、备份、导入、换库、向量重建。

### 1.6 API 与插件边界

| API | 作用 |
|---|---|
| `GET /v1/health` | 健康检查（无需 token） |
| `POST /v1/ingest` | 入站消息，幂等 |
| `POST /v1/context` | 核心记忆 + 摘要 + 检索 + 引用 |
| `POST /v1/propose` / `POST /v1/decision` | 写入提案与接受/拒绝 |
| `GET /v1/stats` | 服务计数与最近批次 |
| `GET /v1/episode/:id` | 情节详情 |
| `GET /v1/person/:id/timeline` | 人物时间线 |
| `POST /v1/admin/run-batch` | 同步/异步批次 |
| `GET /v1/admin/batch/:id` | 批次状态 |
| `GET/PATCH /v1/admin/config` | 运行时配置 |
| `GET/POST /v1/admin/backups`、`export`、`import`、`switch` | 备份/导入/换库 |
| `POST /v1/admin/rebuild-embeddings` | 向量重建 |

插件只做三件事：**采集、注入、工具/设置入口**。它不直接读写 SQLite，也不拥有数据。

### 1.7 检索与抽取

- **FTS**：FTS5 `unicode61`，中文入库/查询按二字组合展开；适合精确词与快速回退。
- **向量**：Qwen3-Embedding-0.6B q8 ONNX；查询与文档取最后一层 token 池化，归一化后余弦。
- **融合**：无时间/人物/地点硬条件时，FTS top 30 + 向量 top 30 用 RRF；硬条件先 SQL。
- **抽取**：默认规则；开启 LLM 后 JSON 输出、最多 2 次重试、失败回退规则；质量门要求 `worth_remembering`、证据逐字出现、人物/地点可验证、密钥模式丢弃。

### 1.8 配置与凭据

- 配置：`config/default.json` + `config/local.json`（gitignored）+ 运行时 `data/runtime.json`。
- token：DSH 凭据 `MEMORY_CORE_TOKEN`（命名引用），不写入插件配置；core 的 `config/local.json` 只存服务端 token。
- 安装器/启动器负责写入凭据；插件通过凭据引用读取。

### 1.9 分发架构

| 平台 | 当前产物 | 组成 |
|---|---|---|
| Windows | `memory-core-launcher-rust-windows-x64.exe` | Rust/Tauri 启动器，约 11MB；不含 Node/模型/依赖 |
| Windows（回退） | `memory-core-launcher-0.3.22-windows-x64.exe` | Electron portable 启动器，约 105MB |
| Linux | `memory-core-setup-0.3.15-linux-x86_64.AppImage` | 旧 Electron 安装器，内置 runtime/model |
| macOS arm64 | `memory-core-setup-0.3.15-macos-arm64.zip` | 旧 Electron 安装器，内置 runtime/model |

Windows Rust 启动器不内置 core 源码，安装时从 GitHub 下载源码/插件，并按需下载 Node、npm 依赖和模型；Electron 版保留回退。Linux/macOS 尚未迁移，仍使用 0.3.15 自包含安装器。

## 2. 修改记录

### 2.1 版本总览

| 版本 | 日期 | 主题 |
|---|---|---|
| 0.3.9 | 2026-12-22 | 首个公开版本：core、插件、向量、备份、桌面包 |
| 0.3.10 | 2026-12-23 | 插件详情中英文说明 |
| 0.3.11 | 2026-12-23 | 动态人物线索、保留分层、设置页维护、桌面包与 Actions |
| 0.3.12 | 2026-12-24 | 修复 DSH 重启后插件路由未注册 |
| 0.3.13 | 2026-12-24 | 桌面端改为 Electron 安装向导，发布可执行安装器 |
| 0.3.14 | 2026-12-25 | 自动扫描 DSH；找不到时允许只装核心 |
| 0.3.15 | 2026-12-25 | 手动选择 dsh、扩展包管理器路径、Windows `.cmd` 兼容 |
| 0.3.16 | 2026-12-25 | Windows 改为轻量 portable 启动器，去掉内置依赖 |
| 0.3.17 | 2026-12-25 | 启动器模型下载与 Windows `.cmd` 引号修复 |
| 0.3.18–0.3.20 | 2026-12-28/29 | 模型卡片、体检清单、安装目录与进度交互 |
| 0.3.21–0.3.22 | 2026-12-29/30 | zip 兜底、系统代理网络栈 |
| 0.4.0 | 2026-12-31 | Windows 主启动器切换为 Tauri/Rust，Electron 回退 |

> 0.3.9 之前是内部迭代阶段，未保留完整版本记录；本文只写可追溯的发布节点，不补造历史。

### 2.2 关键修改

#### 0.3.9：公开基线

- 建立 SQLite/FTS5、Qwen3 ONNX 向量、FTS+向量混合检索；
- 引用、工作区/可见性隔离；
- DSH 插件：`turn/end`、首步注入、`memory_search` / `memory_health`、设置页、状态、定时、保留；
- 完整导出/备份、JSONL 导入、安全换库、向量重建；
- Linux/Windows/macOS 自包含桌面包；
- GitHub Actions：手动 artifacts + tag 自动 Release。

#### 0.3.10–0.3.11：可解释性与运维

- 插件详情页补齐中英文功能、使用、边界；
- 人物线索动态读取工作区中的 canonical/别名；
- `active → cold → archived` 保留分层，冷层正文独立保存；
- 设置页增加备份列表、导出、导入、一键换库、手动向量重建；
- Node 要求对齐 DSH：`^24.22.3 || ^26.13.1`；
- Actions 升级 Node 24 运行时；
- 桌面产物修复同名 `SHA256SUMS` 冲突；macOS 改为 Ubuntu 交叉构建。

#### 0.3.12：生命周期修复

- 插件路由等待 `webServer` 就绪后注册；修复 DSH 重启后设置页 `not found`。

#### 0.3.13：从脚本到安装器

- 发布 Electron 安装向导：Windows `.exe`、macOS `.zip`、Linux `.AppImage`；
- 安装器调用 bundled `install.mjs`，写凭据、装插件、复制运行时、注册服务；
- 旧的 `.tar.gz/.zip` 便携包降级为构建 payload。

#### 0.3.14：DSH 不再是硬门槛

- 自动扫描 PATH、npm、Homebrew、`/Applications`、Windows `Program Files`；
- 找不到 DSH 时允许“仅安装核心服务”，跳过桥接并明确影响；
- core-only 复用/生成 token，不要求 DSH 凭据。

#### 0.3.15：检测兜底

- 增加手动选择 `dsh` 可执行文件；
- 扩展到 pnpm、Volta、asdf、Bun、Scoop、Chocolatey、WinGet Links、nvm；
- 说明 DSH Desktop 没有 CLI 时只能先装核心。

#### 0.3.16：启动器重构

- Windows 从 655MB 安装器切到 **105MB portable `.exe`**；
- 启动器不再内置 Node/模型/`node_modules`/payload；
- 环境检查/下载、DSH 扫描/手选、安装/卸载、端口/DB/token 配置、自启动；
- Node 24.22.3 推荐、26.13.1 可选；模型可选；依赖走 npm registry。

#### 0.3.17：Windows 细节修复

- 模型下载改为启动器内置 HTTPS，HF/hf-mirror 兜底，不依赖 `curl.cmd`；
- npm/dsh 的 `.cmd` 调用统一 `cmd.exe /d /s /c` + 引号，修复含空格路径。

#### 0.4.0：Rust 启动器正式接管 Windows

- Tauri/WebView2 + Rust 重写 Windows 启动器，约 11MB，不再携带 Chromium；
- 安装/卸载、自定义目录、自启动、模型下载/删除、代理下载、进度/取消、安装完成标记全部迁移；
- GitHub Release 同时保留 Electron 0.3.22 作为回退。

## 3. 演进过程与决策

### 阶段一：核心协议与本地事实源

先把 `episode`、`inbox`、`digest`、proposal 的数据边界定下来，再逐步加向量、摘要和保留。这样即使索引策略变化，事实源不受影响。

### 阶段二：DSH 桥接与设置页

插件最初承担采集和注入，随后扩展设置页、状态面板、定时、备份/导入/重建。插件保持“薄桥接”，避免把业务逻辑复制到 Host 侧。

### 阶段三：隔离、保留与可运维

工作区/可见性隔离、冷层/归档、备份/导入/换库、向量重建，把项目从“能搜”推进到“能长期用”。这些能力优先于更多平台入口。

### 阶段四：分发方式的三次迭代

1. **脚本/便携包**：实现快，但用户要解压、跑脚本，且目录移动会破坏服务路径；
2. **自包含安装器**：双击可用，但把 Node/模型/依赖全部打包，产物 650MB+，重复下载严重；
3. **环境管理启动器**：只带控制逻辑，Node/模型/依赖按需从官方源获取；Windows 首发 105MB，支持安装/卸载/配置/自启动。

### 关键取舍

| 取舍 | 选择 | 原因 |
|---|---|---|
| 云记忆 vs 本地 | 本地优先 | 隐私、离线、数据可带走 |
| 单一事实源 | episode | 索引可重建，避免多份事实冲突 |
| 纯向量 vs 混合 | FTS + 向量 + RRF | 中文精确词、时间/人物硬条件更稳 |
| 插件直接写库 vs HTTP | HTTP | 解耦 Host 与存储，便于其他框架接入 |
| 大安装包 vs 按需下载 | 按需 | 避免重复 Node/模型，减小首发体积 |
| 自动装所有桥接 vs 核心-only | 核心-only | 没有 CLI/适配器时不假装成功 |

### 经验教训

- 桌面安装器的“找 DSH”不能只靠 PATH；GUI 环境和包管理器路径差异很大。
- Windows `.cmd` 不能用普通 `spawn`/`shell:true` 处理含空格路径，必须显式走 `cmd.exe`。
- 体积问题不只是压缩率，而是“把运行时和模型当安装包内容”；应把**控制面**和**数据面**分开。
- 没有实机验证的安装器，只能算构建成功，不能算交付完成。

## 4. 未来演进方向

### P0：把 Windows 启动器做实

- 在真实 Windows 10/11 上验证：Node 下载、npm install、DSH 插件安装、启动、卸载、自启动；
- 增加下载断点/重试/哈希校验、代理设置、镜像切换；
- 安装状态机（未安装/部分安装/已安装/异常）与一键修复；
- 卸载提供“保留数据/删除数据”二选一；明确日志位置；
- Electron 代码签名，减少 SmartScreen；后续加自动更新/版本检查。

### P1：迁移 Linux/macOS

- 复用启动器逻辑，按平台下载 Node、写 systemd/LaunchAgent；
- 删除或降级旧的 700MB 安装器；
- macOS 原生 `.dmg` 与签名/公证；Linux AppImage 的 FUSE 兼容提示；
- 端口冲突、权限、防火墙、代理的跨平台测试。

### P1：桥接生态

- 为 MCP/Claude Code/Codex 等提供薄适配层，而不是复制 core；
- DSH Desktop 没有 CLI 时，支持直接写入 profile/插件目录；
- 插件安装失败的可视化诊断（CLI 路径、profile、权限）。

### P2：模型与检索

- 选择“使用已有模型目录”而不是重复下载；
- 模型哈希/版本校验、失败回退 FTS 的可观测提示；
- 多 embedding 模型、维度迁移、增量重建；
- 更好的中文分词/混合排序评估集。

### P2：数据与多端

- 静态加密/密钥管理、备份加密；
- 多设备同步与冲突解决（当前不做服务端同步）；
- 增量导出/导入、迁移工具、跨库审计；
- 保留策略的可解释报告和容量预测。

### P3：产品化

- 一键诊断报告（环境、服务、插件、日志）；
- 安装器/启动器的自动化 UI 测试与真实 Windows runner；
- 版本升级/回滚通道；
- 更完整的公开 API/SDK 文档。

## 5. 当前边界与风险

- Windows 启动器通过 CI 构建，但尚未在真实 Windows 桌面完整点测；这是当前最大交付风险。
- Linux/macOS 仍是 0.3.15 自包含安装器，产物大、依赖重复。
- DSH Desktop 若无 `dsh` CLI，当前只能安装核心服务，不能自动装桥接。
- 其他框架目前只有 HTTP core，没有官方适配器。
- 安装器/启动器未签名；SmartScreen/Gatekeeper 会提示。
- 本地 SQLite 单机模型，不提供多端同步或多人并发写入。
- 向量模型缺失时自动 FTS，但语义召回会下降。

## 6. 关键文件索引

| 路径 | 内容 |
|---|---|
| `src/db.mjs` | schema、FTS、向量表、迁移 |
| `src/service.mjs` | ingest/context/proposal/批处理领域逻辑 |
| `src/extract.mjs` / `src/llm.mjs` | 规则/LLM 抽取与质量门 |
| `src/text.mjs` / `src/embedding.mjs` | bigram FTS、Qwen3、RRF |
| `src/schedule.mjs` / `src/runtime.mjs` | 夜间批次、运行时配置 |
| `src/maintenance.mjs` / `src/export.mjs` / `src/import.mjs` | 备份、导出、导入、换库 |
| `bin/install.mjs` | 凭据、插件、服务、自启动安装 |
| `adapters/dsh/plugin/index.js` | DSH 采集/注入/工具/设置 |
| `packaging/launcher/main.mjs` | Windows 启动器环境/服务管理 |
| `packaging/desktop/` | Linux/macOS 旧安装器与 portable payload 构建 |
| `.github/workflows/build.yml` | 插件、启动器、Linux/macOS 安装器、Release |

更细的使用说明见 [README.md](README.md)、[INSTALL.md](INSTALL.md)、[packaging/launcher/README.md](packaging/launcher/README.md)、[CHANGELOG.md](CHANGELOG.md)。
