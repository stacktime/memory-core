const TIME_WORDS = [
  '今天', '昨天', '前天', '明天', '上周', '上个月', '去年',
  '刚才', '早上', '中午', '下午', '晚上', '凌晨', '最近', '上次', '那次',
]

const STOP_CHARS = /[\s，。！？、；：,.!?;:"'“”‘’（）()【】[\]{}<>《》~—\-]/g
const PRONOUNS = new Set([
  '你', '我', '他', '她', '它', '我们', '你们', '他们', '大家', '朋友', '有人',
  '一个人', '两个人', '几个人', '所有人', '别人', '自己',
])

export function normalize(text) {
  return String(text ?? '').toLowerCase().replace(STOP_CHARS, '')
}

export function bigrams(text) {
  const s = normalize(text)
  if (s.length === 0) return []
  if (s.length === 1) return [s]
  const out = []
  for (let i = 0; i < s.length - 1; i += 1) out.push(s.slice(i, i + 2))
  return [...new Set(out)]
}

export function ftsQuery(text, limit = 12) {
  const grams = bigrams(text).slice(0, limit)
  if (grams.length === 0) return null
  return grams.map((g) => `"${g.replaceAll('"', '""')}"`).join(' OR ')
}

export function estimateTokens(text, charsPerToken = 1.5) {
  return Math.ceil(String(text ?? '').length / charsPerToken)
}

export function dayKey(ts, offsetMinutes = 480) {
  const shifted = ts + offsetMinutes * 60_000
  return new Date(Math.floor(shifted / 86_400_000) * 86_400_000).toISOString().slice(0, 10)
}

function startOfLocalDay(ts, offsetMinutes) {
  const shifted = ts + offsetMinutes * 60_000
  return Math.floor(shifted / 86_400_000) * 86_400_000 - offsetMinutes * 60_000
}

export function resolveTimeRange(text, now, offsetMinutes = 480) {
  const t = String(text ?? '')
  const today = startOfLocalDay(now, offsetMinutes)
  const day = 86_400_000
  let from = null
  let to = null

  if (t.includes('前天')) { from = today - 2 * day; to = today - day }
  else if (t.includes('昨天')) { from = today - day; to = today }
  else if (t.includes('今天')) { from = today; to = today + day }
  else if (t.includes('上周')) {
    const shifted = new Date(now + offsetMinutes * 60_000)
    const dow = (shifted.getUTCDay() + 6) % 7
    const thisMonday = today - dow * day
    from = thisMonday - 7 * day
    to = thisMonday
  }

  if (from == null) {
    if (t.includes('中午')) { from = today + 11 * 3600_000; to = today + 14 * 3600_000 }
    else if (t.includes('早上')) { from = today + 5 * 3600_000; to = today + 11 * 3600_000 }
    else if (t.includes('下午')) { from = today + 13 * 3600_000; to = today + 18 * 3600_000 }
    else if (t.includes('晚上')) { from = today + 18 * 3600_000; to = today + 24 * 3600_000 }
    else if (t.includes('凌晨')) { from = today; to = today + 5 * 3600_000 }
  } else if (t.includes('中午')) {
    const base = from
    from = base + 11 * 3600_000
    to = base + 14 * 3600_000
  } else if (t.includes('晚上')) {
    const base = from
    from = base + 18 * 3600_000
    to = base + 24 * 3600_000
  }

  return from == null ? null : { from, to }
}

export function detectCues(text, { knownPersons = [], knownPlaces = [], now = Date.now(), offsetMinutes = 480 } = {}) {
  const t = String(text ?? '')
  const persons = []
  for (const name of knownPersons) if (t.includes(name)) persons.push(name)
  for (const m of t.matchAll(/(?:和|跟|与|同)([\u4e00-\u9fa5]{2,4})(?:一起|一块|去|吃|看|聊|说)/g)) {
    if (!PRONOUNS.has(m[1]) && !TIME_WORDS.includes(m[1])) persons.push(m[1])
  }

  const places = []
  for (const name of knownPlaces) if (t.includes(name)) places.push(name)
  for (const m of t.matchAll(/(?:去|在|到)([\u4e00-\u9fa5]{2,8})(?:看|吃|玩|逛|买|见|了|那)/g)) {
    if (!PRONOUNS.has(m[1]) && !TIME_WORDS.includes(m[1])) places.push(m[1])
  }

  const time = resolveTimeRange(t, now, offsetMinutes)
  const event = /(项目|那次|那个|还记得|记得|做过|搞过|事情|决定)/.test(t)
  const deep = /(很久以前|翻旧账|多年前|去年|归档|历史记录|老记忆)/.test(t)
  const kinds = []
  if (time) kinds.push('time')
  if (persons.length) kinds.push('person')
  if (places.length) kinds.push('place')
  if (event) kinds.push('event')
  if (deep) kinds.push('deep')
  return { kinds, persons: [...new Set(persons)], places: [...new Set(places)], time, deep }
}

export function extractPersons(text, knownPersons = []) {
  const cues = detectCues(text, { knownPersons })
  return cues.persons
}

export function extractPlace(text, knownPlaces = []) {
  const cues = detectCues(text, { knownPlaces })
  return cues.places[0] ?? null
}

export function segmentMessages(messages, { gapMinutes = 30, maxMessages = 12 } = {}) {
  const sorted = [...messages].sort((a, b) => a.ts - b.ts)
  const segments = []
  let current = []
  for (const m of sorted) {
    const last = current.at(-1)
    const gap = last ? m.ts - last.ts : 0
    if (current.length > 0 && (gap > gapMinutes * 60_000 || current.length >= maxMessages)) {
      segments.push(current)
      current = []
    }
    current.push(m)
  }
  if (current.length) segments.push(current)
  return segments
}
