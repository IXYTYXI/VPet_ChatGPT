#[path = "../codex_companion.rs"]
mod codex_companion;

use std::path::PathBuf;

fn main() {
    let mut args = std::env::args().skip(1);
    let mut pet_root = PathBuf::from("assets/mods/0000_core/pet/vup");
    let mut pet_id = "vpet-loris".to_string();
    let mut display_name = "萝莉斯 (VPet)".to_string();
    let mut description =
        "虚拟桌宠模拟器 (VPet) 默认角色萝莉斯 — 元气满满的桌面编程伙伴".to_string();
    let mut out_dir: Option<PathBuf> = None;
    let mut mobile_atlas = false;
    let mut export_pack = false;

    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--mobile-atlas" => {
                mobile_atlas = true;
            }
            "--pack" => {
                export_pack = true;
            }
            "--pet-root" => {
                if let Some(v) = args.next() {
                    pet_root = PathBuf::from(v);
                }
            }
            "--id" => {
                if let Some(v) = args.next() {
                    pet_id = v;
                }
            }
            "--name" => {
                if let Some(v) = args.next() {
                    display_name = v;
                }
            }
            "--description" => {
                if let Some(v) = args.next() {
                    description = v;
                }
            }
            "--out-dir" => {
                if let Some(v) = args.next() {
                    out_dir = Some(PathBuf::from(v));
                }
            }
            _ => {}
        }
    }

    if mobile_atlas {
        let target_dir = out_dir.unwrap_or_else(|| PathBuf::from("public/mobile-pet"));
        match codex_companion::export_mobile_atlas_dir(&pet_root, &target_dir) {
            Ok(res) => {
                println!("==> 已生成 34 态全动作移动端高清精灵图集:");
                println!("    目录:   {}", res.target_dir);
                println!("    精灵图: {} ({} KB)", res.spritesheet_path, res.size_kb);
                return;
            }
            Err(err) => {
                eprintln!("导出移动端图集失败: {err}");
                std::process::exit(1);
            }
        }
    }

    if export_pack {
        let pets_root = out_dir.unwrap_or_else(codex_companion::codex_pets_root);
        match codex_companion::export_vpet_theme_pack_to_codex(
            &pet_root,
            &pets_root,
            &pet_id,
            &display_name,
        ) {
            Ok(list) => {
                println!(
                    "==> 已生成 {} 套 ChatGPT v2 (11行鼠标视线跟随) 智能伙伴动作套装:",
                    list.len()
                );
                for res in list {
                    println!(
                        "    - {:<18} -> {} ({} KB)",
                        res.pet_id, res.target_dir, res.size_kb
                    );
                }
                return;
            }
            Err(err) => {
                eprintln!("导出伙伴套装失败: {err}");
                std::process::exit(1);
            }
        }
    }

    let target_dir = out_dir.unwrap_or_else(|| codex_companion::codex_pets_root().join(&pet_id));

    match codex_companion::export_vpet_to_codex_dir(
        &pet_root,
        &target_dir,
        &pet_id,
        &display_name,
        &description,
    ) {
        Ok(res) => {
            println!("==> 已生成 ChatGPT / Codex 智能伙伴包:");
            println!("    ID:       {}", res.pet_id);
            println!("    目录:     {}", res.target_dir);
            println!("    精灵图:   {} ({} KB)", res.spritesheet_path, res.size_kb);
        }
        Err(err) => {
            eprintln!("导出失败: {err}");
            std::process::exit(1);
        }
    }
}
