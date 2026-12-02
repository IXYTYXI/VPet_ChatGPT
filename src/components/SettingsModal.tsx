import React, { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { FolderPlus, Power, Trash2, Volume2, X } from "lucide-react";
import { AppSettings, OpenAIVoice } from "../ai/settings";
import { LoadedPetModel } from "../vpet/petLoader";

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

  React.useEffect(() => {
    if (open) setDraft(settings);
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
          🤖 ChatGPT 与视觉
        </button>
        <button
          type="button"
          className={`tab-btn ${tab === "voice" ? "active" : ""}`}
          onClick={() => setTab("voice")}
        >
          🎙️ OpenAI 语音
        </button>
        <button
          type="button"
          className={`tab-btn ${tab === "mod" ? "active" : ""}`}
          onClick={() => setTab("mod")}
        >
          🧩 形象与 Mod
        </button>
      </div>

      <div className="settings-body">
        {tab === "ai" && (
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
              <label className="field-label">
                <span>对话与多模态模型</span>
                <span className="field-hint">需支持图片输入以使用看屏幕功能</span>
              </label>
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
              <span>启用桌宠回复语音播报 (OpenAI Speech)</span>
              <input
                type="checkbox"
                checked={draft.ttsEnabled}
                onChange={(e) => update("ttsEnabled", e.target.checked)}
              />
            </label>

            <div className="field-group">
              <label className="field-label">
                <span>语音合成模型 (TTS)</span>
                <span className="field-hint">纯 OpenAI 语音模型</span>
              </label>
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
              <label className="field-label">音色选择 (Voice)</label>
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

            <div className="field-group">
              <label className="field-label">语音转文字模型 (STT 麦克风输入)</label>
              <input
                className="text-field"
                type="text"
                list="vpet-stt-models"
                value={draft.sttModel}
                onChange={(e) => update("sttModel", e.target.value)}
              />
              <datalist id="vpet-stt-models">
                <option value="gpt-4o-mini-transcribe" />
                <option value="gpt-4o-transcribe" />
                <option value="whisper-1" />
              </datalist>
            </div>
          </>
        )}

        {tab === "mod" && (
          <>
            <div className="field-group">
              <label className="field-label">
                <span>桌宠显示大小</span>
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

            <div className="field-group">
              <div className="field-label">
                <span>已加载的 VPet 角色 ({loadedPets.length})</span>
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
                支持选择任意含 info.lps 与 pet/ 序列帧的原版 VPet Mod 文件夹
              </span>

              {loadedPets.map((pet) => (
                <div
                  key={pet.petId}
                  className={`mod-card ${draft.selectedPetId === pet.petId ? "active" : ""}`}
                  onClick={() => update("selectedPetId", pet.petId)}
                >
                  <div>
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
                  <input
                    type="radio"
                    checked={draft.selectedPetId === pet.petId}
                    onChange={() => update("selectedPetId", pet.petId)}
                  />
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
