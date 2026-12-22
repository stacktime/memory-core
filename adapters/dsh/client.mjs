export class MemoryCoreClient {
  constructor({ baseUrl = 'http://127.0.0.1:7801', token } = {}) {
    this.baseUrl = baseUrl.replace(/\/$/, '')
    this.token = token
  }

  async request(path, { method = 'POST', body } = {}) {
    const res = await fetch(`${this.baseUrl}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${this.token}`,
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    })
    const json = await res.json()
    if (!res.ok) throw new Error(`memory-core ${path}: ${json?.error?.code ?? res.status}`)
    return json
  }

  ingest({ channel = 'dsh', conversationId, conversationKind = 'private', messages }) {
    return this.request('/v1/ingest', {
      body: { channel, conversationId, conversationKind, messages },
    })
  }

  context({ channel = 'dsh', conversationId, conversationKind = 'private', recentMessages, budgetTokens }) {
    return this.request('/v1/context', {
      body: { channel, conversationId, conversationKind, recentMessages, budgetTokens },
    })
  }

  propose(input) {
    return this.request('/v1/propose', { body: input })
  }

  decide(proposalId, action = 'accept') {
    return this.request('/v1/decision', { body: { proposalId, action } })
  }
}
