import React, { useState } from "react";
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
  onCloseMessage: () => void;
  onCloseChat: () => void;
  onToggleTts: () => void;
  onSendText: (text: string, includeScreen: boolean) => void;
  onToggleVoiceRecord: () => void;
  onInputFocusChange: (focused: boolean) => void;
}

const MOOD_TEXT: Record<PetMood, string> = {
  Happy: "✨ 开心",
  Nomal: "🙂 日常",
  PoorCondition: "💢 傲娇",
  Ill: "🤒 疲惫",
};

export const SpeechBubble: React.FC<SpeechBubbleProps> = ({
  petName,
  mood,
  message,
  statusHint,
  chatOpen,
  isBusy,
  isRecording,
  ttsEnabled,
  onCloseMessage,
  onCloseChat,
  onToggleTts,
  onSendText,
  onToggleVoiceRecord,
  onInputFocusChange,
}) => {
  const [draft, setDraft] = useState("");
  const [attachScreen, setAttachScreen] = useState(false);

  const showBubble = Boolean(message || statusHint);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isBusy) return;
    const trimmed = draft.trim();
    if (!trimmed && !attachScreen) return;
    onSendText(trimmed, attachScreen);
    setDraft("");
    setAttachScreen(false);
  };

  if (!showBubble && !chatOpen) return null;

  return (
    <div className="speech-area ui-interactive" data-ui-interactive="true">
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
                title={ttsEnabled ? "已开启 OpenAI 语音播报" : "已静音"}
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
                : attachScreen
                  ? "已附带当前屏幕截图，输入问题或直接回车..."
                  : `和${petName}聊点什么...`
            }
            onChange={(e) => setDraft(e.target.value)}
            onFocus={() => onInputFocusChange(true)}
            onBlur={() => onInputFocusChange(false)}
            autoFocus
          />

          <button
            type="button"
            className={`circle-btn ${attachScreen ? "vision-on" : ""}`}
            title={attachScreen ? "取消附带屏幕截图" : "附带当前桌面截图提问"}
            onClick={() => setAttachScreen((v) => !v)}
            disabled={isBusy || isRecording}
          >
            <Camera size={15} />
          </button>

          <button
            type="button"
            className={`circle-btn ${isRecording ? "recording" : ""}`}
            title={isRecording ? "结束录音并发送 (OpenAI 转写)" : "点击开始语音说话"}
            onClick={onToggleVoiceRecord}
            disabled={isBusy}
          >
            {isRecording ? <Square size={13} /> : <Mic size={15} />}
          </button>

          <button
            type="submit"
            className="circle-btn primary"
            title="发送"
            disabled={isBusy || isRecording || (!draft.trim() && !attachScreen)}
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
