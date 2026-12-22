import { ValidationError } from './schema.mjs'
import {
  context,
  decide,
  getEpisode,
  getBatch,
  ingest,
  newBatchId,
  personTimeline,
  propose,
  runBatch,
  seedCoreMemory,
  stats,
} from './service.mjs'
import {
  validateContext,
  validateDecision,
  validateIngest,
  validateProposal,
} from './schema.mjs'

function send(res, status, body) {
  const payload = JSON.stringify(body)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(payload),
  })
  res.end(payload)
}

function fail(res, status, code, message) {
  send(res, status, { error: { code, message } })
}

async function readJson(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > 2 * 1024 * 1024) throw new ValidationError('BODY_TOO_LARGE', 'body exceeds 2MB')
    chunks.push(chunk)
  }
  if (chunks.length === 0) return {}
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new ValidationError('INVALID_JSON', 'body is not valid JSON')
  }
}

export function createHandler({
  db,
  config,
  llm = null,
  embedder = null,
  scheduler = null,
  runtime = null,
  maintenance = null,
}) {
  seedCoreMemory(db)
  return async function handler(req, res) {
    try {
      const url = new URL(req.url, 'http://local')
      if (req.method === 'GET' && url.pathname === '/v1/health') {
        const row = db.prepare(
          "SELECT COUNT(*) AS n FROM episode WHERE status = 'active'",
        ).get()
        return send(res, 200, {
          ok: true,
          service: 'memory-core',
          version: '0.0.1',
          episodes: row.n,
          vector: config.embedding.enabled
            ? (embedder?.available() ? 'ready' : 'unavailable')
            : 'disabled',
        })
      }
      if (req.headers.authorization !== `Bearer ${config.server.token}`) {
        return fail(res, 401, 'UNAUTHORIZED', 'missing or wrong bearer token')
      }

      if (req.method === 'POST' && url.pathname === '/v1/ingest') {
        const input = validateIngest(await readJson(req))
        return send(res, 202, ingest(db, input))
      }
      if (req.method === 'POST' && url.pathname === '/v1/context') {
        const input = validateContext(await readJson(req))
        return send(res, 200, await context(db, config, input, { embedder }))
      }
      if (req.method === 'POST' && url.pathname === '/v1/propose') {
        return send(res, 201, propose(db, validateProposal(await readJson(req))))
      }
      if (req.method === 'POST' && url.pathname === '/v1/decision') {
        return send(res, 200, decide(db, validateDecision(await readJson(req))))
      }
      if (req.method === 'GET' && url.pathname === '/v1/stats') {
        return send(res, 200, stats(db))
      }
      if (req.method === 'POST' && url.pathname === '/v1/admin/run-batch') {
        if (url.searchParams.get('async') === '1') {
          const batchId = newBatchId()
          runBatch(db, config, { llm, batchId }).catch((err) => {
            console.error('[run-batch async]', err?.message ?? err)
          })
          return send(res, 202, { batchId, status: 'running' })
        }
        return send(res, 200, await runBatch(db, config, { llm, embedder }))
      }
      if (req.method === 'GET' && url.pathname === '/v1/admin/schedule') {
        return send(res, 200, scheduler ? scheduler.status() : { enabled: false })
      }
      if (url.pathname === '/v1/admin/config' && runtime) {
        if (req.method === 'GET') return send(res, 200, runtime.snapshot())
        if (req.method === 'PATCH' || req.method === 'POST') {
          return send(res, 200, runtime.update(await readJson(req)))
        }
        return fail(res, 405, 'METHOD_NOT_ALLOWED', 'use GET or PATCH')
      }
      if (url.pathname === '/v1/admin/backups' && req.method === 'GET' && maintenance) {
        const limit = Number(url.searchParams.get('limit') ?? 5)
        return send(res, 200, maintenance.listBackups(Number.isFinite(limit) ? limit : 5))
      }
      if (url.pathname === '/v1/admin/export' && req.method === 'POST' && maintenance) {
        return send(res, 200, await maintenance.exportNow())
      }
      if (url.pathname === '/v1/admin/import' && req.method === 'POST' && maintenance) {
        const body = await readJson(req)
        return send(res, 201, await maintenance.importFiles(body.files))
      }
      if (url.pathname === '/v1/admin/switch' && req.method === 'POST' && maintenance) {
        const body = await readJson(req)
        return send(res, 202, await maintenance.switchDatabase(body.target))
      }
      if (url.pathname === '/v1/admin/rebuild-embeddings' && maintenance) {
        if (req.method === 'GET') return send(res, 200, maintenance.rebuildStatus())
        if (req.method === 'POST') return send(res, 200, maintenance.startRebuild())
        return fail(res, 405, 'METHOD_NOT_ALLOWED', 'use GET or POST')
      }
      const batch = url.pathname.match(/^\/v1\/admin\/batch\/([^/]+)$/)
      if (req.method === 'GET' && batch) {
        return send(res, 200, getBatch(db, decodeURIComponent(batch[1])))
      }
      const episode = url.pathname.match(/^\/v1\/episode\/([^/]+)$/)
      if (req.method === 'GET' && episode) {
        return send(res, 200, getEpisode(db, decodeURIComponent(episode[1])))
      }
      const person = url.pathname.match(/^\/v1\/person\/([^/]+)\/timeline$/)
      if (req.method === 'GET' && person) {
        return send(res, 200, personTimeline(db, decodeURIComponent(person[1])))
      }
      return fail(res, 404, 'NOT_FOUND', 'unknown route')
    } catch (err) {
      if (err instanceof ValidationError) {
        const status = err.code === 'NOT_FOUND' ? 404 : 400
        return fail(res, status, err.code, err.message)
      }
      console.error(err)
      return fail(res, 500, 'INTERNAL', 'unexpected server error')
    }
  }
}
