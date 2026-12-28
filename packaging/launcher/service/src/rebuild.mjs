import { saveEmbedding } from './service.mjs'

const STATUSES = "('active', 'cold', 'archived')"

export function planEmbeddingRebuild(db, embedder) {
  const total = db
    .prepare(`SELECT COUNT(*) AS n FROM episode WHERE status IN ${STATUSES}`)
    .get().n
  const missing = db
    .prepare(
      `SELECT COUNT(*) AS n FROM episode e
       LEFT JOIN episode_embedding v ON v.episode_id = e.id
       WHERE e.status IN ${STATUSES} AND v.episode_id IS NULL`,
    )
    .get().n
  const stale = db
    .prepare(
      `SELECT COUNT(*) AS n FROM episode e
       JOIN episode_embedding v ON v.episode_id = e.id
       WHERE e.status IN ${STATUSES} AND (v.model != ? OR v.dim != ?)`,
    )
    .get(embedder.modelKey ?? embedder.modelId, embedder.dim).n
  const vectors = db
    .prepare('SELECT model, dim, COUNT(*) AS n FROM episode_embedding GROUP BY model, dim')
    .all()
  return {
    current: { model: embedder.modelKey ?? embedder.modelId, dim: embedder.dim },
    totalEpisodes: total,
    missing,
    stale,
    needsRebuild: missing + stale,
    vectors,
  }
}

export async function rebuildEmbeddings(db, config, embedder, {
  batchSize = 16,
  onProgress = () => {},
} = {}) {
  if (!(await embedder.load())) throw new Error('embedding model is unavailable')
  const rows = db
    .prepare(
      `SELECT e.id, e.title, e.summary FROM episode e
       LEFT JOIN episode_embedding v ON v.episode_id = e.id
       WHERE e.status IN ${STATUSES}
         AND (v.episode_id IS NULL OR v.model != ? OR v.dim != ?)
       ORDER BY e.started_at DESC`,
    )
    .all(embedder.modelKey ?? embedder.modelId, embedder.dim)
  let indexed = 0
  let failed = 0
  for (let offset = 0; offset < rows.length; offset += batchSize) {
    const batch = rows.slice(offset, offset + batchSize)
    const texts = batch.map((row) => `${row.title}\n${row.summary}`)
    let vectors = null
    try {
      vectors = await embedder.embedDocuments(texts)
    } catch {
      vectors = null
    }
    for (let i = 0; i < batch.length; i += 1) {
      let vector = vectors?.[i] ?? null
      if (!vector) {
        try {
          vector = await embedder.embedDocument(texts[i])
        } catch {
          vector = null
        }
      }
      if (!vector) {
        failed += 1
        continue
      }
      saveEmbedding(db, batch[i].id, vector, embedder.modelKey ?? embedder.modelId)
      indexed += 1
    }
    onProgress({ done: Math.min(offset + batch.length, rows.length), total: rows.length, indexed, failed })
  }
  let removedStale = 0
  if (failed === 0) {
    removedStale = db
      .prepare('DELETE FROM episode_embedding WHERE model != ? OR dim != ?')
      .run(embedder.modelKey ?? embedder.modelId, embedder.dim).changes
  }
  return { indexed, failed, removedStale, total: rows.length }
}
