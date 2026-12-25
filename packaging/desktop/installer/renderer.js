const $ = (id) => document.getElementById(id)
const button = $('install')
const log = $('log')
let busy = false

const append = (text) => {
  log.textContent += text
  log.scrollTop = log.scrollHeight
}

window.memoryInstaller.onLog(append)

window.memoryInstaller.info().then((info) => {
  $('version').textContent = info.version
  $('platform').textContent = `${info.platform} / ${info.arch}`
  $('dsh').textContent = info.dsh || '未找到（可仅安装核心服务）'
  $('root').textContent = info.installRoot
  if (!info.dsh) {
    button.textContent = '仅安装核心服务'
    append('\n没有找到 dsh。仍可安装本地记忆服务；安装 DSH 后重新运行安装器即可补装桥接。\n')
  }
})

$('choose').addEventListener('click', async () => {
  const selected = await window.memoryInstaller.chooseDsh()
  if (!selected) return
  $('dsh').textContent = selected
  button.textContent = '安装并启动'
  append(`\n已手动选择 dsh：${selected}\n`)
})

button.addEventListener('click', async () => {
  if (busy) return
  busy = true
  button.disabled = true
  button.textContent = '正在安装…'
  log.textContent = ''
  const result = await window.memoryInstaller.install()
  busy = false
  button.disabled = false
  button.textContent = result.ok
    ? (result.skipBridge ? '核心服务已安装' : '安装完成')
    : '重试安装'
  if (result.ok) button.classList.add('ok')
  else {
    button.classList.add('bad')
    append(`\n${result.error ?? ''}\n`)
  }
})

$('open').addEventListener('click', () => window.memoryInstaller.openDsh())
