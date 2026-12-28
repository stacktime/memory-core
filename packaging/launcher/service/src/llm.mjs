import fs from 'node:fs'

function resolveApiKey(config) {
  if (config.apiKey) return config.apiKey
  if (config.apiKeyEnv && process.env[config.apiKeyEnv]) return process.env[config.apiKeyEnv]
  if (config.apiKeyFile && config.apiKeyName) {
    try {
      const text = fs.readFileSync(config.apiKeyFile, 'utf8')
      const m = text.match(new RegExp(`(?:^|\\n)\\s*${config.apiKeyName}:\\s*(.+)\\s*$`))
      if (m) return m[1].trim()
    } catch {
      return null
    }
  }
  return null
}

function parseJsonLoose(text) {
  const raw = String(text ?? '').trim()
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i)
  const body = fenced ? fenced[1] : raw
  const start = body.indexOf('{')
  const end = body.lastIndexOf('}')
  if (start < 0 || end <= start) {
    throw new Error(`no JSON object in response: ${raw.slice(0, 200)}`)
  }
  return JSON.parse(body.slice(start, end + 1))
}

export function createLlm(config = {}) {
  const key = resolveApiKey(config)
  const available = () =>
    Boolean(config.enabled && key && config.baseUrl && config.model)

  async function chatJson({ system, user, maxTokens }) {
    if (!available()) throw new Error('LLM is not configured')
    const retry = config.retry ?? 2
    let lastError = null
    for (let attempt = 0; attempt <= retry; attempt += 1) {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), config.timeoutMs ?? 60_000)
      try {
        const budget = Math.min(
          (maxTokens ?? config.maxTokens ?? 2000) * (attempt === 0 ? 1 : 2),
          6000,
        )
        const res = await fetch(`${config.baseUrl.replace(/\/$/, '')}/chat/completions`, {
          method: 'POST',
          signal: controller.signal,
          headers: {
            authorization: `Bearer ${key}`,
            'content-type': 'application/json',
          },
          body: JSON.stringify({
            model: config.model,
            temperature: config.temperature ?? 0,
            max_tokens: budget,
            response_format: { type: 'json_object' },
            messages: [
              { role: 'system', content: system },
              { role: 'user', content: user },
            ],
          }),
        })
        const text = await res.text()
        if (!res.ok) throw new Error(`LLM HTTP ${res.status}: ${text.slice(0, 200)}`)
        const payload = JSON.parse(text)
        const content = payload.choices?.[0]?.message?.content ?? ''
        const finish = payload.choices?.[0]?.finish_reason
        return {
          json: parseJsonLoose(content),
          usage: payload.usage ?? {},
          model: payload.model ?? config.model,
          finish,
        }
      } catch (err) {
        lastError = err
        if (attempt === retry) break
        await new Promise((resolve) =>
          setTimeout(resolve, (config.retryDelayMs ?? 800) * (attempt + 1)),
        )
      } finally {
        clearTimeout(timer)
      }
    }
    throw lastError ?? new Error('LLM call failed')
  }

  return { available, chatJson, model: config.model }
}
