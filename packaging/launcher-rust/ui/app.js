const $ = (id) => document.getElementById(id)
const invoke = window.__TAURI__?.core?.invoke

const append = (text) => {
  $('log').textContent += `${text}\n`
  $('log').scrollTop = $('log').scrollHeight
}

const render = (data) => {
  const banner = $('banner')
  banner.classList.toggle('ready', data.ready)
  banner.classList.toggle('blocked', !data.ready)
  $('summary').textContent = data.ready
    ? (data.warnings ? '核心就绪，DSH 桥接未完成' : '全部就绪，可以开始使用')
    : '还有必需项待处理'
  $('proxy').textContent = `系统代理：${data.proxy || 'DIRECT'}`
  $('list').textContent = ''
  for (const check of data.checks) {
    const row = document.createElement('div')
    row.className = 'row'
    const dot = document.createElement('span')
    dot.className = `dot ${check.state}`
    const content = document.createElement('div')
    const title = document.createElement('div')
    title.className = 'title'
    title.textContent = check.title
    if (check.optional) {
      const badge = document.createElement('span')
      badge.className = 'badge'
      badge.textContent = '可选'
      title.append(badge)
    }
    const detail = document.createElement('div')
    detail.className = 'small'
    detail.textContent = check.detail
    content.append(title, detail)
    row.append(dot, content)
    $('list').append(row)
  }
}

const refresh = async () => {
  const data = await invoke('diagnose')
  render(data)
}

if (!invoke) {
  append('Tauri API 不可用；请通过 Rust PoC 的 exe 启动，而不是普通浏览器。')
} else {
  refresh().catch((err) => append(`诊断失败：${err}`))
  $('refresh').addEventListener('click', refresh)
  $('test').addEventListener('click', async () => {
    append('测试 GitHub 下载…')
    const result = await invoke('test_download')
    append(JSON.stringify(result, null, 2))
  })
  $('dsh').addEventListener('click', async () => {
    const result = await invoke('open_dsh')
    if (result) append(result)
  })
}
