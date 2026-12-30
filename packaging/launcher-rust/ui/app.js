const $ = (id) => document.getElementById(id)
const invoke = window.__TAURI__?.core?.invoke
const listen = window.__TAURI__?.event?.listen
let state = null
let busy = false
let nodeVersion = '24.22.3'

const append = (text) => {
  $('log').textContent += `${text}\n`
  $('log').scrollTop = $('log').scrollHeight
}
if (listen) {
  listen('launcher-log', (event) => append(event.payload))
}

const escapeHtml = (text) => String(text)
  .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')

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
  select.addEventListener('change', () => { nodeVersion = select.value })
  return select
}

const actionLabel = (check) => {
  if (check.id === 'node') return check.state === 'ok' ? '重新下载' : '下载/切换'
  if (check.id === 'dsh') return '重新扫描'
  if (check.id === 'core') return check.state === 'ok' ? '重装/更新' : '安装 core'
  if (check.id === 'service') return check.state === 'ok' ? '重启服务' : check.state === 'warn' ? '启动服务' : '先安装 core'
  if (check.id === 'model') return check.state === 'ok' ? '已下载' : '下载模型'
  if (check.id === 'autostart') return check.state === 'ok' ? '关闭自启动' : '开启自启动'
  return '处理'
}

const render = () => {
  $('port').value = state.port || 7801
  $('dbPath').value = state.dbPath || ''
  $('installRoot').value = state.installRoot || ''
  const missing = state.checks.filter((check) => !check.optional && check.state !== 'ok')
  const blocked = !state.ready
  const readiness = $('readiness')
  readiness.classList.toggle('ready', state.ready)
  readiness.classList.toggle('blocked', blocked)
  if (state.ready) {
    if (state.warnings) {
      $('summary').textContent = '核心就绪，但还有 1 项未完成'
      $('summaryDetail').textContent = 'DSH 桥接未安装：核心可用，但不会自动采集/注入。'
    } else {
      $('summary').textContent = '全部就绪，可以开始使用'
      $('summaryDetail').textContent = `核心服务运行中：http://127.0.0.1:${state.port}；系统代理：${state.proxy || 'DIRECT'}`
    }
  } else {
    $('summary').textContent = missing.length ? `还有 ${missing.length} 项必需项待处理` : '核心可用，但服务未运行'
    $('summaryDetail').textContent = missing.map((check) => check.title).join(' · ') || '点击“一键修复必需项”启动服务。'
  }
  const list = $('checks')
  list.textContent = ''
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
    button.dataset.action = check.id
    button.textContent = actionLabel(check)
    const core = state.checks.find((item) => item.id === 'core')
    if (check.id === 'service' && core.state === 'bad') button.disabled = true
    if (check.id === 'model' && check.state === 'ok') button.disabled = true
    if (check.id === 'node' && check.state === 'ok') button.classList.add('ghost')
    action.append(button)
    row.append(dot, content, action)
    list.append(row)
  }
}

const refresh = async () => {
  state = await invoke('diagnose_command')
  render()
}

const installOptions = () => ({
  port: Number($('port').value) || 7801,
  dbPath: $('dbPath').value.trim(),
  token: $('token').value.trim(),
  nodeVersion,
})

const runInstall = async () => {
  append('\n开始安装/更新…\n')
  await invoke('install_command', { options: installOptions() })
  append('\n安装完成。\n')
  await refresh()
}

const repairAll = async () => {
  setBusy(true)
  try {
    if (!state.nodeSupported) {
      append(`\n下载 Node ${nodeVersion}…\n`)
      await invoke('install_node_command', { version: nodeVersion })
    }
    await refresh()
    const core = state.checks.find((check) => check.id === 'core')
    if (core.state === 'bad') {
      await runInstall()
      return
    }
    if (!state.ready) {
      await invoke('start_command')
    }
  } catch (err) {
    append(`\n修复失败：${err}\n`)
  } finally {
    setBusy(false)
    await refresh()
  }
}

$('refresh').addEventListener('click', refresh)
$('repairAll').addEventListener('click', repairAll)
$('test').addEventListener('click', async () => {
  append('\n测试 GitHub 下载…')
  const result = await invoke('test_download')
  append(JSON.stringify(result, null, 2))
})
$('openDsh').addEventListener('click', () => invoke('open_dsh'))

$('checks').addEventListener('click', async (event) => {
  const button = event.target.closest('button[data-action]')
  if (!button || busy) return
  const action = button.dataset.action
  setBusy(true)
  try {
    if (action === 'node') {
      append(`\n下载 Node ${nodeVersion}…\n`)
      await invoke('install_node_command', { version: nodeVersion })
    } else if (action === 'dsh') {
      append('\n重新扫描 DSH…\n')
    } else if (action === 'core') {
      await runInstall()
    } else if (action === 'service') {
      append('\n启动服务…\n')
      await invoke('start_command')
    } else if (action === 'model') {
      append('\n开始下载 Qwen3 模型（约 601MB）…\n')
      await invoke('download_model_command')
      append('\n模型下载完成。\n')
    } else if (action === 'autostart') {
      const enabled = !state.autostart
      await invoke('set_autostart_command', { enabled })
    }
  } catch (err) {
    append(`\n操作失败：${err}\n`)
  } finally {
    setBusy(false)
    await refresh()
  }
})

$('save').addEventListener('click', async () => {
  setBusy(true)
  try {
    await invoke('save_config_command', { options: installOptions() })
    append('\n配置已保存并检查。\n')
  } catch (err) {
    append(`\n配置失败：${err}\n`)
  } finally {
    setBusy(false)
    await refresh()
  }
})

$('uninstall').addEventListener('click', async () => {
  if (!window.confirm('卸载服务会停止进程并关闭自启动，但保留数据。继续？')) return
  setBusy(true)
  try {
    await invoke('uninstall_command', { removeData: false })
    append('\n服务已卸载，数据目录保留。\n')
  } catch (err) {
    append(`\n卸载失败：${err}\n`)
  } finally {
    setBusy(false)
    await refresh()
  }
})

if (!invoke) {
  append('Tauri API 不可用；请通过 Rust exe 启动，而不是普通浏览器。')
} else {
  refresh().catch((err) => append(`诊断失败：${err}`))
}