import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'

export function walkSessionFiles(dir) {
  const out = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) out.push(...walkSessionFiles(full))
    else if (entry.name === 'session.v4.jsonl.zstd') out.push(full)
  }
  return out
}

export function readSessionHeader(file) {
  let text
  try {
    text = zlib.zstdDecompressSync(fs.readFileSync(file)).toString('utf8')
  } catch {
    return null
  }
  for (const line of text.split('\n').slice(0, 40)) {
    if (!line) continue
    try {
      const event = JSON.parse(line)
      if (event.type === 'session') {
        return {
          id: event.id ?? path.basename(path.dirname(file)),
          cwd: event.cwd ?? '',
          createdAt: event.createdAt ?? null,
        }
      }
    } catch {
      // skip malformed line
    }
  }
  return null
}

export function sessionCwdIndex(dir) {
  const map = new Map()
  for (const file of walkSessionFiles(dir)) {
    const header = readSessionHeader(file)
    if (header?.id) map.set(header.id, header.cwd ?? '')
  }
  return map
}
