use crate::sprites::{PetAnimState, RgbaFrame};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RenderMode {
    TrueColorPixel,
    DosVga16,
    DosGreenCrt,
    DosAmberCrt,
}

impl RenderMode {
    pub fn next(self) -> Self {
        match self {
            RenderMode::TrueColorPixel => RenderMode::DosVga16,
            RenderMode::DosVga16 => RenderMode::DosGreenCrt,
            RenderMode::DosGreenCrt => RenderMode::DosAmberCrt,
            RenderMode::DosAmberCrt => RenderMode::TrueColorPixel,
        }
    }

    pub fn from_name(s: &str) -> Self {
        match s.trim().to_ascii_lowercase().as_str() {
            "vga" | "dos" | "dos-vga" | "ascii" => RenderMode::DosVga16,
            "green" | "dos-green" | "crt" => RenderMode::DosGreenCrt,
            "amber" | "dos-amber" => RenderMode::DosAmberCrt,
            _ => RenderMode::TrueColorPixel,
        }
    }

    pub fn badge(self) -> &'static str {
        match self {
            RenderMode::TrueColorPixel => "PIXEL 24-bit",
            RenderMode::DosVga16 => "DOS VGA-16",
            RenderMode::DosGreenCrt => "DOS P1-GREEN",
            RenderMode::DosAmberCrt => "DOS P3-AMBER",
        }
    }

    fn border_ansi(self) -> &'static str {
        match self {
            RenderMode::TrueColorPixel => "\x1b[38;2;92;184;255m",
            RenderMode::DosVga16 => "\x1b[96m",
            RenderMode::DosGreenCrt => "\x1b[38;2;51;255;102m",
            RenderMode::DosAmberCrt => "\x1b[38;2;255;176;0m",
        }
    }

    fn text_ansi(self) -> &'static str {
        match self {
            RenderMode::TrueColorPixel => "\x1b[38;2;245;242;235m",
            RenderMode::DosVga16 => "\x1b[97m",
            RenderMode::DosGreenCrt => "\x1b[38;2;110;255;145m",
            RenderMode::DosAmberCrt => "\x1b[38;2;255;198;64m",
        }
    }

    fn dim_ansi(self) -> &'static str {
        match self {
            RenderMode::TrueColorPixel => "\x1b[38;2;155;165;180m",
            RenderMode::DosVga16 => "\x1b[37m",
            RenderMode::DosGreenCrt => "\x1b[38;2;35;165;70m",
            RenderMode::DosAmberCrt => "\x1b[38;2;180;118;0m",
        }
    }
}

pub struct UiSnapshot<'a> {
    pub pet_name: &'a str,
    pub state: PetAnimState,
    pub mode: RenderMode,
    pub backend_label: &'a str,
    pub bubble_text: &'a str,
    pub input_buf: &'a str,
    pub is_busy: bool,
    pub walk_offset_x: usize,
}

const ASCII_RAMP: &[u8] = b" .,:;+*?%S#@";

pub fn render_sprite_lines(frame: &RgbaFrame, mode: RenderMode, sprite_cols: usize) -> Vec<String> {
    let target_w = sprite_cols.clamp(16, 48);
    match mode {
        RenderMode::TrueColorPixel => {
            // Each terminal row encodes 2 vertical pixels via `▀` / `▄`
            let target_px_h = ((target_w * frame.height) / frame.width.max(1)).max(12);
            let even_px_h = if target_px_h % 2 == 0 {
                target_px_h
            } else {
                target_px_h + 1
            };
            let scaled = frame.sample_scaled(target_w, even_px_h);
            let mut lines = Vec::with_capacity(even_px_h / 2);

            for y in (0..even_px_h).step_by(2) {
                let mut line = String::with_capacity(target_w * 24);
                for x in 0..target_w {
                    let ti = (y * target_w + x) * 4;
                    let bi = ((y + 1) * target_w + x) * 4;
                    let ta = scaled.data[ti + 3];
                    let ba = scaled.data[bi + 3];

                    match (ta >= 64, ba >= 64) {
                        (false, false) => line.push_str("\x1b[0m "),
                        (true, false) => {
                            line.push_str(&format!(
                                "\x1b[0m\x1b[38;2;{};{};{}m▀",
                                scaled.data[ti],
                                scaled.data[ti + 1],
                                scaled.data[ti + 2]
                            ));
                        }
                        (false, true) => {
                            line.push_str(&format!(
                                "\x1b[0m\x1b[38;2;{};{};{}m▄",
                                scaled.data[bi],
                                scaled.data[bi + 1],
                                scaled.data[bi + 2]
                            ));
                        }
                        (true, true) => {
                            line.push_str(&format!(
                                "\x1b[38;2;{};{};{}m\x1b[48;2;{};{};{}m▀",
                                scaled.data[ti],
                                scaled.data[ti + 1],
                                scaled.data[ti + 2],
                                scaled.data[bi],
                                scaled.data[bi + 1],
                                scaled.data[bi + 2]
                            ));
                        }
                    }
                }
                line.push_str("\x1b[0m");
                lines.push(line);
            }
            lines
        }
        RenderMode::DosVga16 | RenderMode::DosGreenCrt | RenderMode::DosAmberCrt => {
            // Terminal char cells have ~1:2 aspect ratio
            let char_rows = ((target_w * frame.height) / (frame.width.max(1) * 2)).max(10);
            let scaled = frame.sample_scaled(target_w, char_rows);
            let mut lines = Vec::with_capacity(char_rows);

            for y in 0..char_rows {
                let mut line = String::with_capacity(target_w * 16);
                for x in 0..target_w {
                    let i = (y * target_w + x) * 4;
                    let r = scaled.data[i];
                    let g = scaled.data[i + 1];
                    let b = scaled.data[i + 2];
                    let a = scaled.data[i + 3];

                    if a < 56 {
                        line.push_str("\x1b[0m ");
                        continue;
                    }

                    // Perceived luminance (inverted slightly so dark anime outlines also pop on dark DOS bg!)
                    let lum = (0.299 * r as f32 + 0.587 * g as f32 + 0.114 * b as f32) / 255.0;
                    let ramp_idx = ((lum * 0.82 + 0.18) * ((ASCII_RAMP.len() - 1) as f32))
                        .round() as usize;
                    let ch = ASCII_RAMP[ramp_idx.min(ASCII_RAMP.len() - 1)] as char;

                    match mode {
                        RenderMode::DosVga16 => {
                            let code = rgb_to_ansi16_fg(r, g, b);
                            line.push_str(&format!("\x1b[{code}m{ch}"));
                        }
                        RenderMode::DosGreenCrt => {
                            let gv = (70.0 + lum * 185.0).round() as u8;
                            line.push_str(&format!("\x1b[38;2;28;{gv};64m{ch}"));
                        }
                        RenderMode::DosAmberCrt => {
                            let rv = (110.0 + lum * 145.0).round() as u8;
                            let gv = (68.0 + lum * 118.0).round() as u8;
                            line.push_str(&format!("\x1b[38;2;{rv};{gv};0m{ch}"));
                        }
                        RenderMode::TrueColorPixel => unreachable!(),
                    }
                }
                line.push_str("\x1b[0m");
                lines.push(line);
            }
            lines
        }
    }
}

pub fn compose_full_screen(
    term_cols: usize,
    term_rows: usize,
    frame: &RgbaFrame,
    ui: &UiSnapshot<'_>,
    use_cursor_sync: bool,
) -> String {
    let cols = term_cols.max(64);
    let rows = term_rows.max(20);

    let sprite_w = (cols / 3).clamp(24, 36);
    let left_pane_w = sprite_w + 6;
    let right_pane_w = cols.saturating_sub(left_pane_w + 2).max(28);

    let sprite_lines = render_sprite_lines(frame, ui.mode, sprite_w);
    let border_c = ui.mode.border_ansi();
    let text_c = ui.mode.text_ansi();
    let dim_c = ui.mode.dim_ansi();

    // Build right-side DOS / VPet panel lines
    let box_inner = right_pane_w.saturating_sub(4).max(16);
    let mut right_lines: Vec<String> = Vec::new();

    // Header box
    let title = format!(
        " VPet-DOS :: {} [{}] [{}] ",
        ui.pet_name,
        ui.state.label_zh(),
        ui.mode.badge()
    );
    right_lines.push(format!(
        "{border_c}╔{}╗\x1b[0m",
        "═".repeat(right_pane_w.saturating_sub(2))
    ));
    right_lines.push(box_row(&title, right_pane_w, border_c, text_c));
    right_lines.push(box_row(
        &format!("通道: {}", ui.backend_label),
        right_pane_w,
        border_c,
        dim_c,
    ));
    right_lines.push(format!(
        "{border_c}╠{}╣\x1b[0m",
        "═".repeat(right_pane_w.saturating_sub(2))
    ));

    // Speech bubble body
    let bubble_max_rows = rows.saturating_sub(11).clamp(5, 14);
    let status_text = if ui.is_busy {
        "🤔 正在思考中，请稍候..."
    } else {
        ui.bubble_text
    };
    let wrapped_bubble = wrap_cjk(status_text, box_inner);
    for i in 0..bubble_max_rows {
        let content = wrapped_bubble.get(i).map(|s| s.as_str()).unwrap_or("");
        right_lines.push(box_row(content, right_pane_w, border_c, text_c));
    }

    right_lines.push(format!(
        "{border_c}╠{}╣\x1b[0m",
        "═".repeat(right_pane_w.saturating_sub(2))
    ));

    // Shortcuts & slash commands bar
    right_lines.push(box_row(
        "[Tab]切换画风  [/pat]摸头  [/dance]跳舞  [/sleep]睡觉",
        right_pane_w,
        border_c,
        dim_c,
    ));
    right_lines.push(box_row(
        "[/cmd 命令]跑命令并排错    [Esc / Ctrl+C]退出",
        right_pane_w,
        border_c,
        dim_c,
    ));
    right_lines.push(format!(
        "{border_c}╠{}╣\x1b[0m",
        "═".repeat(right_pane_w.saturating_sub(2))
    ));

    // Prompt input line
    let prompt_str = format!("C:\\VPET> {}▌", ui.input_buf);
    let prompt_tail = tail_cjk(&prompt_str, box_inner);
    right_lines.push(box_row(&prompt_tail, right_pane_w, border_c, text_c));
    right_lines.push(format!(
        "{border_c}╚{}╝\x1b[0m",
        "═".repeat(right_pane_w.saturating_sub(2))
    ));

    let total_content_rows = sprite_lines.len().max(right_lines.len());
    let sprite_top_pad = total_content_rows.saturating_sub(sprite_lines.len()) / 2;
    let walk_pad = ui.walk_offset_x.min(5);

    let mut out = String::with_capacity(cols * rows * 8);
    if use_cursor_sync {
        out.push_str("\x1b[?2026h\x1b[H");
    }

    let max_render_rows = if use_cursor_sync {
        rows.saturating_sub(1)
    } else {
        total_content_rows
    };

    for r in 0..max_render_rows {
        if use_cursor_sync {
            out.push_str(&format!("\x1b[{};1H", r + 1));
        }

        // Left sprite column
        if r >= sprite_top_pad && r - sprite_top_pad < sprite_lines.len() {
            let sl = &sprite_lines[r - sprite_top_pad];
            let right_pad = left_pane_w.saturating_sub(sprite_w + walk_pad);
            out.push_str(&" ".repeat(walk_pad));
            out.push_str(sl);
            out.push_str(&" ".repeat(right_pad));
        } else {
            out.push_str(&" ".repeat(left_pane_w));
        }

        out.push(' ');

        // Right DOS dialog column
        if let Some(rl) = right_lines.get(r) {
            out.push_str(rl);
        }

        if use_cursor_sync {
            out.push_str("\x1b[K");
        } else {
            out.push('\n');
        }
    }

    if use_cursor_sync {
        out.push_str("\x1b[?2026l");
    }
    out
}

fn box_row(text: &str, total_w: usize, border_c: &str, text_c: &str) -> String {
    let inner_w = total_w.saturating_sub(4);
    let (clipped, used_w) = clip_cjk(text, inner_w);
    let pad = inner_w.saturating_sub(used_w);
    format!(
        "{border_c}║\x1b[0m {text_c}{clipped}\x1b[0m{} {border_c}║\x1b[0m",
        " ".repeat(pad)
    )
}

fn char_width(ch: char) -> usize {
    let u = ch as u32;
    if (0x1100..=0x115F).contains(&u)
        || (0x2E80..=0xA4CF).contains(&u)
        || (0xAC00..=0xD7A3).contains(&u)
        || (0xF900..=0xFAFF).contains(&u)
        || (0xFE10..=0xFE6F).contains(&u)
        || (0xFF01..=0xFF60).contains(&u)
        || (0x1F300..=0x1FAFF).contains(&u)
    {
        2
    } else {
        1
    }
}

fn clip_cjk(s: &str, max_w: usize) -> (String, usize) {
    let mut out = String::new();
    let mut w = 0usize;
    for ch in s.chars() {
        if ch == '\n' || ch == '\r' || ch == '\t' {
            continue;
        }
        let cw = char_width(ch);
        if w + cw > max_w {
            break;
        }
        out.push(ch);
        w += cw;
    }
    (out, w)
}

fn tail_cjk(s: &str, max_w: usize) -> String {
    let chars: Vec<char> = s.chars().collect();
    let mut w = 0usize;
    let mut start = chars.len();
    while start > 0 {
        let cw = char_width(chars[start - 1]);
        if w + cw > max_w {
            break;
        }
        w += cw;
        start -= 1;
    }
    chars[start..].iter().collect()
}

fn wrap_cjk(text: &str, max_w: usize) -> Vec<String> {
    let mut lines = Vec::new();
    if max_w == 0 {
        return lines;
    }
    for raw_line in text.split('\n') {
        if raw_line.is_empty() {
            lines.push(String::new());
            continue;
        }
        let mut cur = String::new();
        let mut cur_w = 0usize;
        for ch in raw_line.chars() {
            let cw = char_width(ch);
            if cur_w + cw > max_w && !cur.is_empty() {
                lines.push(cur);
                cur = String::new();
                cur_w = 0;
            }
            cur.push(ch);
            cur_w += cw;
        }
        if !cur.is_empty() {
            lines.push(cur);
        }
    }
    lines
}

fn rgb_to_ansi16_fg(r: u8, g: u8, b: u8) -> u8 {
    let palette: [(u8, (i32, i32, i32)); 15] = [
        (31, (170, 0, 0)),
        (32, (0, 170, 0)),
        (33, (170, 85, 0)),
        (34, (0, 0, 170)),
        (35, (170, 0, 170)),
        (36, (0, 170, 170)),
        (37, (185, 185, 185)),
        (90, (95, 95, 95)),
        (91, (255, 85, 85)),
        (92, (85, 255, 85)),
        (93, (255, 255, 85)),
        (94, (85, 85, 255)),
        (95, (255, 85, 255)),
        (96, (85, 255, 255)),
        (97, (255, 255, 255)),
    ];
    let mut best_code = 37;
    let mut best_dist = i32::MAX;
    for (code, (pr, pg, pb)) in palette {
        let dr = r as i32 - pr;
        let dg = g as i32 - pg;
        let db = b as i32 - pb;
        let d = dr * dr + dg * dg + db * db;
        if d < best_dist {
            best_dist = d;
            best_code = code;
        }
    }
    best_code
}
