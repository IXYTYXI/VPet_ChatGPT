#[derive(Debug, Clone)]
pub enum KeyEvent {
    Char(char),
    Enter,
    Backspace,
    Tab,
    Esc,
    CtrlC,
}

#[cfg(unix)]
mod imp {
    use super::KeyEvent;
    use std::io::{self, Read, Write};
    use std::os::fd::AsRawFd;

    pub struct RawTerminal {
        orig: libc::termios,
        utf8_buf: Vec<u8>,
    }

    impl RawTerminal {
        pub fn enter() -> io::Result<Self> {
            let fd = io::stdin().as_raw_fd();
            let mut orig: libc::termios = unsafe { std::mem::zeroed() };
            if unsafe { libc::tcgetattr(fd, &mut orig) } != 0 {
                return Err(io::Error::last_os_error());
            }

            let mut raw = orig;
            raw.c_lflag &= !(libc::ICANON | libc::ECHO | libc::ISIG);
            raw.c_iflag &= !(libc::IXON | libc::ICRNL);
            raw.c_cc[libc::VMIN] = 0;
            raw.c_cc[libc::VTIME] = 0;

            if unsafe { libc::tcsetattr(fd, libc::TCSANOW, &raw) } != 0 {
                return Err(io::Error::last_os_error());
            }

            // Enter alternate screen & hide cursor
            let mut out = io::stdout();
            let _ = out.write_all(b"\x1b[?1049h\x1b[?25l\x1b[2J");
            let _ = out.flush();

            Ok(Self {
                orig,
                utf8_buf: Vec::with_capacity(8),
            })
        }

        pub fn poll_keys(&mut self, timeout_ms: i32) -> Vec<KeyEvent> {
            let mut events = Vec::new();
            let fd = io::stdin().as_raw_fd();
            let mut pfd = libc::pollfd {
                fd,
                events: libc::POLLIN,
                revents: 0,
            };

            let ready = unsafe { libc::poll(&mut pfd, 1, timeout_ms) };
            if ready <= 0 || (pfd.revents & libc::POLLIN) == 0 {
                return events;
            }

            let mut chunk = [0u8; 64];
            let Ok(n) = io::stdin().read(&mut chunk) else {
                return events;
            };
            if n == 0 {
                return events;
            }

            let mut i = 0;
            while i < n {
                let b = chunk[i];
                if self.utf8_buf.is_empty() {
                    match b {
                        3 => {
                            events.push(KeyEvent::CtrlC);
                            i += 1;
                        }
                        9 => {
                            events.push(KeyEvent::Tab);
                            i += 1;
                        }
                        10 | 13 => {
                            events.push(KeyEvent::Enter);
                            i += 1;
                        }
                        8 | 127 => {
                            events.push(KeyEvent::Backspace);
                            i += 1;
                        }
                        27 => {
                            // Escape or CSI sequence
                            if i + 1 < n && (chunk[i + 1] == b'[' || chunk[i + 1] == b'O') {
                                i += 2;
                                while i < n && !(0x40..=0x7E).contains(&chunk[i]) {
                                    i += 1;
                                }
                                i += 1;
                            } else {
                                events.push(KeyEvent::Esc);
                                i += 1;
                            }
                        }
                        0x20..=0x7E => {
                            events.push(KeyEvent::Char(b as char));
                            i += 1;
                        }
                        0x80..=0xFF => {
                            self.utf8_buf.push(b);
                            i += 1;
                        }
                        _ => {
                            i += 1;
                        }
                    }
                } else {
                    self.utf8_buf.push(b);
                    i += 1;
                    if let Ok(s) = std::str::from_utf8(&self.utf8_buf) {
                        for ch in s.chars() {
                            events.push(KeyEvent::Char(ch));
                        }
                        self.utf8_buf.clear();
                    } else if self.utf8_buf.len() >= 4 {
                        self.utf8_buf.clear();
                    }
                }
            }

            events
        }
    }

    impl Drop for RawTerminal {
        fn drop(&mut self) {
            let fd = io::stdin().as_raw_fd();
            unsafe {
                libc::tcsetattr(fd, libc::TCSANOW, &self.orig);
            }
            let mut out = io::stdout();
            let _ = out.write_all(b"\x1b[0m\x1b[?25h\x1b[?1049l");
            let _ = out.flush();
        }
    }

    pub fn terminal_size() -> (usize, usize) {
        let mut ws: libc::winsize = unsafe { std::mem::zeroed() };
        let fd = io::stdout().as_raw_fd();
        if unsafe { libc::ioctl(fd, libc::TIOCGWINSZ, &mut ws) } == 0
            && ws.ws_col > 0
            && ws.ws_row > 0
        {
            (ws.ws_col as usize, ws.ws_row as usize)
        } else {
            (96, 28)
        }
    }
}

#[cfg(windows)]
mod imp {
    use super::KeyEvent;
    use std::io::{self, Write};
    use std::time::{Duration, Instant};

    type Handle = *mut std::ffi::c_void;
    const STD_INPUT_HANDLE: u32 = -10i32 as u32;
    const STD_OUTPUT_HANDLE: u32 = -11i32 as u32;
    const ENABLE_VIRTUAL_TERMINAL_PROCESSING: u32 = 0x0004;
    const KEY_EVENT: u16 = 0x0001;

    #[repr(C)]
    #[derive(Copy, Clone)]
    struct Coord {
        x: i16,
        y: i16,
    }

    #[repr(C)]
    #[derive(Copy, Clone)]
    struct SmallRect {
        left: i16,
        top: i16,
        right: i16,
        bottom: i16,
    }

    #[repr(C)]
    struct ConsoleScreenBufferInfo {
        size: Coord,
        cursor_pos: Coord,
        attrs: u16,
        window: SmallRect,
        max_size: Coord,
    }

    #[repr(C)]
    #[derive(Copy, Clone)]
    struct KeyEventRecord {
        key_down: i32,
        repeat_count: u16,
        virtual_key_code: u16,
        virtual_scan_code: u16,
        u_char: u16,
        control_key_state: u32,
    }

    #[repr(C)]
    union EventUnion {
        key_event: KeyEventRecord,
        _pad: [u32; 4],
    }

    #[repr(C)]
    struct InputRecord {
        event_type: u16,
        _pad: u16,
        event: EventUnion,
    }

    extern "system" {
        fn GetStdHandle(nStdHandle: u32) -> Handle;
        fn GetConsoleMode(hConsoleHandle: Handle, lpMode: *mut u32) -> i32;
        fn SetConsoleMode(hConsoleHandle: Handle, dwMode: u32) -> i32;
        fn GetConsoleOutputCP() -> u32;
        fn SetConsoleOutputCP(wCodePageID: u32) -> i32;
        fn GetConsoleCP() -> u32;
        fn SetConsoleCP(wCodePageID: u32) -> i32;
        fn GetConsoleScreenBufferInfo(
            hConsoleOutput: Handle,
            lpConsoleScreenBufferInfo: *mut ConsoleScreenBufferInfo,
        ) -> i32;
        fn GetNumberOfConsoleInputEvents(hConsoleInput: Handle, lpcNumberOfEvents: *mut u32)
            -> i32;
        fn ReadConsoleInputW(
            hConsoleInput: Handle,
            lpBuffer: *mut InputRecord,
            nLength: u32,
            lpNumberOfEventsRead: *mut u32,
        ) -> i32;
    }

    pub struct RawTerminal {
        h_in: Handle,
        h_out: Handle,
        orig_in_mode: u32,
        orig_out_mode: u32,
        orig_in_cp: u32,
        orig_out_cp: u32,
        high_surrogate: Option<u16>,
    }

    impl RawTerminal {
        pub fn enter() -> io::Result<Self> {
            unsafe {
                let orig_in_cp = GetConsoleCP();
                let orig_out_cp = GetConsoleOutputCP();
                SetConsoleCP(65001);
                SetConsoleOutputCP(65001);

                let h_in = GetStdHandle(STD_INPUT_HANDLE);
                let h_out = GetStdHandle(STD_OUTPUT_HANDLE);
                let mut orig_in_mode = 0u32;
                let mut orig_out_mode = 0u32;
                GetConsoleMode(h_in, &mut orig_in_mode);
                GetConsoleMode(h_out, &mut orig_out_mode);

                SetConsoleMode(h_in, 0x0080); // ENABLE_EXTENDED_FLAGS minimal raw
                SetConsoleMode(h_out, orig_out_mode | ENABLE_VIRTUAL_TERMINAL_PROCESSING);

                let mut out = io::stdout();
                let _ = out.write_all(b"\x1b[?1049h\x1b[?25l\x1b[2J");
                let _ = out.flush();

                Ok(Self {
                    h_in,
                    h_out,
                    orig_in_mode,
                    orig_out_mode,
                    orig_in_cp,
                    orig_out_cp,
                    high_surrogate: None,
                })
            }
        }

        pub fn poll_keys(&mut self, timeout_ms: i32) -> Vec<KeyEvent> {
            let mut out = Vec::new();
            let deadline = Instant::now() + Duration::from_millis(timeout_ms.max(0) as u64);

            loop {
                let mut count = 0u32;
                unsafe {
                    GetNumberOfConsoleInputEvents(self.h_in, &mut count);
                }
                if count > 0 {
                    let mut rec: InputRecord = unsafe { std::mem::zeroed() };
                    let mut read = 0u32;
                    unsafe {
                        if ReadConsoleInputW(self.h_in, &mut rec, 1, &mut read) != 0
                            && read > 0
                            && rec.event_type == KEY_EVENT
                        {
                            let ke = rec.event.key_event;
                            if ke.key_down != 0 {
                                let ch = ke.u_char;
                                match ke.virtual_key_code {
                                    0x09 => out.push(KeyEvent::Tab),
                                    0x0D => out.push(KeyEvent::Enter),
                                    0x08 => out.push(KeyEvent::Backspace),
                                    0x1B => out.push(KeyEvent::Esc),
                                    _ if ch == 3 => out.push(KeyEvent::CtrlC),
                                    _ if (0xD800..=0xDBFF).contains(&ch) => {
                                        self.high_surrogate = Some(ch);
                                    }
                                    _ if (0xDC00..=0xDFFF).contains(&ch) => {
                                        if let Some(hi) = self.high_surrogate.take() {
                                            if let Some(Ok(decoded)) =
                                                char::decode_utf16([hi, ch]).next()
                                            {
                                                out.push(KeyEvent::Char(decoded));
                                            }
                                        }
                                    }
                                    _ if ch >= 0x20 => {
                                        if let Some(decoded) = char::from_u32(ch as u32) {
                                            out.push(KeyEvent::Char(decoded));
                                        }
                                    }
                                    _ => {}
                                }
                            }
                        }
                    }
                    if !out.is_empty() {
                        break;
                    }
                } else if Instant::now() >= deadline {
                    break;
                } else {
                    std::thread::sleep(Duration::from_millis(10));
                }
            }

            out
        }
    }

    impl Drop for RawTerminal {
        fn drop(&mut self) {
            unsafe {
                SetConsoleMode(self.h_in, self.orig_in_mode);
                SetConsoleMode(self.h_out, self.orig_out_mode);
                if self.orig_in_cp != 0 {
                    SetConsoleCP(self.orig_in_cp);
                }
                if self.orig_out_cp != 0 {
                    SetConsoleOutputCP(self.orig_out_cp);
                }
            }
            let mut out = io::stdout();
            let _ = out.write_all(b"\x1b[0m\x1b[?25h\x1b[?1049l");
            let _ = out.flush();
        }
    }

    pub fn terminal_size() -> (usize, usize) {
        unsafe {
            let h_out = GetStdHandle(STD_OUTPUT_HANDLE);
            let mut info: ConsoleScreenBufferInfo = std::mem::zeroed();
            if GetConsoleScreenBufferInfo(h_out, &mut info) != 0 {
                let cols = (info.window.right - info.window.left + 1).max(40) as usize;
                let rows = (info.window.bottom - info.window.top + 1).max(16) as usize;
                return (cols, rows);
            }
        }
        (96, 28)
    }
}

pub use imp::{terminal_size, RawTerminal};
