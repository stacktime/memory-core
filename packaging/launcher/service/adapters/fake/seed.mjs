import { buildBatches, countMessages } from './fixtures.mjs'

const BASE = process.env.MEMORY_CORE_URL ?? 'http://127.0.0.1:7801'
const TOKEN = process.env.MEMORY_CORE_TOKEN ?? 'change-me'
const batches = buildBatches()

async function post(path, body) {
  const res = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${TOKEN}` },
    body: JSON.stringify(body),
  })
  const json = await res.json()
  if (!res.ok) throw new Error(`${path} failed: ${JSON.stringify(json)}`)
  return json
}

let total = 0
for (const batch of batches) {
  const out = await post('/v1/ingest', batch)
  total += out.accepted
  console.log(`ingest ${batch.channel}/${batch.conversationId}: accepted=${out.accepted} dup=${out.duplicates}`)
}
const stats = await post('/v1/admin/run-batch', {})
console.log(`seeded ${total}/${countMessages(batches)} messages; batch:`, stats)
