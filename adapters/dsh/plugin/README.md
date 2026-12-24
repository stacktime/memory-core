# dsh-memory-core

[中文](README.md) | [English](README.en.md)

把运行中的 `memory-core` 服务桥接进 DeepSeek Harness 的 Host bundle。

## 它做什么

- 注册稳定的 `memory-core:rules` 系统段。
- 增加 `memory_health` 与 `memory_search` 两个模型工具。
- 在 `turn/end` 时把新的 user/assistant 文本写入 `memory-core`（消息 id 幂等）。
- 在会话首步注入一条有界的 `<memory-context>`，含核心记忆、最近摘要与带出处的相关情节。
- `memory-core` 离线时 bundle 仍保持加载；采集跳过，工具返回连接失败原因。

## 要求

`memory-core` 必须在运行（默认 `http://127.0.0.1:7801`）。访问令牌**不写进配置**：插件用命名引用 `MEMORY_CORE_TOKEN`，从 DSH 凭据服务或启动环境解析。

## 配置

```yaml
- insert:
    - id: memory-core-bridge
      name: dsh-memory-core
      config:
        baseUrl: http://127.0.0.1:7801
        tokenRef: MEMORY_CORE_TOKEN
        capture: true
        injectSnapshot: true
        timeoutMs: 2000
```

- `capture`：是否采集 DSH 回合。
- `injectSnapshot`：是否在首步注入记忆上下文。
- `timeoutMs`：单次请求超时；失败时跳过注入，不阻塞回合。
- `tokenRef`：凭据引用名，默认 `MEMORY_CORE_TOKEN`；每次请求前解析，轮换后立即生效。

令牌设置方式（二选一）：

- DSH 凭据服务里保存 `MEMORY_CORE_TOKEN`（推荐，UI 可显示“已配置”，不写入配置文件）；
- 启动 DSH 前导出同名环境变量。

## 安装（本地包）

```sh
cd memory-core/adapters/dsh/plugin
npm pack
dsh plugin --profile web add ./dsh-memory-core-0.3.12.tgz
```

也可以走 **Plugins → Add plugin** 选择包目录。

插件详情页包含中英文说明与一张无文字的示意图（`docs/preview.svg`）。

## 设置页

安装后**刷新一次页面**（新客户端 bundle 需要被页面加载）。之后：

- **Plugins → Memory Core bridge** 行会出现“配置”；
- 设置里也会出现 **Memory Core** 一节。

可编辑 `baseUrl`、`tokenRef`、`capture`、`injectSnapshot`、`timeoutMs`。保存通过 `configForms` 写入 profile 配置；令牌值不经过表单，只填引用名。

开关为左右拨动样式（开=绿色、关=灰色），标题与开关同行对齐；每个设置项标题旁的 `?` 悬浮会解释它的含义和影响范围。

页面顶部还会显示服务状态与数据量：已连接/未连接、活跃情节/总情节、待处理 inbox、人物（全局）、非空工作区、摘要数、最近批次、最近摘要；数据来自只读路由 `/api/dsh-memory-core/status`。采集按 `session.header.cwd` 写入工作区并隔离检索。

状态点颜色：绿色=已连接且无告警；黄色=已连接但有诊断告警（最近批次失败/中止、LLM 抽取降级、尚未生成摘要）；红色=未连接。告警原因会列在状态点下方。

**快速索引**：`turn/end` 写入 inbox 后，未跑批次的 pending 消息也会被 inbox FTS 检索到，`memory_search` 结果里 `kind='raw'`；批次完成后由正式 episode 取代。

## 定时与批次

设置页的“定时与批次”卡片可改：

- 夜间批次开关；
- 执行时间 `HH:MM`；
- 错过补跑；
- 切段间隔（分钟）；
- 单段最大消息数；
- 上下文预算（token）；
- 召回情节数。

保存后写入 core 的 `data/runtime.json` 并立即重排定时器，不需要重启服务；令牌与数据库路径不在这个页面里。

## 保留策略

设置页的“保留策略”卡片可改：

- 热层天数（默认 90）；
- 归档天数（默认 365；填 0 = 无上限，对应 `archiveAfterDays=null`）。

超过热层天数后，完整正文移到冷层保存，标题、摘要和出处仍保留；超过归档天数只标记为归档，**永远不会删除**。归档天数填 0 表示永不归档。默认检索只看 active；提到“很久以前 / 翻旧账 / 老记忆”时会自动包含冷层与归档。

## 备份与维护

设置页新增“备份与维护”卡片：

- **立即导出备份**：调用 core 的 `POST /v1/admin/export`，生成一致性快照 + JSONL；下方列出最近 5 次备份的时间、episode/向量数和 JSONL 大小。
- **导入备份**：同时选择导出的 `manifest-*.json` 与 `memory-export-*.jsonl`，校验后导入到新库，不会覆盖当前库；页面显示目标路径和条数。
- **切换并重启**：导入完成后可一键停服、备份当前库、换入新库、清理 `-wal/-shm` 并重启；失败会自动恢复旧库。
- **向量重建**：读取当前 model/dim 与缺失/过期数量；点击按钮启动后台任务，显示进度；完成后刷新状态。

导出、导入、切换和重建都走插件代理，令牌仍只在 Host 侧解析。

## 限制

- 只采集文本块；工具调用、推理、图片、系统注入上下文都跳过。
- 采集发生在 `turn/end`；进程崩溃可能丢失该回合尾部（下一回合会从上次 watermark 重试）。
- 采集的消息先落到 inbox，**要跑一次批次（夜间、启动补偿或手动 `POST /v1/admin/run-batch`）才可检索**。
- 插件不负责启动或管理 `memory-core` 进程。
