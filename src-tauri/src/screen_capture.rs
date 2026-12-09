use base64::Engine;
use std::fs;
use std::process::Command;

pub fn capture_screen_jpeg_data_url() -> Result<String, String> {
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        return Err("移动端请使用聊天栏右侧的「拍照 / 选择图片」按钮上传画面哦！".to_string());
    }

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
    let tmp_dir = std::env::temp_dir();
    let file_name = format!(
        "vpet_gpt_screen_{}.jpg",
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis())
            .unwrap_or(0)
    );
    let tmp_path = tmp_dir.join(file_name);
    let tmp_str = tmp_path.to_string_lossy().to_string();

    #[cfg(target_os = "macos")]
    {
        let status = Command::new("/usr/sbin/screencapture")
            .args(["-x", "-m", "-t", "jpg", &tmp_str])
            .status()
            .map_err(|e| format!("无法调用系统截屏工具 screencapture: {e}"))?;

        if !status.success() || !tmp_path.exists() {
            let _ = fs::remove_file(&tmp_path);
            return Err(
                "屏幕截图失败：请在「系统设置 → 隐私与安全性 → 屏幕录制」中允许当前应用截屏。"
                    .to_string(),
            );
        }

        // Downscale to max 1280px edge & moderate JPEG quality to keep memory & token usage low
        let _ = Command::new("/usr/bin/sips")
            .args(["-Z", "1280", "-s", "formatOptions", "76", &tmp_str])
            .output();
    }

    #[cfg(target_os = "windows")]
    {
        let escaped = tmp_str.replace('\'', "''");
        let ps_script = format!(
            "Add-Type -AssemblyName System.Windows.Forms,System.Drawing; \
             $b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds; \
             $bmp = New-Object System.Drawing.Bitmap $b.Width, $b.Height; \
             $g = [System.Drawing.Graphics]::FromImage($bmp); \
             $g.CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size); \
             $scale = [Math]::Min(1.0, 1280.0 / [Math]::Max($b.Width, $b.Height)); \
             $nw = [int]($b.Width * $scale); $nh = [int]($b.Height * $scale); \
             $small = New-Object System.Drawing.Bitmap $bmp, $nw, $nh; \
             $small.Save('{escaped}', [System.Drawing.Imaging.ImageFormat]::Jpeg); \
             $g.Dispose(); $bmp.Dispose(); $small.Dispose();"
        );
        let status = Command::new("powershell")
            .args(["-NoProfile", "-NonInteractive", "-Command", &ps_script])
            .status()
            .map_err(|e| format!("Windows 截屏调用失败: {e}"))?;
        if !status.success() || !tmp_path.exists() {
            let _ = fs::remove_file(&tmp_path);
            return Err("Windows 屏幕截图生成失败。".to_string());
        }
    }

    #[cfg(target_os = "linux")]
    {
        let ok = Command::new("grim")
            .args(["-t", "jpeg", "-q", "78", &tmp_str])
            .status()
            .map(|s| s.success())
            .unwrap_or(false)
            || Command::new("gnome-screenshot")
                .args(["-f", &tmp_str])
                .status()
                .map(|s| s.success())
                .unwrap_or(false)
            || Command::new("scrot")
                .args([&tmp_str])
                .status()
                .map(|s| s.success())
                .unwrap_or(false);

        if !ok || !tmp_path.exists() {
            let _ = fs::remove_file(&tmp_path);
            return Err("Linux 屏幕截图失败（请安装 grim、gnome-screenshot 或 scrot）。".to_string());
        }
    }

    let bytes = fs::read(&tmp_path).map_err(|e| format!("读取截图文件失败: {e}"))?;
    let _ = fs::remove_file(&tmp_path);
    if bytes.is_empty() {
        return Err("截图为空，请检查系统屏幕录制权限。".to_string());
    }

    let b64 = base64::engine::general_purpose::STANDARD.encode(bytes);
    Ok(format!("data:image/jpeg;base64,{b64}"))
    }
}
