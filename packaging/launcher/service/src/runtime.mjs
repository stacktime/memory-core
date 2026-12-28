import fs from 'node:fs'
import path from 'node:path'
import { ValidationError } from './schema.mjs'

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/

function pickRuntime(runtime) {
  return {
    schedule: {
      enabled: runtime.schedule?.enabled !== false,
      at: runtime.schedule?.at ?? '03:00',
      catchUp: runtime.schedule?.catchUp !== false,
    },
    batch: {
      gapMinutes: runtime.batch?.gapMinutes ?? 30,
      maxMessagesPerEpisode: runtime.batch?.maxMessagesPerEpisode ?? 12,
    },
    context: {
      budgetTokens: runtime.context?.budgetTokens ?? 2500,
      maxEpisodes: runtime.context?.maxEpisodes ?? 3,
    },
    retention: {
      hotDays: runtime.retention?.hotDays !== undefined ? runtime.retention.hotDays : 90,
      archiveAfterDays: runtime.retention?.archiveAfterDays === 0
        ? null
        : runtime.retention?.archiveAfterDays !== undefined
        ? runtime.retention.archiveAfterDays
        : 365,
    },
  }
}

export function applyRuntimeFile(config, logger = console) {
  const file = config.runtime?.path
  if (!file || !fs.existsSync(file)) return null
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'))
    applyRuntime(config, pickRuntime(data))
    return data
  } catch (err) {
    logger.warn(`[runtime] ignoring unreadable ${file}: ${err?.message ?? err}`)
    return null
  }
}

function applyRuntime(config, runtime) {
  config.batch.schedule = { ...config.batch.schedule, ...runtime.schedule }
  config.batch.gapMinutes = runtime.batch.gapMinutes
  config.batch.maxMessagesPerEpisode = runtime.batch.maxMessagesPerEpisode
  config.context.budgetTokens = runtime.context.budgetTokens
  config.context.maxEpisodes = runtime.context.maxEpisodes
  config.retention.hotDays = runtime.retention.hotDays
  config.retention.archiveAfterDays = runtime.retention.archiveAfterDays === 0
    ? null
    : runtime.retention.archiveAfterDays
}

function validatePatch(patch, current) {
  if (patch == null || typeof patch !== 'object') {
    throw new ValidationError('INVALID_CONFIG', 'config patch must be an object')
  }
  const out = {}
  if (patch.schedule != null) {
    if (typeof patch.schedule !== 'object') throw new ValidationError('INVALID_CONFIG', 'schedule must be an object')
    out.schedule = {}
    if ('enabled' in patch.schedule) {
      if (typeof patch.schedule.enabled !== 'boolean') throw new ValidationError('INVALID_CONFIG', 'schedule.enabled must be boolean')
      out.schedule.enabled = patch.schedule.enabled
    }
    if ('catchUp' in patch.schedule) {
      if (typeof patch.schedule.catchUp !== 'boolean') throw new ValidationError('INVALID_CONFIG', 'schedule.catchUp must be boolean')
      out.schedule.catchUp = patch.schedule.catchUp
    }
    if ('at' in patch.schedule) {
      if (typeof patch.schedule.at !== 'string' || !TIME.test(patch.schedule.at)) {
        throw new ValidationError('INVALID_CONFIG', 'schedule.at must be HH:MM')
      }
      out.schedule.at = patch.schedule.at
    }
  }
  if (patch.batch != null) {
    if (typeof patch.batch !== 'object') throw new ValidationError('INVALID_CONFIG', 'batch must be an object')
    out.batch = {}
    for (const key of ['gapMinutes', 'maxMessagesPerEpisode']) {
      if (!(key in patch.batch)) continue
      const value = patch.batch[key]
      const max = key === 'gapMinutes' ? 1440 : 200
      if (!Number.isInteger(value) || value < 1 || value > max) {
        throw new ValidationError('INVALID_CONFIG', `batch.${key} must be an integer 1..${max}`)
      }
      out.batch[key] = value
    }
  }
  if (patch.context != null) {
    if (typeof patch.context !== 'object') throw new ValidationError('INVALID_CONFIG', 'context must be an object')
    out.context = {}
    for (const key of ['budgetTokens', 'maxEpisodes']) {
      if (!(key in patch.context)) continue
      const value = patch.context[key]
      const max = key === 'budgetTokens' ? 20000 : 20
      if (!Number.isInteger(value) || value < 1 || value > max) {
        throw new ValidationError('INVALID_CONFIG', `context.${key} must be an integer 1..${max}`)
      }
      out.context[key] = value
    }
  }
  if (patch.retention != null) {
    if (typeof patch.retention !== 'object') throw new ValidationError('INVALID_CONFIG', 'retention must be an object')
    out.retention = {}
    if ('hotDays' in patch.retention) {
      const value = patch.retention.hotDays
      if (!Number.isInteger(value) || value < 1 || value > 3650) {
        throw new ValidationError('INVALID_CONFIG', 'retention.hotDays must be an integer 1..3650')
      }
      out.retention.hotDays = value
    }
    if ('archiveAfterDays' in patch.retention) {
      const value = patch.retention.archiveAfterDays === 0 ? null : patch.retention.archiveAfterDays
      if (value !== null && (!Number.isInteger(value) || value < 1 || value > 36500)) {
        throw new ValidationError('INVALID_CONFIG', 'retention.archiveAfterDays must be 0 (unlimited), null, or an integer 1..36500')
      }
      out.retention.archiveAfterDays = value
    }
    const hot = out.retention.hotDays ?? current.retention.hotDays
    const archive = 'archiveAfterDays' in out.retention
      ? out.retention.archiveAfterDays
      : current.retention.archiveAfterDays
    if (archive != null && archive <= hot) {
      throw new ValidationError('INVALID_CONFIG', 'retention.archiveAfterDays must be greater than hotDays')
    }
  }
  if (!Object.keys(out).length) throw new ValidationError('INVALID_CONFIG', 'no supported fields in patch')
  return out
}

function writeRuntimeFile(file, runtime) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const temp = `${file}.tmp`
  fs.writeFileSync(temp, `${JSON.stringify(runtime, null, 2)}\n`)
  fs.renameSync(temp, file)
}

export function createRuntimeConfig({ config, scheduler = null, logger = console }) {
  applyRuntimeFile(config, logger)
  const snapshot = () => ({
    schedule: {
      enabled: config.batch.schedule?.enabled !== false,
      at: config.batch.schedule?.at ?? '03:00',
      catchUp: config.batch.schedule?.catchUp !== false,
    },
    batch: {
      gapMinutes: config.batch.gapMinutes,
      maxMessagesPerEpisode: config.batch.maxMessagesPerEpisode,
    },
    context: {
      budgetTokens: config.context.budgetTokens,
      maxEpisodes: config.context.maxEpisodes,
    },
    retention: {
      hotDays: config.retention.hotDays,
      archiveAfterDays: config.retention.archiveAfterDays ?? null,
    },
    scheduler: scheduler ? scheduler.status() : null,
  })

  const update = (patch) => {
    const currentSnapshot = snapshot()
    const validated = validatePatch(patch, currentSnapshot)
    applyRuntime(config, {
      schedule: { ...currentSnapshot.schedule, ...(validated.schedule ?? {}) },
      batch: { ...currentSnapshot.batch, ...(validated.batch ?? {}) },
      context: { ...currentSnapshot.context, ...(validated.context ?? {}) },
      retention: { ...currentSnapshot.retention, ...(validated.retention ?? {}) },
    })
    const current = snapshot()
    writeRuntimeFile(config.runtime.path, {
      schedule: current.schedule,
      batch: current.batch,
      context: current.context,
      retention: current.retention,
    })
    scheduler?.reconfigure?.()
    return snapshot()
  }

  return { snapshot, update }
}
