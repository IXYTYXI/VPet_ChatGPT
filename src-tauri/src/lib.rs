mod codex_bridge;
mod codex_companion;
mod mobile_gateway;
mod mod_scanner;
mod pet_downloader;
mod screen_capture;
mod settings_store;

use codex_bridge::CodexAuthStatus;
use codex_companion::ExportCompanionResult;
use mobile_gateway::{MobileGatewayController, MobileGatewayStatus};
use mod_scanner::{AssetGuard, ScannedMod};
use serde::Serialize;
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;
use tauri::http::{header, Response, StatusCode};
use tauri::{Manager, State, WebviewWindow};

#[cfg(not(any(target_os = "android", target_os = "ios")))]
use tauri::{Emitter, PhysicalPosition};

pub struct AppState {
    pub asset_guard: AssetGuard,
    pub click_through: Arc<AtomicBool>,
    pub mobile_gateway: MobileGatewayController,
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct CursorPayload {
    x: f64,
    y: f64,
    inside: bool,
    click_through: bool,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ScreenBounds {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    win_x: f64,
    win_y: f64,
    win_width: f64,
    win_height: f64,
    scale_factor: f64,
}

#[tauri::command]
fn scan_vpet_mods(
    app: tauri::AppHandle,
    extra_paths: Vec<String>,
    state: State<'_, AppState>,
) -> Vec<ScannedMod> {
    let app_mods = pet_downloader::app_data_mods_dir(&app);
    mod_scanner::scan_all_mods(app_mods, &extra_paths, &state.asset_guard)
}

#[tauri::command]
async fn download_default_pet(
    app: tauri::AppHandle,
    window: WebviewWindow,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        pet_downloader::download_and_install_default_pet(&app, &window)
    })
    .await
    .map_err(|e| format!("下载任务异常: {e}"))?
}

#[tauri::command]
fn set_click_through(
    window: WebviewWindow,
    ignore: bool,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let _prev = state.click_through.swap(ignore, Ordering::Relaxed);
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    if _prev != ignore {
        window
            .set_ignore_cursor_events(ignore)
            .map_err(|e| e.to_string())?;
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    let _ = window;
    Ok(())
}

#[tauri::command]
fn move_pet_window(window: WebviewWindow, x: f64, y: f64) -> Result<(), String> {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        let scale = window.scale_factor().unwrap_or(1.0);
        let phys_x = (x * scale).round() as i32;
        let phys_y = (y * scale).round() as i32;
        return window
            .set_position(PhysicalPosition::new(phys_x, phys_y))
            .map_err(|e| e.to_string());
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = (window, x, y);
        Ok(())
    }
}

#[tauri::command]
fn get_screen_bounds(window: WebviewWindow) -> Result<ScreenBounds, String> {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        let scale = window.scale_factor().unwrap_or(1.0);
        let win_pos = window.outer_position().map_err(|e| e.to_string())?;
        let win_size = window.inner_size().map_err(|e| e.to_string())?;

        if let Ok(Some(monitor)) = window.current_monitor() {
            let m_pos = monitor.position();
            let m_size = monitor.size();
            return Ok(ScreenBounds {
                x: m_pos.x as f64 / scale,
                y: m_pos.y as f64 / scale,
                width: m_size.width as f64 / scale,
                height: m_size.height as f64 / scale,
                win_x: win_pos.x as f64 / scale,
                win_y: win_pos.y as f64 / scale,
                win_width: win_size.width as f64 / scale,
                win_height: win_size.height as f64 / scale,
                scale_factor: scale,
            });
        }
        return Ok(ScreenBounds {
            x: 0.0,
            y: 0.0,
            width: 1440.0,
            height: 900.0,
            win_x: win_pos.x as f64 / scale,
            win_y: win_pos.y as f64 / scale,
            win_width: win_size.width as f64 / scale,
            win_height: win_size.height as f64 / scale,
            scale_factor: scale,
        });
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = window;
        Ok(ScreenBounds {
            x: 0.0,
            y: 0.0,
            width: 390.0,
            height: 844.0,
            win_x: 0.0,
            win_y: 0.0,
            win_width: 390.0,
            win_height: 844.0,
            scale_factor: 2.0,
        })
    }
}

#[tauri::command]
async fn capture_screen(window: WebviewWindow, hide_pet: bool) -> Result<String, String> {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    if hide_pet {
        let _ = window.hide();
        std::thread::sleep(Duration::from_millis(120));
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    let _ = (&window, hide_pet);

    let res = tauri::async_runtime::spawn_blocking(screen_capture::capture_screen_jpeg_data_url)
        .await
        .map_err(|e| format!("截图任务异常: {e}"))?;

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    if hide_pet {
        let _ = window.show();
    }
    res
}

#[tauri::command]
fn load_app_settings(app: tauri::AppHandle) -> Result<Option<String>, String> {
    settings_store::load_settings_raw(&app)
}

#[tauri::command]
fn save_app_settings(app: tauri::AppHandle, json: String) -> Result<(), String> {
    settings_store::save_settings_raw(&app, &json)
}

#[tauri::command]
async fn pick_mod_folder() -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(settings_store::pick_folder_dialog)
        .await
        .map_err(|e| format!("文件夹选择异常: {e}"))?
}

#[tauri::command]
fn check_codex_auth() -> CodexAuthStatus {
    codex_bridge::check_status()
}

#[tauri::command]
async fn codex_session_chat(
    window: WebviewWindow,
    prompt: String,
    screenshot_data_url: Option<String>,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        codex_bridge::run_codex_chat(Some(&window), &prompt, screenshot_data_url.as_deref())
    })
    .await
    .map_err(|e| format!("本地会话异常: {e}"))?
}

#[tauri::command]
async fn export_pet_to_codex(
    pet_root_abs: String,
    pet_id: String,
    display_name: String,
    description: String,
) -> Result<ExportCompanionResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let slug: String = pet_id
            .chars()
            .map(|c| {
                if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                    c.to_ascii_lowercase()
                } else {
                    '-'
                }
            })
            .collect::<String>()
            .trim_matches('-')
            .to_string();
        let safe_id = if slug.is_empty() {
            "vpet-custom".to_string()
        } else {
            slug
        };
        let target_dir = codex_companion::codex_pets_root().join(&safe_id);
        codex_companion::export_vpet_to_codex_dir(
            std::path::Path::new(&pet_root_abs),
            &target_dir,
            &safe_id,
            &display_name,
            &description,
        )
    })
    .await
    .map_err(|e| format!("导出智能伙伴任务异常: {e}"))?
}

#[tauri::command]
async fn export_pet_pack_to_codex(
    pet_root_abs: String,
    base_pet_id: String,
    base_name: String,
) -> Result<Vec<ExportCompanionResult>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let slug: String = base_pet_id
            .chars()
            .map(|c| {
                if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                    c.to_ascii_lowercase()
                } else {
                    '-'
                }
            })
            .collect::<String>()
            .trim_matches('-')
            .to_string();
        let safe_id = if slug.is_empty() {
            "vpet-loris".to_string()
        } else {
            slug
        };
        let pets_root = codex_companion::codex_pets_root();
        codex_companion::export_vpet_theme_pack_to_codex(
            std::path::Path::new(&pet_root_abs),
            &pets_root,
            &safe_id,
            &base_name,
        )
    })
    .await
    .map_err(|e| format!("导出智能伙伴动作套装任务异常: {e}"))?
}

#[tauri::command]
fn get_mobile_gateway_status(state: State<'_, AppState>) -> MobileGatewayStatus {
    state.mobile_gateway.status()
}

#[tauri::command]
fn toggle_mobile_gateway(enable: bool, state: State<'_, AppState>) -> Result<MobileGatewayStatus, String> {
    if enable {
        state.mobile_gateway.start(None)
    } else {
        Ok(state.mobile_gateway.stop())
    }
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn spawn_cursor_watcher(window: WebviewWindow, click_through: Arc<AtomicBool>) {
    std::thread::spawn(move || {
        let mut was_inside = false;
        let mut last_x = -9999.0_f64;
        let mut last_y = -9999.0_f64;

        loop {
            std::thread::sleep(Duration::from_millis(40));

            let (Ok(cursor), Ok(win_pos), Ok(win_size), Ok(scale)) = (
                window.cursor_position(),
                window.outer_position(),
                window.inner_size(),
                window.scale_factor(),
            ) else {
                continue;
            };

            let rel_x = (cursor.x - win_pos.x as f64) / scale;
            let rel_y = (cursor.y - win_pos.y as f64) / scale;
            let w = win_size.width as f64 / scale;
            let h = win_size.height as f64 / scale;

            let inside = rel_x >= -8.0 && rel_x <= w + 8.0 && rel_y >= -8.0 && rel_y <= h + 8.0;
            let moved = (rel_x - last_x).abs() > 1.0 || (rel_y - last_y).abs() > 1.0;

            if (inside && moved) || (inside != was_inside) {
                was_inside = inside;
                last_x = rel_x;
                last_y = rel_y;
                let _ = window.emit(
                    "pet-cursor",
                    CursorPayload {
                        x: rel_x,
                        y: rel_y,
                        inside,
                        click_through: click_through.load(Ordering::Relaxed),
                    },
                );
            }
        }
    });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let asset_guard = AssetGuard::default();
    if let Some(default_dir) = mod_scanner::default_mods_dir() {
        asset_guard.set_roots(vec![default_dir]);
    }
    let guard_for_protocol = asset_guard.clone();
    let click_through = Arc::new(AtomicBool::new(false));
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    let click_through_for_setup = click_through.clone();

    tauri::Builder::default()
        .manage(AppState {
            asset_guard,
            click_through,
            mobile_gateway: MobileGatewayController::default(),
        })
        .register_uri_scheme_protocol("vpetasset", move |_ctx, request| {
            let raw_path = request.uri().path().trim_start_matches('/');
            let mut decoded = percent_encoding::percent_decode_str(raw_path)
                .decode_utf8_lossy()
                .to_string();

            #[cfg(unix)]
            if !decoded.starts_with('/') {
                decoded = format!("/{decoded}");
            }

            let candidate = PathBuf::from(&decoded);
            let Some(valid_path) = guard_for_protocol.is_allowed(&candidate) else {
                return Response::builder()
                    .status(StatusCode::FORBIDDEN)
                    .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
                    .body(b"Forbidden asset path".to_vec())
                    .unwrap();
            };

            match fs::read(&valid_path) {
                Ok(bytes) => {
                    let mime = if valid_path
                        .extension()
                        .and_then(|s| s.to_str())
                        .map(|e| e.eq_ignore_ascii_case("png"))
                        .unwrap_or(false)
                    {
                        "image/png"
                    } else {
                        "application/octet-stream"
                    };

                    Response::builder()
                        .status(StatusCode::OK)
                        .header(header::CONTENT_TYPE, mime)
                        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
                        .header(header::CACHE_CONTROL, "public, max-age=86400")
                        .body(bytes)
                        .unwrap()
                }
                Err(_) => Response::builder()
                    .status(StatusCode::NOT_FOUND)
                    .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
                    .body(b"Not found".to_vec())
                    .unwrap(),
            }
        })
        .setup(move |app| {
            #[cfg(not(any(target_os = "android", target_os = "ios")))]
            if let Some(window) = app.get_webview_window("main") {
                if let (Ok(Some(monitor)), Ok(scale), Ok(win_size)) = (
                    window.current_monitor(),
                    window.scale_factor(),
                    window.inner_size(),
                ) {
                    let m_pos = monitor.position();
                    let m_size = monitor.size();
                    let margin_right = (40.0 * scale) as i32;
                    let margin_bottom = (72.0 * scale) as i32;
                    let target_x =
                        m_pos.x + m_size.width as i32 - win_size.width as i32 - margin_right;
                    let target_y =
                        m_pos.y + m_size.height as i32 - win_size.height as i32 - margin_bottom;
                    let _ = window
                        .set_position(PhysicalPosition::new(target_x.max(0), target_y.max(0)));
                }
                spawn_cursor_watcher(window, click_through_for_setup.clone());
            }
            #[cfg(any(target_os = "android", target_os = "ios"))]
            let _ = app;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            scan_vpet_mods,
            download_default_pet,
            set_click_through,
            move_pet_window,
            get_screen_bounds,
            capture_screen,
            load_app_settings,
            save_app_settings,
            pick_mod_folder,
            check_codex_auth,
            codex_session_chat,
            export_pet_to_codex,
            export_pet_pack_to_codex,
            get_mobile_gateway_status,
            toggle_mobile_gateway,
        ])
        .run(tauri::generate_context!())
        .expect("error while running VPet-GPT application");
}
