import React, { useState } from "react";
import {
  Camera,
  Eye,
  Lock,
  MessageCircle,
  Mic,
  Moon,
  Settings,
  Sparkles,
  Unlock,
} from "lucide-react";
import { PetMood } from "../vpet/lpsParser";

interface RadialMenuProps {
  open: boolean;
  autoWalk: boolean;
  isSleeping: boolean;
  isRecording: boolean;
  isMobileMode?: boolean;
  mood: PetMood;
  onOpenChat: () => void;
  onInspectScreen: () => void;
  onVoiceTalk: () => void;
  onTriggerAction: (action: "touch_head" | "pinch" | "dance" | "meow" | "yawn" | "sleep") => void;
  onChangeMood: (mood: PetMood) => void;
  onToggleWalk: () => void;
  onOpenSettings: () => void;
  onClose: () => void;
}

export const RadialMenu: React.FC<RadialMenuProps> = ({
  open,
  autoWalk,
  isSleeping,
  isRecording,
  isMobileMode = false,
  mood,
  onOpenChat,
  onInspectScreen,
  onVoiceTalk,
  onTriggerAction,
  onChangeMood,
  onToggleWalk,
  onOpenSettings,
  onClose,
}) => {
  const [showActions, setShowActions] = useState(false);

  if (!open) return null;

  // Arrange items cleanly in an arc around the pet
  const items = [
    {
      label: "对话",
      icon: <MessageCircle size={14} />,
      x: "18%",
      y: "46%",
      onClick: () => {
        onClose();
        onOpenChat();
      },
    },
    {
      label: isMobileMode ? "拍照/识图" : "看屏幕",
      icon: isMobileMode ? <Camera size={14} /> : <Eye size={14} />,
      x: "22%",
      y: "34%",
      onClick: () => {
        onClose();
        onInspectScreen();
      },
    },
    {
      label: isRecording ? "停止录音" : "语音对讲",
      icon: <Mic size={14} />,
      x: "50%",
      y: "27%",
      active: isRecording,
      onClick: () => {
        onVoiceTalk();
      },
    },
    {
      label: "动作/心情",
      icon: <Sparkles size={14} />,
      x: "78%",
      y: "34%",
      active: showActions,
      onClick: () => setShowActions((s) => !s),
    },
    {
      label: autoWalk ? "自由漫步" : "已固定",
      icon: autoWalk ? <Unlock size={14} /> : <Lock size={14} />,
      x: "82%",
      y: "46%",
      active: !autoWalk,
      onClick: onToggleWalk,
    },
    {
      label: isSleeping ? "叫醒" : "休息",
      icon: <Moon size={14} />,
      x: "20%",
      y: "58%",
      active: isSleeping,
      onClick: () => {
        onClose();
        onTriggerAction("sleep");
      },
    },
    {
      label: "设置/Mod",
      icon: <Settings size={14} />,
      x: "80%",
      y: "58%",
      onClick: () => {
        onClose();
        onOpenSettings();
      },
    },
  ];

  return (
    <div className="radial-menu" data-ui-interactive="true">
      {items.map((item) => (
        <button
          key={item.label}
          type="button"
          className={`radial-item ui-interactive ${item.active ? "active-pill" : ""}`}
          data-ui-interactive="true"
          style={{
            left: item.x,
            top: item.y,
            transform: "translate(-50%, -50%)",
          }}
          onClick={item.onClick}
        >
          {item.icon}
          <span>{item.label}</span>
        </button>
      ))}

      {showActions && (
        <div className="action-drawer ui-interactive" data-ui-interactive="true">
          <button
            type="button"
            className="mini-chip"
            onClick={() => onTriggerAction("touch_head")}
          >
            👋 摸头
          </button>
          <button type="button" className="mini-chip" onClick={() => onTriggerAction("pinch")}>
            🤏 捏脸
          </button>
          <button type="button" className="mini-chip" onClick={() => onTriggerAction("dance")}>
            🎵 跳舞
          </button>
          <button type="button" className="mini-chip" onClick={() => onTriggerAction("meow")}>
            🐾 喵喵
          </button>
          <button type="button" className="mini-chip" onClick={() => onTriggerAction("yawn")}>
            🥱 哈欠
          </button>
          <div style={{ width: "100%", height: 1, background: "#f0d9c0", margin: "2px 0" }} />
          {(
            [
              ["Happy", "✨ 开心"],
              ["Nomal", "🙂 日常"],
              ["PoorCondition", "💢 傲娇"],
              ["Ill", "🤒 虚弱"],
            ] as Array<[PetMood, string]>
          ).map(([m, label]) => (
            <button
              key={m}
              type="button"
              className={`mini-chip ${mood === m ? "selected" : ""}`}
              onClick={() => onChangeMood(m)}
            >
              {label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
