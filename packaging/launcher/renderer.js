const $ = (id) => document.getElementById(id)
let state = null
let busy = false
let nodeVersion = '24.22.3'

const append = (text) => {
  $('log').textContent += text
  $('log').scrollTop = $('log').scrollHeight
}
window.memoryLauncher.onLog(append)

const escapeHtml = (text) => String(text)
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')

const setBusy = (value) => {
  busy = value
  for (const button of document.querySelectorAll('button')) button.disabled = value
}

const nodeSelect = () => {
  const select = document.createElement('select')
  for (const [value, label] of [['24.22.3', '24.22.3（推荐）'], ['26.13.1', '26.13.1']]) {
    const option = document.createElement('option')
    option.value = value
    option.textContent = label
    if (value === nodeVersion) option.selected = true
    select.append(option)
  }
  select.dataset.nodeVersion = 'true'
  select.addEventListener('change', () => { nodeVersion = select.value })
  return select
}

const actionLabel = (check) => {
  if (check.id === 'node') return check.state === 'ok' ? '重新下载' : '下载/切换'
  if (check.id === 'dsh') return check.state === 'ok' ? '重新选择' : '选择 dsh'
  if (check.id === 'core') return check.state === 'ok' ? '重装/更新' : '安装 core'
  if (check.id === 'service') return check.state === 'ok' ? '重启服务' : check.state === 'warn' ? '启动服务' : '先安装 core'
  if (check.id === 'model') return check.state === 'ok' ? '已下载' : '下载模型'
  if (check.id === 'autostart') return check.state === 'ok' ? '关闭自启动' : '开启自启动'
  return '处理'
}

const renderChecks = () => {
  const container = $('checks')
  container.textContent = ''
  for (const check of state.checks) {
    const row = document.createElement('div')
    row.className = 'check'
    const dot = document.createElement('span')
    dot.className = `dot ${check.state}`
    const content = document.createElement('div')
    const title = document.createElement('div')
    title.className = 'check-title'
    title.textContent = check.title
    if (check.optional) {
      const badge = document.createElement('span')
      badge.className = 'badge'
      badge.textContent = '可选'
      title.append(badge)
    }
    const detail = document.createElement('div')
    detail.className = 'check-detail'
    detail.textContent = check.detail
    content.append(title, detail)
    const action = document.createElement('div')
    action.className = 'check-action'
    if (check.id === 'node') action.append(nodeSelect())
    const button = document.createElement('button')
    button.className = 'small'
    button.dataset.action = check.action
    button.textContent = actionLabel(check)
    if (check.id === 'service' && !state.checks.find((item) => item.id === 'core').detail.includes('已安装')) {
      button.disabled = true
    }
    if (check.id === 'model' && check.state === 'ok') button.disabled = true
    if (check.id === 'node' && check.state === 'ok') button.classList.add('ghost')
    action.append(button)
    row.append(dot, content, action)
    container.append(row)
  }
}

const render = () => {
  $('port').value = state.port || 7801
  $('dbPath').value = state.dbPath || ''
  $('installRoot').value = state.installRoot || ''
  const missing = state.checks.filter((check) => !check.optional && check.state !== 'ok')
  const readiness = $('readiness')
  readiness.classList.toggle('ready', state.ready)
  readiness.classList.toggle('blocked', !state.ready)
  if (state.ready) {
    if (state.warnings) {
      $('summary').textContent = '核心就绪，但还有 1 项未完成'
      $('summaryDetail').textContent = 'DSH 桥接未安装：核心可用，但不会自动采集/注入；选择一个 dsh 后重装 core 即可补上。'
    } else {
      $('summary').textContent = '全部就绪，可以开始使用'
      $('summaryDetail').textContent = `核心服务运行中：http://127.0.0.1:${state.port}`
    }
  } else {
    $('summary').textContent = missing.length ? `还有 ${missing.length} 项必需项待处理` : '核心可用，但服务未运行'
    $('summaryDetail').textContent = missing.map((check) => check.title).join(' · ') || '点击“一键修复必需项”启动服务。'
  }
  renderChecks()
}

const refresh = async () => {
  state = await window.memoryLauncher.diagnose()
  render()
}

window.memoryLauncher.diagnose().then((data) => { state = data; render() })

const installOptions = () => ({
  port: Number($('port').value) || 7801,
  dbPath: $('dbPath').value.trim(),
  token: $('token').value.trim(),
})

const runInstall = async () => {
  append('\n开始安装/更新…\n')
  const result = await window.memoryLauncher.install(installOptions())
  append(`\n${result.ok ? '安装完成。' : `安装失败：${result.error ?? ''}`}\n`)
  await refresh()
}

const repairAll = async () => {
  setBusy(true)
  try {
    append('\n开始修复必需项…\n')
    if (!state.node?.supported) {
      append(`\n下载 Node ${nodeVersion}…\n`)
      const node = await window.memoryLauncher.installNode(nodeVersion)
      if (!node.ok) throw new Error(node.error ?? 'Node 安装失败')
    }
    await refresh()
    if (!state.checks.find((check) => check.id === 'core').detail.includes('已安装')) {
      await runInstall()
      return
    }
    if (!state.running) {
      const started = await window.memoryLauncher.start()
      if (!started.ok) throw new Error(started.error ?? '服务启动失败')
    }
  } catch (err) {
    append(`\n修复失败：${err?.message ?? err}\n`)
  } finally {
    setBusy(false)
    await refresh()
  }
}

$('refresh').addEventListener('click', refresh)
$('repairAll').addEventListener('click', repairAll)

$('checks').addEventListener('click', async (event) => {
  const button = event.target.closest('button[data-action]')
  if (!button || busy) return
  const action = button.dataset.action
  setBusy(true)
  try {
    if (action === 'node') {
      append(`\n下载 Node ${nodeVersion}…\n`)
      const result = await window.memoryLauncher.installNode(nodeVersion)
      if (!result.ok) throw new Error(result.error ?? 'Node 安装失败')
    } else if (action === 'dsh') {
      const selected = await window.memoryLauncher.chooseDsh()
      if (selected) append(`\n已选择 dsh：${selected}\n`)
    } else if (action === 'core') {
      await runInstall()
    } else if (action === 'service') {
      const result = await window.memoryLauncher.start()
      append(`\n${result.ok ? '服务已启动。' : `服务启动失败：${result.error ?? ''}`}\n`)
    } else if (action === 'model') {
      append('\n开始下载 Qwen3 模型（约 601MB）…\n')
      const result = await window.memoryLauncher.downloadModel()
      append(`\n${result.ok ? '模型下载完成。' : `模型下载失败：${result.error ?? ''}`}\n`)
    } else if (action === 'autostart') {
      const enabled = !state.checks.find((check) => check.id === 'autostart').detail.includes('已开启')
      await window.memoryLauncher.setAutostart(enabled)
    }
  } catch (err) {
    append(`\n操作失败：${err?.message ?? err}\n`)
  } finally {
    setBusy(false)
    await refresh()
  }
})

$('save').addEventListener('click', async () => {
  setBusy(true)
  try {
    const result = await window.memoryLauncher.saveConfig(installOptions())
    append(`\n${result.ok ? '配置已保存并检查。' : `配置失败：${result.error ?? ''}`}\n`)
  } finally {
    setBusy(false)
    await refresh()
  }
})

$('uninstall').addEventListener('click', async () => {
  if (!window.confirm('卸载服务会停止进程并关闭自启动，但保留数据。继续？')) return
  setBusy(true)
  try {
    await window.memoryLauncher.uninstall(false)
    append('\n服务已卸载，数据目录保留。\n')
  } finally {
    setBusy(false)
    await refresh()
  }
})

$('openDsh').addEventListener('click', () => window.memoryLauncher.openDsh())
