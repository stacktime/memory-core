import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { bigrams } from './text.mjs'

const SCHEMA_VERSION = 7

const DDL = `
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS inbox (
  event_id TEXT PRIMARY KEY,
  batch_id TEXT,
  channel TEXT NOT NULL,
  conversation_id TEXT NOT NULL,
  conversation_kind TEXT NOT NULL,
  workspace_key TEXT NOT NULL DEFAULT '',
  message_id TEXT NOT NULL,
  role TEXT NOT NULL,
  text TEXT NOT NULL,
  ts INTEGER NOT NULL,
  sender_json TEXT,
  ingested_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS inbox_pending ON inbox(batch_id, conversation_id, ts);

CREATE TABLE IF NOT EXISTS episode (
  id TEXT PRIMARY KEY,
  channel TEXT NOT NULL,
  conversation_id TEXT NOT NULL,
  conversation_kind TEXT NOT NULL,
  workspace_key TEXT NOT NULL DEFAULT '',
  visibility TEXT NOT NULL,
  source_json TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  ended_at INTEGER NOT NULL,
  time_bucket TEXT,
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  details TEXT NOT NULL,
  place_raw TEXT,
  place_norm TEXT,
  event_type TEXT NOT NULL,
  importance REAL NOT NULL DEFAULT 0.5,
  confidence REAL NOT NULL DEFAULT 0.6,
  status TEXT NOT NULL DEFAULT 'active',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS episode_time ON episode(started_at);
CREATE INDEX IF NOT EXISTS episode_visibility ON episode(visibility, started_at);
CREATE INDEX IF NOT EXISTS episode_place ON episode(place_norm);

CREATE TABLE IF NOT EXISTS person (
  id TEXT PRIMARY KEY,
  canonical TEXT NOT NULL UNIQUE,
  aliases_json TEXT NOT NULL DEFAULT '[]',
  relation TEXT,
  first_seen INTEGER,
  last_seen INTEGER
);

CREATE TABLE IF NOT EXISTS episode_person (
  episode_id TEXT NOT NULL,
  person_id TEXT NOT NULL,
  role TEXT,
  PRIMARY KEY (episode_id, person_id)
);

CREATE TABLE IF NOT EXISTS episode_cold (
  episode_id TEXT PRIMARY KEY,
  details TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS episode_embedding (
  episode_id TEXT PRIMARY KEY,
  model TEXT NOT NULL,
  dim INTEGER NOT NULL,
  vector BLOB NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS edge (
  id TEXT PRIMARY KEY,
  src_type TEXT NOT NULL,
  src_id TEXT NOT NULL,
  rel TEXT NOT NULL,
  dst_type TEXT NOT NULL,
  dst_id TEXT NOT NULL,
  valid_from INTEGER,
  valid_to INTEGER,
  confidence REAL NOT NULL DEFAULT 0.5,
  provenance_episode TEXT
);

CREATE TABLE IF NOT EXISTS reflection (
  id TEXT PRIMARY KEY,
  episode_id TEXT NOT NULL,
  decision TEXT,
  reason TEXT,
  alternatives TEXT,
  outcome TEXT,
  evidence_quote TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS core_memory (
  track TEXT NOT NULL,
  scope TEXT NOT NULL,
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL,
  source TEXT,
  PRIMARY KEY (track, scope, key)
);

CREATE TABLE IF NOT EXISTS digest (
  day TEXT NOT NULL,
  kind TEXT NOT NULL,
  workspace_key TEXT NOT NULL DEFAULT '',
  text TEXT NOT NULL,
  tokens INTEGER NOT NULL,
  frozen_at INTEGER NOT NULL,
  PRIMARY KEY (day, kind, workspace_key)
);

CREATE TABLE IF NOT EXISTS proposal (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  payload_json TEXT NOT NULL,
  evidence TEXT,
  created_at INTEGER NOT NULL,
  decided_at INTEGER
);

CREATE TABLE IF NOT EXISTS batch_run (
  id TEXT PRIMARY KEY,
  started_at INTEGER NOT NULL,
  finished_at INTEGER,
  stats_json TEXT,
  status TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  ts INTEGER NOT NULL,
  action TEXT NOT NULL,
  actor TEXT,
  detail_json TEXT
);

CREATE TABLE IF NOT EXISTS extraction_log (
  id TEXT PRIMARY KEY,
  batch_id TEXT,
  conversation_id TEXT,
  message_ids TEXT,
  status TEXT NOT NULL,
  reason TEXT,
  model TEXT,
  usage_json TEXT,
  created_at INTEGER NOT NULL
);
`

const FTS_DDL = `
CREATE VIRTUAL TABLE IF NOT EXISTS episode_fts USING fts5(
  episode_id UNINDEXED,
  title_grams,
  summary_grams,
  place_grams,
  persons_grams,
  tokenize='unicode61'
);

CREATE VIRTUAL TABLE IF NOT EXISTS inbox_fts USING fts5(
  event_id UNINDEXED,
  grams,
  tokenize='unicode61'
);
`

export function openDb(dbPath) {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true })
  const db = new DatabaseSync(dbPath)
  db.exec('PRAGMA journal_mode = WAL')
  db.exec('PRAGMA foreign_keys = ON')
  db.exec('PRAGMA busy_timeout = 5000')
  db.exec(DDL)
  migrateV2(db)
  migrateV3(db)
  migrateV4(db)
  // 崩溃/被杀进程留下的 running 批次，超过 10 分钟视为 aborted，避免永久阻塞。
  db.prepare(
    "UPDATE batch_run SET status = 'aborted', finished_at = ? WHERE status = 'running' AND started_at < ?",
  ).run(Date.now(), Date.now() - 10 * 60_000)
  let fts = 1
  try {
    db.exec(FTS_DDL)
  } catch {
    fts = 0
  }
  if (fts === 1) {
    if (meta(db, 'inbox_fts_ready') !== '1') {
      db.exec('DELETE FROM inbox_fts')
      const insert = db.prepare('INSERT INTO inbox_fts(event_id, grams) VALUES(?,?)')
      const rows = db.prepare('SELECT event_id, text FROM inbox WHERE batch_id IS NULL').all()
      for (const row of rows) insert.run(row.event_id, bigrams(row.text).join(' '))
      setMeta(db, 'inbox_fts_ready', '1')
    }
  }
  db.prepare('INSERT OR REPLACE INTO meta(key, value) VALUES(?, ?)').run(
    'schema_version',
    String(SCHEMA_VERSION),
  )
  db.prepare('INSERT OR REPLACE INTO meta(key, value) VALUES(?, ?)').run(
    'fts5',
    String(fts),
  )
  return db
}

function columnsOf(db, table) {
  return new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name))
}

function migrateV2(db) {
  const cols = columnsOf(db, 'episode')
  if (!cols.has('extraction')) db.exec("ALTER TABLE episode ADD COLUMN extraction TEXT NOT NULL DEFAULT 'rule'")
  if (!cols.has('evidence_quote')) db.exec('ALTER TABLE episode ADD COLUMN evidence_quote TEXT')
  if (!cols.has('llm_model')) db.exec('ALTER TABLE episode ADD COLUMN llm_model TEXT')
}

function migrateV3(db) {
  const cols = columnsOf(db, 'digest')
  if (cols.has('visibility')) return
  db.exec(`
    CREATE TABLE digest_v3 (
      day TEXT NOT NULL,
      kind TEXT NOT NULL,
      visibility TEXT NOT NULL,
      text TEXT NOT NULL,
      tokens INTEGER NOT NULL,
      frozen_at INTEGER NOT NULL,
      PRIMARY KEY (day, kind, visibility)
    );
    DROP TABLE digest;
    ALTER TABLE digest_v3 RENAME TO digest;
  `)
}

function migrateV4(db) {
  const inbox = columnsOf(db, 'inbox')
  if (!inbox.has('workspace_key')) {
    db.exec("ALTER TABLE inbox ADD COLUMN workspace_key TEXT NOT NULL DEFAULT ''")
  }
  const episode = columnsOf(db, 'episode')
  if (!episode.has('workspace_key')) {
    db.exec("ALTER TABLE episode ADD COLUMN workspace_key TEXT NOT NULL DEFAULT ''")
  }
  db.exec(
    'CREATE INDEX IF NOT EXISTS episode_workspace ON episode(workspace_key, visibility, started_at)',
  )
  const digest = columnsOf(db, 'digest')
  if (!digest.has('workspace_key')) {
    // 旧摘要无法可靠归属到工作区，直接丢弃，下次批次重建，避免跨工作区泄漏。
    db.exec(`
      CREATE TABLE digest_v4 (
        day TEXT NOT NULL,
        kind TEXT NOT NULL,
        visibility TEXT NOT NULL,
        workspace_key TEXT NOT NULL DEFAULT '',
        text TEXT NOT NULL,
        tokens INTEGER NOT NULL,
        frozen_at INTEGER NOT NULL,
        PRIMARY KEY (day, kind, visibility, workspace_key)
      );
      DROP TABLE digest;
      ALTER TABLE digest_v4 RENAME TO digest;
    `)
  }
}

export function meta(db, key) {
  return db.prepare('SELECT value FROM meta WHERE key = ?').get(key)?.value
}

export function setMeta(db, key, value) {
  db.prepare('INSERT OR REPLACE INTO meta(key, value) VALUES(?, ?)').run(key, String(value))
}

export function audit(db, action, actor, detail) {
  db.prepare('INSERT INTO audit(ts, action, actor, detail_json) VALUES(?, ?, ?, ?)').run(
    Date.now(),
    action,
    actor ?? null,
    detail == null ? null : JSON.stringify(detail),
  )
}
