use base64::Engine;
use serde::Serialize;
use std::fs;
use std::io::{BufRead, BufReader};
use std::path::PathBuf;
use std::process::{Command, Stdio};
use tauri::{Emitter, WebviewWindow};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CodexAuthStatus {
    pub cli_found: bool,
    pub cli_path: Option<String>,
    pub auth_found: bool,
    pub ready: bool,
    pub message: String,
}

fn codex_home_dir() -> PathBuf {
    if let Ok(custom) = std::env::var("CODEX_HOME") {
        let trimmed = custom.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        return dirs::home_dir()
            .unwrap_or_else(|| PathBuf::from("."))
            .join(".codex");
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        std::env::var_os("HOME")
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from("."))
            .join(".codex")
    }
}

pub fn find_codex_binary() -> Option<PathBuf> {
    // 1. Check standard PATH first
    if let Ok(path_var) = std::env::var("PATH") {
        for dir in std::env::split_paths(&path_var) {
            let candidate = dir.join(if cfg!(windows) { "codex.exe" } else { "codex" });
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }

    // 2. Check bundled ChatGPT.app / Codex.app locations across OSes
    let mut candidates: Vec<PathBuf> = Vec::new();

    #[cfg(target_os = "macos")]
    {
        candidates.push(PathBuf::from(
            "/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex",
        ));
        candidates.push(PathBuf::from(
            "/Applications/Codex.app/Contents/Resources/codex",
        ));
        if let Some(home) = dirs::home_dir() {
            candidates.push(
                home.join("Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex"),
            );
            candidates.push(home.join(".local/bin/codex"));
            candidates.push(PathBuf::from("/opt/homebrew/bin/codex"));
            candidates.push(PathBuf::from("/usr/local/bin/codex"));
        }
    }

    #[cfg(target_os = "windows")]
    {
        if let Some(local_app) = dirs::data_local_dir() {
            candidates.push(local_app.join("Programs\\ChatGPT\\resources\\codex-cli\\bin\\codex.exe"));
            candidates.push(local_app.join("Programs\\Codex\\resources\\codex.exe"));
        }
        if let Some(roaming) = dirs::config_dir() {
            candidates.push(roaming.join("npm\\codex.cmd"));
        }
    }

    #[cfg(target_os = "linux")]
    {
        if let Some(home) = dirs::home_dir() {
            candidates.push(home.join(".local/bin/codex"));
        }
        candidates.push(PathBuf::from("/usr/local/bin/codex"));
    }

    candidates.into_iter().find(|p| p.is_file())
}

pub fn check_status() -> CodexAuthStatus {
    let cli = find_codex_binary();
    let home = codex_home_dir();
    let auth_file = home.join("auth.json");
    let config_file = home.join("config.toml");
    let auth_found = auth_file
        .metadata()
        .map(|m| m.is_file() && m.len() > 10)
        .unwrap_or(false)
        || config_file
            .metadata()
            .map(|m| m.is_file() && m.len() > 10)
            .unwrap_or(false);

    let cli_found = cli.is_some();
    let ready = cli_found && auth_found;

    let message = if ready {
        "已检测到本机 ChatGPT / Codex 登录态，可直接免 API Key 对话与看屏幕！".to_string()
    } else if !cli_found {
        "未检测到本机 ChatGPT 桌面端内置 codex-cli，请安装最新版 ChatGPT 桌面版或切换为 API Key 模式。"
            .to_string()
    } else {
        "已找到 codex-cli，但尚未检测到 ~/.codex/auth.json 登录凭证，请先在 ChatGPT 桌面版中登录账号。"
            .to_string()
    };

    CodexAuthStatus {
        cli_found,
        cli_path: cli.map(|p| p.to_string_lossy().to_string()),
        auth_found,
        ready,
        message,
    }
}

pub fn run_codex_chat(
    window: Option<&WebviewWindow>,
    full_prompt: &str,
    screenshot_data_url: Option<&str>,
) -> Result<String, String> {
    let Some(codex_bin) = find_codex_binary() else {
        return Err("未找到本机 ChatGPT / Codex CLI，请确认已安装 ChatGPT 桌面版或改用 API Key 模式".to_string());
    };

    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let tmp_dir = std::env::temp_dir();
    let out_msg_file = tmp_dir.join(format!("vpet_codex_reply_{stamp}.txt"));
    let mut temp_img_file: Option<PathBuf> = None;

    if let Some(data_url) = screenshot_data_url {
        if let Some(b64_part) = data_url.split(',').nth(1) {
            if let Ok(bytes) = base64::engine::general_purpose::STANDARD.decode(b64_part) {
                let img_path = tmp_dir.join(format!("vpet_codex_screen_{stamp}.jpg"));
                if fs::write(&img_path, bytes).is_ok() {
                    temp_img_file = Some(img_path);
                }
            }
        }
    }

    let mut cmd = Command::new(&codex_bin);
    cmd.args([
        "exec",
        "--ephemeral",
        "--skip-git-repo-check",
        "--ignore-rules",
        "-c",
        "mcp_servers={}",
        "-s",
        "read-only",
        "--color",
        "never",
        "--json",
        "-o",
        &out_msg_file.to_string_lossy(),
    ]);

    if let Some(ref img_path) = temp_img_file {
        cmd.arg("-i").arg(img_path);
    }

    cmd.arg(full_prompt);
    cmd.stdout(Stdio::piped());
    cmd.stderr(Stdio::piped());

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("启动 ChatGPT/Codex 本地会话失败: {e}"))?;

    let mut streamed_text = String::new();
    if let Some(stdout) = child.stdout.take() {
        let reader = BufReader::new(stdout);
        for line in reader.lines().map_while(Result::ok) {
            let trimmed = line.trim();
            if !trimmed.starts_with('{') {
                continue;
            }
            if let Ok(val) = serde_json::from_str::<serde_json::Value>(trimmed) {
                // Extract agent_message text or delta events from codex --json JSONL
                if let Some(text) = extract_codex_json_message(&val) {
                    streamed_text = text;
                    if let Some(w) = window {
                        let _ = w.emit("codex-stream-token", &streamed_text);
                    }
                }
            }
        }
    }

    let output = child
        .wait_with_output()
        .map_err(|e| format!("等待 ChatGPT/Codex 响应失败: {e}"))?;

    if let Some(img_path) = temp_img_file {
        let _ = fs::remove_file(img_path);
    }

    let final_from_file = fs::read_to_string(&out_msg_file).ok();
    let _ = fs::remove_file(&out_msg_file);

    if let Some(text) = final_from_file {
        let trimmed = text.trim().to_string();
        if !trimmed.is_empty() {
            if let Some(w) = window {
                let _ = w.emit("codex-stream-token", &trimmed);
            }
            return Ok(trimmed);
        }
    }

    if !streamed_text.trim().is_empty() {
        return Ok(streamed_text);
    }

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!(
            "ChatGPT 登录态调用失败: {}",
            stderr.lines().last().unwrap_or("请检查 ChatGPT 桌面版登录状态")
        ));
    }

    Err("未收到有效回复，请检查 ChatGPT 登录状态".to_string())
}

fn extract_codex_json_message(val: &serde_json::Value) -> Option<String> {
    // Handle both {"type":"item.completed","item":{"type":"agent_message","text":"..."}}
    // and {"msg":{"type":"agent_message","message":"..."}} shapes
    if let Some(item) = val.get("item") {
        if item.get("type").and_then(|v| v.as_str()) == Some("agent_message") {
            if let Some(t) = item.get("text").and_then(|v| v.as_str()) {
                return Some(t.to_string());
            }
        }
    }
    if let Some(msg) = val.get("msg") {
        if msg.get("type").and_then(|v| v.as_str()) == Some("agent_message") {
            if let Some(t) = msg.get("message").and_then(|v| v.as_str()) {
                return Some(t.to_string());
            }
        }
    }
    None
}
