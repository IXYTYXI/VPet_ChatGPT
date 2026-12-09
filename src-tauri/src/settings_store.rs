use std::fs;
use std::path::PathBuf;
use std::process::Command;
use tauri::{AppHandle, Manager};

fn settings_file_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_config_dir()
        .map_err(|e| format!("无法获取配置目录: {e}"))?;
    fs::create_dir_all(&dir).map_err(|e| format!("创建配置目录失败: {e}"))?;
    Ok(dir.join("settings.json"))
}

pub fn load_settings_raw(app: &AppHandle) -> Result<Option<String>, String> {
    let path = settings_file_path(app)?;
    if !path.exists() {
        return Ok(None);
    }
    let content = fs::read_to_string(path).map_err(|e| format!("读取配置失败: {e}"))?;
    Ok(Some(content))
}

pub fn save_settings_raw(app: &AppHandle, json: &str) -> Result<(), String> {
    let path = settings_file_path(app)?;
    fs::write(path, json).map_err(|e| format!("保存配置失败: {e}"))
}

pub fn pick_folder_dialog() -> Result<Option<String>, String> {
    #[cfg(target_os = "macos")]
    {
        let out = Command::new("/usr/bin/osascript")
            .args([
                "-e",
                "POSIX path of (choose folder with prompt \"选择 VPet Mod 文件夹（包含 info.lps 或 mod 目录）\")",
            ])
            .output()
            .map_err(|e| format!("打开文件夹选择器失败: {e}"))?;
        if !out.status.success() {
            return Ok(None);
        }
        let s = String::from_utf8_lossy(&out.stdout).trim().to_string();
        return Ok(if s.is_empty() { None } else { Some(s) });
    }

    #[cfg(target_os = "windows")]
    {
        let script = "Add-Type -AssemblyName System.Windows.Forms; \
                      $f = New-Object System.Windows.Forms.FolderBrowserDialog; \
                      $f.Description = '选择 VPet Mod 文件夹'; \
                      if ($f.ShowDialog() -eq 'OK') { Write-Output $f.SelectedPath }";
        let out = Command::new("powershell")
            .args(["-NoProfile", "-Sta", "-Command", script])
            .output()
            .map_err(|e| format!("打开文件夹选择器失败: {e}"))?;
        let s = String::from_utf8_lossy(&out.stdout).trim().to_string();
        return Ok(if s.is_empty() { None } else { Some(s) });
    }

    #[cfg(target_os = "linux")]
    {
        let out = Command::new("zenity")
            .args(["--file-selection", "--directory", "--title=选择 VPet Mod 文件夹"])
            .output()
            .map_err(|e| format!("请安装 zenity 或手动输入路径: {e}"))?;
        if !out.status.success() {
            return Ok(None);
        }
        let s = String::from_utf8_lossy(&out.stdout).trim().to_string();
        return Ok(if s.is_empty() { None } else { Some(s) });
    }

    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        Ok(None)
    }
}
