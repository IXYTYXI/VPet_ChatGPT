# VPet-GPT

将开源桌面宠物 [LorisYounger/VPet](https://github.com/LorisYounger/VPet) 带入 **电脑桌面、iPhone / Android 手机与命令行全生态**——提供**四种无缝运行形态**：

1. **跨平台低内存独立图形桌宠（macOS / Windows / Linux 桌面，安装包仅 ~6MB）**：
   - 基于 Tauri v2 + Canvas，完整保留原版 VPet 353 组动画状态机（摸头、捏脸、抓起摇晃、自主漫步、逐像素透明穿透、环形快捷菜单）。
   - 首次启动自动联网拉取默认角色「萝莉斯」到本地数据目录，默认**免 API Key 直接复用本机已登录的 ChatGPT / Codex 额度（含 `~/.codex/config.toml` 中转站配置）**，支持看屏幕截图与语音对讲。
2. **手机版口袋桌宠（iPhone / Android 免签离线 PWA + 原生 `.apk` / `.ipa`）**：
   - 内置 34 组高清离线动作精灵图集（支持 **19 种一键互动动作 + 4 种独立心情待机**：摸头、转圈、捏脸、双手比心 520、吹泡泡、戴耳机跳舞、打网球、喵喵、乖巧坐下、盖被睡觉、蹲画圈、趴地爬行、攀爬、伸懒腰、肚饿、口渴等，外加 **手指拖拽举起落地、摇一摇手机眩晕彩蛋、手机相机拍照/相册选图识图、语音对话**）。
   - **双连接模式自由切换**：
     - **🔗 局域网连电脑（蹭免 Key 额度）**：电脑端在设置里一键开启「手机局域网网关」（端口 `14280`），同一 Wi-Fi 下的 iPhone / Android 直接共享电脑的免 Key 额度！
     - **🔑 手机直连中转站 / API Key**：出门在外用 4G/5G 时，直接在手机端填写任意兼容 OpenAI 的中转站 Base URL 与 API Key 即可独立使用。
3. **终端 / DOS 黑窗口版单文件桌宠（`vpet-tui`，仅 ~686KB 零外部依赖）**：
   - 纯 Rust 编写，**内嵌精简萝莉斯 9 态动画精灵图**，单个可执行文件即可在 **无图形界面的远程 Linux SSH 服务器、WSL、macOS 终端、Windows CMD / PowerShell** 中直接运行！
   - 按 `Tab` 键实时切换 4 种画风：**24-bit 真彩半块像素风 (`PIXEL`)**、**复古 DOS 16 色 (`VGA-16`)**、**黑客绿屏 CRT (`P1-GREEN`)**、**经典琥珀屏 CRT (`P3-AMBER`)**。
4. **ChatGPT 桌面版「迷你界面和智能伙伴」v2 全明星导出器（`~/.codex/pets/`）**：
   - 一键将任意 VPet Mod 角色合成为官方最新 `v2` 标准（`1536×2288` 11 行透明精灵图与 `pet.json`），浓缩 9 大不重复招牌动作（比心、吹泡泡、戴耳机跳舞、转圈、小跑、爬行等）并支持 **16 方向鼠标视线追踪**，直接在 ChatGPT 桌面版按 `⌥Space` 唤醒。

---

## 📱 手机版（iPhone & Android）安装与使用指南

### 方式一：iPhone / Android 免证书秒装 PWA（最推荐，零门槛全屏 App）
- **在线直接装（4G/5G/Wi-Fi 通用）**：用手机浏览器打开 **[https://ixytyxi.github.io/VPet_ChatGPT/](https://ixytyxi.github.io/VPet_ChatGPT/)**
- **或局域网直连电脑装（自动配好免 Key 共享）**：
  1. 在电脑桌面版 `VPet-GPT` 打开 **设置 → 开启「手机局域网连接」**（或在项目目录运行 `pnpm mobile:serve`），会显示形如 `http://192.168.x.x:14280` 的局域网地址；
  2. 手机连同一 Wi-Fi，用 **iPhone Safari** 或 **Android Chrome** 打开该地址；
  3. **iPhone**：点 Safari 底部 **「分享」→「添加到主屏幕」**；**Android**：点右上角菜单 **「安装应用 / 添加到主屏幕」**。从桌面图标打开即为无地址栏的独立全屏桌宠 App，支持离线秒开！

### 方式二：原生安装包（Android `.apk` / iOS `.ipa`）
前往 [**GitHub Releases**](https://github.com/IXYTYXI/VPet_ChatGPT/releases) 下载：
- **Android 原生安装包**：下载 `VPet-GPT_android_arm64.apk`（已完成 V1/V2/V3 签名，发送到安卓手机直接点击安装）。
- **iPhone / iPad 未签名包**：下载 `VPet-GPT_ios_unsigned.ipa`（可通过 **AltStore / SideStore / Sideloadly** 使用你自己的免费 Apple ID 自签安装到真机）。

---

## 📦 全部平台下载（GitHub Releases）

前往 [**GitHub Releases**](https://github.com/IXYTYXI/VPet_ChatGPT/releases) 下载对应平台产物：
- **手机端（Mobile）**：
  - **Android**：`VPet-GPT_android_arm64.apk`
  - **iOS (AltStore / SideStore)**：`VPet-GPT_ios_unsigned.ipa`
  - **iOS / Android 在线 PWA**：`https://ixytyxi.github.io/VPet_ChatGPT/`
- **图形桌面版（Desktop GUI）**：
  - **macOS**：`VPet-GPT_0.3.2_aarch64.dmg` / `x64.dmg`
  - **Windows**：`VPet-GPT_0.3.2_x64-setup.exe` / `.msi`
  - **Linux 桌面**：`VPet-GPT_0.3.2_amd64.deb` / `.AppImage`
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
