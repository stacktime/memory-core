const $ = (id) => document.getElementById(id)
let info = null
const append = (text) => {
  $('log').textContent += text
  $('log').scrollTop = $('log').scrollHeight
}
window.memoryLauncher.onLog(append)

const refresh = async () => {
  info = await window.memoryLauncher.info()
  $('node').textContent = info.node ? `${info.node.version}${info.node.supported ? ' ✓' : '（版本不满足）'}` : '未找到'
  $('npm').textContent = info.npm || '未找到'
  $('dsh').textContent = info.dsh || '未找到（可仅装核心）'
  $('model').textContent = info.model ? '已下载' : '未下载（FTS 可用）'
  $('modelPath').textContent = info.modelPath || '—'
  $('service').textContent = info.installed ? (info.healthy ? '运行中' : '已安装，未启动') : '未安装'
  $('autostart').textContent = info.autostart ? '已开启' : '未开启'
  $('port').value = info.port || 7801
  $('dbPath').value = info.dbPath || ''
  $('token').placeholder = info.installed ? '已配置（留空保持不变）' : '留空自动生成'
  if (!info.dsh) $('skipHint').textContent = '未找到 dsh：本次可只安装核心记忆服务。'
}

window.memoryLauncher.info().then((data) => { info = data; refresh() })
$('check').addEventListener('click', refresh)
$('installNode').addEventListener('click', async () => {
  append(`\n下载 Node ${$('nodeVersion').value}…\n`)
  await window.memoryLauncher.installNode($('nodeVersion').value)
  refresh()
})
$('chooseDsh').addEventListener('click', async () => {
  const selected = await window.memoryLauncher.chooseDsh()
  if (selected) {
    $('dsh').textContent = selected
    $('skipHint').textContent = ''
  }
})
$('install').addEventListener('click', async () => {
  append('\n开始安装/更新…\n')
  const result = await window.memoryLauncher.install({
    port: Number($('port').value) || 7801,
    dbPath: $('dbPath').value.trim(),
    token: $('token').value.trim(),
  })
  append(`\n${result.ok ? '安装完成。' : `安装失败：${result.error ?? ''}`}\n`)
  refresh()
})
$('uninstall').addEventListener('click', async () => {
  const result = await window.memoryLauncher.uninstall(false)
  append(`\n${result.ok ? '服务已卸载，数据文件保留。' : `卸载失败：${result.error ?? ''}`}\n`)
  refresh()
})
$('downloadModel').addEventListener('click', async () => {
  append('\n开始下载 Qwen3 模型（约 601MB）…\n')
  const result = await window.memoryLauncher.downloadModel()
  append(`\n${result.ok ? '模型下载完成。' : `模型下载失败：${result.error ?? ''}`}\n`)
  refresh()
})
$('save').addEventListener('click', async () => {
  const result = await window.memoryLauncher.saveConfig({
    port: Number($('port').value) || 7801,
    dbPath: $('dbPath').value.trim(),
    token: $('token').value.trim(),
  })
  append(`\n${result.ok ? '配置已保存并检查。' : `配置失败：${result.error ?? ''}`}\n`)
  refresh()
})
$('autostartOn').addEventListener('click', async () => { await window.memoryLauncher.setAutostart(true); refresh() })
$('autostartOff').addEventListener('click', async () => { await window.memoryLauncher.setAutostart(false); refresh() })
$('openDsh').addEventListener('click', () => window.memoryLauncher.openDsh())
