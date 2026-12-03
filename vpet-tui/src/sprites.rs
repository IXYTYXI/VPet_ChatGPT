use png::{ColorType, Transformations};
use std::fs::{self, File};
use std::io::{BufReader, Cursor};
use std::path::{Path, PathBuf};

const EMBEDDED_ATLAS_PNG: &[u8] = include_bytes!("../assets/loris_mini.png");
const MINI_CELL_W: usize = 48;
const MINI_CELL_H: usize = 52;
const ATLAS_COLS: usize = 8;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PetAnimState {
    Idle = 0,
    WalkRight = 1,
    WalkLeft = 2,
    Waving = 3,
    HappyJump = 4,
    SadFailed = 5,
    ShyWaiting = 6,
    Thinking = 7,
    SeriousReview = 8,
}

impl PetAnimState {
    pub fn frame_count(self) -> usize {
        match self {
            PetAnimState::Idle => 6,
            PetAnimState::WalkRight => 8,
            PetAnimState::WalkLeft => 8,
            PetAnimState::Waving => 4,
            PetAnimState::HappyJump => 5,
            PetAnimState::SadFailed => 8,
            PetAnimState::ShyWaiting => 6,
            PetAnimState::Thinking => 6,
            PetAnimState::SeriousReview => 6,
        }
    }

    pub fn label_zh(self) -> &'static str {
        match self {
            PetAnimState::Idle => "待机呼吸",
            PetAnimState::WalkRight => "向右散步",
            PetAnimState::WalkLeft => "向左散步",
            PetAnimState::Waving => "招手问好",
            PetAnimState::HappyJump => "开心雀跃",
            PetAnimState::SadFailed => "委屈抱头",
            PetAnimState::ShyWaiting => "歪头等待",
            PetAnimState::Thinking => "托腮思考",
            PetAnimState::SeriousReview => "认真讲解",
        }
    }
}

#[derive(Clone)]
pub struct RgbaFrame {
    pub width: usize,
    pub height: usize,
    pub data: Vec<u8>,
}

impl RgbaFrame {
    pub fn sample_scaled(&self, dst_w: usize, dst_h: usize) -> RgbaFrame {
        let mut out = vec![0u8; dst_w * dst_h * 4];
        if self.width == 0 || self.height == 0 || dst_w == 0 || dst_h == 0 {
            return RgbaFrame {
                width: dst_w,
                height: dst_h,
                data: out,
            };
        }

        for dy in 0..dst_h {
            let sy0 = (dy * self.height) / dst_h;
            let sy1 = (((dy + 1) * self.height) / dst_h).max(sy0 + 1).min(self.height);
            for dx in 0..dst_w {
                let sx0 = (dx * self.width) / dst_w;
                let sx1 = (((dx + 1) * self.width) / dst_w).max(sx0 + 1).min(self.width);

                let mut pr = 0u64;
                let mut pg = 0u64;
                let mut pb = 0u64;
                let mut sa = 0u64;
                let mut cnt = 0u64;

                for sy in sy0..sy1 {
                    for sx in sx0..sx1 {
                        let i = (sy * self.width + sx) * 4;
                        let a = self.data[i + 3] as u64;
                        pr += (self.data[i] as u64) * a;
                        pg += (self.data[i + 1] as u64) * a;
                        pb += (self.data[i + 2] as u64) * a;
                        sa += a;
                        cnt += 1;
                    }
                }

                let di = (dy * dst_w + dx) * 4;
                if cnt > 0 && sa > 0 {
                    let avg_a = (sa / cnt).min(255) as u8;
                    if avg_a >= 28 {
                        out[di] = (pr / sa).min(255) as u8;
                        out[di + 1] = (pg / sa).min(255) as u8;
                        out[di + 2] = (pb / sa).min(255) as u8;
                        out[di + 3] = avg_a;
                    }
                }
            }
        }

        RgbaFrame {
            width: dst_w,
            height: dst_h,
            data: out,
        }
    }
}

pub struct SpriteBank {
    pub pet_name: String,
    pub rows: Vec<Vec<RgbaFrame>>,
}

impl SpriteBank {
    pub fn load_embedded() -> Result<Self, String> {
        let sheet = decode_png_reader(Cursor::new(EMBEDDED_ATLAS_PNG))?;
        let states = [
            PetAnimState::Idle,
            PetAnimState::WalkRight,
            PetAnimState::WalkLeft,
            PetAnimState::Waving,
            PetAnimState::HappyJump,
            PetAnimState::SadFailed,
            PetAnimState::ShyWaiting,
            PetAnimState::Thinking,
            PetAnimState::SeriousReview,
        ];

        let mut rows = Vec::with_capacity(states.len());
        for (r_idx, st) in states.iter().enumerate() {
            let count = st.frame_count();
            let mut row_vec = Vec::with_capacity(count);
            for c_idx in 0..count.min(ATLAS_COLS) {
                row_vec.push(crop_rect(
                    &sheet,
                    c_idx * MINI_CELL_W,
                    r_idx * MINI_CELL_H,
                    MINI_CELL_W,
                    MINI_CELL_H,
                ));
            }
            rows.push(row_vec);
        }

        Ok(Self {
            pet_name: "萝莉斯".to_string(),
            rows,
        })
    }

    pub fn load_from_vpet_dir(pet_dir: &Path) -> Result<Self, String> {
        if !pet_dir.is_dir() {
            return Err(format!("目录不存在: {}", pet_dir.display()));
        }

        let specs: [(&[&str], usize); 9] = [
            (&["Default/Happy/1", "Default/Nomal/1", "Default"], 6),
            (&["MOVE/walk.right/B_Nomal", "MOVE/walk.right"], 8),
            (&["MOVE/walk.left/B_Nomal", "MOVE/walk.left"], 8),
            (&["Say/Self/B_1", "StartUP/Happy_1", "StartUP"], 4),
            (&["Touch_Head/Happy/B", "Say/Shining/B_1", "Touch_Head"], 5),
            (&["Default/PoorCondition/1", "Switch/Down/Nomal"], 8),
            (&["Say/Shy/B", "IDEL/Meow/Happy/1", "IDEL"], 6),
            (&["Think/Nomal/B", "Think/Happy/B", "Think"], 6),
            (&["Say/Serious/B", "Say/Shining/B_2", "Say"], 6),
        ];

        let mut rows = Vec::with_capacity(9);
        for (cands, count) in specs {
            let files = find_seq(pet_dir, cands)?;
            let mut row_frames = Vec::with_capacity(count);
            for i in 0..count {
                let idx = if files.len() >= count {
                    (i * (files.len() - 1)) / (count - 1).max(1)
                } else {
                    i % files.len()
                };
                let full = decode_png_reader(BufReader::new(
                    File::open(&files[idx]).map_err(|e| e.to_string())?,
                ))?;
                let cropped = auto_crop_pet(&full);
                row_frames.push(cropped.sample_scaled(MINI_CELL_W, MINI_CELL_H));
            }
            rows.push(row_frames);
        }

        let name = pet_dir
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("VPetMod")
            .to_string();

        Ok(Self {
            pet_name: name,
            rows,
        })
    }

    pub fn get_frame(&self, state: PetAnimState, tick: usize) -> &RgbaFrame {
        let r = state as usize;
        let row = &self.rows[r];
        &row[tick % row.len()]
    }
}

fn decode_png_reader<R: std::io::BufRead + std::io::Seek>(reader: R) -> Result<RgbaFrame, String> {
    let mut decoder = png::Decoder::new(reader);
    decoder.set_transformations(Transformations::EXPAND | Transformations::STRIP_16);
    let mut info_reader = decoder.read_info().map_err(|e| e.to_string())?;
    let mut buf = vec![0u8; info_reader.output_buffer_size().unwrap_or(0)];
    let info = info_reader.next_frame(&mut buf).map_err(|e| e.to_string())?;
    let raw = &buf[..info.buffer_size()];
    let w = info.width as usize;
    let h = info.height as usize;

    let rgba = match info.color_type {
        ColorType::Rgba => raw.to_vec(),
        ColorType::Rgb => {
            let mut v = Vec::with_capacity(w * h * 4);
            for c in raw.chunks_exact(3) {
                v.extend_from_slice(&[c[0], c[1], c[2], 255]);
            }
            v
        }
        _ => return Err("Unsupported PNG color format".to_string()),
    };

    Ok(RgbaFrame {
        width: w,
        height: h,
        data: rgba,
    })
}

fn crop_rect(src: &RgbaFrame, x: usize, y: usize, w: usize, h: usize) -> RgbaFrame {
    let mut out = vec![0u8; w * h * 4];
    for row in 0..h {
        if y + row >= src.height {
            break;
        }
        for col in 0..w {
            if x + col >= src.width {
                break;
            }
            let si = ((y + row) * src.width + (x + col)) * 4;
            let di = (row * w + col) * 4;
            out[di..di + 4].copy_from_slice(&src.data[si..si + 4]);
        }
    }
    RgbaFrame {
        width: w,
        height: h,
        data: out,
    }
}

fn auto_crop_pet(src: &RgbaFrame) -> RgbaFrame {
    let mut min_x = src.width;
    let mut min_y = src.height;
    let mut max_x = 0usize;
    let mut max_y = 0usize;
    for y in 0..src.height {
        for x in 0..src.width {
            if src.data[(y * src.width + x) * 4 + 3] > 12 {
                min_x = min_x.min(x);
                min_y = min_y.min(y);
                max_x = max_x.max(x + 1);
                max_y = max_y.max(y + 1);
            }
        }
    }
    if min_x >= max_x || min_y >= max_y {
        return src.clone();
    }
    crop_rect(src, min_x, min_y, max_x - min_x, max_y - min_y)
}

fn find_seq(root: &Path, cands: &[&str]) -> Result<Vec<PathBuf>, String> {
    for rel in cands {
        let mut cur = root.to_path_buf();
        let mut ok = true;
        for part in rel.split('/') {
            let direct = cur.join(part);
            if direct.exists() {
                cur = direct;
            } else if let Some(found) = fs::read_dir(&cur).ok().and_then(|it| {
                it.flatten()
                    .find(|e| e.file_name().to_string_lossy().eq_ignore_ascii_case(part))
            }) {
                cur = found.path();
            } else {
                ok = false;
                break;
            }
        }
        if ok && cur.is_dir() {
            let mut best = Vec::new();
            best_leaf(&cur, &mut best);
            if !best.is_empty() {
                return Ok(best);
            }
        }
    }
    let mut any = Vec::new();
    best_leaf(root, &mut any);
    if !any.is_empty() {
        Ok(any)
    } else {
        Err("未找到 PNG 序列帧".to_string())
    }
}

fn best_leaf(dir: &Path, best: &mut Vec<PathBuf>) {
    if let Ok(rd) = fs::read_dir(dir) {
        let mut pngs = Vec::new();
        let mut subs = Vec::new();
        for e in rd.flatten() {
            let p = e.path();
            if p.is_dir() {
                subs.push(p);
            } else if p
                .extension()
                .and_then(|s| s.to_str())
                .map(|s| s.eq_ignore_ascii_case("png"))
                .unwrap_or(false)
            {
                pngs.push(p);
            }
        }
        pngs.sort();
        subs.sort();
        if pngs.len() > best.len() {
            *best = pngs;
        }
        for s in subs {
            best_leaf(&s, best);
        }
    }
}
