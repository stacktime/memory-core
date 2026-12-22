# 桌面安装包

当前产物是**自包含桌面包**：内置 Node 运行时、依赖、模型、插件 tgz 和安装脚本。解压后双击：

- Linux：`install.sh`
- Windows：`install.bat`
- macOS：`install.command`

安装脚本会调用 `app/bin/install.mjs --bundled`：跳过 npm/模型下载，写入 token、安装插件，并注册常驻服务。DSH 仍需用户自备。

**先解压到固定位置再安装**：Linux systemd、macOS LaunchAgent 和 Windows 启动项都会写入绝对路径，安装后移动目录会导致服务找不到程序。

## 构建

```sh
npm run build:desktop                 # 当前平台
npm run build:desktop -- --no-model   # 不打包模型，FTS-only，体积更小
npm run build:desktop:all             # linux-x64 + windows-x64 + macos-arm64
```

产物在 `dist/desktop/`：

- `memory-core-<version>-linux-x64.tar.gz`
- `memory-core-<version>-windows-x64.zip`
- `memory-core-<version>-macos-arm64.tar.gz`
- `SHA256SUMS`（构建后自动生成）

Windows/macOS 的 Node 运行时会从 nodejs.org 下载；Linux x64 直接复用当前 Node。

## GitHub Actions

仓库自带 `.github/workflows/build.yml`：

- `workflow_dispatch`：构建插件 tgz + Linux/Windows/macOS 三个桌面包，上传为 artifacts；
- 推 `v*` tag：构建完成后自动创建 GitHub Release 并挂上全部资产；
- macOS arm64 在 ubuntu runner 上交叉构建（下载 darwin Node + onnx 平台库），避免 `macos-14` 退役和 macOS runner 排队；
- 模型从 hf-mirror 下载并用 Actions cache 缓存（key `qwen3-embedding-0.6b-q8-v1`）。

插件离线包是 `adapters/dsh/plugin/dsh-memory-core-<version>.tgz`；桌面包和 `SHA256SUMS` 在 `dist/desktop/`。

## 平台服务

- Linux：systemd user（无 systemd 时 supervisor）
- Windows：当前用户登录启动项（`Startup\memory-core.vbs`，免管理员），内部用 supervisor 守护并自动重启
- macOS：`~/Library/LaunchAgents/com.memory-core.service.plist`

## 已知边界

- Windows/macOS 包在 Linux 上只能构建和检查目录结构，不能执行验证；正式发布前要在对应平台跑一次。
- 这些是可双击的便携安装包，不是带签名的 `.exe`/`.pkg`。要做系统级原生安装器，需要 Windows NSIS/WiX 和 macOS pkgbuild 的构建机与签名证书。
- macOS x64 的 onnxruntime 二进制当前依赖包未提供，先做 arm64。
