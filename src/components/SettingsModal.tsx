import React, { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { CheckCircle2, FolderPlus, Power, Sparkles, Trash2, Volume2, X } from "lucide-react";
import { CodexAuthStatus, checkCodexAuthStatus } from "../ai/openaiClient";
import { AppSettings, OpenAIVoice } from "../ai/settings";
import { LoadedPetModel } from "../vpet/petLoader";

interface ExportCompanionResult {
  petId: string;
  targetDir: string;
  spritesheetPath: string;
  sizeKb: number;
}

interface SettingsModalProps {
  open: boolean;
  settings: AppSettings;
  loadedPets: LoadedPetModel[];
  onSave: (next: AppSettings) => void;
  onRescanMods: (paths: string[]) => Promise<void>;
  onTestVoice: (draftSettings: AppSettings) => void;
  onClose: () => void;
}

const VOICE_OPTIONS: Array<{ value: OpenAIVoice; label: string }> = [
  { value: "nova", label: "Nova（元气少女 · 推荐）" },
  { value: "coral", label: "Coral（温暖自然）" },
  { value: "shimmer", label: "Shimmer（清亮温柔）" },
  { value: "sage", label: "Sage（平静知性）" },
  { value: "ballad", label: "Ballad（柔和故事感）" },
  { value: "alloy", label: "Alloy（中性清爽）" },
  { value: "ash", label: "Ash（沉稳清晰）" },
  { value: "echo", label: "Echo（温和男声）" },
  { value: "fable", label: "Fable（灵动灵巧）" },
  { value: "onyx", label: "Onyx（低沉磁性）" },
];

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  settings,
  loadedPets,
  onSave,
  onRescanMods,
  onTestVoice,
  onClose,
}) => {
  const [tab, setTab] = useState<"ai" | "voice" | "mod">("ai");
  const [draft, setDraft] = useState<AppSettings>(settings);
  const [scanning, setScanning] = useState(false);
  const [codexStatus, setCodexStatus] = useState<CodexAuthStatus | null>(null);
  const [exportingPetId, setExportingPetId] = useState<string | null>(null);
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setDraft(settings);
      setExportNotice(null);
      checkCodexAuthStatus().then(setCodexStatus);
    }
  }, [open, settings]);

  if (!open) return null;

  const update = <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
  };

  const handleAddModFolder = async () => {
    try {
      const picked = await invoke<string | null>("pick_mod_folder");
      if (!picked) return;
      if (draft.customModPaths.includes(picked)) return;
      const nextPaths = [...draft.customModPaths, picked];
      update("customModPaths", nextPaths);
      setScanning(true);
      await onRescanMods(nextPaths);
    } finally {
      setScanning(false);
    }
  };

  const handleRemoveModFolder = async (target: string) => {
    const nextPaths = draft.customModPaths.filter((p) => p !== target);
    update("customModPaths", nextPaths);
    setScanning(true);
    try {
      await onRescanMods(nextPaths);
    } finally {
      setScanning(false);
    }
  };

  const handleExportToCodex = async (e: React.MouseEvent, pet: LoadedPetModel) => {
    e.stopPropagation();
    setExportingPetId(pet.petId);
    setExportNotice(null);
    try {
      const slug = pet.petId === "0000_core::vup" ? "vpet-loris" : `vpet-${pet.config.id}`;
      const res = await invoke<ExportCompanionResult>("export_pet_to_codex", {
        petRootAbs: pet.petRootAbs,
        petId: slug,
        displayName: `${pet.config.petName} (VPet)`,
        description:
          pet.config.intro || `${pet.config.petName} — 由 VPet-GPT 转换的桌面智能伙伴`,
      });
      setExportNotice(
        `✅ 已安装至 ${res.targetDir} (${res.sizeKb} KB)！请前往 ChatGPT 桌面版「迷你界面和智能伙伴」点击右上角刷新 ↻ 即可看到并启用！`
      );
    } catch (err) {
      setExportNotice(`❌ 导出失败: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setExportingPetId(null);
    }
  };

  const handleSaveAndClose = () => {
    onSave(draft);
    onClose();
  };

  const handleQuitApp = async () => {
    try {
      await getCurrentWindow().close();
    } catch {
      window.close();
    }
  };

  return (
    <div className="settings-overlay ui-interactive" data-ui-interactive="true">
      <div className="settings-header">
        <div className="settings-title">⚙️ VPet-GPT 设置</div>
        <button type="button" className="speech-icon-btn" onClick={onClose}>
          <X size={16} />
        </button>
      </div>

      <div className="settings-tabs">
        <button
          type="button"
          className={`tab-btn ${tab === "ai" ? "active" : ""}`}
          onClick={() => setTab("ai")}
        >
          🤖 账号与对话
        </button>
        <button
          type="button"
          className={`tab-btn ${tab === "voice" ? "active" : ""}`}
          onClick={() => setTab("voice")}
        >
          🎙️ 语音设置
        </button>
        <button
          type="button"
          className={`tab-btn ${tab === "mod" ? "active" : ""}`}
          onClick={() => setTab("mod")}
        >
          🧩 形象与导出伙伴
        </button>
      </div>

      <div className="settings-body">
        {tab === "ai" && (
          <>
            <div className="field-group">
              <label className="field-label">额度连接方式</label>
              <div style={{ display: "flex", gap: 6 }}>
                <button
                  type="button"
                  className={`btn ${draft.authMode === "codex-login" ? "primary" : ""}`}
                  style={{ flex: 1, justifyContent: "center" }}
                  onClick={() => update("authMode", "codex-login")}
                >
                  ✨ 免 Key · ChatGPT 登录额度
                </button>
                <button
                  type="button"
                  className={`btn ${draft.authMode === "api-key" ? "primary" : ""}`}
                  style={{ flex: 1, justifyContent: "center" }}
                  onClick={() => update("authMode", "api-key")}
                >
                  🔑 自定义 API Key
                </button>
              </div>
            </div>

            {draft.authMode === "codex-login" ? (
              <div
                style={{
                  padding: "9px 11px",
                  borderRadius: 12,
                  fontSize: 12,
                  lineHeight: 1.5,
                  background: codexStatus?.ready
                    ? "rgba(46, 204, 113, 0.12)"
                    : "rgba(255, 159, 67, 0.14)",
                  border: `1px solid ${codexStatus?.ready ? "#7bed9f" : "#f6b93b"}`,
                }}
              >
                <div style={{ fontWeight: 700, display: "flex", alignItems: "center", gap: 5 }}>
                  <CheckCircle2 size={14} />
                  {codexStatus ? codexStatus.message : "正在检测本机 ChatGPT 桌面版登录状态..."}
                </div>
                {codexStatus?.cliPath && (
                  <div className="field-hint" style={{ marginTop: 3 }}>
                    通道: {codexStatus.cliPath}
                  </div>
                )}
              </div>
            ) : (
              <>
                <div className="field-group">
                  <label className="field-label">API Base URL（兼容 OpenAI 格式）</label>
                  <input
                    className="text-field"
                    type="text"
                    value={draft.apiBaseUrl}
                    placeholder="https://api.openai.com/v1"
                    onChange={(e) => update("apiBaseUrl", e.target.value)}
                  />
                </div>

                <div className="field-group">
                  <label className="field-label">API Key</label>
                  <input
                    className="text-field"
                    type="password"
                    value={draft.apiKey}
                    placeholder="sk-..."
                    onChange={(e) => update("apiKey", e.target.value)}
                  />
                </div>

                <div className="field-group">
                  <label className="field-label">对话与多模态模型</label>
                  <input
                    className="text-field"
                    type="text"
                    list="vpet-chat-models"
                    value={draft.chatModel}
                    placeholder="gpt-4o-mini"
                    onChange={(e) => update("chatModel", e.target.value)}
                  />
                  <datalist id="vpet-chat-models">
                    <option value="gpt-4o-mini" />
                    <option value="gpt-4o" />
                    <option value="gpt-4.1-mini" />
                    <option value="gpt-4.1" />
                  </datalist>
                </div>
              </>
            )}

            <div className="field-group">
              <label className="field-label">角色性格与提示词</label>
              <textarea
                className="textarea-field"
                value={draft.customPersona}
                onChange={(e) => update("customPersona", e.target.value)}
              />
            </div>

            <label className="row-inline" style={{ fontSize: 12.5, cursor: "pointer" }}>
              <span>截屏提问时暂时隐藏桌宠自身</span>
              <input
                type="checkbox"
                checked={draft.hidePetOnScreenshot}
                onChange={(e) => update("hidePetOnScreenshot", e.target.checked)}
              />
            </label>
          </>
        )}

        {tab === "voice" && (
          <>
            <label className="row-inline" style={{ fontSize: 13, fontWeight: 600, cursor: "pointer" }}>
              <span>启用桌宠回复语音播报</span>
              <input
                type="checkbox"
                checked={draft.ttsEnabled}
                onChange={(e) => update("ttsEnabled", e.target.checked)}
              />
            </label>

            <div className="field-hint" style={{ lineHeight: 1.45 }}>
              • 未填 API Key 时：自动使用本机零延迟语音合成与系统听写（完全免费、免 Key）。
              <br />• 填写 OpenAI API Key 后：自动升级为 OpenAI <code>{draft.ttsModel}</code> 高表现力神经语音！
            </div>

            <div className="field-group">
              <label className="field-label">OpenAI 语音合成模型 (可选)</label>
              <input
                className="text-field"
                type="text"
                list="vpet-tts-models"
                value={draft.ttsModel}
                onChange={(e) => update("ttsModel", e.target.value)}
              />
              <datalist id="vpet-tts-models">
                <option value="gpt-4o-mini-tts" />
                <option value="tts-1" />
                <option value="tts-1-hd" />
              </datalist>
            </div>

            <div className="field-group">
              <label className="field-label">OpenAI 音色选择</label>
              <div className="row-inline">
                <select
                  className="select-field"
                  value={draft.ttsVoice}
                  onChange={(e) => update("ttsVoice", e.target.value as OpenAIVoice)}
                >
                  {VOICE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn"
                  style={{ flexShrink: 0 }}
                  onClick={() => onTestVoice(draft)}
                >
                  <Volume2 size={14} />
                  试听
                </button>
              </div>
            </div>
          </>
        )}

        {tab === "mod" && (
          <>
            <div className="field-group">
              <label className="field-label">
                <span>独立桌宠显示大小</span>
                <span>{Math.round(draft.petScale * 100)}%</span>
              </label>
              <input
                type="range"
                min={0.42}
                max={0.78}
                step={0.02}
                value={draft.petScale}
                onChange={(e) => update("petScale", Number(e.target.value))}
              />
            </div>

            {exportNotice && (
              <div
                style={{
                  padding: "8px 10px",
                  borderRadius: 10,
                  fontSize: 12,
                  lineHeight: 1.45,
                  background: exportNotice.startsWith("✅")
                    ? "rgba(46, 204, 113, 0.14)"
                    : "rgba(255, 92, 119, 0.14)",
                }}
              >
                {exportNotice}
              </div>
            )}

            <div className="field-group">
              <div className="field-label">
                <span>VPet 角色与 Mod ({loadedPets.length})</span>
                <button
                  type="button"
                  className="btn"
                  onClick={handleAddModFolder}
                  disabled={scanning}
                >
                  <FolderPlus size={13} />
                  {scanning ? "扫描中..." : "导入 Mod 目录"}
                </button>
              </div>
              <span className="field-hint">
                可将任意 VPet Mod 一键转换成 ChatGPT 桌面版「迷你界面和智能伙伴」标准精灵图
              </span>

              {loadedPets.map((pet) => (
                <div
                  key={pet.petId}
                  className={`mod-card ${draft.selectedPetId === pet.petId ? "active" : ""}`}
                  onClick={() => update("selectedPetId", pet.petId)}
                >
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontWeight: 700, fontSize: 13 }}>
                      {pet.config.petName}{" "}
                      <span style={{ fontWeight: 400, fontSize: 11.5, color: "#8d7768" }}>
                        ({pet.modManifest.modName})
                      </span>
                    </div>
                    <div className="field-hint">
                      作者: {pet.modManifest.author} · 动画组: {pet.clips.length}
                    </div>
                  </div>

                  <button
                    type="button"
                    className="btn"
                    style={{ fontSize: 11.5, padding: "4px 8px", flexShrink: 0 }}
                    disabled={exportingPetId === pet.petId}
                    onClick={(e) => handleExportToCodex(e, pet)}
                    title="转换并安装到 ~/.codex/pets/，在 ChatGPT 桌面版智能伙伴中直接使用"
                  >
                    <Sparkles size={12} />
                    {exportingPetId === pet.petId ? "生成中..." : "装入 ChatGPT 伙伴"}
                  </button>
                </div>
              ))}
            </div>

            {draft.customModPaths.length > 0 && (
              <div className="field-group">
                <label className="field-label">外部 Mod 搜索路径</label>
                {draft.customModPaths.map((p) => (
                  <div key={p} className="row-inline mod-card" style={{ cursor: "default" }}>
                    <span
                      style={{
                        fontSize: 11.5,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                      title={p}
                    >
                      {p}
                    </span>
                    <button
                      type="button"
                      className="speech-icon-btn"
                      onClick={() => handleRemoveModFolder(p)}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>

      <div className="settings-footer">
        <button type="button" className="btn" onClick={handleQuitApp} title="退出桌宠程序">
          <Power size={13} />
          退出桌宠
        </button>
        <div style={{ display: "flex", gap: 8 }}>
          <button type="button" className="btn" onClick={onClose}>
            取消
          </button>
          <button type="button" className="btn primary" onClick={handleSaveAndClose}>
            保存设置
          </button>
        </div>
      </div>
    </div>
  );
};
