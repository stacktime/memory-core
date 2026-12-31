#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use futures_util::StreamExt;
use reqwest::Client;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::fs::{self, File, OpenOptions};
use std::io::{copy, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};
use uuid::Uuid;
use zip::ZipArchive;

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x08000000;

const SOURCE_VERSION: &str = "0.4.1";
const NODE_MIN_24: (u64, u64, u64) = (24, 22, 3);
const NODE_MIN_26: (u64, u64, u64) = (26, 13, 1);
static CANCEL_TEST: AtomicBool = AtomicBool::new(false);
static CHOSEN_DSH: Mutex<Option<PathBuf>> = Mutex::new(None);

#[cfg(windows)]
#[link(name = "kernel32")]
extern "system" {
    fn GetOEMCP() -> u32;
}

fn decode_console(bytes: &[u8]) -> String {
    if let Ok(text) = std::str::from_utf8(bytes) {
        return text.to_string();
    }
    #[cfg(windows)]
    {
        let codepage = unsafe { GetOEMCP() };
        let encoding = match codepage {
            65001 => encoding_rs::UTF_8,
            936 => encoding_rs::GBK,
            950 => encoding_rs::BIG5,
            932 => encoding_rs::SHIFT_JIS,
            _ => encoding_rs::WINDOWS_1252,
        };
        let (decoded, _, _) = encoding.decode(bytes);
        return decoded.into_owned();
    }
    #[cfg(not(windows))]
    {
        String::from_utf8_lossy(bytes).to_string()
    }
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
#[serde(rename_all = "camelCase")]
struct Diagnose {
    ready: bool,
    warnings: usize,
    checks: Vec<Check>,
    proxy: String,
    port: u16,
    db_path: String,
    autostart: bool,
    install_root: String,
    model_path: String,
    node_version: String,
    node_supported: bool,
    dsh: String,
}

#[derive(Serialize)]
struct DownloadTest {
    name: String,
    url: String,
    ok: bool,
    status: u16,
    bytes: usize,
    proxy: String,
    error: String,
}

#[derive(Serialize, Clone)]
struct Progress {
    label: String,
    downloaded: u64,
    total: u64,
    percent: f64,
    speed_bps: u64,
    eta_secs: u64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct InstallOptions {
    port: u16,
    db_path: String,
    token: String,
    node_version: String,
    install_root: String,
}

fn home() -> PathBuf {
    dirs::home_dir().unwrap_or_else(|| PathBuf::from("."))
}

fn local_app_data() -> PathBuf {
    if cfg!(target_os = "windows") {
        return std::env::var_os("LOCALAPPDATA")
            .map(PathBuf::from)
            .unwrap_or_else(|| home().join("AppData").join("Local"));
    }
    data_home()
}

fn data_home() -> PathBuf {
    #[cfg(target_os = "macos")]
    {
        return home().join("Library").join("Application Support");
    }
    #[cfg(not(target_os = "macos"))]
    {
        std::env::var_os("XDG_DATA_HOME")
            .map(PathBuf::from)
            .unwrap_or_else(|| home().join(".local").join("share"))
    }
}

fn config_home() -> PathBuf {
    if cfg!(target_os = "windows") {
        return std::env::var_os("LOCALAPPDATA")
            .map(PathBuf::from)
            .unwrap_or_else(|| home().join("AppData").join("Local"));
    }
    #[cfg(target_os = "macos")]
    {
        return home().join("Library").join("Application Support");
    }
    #[cfg(not(target_os = "macos"))]
    {
        std::env::var_os("XDG_CONFIG_HOME")
            .map(PathBuf::from)
            .unwrap_or_else(|| home().join(".config"))
    }
}

fn settings_path() -> PathBuf {
    config_home().join("MemoryCoreLauncher").join("settings.json")
}

fn default_root() -> PathBuf {
    if cfg!(target_os = "windows") {
        return std::env::var_os("LOCALAPPDATA")
            .map(PathBuf::from)
            .unwrap_or_else(|| home().join("AppData").join("Local"))
            .join("MemoryCore");
    }
    data_home().join("MemoryCore")
}

fn root_dir() -> PathBuf {
    let default = default_root();
    let Ok(text) = fs::read_to_string(settings_path()) else { return default };
    let Ok(value) = serde_json::from_str::<Value>(&text) else { return default };
    value.get("installRoot")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|path| !path.is_empty())
        .map(PathBuf::from)
        .unwrap_or(default)
}

fn ready_marker() -> PathBuf {
    root_dir().join(".install-ready")
}

fn is_ready() -> bool {
    ready_marker().exists() && app_dir().join("bin").join("install.mjs").exists()
}

fn set_install_root(path: &str) -> Result<(), String> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err("安装目录不能为空".into());
    }
    let target = PathBuf::from(trimmed);
    if !target.is_absolute() {
        return Err("安装目录必须是绝对路径".into());
    }
    if app_dir().join("bin").join("install.mjs").exists() && target != root_dir() {
        return Err("服务已安装，请先卸载再修改安装目录".into());
    }
    fs::create_dir_all(&target).map_err(|err| err.to_string())?;
    let path = settings_path();
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|err| err.to_string())?;
    }
    fs::write(path, format!("{}\n", serde_json::to_string_pretty(&json!({ "installRoot": target.to_string_lossy() })).unwrap_or_default()))
        .map_err(|err| err.to_string())
}

fn app_dir() -> PathBuf {
    root_dir().join("app")
}

fn runtime_dir() -> PathBuf {
    root_dir().join("runtime")
}

fn runtime_node() -> PathBuf {
    if cfg!(target_os = "windows") {
        runtime_dir().join("node.exe")
    } else {
        runtime_dir().join("bin").join("node")
    }
}

fn runtime_npm() -> PathBuf {
    if cfg!(target_os = "windows") {
        runtime_dir().join("npm.cmd")
    } else {
        runtime_dir().join("bin").join("npm")
    }
}

fn model_dir() -> PathBuf {
    root_dir().join("models").join("qwen3-embedding-0.6b")
}

fn autostart_file() -> PathBuf {
    if cfg!(target_os = "windows") {
        return std::env::var_os("APPDATA")
            .map(PathBuf::from)
            .unwrap_or_else(|| home().join("AppData").join("Roaming"))
            .join("Microsoft")
            .join("Windows")
            .join("Start Menu")
            .join("Programs")
            .join("Startup")
            .join("memory-core.vbs");
    }
    #[cfg(target_os = "macos")]
    {
        return home().join("Library").join("LaunchAgents").join("com.stacktime.memorycore.launcher.plist");
    }
    #[cfg(not(target_os = "macos"))]
    {
        config_home().join("autostart").join("memory-core.desktop")
    }
}

fn hide_console(command: &mut Command) -> &mut Command {
    #[cfg(windows)]
    {
        command.creation_flags(CREATE_NO_WINDOW);
    }
    command
}

fn emit(app: &AppHandle, message: impl AsRef<str>) {
    let text = message.as_ref();
    let _ = app.emit("launcher-log", text.to_string());
    if let Ok(mut log) = OpenOptions::new()
        .create(true)
        .append(true)
        .open(settings_path().parent().unwrap_or(Path::new(".")).join("launcher.log"))
    {
        let _ = writeln!(log, "[{}] {}", chrono_stamp(), text);
    }
}

fn emit_stage(app: &AppHandle, message: impl AsRef<str>) {
    let _ = app.emit("launcher-stage", message.as_ref().to_string());
}

fn chrono_stamp() -> String {
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default();
    format!("{}", now.as_secs())
}

fn emit_progress(app: &AppHandle, label: &str, downloaded: u64, total: u64, speed_bps: u64, eta_secs: u64) {
    let percent = if total > 0 { (downloaded as f64 / total as f64) * 100.0 } else { 0.0 };
    let _ = app.emit("launcher-progress", Progress {
        label: label.to_string(),
        downloaded,
        total,
        percent,
        speed_bps,
        eta_secs,
    });
}

fn command_output(program: &str, args: &[&str]) -> Option<String> {
    let mut child = Command::new(program);
    hide_console(&mut child);
    let output = child.args(args).output().ok()?;
    if !output.status.success() {
        return None;
    }
    let text = decode_console(&output.stdout).trim().to_string();
    if text.is_empty() { None } else { Some(text) }
}

fn where_all(name: &str) -> Vec<PathBuf> {
    let locator = if cfg!(target_os = "windows") { "where" } else { "which" };
    let mut child = Command::new(locator);
    hide_console(&mut child);
    let output = child.arg(name).output().ok();
    let Some(output) = output else { return Vec::new() };
    if !output.status.success() {
        return Vec::new();
    }
    decode_console(&output.stdout)
        .lines()
        .map(|line| PathBuf::from(line.trim()))
        .filter(|path| path.exists())
        .collect()
}

fn normalize_program(path: &Path) -> PathBuf {
    if path.extension().is_some() {
        return path.to_path_buf();
    }
    for extension in ["cmd", "exe", "bat"] {
        let candidate = path.with_extension(extension);
        if candidate.exists() {
            return candidate;
        }
    }
    path.to_path_buf()
}

fn pick_windows_executable(paths: Vec<PathBuf>) -> Option<PathBuf> {
    for path in &paths {
        if matches!(path.extension().and_then(|value| value.to_str()), Some("exe" | "cmd" | "bat")) {
            return Some(path.clone());
        }
    }
    paths.into_iter().next().map(|path| normalize_program(&path))
}

fn parse_version(version: &str) -> Option<(u64, u64, u64)> {
    let clean = version.trim_start_matches('v');
    let parts: Vec<u64> = clean.split('.').filter_map(|x| x.parse().ok()).collect();
    if parts.len() < 3 { None } else { Some((parts[0], parts[1], parts[2])) }
}

fn supported_node(version: &str) -> bool {
    let Some((major, minor, patch)) = parse_version(version) else { return false };
    (major == NODE_MIN_24.0 && (minor > 22 || (minor == 22 && patch >= 3)))
        || (major == NODE_MIN_26.0 && (minor > 13 || (minor == 13 && patch >= 1)))
}

fn node_info() -> Option<(PathBuf, String)> {
    if runtime_node().exists() {
        if let Some(version) = command_output(runtime_node().to_string_lossy().as_ref(), &["--version"]) {
            return Some((runtime_node(), version));
        }
    }
    if let Some(path) = pick_windows_executable(where_all("node")) {
        if let Some(version) = command_output(path.to_string_lossy().as_ref(), &["--version"]) {
            return Some((path, version));
        }
    }
    for candidate in [
        PathBuf::from("/usr/local/bin/node"),
        PathBuf::from("/opt/homebrew/bin/node"),
        home().join(".local").join("bin").join("node"),
    ] {
        if candidate.exists() {
            if let Some(version) = command_output(candidate.to_string_lossy().as_ref(), &["--version"]) {
                return Some((candidate, version));
            }
        }
    }
    let bundled = PathBuf::from(r"C:\Program Files\nodejs\node.exe");
    if bundled.exists() {
        if let Some(version) = command_output(bundled.to_string_lossy().as_ref(), &["--version"]) {
            return Some((bundled, version));
        }
    }
    None
}

fn npm_path() -> Option<PathBuf> {
    if runtime_npm().exists() {
        return Some(runtime_npm());
    }
    pick_windows_executable(where_all("npm"))
}

fn dsh_path() -> Option<String> {
    if let Ok(chosen) = CHOSEN_DSH.lock() {
        if let Some(path) = chosen.as_ref() {
            if path.exists() {
                return Some(path.to_string_lossy().to_string());
            }
        }
    }
    if let Some(path) = std::env::var_os("DSH_BIN").map(PathBuf::from) {
        if path.exists() {
            return Some(path.to_string_lossy().to_string());
        }
    }
    let appdata = std::env::var_os("APPDATA").map(PathBuf::from).unwrap_or_else(|| home().join("AppData").join("Roaming"));
    let candidates = [
        appdata.join("npm").join("dsh.cmd"),
        PathBuf::from(r"C:\Program Files\nodejs\dsh.cmd"),
        local_app_data().join("pnpm").join("dsh.cmd"),
        local_app_data().join("Volta").join("bin").join("dsh.exe"),
        home().join(".volta").join("bin").join("dsh.exe"),
        home().join("scoop").join("shims").join("dsh.cmd"),
        PathBuf::from(r"C:\ProgramData\chocolatey\bin\dsh.exe"),
        local_app_data().join("Microsoft").join("WinGet").join("Links").join("dsh.exe"),
    ];
    for candidate in candidates {
        if candidate.exists() {
            return Some(candidate.to_string_lossy().to_string());
        }
    }
    for candidate in [
        PathBuf::from("/usr/local/bin/dsh"),
        PathBuf::from("/opt/homebrew/bin/dsh"),
        home().join(".local").join("bin").join("dsh"),
        home().join(".npm-global").join("bin").join("dsh"),
        home().join(".volta").join("bin").join("dsh"),
        home().join(".bun").join("bin").join("dsh"),
    ] {
        if candidate.exists() {
            return Some(candidate.to_string_lossy().to_string());
        }
    }
    pick_windows_executable(where_all("dsh")).map(|path| path.to_string_lossy().to_string())
}

fn system_proxy(url: &str) -> String {
    if !cfg!(windows) {
        for key in ["HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy"] {
            if let Some(value) = std::env::var_os(key) {
                let value = value.to_string_lossy().to_string();
                if !value.trim().is_empty() {
                    return value;
                }
            }
        }
        return "DIRECT".to_string();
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
    let Ok(output) = output else { return "代理检测失败".to_string() };
    let proxy = decode_console(&output.stdout).trim().to_string();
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

fn proxy_env(url: &str) -> Vec<(String, String)> {
    match proxy_for(url) {
        Some(proxy) => vec![
            ("HTTP_PROXY".into(), proxy.clone()),
            ("HTTPS_PROXY".into(), proxy.clone()),
            ("npm_config_proxy".into(), proxy.clone()),
            ("npm_config_https_proxy".into(), proxy),
        ],
        None => Vec::new(),
    }
}

fn http_client(url: &str) -> Result<Client, String> {
    http_client_with_timeout(url, 600)
}

fn http_client_with_timeout(url: &str, seconds: u64) -> Result<Client, String> {
    let mut builder = Client::builder()
        .connect_timeout(Duration::from_secs(8))
        .timeout(Duration::from_secs(seconds));
    if let Some(proxy) = proxy_for(url) {
        builder = builder.proxy(reqwest::Proxy::all(&proxy).map_err(|err| err.to_string())?);
    }
    builder.build().map_err(|err| err.to_string())
}

async fn download(url: &str, target: &Path, app: &AppHandle) -> Result<(), String> {
    fs::create_dir_all(target.parent().ok_or("目标目录无效")?).map_err(|err| err.to_string())?;
    for attempt in 1..=3 {
        let temp = target.with_extension("part");
        emit(app, format!("下载 {}", url));
        let client = http_client(url)?;
        let label = target.file_name().and_then(|value| value.to_str()).unwrap_or("文件").to_string();
        emit_stage(app, format!("下载 {}", label));
        let result = async {
            let response = client.get(url).send().await.map_err(|err| err.to_string())?;
            if !response.status().is_success() {
                return Err(format!("HTTP {}", response.status()));
            }
            let total = response.content_length().unwrap_or(0);
            let mut downloaded = 0u64;
            let started = Instant::now();
            let mut last_emit = Instant::now() - Duration::from_secs(1);
            emit_progress(app, &label, 0, total, 0, 0);
            let mut file = File::create(&temp).map_err(|err| err.to_string())?;
            let mut stream = response.bytes_stream();
            while let Some(chunk) = stream.next().await {
                let chunk = chunk.map_err(|err| err.to_string())?;
                file.write_all(&chunk).map_err(|err| err.to_string())?;
                downloaded += chunk.len() as u64;
                if last_emit.elapsed() >= Duration::from_millis(200) {
                    let elapsed = started.elapsed().as_secs_f64().max(0.001);
                    let speed = (downloaded as f64 / elapsed) as u64;
                    let eta = if speed > 0 && total > downloaded { (total - downloaded) / speed } else { 0 };
                    emit_progress(app, &label, downloaded, total, speed, eta);
                    last_emit = Instant::now();
                }
            }
            emit_progress(app, &label, downloaded, total, 0, 0);
            fs::rename(&temp, target).map_err(|err| err.to_string())
        }.await;
        match result {
            Ok(()) => return Ok(()),
            Err(err) => {
                let _ = fs::remove_file(&temp);
                if attempt == 3 {
                    return Err(err);
                }
                emit(app, format!("下载中断，重试 {}/3（{}）", attempt, err));
            }
        }
    }
    Err("下载失败".into())
}

fn extract_zip(path: &Path, dest: &Path, strip_first: bool) -> Result<(), String> {
    let file = File::open(path).map_err(|err| err.to_string())?;
    let mut archive = ZipArchive::new(file).map_err(|err| err.to_string())?;
    for index in 0..archive.len() {
        let mut entry = archive.by_index(index).map_err(|err| err.to_string())?;
        let Some(name) = entry.enclosed_name() else { continue };
        let relative = if strip_first {
            name.components().skip(1).collect::<PathBuf>()
        } else {
            name.to_path_buf()
        };
        if relative.as_os_str().is_empty() {
            continue;
        }
        let target = dest.join(relative);
        if entry.is_dir() {
            fs::create_dir_all(&target).map_err(|err| err.to_string())?;
            continue;
        }
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent).map_err(|err| err.to_string())?;
        }
        let mut output = File::create(&target).map_err(|err| err.to_string())?;
        copy(&mut entry, &mut output).map_err(|err| err.to_string())?;
    }
    Ok(())
}

fn quote_win(value: &str) -> String {
    if value.contains(' ') || value.contains('"') {
        format!("\"{}\"", value.replace('"', "\"\""))
    } else {
        value.to_string()
    }
}

fn run_hidden(program: &str, args: &[String], cwd: Option<&Path>, envs: &[(String, String)]) -> Result<(bool, i32, String), String> {
    let normalized = normalize_program(Path::new(program));
    let program = normalized.to_string_lossy().to_string();
    let is_cmd = program.ends_with(".cmd") || program.ends_with(".bat");
    let mut command = if is_cmd {
        let mut cmd = Command::new(std::env::var("ComSpec").unwrap_or_else(|_| "cmd.exe".into()));
        hide_console(&mut cmd);
        let line = std::iter::once(program.to_string())
            .chain(args.iter().cloned())
            .map(|item| quote_win(&item))
            .collect::<Vec<_>>()
            .join(" ");
        let wrapped = format!("\"{}\"", line);
        cmd.args(["/d", "/s", "/c", wrapped.as_str()]);
        cmd
    } else {
        let mut cmd = Command::new(&program);
        hide_console(&mut cmd);
        cmd.args(args);
        cmd
    };
    if let Some(cwd) = cwd {
        command.current_dir(cwd);
    }
    for (key, value) in envs {
        command.env(key, value);
    }
    let command_label = if is_cmd {
        format!("cmd.exe /d /s /c {} {}", program, args.join(" "))
    } else {
        format!("{} {}", program, args.join(" "))
    };
    let output = command
        .output()
        .map_err(|err| format!("执行 {} 失败：{}", command_label, err))?;
    let text = format!(
        "{}{}",
        decode_console(&output.stdout),
        decode_console(&output.stderr)
    );
    Ok((output.status.success(), output.status.code().unwrap_or(-1), text))
}

fn tail_lines(text: &str, max: usize) -> String {
    let lines: Vec<&str> = text.lines().collect();
    lines[lines.len().saturating_sub(max)..].join("\n").trim().to_string()
}

fn npm_hint(output: &str, command: &str) -> String {
    let lower = output.to_lowercase();
    let reason = if lower.contains("econnrefused") || lower.contains("etimedout") || lower.contains("eai_again") || lower.contains("enotfound") {
        "网络/DNS/代理连接失败"
    } else if lower.contains("e404") || lower.contains(" 404 ") {
        "registry 上找不到依赖版本"
    } else if lower.contains("eacces") || lower.contains("eperm") || lower.contains("operation not permitted") {
        "文件权限不足，或安装目录被占用"
    } else if lower.contains("ssl") || lower.contains("certificate") || lower.contains("tls") {
        "TLS/证书校验失败，常见于代理或公司网关"
    } else if lower.contains("proxy") {
        "代理配置导致 npm 请求失败"
    } else {
        "依赖安装失败"
    };
    format!(
        "原因判断：{reason}\n建议：\n1. 在终端手动运行上面的命令，查看完整 npm 输出；\n2. 检查系统代理/PAC 是否允许 npm registry；\n3. 删除安装目录下的 node_modules 后重试；\n4. 如果使用公司代理，确认代理不需要认证。"
    )
}

async fn health() -> bool {
    let Ok(client) = Client::builder().timeout(Duration::from_secs(2)).build() else { return false };
    match client.get("http://127.0.0.1:7801/v1/health").send().await {
        Ok(response) => response.status().is_success(),
        Err(_) => false,
    }
}

async fn wait_health(port: u16) -> bool {
    let Ok(client) = Client::builder().timeout(Duration::from_secs(2)).build() else { return false };
    for _ in 0..40 {
        if let Ok(response) = client.get(format!("http://127.0.0.1:{}/v1/health", port)).send().await {
            if response.status().is_success() {
                return true;
            }
        }
        tokio::time::sleep(Duration::from_millis(500)).await;
    }
    false
}

fn existing_config() -> Value {
    fs::read_to_string(app_dir().join("config").join("local.json"))
        .ok()
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_else(|| json!({}))
}

fn write_config(options: &InstallOptions) -> String {
    let mut config = existing_config();
    let existing_token = config.pointer("/server/token").and_then(Value::as_str).unwrap_or("");
    let token = if options.token.trim().is_empty() {
        if existing_token.is_empty() { Uuid::new_v4().simple().to_string() } else { existing_token.to_string() }
    } else {
        options.token.trim().to_string()
    };
    config["server"] = json!({
        "host": "127.0.0.1",
        "port": options.port,
        "token": token,
    });
    config["embedding"] = json!({
        "localModelPath": model_dir().to_string_lossy(),
    });
    if !options.db_path.trim().is_empty() {
        config["db"] = json!({ "path": options.db_path.trim() });
    }
    let path = app_dir().join("config").join("local.json");
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let _ = fs::write(&path, format!("{}\n", serde_json::to_string_pretty(&config).unwrap_or_default()));
    token
}

fn stop_service() {
    let pid_path = app_dir().join("data").join("supervisor.pid");
    if let Ok(text) = fs::read_to_string(pid_path) {
        if let Ok(pid) = text.trim().parse::<u32>() {
            if cfg!(target_os = "windows") {
                let _ = run_hidden("taskkill", &["/PID".into(), pid.to_string(), "/T".into(), "/F".into()], None, &[]);
            } else {
                let _ = Command::new("kill").args(["-TERM", &pid.to_string()]).status();
            }
        }
    }
}

fn start_service() -> Result<(), String> {
    fs::create_dir_all(root_dir()).map_err(|err| err.to_string())?;
    let log = OpenOptions::new()
        .create(true)
        .append(true)
        .open(root_dir().join("launcher-service.log"))
        .map_err(|err| err.to_string())?;
    let mut command = Command::new(runtime_node());
    hide_console(&mut command);
    command
        .arg(app_dir().join("bin").join("supervise.mjs"))
        .current_dir(app_dir())
        .stdin(Stdio::null())
        .stdout(Stdio::from(log.try_clone().map_err(|err| err.to_string())?))
        .stderr(Stdio::from(log));
    command
        .spawn()
        .map(|_| ())
        .map_err(|err| format!("启动 {} 失败：{}", runtime_node().display(), err))
}

fn set_autostart(enabled: bool) -> Result<(), String> {
    let file = autostart_file();
    if !enabled {
        let _ = fs::remove_file(file);
        return Ok(());
    }
    if let Some(parent) = file.parent() {
        fs::create_dir_all(parent).map_err(|err| err.to_string())?;
    }
    let node = runtime_node().to_string_lossy().to_string();
    let supervisor = app_dir().join("bin").join("supervise.mjs").to_string_lossy().to_string();
    if cfg!(target_os = "windows") {
        let vbs = format!(
            "Set sh = CreateObject(\"WScript.Shell\")\r\nsh.Run \"\"\"{}\"\" \"\"{}\"\"\", 0, False\r\n",
            node, supervisor
        );
        return fs::write(file, vbs).map_err(|err| err.to_string());
    }
    #[cfg(target_os = "macos")]
    {
        let plist = format!(
            "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<!DOCTYPE plist PUBLIC \"-//Apple//DTD PLIST 1.0//EN\" \"http://www.apple.com/DTDs/PropertyList-1.0.dtd\">\n<plist version=\"1.0\"><dict><key>Label</key><string>com.stacktime.memorycore.launcher</string><key>ProgramArguments</key><array><string>{}</string><string>{}</string></array><key>RunAtLoad</key><true/></dict></plist>\n",
            node, supervisor
        );
        return fs::write(file, plist).map_err(|err| err.to_string());
    }
    #[cfg(not(target_os = "macos"))]
    {
        let desktop = format!(
            "[Desktop Entry]\nType=Application\nName=Memory Core\nExec=\"{}\" \"{}\"\nX-GNOME-Autostart-enabled=true\n",
            node, supervisor
        );
        fs::write(file, desktop).map_err(|err| err.to_string())
    }
}

async fn ensure_node(app: &AppHandle) -> Result<(), String> {
    if let Some((path, version)) = node_info() {
        if supported_node(&version) {
            if !runtime_node().exists() {
                fs::create_dir_all(runtime_dir()).map_err(|err| err.to_string())?;
                fs::copy(path, runtime_node()).map_err(|err| err.to_string())?;
            }
            emit(app, format!("Node {} 可用", version));
            return Ok(());
        }
    }
    Err("没有可用 Node。请先下载 Node 24.22.3（推荐）或 26.13.1。".into())
}

async fn install_node(version: String, app: AppHandle) -> Result<(), String> {
    if !version.chars().all(|ch| ch.is_ascii_digit() || ch == '.') {
        return Err("Node 版本格式无效".into());
    }
    stop_service();
    let platform = if cfg!(target_os = "windows") {
        "win-x64"
    } else if cfg!(target_os = "macos") {
        if std::env::consts::ARCH == "aarch64" { "darwin-arm64" } else { "darwin-x64" }
    } else if std::env::consts::ARCH == "aarch64" {
        "linux-arm64"
    } else {
        "linux-x64"
    };
    let extension = if cfg!(target_os = "windows") { "zip" } else if cfg!(target_os = "macos") { "tar.gz" } else { "tar.xz" };
    let temp_zip = root_dir().join(format!(".node-download.{extension}"));
    let temp_dir = root_dir().join(".node-extract");
    let bases = [
        format!("https://nodejs.org/dist/v{version}"),
        format!("https://npmmirror.com/mirrors/node/v{version}"),
    ];
    let mut last_error = String::new();
    for base in bases {
        let url = format!("{base}/node-v{version}-{platform}.{extension}");
        match download(&url, &temp_zip, &app).await {
            Ok(()) => { last_error.clear(); break; }
            Err(err) => {
                last_error = err;
                emit(&app, "Node 源失败，尝试镜像");
            }
        }
    }
    if !last_error.is_empty() {
        return Err(last_error);
    }
    let _ = fs::remove_dir_all(&temp_dir);
    if cfg!(target_os = "windows") {
        extract_zip(&temp_zip, &temp_dir, false)?;
    } else {
        fs::create_dir_all(&temp_dir).map_err(|err| err.to_string())?;
        let status = Command::new("tar")
            .args(["-xf", temp_zip.to_string_lossy().as_ref(), "-C", temp_dir.to_string_lossy().as_ref()])
            .status()
            .map_err(|err| err.to_string())?;
        if !status.success() {
            return Err("Node 压缩包解压失败".into());
        }
    }
    let root = fs::read_dir(&temp_dir)
        .map_err(|err| err.to_string())?
        .filter_map(Result::ok)
        .find(|entry| entry.path().is_dir())
        .map(|entry| entry.path())
        .ok_or("Node zip 结构异常")?;
    let _ = fs::remove_dir_all(runtime_dir());
    fs::rename(root, runtime_dir()).map_err(|err| err.to_string())?;
    let _ = fs::remove_file(temp_zip);
    let _ = fs::remove_dir_all(temp_dir);
    emit(&app, format!("Node {} 已安装", version));
    Ok(())
}

async fn ensure_app(app: &AppHandle) -> Result<(), String> {
    let marker = app_dir().join(".service-version");
    if app_dir().join("bin").join("install.mjs").exists()
        && fs::read_to_string(&marker).map(|text| text.trim() == SOURCE_VERSION).unwrap_or(false)
    {
        return Ok(());
    }
    let preserve = root_dir().join(".preserve");
    let _ = fs::remove_dir_all(&preserve);
    if app_dir().join("data").exists() {
        fs::create_dir_all(&preserve).map_err(|err| err.to_string())?;
        fs::rename(app_dir().join("data"), preserve.join("data")).map_err(|err| err.to_string())?;
    }
    if app_dir().join("config").join("local.json").exists() {
        fs::create_dir_all(&preserve).map_err(|err| err.to_string())?;
        fs::rename(app_dir().join("config").join("local.json"), preserve.join("local.json")).map_err(|err| err.to_string())?;
    }
    let _ = fs::remove_dir_all(app_dir());
    fs::create_dir_all(app_dir()).map_err(|err| err.to_string())?;
    let temp_zip = root_dir().join(".service.zip");
    let urls = [
        format!("https://codeload.github.com/stacktime/memory-core/zip/refs/tags/v{SOURCE_VERSION}"),
        format!("https://github.com/stacktime/memory-core/archive/refs/tags/v{SOURCE_VERSION}.zip"),
    ];
    let mut last_error = String::new();
    for url in urls {
        match download(&url, &temp_zip, app).await {
            Ok(()) => { last_error.clear(); break; }
            Err(err) => {
                last_error = err;
                emit(app, "GitHub 源码源失败，尝试下一个");
            }
        }
    }
    if !last_error.is_empty() {
        return Err(last_error);
    }
    extract_zip(&temp_zip, &app_dir(), true)?;
    if preserve.join("data").exists() {
        let _ = fs::remove_dir_all(app_dir().join("data"));
        fs::rename(preserve.join("data"), app_dir().join("data")).map_err(|err| err.to_string())?;
    }
    if preserve.join("local.json").exists() {
        fs::create_dir_all(app_dir().join("config")).map_err(|err| err.to_string())?;
        fs::rename(preserve.join("local.json"), app_dir().join("config").join("local.json")).map_err(|err| err.to_string())?;
    }
    let _ = fs::remove_dir_all(&preserve);
    let _ = fs::write(&marker, format!("{}\n", SOURCE_VERSION));
    let plugin_dir = app_dir().join("adapters").join("dsh").join("plugin");
    fs::create_dir_all(&plugin_dir).map_err(|err| err.to_string())?;
    download(
        &format!("https://github.com/stacktime/memory-core/releases/download/v{SOURCE_VERSION}/dsh-memory-core-{SOURCE_VERSION}.tgz"),
        &plugin_dir.join(format!("dsh-memory-core-{SOURCE_VERSION}.tgz")),
        app,
    ).await?;
    let _ = fs::remove_file(temp_zip);
    emit(app, "core 源码和插件已下载");
    Ok(())
}

async fn download_model(app: &AppHandle) -> Result<(), String> {
    let files = [
        "config.json",
        "tokenizer.json",
        "tokenizer_config.json",
        "special_tokens_map.json",
        "added_tokens.json",
        "vocab.json",
        "merges.txt",
        "onnx/model_quantized.onnx",
    ];
    let bases = [
        "https://hf-mirror.com/onnx-community/Qwen3-Embedding-0.6B-ONNX/resolve/main",
        "https://huggingface.co/onnx-community/Qwen3-Embedding-0.6B-ONNX/resolve/main",
    ];
    for file in files {
        let target = model_dir().join(file);
        if target.exists() {
            continue;
        }
        let mut last_error = String::new();
        for base in bases {
            match download(&format!("{base}/{file}"), &target, app).await {
                Ok(()) => { last_error.clear(); break; }
                Err(err) => {
                    last_error = err;
                    emit(app, "模型源失败，尝试镜像");
                }
            }
        }
        if !last_error.is_empty() {
            return Err(last_error);
        }
    }
    Ok(())
}

async fn diagnose() -> Diagnose {
    let node = node_info();
    let dsh = dsh_path();
    let files_present = app_dir().join("bin").join("install.mjs").exists();
    let installed = is_ready();
    let config = existing_config();
    let port = config.pointer("/server/port").and_then(Value::as_u64).unwrap_or(7801) as u16;
    let db_path = config.pointer("/db/path").and_then(Value::as_str).unwrap_or("").to_string();
    let autostart = autostart_file().exists();
    let running = health().await;
    let model = model_dir().join("onnx").join("model_quantized.onnx").exists();
    let proxy = system_proxy("https://github.com");
    let node_version = node.as_ref().map(|(_, version)| version.clone()).unwrap_or_default();
    let node_supported = node.as_ref().map(|(_, version)| supported_node(version)).unwrap_or(false);
    let mut checks = Vec::new();
    checks.push(Check {
        id: "node".into(), title: "Node.js 运行时".into(),
        state: if node_supported { "ok" } else { "bad" }.into(),
        detail: if node_version.is_empty() { "未找到；需要 24.22.3+ 或 26.13.1+".into() } else { format!("{}（{}）", node_version, if node_supported { "满足要求" } else { "版本过低" }) },
        optional: false,
    });
    checks.push(Check {
        id: "dsh".into(), title: "Agent 平台桥接".into(),
        state: if dsh.is_some() { "ok" } else { "warn" }.into(),
        detail: dsh.clone().map(|path| format!("已发现：{}", path)).unwrap_or_else(|| "未发现已支持的 Agent 平台（当前支持 DSH）；核心仍可单独运行".into()),
        optional: false,
    });
    checks.push(Check {
        id: "core".into(), title: "Memory Core 服务".into(),
        state: if installed { "ok" } else { "bad" }.into(),
        detail: if installed {
            app_dir().to_string_lossy().to_string()
        } else if files_present {
            "安装未完成（依赖/启动失败），请重试安装".into()
        } else {
            "尚未安装".into()
        },
        optional: false,
    });
    checks.push(Check {
        id: "service".into(), title: "服务运行状态".into(),
        state: if running && installed { "ok" } else if installed { "warn" } else { "bad" }.into(),
        detail: if running { format!("运行中：http://127.0.0.1:{port}") } else { "健康检查失败或未启动".into() },
        optional: false,
    });
    checks.push(Check {
        id: "model".into(), title: "向量模型".into(),
        state: if model { "ok" } else { "optional" }.into(),
        detail: if model { "已下载 Qwen3-Embedding-0.6B（601MB）".into() } else { "未下载；FTS 仍可用（可选）".into() },
        optional: true,
    });
    checks.push(Check {
        id: "autostart".into(), title: "Windows 登录自启动".into(),
        state: if autostart { "ok" } else { "optional" }.into(),
        detail: if autostart { "已开启".into() } else { "未开启（可选）".into() },
        optional: true,
    });
    let warnings = checks.iter().filter(|check| !check.optional && check.state == "warn").count();
    let blocking = checks.iter().filter(|check| !check.optional && check.state == "bad").count();
    Diagnose {
        ready: blocking == 0 && running,
        warnings,
        checks,
        proxy,
        port,
        db_path,
        autostart,
        install_root: root_dir().to_string_lossy().to_string(),
        model_path: model_dir().to_string_lossy().to_string(),
        node_version,
        node_supported,
        dsh: dsh.unwrap_or_default(),
    }
}

#[tauri::command]
async fn diagnose_command() -> Diagnose {
    diagnose().await
}

#[tauri::command]
async fn install_node_command(version: String, app: AppHandle) -> Result<(), String> {
    install_node(version, app).await
}

#[tauri::command]
async fn test_download(app: AppHandle) -> Vec<DownloadTest> {
    CANCEL_TEST.store(false, Ordering::SeqCst);
    let codeload = format!("https://codeload.github.com/stacktime/memory-core/zip/refs/tags/v{SOURCE_VERSION}");
    let endpoints = [
        ("GitHub 仓库", "https://github.com/stacktime/memory-core"),
        ("源码归档", codeload.as_str()),
        ("README raw", "https://raw.githubusercontent.com/stacktime/memory-core/main/README.md"),
    ];
    let mut results = Vec::new();
    for (name, url) in endpoints {
        if CANCEL_TEST.load(Ordering::SeqCst) {
            break;
        }
        emit_stage(&app, format!("测试 {}", name));
        let proxy = system_proxy(url);
        let client = match http_client_with_timeout(url, 15) {
            Ok(client) => client,
            Err(err) => {
                results.push(DownloadTest { name: name.into(), url: url.into(), ok: false, status: 0, bytes: 0, proxy, error: err });
                continue;
            }
        };
        match client.get(url).send().await {
            Ok(response) => {
                let status = response.status().as_u16();
                match response.bytes().await {
                    Ok(bytes) => results.push(DownloadTest {
                        name: name.into(), url: url.into(), ok: (200..300).contains(&status),
                        status, bytes: bytes.len(), proxy, error: String::new(),
                    }),
                    Err(err) => results.push(DownloadTest {
                        name: name.into(), url: url.into(), ok: false, status, bytes: 0, proxy, error: err.to_string(),
                    }),
                }
            }
            Err(err) => results.push(DownloadTest {
                name: name.into(), url: url.into(), ok: false, status: 0, bytes: 0, proxy, error: err.to_string(),
            }),
        }
    }
    results
}

#[tauri::command]
fn cancel_test() {
    CANCEL_TEST.store(true, Ordering::SeqCst);
}

#[tauri::command]
async fn install_command(options: InstallOptions, app: AppHandle) -> Result<(), String> {
    set_install_root(&options.install_root)?;
    let _ = fs::remove_file(ready_marker());
    ensure_node(&app).await?;
    stop_service();
    ensure_app(&app).await?;
    let npm = npm_path().ok_or("npm 不可用，请先下载 Node")?;
    emit(&app, format!("使用 npm：{}", npm.display()));
    let proxy = proxy_env("https://registry.npmjs.org");
    let mut npm_ok = false;
    let mut failures: Vec<String> = Vec::new();
    for registry in ["https://registry.npmjs.org", "https://registry.npmmirror.com"] {
        emit(&app, format!("npm install（{}）", registry));
        let mut args = vec!["install".into(), "--omit=dev".into(), "--no-audit".into(), "--no-fund".into(), "--registry".into(), registry.into()];
        let command = format!("\"{}\" install --omit=dev --no-audit --no-fund --registry {}", npm.display(), registry);
        match run_hidden(npm.to_string_lossy().as_ref(), &args, Some(&app_dir()), &proxy) {
            Ok((ok, code, output)) => {
                emit(&app, output.clone());
                if ok {
                    npm_ok = true;
                    break;
                }
                failures.push(format!(
                    "registry: {}\n退出码: {}\n输出尾部:\n{}\n{}",
                    registry,
                    code,
                    tail_lines(&output, 30),
                    npm_hint(&output, &command),
                ));
            }
            Err(err) => failures.push(format!("registry: {}\n启动失败: {}", registry, err)),
        }
    }
    if !npm_ok {
        let detail = format!(
            "npm install 失败（已尝试 npmjs 和 npmmirror 两个源）\n\n{}\n\n安装目录: {}\n可手动在终端复现后重试安装。",
            failures.join("\n\n---\n\n"),
            app_dir().display(),
        );
        emit(&app, detail.clone());
        return Err(detail);
    }
    let token = write_config(&options);
    let dsh = dsh_path();
    let mut args = vec![
        app_dir().join("bin").join("install.mjs").to_string_lossy().to_string(),
        "--bundled".into(), "--no-service".into(), "--token".into(), token,
    ];
    if dsh.is_none() { args.push("--no-plugin".into()); }
    let mut envs = Vec::new();
    if let Some(dsh) = &dsh { envs.push(("DSH_BIN".into(), dsh.clone())); }
    envs.push(("DSH_HOME".into(), std::env::var("DSH_HOME").unwrap_or_else(|_| home().join(".dsh").to_string_lossy().to_string())));
    let result = run_hidden(runtime_node().to_string_lossy().as_ref(), &args, Some(&app_dir()), &envs)?;
    emit(&app, result.2.clone());
    if !result.0 {
        return Err(format!(
            "服务配置失败（退出码 {}）\n{}",
            result.1,
            tail_lines(&result.2, 30),
        ));
    }
    stop_service();
    start_service()?;
    if !wait_health(options.port).await { return Err("服务启动后健康检查失败".into()); }
    fs::write(ready_marker(), format!("{}\n", SOURCE_VERSION)).map_err(|err| err.to_string())?;
    emit(&app, "安装完成");
    Ok(())
}

#[tauri::command]
async fn start_command() -> Result<(), String> {
    if !is_ready() {
        return Err("安装尚未完成，请先完成安装/更新".into());
    }
    stop_service();
    start_service()?;
    let port = existing_config().pointer("/server/port").and_then(Value::as_u64).unwrap_or(7801) as u16;
    if wait_health(port).await { Ok(()) } else { Err("服务启动后健康检查失败".into()) }
}

#[tauri::command]
async fn save_config_command(options: InstallOptions, app: AppHandle) -> Result<(), String> {
    set_install_root(&options.install_root)?;
    let token = write_config(&options);
    if !is_ready() {
        emit(&app, "安装目录和服务配置已保存");
        return Ok(());
    }
    if !app_dir().join("bin").join("install.mjs").exists() { return Ok(()); }
    let dsh = dsh_path();
    let mut args = vec![
        app_dir().join("bin").join("install.mjs").to_string_lossy().to_string(),
        "--bundled".into(), "--no-service".into(), "--token".into(), token,
    ];
    if dsh.is_none() { args.push("--no-plugin".into()); }
    let mut envs = Vec::new();
    if let Some(dsh) = dsh { envs.push(("DSH_BIN".into(), dsh)); }
    let result = run_hidden(runtime_node().to_string_lossy().as_ref(), &args, Some(&app_dir()), &envs)?;
    emit(&app, result.2.clone());
    if !result.0 {
        return Err(format!("配置应用失败（退出码 {}）\n{}", result.1, tail_lines(&result.2, 30)));
    }
    stop_service();
    start_service()?;
    if wait_health(options.port).await { Ok(()) } else { Err("健康检查失败".into()) }
}

#[tauri::command]
async fn download_model_command(app: AppHandle) -> Result<(), String> {
    let installed = is_ready();
    if installed {
        stop_service();
    }
    download_model(&app).await?;
    if !installed {
        return Ok(());
    }
    start_service()?;
    let port = existing_config().pointer("/server/port").and_then(Value::as_u64).unwrap_or(7801) as u16;
    if wait_health(port).await { Ok(()) } else { Err("模型下载完成，但服务重启失败".into()) }
}

#[tauri::command]
async fn delete_model_command(app: AppHandle) -> Result<(), String> {
    let installed = is_ready();
    if installed {
        stop_service();
    }
    fs::remove_dir_all(model_dir()).map_err(|err| err.to_string())?;
    let _ = fs::remove_dir(parent_of_models());
    emit(&app, "向量模型已删除");
    if installed {
        start_service()?;
        let port = existing_config().pointer("/server/port").and_then(Value::as_u64).unwrap_or(7801) as u16;
        if !wait_health(port).await {
            return Err("向量模型已删除，但服务重启失败".into());
        }
    }
    Ok(())
}

#[tauri::command]
fn set_autostart_command(enabled: bool) -> Result<(), String> {
    set_autostart(enabled)
}

#[tauri::command]
fn set_install_root_command(path: String) -> Result<(), String> {
    set_install_root(&path)
}

#[tauri::command]
fn choose_agent_path() -> Option<String> {
    let picked = rfd::FileDialog::new()
        .set_title("选择 Agent 平台可执行文件")
        .add_filter("Agent 可执行文件", &["exe", "cmd", "bat"])
        .pick_file()?;
    if let Ok(mut chosen) = CHOSEN_DSH.lock() {
        *chosen = Some(picked.clone());
    }
    Some(picked.to_string_lossy().to_string())
}

#[tauri::command]
async fn uninstall_command(remove_data: bool) -> Result<(), String> {
    stop_service();
    let _ = fs::remove_file(ready_marker());
    let _ = set_autostart(false);
    if let Some(dsh) = dsh_path() {
        let _ = run_hidden(
            &dsh,
            &["plugin".into(), "--profile".into(), "web".into(), "remove".into(), "dsh-memory-core".into()],
            None,
            &[],
        );
    }
    if remove_data {
        fs::remove_dir_all(root_dir()).map_err(|err| err.to_string())?;
        return Ok(());
    }
    for item in [
        "bin", "src", "adapters", "packaging", "package.json", "package-lock.json",
        ".npmrc", ".service-version", "start-memory-core.vbs",
    ] {
        let path = app_dir().join(item);
        if path.is_dir() {
            let _ = fs::remove_dir_all(path);
        } else {
            let _ = fs::remove_file(path);
        }
    }
    let _ = fs::remove_dir_all(runtime_dir());
    let _ = fs::remove_dir_all(parent_of_models());
    let _ = fs::remove_dir_all(root_dir().join(".preserve"));
    let _ = fs::remove_file(root_dir().join(".node-download.zip"));
    let _ = fs::remove_dir_all(root_dir().join(".node-extract"));
    let _ = fs::remove_file(root_dir().join(".service.zip"));
    let _ = fs::remove_dir_all(root_dir().join(".service-extract"));
    let _ = fs::remove_file(root_dir().join("launcher.log"));
    let _ = fs::remove_file(root_dir().join("launcher-service.log"));
    Ok(())
}

fn parent_of_models() -> PathBuf {
    root_dir().join("models")
}

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            diagnose_command,
            install_node_command,
            test_download,
            cancel_test,
            install_command,
            start_command,
            save_config_command,
            download_model_command,
            delete_model_command,
            set_autostart_command,
            set_install_root_command,
            choose_agent_path,
            uninstall_command,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Memory Core Launcher Rust PoC");
}
