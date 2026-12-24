# DSH 适配器（骨架，P1）

可安装的 Host bundle 在 [`plugin/`](plugin)：`npm pack` 后用 `dsh plugin --profile web add ./dsh-memory-core-0.3.12.tgz` 安装。本文件说明实时钩子的映射；`plugin/index.js` 是实际实现。

## 先导入历史

在写实时插件之前，可以先把已有会话灌进 core 验证：

```sh
node adapters/dsh/import-sessions.mjs --dry-run
node adapters/dsh/import-sessions.mjs
```

- 读取 `$DSH_HOME/sessions/**/session.v4.jsonl.zstd`（Node 24 原生 zstd）。
- 只取 `user/message` 与 `assistant/message` 的 `text` 块；跳过 `agent-instructions`、`runtime-context`、`skill-catalog`、`time-context`、`compaction`。
- 默认跳过 `source.kind=agent-message`（子 agent 转述），需要时加 `--include-agent-messages`。
- 幂等：消息 id 用 `dsh:<seq>`，重复导入只会增加 `duplicates`。

## 映射

| DSH 位置 | 调 memory-core | 备注 |
|---|---|---|
| `turn/end` 或回合结束 | `POST /v1/ingest` | 把本回合的 user/assistant 消息归一化；`conversationId` = session id；`message.id` = seq 或稳定 id |
| 首轮请求前 | `POST /v1/context` | `rules` 注册成稳定 `systemPrompt.section()`；`snapshot` 作为首轮快照消息 |
| 用户提到过去/人物/地点/事件 | 同上 | 把 `retrieved[]` 用 `agent.inject()` 或 pre-step 注入，带 citation |
| compaction 之后 | 再取一次 `context` | 重新注入 snapshot + 当前情节指针，防止压缩后失忆 |
| 用户说“记住/别记” | `POST /v1/propose` + UI/命令 decision | 核心记忆只提案，不自动写全局 |

## 注意

- `rules` 的文本必须恒定，否则每天改系统提示会破坏 KV 缓存。
- `snapshot` 放消息流，不要每天重写 section。
- 注入预算由 core 控制，DSH 侧不要再加料。
- 群聊/公开场景的可见性由适配器传入，core 会硬过滤。

## 最小用法

```js
import { MemoryCoreClient } from './client.mjs'
const memory = new MemoryCoreClient({ token: process.env.MEMORY_CORE_TOKEN })
const pack = await memory.context({
  conversationId: session.id,
  recentMessages: [{ role: 'user', text: '前天中午我们做了什么' }],
})
```
