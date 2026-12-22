import { meta, setMeta } from './db.mjs'

function localDayStart(now, offsetMinutes) {
  const shifted = now + offsetMinutes * 60_000
  return Math.floor(shifted / 86_400_000) * 86_400_000 - offsetMinutes * 60_000
}

export function dailyAt(now, hhmm, offsetMinutes) {
  const [h, m] = String(hhmm).split(':').map(Number)
  if (!Number.isInteger(h) || !Number.isInteger(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    throw new Error(`invalid schedule time: ${hhmm}`)
  }
  return localDayStart(now, offsetMinutes) + h * 3_600_000 + m * 60_000
}

export function nextDailyAt(now, hhmm, offsetMinutes) {
  const today = dailyAt(now, hhmm, offsetMinutes)
  return today > now ? today : today + 86_400_000
}

export function previousDailyAt(now, hhmm, offsetMinutes) {
  const today = dailyAt(now, hhmm, offsetMinutes)
  return today > now ? today - 86_400_000 : today
}

export function isDue(lastAt, now, hhmm, offsetMinutes) {
  if (lastAt == null) return true
  return lastAt < previousDailyAt(now, hhmm, offsetMinutes)
}

export function createScheduler({ db, config, run, logger = console }) {
  const schedule = () => config.batch?.schedule ?? {}
  const enabled = () => schedule().enabled !== false
  const at = () => schedule().at ?? '03:00'
  const offset = () => config.timezoneOffsetMinutes ?? 480
  const catchUp = () => schedule().catchUp !== false
  let timer = null
  let running = false
  let lastRunAt = Number(meta(db, 'last_scheduled_batch_at') ?? 0) || null
  let lastError = null
  let lastStats = null

  function status() {
    return {
      enabled: enabled(),
      at: at(),
      catchUp: catchUp(),
      running,
      lastRunAt,
      lastError,
      lastStats,
      nextRunAt: enabled() ? nextDailyAt(Date.now(), at(), offset()) : null,
    }
  }

  function scheduleNext() {
    if (!enabled()) return
    if (timer) clearTimeout(timer)
    const next = nextDailyAt(Date.now(), at(), offset())
    timer = setTimeout(() => tick('schedule'), Math.max(1000, next - Date.now()))
    timer.unref?.()
  }

  async function tick(trigger) {
    if (!enabled() || running) return null
    running = true
    try {
      lastStats = await run()
      lastRunAt = Date.now()
      setMeta(db, 'last_scheduled_batch_at', lastRunAt)
      lastError = null
      logger.log(
        `[schedule] ${trigger} batch done: episodes=${lastStats.episodes} dropped=${lastStats.dropped} fallback=${lastStats.fallback}`,
      )
      return lastStats
    } catch (err) {
      lastError = String(err?.message ?? err)
      logger.error(`[schedule] ${trigger} batch failed: ${lastError}`)
      return null
    } finally {
      running = false
      scheduleNext()
    }
  }

  function start() {
    if (!enabled()) return
    const pending = db.prepare('SELECT COUNT(*) AS n FROM inbox WHERE batch_id IS NULL').get().n
    if (lastRunAt == null && pending === 0) {
      // 首次启动没有积压：把基线设为现在，不要立刻空跑一次。
      lastRunAt = Date.now()
      setMeta(db, 'last_scheduled_batch_at', lastRunAt)
    }
    if (catchUp() && isDue(lastRunAt, Date.now(), at(), offset())) {
      setTimeout(() => tick('catch-up'), 500).unref?.()
    }
    scheduleNext()
  }

  function stop() {
    if (timer) clearTimeout(timer)
    timer = null
  }

  function reconfigure() {
    stop()
    if (enabled()) scheduleNext()
  }

  return { start, stop, status, tick, reconfigure }
}
