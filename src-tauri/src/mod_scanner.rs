use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, RwLock};

#[derive(Clone, Default)]
pub struct AssetGuard {
    roots: Arc<RwLock<Vec<PathBuf>>>,
}

impl AssetGuard {
    pub fn set_roots(&self, new_roots: Vec<PathBuf>) {
        if let Ok(mut guard) = self.roots.write() {
            *guard = new_roots
                .into_iter()
                .filter_map(|p| fs::canonicalize(&p).ok().or(Some(p)))
                .collect();
        }
    }

    pub fn is_allowed(&self, candidate: &Path) -> Option<PathBuf> {
        let canon = fs::canonicalize(candidate).ok()?;
        let guard = self.roots.read().ok()?;
        for root in guard.iter() {
            if canon.starts_with(root) {
                return Some(canon);
            }
        }
        None
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScannedAnimDir {
    pub rel_path: String,
    pub abs_path: String,
    pub info_lps: Option<String>,
    pub png_files: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScannedPet {
    pub pet_id: String,
    pub lps_file_name: String,
    pub lps_content: String,
    pub pet_root_abs: String,
    pub anim_dirs: Vec<ScannedAnimDir>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScannedMod {
    pub mod_id: String,
    pub mod_path: String,
    pub info_lps: String,
    pub icon_path: Option<String>,
    pub pets: Vec<ScannedPet>,
}

pub fn default_mods_dir() -> Option<PathBuf> {
    // Check workspace / current dir / executable ancestors for assets/mods
    if let Ok(cwd) = std::env::current_dir() {
        for ancestor in cwd.ancestors().take(4) {
            let candidate = ancestor.join("assets").join("mods");
            if candidate.is_dir() {
                return Some(candidate);
            }
        }
    }
    if let Ok(exe) = std::env::current_exe() {
        for ancestor in exe.ancestors().take(6) {
            let candidate = ancestor.join("assets").join("mods");
            if candidate.is_dir() {
                return Some(candidate);
            }
        }
    }
    None
}

pub fn scan_all_mods(
    app_data_mods: Option<PathBuf>,
    extra_paths: &[String],
    guard: &AssetGuard,
) -> Vec<ScannedMod> {
    let mut mod_dirs: Vec<PathBuf> = Vec::new();
    let mut roots_for_guard: Vec<PathBuf> = Vec::new();

    if let Some(app_mods) = app_data_mods {
        if app_mods.is_dir() {
            roots_for_guard.push(app_mods.clone());
            collect_mod_candidates(&app_mods, &mut mod_dirs);
        }
    }

    if let Some(builtin) = default_mods_dir() {
        roots_for_guard.push(builtin.clone());
        collect_mod_candidates(&builtin, &mut mod_dirs);
    }

    for raw in extra_paths {
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            continue;
        }
        let p = PathBuf::from(trimmed);
        if p.is_dir() {
            roots_for_guard.push(p.clone());
            collect_mod_candidates(&p, &mut mod_dirs);
        }
    }

    // Deduplicate canonical paths and mod_ids (preferring first-seen)
    let mut seen_paths = std::collections::HashSet::new();
    let mut seen_ids = std::collections::HashSet::new();
    let mut mods = Vec::new();
    for dir in mod_dirs {
        let key = fs::canonicalize(&dir).unwrap_or_else(|_| dir.clone());
        if !seen_paths.insert(key) {
            continue;
        }
        if let Some(scanned) = scan_single_mod(&dir) {
            if !scanned.pets.is_empty() && seen_ids.insert(scanned.mod_id.clone()) {
                mods.push(scanned);
            }
        }
    }

    guard.set_roots(roots_for_guard);
    mods
}

fn collect_mod_candidates(base: &Path, out: &mut Vec<PathBuf>) {
    // A folder is a mod itself if it has info.lps or pet/
    if base.join("info.lps").is_file() || base.join("pet").is_dir() {
        out.push(base.to_path_buf());
        return;
    }
    // Or it is a parent `mod/` directory containing multiple mod folders
    if let Ok(entries) = fs::read_dir(base) {
        let mut subdirs: Vec<PathBuf> = entries
            .filter_map(|e| e.ok().map(|x| x.path()))
            .filter(|p| p.is_dir())
            .collect();
        subdirs.sort();
        for sub in subdirs {
            if sub.join("info.lps").is_file() || sub.join("pet").is_dir() {
                out.push(sub);
            }
        }
    }
}

fn scan_single_mod(mod_dir: &Path) -> Option<ScannedMod> {
    let mod_id = mod_dir
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("unknown_mod")
        .to_string();

    let info_lps = fs::read_to_string(mod_dir.join("info.lps")).unwrap_or_default();
    let icon_candidate = mod_dir.join("icon.png");
    let icon_path = if icon_candidate.is_file() {
        Some(icon_candidate.to_string_lossy().to_string())
    } else {
        None
    };

    let pet_dir = mod_dir.join("pet");
    if !pet_dir.is_dir() {
        return None;
    }

    let mut pets = Vec::new();
    let mut lps_files: Vec<PathBuf> = fs::read_dir(&pet_dir)
        .ok()?
        .filter_map(|e| e.ok().map(|x| x.path()))
        .filter(|p| {
            p.is_file()
                && p.extension()
                    .and_then(|s| s.to_str())
                    .map(|ext| ext.eq_ignore_ascii_case("lps"))
                    .unwrap_or(false)
        })
        .collect();
    lps_files.sort();

    for lps_path in lps_files {
        let Ok(lps_content) = fs::read_to_string(&lps_path) else {
            continue;
        };
        let lps_file_name = lps_path
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("pet.lps")
            .to_string();

        let sub_folder_name = extract_lps_pet_path(&lps_content).unwrap_or_else(|| {
            lps_path
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or("vup")
                .to_string()
        });

        let pet_root = resolve_case_insensitive_subdir(&pet_dir, &sub_folder_name);
        if !pet_root.is_dir() {
            continue;
        }

        let mut anim_dirs = Vec::new();
        walk_pet_anim_dirs(&pet_root, &pet_root, &mut anim_dirs);

        let pet_id = format!(
            "{}::{}",
            mod_id,
            lps_path
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or("pet")
        );

        pets.push(ScannedPet {
            pet_id,
            lps_file_name,
            lps_content,
            pet_root_abs: pet_root.to_string_lossy().to_string(),
            anim_dirs,
        });
    }

    Some(ScannedMod {
        mod_id,
        mod_path: mod_dir.to_string_lossy().to_string(),
        info_lps,
        icon_path,
        pets,
    })
}

fn extract_lps_pet_path(lps: &str) -> Option<String> {
    for line in lps.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with("///") || trimmed.starts_with("//") {
            continue;
        }
        for seg in trimmed.split(":|") {
            if let Some((k, v)) = seg.split_once('#') {
                if k.trim().eq_ignore_ascii_case("path") && !v.trim().is_empty() {
                    return Some(v.trim().replace('\\', "/"));
                }
            }
        }
        break;
    }
    None
}

fn resolve_case_insensitive_subdir(base: &Path, rel: &str) -> PathBuf {
    let direct = base.join(rel);
    if direct.exists() {
        return direct;
    }
    let mut current = base.to_path_buf();
    for part in rel.split('/').filter(|s| !s.is_empty()) {
        let next = current.join(part);
        if next.exists() {
            current = next;
            continue;
        }
        let found = fs::read_dir(&current)
            .ok()
            .and_then(|iter| {
                iter.filter_map(|e| e.ok()).find(|entry| {
                    entry
                        .file_name()
                        .to_str()
                        .map(|n| n.eq_ignore_ascii_case(part))
                        .unwrap_or(false)
                })
            })
            .map(|e| e.path());
        if let Some(matched) = found {
            current = matched;
        } else {
            return direct;
        }
    }
    current
}

fn walk_pet_anim_dirs(root: &Path, current: &Path, out: &mut Vec<ScannedAnimDir>) {
    let Ok(entries) = fs::read_dir(current) else {
        return;
    };

    let mut subdirs: Vec<PathBuf> = Vec::new();
    let mut png_files: Vec<String> = Vec::new();
    let mut info_lps: Option<String> = None;

    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            subdirs.push(path);
        } else if path.is_file() {
            if let Some(name) = path.file_name().and_then(|s| s.to_str()) {
                if name.eq_ignore_ascii_case("info.lps") {
                    info_lps = fs::read_to_string(&path).ok();
                } else if name.to_ascii_lowercase().ends_with(".png") {
                    png_files.push(name.to_string());
                }
            }
        }
    }

    subdirs.sort();
    png_files.sort_by(|a, b| natural_cmp(a, b));

    if info_lps.is_some() || !png_files.is_empty() {
        let rel = current
            .strip_prefix(root)
            .unwrap_or(Path::new(""))
            .to_string_lossy()
            .replace('\\', "/");
        out.push(ScannedAnimDir {
            rel_path: rel,
            abs_path: current.to_string_lossy().to_string(),
            info_lps: info_lps.clone(),
            png_files,
        });
    }

    // In VPet PetLoader.cs: if info.lps is present in a dir, it handles children explicitly,
    // otherwise recurse into subdirectories. We still recurse so custom info.lps `path#...` subdirs are indexed too.
    for sub in subdirs {
        walk_pet_anim_dirs(root, &sub, out);
    }
}

fn natural_cmp(a: &str, b: &str) -> std::cmp::Ordering {
    let mut ca = a.chars().peekable();
    let mut cb = b.chars().peekable();
    while let (Some(&xa), Some(&xb)) = (ca.peek(), cb.peek()) {
        if xa.is_ascii_digit() && xb.is_ascii_digit() {
            let mut na = 0u64;
            let mut lena = 0usize;
            while let Some(&d) = ca.peek() {
                if d.is_ascii_digit() {
                    na = na.saturating_mul(10).saturating_add((d as u8 - b'0') as u64);
                    lena += 1;
                    ca.next();
                } else {
                    break;
                }
            }
            let mut nb = 0u64;
            let mut lenb = 0usize;
            while let Some(&d) = cb.peek() {
                if d.is_ascii_digit() {
                    nb = nb.saturating_mul(10).saturating_add((d as u8 - b'0') as u64);
                    lenb += 1;
                    cb.next();
                } else {
                    break;
                }
            }
            match na.cmp(&nb) {
                std::cmp::Ordering::Equal => match lena.cmp(&lenb) {
                    std::cmp::Ordering::Equal => continue,
                    other => return other,
                },
                other => return other,
            }
        } else {
            let la = xa.to_ascii_lowercase();
            let lb = xb.to_ascii_lowercase();
            match la.cmp(&lb) {
                std::cmp::Ordering::Equal => {
                    ca.next();
                    cb.next();
                }
                other => return other,
            }
        }
    }
    ca.count().cmp(&cb.count())
}
