const ROLES = new Set(['user', 'assistant', 'tool', 'system'])
const KINDS = new Set(['private', 'group'])
const VISIBILITIES = new Set(['private', 'public'])

export class ValidationError extends Error {
  constructor(code, message) {
    super(message)
    this.code = code
  }
}

function fail(message, code = 'INVALID_INPUT') {
  throw new ValidationError(code, message)
}

function str(value, field, { max = 20000 } = {}) {
  if (typeof value !== 'string' || value.trim() === '') fail(`${field} must be a non-empty string`)
  if (value.length > max) fail(`${field} exceeds ${max} chars`)
  return value
}

function int(value, field) {
  if (!Number.isSafeInteger(value) || value < 0) fail(`${field} must be a non-negative integer`)
  return value
}

function optionalStr(value, field, max) {
  if (value == null || value === '') return ''
  if (typeof value !== 'string') fail(`${field} must be a string`)
  if (value.length > max) fail(`${field} exceeds ${max} chars`)
  return value
}

export function validateIngest(body) {
  if (body == null || typeof body !== 'object') fail('body must be a JSON object')
  str(body.channel, 'channel', { max: 32 })
  str(body.conversationId, 'conversationId', { max: 200 })
  const kind = body.conversationKind ?? 'private'
  if (!KINDS.has(kind)) fail('conversationKind must be private or group')
  if (!Array.isArray(body.messages) || body.messages.length === 0) fail('messages must be a non-empty array')
  if (body.messages.length > 200) fail('messages exceeds 200 per request')
  const messages = body.messages.map((m, i) => {
    if (m == null || typeof m !== 'object') fail(`messages[${i}] must be an object`)
    if (!ROLES.has(m.role)) fail(`messages[${i}].role is invalid`)
    return {
      id: str(m.id, `messages[${i}].id`, { max: 200 }),
      role: m.role,
      text: str(m.text, `messages[${i}].text`),
      ts: int(m.ts, `messages[${i}].ts`),
      sender: m.sender == null ? null : {
        channelId: str(m.sender.channelId, `messages[${i}].sender.channelId`, { max: 200 }),
        displayName: m.sender.displayName == null ? null : String(m.sender.displayName).slice(0, 64),
      },
    }
  })
  return {
    principal: body.principal ?? 'owner',
    channel: body.channel,
    conversationId: body.conversationId,
    conversationKind: kind,
    workspaceKey: optionalStr(body.workspaceKey, 'workspaceKey', 500),
    messages,
  }
}

export function validateContext(body) {
  if (body == null || typeof body !== 'object') fail('body must be a JSON object')
  str(body.channel, 'channel', { max: 32 })
  str(body.conversationId, 'conversationId', { max: 200 })
  const kind = body.conversationKind ?? 'private'
  if (!KINDS.has(kind)) fail('conversationKind must be private or group')
  const recent = body.recentMessages ?? []
  if (!Array.isArray(recent)) fail('recentMessages must be an array')
  if (recent.length > 50) fail('recentMessages exceeds 50')
  const messages = recent.map((m, i) => {
    if (m == null || typeof m !== 'object') fail(`recentMessages[${i}] must be an object`)
    if (!ROLES.has(m.role)) fail(`recentMessages[${i}].role is invalid`)
    return { role: m.role, text: str(m.text, `recentMessages[${i}].text`) }
  })
  let visibility = body.visibility
  if (visibility == null) visibility = kind === 'group' ? `group:${body.conversationId}` : 'private'
  if (visibility !== 'private' && visibility !== 'public' && !visibility.startsWith('group:')) {
    fail('visibility must be private, public, or group:<id>')
  }
  return {
    principal: body.principal ?? 'owner',
    channel: body.channel,
    conversationId: body.conversationId,
    conversationKind: kind,
    visibility,
    workspaceKey: optionalStr(body.workspaceKey, 'workspaceKey', 500),
    includeCold: body.includeCold === true,
    includeArchived: body.includeArchived === true,
    recentMessages: messages,
    budgetTokens: body.budgetTokens == null ? undefined : int(body.budgetTokens, 'budgetTokens'),
  }
}

export function validateProposal(body) {
  if (body == null || typeof body !== 'object') fail('body must be a JSON object')
  const kind = str(body.kind, 'kind', { max: 32 })
  if (!['core', 'episode_update', 'seal'].includes(kind)) fail('kind must be core, episode_update, or seal')
  if (body.payload == null || typeof body.payload !== 'object') fail('payload must be an object')
  return {
    kind,
    payload: body.payload,
    evidence: body.evidence == null ? null : String(body.evidence).slice(0, 2000),
    actor: body.actor == null ? 'adapter' : String(body.actor).slice(0, 64),
  }
}

export function validateDecision(body) {
  if (body == null || typeof body !== 'object') fail('body must be a JSON object')
  const proposalId = str(body.proposalId, 'proposalId', { max: 200 })
  const action = str(body.action, 'action', { max: 32 })
  if (!['accept', 'reject'].includes(action)) fail('action must be accept or reject')
  return { proposalId, action, actor: body.actor == null ? 'owner' : String(body.actor).slice(0, 64) }
}

export { VISIBILITIES }
