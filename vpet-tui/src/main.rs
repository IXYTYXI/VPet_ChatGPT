mod ai_bridge;
mod renderer;
mod sprites;
mod term_io;

use ai_bridge::{ask_pet_ai, detect_backend_label, run_shell_and_diagnose, AiReply};
use renderer::{compose_full_screen, RenderMode, UiSnapshot};
use sprites::{PetAnimState, SpriteBank};
use std::io::{self, Write};
use std::path::PathBuf;
use std::sync::mpsc;
use std::time::{Duration, Instant};
use term_io::{terminal_size, KeyEvent, RawTerminal};

fn print_help() {
    println!(
        "VPet-TUI v0.2.0 — 跨平台终端 / DOS 黑窗口版 AI 桌宠 (Mac / Linux SSH / Windows CMD)

用法:
  vpet-tui [选项]

选项:
  --mode <pixel|vga|green|amber>  初始画面风格 (默认: pixel 真彩像素)
  --mod <DIR>                     加载外部 VPet 角色动画文件夹 (不传则使用内置萝莉斯)
  --snapshot                      直接向标准输出打印一帧静态画面后退出
  --ask <TEXT>                    单次命令行提问并打印桌宠图形回复后退出
  -h, --help                      查看帮助

交互快捷键 (运行中):
  直接输入文字 + Enter            和桌宠对话
  /cmd <命令> 或 !<命令>          执行终端命令并在报错时让桌宠自动诊断
  /pat  | /dance | /sleep         触发摸头 / 跳舞 / 休息动作
  Tab   | /mode                   实时切换 4 种画风 (真彩像素 / VGA 16色 / 绿屏 / 琥珀屏)
  Esc   | Ctrl+C | /quit          退出并恢复终端"
    );
}

fn main() {
    let mut mode = RenderMode::TrueColorPixel;
    let mut mod_dir: Option<PathBuf> = None;
    let mut snapshot_only = false;
    let mut one_shot_ask: Option<String> = None;

    let mut args = std::env::args().skip(1);
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "-h" | "--help" => {
                print_help();
                return;
            }
            "--mode" => {
                if let Some(m) = args.next() {
                    mode = RenderMode::from_name(&m);
                }
            }
            "--mod" => {
                if let Some(p) = args.next() {
                    mod_dir = Some(PathBuf::from(p));
                }
            }
            "--snapshot" => {
                snapshot_only = true;
            }
            "--ask" => {
                if let Some(q) = args.next() {
                    one_shot_ask = Some(q);
                }
            }
            _ => {}
        }
    }

    let bank = if let Some(ref custom_dir) = mod_dir {
        SpriteBank::load_from_vpet_dir(custom_dir).unwrap_or_else(|e| {
            eprintln!("加载自定义 Mod 失败 ({e})，回退至内置萝莉斯形象");
            SpriteBank::load_embedded().expect("内置精灵图损坏")
        })
    } else {
        SpriteBank::load_embedded().expect("内置精灵图损坏")
    };

    let mut backend_label = detect_backend_label();

    if let Some(question) = one_shot_ask {
        let reply = ask_pet_ai(&bank.pet_name, &[], &question);
        let (cols, rows) = terminal_size();
        let frame = bank.get_frame(reply.next_state, 0);
        let snap = UiSnapshot {
            pet_name: &bank.pet_name,
            state: reply.next_state,
            mode,
            backend_label: &reply.backend_label,
            bubble_text: &reply.visible_text,
            input_buf: &question,
            is_busy: false,
            walk_offset_x: 1,
        };
        print!("{}", compose_full_screen(cols, rows, frame, &snap, false));
        return;
    }

    if snapshot_only {
        let (cols, rows) = terminal_size();
        let frame = bank.get_frame(PetAnimState::Waving, 1);
        let snap = UiSnapshot {
            pet_name: &bank.pet_name,
            state: PetAnimState::Waving,
            mode,
            backend_label: &backend_label,
            bubble_text: "嗨！我是住在 Linux 终端和 DOS 黑窗口里的萝莉斯！按 Tab 可切换像素风与复古绿屏 CRT 模式～",
            input_buf: "",
            is_busy: false,
            walk_offset_x: 1,
        };
        print!("{}", compose_full_screen(cols, rows, frame, &snap, false));
        return;
    }

    let Ok(mut raw_term) = RawTerminal::enter() else {
        eprintln!("当前标准输入不是交互式终端，可使用 `vpet-tui --snapshot` 或 `vpet-tui --ask \"你好\"` 体验！");
        return;
    };

    let mut state = PetAnimState::Waving;
    let mut state_revert_at: Option<Instant> = Some(Instant::now() + Duration::from_secs(3));
    let mut is_sleeping = false;
    let mut anim_tick = 0usize;
    let mut last_frame_step = Instant::now();
    let mut last_auto_antics = Instant::now();
    let mut walk_offset_x = 1usize;
    let mut walk_dir_right = true;

    let mut bubble_text = format!(
        "嗨！我是终端版{}～直接打字回车就能聊天，输入 `/cmd 命令` 我还能帮你跑命令看报错！按 Tab 切换像素/复古 DOS 画风！",
        bank.pet_name
    );
    let mut input_buf = String::new();
    let mut history: Vec<(String, String)> = Vec::new();

    let (tx, rx) = mpsc::channel::<(Option<String>, AiReply)>();
    let mut is_busy = false;

    loop {
        // 1. Check background AI / shell worker completion
        if let Ok((user_q, reply)) = rx.try_recv() {
            is_busy = false;
            backend_label = reply.backend_label;
            bubble_text = reply.visible_text.clone();
            state = reply.next_state;
            state_revert_at = Some(Instant::now() + Duration::from_secs(6));
            if let Some(q) = user_q {
                history.push((q, reply.visible_text));
                if history.len() > 16 {
                    history.remove(0);
                }
            }
        }

        // 2. Step animation frame (~7.5 FPS)
        if last_frame_step.elapsed() >= Duration::from_millis(135) {
            last_frame_step = Instant::now();
            anim_tick = anim_tick.wrapping_add(1);

            if state == PetAnimState::WalkRight && anim_tick % 2 == 0 && walk_offset_x < 5 {
                walk_offset_x += 1;
            } else if state == PetAnimState::WalkLeft && anim_tick % 2 == 0 && walk_offset_x > 0 {
                walk_offset_x -= 1;
            }
        }

        if !is_busy && !is_sleeping {
            if let Some(deadline) = state_revert_at {
                if Instant::now() >= deadline {
                    state = PetAnimState::Idle;
                    state_revert_at = None;
                }
            }

            if state == PetAnimState::Idle && last_auto_antics.elapsed() >= Duration::from_secs(12) {
                last_auto_antics = Instant::now();
                if walk_dir_right {
                    state = PetAnimState::WalkRight;
                    if walk_offset_x >= 4 {
                        walk_dir_right = false;
                    }
                } else {
                    state = PetAnimState::WalkLeft;
                    if walk_offset_x <= 1 {
                        walk_dir_right = true;
                    }
                }
                state_revert_at = Some(Instant::now() + Duration::from_millis(2400));
            }
        }

        // 3. Render frame cleanly
        let (cols, rows) = terminal_size();
        let frame = bank.get_frame(state, anim_tick);
        let snap = UiSnapshot {
            pet_name: &bank.pet_name,
            state,
            mode,
            backend_label: &backend_label,
            bubble_text: &bubble_text,
            input_buf: &input_buf,
            is_busy,
            walk_offset_x,
        };
        let rendered = compose_full_screen(cols, rows, frame, &snap, true);
        let _ = io::stdout().write_all(rendered.as_bytes());
        let _ = io::stdout().flush();

        // 4. Poll non-blocking keyboard events
        for ev in raw_term.poll_keys(40) {
            match ev {
                KeyEvent::CtrlC | KeyEvent::Esc => return,
                KeyEvent::Tab => {
                    mode = mode.next();
                }
                KeyEvent::Backspace => {
                    input_buf.pop();
                }
                KeyEvent::Char(ch) => {
                    if !is_busy {
                        input_buf.push(ch);
                    }
                }
                KeyEvent::Enter => {
                    let cmd = input_buf.trim().to_string();
                    input_buf.clear();
                    if cmd.is_empty() || is_busy {
                        continue;
                    }

                    match cmd.as_str() {
                        "/quit" | "/exit" => return,
                        "/mode" => {
                            mode = mode.next();
                        }
                        "/pat" => {
                            is_sleeping = false;
                            state = PetAnimState::HappyJump;
                            state_revert_at = Some(Instant::now() + Duration::from_secs(4));
                            bubble_text = "嘿嘿，在黑窗口里被摸头也很舒服呀！✨".to_string();
                        }
                        "/dance" => {
                            is_sleeping = false;
                            state = PetAnimState::Waving;
                            state_revert_at = Some(Instant::now() + Duration::from_secs(5));
                            bubble_text = "哒哒哒～给你跳一段终端像素舞！♪".to_string();
                        }
                        "/sleep" => {
                            is_sleeping = !is_sleeping;
                            if is_sleeping {
                                state = PetAnimState::ShyWaiting;
                                state_revert_at = None;
                                bubble_text = "呼呼…在终端角落待机打个盹，发消息就会叫醒我哦 💤"
                                    .to_string();
                            } else {
                                state = PetAnimState::Waving;
                                state_revert_at = Some(Instant::now() + Duration::from_secs(3));
                                bubble_text = "满血醒来啦！随时待命！".to_string();
                            }
                        }
                        _ if cmd.starts_with("/cmd ") || cmd.starts_with('!') => {
                            let shell_cmd = if let Some(rest) = cmd.strip_prefix("/cmd ") {
                                rest.trim().to_string()
                            } else {
                                cmd[1..].trim().to_string()
                            };
                            if shell_cmd.is_empty() {
                                continue;
                            }
                            is_sleeping = false;
                            is_busy = true;
                            state = PetAnimState::Thinking;
                            state_revert_at = None;
                            let tx_clone = tx.clone();
                            let pname = bank.pet_name.clone();
                            std::thread::spawn(move || {
                                let res = run_shell_and_diagnose(&pname, &shell_cmd);
                                let _ = tx_clone.send((None, res));
                            });
                        }
                        _ => {
                            is_sleeping = false;
                            is_busy = true;
                            state = PetAnimState::Thinking;
                            state_revert_at = None;
                            let tx_clone = tx.clone();
                            let pname = bank.pet_name.clone();
                            let hist_clone = history.clone();
                            let q_clone = cmd.clone();
                            std::thread::spawn(move || {
                                let res = ask_pet_ai(&pname, &hist_clone, &q_clone);
                                let _ = tx_clone.send((Some(q_clone), res));
                            });
                        }
                    }
                }
            }
        }
    }
}
