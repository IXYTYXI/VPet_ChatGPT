use crate::codex_bridge;
use serde::{Deserialize, Serialize};
use std::fs;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream, UdpSocket};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

const DEFAULT_GATEWAY_PORT: u16 = 14280;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MobileGatewayStatus {
    pub running: bool,
    pub port: u16,
    pub lan_ip: String,
    pub url: String,
    pub codex_ready: bool,
}

#[derive(Default)]
pub struct MobileGatewayController {
    running: Arc<AtomicBool>,
    bound_port: Mutex<u16>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct MobileChatRequest {
    prompt: String,
    screenshot_data_url: Option<String>,
}

impl MobileGatewayController {
    pub fn status(&self) -> MobileGatewayStatus {
        let is_running = self.running.load(Ordering::Relaxed);
        let port = *self.bound_port.lock().unwrap_or_else(|e| e.into_inner());
        let effective_port = if port == 0 { DEFAULT_GATEWAY_PORT } else { port };
        let lan_ip = detect_lan_ip();
        let codex = codex_bridge::check_status();

        MobileGatewayStatus {
            running: is_running,
            port: effective_port,
            url: format!("http://{lan_ip}:{effective_port}"),
            lan_ip,
            codex_ready: codex.ready,
        }
    }

    pub fn start(&self, static_root: Option<PathBuf>) -> Result<MobileGatewayStatus, String> {
        if self.running.load(Ordering::Relaxed) {
            return Ok(self.status());
        }

        let listener = TcpListener::bind(("0.0.0.0", DEFAULT_GATEWAY_PORT))
            .or_else(|_| TcpListener::bind(("0.0.0.0", 0)))
            .map_err(|e| format!("无法绑定局域网端口: {e}"))?;

        let actual_port = listener
            .local_addr()
            .map(|a| a.port())
            .unwrap_or(DEFAULT_GATEWAY_PORT);
        let _ = listener.set_nonblocking(false);

        if let Ok(mut g) = self.bound_port.lock() {
            *g = actual_port;
        }
        self.running.store(true, Ordering::Relaxed);

        let running_flag = self.running.clone();
        let dist_dir = static_root.or_else(locate_pwa_dist_dir);

        std::thread::spawn(move || {
            for stream in listener.incoming().flatten() {
                if !running_flag.load(Ordering::Relaxed) {
                    break;
                }
                let dist_clone = dist_dir.clone();
                std::thread::spawn(move || {
                    let _ = handle_http_connection(stream, dist_clone.as_deref());
                });
            }
            running_flag.store(false, Ordering::Relaxed);
        });

        Ok(self.status())
    }

    #[allow(dead_code)]
    pub fn stop(&self) -> MobileGatewayStatus {
        self.running.store(false, Ordering::Relaxed);
        let port = *self.bound_port.lock().unwrap_or_else(|e| e.into_inner());
        if port != 0 {
            let _ = TcpStream::connect(("127.0.0.1", port));
        }
        self.status()
    }
}

pub fn detect_lan_ip() -> String {
    if let Ok(sock) = UdpSocket::bind("0.0.0.0:0") {
        if sock.connect("8.8.8.8:80").is_ok() {
            if let Ok(addr) = sock.local_addr() {
                let ip = addr.ip().to_string();
                if !ip.starts_with("127.") && ip != "0.0.0.0" {
                    return ip;
                }
            }
        }
    }
    "127.0.0.1".to_string()
}

fn locate_pwa_dist_dir() -> Option<PathBuf> {
    if let Ok(cwd) = std::env::current_dir() {
        for anc in cwd.ancestors().take(4) {
            let d = anc.join("dist");
            if d.join("index.html").is_file() {
                return Some(d);
            }
        }
    }
    if let Ok(exe) = std::env::current_exe() {
        for anc in exe.ancestors().take(6) {
            let d = anc.join("dist");
            if d.join("index.html").is_file() {
                return Some(d);
            }
            let res_d = anc.join("Resources").join("up").join("dist");
            if res_d.join("index.html").is_file() {
                return Some(res_d);
            }
        }
    }
    None
}

fn handle_http_connection(mut stream: TcpStream, dist_dir: Option<&Path>) -> std::io::Result<()> {
    let _ = stream.set_read_timeout(Some(std::time::Duration::from_secs(15)));
    let mut buf = Vec::with_capacity(8192);
    let mut chunk = [0u8; 4096];

    let mut header_end = None;
    let mut content_len = 0usize;

    loop {
        let n = stream.read(&mut chunk)?;
        if n == 0 {
            break;
        }
        buf.extend_from_slice(&chunk[..n]);

        if header_end.is_none() {
            if let Some(pos) = find_subsequence(&buf, b"\r\n\r\n") {
                header_end = Some(pos + 4);
                let header_str = String::from_utf8_lossy(&buf[..pos]);
                for line in header_str.lines() {
                    if let Some((k, v)) = line.split_once(':') {
                        if k.trim().eq_ignore_ascii_case("content-length") {
                            content_len = v.trim().parse::<usize>().unwrap_or(0);
                        }
                    }
                }
            }
        }

        if let Some(hend) = header_end {
            if buf.len() >= hend + content_len || buf.len() > 8 * 1024 * 1024 {
                break;
            }
        }
    }

    let Some(hend) = header_end else {
        return Ok(());
    };

    let req_head = String::from_utf8_lossy(&buf[..hend]);
    let first_line = req_head.lines().next().unwrap_or("");
    let mut parts = first_line.split_whitespace();
    let method = parts.next().unwrap_or("GET");
    let raw_target = parts.next().unwrap_or("/");
    let path_only = raw_target.split('?').next().unwrap_or("/");
    let body_bytes = &buf[hend..buf.len().min(hend + content_len)];

    // CORS preflight
    if method.eq_ignore_ascii_case("OPTIONS") {
        return write_json_response(&mut stream, 200, "{}");
    }

    if path_only == "/api/ping" {
        let status = codex_bridge::check_status();
        let body = serde_json::json!({
            "ok": true,
            "service": "vpet-gpt-lan-gateway",
            "codexReady": status.ready,
            "message": status.message,
        })
        .to_string();
        return write_json_response(&mut stream, 200, &body);
    }

    if path_only == "/api/codex-chat" && method.eq_ignore_ascii_case("POST") {
        let parsed: Result<MobileChatRequest, _> = serde_json::from_slice(body_bytes);
        match parsed {
            Ok(req) => {
                match codex_bridge::run_codex_chat(
                    None,
                    &req.prompt,
                    req.screenshot_data_url.as_deref(),
                ) {
                    Ok(reply) => {
                        let body = serde_json::json!({ "ok": true, "reply": reply }).to_string();
                        return write_json_response(&mut stream, 200, &body);
                    }
                    Err(err) => {
                        let body = serde_json::json!({ "ok": false, "error": err }).to_string();
                        return write_json_response(&mut stream, 500, &body);
                    }
                }
            }
            Err(e) => {
                let body =
                    serde_json::json!({ "ok": false, "error": format!("Invalid JSON: {e}") })
                        .to_string();
                return write_json_response(&mut stream, 400, &body);
            }
        }
    }

    // Serve static Mobile PWA files from `dist/`
    if let Some(root) = dist_dir {
        let rel = path_only.trim_start_matches('/');
        let target_rel = if rel.is_empty() { "index.html" } else { rel };
        if !target_rel.contains("..") {
            let file_path = root.join(target_rel);
            let final_file = if file_path.is_file() {
                Some(file_path)
            } else {
                let idx = root.join("index.html");
                if idx.is_file() {
                    Some(idx)
                } else {
                    None
                }
            };

            if let Some(fp) = final_file {
                if let Ok(bytes) = fs::read(&fp) {
                    let mime = guess_mime(&fp);
                    return write_raw_response(&mut stream, 200, mime, &bytes);
                }
            }
        }
    }

    let fallback_html = r#"<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><body style="font-family:sans-serif;padding:24px;background:#fff8ee;color:#4c3b30"><h2>🐾 VPet-GPT 局域网网关已启动</h2><p>API 桥接接口 <code>/api/codex-chat</code> 运行正常！</p><p>如需直接通过此地址访问手机网页版，请先在项目目录运行一次 <code>pnpm build</code> 生成前端静态包。</p></body>"#;
    write_raw_response(
        &mut stream,
        200,
        "text/html; charset=utf-8",
        fallback_html.as_bytes(),
    )
}

fn find_subsequence(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    haystack.windows(needle.len()).position(|w| w == needle)
}

fn guess_mime(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_ascii_lowercase()
        .as_str()
    {
        "html" => "text/html; charset=utf-8",
        "js" | "mjs" => "application/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "json" | "webmanifest" => "application/json; charset=utf-8",
        "png" => "image/png",
        "webp" => "image/webp",
        "svg" => "image/svg+xml",
        "ico" => "image/x-icon",
        _ => "application/octet-stream",
    }
}

fn write_json_response(stream: &mut TcpStream, status: u16, json: &str) -> std::io::Result<()> {
    write_raw_response(stream, status, "application/json; charset=utf-8", json.as_bytes())
}

fn write_raw_response(
    stream: &mut TcpStream,
    status: u16,
    content_type: &str,
    body: &[u8],
) -> std::io::Result<()> {
    let reason = match status {
        200 => "OK",
        400 => "Bad Request",
        404 => "Not Found",
        _ => "Internal Server Error",
    };
    let header = format!(
        "HTTP/1.1 {status} {reason}\r\n\
         Content-Type: {content_type}\r\n\
         Content-Length: {}\r\n\
         Access-Control-Allow-Origin: *\r\n\
         Access-Control-Allow-Methods: GET, POST, OPTIONS\r\n\
         Access-Control-Allow-Headers: Content-Type, Authorization\r\n\
         Connection: close\r\n\r\n",
        body.len()
    );
    stream.write_all(header.as_bytes())?;
    stream.write_all(body)?;
    stream.flush()
}
