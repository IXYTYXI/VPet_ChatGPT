use crate::sprites::PetAnimState;
use serde_json::json;
use std::env;
use std::fs;
use std::path::PathBuf;
use std::process::Command;

pub struct AiReply {
    pub visible_text: String,
    pub next_state: PetAnimState,
    pub backend_label: String,
}

pub fn detect_backend_label() -> String {
    if find_codex_bin().is_some() && codex_auth_exists() {
        "ChatGPT/Codex 免Key登录态".to_string()
    } else if env::var("OPENAI_API_KEY")
        .map(|k| !k.trim().is_empty())
        .unwrap_or(false)
    {
        "OpenAI API Key".to_string()
    } else {
        "离线本地互动 (设 OPENAI_API_KEY 或装 Codex 开启AI)".to_string()
    }
}

pub fn ask_pet_ai(pet_name: &str, history: &[(String, String)], user_input: &str) -> AiReply {
    let sys_prompt = format!(
        "你是住在用户命令行终端/DOS窗口里的虚拟桌宠「{pet_name}」，性格元气可爱、懂技术又贴心。\
         请用简短自然的口语回答（控制在2~4行以内，方便在终端气泡里阅读）。\
         你每次回复的最开头必须加上动作控制标签：\
         [state:<happy|wave|shy|serious|sad|idle>]\
         然后紧跟回复正文。"
    );

    let mut recent = String::new();
    for (u, a) in history.iter().rev().take(5).rev() {
        recent.push_str(&format!("用户: {u}\n{pet_name}: {a}\n"));
    }

    // 1. Try keyless ChatGPT/Codex CLI first
    if let Some(codex_bin) = find_codex_bin() {
        if codex_auth_exists() {
            let full_prompt = format!(
                "{sys_prompt}\n\n{recent}用户: {user_input}\n请直接以桌宠身份回复（不要执行任何本地命令）："
            );
            if let Ok(raw) = call_codex_exec(&codex_bin, &full_prompt) {
                let (st, clean) = parse_state_tag(&raw);
                return AiReply {
                    visible_text: clean,
                    next_state: st,
                    backend_label: "ChatGPT/Codex 免Key".to_string(),
                };
            }
        }
    }

    // 2. Try OPENAI_API_KEY via system curl (zero OpenSSL library dependency on any Linux server!)
    if let Ok(api_key) = env::var("OPENAI_API_KEY") {
        let trimmed_key = api_key.trim();
        if !trimmed_key.is_empty() {
            match call_openai_curl(trimmed_key, &sys_prompt, history, user_input) {
                Ok(raw) => {
                    let (st, clean) = parse_state_tag(&raw);
                    return AiReply {
                        visible_text: clean,
                        next_state: st,
                        backend_label: "OpenAI API".to_string(),
                    };
                }
                Err(err) => {
                    return AiReply {
                        visible_text: format!("呜…API 调用失败啦: {err}"),
                        next_state: PetAnimState::SadFailed,
                        backend_label: "API Error".to_string(),
                    };
                }
            }
        }
    }

    // 3. Cute offline fallback so pure DOS / airgapped Linux servers still feel alive!
    offline_reply(pet_name, user_input)
}

pub fn run_shell_and_diagnose(pet_name: &str, cmd_str: &str) -> AiReply {
    let output = if cfg!(windows) {
        Command::new("cmd").args(["/C", cmd_str]).output()
    } else {
        Command::new("sh").args(["-c", cmd_str]).output()
    };

    match output {
        Ok(out) => {
            let stdout = String::from_utf8_lossy(&out.stdout);
            let stderr = String::from_utf8_lossy(&out.stderr);
            let combined = format!("{stdout}{stderr}").trim().to_string();
            let preview: String = combined
                .lines()
                .rev()
                .take(8)
                .collect::<Vec<_>>()
                .into_iter()
                .rev()
                .collect::<Vec<_>>()
                .join("\n");

            if out.status.success() {
                let msg = if preview.is_empty() {
                    format!("命令 `{cmd_str}` 执行成功啦 (exit 0)！✨")
                } else {
                    format!("命令 `{cmd_str}` 成功跑完啦！输出摘要：\n{preview}")
                };
                AiReply {
                    visible_text: msg,
                    next_state: PetAnimState::HappyJump,
                    backend_label: "Shell OK".to_string(),
                }
            } else {
                let code = out.status.code().unwrap_or(-1);
                let ask = format!(
                    "我在终端运行 `{cmd_str}` 报错了 (exit {code})，输出如下：\n{preview}\n请帮我简短指出原因和修复命令！"
                );
                let mut ai = ask_pet_ai(pet_name, &[], &ask);
                if ai.backend_label.starts_with("离线") {
                    ai.visible_text = format!(
                        "哎呀！`{cmd_str}` 报错退出了 (code {code})：\n{preview}"
                    );
                    ai.next_state = PetAnimState::SadFailed;
                }
                ai
            }
        }
        Err(e) => AiReply {
            visible_text: format!("无法启动子命令 `{cmd_str}`: {e}"),
            next_state: PetAnimState::SadFailed,
            backend_label: "Shell Error".to_string(),
        },
    }
}

fn parse_state_tag(raw: &str) -> (PetAnimState, String) {
    let trimmed = raw.trim();
    if let Some(rest) = trimmed.strip_prefix('[') {
        if let Some(close_idx) = rest.find(']') {
            let tag = rest[..close_idx].to_ascii_lowercase();
            let body = rest[close_idx + 1..].trim().to_string();
            let state = if tag.contains("happy") || tag.contains("jump") {
                PetAnimState::HappyJump
            } else if tag.contains("wave") {
                PetAnimState::Waving
            } else if tag.contains("shy") || tag.contains("wait") {
                PetAnimState::ShyWaiting
            } else if tag.contains("serious") || tag.contains("review") {
                PetAnimState::SeriousReview
            } else if tag.contains("sad") || tag.contains("fail") || tag.contains("poor") {
                PetAnimState::SadFailed
            } else {
                PetAnimState::Waving
            };
            return (state, if body.is_empty() { trimmed.to_string() } else { body });
        }
    }
    (PetAnimState::Waving, trimmed.to_string())
}

fn home_dir() -> Option<PathBuf> {
    env::var_os("HOME")
        .or_else(|| env::var_os("USERPROFILE"))
        .map(PathBuf::from)
}

fn codex_auth_exists() -> bool {
    let base = env::var_os("CODEX_HOME")
        .map(PathBuf::from)
        .or_else(|| home_dir().map(|h| h.join(".codex")));
    base.map(|d| d.join("auth.json").is_file() || d.join("config.toml").is_file())
        .unwrap_or(false)
}

fn find_codex_bin() -> Option<PathBuf> {
    if let Ok(path_var) = env::var("PATH") {
        for dir in env::split_paths(&path_var) {
            let p = dir.join(if cfg!(windows) { "codex.exe" } else { "codex" });
            if p.is_file() {
                return Some(p);
            }
        }
    }
    let mut extra = vec![
        PathBuf::from("/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex"),
        PathBuf::from("/Applications/Codex.app/Contents/Resources/codex"),
        PathBuf::from("/usr/local/bin/codex"),
        PathBuf::from("/opt/homebrew/bin/codex"),
    ];
    if let Some(h) = home_dir() {
        extra.push(h.join(".local/bin/codex"));
        extra.push(h.join("AppData\\Local\\Programs\\ChatGPT\\resources\\codex-cli\\bin\\codex.exe"));
    }
    extra.into_iter().find(|p| p.is_file())
}

fn call_codex_exec(codex_bin: &PathBuf, prompt: &str) -> Result<String, String> {
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let out_file = env::temp_dir().join(format!("vpet_tui_reply_{stamp}.txt"));

    let status = Command::new(codex_bin)
        .args([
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
            "-o",
            &out_file.to_string_lossy(),
            prompt,
        ])
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .status()
        .map_err(|e| e.to_string())?;

    let reply = fs::read_to_string(&out_file).unwrap_or_default();
    let _ = fs::remove_file(&out_file);

    if status.success() && !reply.trim().is_empty() {
        Ok(reply.trim().to_string())
    } else {
        Err("codex exec failed".to_string())
    }
}

fn call_openai_curl(
    api_key: &str,
    sys_prompt: &str,
    history: &[(String, String)],
    user_input: &str,
) -> Result<String, String> {
    let base = env::var("OPENAI_BASE_URL")
        .unwrap_or_else(|_| "https://api.openai.com/v1".to_string())
        .trim_end_matches('/')
        .to_string();
    let model = env::var("OPENAI_MODEL").unwrap_or_else(|_| "gpt-4o-mini".to_string());

    let mut msgs = vec![json!({ "role": "system", "content": sys_prompt })];
    for (u, a) in history.iter().rev().take(6).rev() {
        msgs.push(json!({ "role": "user", "content": u }));
        msgs.push(json!({ "role": "assistant", "content": a }));
    }
    msgs.push(json!({ "role": "user", "content": user_input }));

    let payload = json!({
        "model": model,
        "temperature": 0.75,
        "messages": msgs
    });

    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let req_file = env::temp_dir().join(format!("vpet_tui_req_{stamp}.json"));
    fs::write(&req_file, payload.to_string()).map_err(|e| e.to_string())?;

    let curl_bin = if cfg!(windows) { "curl.exe" } else { "curl" };
    let out = Command::new(curl_bin)
        .args([
            "-sS",
            "--max-time",
            "45",
            "-H",
            "Content-Type: application/json",
            "-H",
            &format!("Authorization: Bearer {api_key}"),
            "-d",
            &format!("@{}", req_file.to_string_lossy()),
            &format!("{base}/chat/completions"),
        ])
        .output()
        .map_err(|e| e.to_string())?;

    let _ = fs::remove_file(&req_file);
    if !out.status.success() {
        return Err(String::from_utf8_lossy(&out.stderr).trim().to_string());
    }

    let val: serde_json::Value =
        serde_json::from_slice(&out.stdout).map_err(|e| format!("JSON 解析失败: {e}"))?;
    if let Some(err_msg) = val.get("error").and_then(|e| e.get("message")).and_then(|m| m.as_str())
    {
        return Err(err_msg.to_string());
    }

    val.get("choices")
        .and_then(|c| c.get(0))
        .and_then(|c| c.get("message"))
        .and_then(|m| m.get("content"))
        .and_then(|s| s.as_str())
        .map(|s| s.trim().to_string())
        .ok_or_else(|| "API 未返回有效文本".to_string())
}

fn offline_reply(pet_name: &str, user_input: &str) -> AiReply {
    let lower = user_input.to_lowercase();
    if lower.contains("你好") || lower.contains("hi") || lower.contains("hello") {
        AiReply {
            visible_text: format!(
                "嗨！我是住在终端黑窗口里的{pet_name}！按 Tab 可以切换像素风和复古 DOS 绿屏模式哦～"
            ),
            next_state: PetAnimState::HappyJump,
            backend_label: "离线互动".to_string(),
        }
    } else {
        AiReply {
            visible_text: format!(
                "收到「{user_input}」！(当前未检出本机 Codex 登录态或 OPENAI_API_KEY，配置后就能开启完整 AI 对话与报错诊断啦！)"
            ),
            next_state: PetAnimState::ShyWaiting,
            backend_label: "离线互动".to_string(),
        }
    }
}
