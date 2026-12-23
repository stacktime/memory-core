# memory-core

[中文](README.md) | [English](README.en.md)

本地优先的个人记忆服务。目标：一条 episode 作为唯一事实源，FTS5 + 本地向量混合检索，按工作区/可见性隔离，夜间批次生成摘要。

当前是 **P1**：核心服务无框架依赖，Node 原生 `node:http` + `node:sqlite`；向量用 `@huggingface/transformers` + 本地 ONNX（无外部 API）；LLM 抽取 + 质量门 + 结构化反思 + 按可见性隔离的摘要；没有 LLM 时自动退回规则抽取。

DSH 插件已打包并实测安装，当前版本 **0.3.10**。令牌使用命名引用 `MEMORY_CORE_TOKEN`，不写进配置；插件带设置页、状态面板、定时、保留策略、备份/导入与向量重建。

安装、常驻服务与桌面包说明见 [INSTALL.md](INSTALL.md) 与 [packaging/desktop/README.md](packaging/desktop/README.md)。

## 快速开始

要求 Node **24.22.3+（24 LTS 线）或 26.13.1+（26 LTS 线）**，与 DSH 0.3.0-rc.1 对齐；当前使用 24.24.0。先安装依赖（`@huggingface/transformers`），并准备本地 Qwen3 模型（见“向量检索”）。

新用户推荐直接跑安装脚本：

```sh
./install.sh
```

它会安装依赖、可选下载模型、写入 DSH 凭据、安装插件并注册常驻服务；参数和 systemd/launchd/fallback 说明见 [INSTALL.md](INSTALL.md)。

开发者手动流程：

```sh
npm install
```

项目自带 `.npmrc` 设置 `ignore-scripts=true`：`onnxruntime-node` 的安装脚本会尝试下载 build list（本机会被 302 拦截），但它自带 Linux x64 二进制，跳过脚本即可；`@huggingface/transformers` 的文本推理不依赖 sharp。

```sh
cd memory-core
npm start                      # http://127.0.0.1:7801

# 另一个终端：灌 20 条演示事件并跑一次夜间批次
MEMORY_CORE_TOKEN=change-me npm run seed

curl -s -X POST http://127.0.0.1:7801/v1/context \
  -H 'authorization: Bearer change-me' \
  -H 'content-type: application/json' \
  -d '{"channel":"dsh","conversationId":"session-movie","conversationKind":"private","recentMessages":[{"role":"user","text":"前天中午我们做了什么"}]}'
```

测试：

```sh
npm test
```

单独验证抽取提示词（会真实调用一次模型）：

```sh
npm run smoke:llm
```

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
2. **能回读的引用，不能回读的复制。** DSH 只存 `session + message id`；微信/QQ 这类平台历史不可回查，适配器可另存原文副本（后续加 `raw_store`）。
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

产物在 `dist/desktop/`：Linux `.tar.gz`、Windows `.zip`、macOS `.tar.gz`，内置 Node、依赖、模型和插件 tgz。解压到固定目录后运行对应安装脚本即可；详见 [packaging/desktop/README.md](packaging/desktop/README.md)。

推 `v*` tag 时，[.github/workflows/build.yml](.github/workflows/build.yml) 会自动构建插件 tgz 和三个桌面包，并创建 GitHub Release；手动 `workflow_dispatch` 则只上传 artifacts。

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

可安装的 Host bundle 在 [adapters/dsh/plugin](adapters/dsh/plugin)，当前版本 **0.3.10**：

```sh
cd adapters/dsh/plugin
npm pack
dsh plugin --profile web add ./dsh-memory-core-0.3.10.tgz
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

本仓库不包含任何 IM / 内容平台适配器。未来的 QQ、企业微信、B 站入口应当作为**独立包/独立进程**，通过 `POST /v1/ingest` 与 `POST /v1/context` 接入；记忆插件不感知渠道，也不携带平台凭据。渠道自己的验签、限流、回复与审核留在各自仓库。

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
