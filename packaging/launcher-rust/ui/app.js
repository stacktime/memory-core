const $ = (id) => document.getElementById(id)
const invoke = window.__TAURI__?.core?.invoke
const listen = window.__TAURI__?.event?.listen
let state = null
let busy = false
let nodeVersion = '24.22.3'
let testing = false
let progressTimer = null

const stamp = () => new Date().toLocaleTimeString('zh-CN', { hour12: false })
const append = (text) => {
  $('log').textContent += `[${stamp()}] ${text}\n`
  $('log').scrollTop = $('log').scrollHeight
}
const setLogState = (text) => { $('logState').textContent = text }
const progress = (text) => {
  setLogState('进行中')
  append(text)
}
if (listen) {
  listen('launcher-log', (event) => append(event.payload))
  listen('launcher-stage', (event) => {
    $('progressLabel').textContent = event.payload
    $('progressDetail').textContent = ''
    $('progressBar').classList.add('indeterminate')
  })
  listen('launcher-progress', (event) => {
    const data = event.payload
    $('progressLabel').textContent = data.label || '下载中'
    $('progressBar').classList.remove('indeterminate')
    $('progressBar').style.width = `${Math.min(100, Number(data.percent) || 0)}%`
    const mb = (value) => `${(Number(value) / 1024 / 1024).toFixed(1)}MB`
    const speed = data.speed_bps ? `${(Number(data.speed_bps) / 1024 / 1024).toFixed(1)}MB/s` : ''
    const eta = data.eta_secs ? `剩余 ${Math.ceil(Number(data.eta_secs))}s` : ''
    $('progressDetail').textContent = data.total
      ? `${mb(data.downloaded)} / ${mb(data.total)}${speed ? ` · ${speed}` : ''}${eta ? ` · ${eta}` : ''}`
      : `${mb(data.downloaded)} · ${speed || '连接中'}`
  })
}

const resetProgress = () => {
  clearTimeout(progressTimer)
  $('progressLabel').textContent = ''
  $('progressDetail').textContent = ''
  $('progressBar').classList.remove('indeterminate')
  $('progressBar').style.width = '0%'
}

const showIndeterminate = (label) => {
  clearTimeout(progressTimer)
  $('progressLabel').textContent = label
  $('progressDetail').textContent = ''
  $('progressBar').classList.add('indeterminate')
}

const setBusy = (value) => {
  busy = value
  for (const button of document.querySelectorAll('button')) {
    if (button.id === 'cancelTest') continue
    button.disabled = value
  }
  setLogState(value ? '执行中…' : '就绪')
  if (value) showIndeterminate('处理中…')
  else {
    $('progressBar').classList.remove('indeterminate')
    $('progressBar').style.width = '100%'
    $('progressLabel').textContent = '完成'
    progressTimer = setTimeout(resetProgress, 1400)
  }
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
  select.addEventListener('change', () => {
    nodeVersion = select.value
    append(`Node 版本切换为 ${nodeVersion}`)
  })
  return select
}

const actionLabel = (check) => {
  if (check.id === 'node') return check.state === 'ok' ? '重新下载' : '下载/切换'
  if (check.id === 'dsh') return check.state === 'ok' ? '重新选择' : '选择 Agent'
  if (check.id === 'core') return check.state === 'ok' ? '重装/更新' : '安装 core'
  if (check.id === 'service') return check.state === 'ok' ? '重启服务' : check.state === 'warn' ? '启动服务' : '先安装 core'
  if (check.id === 'model') return check.state === 'ok' ? '删除模型' : '下载模型'
  if (check.id === 'autostart') return check.state === 'ok' ? '关闭自启动' : '开启自启动'
  return '处理'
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
      $('summary').textContent = '核心就绪，但 Agent 平台桥接未完成'
      $('summaryDetail').textContent = `核心运行中，系统代理 ${state.proxy || 'DIRECT'}；未发现已支持的 Agent 平台，不会自动采集/注入。`
    } else {
      $('summary').textContent = '全部就绪，可以开始使用'
      $('summaryDetail').textContent = `核心运行中：http://127.0.0.1:${state.port}；系统代理 ${state.proxy || 'DIRECT'}`
    }
  } else {
    $('summary').textContent = missing.length ? `还有 ${missing.length} 项必需项待处理` : '核心可用，但服务未运行'
    $('summaryDetail').textContent = missing.map((check) => check.title).join(' · ') || '点击“一键修复必需项”启动服务。'
  }
  const repair = $('repairAll')
  repair.disabled = state.ready && state.warnings === 0
  repair.textContent = repair.disabled ? '必需项已就绪' : '一键修复必需项'
  repair.title = '只自动处理 Node、core 安装和服务启动；不会自动安装 Agent 平台'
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
    if (check.id === 'model' && state.modelPath) title.title = `下载路径：${state.modelPath}`
    if (check.optional) {
      const badge = document.createElement('span')
      badge.className = 'badge'
      badge.textContent = '可选'
      title.append(badge)
    }
    const detail = document.createElement('div')
    detail.className = 'check-detail'
    detail.textContent = check.detail
    detail.title = check.id === 'model' ? (state.modelPath || check.detail) : check.detail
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
    if (check.id === 'node' && check.state === 'ok') button.classList.add('ghost')
    action.append(button)
    row.append(dot, content, action)
    list.append(row)
  }
}

const refresh = async (showLog = false) => {
  state = await invoke('diagnose_command')
  render()
  if (showLog) append('状态已刷新')
}

const installOptions = () => ({
  port: Number($('port').value) || 7801,
  dbPath: $('dbPath').value.trim(),
  token: $('token').value.trim(),
  nodeVersion,
})

const runInstall = async () => {
  progress('开始安装/更新 core，请稍候…')
  await invoke('install_command', { options: installOptions() })
  append('安装/更新完成')
  await refresh()
}

const repairAll = async () => {
  if (state.ready && state.warnings > 0) {
    append('核心服务已就绪；Agent 平台桥接属于外部安装，启动器不会自动安装或打开。')
    return
  }
  if (state.ready) {
    append('所有必需项已就绪，无需修复。')
    return
  }
  setBusy(true)
  try {
    progress('开始检查并修复必需项…')
    if (!state.nodeSupported) {
      progress(`下载 Node ${nodeVersion}…`)
      await invoke('install_node_command', { version: nodeVersion })
    }
    await refresh()
    const core = state.checks.find((check) => check.id === 'core')
    if (core.state === 'bad') {
      await runInstall()
      return
    }
    if (!state.ready) {
      progress('服务未运行，正在启动…')
      await invoke('start_command')
    }
    append('必需项修复完成')
  } catch (err) {
    append(`修复失败：${err}`)
  } finally {
    setBusy(false)
    await refresh()
  }
}

$('refresh').addEventListener('click', async () => {
  setBusy(true)
  try {
    progress('重新检查环境…')
    await refresh(true)
  } catch (err) {
    append(`检查失败：${err}`)
  } finally {
    setBusy(false)
  }
})
$('repairAll').addEventListener('click', repairAll)
$('test').addEventListener('click', async () => {
  testing = true
  $('cancelTest').hidden = false
  setBusy(true)
  try {
    progress('测试 GitHub 连通性（GitHub 仓库 / 源码归档 / raw）…')
    showIndeterminate('测试 GitHub 连通性…')
    const result = await invoke('test_download')
    append(JSON.stringify(result, null, 2))
  } catch (err) {
    append(`测试失败：${err}`)
  } finally {
    testing = false
    $('cancelTest').hidden = true
    setBusy(false)
  }
})
$('cancelTest').addEventListener('click', async () => {
  await invoke('cancel_test')
  append('已请求取消当前测试；正在等待当前请求返回（最多约 15 秒）…')
})
$('checks').addEventListener('click', async (event) => {
  const button = event.target.closest('button[data-action]')
  if (!button || busy) return
  const action = button.dataset.action
  const title = state.checks.find((check) => check.id === action)?.title ?? action
  setBusy(true)
  try {
    if (action === 'node') {
      progress(`${title}：下载/切换 Node ${nodeVersion}…`)
      await invoke('install_node_command', { version: nodeVersion })
    } else if (action === 'dsh') {
      progress('选择 Agent 平台可执行文件…')
      const picked = await invoke('choose_agent_path')
      append(picked ? `已选择 Agent 平台：${picked}` : '未选择文件')
    } else if (action === 'core') {
      await runInstall()
    } else if (action === 'service') {
      progress('启动/重启服务…')
      await invoke('start_command')
    } else if (action === 'model') {
      const hasModel = state.checks.find((check) => check.id === 'model').state === 'ok'
      if (hasModel) {
        progress('删除向量模型…')
        await invoke('delete_model_command')
        append('向量模型已删除，服务已切回 FTS')
      } else {
        progress('开始下载向量模型 Qwen3-Embedding-0.6B（约 601MB）…')
        await invoke('download_model_command')
        append('向量模型下载完成')
      }
    } else if (action === 'autostart') {
      const enabled = !state.autostart
      progress(`${enabled ? '开启' : '关闭'}登录自启动…`)
      await invoke('set_autostart_command', { enabled })
    }
  } catch (err) {
    append(`操作失败：${err}`)
  } finally {
    setBusy(false)
    await refresh()
    append('操作结束')
  }
})

$('save').addEventListener('click', async () => {
  setBusy(true)
  try {
    progress('保存服务配置并检查…')
    await invoke('save_config_command', { options: installOptions() })
    append('配置已保存并检查')
  } catch (err) {
    append(`配置失败：${err}`)
  } finally {
    setBusy(false)
    await refresh()
  }
})

$('saveInstallRoot').addEventListener('click', async () => {
  const path = $('installRoot').value.trim()
  setBusy(true)
  try {
    progress(`保存安装目录：${path || '默认'}`)
    await invoke('set_install_root_command', { path })
    append('安装目录已保存，下次启动会读取该路径')
  } catch (err) {
    append(`保存安装目录失败：${err}`)
  } finally {
    setBusy(false)
    await refresh()
  }
})

$('uninstall').addEventListener('click', () => {
  $('deleteData').checked = false
  $('uninstallModal').hidden = false
})
$('cancelUninstall').addEventListener('click', () => {
  $('uninstallModal').hidden = true
})
$('confirmUninstall').addEventListener('click', async () => {
  const removeData = $('deleteData').checked
  $('uninstallModal').hidden = true
  setBusy(true)
  try {
    progress(removeData ? '卸载服务并删除数据…' : '卸载服务，保留数据…')
    await invoke('uninstall_command', { removeData })
    append(removeData ? '服务与数据已删除' : '服务已卸载，数据目录保留')
  } catch (err) {
    append(`卸载失败：${err}`)
  } finally {
    setBusy(false)
    await refresh()
  }
})

if (!invoke) {
  append('Tauri API 不可用；请通过 Rust exe 启动，而不是普通浏览器。')
} else {
  progress('启动检查，读取环境状态…')
  refresh().then(() => setLogState('就绪')).catch((err) => append(`诊断失败：${err}`))
}
