import { loadConfig } from '../src/config.mjs'
import { createLlm } from '../src/llm.mjs'
import { extractWithLlm } from '../src/extract.mjs'

const config = loadConfig()
const llm = createLlm(config.llm)
if (!llm.available()) {
  console.error('LLM is not configured')
  process.exit(2)
}
const now = Date.now()
const ctx = {
  messages: [
    { role: 'user', text: '我们决定先做 episode 表，因为双份真相风险太高，先不复制聊天。' },
    { role: 'assistant', text: '同意，episode 作为唯一事实源，向量和图后面再做。' },
  ],
  knownPersons: config.knownPersons,
  knownPlaces: config.knownPlaces,
  now,
  offsetMinutes: config.timezoneOffsetMinutes,
  config: config.llm,
}
const { result, usage, model } = await extractWithLlm(llm, ctx)
console.log(JSON.stringify({ model, usage, result }, null, 2))
