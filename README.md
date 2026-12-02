# VPet-GPT

跨平台（macOS / Windows / Linux）、低内存占用的 AI 桌面宠物。基于 **Tauri v2 (Rust + TypeScript Canvas)** 构建，原生兼容 [LorisYounger/VPet](https://github.com/LorisYounger/VPet) 的 `.lps` 配置与 Mod 序列帧结构，并深度集成 **ChatGPT 多模态对话、情绪动作联动、桌面截图视觉感知与 OpenAI 原生语音（STT + TTS）**。

## ✨ 核心特性

- **极低内存与跨平台透明穿透**：复用系统原生 WebView，采用 `ImageBitmap` 按需解码 + LRU 显式释放（`bitmap.close()`），常驻内存远低于 Electron；支持 `64x64` Alpha 掩码逐像素鼠标穿透，点击空白处直接穿透到底层窗口。
- **原生兼容 VPet Mod（`info.lps` + 序列帧）**：
  - 内置拉取 `LorisYounger/VPet` 默认形象「萝莉斯 (`0000_core`)」。
  - 完整解析 `LinePutScript (.lps)` 触碰框（摸头 `touchhead`、摸身体 `touchbody`、捏脸 `pinch`、提起锚点 `raisepoint`）以及 `A_Start → B_Loop → C_End` 三段式状态机与 4 种心情分支（`Happy` / `Nomal` / `PoorCondition` / `Ill`）。
  - 支持在「设置 → 形象与 Mod」中一键导入外部 VPet Mod 文件夹。
- **ChatGPT 全模态能力**：
  - **流式气泡对话 + 情绪动作驱动**：AI 回复自动驱动心情切换、`Say` 四种说话神态（`shining` / `shy` / `serious` / `self`）与附加动作（跳舞、喵喵、打哈欠、睡觉等）。
  - **桌面截图感知（Screen Vision）**：一键截取并压缩当前屏幕画面发给多模态模型，直接看懂屏幕上的代码、报错或网页。
  - **纯 OpenAI 语音对讲（无微软 TTS 依赖）**：麦克风输入走 `/v1/audio/transcriptions`（默认 `gpt-4o-mini-transcribe`），语音播报走 `/v1/audio/speech`（默认 `gpt-4o-mini-tts`，支持 `nova` / `coral` / `shimmer` 等音色及情绪语气指令），播报期间口型与说话动作实时同步。

## 🚀 快速启动

```bash
# 1. 安装前端依赖
pnpm install

# 2. 拉取原版 VPet 默认角色素材（若 assets/mods/0000_core 已存在可跳过；加 --full 可拉取全部打工动画）
pnpm fetch-pet

# 3. 启动开发模式桌面宠物
pnpm tauri:dev

# 4. 打包跨平台桌面安装包 (.app / .dmg / .msi / .exe)
pnpm tauri:build
```

## 🎮 交互指南

- **左键轻点头部 / 脸颊 / 身体**：触发摸头、捏脸、摸身体互动动画与台词。
- **左键长按拖拽**：提起桌宠在屏幕任意位置移动（移动时触发动态摇晃，悬停切换静态提起，松手播放落地收尾动画）。
- **双击桌宠**：快速展开/收起底部聊天输入栏（支持文字、📸 附带桌面截图、🎙️ 语音输入）。
- **右键点击桌宠（或点击右下角 `···`）**：展开 VPet 环形快捷菜单（对话、看屏幕、语音对讲、动作/心情面板、锁定/自由漫步、睡眠休息、设置/Mod 管理）。

## 📄 开源协议与致谢

- 默认角色形象与 `.lps` 规范源自 [LorisYounger/VPet](https://github.com/LorisYounger/VPet)，遵循 **Apache License 2.0**（详见 `assets/mods/0000_core/LICENSE.VPet.txt`）。
