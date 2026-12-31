# memory-core

[中文](README.md) | [English](README.en.md)

## 项目介绍

memory-core 是一个**本地优先的个人记忆服务**。它独立运行在本机，负责保存、检索、摘要和备份记忆；DSH 插件只是它的一个桥接入口，负责把对话写进服务、在会话首步取回相关记忆，并提供 `memory_search` / `memory_health` 工具。

```text
DSH ──插件桥接──▶ http://127.0.0.1:7801 ──▶ memory-core
                                             ├─ SQLite / FTS5
                                             ├─ Qwen3 ONNX 向量
                                             └─ 摘要 / 冷层 / 备份
```

### 能做什么

- **自动采集**：`turn/end` 把 user/assistant 文本写入对应工作区，消息 ID 幂等；
- **首步注入**：会话开始时注入核心记忆、最近摘要和带出处的相关情节；
- **混合检索**：FTS5 + Qwen3-Embedding 向量，RRF 融合；时间/人物/地点硬条件优先走 SQL；
- **记忆分层**：热层 → 冷层 → 归档，只改层级，不删除；`0` 表示永不归档；
- **完整运维**：设置页可调定时/批次、保留策略、备份、导入、一键换库和向量重建；
- **本地优先**：数据库、模型和备份都在本机；令牌放 DSH 凭据，不写进配置。

### 组成部分

| 组件 | 作用 |
|---|---|
| `memory-core` 服务 | 本地 HTTP 服务，默认 `127.0.0.1:7801`；拥有 SQLite、向量、摘要和备份 |
| DSH 插件 `dsh-memory-core` | DSH 的采集/注入/工具/设置页桥接；停用插件不会删除记忆 |
| Windows 启动器 | portable `.exe`，按需下载 Node/模型/依赖，管理服务与自启动 |
| Linux/macOS 安装器 | 现有 Electron 安装器；后续迁移到同一启动器思路 |

### 依赖

| 依赖 | 说明 |
|---|---|
| **DSH** | 需要 Web profile 的 DSH；插件当前 `engines.dsh` 为 `^0.3.0-rc.2` |
| **Node.js** | **24.22.3+（24 LTS 线）或 26.13.1+（26 LTS 线）**，当前构建使用 24.24.0 |
| **npm** | 手动安装或从源码构建时需要 |
| **Qwen3-Embedding-0.6B** | 可选；q8 ONNX 约 601MB。缺失时自动退回 FTS，服务仍可用 |
| 磁盘 | 含模型和依赖约 1.3GB；不含模型约 700MB |
| 网络 | 首次安装 npm 依赖和下载模型时需要 |

启动器/安装器支持 Windows x64、Linux x64、macOS arm64。Linux 也可直接从源码运行。

### 怎么用

Windows 新用户使用 **v0.4.0 Release 的 `memory-core-launcher-rust-windows-x64.exe`**：双击启动器，先检查/下载 Node，再点“安装/更新并启动”。Rust 启动器不再内置 Node/模型/依赖，按需从官方源下载；Electron 版 `memory-core-launcher-0.3.22-*.exe/.zip` 保留为回退；Linux/macOS 仍使用现有安装器。

代码签名需要自己的 Windows 证书；CI 配置与申请说明见 [SIGNING.md](SIGNING.md)。

源码使用、常驻服务（systemd / launchd / supervisor）见 [INSTALL.md](INSTALL.md)；安装器构建细节见 [packaging/desktop/README.md](packaging/desktop/README.md)。

当前架构、版本演进和后续路线图见 [ARCHITECTURE.md](ARCHITECTURE.md)。

## 快速开始

下面按“从未接触过这个项目”的顺序来。Windows 用启动器；Linux/macOS 用安装器。只有启动器/安装器不可用时才看手动步骤。

### 0. 准备 DSH

先确认 DSH 已经安装，并且使用 Web profile：

```sh
dsh --version
```

Windows 启动器会检测系统 Node；没有时可从 nodejs.org 下载 24.22.3（推荐）或 26.13.1。手动从源码运行需要 **Node 24.22.3+（24 LTS 线）或 26.13.1+（26 LTS 线）**。

### 1. 下载启动器/安装器

打开最新的 [v0.4.0 Release](https://github.com/stacktime/memory-core/releases/tag/v0.4.0)，按系统下载：

| 系统 | 文件 |
|---|---|
| Windows x64 | `memory-core-launcher-rust-windows-x64.exe` |
| Linux x64 | `memory-core-setup-0.3.15-linux-x86_64.AppImage` |
| macOS arm64 | `memory-core-setup-0.3.15-macos-arm64.zip`（解压后得到 `Memory Core.app`） |

安装器目前未签名：Windows 可能弹 SmartScreen，macOS 可能弹 Gatekeeper，Linux 可能需要先 `chmod +x`。

### 2. 打开启动器/安装器

- **Windows**：双击 `memory-core-launcher-rust-windows-x64.exe`；在启动器里先“检查环境”，缺 Node 就点“下载/切换 Node”，再安装；
- **Linux**：给 AppImage 可执行权限后双击；如果系统缺 FUSE，可用 `./memory-core-setup-*.AppImage --appimage-extract-and-run`；
- **macOS**：解压 zip，双击 `Memory Core.app`；若被拦截，右键 → 打开。

Windows 启动器会自动扫描 `dsh`，失败时可手动选择 `dsh.exe`/`dsh.cmd`；也可先只安装核心服务。Linux/macOS 安装器会检查 PATH。

### 3. 点击安装并启动

Windows 启动器会：

1. 从 nodejs.org 下载 Node（或使用合规的系统 Node）；
2. 从 GitHub 下载 core 源码和插件，依赖从 npm registry 安装；
3. 可选下载 Qwen3 模型（601MB）；跳过则 FTS；
4. 写入/复用 `MEMORY_CORE_TOKEN`，安装 DSH 插件；
5. 启动 core，检查 `/v1/health`；自启动由启动器开关控制。

Linux/macOS 安装器仍会自动复制内置 Node/依赖/模型并注册服务。

### 4. 验证服务

```sh
curl -s http://127.0.0.1:7801/v1/health
```

应看到类似：

```json
{"ok":true,"service":"memory-core","episodes":0,"vector":"ready"}
```

`vector: ready` 表示模型加载成功；如果显示 `unavailable`，服务仍可用，只是暂时走 FTS。

### 5. 连接 DSH

刷新 DSH 页面，打开 **设置 → Memory Core**：

- 状态点应为绿色；
- 能看到 episode、向量索引、inbox、人物、工作区等计数；
- 如果红色/401，检查 DSH 凭据 `MEMORY_CORE_TOKEN` 与 core 的 token 是否一致。

### 6. 第一次对话

在同一工作区聊几轮，例如：

1. “记住：我下周三要去医院。”
2. 结束当前回合；
3. 再问：“我下周三要做什么？”

插件会在下一回合首步注入相关记忆，也可以让模型调用 `memory_search`。当天的 inbox 内容通常可以立即被 `kind='raw'` 搜到；正式 episode 由夜间批次整理。

### 7. 先做一次备份

设置页 → **备份与维护** → **立即导出备份**。备份默认在 memory-core 的 `data/exports/`，包含完整 SQLite 快照和 JSONL。

---

### 启动器/安装器不可用时：源码手动启动

#### 1. 安装依赖

```sh
cd memory-core
npm install
```

项目自带 `.npmrc` 的 `ignore-scripts=true`，用于绕开 `onnxruntime-node` 安装脚本的 build-list 下载；它自带 Linux x64 二进制，文本推理不依赖 sharp。

#### 2. 准备模型（可选）

```sh
npm run fetch:model
```

Qwen3-Embedding-0.6B q8 约 601MB。跳过也可以，服务会退回 FTS。

#### 3. 设置 token 并启动

```sh
export MEMORY_CORE_TOKEN='换成一串随机值'
npm start
```

默认监听 `http://127.0.0.1:7801`。然后在 DSH 凭据里创建同名 `MEMORY_CORE_TOKEN`，值保持一致；没有凭据 UI 时，在启动 DSH 前导出同名环境变量。

#### 4. 安装插件

```sh
cd adapters/dsh/plugin
npm pack
dsh plugin --profile web add ./dsh-memory-core-0.4.0.tgz
```

刷新 DSH 页面，回到 **设置 → Memory Core**。

#### 5. 常驻服务

Linux/macOS 的 systemd/launchd 配置、参数和日志见 [INSTALL.md](INSTALL.md)。

### 遇到问题

| 现象 | 先检查 |
|---|---|
| 页面红色 / 401 | core 是否启动、token 是否与 DSH 凭据一致 |
| 找不到 `dsh` | 安装 DSH，或把它的 bin 目录加入 PATH |
| `vector: unavailable` | 模型文件是否在 `data/models/qwen3-embedding-0.6b`；FTS 仍可用 |
| 有对话但搜不到 | 是否同一工作区（按 cwd 隔离）、采集开关是否打开、回合是否结束 |
| Linux AppImage 打不开 | 缺 FUSE 时用 `--appimage-extract-and-run`，或使用源码启动 |
| macOS 提示损坏/未验证 | 右键 → 打开；这是未签名安装器的 Gatekeeper 提示 |

## 模型配置

默认 `llm.enabled=false`，即规则抽取。要启用 LLM，在 `config/local.json` 写（该文件已 gitignore）：

```json
{
  "llm": {
    "enabled": true,
    "baseUrl": "http://127.0.0.1:8080/v1",
    "model": "your-model",
    "apiKeyEnv": "YOUR_API_KEY",
    "apiKeyFile": "",
    "apiKeyName": "YOUR_API_KEY",
    "timeoutMs": 60000,
    "maxTokens": 2000
  }
}
```

密钥解析顺序：`apiKey` 字面值 → `apiKeyEnv` 环境变量 → `apiKeyFile` 里 `apiKeyName` 对应的值。

## API

| 方法 | 路径 | 作用 |
|---|---|---|
| GET | `/v1/health` | 健康检查（无需 token） |
| POST | `/v1/ingest` | 入站消息，按 `channel+conversationId+message.id` 幂等 |
| POST | `/v1/context` | 取 `rules + snapshot + retrieved[] + citations`，带 token 预算 |
| POST | `/v1/propose` | 写记忆提案（core / episode_update / seal） |
| POST | `/v1/decision` | accept / reject 提案 |
| GET | `/v1/stats` | 服务与记忆计数（episode/inbox/person/digest、最近批次） |
| GET | `/v1/episode/:id` | 读一条情节（含 source、persons） |
| GET | `/v1/person/:id/timeline` | 人物时间线（id 或 canonical 名） |
| POST | `/v1/admin/run-batch` | 同步跑一次批次（小批量/测试） |
| POST | `/v1/admin/run-batch?async=1` | 异步启动，立即返回 `batchId` |
| GET | `/v1/admin/batch/:id` | 查批次状态与统计 |
| GET | `/v1/admin/schedule` | 查调度状态、上次/下次运行 |
| GET | `/v1/admin/config` | 读取运行时可配置项（定时/批次/检索） |
| PATCH | `/v1/admin/config` | 修改并持久化运行时配置，立即重排定时器 |

所有写接口需要 `Authorization: Bearer <token>`。

## 核心设计

1. **episode 是唯一事实源。** 向量、图、摘要都是派生索引，可丢可重建。
2. **能回读的引用，不能回读的复制。** DSH 只存 `session + message id`；外部 IM 平台历史不可回查，适配器可另存原文副本（后续加 `raw_store`）。
3. **可见性先于检索。** `private` / `group:<id>` / `public` 在 SQL 里硬过滤；群聊与公开发言永远拿不到私密记忆。
4. **中文 FTS 用 bigram。** FTS5 `unicode61` 对中文不分词，所以入库时把标题/摘要/地点/人物展开成二字组合；查询同样展开，用 OR 匹配。
5. **精确条件先走 SQL。** 时间、人物、地点是硬条件；只有事件/项目类查询才走向量/全文。
6. **预算硬上限。** 默认 2500 token，先保核心记忆和摘要，再按条塞检索结果。
7. **写入只提案。** 核心记忆接受后才落库；封存（seal）代替删除。
8. **抽取有质量门。** `worth_remembering`、证据引文必须逐字出现在对话里、人物/地点必须在转写文本里出现、密钥模式直接丢弃、低置信/低重要性丢弃。
9. **反思结构化。** 存 `decision / reason / alternatives / outcome`，不存原始思维链。
10. **摘要按可见性隔离。** `digest` 带 `visibility`，群聊摘要不会进私聊快照。
11. **批次可异步。** 长批次用 `?async=1` 启动、轮询 `/v1/admin/batch/:id`，避免 HTTP 头超时；`batch_run` 里超过 10 分钟的 running 会在启动时标为 `aborted`。
12. **LLM 有重试。** `response_format=json_object` + 最多 2 次重试 + 第二次放宽 token；仍失败才退回规则抽取。
13. **工作区隔离。** `episode` 与 `digest` 带 `workspace_key`；DSH 插件传 `session.header.cwd`，检索只返回同工作区。旧库里 `workspace_key=''` 的历史数据不会出现在新工作区，需要重新导入或手工迁移。
14. **快速索引。** 未跑批次的 pending inbox 也建 FTS，`/v1/context` 会先给最多 2 条 `kind='raw'` 的原始消息；批次完成后由正式 episode 取代，避免提前切段产生重复。
15. **保留策略。** 默认 90 天进冷层（详情移入 `episode_cold`，摘要与索引保留），365 天归档（只改层级，不删除）；归档天数填 0 即无上限。默认检索只看 active，提到“很久以前/翻旧账/老记忆”时包含冷层与归档。
16. **混合检索。** 无时间/人物/地点硬条件时，FTS top 30 与向量 top 30 用 RRF 融合；硬条件仍先走 SQL。查询与文档都用 Qwen3 最后一层 token 池化，向量归一化后余弦检索。

## 调度

`config/default.json`：

```json
"batch": {
  "schedule": { "enabled": true, "at": "03:00", "catchUp": true }
}
```

- 每天 `03:00`（按 `timezoneOffsetMinutes`）跑一次；进程重启后若上次成功早于最近一次计划点，会在 500ms 后补跑。
- 首次启动且没有积压时，把基线设为现在，不会立刻空跑。
- 防重入：同一时间只跑一个批次；手动批次与调度批次互斥。

## 导入 DSH 历史

```sh
node adapters/dsh/import-sessions.mjs --dry-run
node adapters/dsh/import-sessions.mjs
```

读取 `$DSH_HOME/sessions/**/session.v4.jsonl.zstd`，只取 `user/message` 与 `assistant/message` 的 text 块，跳过系统注入与工具噪声；幂等消息 id 为 `dsh:<seq>`。导入完成后默认异步触发批次并轮询到结束。

实测（本机 12 个会话、283 条消息）：

```
46 个情节段 → 37 个情节、9 条被质量门丢弃
0 降级、0 错误、34 条反思
约 6.5 分钟，prompt 90.5K / completion 47.5K tokens
```

## 向量检索（Qwen3-Embedding）

默认启用 **Qwen3-Embedding-0.6B** 的 q8 ONNX，本地 CPU 推理，1024 维：

- 模型目录：`data/models/qwen3-embedding-0.6b`（约 601MB）；
- 依赖：`@huggingface/transformers`（`npm install`）；
- 索引：批次或服务启动时给缺向量的 episode 补；向量存 `episode_embedding` 的 Float32 BLOB；
- 检索：FTS + 向量候选各 30 条，RRF 融合；余弦阈值 0.25；
- 模型缺失：自动退回 FTS，`/v1/health` 的 `vector` 会显示 `unavailable`。

官方 Hugging Face 在本机 403，用镜像下载：

```sh
BASE=https://hf-mirror.com/onnx-community/Qwen3-Embedding-0.6B-ONNX/resolve/main
DATA=data/models/qwen3-embedding-0.6b
mkdir -p "$DATA/onnx"
for f in config.json tokenizer.json tokenizer_config.json special_tokens_map.json added_tokens.json vocab.json merges.txt; do
  curl -fL --retry 5 --retry-all-errors "$BASE/$f" -o "$DATA/$f"
done
curl -fL --retry 10 --retry-all-errors -C - "$BASE/onnx/model_quantized.onnx" -o "$DATA/onnx/model_quantized.onnx"
```

## 整库导出/备份

```sh
npm run export
# 或
node bin/export-db.mjs --db /path/to/memory.db --out ./data/exports/manual
```

每次生成一个目录（默认 `data/exports/export-<timestamp>`，目录 700、文件 600）：

- `memory-snapshot-*.db`：`VACUUM INTO` 的一致性 SQLite 快照，包含所有表与向量；
- `memory-export-*.jsonl`：一行一条记录，`{table,row}`，向量为 base64，便于检查/迁移；
- `manifest-*.json`：schema 版本、各表计数、JSONL SHA-256 与字节数。

**恢复**：停止 `memory-core`，备份现有库，把快照复制为配置里的 `db.path`（通常是 `data/memory.db`），删除残留的 `-wal`/`-shm`，再启动。JSONL 用于审计与未来导入工具。

备份含完整记忆与 inbox，按敏感数据保管；不要把导出目录提交到仓库。

设置页的“备份与维护”卡片也能手动导出、展示最近 5 次备份、导入新库并一键切换重启；向量重建同样可以在卡片里触发并查看进度。

## 桌面安装包

```sh
npm run build:desktop:all
```

这条命令只构建 portable payload；真正发布物由 `packaging/desktop/installer` 的 Electron 安装向导产出，在 `dist/installer/`：Windows `.exe`、macOS `.zip`（内含 `.app`）、Linux `.AppImage`。构建步骤和目录说明见 [packaging/desktop/README.md](packaging/desktop/README.md)。

推 `v*` tag 时，[.github/workflows/build.yml](.github/workflows/build.yml) 会自动构建插件 tgz 和三平台安装器，并创建 GitHub Release；手动 `workflow_dispatch` 则只上传 artifacts。

## 导入导出

导入默认只做 dry-run，先校验 manifest + JSONL SHA-256；`--apply` 只写**新库**，不会覆盖正在使用的库：

```sh
npm run import -- ./data/exports/export-1797911570586
npm run import -- ./data/exports/export-1797911570586 --db ./data/restored.db --apply
```

可选 `--no-vectors`（导入后重建向量）、`--no-inbox`、`--no-audit`。导入会保留 episode/冷层/人物/摘要/工作区/状态，并重建 `episode_fts` 与 `inbox_fts`。

**切换**：停止 memory-core → 备份当前库 → 把 `restored.db` 复制为配置里的 `db.path` → 删除残留 `-wal`/`-shm` → 启动。导入到新库而不是原地覆盖，是为了避免把正在读写的库写坏。

设置页导入后可直接点“切换并重启”：core 会备份当前库、退出旧进程、原子换入新库、清理 `-wal/-shm`，再拉起服务；新服务健康检查失败时自动恢复旧库。

## 向量重建（模型升级）

```sh
npm run rebuild:embeddings -- --dry-run
npm run rebuild:embeddings -- --apply
```

- `--db` 指定库，`--batch-size` 调批大小，`--no-backup` 跳过备份；
- dry-run 对比当前 `model/dim` 与库里的向量，报告缺失/过期条数；
- apply 先 `VACUUM INTO` 备份，再分批重算；已处理的行立刻换成当前模型，未完成的旧行被 `vectorSearch` 的 `model/dim` 过滤忽略，不会混算；
- 全部成功后才删除旧模型行；失败可重跑，按缺失/过期续跑；
- 适用：换模型、换维度、换 dtype、换文档表示、模型文件 revision 更新、向量损坏。

当前库 dry-run 结果：

```
current: qwen3-embedding-0.6b / 1024
vectors: 44 x qwen3-embedding-0.6b / 1024
needsRebuild: 0
```

## 人物线索

查询时的人物硬过滤不再只依赖 `knownPersons` 种子表：`context` 会先从**当前工作区 + 当前可见性**的 episode 关联里取 `person.canonical` 和 `aliases_json`，别名会映射回 canonical；名单外的新人只要已入库，也能触发“小王/王小明”这类精确人物过滤。`knownPersons` 仍作为规则抽取、LLM prompt 和查询补漏的种子。`knownPlaces` 目前仍是固定地点种子。

## DSH 插件（已实测安装）

可安装的 Host bundle 在 [adapters/dsh/plugin](adapters/dsh/plugin)，当前版本 **0.4.0**：

```sh
cd adapters/dsh/plugin
npm pack
dsh plugin --profile web add ./dsh-memory-core-0.4.0.tgz
```

也可以走 **Plugins → Add plugin** 选目录。安装后：

- bundle 行 `memory-core-bridge` 处于启用状态；
- 模型工具里出现 `memory_health` 与 `memory_search`；
- 会话首步注入 `memory-core:rules` 与一条带引用的 `<memory-context>`；
- `turn/end` 把新消息按 200 条分片写入 `/v1/ingest`，消息 id 统一为 `dsh:<seq>`，与历史导入幂等。
- 设置页顶部显示服务状态、情节数、待处理 inbox、人物（全局）、非空工作区、摘要数、最近批次与最近摘要；插件另提供只读状态路由 `/api/dsh-memory-core/status`。
- 状态点为绿色（已连接无告警）/ 黄色（已连接但有告警）/ 红色（未连接）；告警原因列在下方。
- 设置页“定时与批次”可改夜间批次开关、执行时间、补跑、切段间隔、单段最大消息、上下文预算与召回条数；保存后写 `data/runtime.json` 并立即重排定时器，无需重启。

注意：采集只落到 inbox，**要等一次批次（夜间 03:00、服务重启补偿或手动 `POST /v1/admin/run-batch`）才会变成可检索的 episode**。插件不主动触发 LLM 批次，避免每轮都产生抽取成本。

实测（本机 DSH 0.3.0-rc.2）：

```
install_bundle → application: applied
memory_health → Memory Core: ok, episodes=44
memory_search("记忆插件 设计 方案") → 3 条带 citation 的情节
```

配置在 `adapters/dsh/plugin/cordis.patch.yml`：`baseUrl`、`tokenRef`、`capture`、`injectSnapshot`、`timeoutMs`。服务离线时插件仍加载，工具返回失败原因，注入自动跳过。

卸载：

```sh
dsh plugin --profile web remove dsh-memory-core
```

## 外部适配器

本仓库只包含 memory-core 与 DSH 桥接，不包含 IM / 内容平台适配器。记忆插件不感知渠道，也不携带平台凭据；其他入口不在当前实现范围内。

## 当前限制

- LLM 不可用时退回规则抽取（`extraction='rule'`），指标会记在 `batch_run.stats_json` 和 `extraction_log`。
- 向量默认启用；模型缺失或加载失败时自动退回 FTS（`/v1/health` 显示 `unavailable`）。
- 调度是进程内定时器：服务没运行就不跑，靠启动补偿兜底；不是系统级 cron。
- DSH 桥接插件已实现；本仓库不包含渠道适配器，外部入口应独立成包。
- token 数是估算（`charsPerToken=1.5`），不是真实 tokenizer。

## 目录

```
src/
  schema.mjs    入参校验
  db.mjs        SQLite schema / migration
  text.mjs      bigram、时间解析、线索检测、切段
  embedding.mjs Qwen3 ONNX 加载、last-token 池化、归一化
  export.mjs    一致性快照 + JSONL 导出
  import.mjs    manifest/checksum 校验、导入新库、重建 FTS
  rebuild.mjs   向量缺失/过期检测与分批重建
  service.mjs   ingest / batch / context / propose / decide
  http.mjs      路由与鉴权
adapters/
  fake/         20 条固定事件 + seed 脚本
  dsh/          DSH 历史导入 + 可安装插件（plugin/）
test/
  contract.test.mjs
```

## 下一步

1. 采集后快速建索引：不必等夜间批次也能搜到当天内容。
2. 记忆导出/备份与跨设备同步（仍属于记忆层，不涉及渠道）。
3. 向量索引重建/模型升级工具。
