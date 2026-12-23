# dsh-memory-core

[中文](README.md) | [English](README.en.md)

DSH Host bundle that bridges a running `memory-core` service into DeepSeek Harness.

## What it does

- Registers a stable `memory-core:rules` system section.
- Adds `memory_health` and `memory_search` tools.
- On `turn/end`, ingests new user/assistant text into `memory-core` (idempotent by message id).
- On the first step of a session, injects a bounded `<memory-context>` message with core memory, recent digests, and cited episodes.
- If `memory-core` is offline, the bundle stays loaded; capture is skipped and tools return the connection error.

## Requirements

`memory-core` must be running (default `http://127.0.0.1:7801`). The access token is **not stored in configuration**: the plugin uses the named reference `MEMORY_CORE_TOKEN`, resolved from DSH credentials or the launch environment.

## Configuration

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

- `capture`: ingest DSH turns.
- `injectSnapshot`: inject the first-step memory context.
- `timeoutMs`: per-request timeout; failures skip injection rather than block the turn.
- `tokenRef`: credential reference name, default `MEMORY_CORE_TOKEN`; resolved before each request, so rotation applies immediately.

Set the token in one of two ways:

- save `MEMORY_CORE_TOKEN` in the DSH credential store (recommended; the UI shows "configured" and the value never enters configuration);
- export the same environment variable before launching DSH.

## Install (local package)

```sh
cd memory-core/adapters/dsh/plugin
npm pack
dsh plugin --profile web add ./dsh-memory-core-0.3.11.tgz
```

Or use **Plugins → Add plugin** with the package directory.

The details page includes Chinese and English descriptions plus one text-free illustration (`docs/preview.svg`).

## Settings page

**Refresh the page once after installation** so the browser loads the new client bundle. Then:

- the **Plugins → Memory Core bridge** row shows a configuration control;
- Settings also lists a **Memory Core** section.

Editable fields: `baseUrl`, `tokenRef`, `capture`, `injectSnapshot`, `timeoutMs`. Saves go through `configForms`; the token value never enters the form, only its reference name.

Switches are left/right toggles (green on, gray off), aligned with their titles on the same row; the `?` next to each title explains what the field means and what it affects.

The page also shows service status and data volume: connected or not, active/total episodes, pending inbox, people (global), non-empty workspaces, digests, last batch, and last digest, read from `/api/dsh-memory-core/status`. Capture writes `session.header.cwd` as the workspace key and retrieval is workspace-scoped.

Status dot colors: green = connected with no warnings; yellow = connected with diagnostics (last batch failed/aborted, LLM extraction fallback, or no digest yet); red = not connected. Warning reasons are listed under the dot.

**Fast index**: after `turn/end` writes to the inbox, pending messages are searchable through inbox FTS before a batch; `memory_search` marks them `kind='raw'`. A completed batch replaces them with formal episodes.

## Schedule & batching

The settings page can edit:

- nightly batch on/off;
- run time `HH:MM`;
- catch up missed runs;
- segment gap (minutes);
- max messages per episode;
- context budget (tokens);
- retrieved episodes.

Saving writes `data/runtime.json` in the core service and reschedules immediately, with no restart; the token and database path are not exposed there.

## Retention

The retention card edits:

- hot days (default 90);
- archive after days (default 365; 0 = unlimited, stored as `archiveAfterDays=null`).

After hot days, the full transcript moves to cold storage while the title, summary, and citation stay; after archive days it is only marked archived and **never deleted**. Set archive days to 0 to never archive. Default retrieval reads active only; queries mentioning “很久以前 / 翻旧账 / old memory” include cold and archived automatically.

## Backup & maintenance

The settings page adds a “Backup & maintenance” card:

- **Export backup** calls core `POST /v1/admin/export` and writes a consistent snapshot + JSONL; the card lists the five latest backups with time, episode/vector counts, and JSONL size.
- **Import backup**: choose an export's `manifest-*.json` and `memory-export-*.jsonl`; after checksum validation it imports into a new DB, never the live one, and shows the target path and counts.
- **Switch & restart**: after import, one click stops the service, backs up the current DB, swaps in the new one, cleans `-wal/-shm`, and restarts; failure restores the old DB.
- **Vector rebuild** reads the current model/dim plus missing/stale counts; the button starts a background job and the card shows progress, refreshing when done.

Export, import, switch, and rebuild all go through the plugin proxy; the token is still resolved only on the Host side.

## Limitations

- Only text blocks are captured; tool calls, reasoning, images, and system-injected context are skipped.
- Ingestion happens at `turn/end`; a crashed process can lose the tail of a turn (the next turn retries from the last watermark).
- Captured messages land in the inbox and become searchable only after a batch run (nightly, startup catch-up, or a manual `POST /v1/admin/run-batch`).
- The plugin does not manage the `memory-core` process.
