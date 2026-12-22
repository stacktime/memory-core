import fs from 'node:fs'
import path from 'node:path'
import { projectRoot } from './config.mjs'

function normalizeInPlace(vector) {
  let norm = 0
  for (const value of vector) norm += value * value
  norm = Math.sqrt(norm)
  if (norm > 0) {
    for (let i = 0; i < vector.length; i += 1) vector[i] /= norm
  }
  return vector
}

export function createEmbedder(config, { logger = console } = {}) {
  const cfg = config.embedding ?? {}
  const enabled = cfg.enabled !== false
  const localPath = path.resolve(projectRoot, cfg.localModelPath ?? 'data/models/qwen3-embedding-0.6b')
  const modelId = path.basename(localPath)
  const modelKey = `${modelId}:${cfg.dtype ?? 'q8'}`
  let tokenizer = null
  let model = null
  let failed = null
  let loading = null
  let transformers = null

  function available() {
    return enabled
      && !failed
      && fs.existsSync(path.join(localPath, 'config.json'))
      && fs.existsSync(path.join(localPath, 'onnx', 'model_quantized.onnx'))
  }

  async function load() {
    if (!enabled) return null
    if (tokenizer && model) return true
    if (failed) return null
    if (loading) return loading
    loading = (async () => {
      try {
        transformers ??= await import('@huggingface/transformers')
        const { AutoTokenizer, AutoModel, env } = transformers
        env.localModelPath = path.dirname(localPath)
        env.allowRemoteModels = false
        tokenizer = await AutoTokenizer.from_pretrained(modelId, { local_files_only: true })
        model = await AutoModel.from_pretrained(modelId, { dtype: cfg.dtype ?? 'q8' })
        logger.log(`[embedding] loaded ${modelId} (${cfg.dtype ?? 'q8'}, ${cfg.dim ?? 1024}d)`)
        return true
      } catch (err) {
        failed = err
        logger.warn(`[embedding] unavailable: ${err?.message ?? err}`)
        return null
      }
    })()
    return loading
  }

  async function embedTexts(texts) {
    if (texts.length === 0) return []
    if (!(await load())) return null
    const inputs = await tokenizer(texts, {
      padding: true,
      truncation: true,
      max_length: cfg.maxLength ?? 512,
    })
    const out = await model(inputs)
    const hidden = out.last_hidden_state
    const mask = inputs.attention_mask.data
    const [batch, seq, dim] = hidden.dims
    const vectors = []
    for (let i = 0; i < batch; i += 1) {
      let last = 0
      for (let j = 0; j < seq; j += 1) if (Number(mask[i * seq + j]) === 1) last = j
      const vector = new Float32Array(dim)
      for (let k = 0; k < dim; k += 1) {
        vector[k] = Number(hidden.data[(i * seq + last) * dim + k])
      }
      vectors.push(normalizeInPlace(vector))
    }
    return vectors
  }

  async function embedQuery(text) {
    const instruction = cfg.queryInstruction ?? ''
    const [vector] = await embedTexts([`${instruction}${text}`])
    return vector ?? null
  }

  async function embedDocument(text) {
    const [vector] = await embedTexts([text])
    return vector ?? null
  }

  async function embedDocuments(texts) {
    const vectors = await embedTexts(texts)
    return vectors ?? null
  }

  return {
    enabled,
    available,
    load,
    embedQuery,
    embedDocument,
    embedDocuments,
    modelId,
    modelKey,
    dim: cfg.dim ?? 1024,
  }
}
