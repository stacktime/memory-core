import { loadConfig } from '../src/config.mjs'
import { createEmbedder } from '../src/embedding.mjs'

const config = loadConfig()
const embedder = createEmbedder(config)
if (!embedder.available()) {
  console.error('embedding model is not available')
  process.exit(2)
}
await embedder.load()
const query = '上次和小王看电影'
const docs = [
  '小王去电影院看流浪地球',
  '今天堵车到公司晚了十分钟',
  '记忆插件用 episode 表做唯一事实源',
]
const queryVector = await embedder.embedQuery(query)
const vectors = await Promise.all(docs.map((doc) => embedder.embedDocument(doc)))
console.log(`model=${embedder.modelId} dim=${queryVector.length}`)
for (let i = 0; i < docs.length; i += 1) {
  let score = 0
  for (let k = 0; k < queryVector.length; k += 1) score += queryVector[k] * vectors[i][k]
  console.log(score.toFixed(4), docs[i])
}
