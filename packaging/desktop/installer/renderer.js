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
  $('dsh').textContent = info.dsh || '未找到 dsh'
  $('root').textContent = info.installRoot
  if (!info.dsh) {
    button.disabled = true
    append('\n没有找到 dsh。请先安装 DeepSeek Harness，把它加入 PATH，然后重新打开安装器。\n')
  }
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
  button.textContent = result.ok ? '安装完成' : '重试安装'
  if (result.ok) button.classList.add('ok')
  else {
    button.classList.add('bad')
    append(`\n${result.error ?? ''}\n`)
  }
})

$('open').addEventListener('click', () => window.memoryInstaller.openDsh())
