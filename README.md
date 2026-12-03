# VPet-GPT

将开源桌面宠物 [LorisYounger/VPet](https://github.com/LorisYounger/VPet) 带入 **ChatGPT / Codex 桌面端生态**——提供**超轻量跨平台独立桌面宠**与**ChatGPT 官方迷你伙伴导出器**两种无缝形态：

1. **跨平台低内存独立桌面宠（Tauri v2 + Canvas，安装包仅 ~8MB）**：
   - 完整保留原版 VPet 353 组动画状态机（摸头、捏脸、抓起摇晃、自主漫步、逐像素透明穿透、环形快捷菜单）。
   - **首次启动自动下载默认角色**：安装包仅 ~8MB，首次打开自动联网拉取默认角色「萝莉斯」到本地应用数据目录，也支持导入任意第三方 VPet Mod（`info.lps` + `pet/`）。
   - **默认免 API Key**：自动检测并直接复用本机已登录的 ChatGPT / Codex 桌面端账号额度（支持多模态桌面截图看屏幕与语音互动），也支持切换自定义 OpenAI API Key。
2. **直接装入 ChatGPT 桌面版「迷你界面和智能伙伴」（`~/.codex/pets/`）**：
   - 内置纯 Rust 精灵图编译器，可将默认萝莉斯或任意第三方 VPet Mod 一键合成为官方标准的 `1536×1872`（8 列 × 9 行，单帧 `192×208`）透明精灵图与 `pet.json`，直接在 ChatGPT 桌面版按 `⌥Space` 唤醒。

## 📦 下载安装（免配置环境）

直接前往 [**GitHub Releases**](https://github.com/IXYTYXI/VPet_ChatGPT/releases) 下载对应系统的超轻量安装包：
- **macOS**：下载 `.dmg`（Apple Silicon `aarch64` 或 Intel `x64`），拖入「应用程序 (Applications)」打开即可。
- **Windows**：下载 `-setup.exe` 或 `.msi` 安装运行即可。

*(注：macOS 若首次打开未签名社区版应用提示无法验证开发者，可在终端执行 `xattr -cr /Applications/VPet-GPT.app` 或在「系统设置 → 隐私与安全性」中点击仍要打开。)*

## 🛠️ 本地开发与构建

```bash
# 1. 安装前端依赖
pnpm install

# 2. (可选) 提前拉取原版 VPet 默认角色素材到开发目录
pnpm fetch-pet

# 3. 启动开发模式桌面宠物
pnpm tauri:dev

# 4. 一键将萝莉斯转换安装到本机 ChatGPT 桌面版「智能伙伴」 (~/.codex/pets/vpet-loris)
pnpm export-codex-pet

# 5. 编译本机 Release 安装包 (.app / .dmg / .msi / .exe)
pnpm tauri:build
```

## 📄 开源协议与致谢

- 默认角色形象与 `.lps` 规范源自 [LorisYounger/VPet](https://github.com/LorisYounger/VPet)，遵循 **Apache License 2.0**。
