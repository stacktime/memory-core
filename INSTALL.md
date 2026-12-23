# 新用户安装

这是一套本地记忆服务 + DSH Web 插件。安装脚本会尽量把新用户需要手动做的事一次做完。

## 一键安装

先准备 Node.js **24.22.3+ 或 26.13.1+**（与 DSH 0.3.0-rc.1 对齐）和可用的 `dsh` 命令，然后在项目目录运行：

```sh
./install.sh
```

默认会：

1. `npm install` 安装核心依赖；
2. 从 hf-mirror 下载 Qwen3-Embedding-0.6B 的 q8 ONNX（约 601MB）；
3. 生成/复用 `MEMORY_CORE_TOKEN`，写入 DSH 凭据和 `config/local.json`；
4. `npm pack` 插件并安装到 DSH `web` profile；
5. 安装常驻服务并启动，等待 `/v1/health` 变绿。

安装过程中会备份被修改的凭据和配置，文件权限保持 `600`。不会打印 token。

## 常用参数

```sh
./install.sh --no-model          # 不下载模型，只用 FTS
./install.sh --no-service        # 只安装，不注册常驻服务
./install.sh --no-plugin         # 只装核心服务，不装 DSH 插件
./install.sh --profile web       # 安装到指定 DSH profile
./install.sh --rotate-token      # 生成新 token 并同时更新两边
./install.sh --token '<value>'   # 指定 token（谨慎使用）
./install.sh --dry-run           # 只打印计划，不写文件
```

## Token 与凭据

安装器读取 `$DSH_HOME/.credentials.yaml`（默认 `~/.dsh/.credentials.yaml`），在 `refs.MEMORY_CORE_TOKEN` 写入 token；同时把同一个值写入 `config/local.json` 的 `server.token`。

- 已有 `MEMORY_CORE_TOKEN` 时会复用，除非传 `--rotate-token`；
- DSH 凭据存储会在文件变更后自动重载；
- 如果安装前 DSH 已经在运行，刷新设置页即可，插件会在下一次请求重新解析 token。

## 常驻服务

安装器按平台选择：

| 环境 | 方式 | 日志/管理 |
|---|---|---|
| Linux + systemd user | `memory-core.service` | `systemctl --user status memory-core` / `journalctl --user -u memory-core` |
| macOS | `~/Library/LaunchAgents/com.memory-core.service.plist` | `data/service.log`；`launchctl` |
| 容器/无 systemd | 自带 `bin/supervise.mjs` | `data/supervisor.log`；`data/supervisor.pid` |

systemd 会尝试 `loginctl enable-linger`；如果系统不允许，注销后服务可能停止，需要手动开启 linger。fallback supervisor 能撑住终端退出，但**不会跨重启自动拉起**，容器里建议配合 Docker `restart: unless-stopped`（后续打包会做）。

停止：

```sh
# systemd
systemctl --user stop memory-core

# fallback supervisor
kill "$(cat data/supervisor.pid)"
```

## 验证

```sh
curl -s http://127.0.0.1:7801/v1/health
```

然后刷新 DSH 设置页：

- 状态应为绿色；
- 数据面板能看到 episode / 向量索引；
- 正常聊天一轮后，设置页计数增长。

## 常见问题

| 现象 | 处理 |
|---|---|
| `Node.js 24.22.3+ or 26.13.1+ is required` | 升级 Node 到 24 LTS 或 26 LTS |
| `dsh is not installed` | 先安装/配置 DSH，或加 `--no-plugin`（仍需 DSH_HOME 写凭据） |
| 模型下载中断 | 重新运行脚本，curl 会断点续传 |
| 设置页红色/401 | 确认 DSH 凭据与 `config/local.json` 的 token 一致；必要时 `--rotate-token` 后重启服务 |
| 服务没起来 | 看 `data/supervisor.log`、systemd/launchd 日志；确认端口 7801 未被占用 |
| 想换回手动启动 | `./install.sh --no-service`，然后 `npm start` |

## 手动安装（开发者）

如果不想用脚本，按 [README](README.md) 的“快速开始 / 向量检索”手动执行；常驻可用 `npm run service` 启动 supervisor。

## 桌面安装包

`packaging/desktop/build.mjs` 会生成三个自包含桌面包（内置 Node、依赖、模型、插件 tgz）：

- `memory-core-<version>-linux-x64.tar.gz`
- `memory-core-<version>-windows-x64.zip`
- `memory-core-<version>-macos-arm64.tar.gz`

解压到固定目录后双击：

- Linux：`install.sh`
- Windows：`install.bat`
- macOS：`install.command`

安装器会走 `--bundled` 模式：不再 npm install/下载模型，只写 token、装插件、注册常驻服务。DSH 仍需用户自备。当前是可双击的便携安装包，不是带签名的 `.exe`/`.pkg`；原生安装器要对应平台的构建机和签名证书。
