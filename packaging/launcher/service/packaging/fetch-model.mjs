import fs from 'node:fs'
import path from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { projectRoot } from '../src/config.mjs'

const base = process.env.MODEL_MIRROR ?? 'https://hf-mirror.com/onnx-community/Qwen3-Embedding-0.6B-ONNX/resolve/main'
const dir = path.join(projectRoot, 'data', 'models', 'qwen3-embedding-0.6b')
const files = [
  'config.json',
  'tokenizer.json',
  'tokenizer_config.json',
  'special_tokens_map.json',
  'added_tokens.json',
  'vocab.json',
  'merges.txt',
  'onnx/model_quantized.onnx',
]

async function download(file) {
  const target = path.join(dir, file)
  if (fs.existsSync(target) && fs.statSync(target).size > 0) {
    console.log(`skip ${file}`)
    return
  }
  fs.mkdirSync(path.dirname(target), { recursive: true })
  const temp = `${target}.part`
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      console.log(`fetch ${file} (attempt ${attempt})`)
      const res = await fetch(`${base}/${file}`, {
        signal: AbortSignal.timeout(10 * 60 * 1000),
        redirect: 'follow',
      })
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`)
      await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(temp))
      fs.renameSync(temp, target)
      return
    } catch (err) {
      fs.rmSync(temp, { force: true })
      if (attempt === 3) throw err
    }
  }
}

for (const file of files) await download(file)
console.log(`model ready: ${dir}`)
