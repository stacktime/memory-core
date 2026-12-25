# 桌面安装器

桌面发行物现在是 **Electron 安装向导**，不再要求用户解压后跑 `.sh/.bat/.command`。

> Windows 从 0.3.16 起改为独立的 `memory-core-launcher-*.exe`：不内置 Node/模型/依赖，按需从官方源下载；见 [`packaging/launcher/README.md`](../launcher/README.md)。本文其余内容适用于 Linux/macOS 安装器。

产物：

- Windows：`memory-core-setup-<version>-windows-x64.exe`（NSIS，一键安装到当前用户）
- macOS：`memory-core-setup-<version>-macos-arm64.zip`（解压后得到 `Memory Core.app`）
- Linux：`memory-core-setup-<version>-linux-x86_64.AppImage`

双击安装器后，界面点击“安装并启动”即可。安装器会把内置的 Node、依赖、模型和插件复制到当前用户目录，然后调用 `app/bin/install.mjs --bundled` 完成 token、DSH 插件和常驻服务注册。DSH 仍需用户自备；安装器会检查 `dsh` 命令。

## 安装位置

- Windows：`%LOCALAPPDATA%\MemoryCore`
- macOS：`~/Library/Application Support/MemoryCore`
- Linux：`~/.local/share/memory-core`

安装目录固定；服务注册使用这个绝对路径，安装后不要手动移动。

## 构建

安装器由现有 portable payload 派生：

```sh
# 1. 生成当前平台的 payload bundle
npm run build:desktop

# 2. 复制 app/runtime 到 installer payload
node packaging/desktop/installer/stage.mjs --platform linux --arch x64

# 3. 安装 Electron 构建依赖并产出可执行安装器
cd packaging/desktop/installer
npm install
npx electron-builder --linux --x64 --publish never
```

平台命令分别是 `--linux --x64`、`--win --x64`、`--mac --arm64`；产物在 `dist/installer/`。Linux 当前只发 AppImage；deb 需要额外的 fpm 下载，网络稳定后再补。

CI 的 `.github/workflows/build.yml` 会按平台构建 `.exe/.zip/.AppImage`，并生成 `SHA256SUMS-<platform>-<arch>`。macOS 在 Ubuntu 上交叉构建 arm64 `.app` 后 zip；原生 `.dmg` 需要 macOS 构建机和 hdiutil。

## 常驻服务

- Linux：systemd user（无 systemd 时 supervisor）
- Windows：当前用户登录启动项（`Startup\memory-core.vbs`，免管理员），内部 supervisor 守护
- macOS：`~/Library/LaunchAgents/com.memory-core.service.plist`

## 边界

- 当前安装器**未签名**；Windows SmartScreen 和 macOS Gatekeeper 可能提示，正式分发需要代码签名/公证。
- macOS 当前是 `Memory Core.app` 的 zip，不是 `.dmg`；解压后双击 `.app` 即可。
- macOS 先做 arm64；x64 的 onnxruntime 依赖未包含。
- 安装器只支持图形桌面环境；服务器/无桌面环境仍可手动用 `install.sh` 或 `npm start`。
