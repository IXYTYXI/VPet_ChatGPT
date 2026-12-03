# VPet-GPT

将开源桌面宠物 [LorisYounger/VPet](https://github.com/LorisYounger/VPet) 带入 **ChatGPT / Codex 桌面端生态**——同时提供**两种无缝运行方式**：

1. **直接装入 ChatGPT 桌面版「迷你界面和智能伙伴」（`~/.codex/pets/`）**：纯 Rust 精灵图编译器将任意 VPet 角色（`info.lps` + PNG 序列帧）自动采样、对齐缩放并合成为官方标准的 `1536×1872`（8 列 × 9 行，每帧 `192×208`）透明精灵图与 `pet.json`，直接在 ChatGPT 桌面版按 `⌥Space` 唤醒，**原生零 API Key**。
2. **跨平台低内存独立桌面宠（Tauri v2 + Canvas）**：完整保留原版 VPet 353 组动画状态机（摸头、捏脸、抓起摇晃、自主漫步、逐像素透明穿透、环形快捷菜单），默认支持**免 API Key 直接复用本机已登录的 ChatGPT / Codex 账号额度**（支持多模态桌面截图看屏幕与语音互动），也支持切换自定义 OpenAI API Key。

## 🚀 快速使用

### 方式一：一键安装「萝莉斯」到 ChatGPT 桌面版智能伙伴

```bash
# 1. 拉取原版 VPet 默认角色素材（若 assets/mods/0000_core 已存在可跳过）
pnpm fetch-pet

# 2. 编译并安装到 ~/.codex/pets/vpet-loris
pnpm export-codex-pet
```

完成后打开 **ChatGPT 桌面版 → 设置 → 迷你界面和智能伙伴**，点击「我的智能伙伴」右侧的刷新按钮 `↻`，即可看到并启用 **萝莉斯 (VPet)**！

### 方式二：启动完整版独立悬浮 VPet 桌宠（支持导入任意第三方 VPet Mod）

```bash
pnpm install
pnpm fetch-pet
pnpm tauri:dev
```

- **默认免 API Key**：自动检测并复用本机已登录的 ChatGPT / Codex 桌面端会话（`~/.codex/auth.json` + 内置 `codex-cli`），双击桌宠即可直接打字、截屏看桌面或语音聊天。
- **一键把第三方 VPet Mod 转成官方伙伴**：在桌宠右键菜单打开 **「设置 → 形象与导出伙伴」**，导入任意 VPet Mod 文件夹后点击卡片上的 **「装入 ChatGPT 伙伴」** 即可一键生成安装。

## 📄 开源协议与致谢

- 默认角色形象与 `.lps` 规范源自 [LorisYounger/VPet](https://github.com/LorisYounger/VPet)，遵循 **Apache License 2.0**。
