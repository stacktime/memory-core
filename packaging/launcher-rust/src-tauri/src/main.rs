#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::Serialize;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::Duration;
#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x08000000;

fn hide_console(command: &mut Command) -> &mut Command {
    #[cfg(windows)]
    {
        command.creation_flags(CREATE_NO_WINDOW);
    }
    command
}

#[derive(Serialize)]
struct Check {
    id: String,
    title: String,
    state: String,
    detail: String,
    optional: bool,
}

#[derive(Serialize)]
struct Diagnose {
    ready: bool,
    warnings: usize,
    checks: Vec<Check>,
    proxy: String,
}

#[derive(Serialize)]
struct DownloadTest {
    ok: bool,
    status: u16,
    bytes: usize,
    proxy: String,
    error: String,
}

fn home() -> PathBuf {
    dirs::home_dir().unwrap_or_else(|| PathBuf::from("."))
}

fn local_app_data() -> PathBuf {
    std::env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(|| home().join("AppData").join("Local"))
}

fn command_output(command: &str, args: &[&str]) -> Option<String> {
    let mut child = Command::new(command);
    hide_console(&mut child);
    let output = child
        .args(args)
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&output.stdout).trim().to_string();
    if text.is_empty() { None } else { Some(text) }
}

fn node_version() -> Option<String> {
    if let Some(version) = command_output("node", &["--version"]) {
        return Some(version);
    }
    let bundled = PathBuf::from(r"C:\Program Files\nodejs\node.exe");
    if bundled.exists() {
        return command_output(bundled.to_str()?, &["--version"]);
    }
    None
}

fn supported_node(version: &str) -> bool {
    let clean = version.trim_start_matches('v');
    let parts: Vec<u32> = clean.split('.').filter_map(|x| x.parse().ok()).collect();
    if parts.len() < 3 {
        return false;
    }
    (parts[0] == 24 && (parts[1] > 22 || (parts[1] == 22 && parts[2] >= 3)))
        || (parts[0] == 26 && (parts[1] > 13 || (parts[1] == 13 && parts[2] >= 1)))
}

fn dsh_path() -> Option<String> {
    let appdata = std::env::var_os("APPDATA").map(PathBuf::from).unwrap_or_else(|| home().join("AppData").join("Roaming"));
    let candidates = [
        appdata.join("npm").join("dsh.cmd"),
        PathBuf::from(r"C:\Program Files\nodejs\dsh.cmd"),
        local_app_data().join("pnpm").join("dsh.cmd"),
        home().join(".volta").join("bin").join("dsh.exe"),
    ];
    for candidate in candidates {
        if candidate.exists() {
            return Some(candidate.to_string_lossy().to_string());
        }
    }
    command_output("where", &["dsh"])
        .and_then(|text| text.lines().next().map(|line| line.trim().to_string()))
}

fn model_path() -> PathBuf {
    local_app_data()
        .join("MemoryCore")
        .join("models")
        .join("qwen3-embedding-0.6b")
}

fn system_proxy(url: &str) -> String {
    if !cfg!(windows) {
        return "非 Windows：未检测".to_string();
    }
    let script = format!(
        "$p=[System.Net.WebRequest]::GetSystemWebProxy().GetProxy('{}'); if($p){{$p.AbsoluteUri}}",
        url.replace('\'', "")
    );
    let mut powershell = Command::new("powershell.exe");
    hide_console(&mut powershell);
    let output = powershell
        .args(["-NoProfile", "-NonInteractive", "-Command", &script])
        .output();
    let Ok(output) = output else {
        return "代理检测失败".to_string();
    };
    let proxy = String::from_utf8_lossy(&output.stdout).trim().to_string();
    if proxy.is_empty() || proxy == url || proxy.starts_with(url) {
        "DIRECT".to_string()
    } else {
        proxy
    }
}

fn proxy_for(url: &str) -> Option<String> {
    let proxy = system_proxy(url);
    if proxy == "DIRECT" || !proxy.starts_with("http") {
        None
    } else {
        Some(proxy)
    }
}

async fn health() -> bool {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(2))
        .build()
        .ok();
    let Some(client) = client else { return false };
    match client.get("http://127.0.0.1:7801/v1/health").send().await {
        Ok(response) => response.status().is_success(),
        Err(_) => false,
    }
}

#[tauri::command]
async fn diagnose() -> Diagnose {
    let root = local_app_data().join("MemoryCore");
    let app_dir = root.join("app");
    let node = node_version();
    let dsh = dsh_path();
    let installed = app_dir.join("bin").join("install.mjs").exists();
    let running = health().await;
    let model = model_path().join("onnx").join("model_quantized.onnx").exists();
    let proxy = system_proxy("https://github.com");

    let mut checks = Vec::new();
    checks.push(Check {
        id: "node".into(),
        title: "Node.js 运行时".into(),
        state: if node.as_deref().is_some_and(supported_node) { "ok" } else { "bad" }.into(),
        detail: node.clone().unwrap_or_else(|| "未找到；需要 24.22.3+ 或 26.13.1+".into()),
        optional: false,
    });
    checks.push(Check {
        id: "dsh".into(),
        title: "DSH 桥接".into(),
        state: if dsh.is_some() { "ok" } else { "warn" }.into(),
        detail: dsh.clone().unwrap_or_else(|| "未找到 dsh；核心仍可单独运行".into()),
        optional: false,
    });
    checks.push(Check {
        id: "core".into(),
        title: "Memory Core 服务".into(),
        state: if installed { "ok" } else { "bad" }.into(),
        detail: if installed { app_dir.to_string_lossy().to_string() } else { "尚未安装（PoC 暂不执行安装）".into() },
        optional: false,
    });
    checks.push(Check {
        id: "service".into(),
        title: "服务运行状态".into(),
        state: if running { "ok" } else if installed { "warn" } else { "bad" }.into(),
        detail: if running { "运行中：http://127.0.0.1:7801".into() } else { "健康检查失败或未启动".into() },
        optional: false,
    });
    checks.push(Check {
        id: "model".into(),
        title: "Qwen3 模型".into(),
        state: if model { "ok" } else { "optional" }.into(),
        detail: if model { model_path().to_string_lossy().to_string() } else { "未下载；FTS 仍可用（可选）".into() },
        optional: true,
    });

    let warnings = checks.iter().filter(|check| !check.optional && check.state == "warn").count();
    let blocking = checks.iter().filter(|check| !check.optional && check.state == "bad").count();
    Diagnose {
        ready: blocking == 0 && running,
        warnings,
        checks,
        proxy,
    }
}

#[tauri::command]
async fn test_download() -> DownloadTest {
    let url = "https://raw.githubusercontent.com/stacktime/memory-core/main/README.md";
    let proxy = system_proxy(url);
    let mut builder = reqwest::Client::builder().timeout(Duration::from_secs(30));
    if let Some(proxy_url) = proxy_for(url) {
        if let Ok(proxy) = reqwest::Proxy::all(&proxy_url) {
            builder = builder.proxy(proxy);
        }
    }
    let client = match builder.build() {
        Ok(client) => client,
        Err(err) => {
            return DownloadTest { ok: false, status: 0, bytes: 0, proxy, error: err.to_string() };
        }
    };
    match client.get(url).send().await {
        Ok(response) => {
            let status = response.status().as_u16();
            let bytes = match response.bytes().await {
                Ok(bytes) => bytes.len(),
                Err(err) => {
                    return DownloadTest { ok: false, status, bytes: 0, proxy, error: err.to_string() };
                }
            };
            DownloadTest { ok: (200..300).contains(&status), status, bytes, proxy, error: String::new() }
        }
        Err(err) => DownloadTest { ok: false, status: 0, bytes: 0, proxy, error: err.to_string() },
    }
}

#[tauri::command]
fn open_dsh() -> Result<(), String> {
    if cfg!(windows) {
        Command::new("explorer.exe")
            .arg("http://127.0.0.1:3079")
            .spawn()
            .map(|_| ())
            .map_err(|err| err.to_string())
    } else {
        Err("PoC 目前只做 Windows".to_string())
    }
}

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![diagnose, test_download, open_dsh])
        .run(tauri::generate_context!())
        .expect("error while running Memory Core Launcher Rust PoC");
}
