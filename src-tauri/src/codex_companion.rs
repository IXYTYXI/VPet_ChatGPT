use png::{BitDepth, ColorType, Encoder, Transformations};
use serde::Serialize;
use std::fs::{self, File};
use std::io::{BufReader, BufWriter};
use std::path::{Path, PathBuf};

const CELL_W: usize = 192;
const CELL_H: usize = 208;
const COLS: usize = 8;
const ROWS: usize = 9;
const ATLAS_W: usize = CELL_W * COLS; // 1536
const ATLAS_H: usize = CELL_H * ROWS; // 1872

struct RowSpec {
    _state: &'static str,
    frames: usize,
    candidates: &'static [&'static str],
}

const MOBILE_ROW_SPECS: &[RowSpec] = &[
    // 0..3: 4 Mood Defaults
    RowSpec { _state: "default-happy", frames: 6, candidates: &["Default/Happy/1", "Default"] },
    RowSpec { _state: "default-nomal", frames: 6, candidates: &["Default/Nomal/1", "Default/Normal/1", "Default"] },
    RowSpec { _state: "default-poor", frames: 8, candidates: &["Default/PoorCondition/1", "Default"] },
    RowSpec { _state: "default-ill", frames: 6, candidates: &["Default/Ill/1", "Default/PoorCondition/1"] },
    // 4..9: Startup, Touch, Pinch, Raise
    RowSpec { _state: "startup", frames: 8, candidates: &["StartUP/Happy_1", "StartUP/Happy", "StartUP/Nomal"] },
    RowSpec { _state: "touch-head", frames: 8, candidates: &["Touch_Head/Happy/B", "Touch_Head/B_Nomal"] },
    RowSpec { _state: "touch-body-turn", frames: 8, candidates: &["Touch_Body/Happy_Turn/B", "Touch_Body/B_Happy/tb1", "Touch_Body"] },
    RowSpec { _state: "pinch", frames: 6, candidates: &["Pinch/Happy/B", "Pinch/Nomal/B"] },
    RowSpec { _state: "raised-dynamic", frames: 8, candidates: &["Raise/Raised_Dynamic/Happy", "Raise/Raised_Dynamic/Nomal"] },
    RowSpec { _state: "raised-static", frames: 6, candidates: &["Raise/Raised_Static/B_Happy", "Raise/Raised_Static/B_Nomal"] },
    // 10..23: Rich Interactive Actions & States
    RowSpec { _state: "dance-music", frames: 8, candidates: &["Music/B/Happy/3", "Music/Single/Happy", "Music/B/Nomal"] },
    RowSpec { _state: "meow", frames: 8, candidates: &["IDEL/Meow/Happy/1", "IDEL/Meow/Nomal"] },
    RowSpec { _state: "yawning", frames: 8, candidates: &["IDEL/yawning/Nomal", "IDEL/yawning/Happy"] },
    RowSpec { _state: "sleep", frames: 6, candidates: &["Sleep/B_Happy", "Sleep/B_Nomal"] },
    RowSpec { _state: "bubbles", frames: 8, candidates: &["IDEL/Bubbles/B"] },
    RowSpec { _state: "tennis", frames: 8, candidates: &["IDEL/Tennis/Happy/B", "IDEL/Tennis/Nomal"] },
    RowSpec { _state: "love520", frames: 8, candidates: &["IDEL/happy_like520"] },
    RowSpec { _state: "squat", frames: 8, candidates: &["IDEL/Squat/B_Nomal/1", "IDEL/Squat/B_Nomal"] },
    RowSpec { _state: "amusement", frames: 8, candidates: &["IDEL/amusement_B"] },
    RowSpec { _state: "boring", frames: 8, candidates: &["IDEL/Boring/B_Nomal"] },
    RowSpec { _state: "meowlook", frames: 8, candidates: &["IDEL/meowlook/Happy", "IDEL/aside/Happy/B"] },
    RowSpec { _state: "sit-stateone", frames: 8, candidates: &["State/StateONE/B_Happy/1", "State/StateONE/B_Nomal"] },
    RowSpec { _state: "hungry", frames: 8, candidates: &["Switch/Hunger/Nomal", "Switch/Hunger/Happy"] },
    RowSpec { _state: "thirsty", frames: 8, candidates: &["Switch/Thirsty/Nomal"] },
    // 24..28: Move (Walk, Crawl, Climb)
    RowSpec { _state: "walk-right", frames: 8, candidates: &["MOVE/walk.right.faster/B_Happy", "MOVE/walk.right/B_Nomal"] },
    RowSpec { _state: "walk-left", frames: 8, candidates: &["MOVE/walk.left.faster/B_Happy", "MOVE/walk.left/B_Nomal"] },
    RowSpec { _state: "crawl-right", frames: 8, candidates: &["MOVE/crawl.right/B_Happy", "MOVE/crawl.right/B_Nomal"] },
    RowSpec { _state: "crawl-left", frames: 8, candidates: &["MOVE/crawl.left/B_Happy", "MOVE/crawl.left/B_Nomal"] },
    RowSpec { _state: "climb", frames: 4, candidates: &["MOVE/climb.left/B_Happy", "MOVE/fall.right/B_Happy"] },
    // 29..33: Think & 4 Say Styles
    RowSpec { _state: "think", frames: 6, candidates: &["Think/Happy/B", "Think/Nomal/B"] },
    RowSpec { _state: "say-self", frames: 6, candidates: &["Say/Self/B_1", "Say"] },
    RowSpec { _state: "say-shining", frames: 6, candidates: &["Say/Shining/B_1", "Say"] },
    RowSpec { _state: "say-shy", frames: 5, candidates: &["Say/Shy/B", "Say"] },
    RowSpec { _state: "say-serious", frames: 4, candidates: &["Say/Serious/B", "Say"] },
];

const ROW_SPECS: [RowSpec; ROWS] = [
    RowSpec {
        _state: "idle",
        frames: 6,
        candidates: &["Default/Happy/1", "Default/Nomal/1", "Default/Normal/1", "Default"],
    },
    RowSpec {
        _state: "running-right",
        frames: 8,
        candidates: &[
            "MOVE/walk.right.faster/B_Happy",
            "MOVE/walk.right/B_Nomal",
            "MOVE/walk.right",
            "Default/Happy/2",
        ],
    },
    RowSpec {
        _state: "running-left",
        frames: 8,
        candidates: &[
            "MOVE/walk.left.faster/B_Happy",
            "MOVE/walk.left/B_Nomal",
            "MOVE/walk.left",
            "Default/Happy/3",
        ],
    },
    RowSpec {
        _state: "waving",
        frames: 4,
        candidates: &[
            "Say/Self/B_1",
            "StartUP/Happy_1",
            "StartUP/Happy",
            "StartUP/Nomal",
            "Say",
        ],
    },
    RowSpec {
        _state: "jumping",
        frames: 5,
        candidates: &[
            "Touch_Head/Happy/B",
            "Say/Shining/B_1",
            "Music/Single/Happy",
            "Touch_Head/B_Nomal",
            "Touch_Head",
        ],
    },
    RowSpec {
        _state: "failed",
        frames: 8,
        candidates: &[
            "Default/PoorCondition/1",
            "Switch/Down/Nomal",
            "Default/Ill/1",
            "IDEL/Boring/B_Nomal",
        ],
    },
    RowSpec {
        _state: "waiting",
        frames: 6,
        candidates: &[
            "Say/Shy/B",
            "IDEL/Meow/Happy/1",
            "IDEL/aside/Happy/B",
            "Touch_Body",
        ],
    },
    RowSpec {
        _state: "running",
        frames: 6,
        candidates: &["Think/Nomal/B", "Think/Happy/B", "Think", "State/StateONE/B_Nomal"],
    },
    RowSpec {
        _state: "review",
        frames: 6,
        candidates: &["Say/Serious/B", "Say/Shining/B_2", "State/StateONE/B_Happy", "Say"],
    },
];

struct RgbaImage {
    width: usize,
    height: usize,
    data: Vec<u8>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportCompanionResult {
    pub pet_id: String,
    pub target_dir: String,
    pub spritesheet_path: String,
    pub size_kb: usize,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct CodexPetManifest<'a> {
    id: &'a str,
    display_name: &'a str,
    description: &'a str,
    sprite_version_number: u32,
    spritesheet_path: &'a str,
}

pub fn codex_pets_root() -> PathBuf {
    if let Ok(custom) = std::env::var("CODEX_HOME") {
        let trimmed = custom.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed).join("pets");
        }
    }
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    let base_home = dirs::home_dir().unwrap_or_else(|| PathBuf::from("."));
    #[cfg(any(target_os = "android", target_os = "ios"))]
    let base_home = std::env::var_os("HOME")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("."));

    base_home.join(".codex").join("pets")
}

pub fn export_vpet_to_codex_dir(
    pet_root: &Path,
    target_dir: &Path,
    pet_id: &str,
    display_name: &str,
    description: &str,
) -> Result<ExportCompanionResult, String> {
    if !pet_root.is_dir() {
        return Err(format!("角色动画目录不存在: {}", pet_root.display()));
    }

    let mut row_frames: Vec<Vec<PathBuf>> = Vec::with_capacity(ROWS);
    let mut all_paths: Vec<PathBuf> = Vec::new();

    for spec in &ROW_SPECS {
        let seq = find_png_sequence(pet_root, spec.candidates)?;
        let sampled = sample_frames(&seq, spec.frames);
        all_paths.extend(sampled.iter().cloned());
        row_frames.push(sampled);
    }

    // Decode unique frames & compute union bounding box for rock-steady framing
    let mut min_x = usize::MAX;
    let mut min_y = usize::MAX;
    let mut max_x = 0usize;
    let mut max_y = 0usize;

    for p in &all_paths {
        let img = decode_png_rgba(p)?;
        if let Some((x0, y0, x1, y1)) = alpha_bbox(&img) {
            min_x = min_x.min(x0);
            min_y = min_y.min(y0);
            max_x = max_x.max(x1);
            max_y = max_y.max(y1);
        }
    }

    let union_bbox = if min_x < max_x && min_y < max_y {
        (min_x, min_y, max_x, max_y)
    } else {
        (0, 0, 500, 500)
    };

    let mut atlas = vec![0u8; ATLAS_W * ATLAS_H * 4];

    for (row_idx, frames) in row_frames.iter().enumerate() {
        for (col_idx, frame_path) in frames.iter().enumerate() {
            let src = decode_png_rgba(frame_path)?;
            let cell = render_cell_premultiplied(&src, union_bbox);
            blit_cell(&mut atlas, col_idx * CELL_W, row_idx * CELL_H, &cell);
        }
    }

    fs::create_dir_all(target_dir)
        .map_err(|e| format!("无法创建智能伙伴目录 {}: {e}", target_dir.display()))?;

    let sprite_name = "spritesheet.png";
    let sprite_path = target_dir.join(sprite_name);
    write_png_rgba(&sprite_path, ATLAS_W as u32, ATLAS_H as u32, &atlas)?;

    let manifest = CodexPetManifest {
        id: pet_id,
        display_name,
        description,
        sprite_version_number: 1,
        spritesheet_path: sprite_name,
    };
    let manifest_json = serde_json::to_string_pretty(&manifest)
        .map_err(|e| format!("序列化 pet.json 失败: {e}"))?;
    fs::write(target_dir.join("pet.json"), format!("{manifest_json}\n"))
        .map_err(|e| format!("写入 pet.json 失败: {e}"))?;

    let size_kb = (fs::metadata(&sprite_path).map(|m| m.len()).unwrap_or(0) / 1024) as usize;

    Ok(ExportCompanionResult {
        pet_id: pet_id.to_string(),
        target_dir: target_dir.to_string_lossy().to_string(),
        spritesheet_path: sprite_path.to_string_lossy().to_string(),
        size_kb,
    })
}

#[allow(dead_code)]
pub fn export_mobile_atlas_dir(
    pet_root: &Path,
    target_dir: &Path,
) -> Result<ExportCompanionResult, String> {
    if !pet_root.is_dir() {
        return Err(format!("角色动画目录不存在: {}", pet_root.display()));
    }

    let num_rows = MOBILE_ROW_SPECS.len();
    let atlas_h = CELL_H * num_rows;
    let mut row_frames: Vec<Vec<PathBuf>> = Vec::with_capacity(num_rows);
    let mut row_bboxes: Vec<(usize, usize, usize, usize)> = Vec::with_capacity(num_rows);

    let mut base_min_x = usize::MAX;
    let mut base_min_y = usize::MAX;
    let mut base_max_x = 0usize;
    let mut base_max_y = 0usize;

    for (idx, spec) in MOBILE_ROW_SPECS.iter().enumerate() {
        let seq = find_png_sequence(pet_root, spec.candidates)?;
        let sampled = sample_frames(&seq, spec.frames);

        let mut r_min_x = usize::MAX;
        let mut r_min_y = usize::MAX;
        let mut r_max_x = 0usize;
        let mut r_max_y = 0usize;

        for p in &sampled {
            let img = decode_png_rgba(p)?;
            if let Some((x0, y0, x1, y1)) = alpha_bbox(&img) {
                r_min_x = r_min_x.min(x0);
                r_min_y = r_min_y.min(y0);
                r_max_x = r_max_x.max(x1);
                r_max_y = r_max_y.max(y1);
                if idx <= 7 {
                    base_min_x = base_min_x.min(x0);
                    base_min_y = base_min_y.min(y0);
                    base_max_x = base_max_x.max(x1);
                    base_max_y = base_max_y.max(y1);
                }
            }
        }

        let r_box = if r_min_x < r_max_x && r_min_y < r_max_y {
            (r_min_x, r_min_y, r_max_x, r_max_y)
        } else {
            (0, 0, 500, 500)
        };
        row_bboxes.push(r_box);
        row_frames.push(sampled);
    }

    let standing_bbox = if base_min_x < base_max_x && base_min_y < base_max_y {
        (base_min_x, base_min_y, base_max_x, base_max_y)
    } else {
        (0, 0, 500, 500)
    };

    let mut atlas = vec![0u8; ATLAS_W * atlas_h * 4];

    for (row_idx, frames) in row_frames.iter().enumerate() {
        let rb = row_bboxes[row_idx];
        let eff_bbox = (
            standing_bbox.0.min(rb.0),
            standing_bbox.1.min(rb.1),
            standing_bbox.2.max(rb.2),
            standing_bbox.3.max(rb.3),
        );
        for (col_idx, frame_path) in frames.iter().enumerate() {
            let src = decode_png_rgba(frame_path)?;
            let cell = render_cell_premultiplied(&src, eff_bbox);
            blit_cell(&mut atlas, col_idx * CELL_W, row_idx * CELL_H, &cell);
        }
    }

    fs::create_dir_all(target_dir)
        .map_err(|e| format!("无法创建移动端图集目录 {}: {e}", target_dir.display()))?;

    let sprite_path = target_dir.join("spritesheet.png");
    write_png_rgba(&sprite_path, ATLAS_W as u32, atlas_h as u32, &atlas)?;

    let meta_json = serde_json::json!({
        "id": "vpet-loris-mobile-hd",
        "displayName": "萝莉斯 (VPet 口袋全动作版)",
        "rows": num_rows,
        "cols": COLS,
        "cellWidth": CELL_W,
        "cellHeight": CELL_H,
        "spritesheetPath": "spritesheet.png"
    });
    fs::write(
        target_dir.join("pet.json"),
        format!("{}\n", serde_json::to_string_pretty(&meta_json).unwrap_or_default()),
    )
    .map_err(|e| format!("写入 pet.json 失败: {e}"))?;

    let size_kb = (fs::metadata(&sprite_path).map(|m| m.len()).unwrap_or(0) / 1024) as usize;
    Ok(ExportCompanionResult {
        pet_id: "vpet-loris-mobile-hd".to_string(),
        target_dir: target_dir.to_string_lossy().to_string(),
        spritesheet_path: sprite_path.to_string_lossy().to_string(),
        size_kb,
    })
}

fn decode_png_rgba(path: &Path) -> Result<RgbaImage, String> {
    let file = File::open(path).map_err(|e| format!("打开图片失败 {}: {e}", path.display()))?;
    let mut decoder = png::Decoder::new(BufReader::new(file));
    decoder.set_transformations(Transformations::EXPAND | Transformations::STRIP_16);
    let mut reader = decoder
        .read_info()
        .map_err(|e| format!("解析 PNG 头失败 {}: {e}", path.display()))?;

    let buf_size = reader.output_buffer_size().unwrap_or(0);
    let mut buf = vec![0u8; buf_size];
    let info = reader
        .next_frame(&mut buf)
        .map_err(|e| format!("解码 PNG 帧失败 {}: {e}", path.display()))?;
    let bytes = &buf[..info.buffer_size()];
    let w = info.width as usize;
    let h = info.height as usize;

    let rgba = match info.color_type {
        ColorType::Rgba => bytes.to_vec(),
        ColorType::Rgb => {
            let mut out = Vec::with_capacity(w * h * 4);
            for chunk in bytes.chunks_exact(3) {
                out.extend_from_slice(&[chunk[0], chunk[1], chunk[2], 255]);
            }
            out
        }
        ColorType::GrayscaleAlpha => {
            let mut out = Vec::with_capacity(w * h * 4);
            for chunk in bytes.chunks_exact(2) {
                out.extend_from_slice(&[chunk[0], chunk[0], chunk[0], chunk[1]]);
            }
            out
        }
        ColorType::Grayscale => {
            let mut out = Vec::with_capacity(w * h * 4);
            for &g in bytes {
                out.extend_from_slice(&[g, g, g, 255]);
            }
            out
        }
        ColorType::Indexed => {
            return Err(format!("不支持的索引颜色格式: {}", path.display()));
        }
    };

    Ok(RgbaImage {
        width: w,
        height: h,
        data: rgba,
    })
}

fn write_png_rgba(path: &Path, width: u32, height: u32, data: &[u8]) -> Result<(), String> {
    let file = File::create(path).map_err(|e| format!("创建 PNG 失败 {}: {e}", path.display()))?;
    let w = BufWriter::new(file);
    let mut encoder = Encoder::new(w, width, height);
    encoder.set_color(ColorType::Rgba);
    encoder.set_depth(BitDepth::Eight);
    encoder.set_compression(png::Compression::High);
    let mut writer = encoder
        .write_header()
        .map_err(|e| format!("写入 PNG 头失败: {e}"))?;
    writer
        .write_image_data(data)
        .map_err(|e| format!("写入 PNG 数据失败: {e}"))
}

fn alpha_bbox(img: &RgbaImage) -> Option<(usize, usize, usize, usize)> {
    let mut min_x = usize::MAX;
    let mut min_y = usize::MAX;
    let mut max_x = 0usize;
    let mut max_y = 0usize;
    let mut any = false;

    for y in 0..img.height {
        for x in 0..img.width {
            let a = img.data[(y * img.width + x) * 4 + 3];
            if a > 8 {
                any = true;
                min_x = min_x.min(x);
                min_y = min_y.min(y);
                max_x = max_x.max(x + 1);
                max_y = max_y.max(y + 1);
            }
        }
    }
    if any {
        Some((min_x, min_y, max_x, max_y))
    } else {
        None
    }
}

fn render_cell_premultiplied(src: &RgbaImage, bbox: (usize, usize, usize, usize)) -> Vec<u8> {
    let (bx0, by0, bx1, by1) = bbox;
    let x0 = bx0.min(src.width.saturating_sub(1));
    let y0 = by0.min(src.height.saturating_sub(1));
    let x1 = bx1.min(src.width).max(x0 + 1);
    let y1 = by1.min(src.height).max(y0 + 1);

    let bw = (x1 - x0) as f64;
    let bh = (y1 - y0) as f64;

    let pad_x = 8.0;
    let pad_top = 8.0;
    let pad_bottom = 6.0;
    let avail_w = (CELL_W as f64) - pad_x * 2.0;
    let avail_h = (CELL_H as f64) - pad_top - pad_bottom;
    let scale = (avail_w / bw).min(avail_h / bh);

    let dst_w = ((bw * scale).round() as usize).clamp(1, CELL_W);
    let dst_h = ((bh * scale).round() as usize).clamp(1, CELL_H);
    let offset_x = (CELL_W - dst_w) / 2;
    let offset_y = CELL_H.saturating_sub(pad_bottom as usize).saturating_sub(dst_h);

    let mut cell = vec![0u8; CELL_W * CELL_H * 4];
    let inv_scale_x = bw / (dst_w as f64);
    let inv_scale_y = bh / (dst_h as f64);

    // Box-area premultiplied alpha supersampling to preserve crisp anime line-art without dark fringes
    for dy in 0..dst_h {
        let sy0 = (y0 as f64) + (dy as f64) * inv_scale_y;
        let sy1 = (y0 as f64) + ((dy + 1) as f64) * inv_scale_y;
        let iy0 = (sy0.floor() as usize).min(src.height - 1);
        let iy1 = (sy1.ceil() as usize).min(src.height);

        for dx in 0..dst_w {
            let sx0 = (x0 as f64) + (dx as f64) * inv_scale_x;
            let sx1 = (x0 as f64) + ((dx + 1) as f64) * inv_scale_x;
            let ix0 = (sx0.floor() as usize).min(src.width - 1);
            let ix1 = (sx1.ceil() as usize).min(src.width);

            let mut sum_pr = 0.0_f64;
            let mut sum_pg = 0.0_f64;
            let mut sum_pb = 0.0_f64;
            let mut sum_a = 0.0_f64;
            let mut weight_total = 0.0_f64;

            for sy in iy0..iy1.max(iy0 + 1) {
                let wy = ((sy + 1) as f64).min(sy1) - (sy as f64).max(sy0);
                let wy = wy.max(0.05);
                for sx in ix0..ix1.max(ix0 + 1) {
                    let wx = ((sx + 1) as f64).min(sx1) - (sx as f64).max(sx0);
                    let w = wy * wx.max(0.05);
                    let idx = (sy * src.width + sx) * 4;
                    let r = src.data[idx] as f64;
                    let g = src.data[idx + 1] as f64;
                    let b = src.data[idx + 2] as f64;
                    let a = (src.data[idx + 3] as f64) / 255.0;

                    sum_pr += r * a * w;
                    sum_pg += g * a * w;
                    sum_pb += b * a * w;
                    sum_a += a * w;
                    weight_total += w;
                }
            }

            if weight_total > 0.0 {
                let out_a = (sum_a / weight_total).clamp(0.0, 1.0);
                let a_u8 = (out_a * 255.0).round() as u8;
                let dst_idx = ((offset_y + dy) * CELL_W + (offset_x + dx)) * 4;
                // Strictly zero RGB when alpha < 4 (zero residue requirement)
                if a_u8 >= 4 && sum_a > 1e-5 {
                    cell[dst_idx] = (sum_pr / sum_a).round().clamp(0.0, 255.0) as u8;
                    cell[dst_idx + 1] = (sum_pg / sum_a).round().clamp(0.0, 255.0) as u8;
                    cell[dst_idx + 2] = (sum_pb / sum_a).round().clamp(0.0, 255.0) as u8;
                    cell[dst_idx + 3] = a_u8;
                }
            }
        }
    }

    cell
}

fn blit_cell(atlas: &mut [u8], dst_x: usize, dst_y: usize, cell: &[u8]) {
    for y in 0..CELL_H {
        let src_off = y * CELL_W * 4;
        let dst_off = ((dst_y + y) * ATLAS_W + dst_x) * 4;
        atlas[dst_off..dst_off + CELL_W * 4].copy_from_slice(&cell[src_off..src_off + CELL_W * 4]);
    }
}

fn find_png_sequence(pet_root: &Path, candidates: &[&str]) -> Result<Vec<PathBuf>, String> {
    for rel in candidates {
        if let Some(dir) = resolve_ci(pet_root, rel) {
            if dir.is_dir() {
                let direct = list_pngs(&dir);
                if direct.len() >= 2 {
                    return Ok(direct);
                }
                let mut best: Vec<PathBuf> = Vec::new();
                collect_best_png_leaf(&dir, &mut best);
                if !best.is_empty() {
                    return Ok(best);
                }
            }
        }
    }

    let mut fallback: Vec<PathBuf> = Vec::new();
    collect_best_png_leaf(pet_root, &mut fallback);
    if !fallback.is_empty() {
        return Ok(fallback);
    }
    Err(format!("在 {} 中未找到可用的 PNG 动画序列帧", pet_root.display()))
}

fn collect_best_png_leaf(dir: &Path, best: &mut Vec<PathBuf>) {
    let pngs = list_pngs(dir);
    if pngs.len() > best.len() {
        *best = pngs;
    }
    if let Ok(entries) = fs::read_dir(dir) {
        let mut subs: Vec<PathBuf> = entries
            .flatten()
            .map(|e| e.path())
            .filter(|p| p.is_dir())
            .collect();
        subs.sort();
        for sub in subs {
            collect_best_png_leaf(&sub, best);
        }
    }
}

fn list_pngs(dir: &Path) -> Vec<PathBuf> {
    let Ok(entries) = fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut files: Vec<PathBuf> = entries
        .flatten()
        .map(|e| e.path())
        .filter(|p| {
            p.is_file()
                && p.extension()
                    .and_then(|s| s.to_str())
                    .map(|ext| ext.eq_ignore_ascii_case("png"))
                    .unwrap_or(false)
        })
        .collect();
    files.sort();
    files
}

fn resolve_ci(root: &Path, rel: &str) -> Option<PathBuf> {
    let mut cur = root.to_path_buf();
    for part in rel.split('/').filter(|s| !s.is_empty()) {
        let next = cur.join(part);
        if next.exists() {
            cur = next;
            continue;
        }
        let found = fs::read_dir(&cur).ok()?.flatten().find(|e| {
            e.file_name()
                .to_str()
                .map(|n| n.eq_ignore_ascii_case(part))
                .unwrap_or(false)
        })?;
        cur = found.path();
    }
    Some(cur)
}

fn sample_frames(files: &[PathBuf], count: usize) -> Vec<PathBuf> {
    if files.len() == 1 {
        return vec![files[0].clone(); count];
    }
    if files.len() >= count {
        return (0..count)
            .map(|i| {
                let idx = ((i * (files.len() - 1)) as f64 / ((count - 1).max(1) as f64)).round()
                    as usize;
                files[idx.min(files.len() - 1)].clone()
            })
            .collect();
    }
    (0..count).map(|i| files[i % files.len()].clone()).collect()
}
