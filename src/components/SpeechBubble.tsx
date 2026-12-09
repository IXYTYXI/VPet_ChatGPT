import React, { useEffect, useRef, useState } from "react";
import { Camera, Mic, Send, Square, Volume2, VolumeX, X } from "lucide-react";
import { PetMood } from "../vpet/lpsParser";

interface SpeechBubbleProps {
  petName: string;
  mood: PetMood;
  message: string;
  statusHint: string | null;
  chatOpen: boolean;
  isBusy: boolean;
  isRecording: boolean;
  ttsEnabled: boolean;
  isMobileMode?: boolean;
  photoTriggerTick?: number;
  onCloseMessage: () => void;
  onCloseChat: () => void;
  onToggleTts: () => void;
  onSendText: (text: string, includeScreen: boolean, customImageDataUrl?: string) => void;
  onToggleVoiceRecord: () => void;
  onInputFocusChange: (focused: boolean) => void;
}

const MOOD_TEXT: Record<PetMood, string> = {
  Happy: "✨ 开心",
  Nomal: "🙂 日常",
  PoorCondition: "💢 傲娇",
  Ill: "🤒 疲惫",
};

async function compressImageToDataUrl(file: File, maxEdge = 1280): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("读取图片失败"));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("解码图片失败"));
    el.src = dataUrl;
  });

  const scale = Math.min(1, maxEdge / Math.max(img.width || 1, img.height || 1));
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return dataUrl;
  ctx.drawImage(img, 0, 0, w, h);
  return canvas.toDataURL("image/jpeg", 0.8);
}

export const SpeechBubble: React.FC<SpeechBubbleProps> = ({
  petName,
  mood,
  message,
  statusHint,
  chatOpen,
  isBusy,
  isRecording,
  ttsEnabled,
  isMobileMode = false,
  photoTriggerTick = 0,
  onCloseMessage,
  onCloseChat,
  onToggleTts,
  onSendText,
  onToggleVoiceRecord,
  onInputFocusChange,
}) => {
  const [draft, setDraft] = useState("");
  const [attachScreen, setAttachScreen] = useState(false);
  const [pickedPhotoUrl, setPickedPhotoUrl] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (photoTriggerTick > 0 && isMobileMode) {
      fileInputRef.current?.click();
    }
  }, [photoTriggerTick, isMobileMode]);

  const showBubble = Boolean(message || statusHint);
  const hasAttachment = isMobileMode ? Boolean(pickedPhotoUrl) : attachScreen;

  const handlePickFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const compressed = await compressImageToDataUrl(file);
      setPickedPhotoUrl(compressed);
    } catch {
      // Ignore invalid image
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isBusy) return;
    const trimmed = draft.trim();
    if (!trimmed && !hasAttachment) return;
    if (isMobileMode) {
      onSendText(trimmed, Boolean(pickedPhotoUrl), pickedPhotoUrl ?? undefined);
      setPickedPhotoUrl(null);
    } else {
      onSendText(trimmed, attachScreen);
      setAttachScreen(false);
    }
    setDraft("");
  };

  if (!showBubble && !chatOpen) return null;

  return (
    <div className="speech-area ui-interactive" data-ui-interactive="true">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        style={{ display: "none" }}
        onChange={handlePickFile}
      />

      {showBubble && (
        <div className="speech-bubble">
          <div className="speech-header">
            <div className="speech-badge-group">
              <span className="pet-name-pill">{petName}</span>
              <span className="mood-pill">{MOOD_TEXT[mood]}</span>
            </div>
            <div className="speech-badge-group">
              <button
                type="button"
                className="speech-icon-btn"
                title={ttsEnabled ? "已开启语音播报" : "已静音"}
                onClick={onToggleTts}
              >
                {ttsEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
              </button>
              {!isBusy && (
                <button
                  type="button"
                  className="speech-icon-btn"
                  title="收起气泡"
                  onClick={onCloseMessage}
                >
                  <X size={14} />
                </button>
              )}
            </div>
          </div>
          <div className="speech-content">{statusHint || message}</div>
        </div>
      )}

      {chatOpen && isMobileMode && pickedPhotoUrl && (
        <div className="attached-photo-chip">
          <img src={pickedPhotoUrl} alt="已选图片" className="attached-photo-thumb" />
          <span>已附带照片/截图</span>
          <button
            type="button"
            className="speech-icon-btn"
            onClick={() => setPickedPhotoUrl(null)}
            title="移除图片"
          >
            <X size={13} />
          </button>
        </div>
      )}

      {chatOpen && (
        <form className="chat-bar" onSubmit={handleSubmit}>
          <input
            className="chat-input"
            type="text"
            value={draft}
            disabled={isBusy || isRecording}
            placeholder={
              isRecording
                ? "正在录音，再点麦克风发送..."
                : hasAttachment
                  ? isMobileMode
                    ? "已附带照片，输入问题或直接点发送..."
                    : "已附带当前屏幕截图，输入问题或直接回车..."
                  : `和${petName}聊点什么...`
            }
            onChange={(e) => setDraft(e.target.value)}
            onFocus={() => onInputFocusChange(true)}
            onBlur={() => onInputFocusChange(false)}
            autoFocus={!isMobileMode}
          />

          <button
            type="button"
            className={`circle-btn ${hasAttachment ? "vision-on" : ""}`}
            title={
              isMobileMode
                ? "拍照或从手机相册选图提问"
                : attachScreen
                  ? "取消附带屏幕截图"
                  : "附带当前桌面截图提问"
            }
            onClick={() => {
              if (isMobileMode) {
                fileInputRef.current?.click();
              } else {
                setAttachScreen((v) => !v);
              }
            }}
            disabled={isBusy || isRecording}
          >
            <Camera size={15} />
          </button>

          <button
            type="button"
            className={`circle-btn ${isRecording ? "recording" : ""}`}
            title={isRecording ? "结束录音并发送" : "点击开始语音说话"}
            onClick={onToggleVoiceRecord}
            disabled={isBusy}
          >
            {isRecording ? <Square size={13} /> : <Mic size={15} />}
          </button>

          <button
            type="submit"
            className="circle-btn primary"
            title="发送"
            disabled={isBusy || isRecording || (!draft.trim() && !hasAttachment)}
          >
            <Send size={14} />
          </button>

          <button
            type="button"
            className="speech-icon-btn"
            title="关闭输入框"
            onClick={onCloseChat}
          >
            <X size={14} />
          </button>
        </form>
      )}
    </div>
  );
};
