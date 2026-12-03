use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};

const RELEASE_ASSET_URL: &str =
    "https://github.com/IXYTYXI/VPet_ChatGPT/releases/latest/download/vpet-default-0000_core.tar.gz";
const UPSTREAM_GIT_URL: &str = "https://github.com/LorisYounger/VPet.git";

pub fn app_data_mods_dir(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_data_dir().ok().map(|d| d.join("mods"))
}

pub fn download_and_install_default_pet(
    app: &AppHandle,
    window: &WebviewWindow,
) -> Result<String, String> {
    let mods_root = app_data_mods_dir(app)
        .ok_or_else(|| "无法获取系统应用数据目录 (app_data_dir)".to_string())?;
    fs::create_dir_all(&mods_root).map_err(|e| format!("创建数据目录失败: {e}"))?;

    let target_core = mods_root.join("0000_core");
    if target_core.join("pet").is_dir() {
        return Ok(target_core.to_string_lossy().to_string());
    }

    let _ = window.emit(
        "pet-download-progress",
        "⬇️ 正在从 Release 镜像高速下载默认角色「萝莉斯」素材包...",
    );

    // Tier 1: Fast pre-packaged tar.gz from GitHub Releases (works via built-in curl + tar on Mac/Win10+/Linux)
    if try_download_release_archive(&mods_root, &target_core).is_ok()
        && target_core.join("pet").is_dir()
    {
        let _ = window.emit("pet-download-progress", "✅ 默认角色素材安装完成！");
        return Ok(target_core.to_string_lossy().to_string());
    }

    // Tier 2: Fallback to upstream LorisYounger/VPet git sparse-checkout
    let _ = window.emit(
        "pet-download-progress",
        "⬇️ 正在从 VPet 官方开源仓库按需拉取「萝莉斯」核心动画（首次约需 15~40 秒）...",
    );
    download_via_git_sparse(&target_core)?;

    let _ = window.emit("pet-download-progress", "✅ 默认角色素材安装完成！");
    Ok(target_core.to_string_lossy().to_string())
}

fn try_download_release_archive(mods_root: &Path, target_core: &Path) -> Result<(), String> {
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let archive_path = std::env::temp_dir().join(format!("vpet_core_{stamp}.tar.gz"));

    let curl_bin = if cfg!(windows) { "curl.exe" } else { "curl" };
    let status = Command::new(curl_bin)
        .args([
            "-fL",
            "--connect-timeout",
            "10",
            "--max-time",
            "180",
            "-o",
            &archive_path.to_string_lossy(),
            RELEASE_ASSET_URL,
        ])
        .status()
        .map_err(|e| format!("调用 curl 失败: {e}"))?;

    if !status.success() || !archive_path.is_file() {
        let _ = fs::remove_file(&archive_path);
        return Err("Release 素材包暂未就绪".to_string());
    }

    let tar_bin = if cfg!(windows) { "tar.exe" } else { "tar" };
    let extract_status = Command::new(tar_bin)
        .args([
            "-xzf",
            &archive_path.to_string_lossy(),
            "-C",
            &mods_root.to_string_lossy(),
        ])
        .status();

    let _ = fs::remove_file(&archive_path);

    match extract_status {
        Ok(s) if s.success() && target_core.join("pet").is_dir() => Ok(()),
        _ => Err("解压 Release 素材包失败".to_string()),
    }
}

fn download_via_git_sparse(target_core: &Path) -> Result<(), String> {
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let tmp_repo = std::env::temp_dir().join(format!("vpet_sparse_{stamp}"));

    let clone_status = Command::new("git")
        .args([
            "clone",
            "--depth",
            "1",
            "--filter=blob:none",
            "--sparse",
            UPSTREAM_GIT_URL,
            &tmp_repo.to_string_lossy(),
        ])
        .status()
        .map_err(|e| format!("未找到 git 且无法连接 Release 镜像，请检查网络或安装 Git: {e}"))?;

    if !clone_status.success() {
        let _ = fs::remove_dir_all(&tmp_repo);
        return Err("连接 GitHub 拉取默认角色失败，请检查网络连接".to_string());
    }

    let sparse_status = Command::new("git")
        .arg("-C")
        .arg(&tmp_repo)
        .args([
            "sparse-checkout",
            "set",
            "VPet-Simulator.Windows/mod/0000_core/pet/vup/Default",
            "VPet-Simulator.Windows/mod/0000_core/pet/vup/StartUP",
            "VPet-Simulator.Windows/mod/0000_core/pet/vup/Shutdown",
            "VPet-Simulator.Windows/mod/0000_core/pet/vup/Touch_Head",
            "VPet-Simulator.Windows/mod/0000_core/pet/vup/Touch_Body",
            "VPet-Simulator.Windows/mod/0000_core/pet/vup/Pinch",
            "VPet-Simulator.Windows/mod/0000_core/pet/vup/Raise",
            "VPet-Simulator.Windows/mod/0000_core/pet/vup/Say",
            "VPet-Simulator.Windows/mod/0000_core/pet/vup/Think",
            "VPet-Simulator.Windows/mod/0000_core/pet/vup/Sleep",
            "VPet-Simulator.Windows/mod/0000_core/pet/vup/MOVE",
            "VPet-Simulator.Windows/mod/0000_core/pet/vup/IDEL",
            "VPet-Simulator.Windows/mod/0000_core/pet/vup/Music",
            "VPet-Simulator.Windows/mod/0000_core/pet/vup/Switch",
            "VPet-Simulator.Windows/mod/0000_core/pet/vup/State",
        ])
        .status()
        .map_err(|e| format!("执行 sparse-checkout 失败: {e}"))?;

    if !sparse_status.success() {
        let _ = fs::remove_dir_all(&tmp_repo);
        return Err("下载角色序列帧失败，请检查网络连接".to_string());
    }

    let src_core = tmp_repo.join("VPet-Simulator.Windows/mod/0000_core");
    fs::create_dir_all(target_core.join("pet"))
        .map_err(|e| format!("创建目标角色目录失败: {e}"))?;

    let _ = fs::copy(tmp_repo.join("LICENSE"), target_core.join("LICENSE.VPet.txt"));
    let _ = fs::copy(src_core.join("info.lps"), target_core.join("info.lps"));
    if src_core.join("icon.png").is_file() {
        let _ = fs::copy(src_core.join("icon.png"), target_core.join("icon.png"));
    }

    copy_dir_recursive(&src_core.join("pet"), &target_core.join("pet"))
        .map_err(|e| format!("复制角色文件失败: {e}"))?;

    let _ = fs::remove_dir_all(&tmp_repo);
    Ok(())
}

fn copy_dir_recursive(src: &Path, dst: &Path) -> std::io::Result<()> {
    fs::create_dir_all(dst)?;
    for entry in fs::read_dir(src)? {
        let entry = entry?;
        let ty = entry.file_type()?;
        let dst_path = dst.join(entry.file_name());
        if ty.is_dir() {
            copy_dir_recursive(&entry.path(), &dst_path)?;
        } else if ty.is_file() {
            fs::copy(entry.path(), dst_path)?;
        }
    }
    Ok(())
}
