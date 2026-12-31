# memory-core

[中文](README.md) | [English](README.en.md)

## Project overview

Memory Core is a **local-first personal memory service**. It runs independently on your machine and owns storage, retrieval, summaries, retention, and backups. The DSH plugin is one bridge: it captures turns, injects relevant memories on the first step, and exposes `memory_search` / `memory_health`.

```text
DSH ──plugin──▶ http://127.0.0.1:7801 ──▶ memory-core
                                         ├─ SQLite / FTS5
                                         ├─ Qwen3 ONNX vectors
                                         └─ digests / cold tiers / backups
```

### Capabilities

- capture `turn/end` user/assistant text into the workspace, with idempotent message IDs;
- inject core memory, recent digests, and cited episodes on the first step;
- hybrid FTS5 + Qwen3 vector retrieval; hard time/person/place cues still use SQL;
- `active → cold → archived` retention (tier changes only, never deletion);
- settings for schedule, retention, backup, import, one-click DB switch, and vector rebuild;
- local data and DSH-credential tokens; no cloud memory store.

### Components

| Component | Role |
|---|---|
| `memory-core` service | Local HTTP service on `127.0.0.1:7801`; owns SQLite, vectors, digests, backups |
| DSH plugin `dsh-memory-core` | Capture, injection, tools, and settings bridge; disabling it does not delete memories |
| Windows launcher | Rust/Tauri portable `.exe` (~11MB); downloads Node/model/dependencies on demand and manages the service |
| Linux/macOS installer | Existing Electron installer; will migrate to the launcher model later |

### Requirements

| Dependency | Notes |
|---|---|
| **DSH** | Web profile; the plugin declares `engines.dsh: ^0.3.0-rc.2` |
| **Node.js** | **24.22.3+ (24 LTS) or 26.13.1+ (26 LTS)**; current build uses 24.24.0 |
| **npm** | Needed for source installs and builds |
| **Qwen3-Embedding-0.6B** | Optional q8 ONNX, ~601MB; FTS fallback when absent |
| Disk | ~1.3GB with model; ~700MB without |

The launcher/installers target Windows x64, Linux x64, and macOS arm64. Source runs on any supported Node platform.

### How to use

Windows users should download the **v0.4.0 `memory-core-launcher-rust-windows-x64.exe`**, check/download Node inside the launcher, then click “Install / update & start”. The Rust launcher no longer bundles Node/model/dependencies; they are fetched from official sources. The Electron `memory-core-launcher-0.3.22-*.exe/.zip` remains as a fallback. Linux/macOS still use the existing installer.

Code signing requires your own Windows certificate; see [SIGNING.md](SIGNING.md).

For source installs and systemd/launchd/supervisor details, see [INSTALL.md](INSTALL.md). Installer build details are in [packaging/desktop/README.md](packaging/desktop/README.md).

See [ARCHITECTURE.md](ARCHITECTURE.md) for the current architecture, release evolution, and roadmap.

## Quick start

This path assumes no prior knowledge of the project. Windows uses the launcher; Linux/macOS use the installer. The manual path is only for cases where those are unavailable.

### 0. Prepare DSH

```sh
dsh --version
```

The Windows launcher detects system Node and can download 24.22.3 (recommended) or 26.13.1. Source installs require **24.22.3+ (24 LTS) or 26.13.1+ (26 LTS)**.

### 1. Download the launcher/installer

From the [v0.4.0 release](https://github.com/stacktime/memory-core/releases/tag/v0.4.0):

| OS | File |
|---|---|
| Windows x64 | `memory-core-launcher-rust-windows-x64.exe` |
| Linux x64 | `memory-core-setup-0.3.15-linux-x86_64.AppImage` |
| macOS arm64 | `memory-core-setup-0.3.15-macos-arm64.zip` (contains `Memory Core.app`) |

Installers are unsigned; SmartScreen/Gatekeeper may warn. On Linux, `chmod +x` the AppImage if needed and use `--appimage-extract-and-run` when FUSE is unavailable.

### 2. Open and install

On Windows, open the launcher, click **Check environment**, download Node if needed, then click **Install / update & start**. It downloads the core source and plugin from GitHub, installs npm dependencies, writes the token, and installs the DSH plugin; the model is a separate card and is not part of the install step. On macOS/Linux, open the installer and click **Install & start**; it still copies its bundled runtime.

### 3. Verify

```sh
curl -s http://127.0.0.1:7801/v1/health
```

Expect `{"ok":true,...,"vector":"ready"}`. `unavailable` means the model is missing, but FTS still works.

### 4. Connect DSH

Refresh DSH and open **Settings → Memory Core**. The status dot should be green; the panel shows episodes, vectors, inbox, people, and workspaces. A red/401 state means the core is not running or the credential does not match.

### 5. First conversation

In one workspace, say “Remember: I need to go to the hospital next Wednesday.” End the turn, then ask “What do I need to do next Wednesday?” The plugin injects relevant memory and the model can call `memory_search`. Raw inbox messages are searchable as `kind='raw'`; formal episodes are built by the nightly batch.

### 6. Back up

Settings → **Backup & maintenance** → **Export backup**. The default output is `data/exports/` with a consistent SQLite snapshot and JSONL.

### Manual source install

```sh
cd memory-core
npm install
npm run fetch:model        # optional; FTS fallback if skipped
export MEMORY_CORE_TOKEN='a-random-token'
npm start
```

Create the same `MEMORY_CORE_TOKEN` in DSH credentials (or export it before launching DSH), then:

```sh
cd adapters/dsh/plugin
npm pack
dsh plugin --profile web add ./dsh-memory-core-0.4.0.tgz
```

Refresh DSH. For persistent service setup, see [INSTALL.md](INSTALL.md).

## Model configuration

`llm.enabled=false` by default, which means rule-based extraction. To enable an LLM, write `config/local.json` (already gitignored):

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

Key resolution order: literal `apiKey` → `apiKeyEnv` environment variable → the value named `apiKeyName` inside `apiKeyFile`.

## API

| Method | Path | Purpose |
|---|---|---|
| GET | `/v1/health` | Health check (no token) |
| POST | `/v1/ingest` | Inbound messages, idempotent by `channel+conversationId+message.id` |
| POST | `/v1/context` | Returns `rules + snapshot + retrieved[] + citations` with a token budget |
| POST | `/v1/propose` | Write a memory proposal (core / episode_update / seal) |
| POST | `/v1/decision` | Accept or reject a proposal |
| GET | `/v1/stats` | Service and memory counts (episodes/inbox/persons/digests, last batch) |
| GET | `/v1/episode/:id` | Read one episode (source, persons) |
| GET | `/v1/person/:id/timeline` | Person timeline (id or canonical name) |
| POST | `/v1/admin/run-batch` | Run one batch synchronously (small batches/tests) |
| POST | `/v1/admin/run-batch?async=1` | Start asynchronously, return `batchId` immediately |
| GET | `/v1/admin/batch/:id` | Batch status and stats |
| GET | `/v1/admin/schedule` | Scheduler status, last/next run |
| GET | `/v1/admin/config` | Read runtime settings (schedule/batch/context) |
| PATCH | `/v1/admin/config` | Persist runtime settings and reschedule immediately |

All write endpoints require `Authorization: Bearer <token>`.

## Core design

1. **The episode is the single source of truth.** Vectors, graphs, and digests are derived indexes that can be dropped and rebuilt.
2. **Reference what can be re-read; copy what cannot.** DSH stores only `session + message id`; external IM history is not re-readable, so adapters may keep raw copies (a `raw_store` comes later).
3. **Visibility precedes retrieval.** `private` / `group:<id>` / `public` are hard SQL filters; group chats and public replies can never receive private memories.
4. **Chinese FTS uses bigrams.** FTS5 `unicode61` does not segment Chinese, so titles, summaries, places, and persons are expanded into character bigrams at write time; queries expand the same way and match with OR.
5. **Exact conditions go to SQL first.** Time, person, and place are hard conditions; only event/project queries use vectors or full text.
6. **Hard token budget.** Default 2500 tokens: core memory and digests first, then retrieved items.
7. **Writes are proposals.** Core memory lands only after acceptance; sealing replaces deletion.
8. **Extraction has a quality gate.** `worth_remembering`, verbatim evidence quotes, grounded persons/places, secret-pattern rejection, and low-confidence/low-importance drops.
9. **Reflections are structured.** Store `decision / reason / alternatives / outcome`, never raw chain-of-thought.
10. **Digests are visibility-scoped.** `digest` carries `visibility`; group summaries never enter a private snapshot.
11. **Batches can be asynchronous.** Long batches start with `?async=1` and are polled via `/v1/admin/batch/:id`; `batch_run` rows still `running` after 10 minutes are marked `aborted` at startup.
12. **LLM calls retry.** `response_format=json_object`, up to two retries, a larger token budget on the second attempt, then rule-based fallback.
13. **Workspace isolation.** `episode` and `digest` carry `workspace_key`; the DSH plugin sends `session.header.cwd`, and retrieval only returns the same workspace. Legacy rows with `workspace_key=''` do not appear in new workspaces; re-import or migrate them explicitly.
14. **Fast index.** Pending inbox messages are also FTS-indexed, and `/v1/context` returns up to two `kind='raw'` messages before a batch; a completed batch replaces them with formal episodes, avoiding premature segmentation duplicates.
15. **Retention.** After 90 days details move to cold (`episode_cold`) while summaries and indexes stay; after 365 days the episode is archived (tier only, never deleted); set archive days to 0 for unlimited. Default retrieval reads active only; “old memory / 很久以前” queries include cold and archived.
16. **Hybrid retrieval.** Without time/person/place hard cues, FTS top 30 and vector top 30 are fused with RRF; hard cues still use SQL first. Queries and documents use Qwen3 last-token pooling, normalized vectors, cosine search.

## Scheduling

`config/default.json`:

```json
"batch": {
  "schedule": { "enabled": true, "at": "03:00", "catchUp": true }
}
```

- Runs daily at `03:00` (per `timezoneOffsetMinutes`); after a restart, a missed schedule is caught up within 500ms.
- On first start with no backlog, the baseline is set to now, so it does not run an empty batch immediately.
- No re-entry: only one batch at a time; manual and scheduled batches are mutually exclusive.

## Import DSH history

```sh
node adapters/dsh/import-sessions.mjs --dry-run
node adapters/dsh/import-sessions.mjs
```

Reads `$DSH_HOME/sessions/**/session.v4.jsonl.zstd`, keeps only text blocks from `user/message` and `assistant/message`, skips system injections and tool noise; idempotent message id is `dsh:<seq>`. Import triggers an asynchronous batch and polls it by default.

Measured locally (12 sessions, 283 messages):

```
46 segments → 37 episodes, 9 dropped by the quality gate
0 fallbacks, 0 errors, 34 reflections
about 6.5 minutes, prompt 90.5K / completion 47.5K tokens
```

## Vector retrieval (Qwen3-Embedding)

Enabled by default with **Qwen3-Embedding-0.6B** q8 ONNX, local CPU inference, 1024 dimensions:

- model directory: `data/models/qwen3-embedding-0.6b` (~601MB);
- dependency: `@huggingface/transformers` (`npm install`);
- indexing: missing vectors are backfilled at batch/startup; vectors are Float32 BLOBs in `episode_embedding`;
- retrieval: up to 30 FTS and 30 vector candidates, fused with RRF; cosine threshold 0.25;
- model missing: FTS fallback, `/v1/health` reports `vector: unavailable`.

Hugging Face returns 403 locally; use the mirror:

```sh
BASE=https://hf-mirror.com/onnx-community/Qwen3-Embedding-0.6B-ONNX/resolve/main
DATA=data/models/qwen3-embedding-0.6b
mkdir -p "$DATA/onnx"
for f in config.json tokenizer.json tokenizer_config.json special_tokens_map.json added_tokens.json vocab.json merges.txt; do
  curl -fL --retry 5 --retry-all-errors "$BASE/$f" -o "$DATA/$f"
done
curl -fL --retry 10 --retry-all-errors -C - "$BASE/onnx/model_quantized.onnx" -o "$DATA/onnx/model_quantized.onnx"
```

## Full export / backup

```sh
npm run export
# or
node bin/export-db.mjs --db /path/to/memory.db --out ./data/exports/manual
```

Each run creates a directory (default `data/exports/export-<timestamp>`, directory 700, files 600):

- `memory-snapshot-*.db`: a consistent `VACUUM INTO` SQLite snapshot with every table and vector;
- `memory-export-*.jsonl`: one `{table,row}` per line, vectors base64-encoded for inspection/migration;
- `manifest-*.json`: schema version, per-table counts, JSONL SHA-256 and byte size.

**Restore**: stop `memory-core`, back up the current DB, copy the snapshot over the configured `db.path` (usually `data/memory.db`), remove stale `-wal`/`-shm`, then start. The JSONL is for audit and future import tooling.

Backups contain full memories and the inbox; treat them as sensitive and never commit the export directory.

The “Backup & maintenance” card can also export manually, show the five latest backups, import into a new DB with one-click switch/restart, and trigger a vector rebuild with progress.

## Desktop packages

```sh
npm run build:desktop:all
```

This command only builds the portable payload. The released Electron setup wizard is built from `packaging/desktop/installer` into `dist/installer/`: Windows `.exe`, macOS `.zip` (contains the `.app`), and Linux `.AppImage`. See [packaging/desktop/README.md](packaging/desktop/README.md) for the build steps.

## Import

Import is dry-run by default and verifies the manifest + JSONL SHA-256; `--apply` writes only to a **new database**, never over the live one:

```sh
npm run import -- ./data/exports/export-1797911570586
npm run import -- ./data/exports/export-1797911570586 --db ./data/restored.db --apply
```

Optional flags: `--no-vectors` (rebuild after import), `--no-inbox`, `--no-audit`. Episodes, cold details, people, digests, workspaces, and statuses are preserved; `episode_fts` and `inbox_fts` are rebuilt.

**Swap**: stop memory-core, back up the current DB, copy `restored.db` over the configured `db.path`, remove stale `-wal`/`-shm`, then start. Importing into a new DB avoids corrupting a database that is still being read/written.

After import, the settings page can “Switch & restart”: core backs up the live DB, exits the old process, atomically swaps in the new DB, cleans `-wal/-shm`, and starts a new service; a failed health check restores the old DB automatically.

## Vector rebuild (model upgrades)

```sh
npm run rebuild:embeddings -- --dry-run
npm run rebuild:embeddings -- --apply
```

- `--db` selects a database, `--batch-size` tunes batching, `--no-backup` skips the snapshot;
- dry-run compares the current `model/dim` with stored vectors and reports missing/stale counts;
- apply runs `VACUUM INTO` first, then rebuilds in batches; processed rows switch to the current model immediately, and unfinished old rows are ignored by `vectorSearch`'s `model/dim` filter, so vectors are never mixed;
- old-model rows are deleted only after every row succeeds; failures are resumable by missing/stale detection;
- use after changing model, dimension, dtype, document representation, model revision, or after vector corruption.

Current dry-run:

```
current: qwen3-embedding-0.6b / 1024
vectors: 44 x qwen3-embedding-0.6b / 1024
needsRebuild: 0
```

## Person cues

Person hard filters no longer depend only on the `knownPersons` seed list: `context` first loads `person.canonical` and `aliases_json` from episodes in the **current workspace and visibility**, mapping aliases back to canonical names. A new person already stored in memory can therefore trigger precise “小王 / 王小明” filtering even when absent from config. `knownPersons` remains a seed for rule extraction, LLM prompts, and query fallback; `knownPlaces` is still a fixed place seed.

## DSH plugin (install-tested)

The installable Host bundle lives in [adapters/dsh/plugin](adapters/dsh/plugin), current version **0.4.0**:

```sh
cd adapters/dsh/plugin
npm pack
dsh plugin --profile web add ./dsh-memory-core-0.4.0.tgz
```

You can also use **Plugins → Add plugin** with the package directory. After installation:

- the bundle row `memory-core-bridge` is enabled;
- `memory_health` and `memory_search` appear in the model's tools;
- the first step of a session injects `memory-core:rules` and a cited `<memory-context>`;
- `turn/end` writes new messages to `/v1/ingest` in 200-message chunks, with ids normalized to `dsh:<seq>` so they stay idempotent with history import.
- the settings page shows service status, episodes, pending inbox, people (global), non-empty workspaces, digests, last batch, and last digest; the plugin also exposes the read-only route `/api/dsh-memory-core/status`.
- status dot: green (connected, no warnings) / yellow (connected with diagnostics) / red (disconnected); warning reasons are listed below.
- the "Schedule & batching" section edits nightly batch on/off, run time, catch-up, segment gap, max messages, context budget, and retrieved episodes; saving writes `data/runtime.json` and reschedules immediately without a restart.

Note: capture only lands in the inbox. **A batch run (nightly at 03:00, startup catch-up, or a manual `POST /v1/admin/run-batch`) turns it into searchable episodes.** The plugin never triggers LLM extraction per turn, to avoid unbounded cost.

Measured locally on DSH 0.3.0-rc.2:

```
install_bundle → application: applied
memory_health → Memory Core: ok, episodes=44
memory_search("记忆插件 设计 方案") → 3 episodes with citations
```

Configure `baseUrl`, `tokenRef`, `capture`, `injectSnapshot`, and `timeoutMs` in `adapters/dsh/plugin/cordis.patch.yml`. When the service is offline, the bundle stays loaded, tools report the error, and injection is skipped.

Uninstall:

```sh
dsh plugin --profile web remove dsh-memory-core
```

## External adapters

This repository contains only memory-core and the DSH bridge; it ships no IM or content-platform adapter. The memory plugin knows nothing about channels and carries no platform credentials; other entry points are outside the current scope.

## Current limitations

- If the LLM is unavailable, extraction falls back to rules (`extraction='rule'`); outcomes are recorded in `batch_run.stats_json` and `extraction_log`.
- Vectors are enabled by default; if the model is missing or fails to load, FTS is used (`/v1/health` reports `unavailable`).
- Scheduling is an in-process timer: it does not run while the service is down; startup catch-up covers missed runs. It is not system cron.
- The DSH bridge exists; this repository ships no channel adapters, and external entry points should be separate packages.
- Token counts are estimates (`charsPerToken=1.5`), not a real tokenizer.

## Layout

```
src/
  schema.mjs    request validation
  db.mjs        SQLite schema / migrations
  text.mjs      bigrams, time parsing, cue detection, segmentation
  embedding.mjs Qwen3 ONNX loading, last-token pooling, normalization
  export.mjs    consistent snapshot + JSONL export
  import.mjs    manifest/checksum validation, new-DB import, FTS rebuild
  rebuild.mjs   vector missing/stale detection and batched rebuild
  service.mjs   ingest / batch / context / propose / decide
  http.mjs      routes and auth
adapters/
  fake/         20 fixed events + seed script
  dsh/          DSH history import + installable plugin (plugin/)
test/
  contract.test.mjs
```

## Next

1. Fast indexing after capture: search today's content without waiting for the nightly batch.
2. Memory export/backup and cross-device sync (still memory-layer, no channels).
3. Vector index rebuild/model upgrade tooling.
