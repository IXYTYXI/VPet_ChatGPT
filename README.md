# VPet-GPT

将开源桌面宠物 [LorisYounger/VPet](https://github.com/LorisYounger/VPet) 带入 **全平台桌面与命令行生态**——提供**三种无缝运行形态**：

1. **跨平台低内存独立图形桌宠（macOS / Windows / Linux 桌面，安装包仅 ~6MB）**：
   - 基于 Tauri v2 + Canvas，完整保留原版 VPet 353 组动画状态机（摸头、捏脸、抓起摇晃、自主漫步、逐像素透明穿透、环形快捷菜单）。
   - 首次启动自动联网拉取默认角色「萝莉斯」到本地数据目录，默认**免 API Key 直接复用本机已登录的 ChatGPT / Codex 额度**（支持看屏幕截图与语音对讲）。
2. **终端 / DOS 黑窗口版单文件桌宠（`vpet-tui`，仅 ~686KB 零外部依赖）**：
   - 纯 Rust 编写，**内嵌精简萝莉斯 9 态动画精灵图**，单个可执行文件即可在 **无图形界面的远程 Linux SSH 服务器、WSL、macOS 终端、Windows CMD / PowerShell** 中直接运行！
   - 按 `Tab` 键实时切换 4 种画风：**24-bit 真彩半块像素风 (`PIXEL`)**、**复古 DOS 16 色 (`VGA-16`)**、**黑客绿屏 CRT (`P1-GREEN`)**、**经典琥珀屏 CRT (`P3-AMBER`)**。
   - 支持终端内直接聊天、`/cmd <命令>`（或 `!<命令>`）运行终端命令并在报错时自动由萝莉斯分析排错，也支持 `--mod <目录>` 加载任意 VPet Mod！
3. **ChatGPT 桌面版「迷你界面和智能伙伴」导出器（`~/.codex/pets/`）**：
   - 一键将任意 VPet Mod 角色合成为官方标准的 `1536×1872` 透明精灵图与 `pet.json`，直接在 ChatGPT 桌面版按 `⌥Space` 唤醒。

## 📦 下载安装（GitHub Releases）

前往 [**GitHub Releases**](https://github.com/IXYTYXI/VPet_ChatGPT/releases) 下载对应平台产物：
- **图形桌面版（GUI）**：
  - **macOS**：`VPet-GPT_0.2.0_aarch64.dmg` / `x64.dmg`
  - **Windows**：`VPet-GPT_0.2.0_x64-setup.exe` / `.msi`
  - **Linux 桌面**：`VPet-GPT_0.2.0_amd64.deb` / `.AppImage`
- **终端 / DOS / Linux 服务器版（CLI 单文件，开箱即跑）**：
  - **Linux SSH / 服务器**：`vpet-tui-linux-x86_64`（`chmod +x vpet-tui-linux-x86_64 && ./vpet-tui-linux-x86_64`）
  - **Windows CMD / PowerShell**：`vpet-tui-windows-x86_64.exe`
  - **macOS 终端**：`vpet-tui-macos-arm64` / `vpet-tui-macos-x86_64`

## 🖥️ 终端 / DOS 版 (`vpet-tui`) 常用命令

```bash
# 直接在终端启动交互式像素/DOS 桌宠（开发目录可用 pnpm tui）
./vpet-tui

# 以复古 DOS 绿屏 CRT 字符画模式启动
./vpet-tui --mode green

# 加载外部 VPet Mod 序列帧目录
./vpet-tui --mod assets/mods/0000_core/pet/vup

# 单次命令行提问并输出图形卡片
./vpet-tui --ask "帮我解释一下 Linux load average"
```

## 📄 开源协议与致谢

- 默认角色形象与 `.lps` 规范源自 [LorisYounger/VPet](https://github.com/LorisYounger/VPet)，遵循 **Apache License 2.0**。
