import React, { useEffect, useState } from "react";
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
  X,
} from "lucide-react";
import { TriggerAction } from "../ai/personaPrompt";
import { PetMood } from "../vpet/lpsParser";

interface RadialMenuProps {
  open: boolean;
  drawerOnlyOpen?: boolean;
  autoWalk: boolean;
  isSleeping: boolean;
  isSitting: boolean;
  isRecording: boolean;
  isMobileMode?: boolean;
  mood: PetMood;
  onOpenChat: () => void;
  onInspectScreen: () => void;
  onVoiceTalk: () => void;
  onTriggerAction: (action: TriggerAction, fromUserClick?: boolean) => void;
  onChangeMood: (mood: PetMood) => void;
  onToggleWalk: () => void;
  onOpenSettings: () => void;
  onClose: () => void;
  onCloseDrawerOnly?: () => void;
}

const ACTION_BUTTONS: Array<{ action: TriggerAction; label: string }> = [
  { action: "touch_head", label: "👋 摸头" },
  { action: "touch_body", label: "💃 转圈" },
  { action: "pinch", label: "🤏 捏脸" },
  { action: "love520", label: "💖 比心" },
  { action: "bubbles", label: "🫧 吹泡泡" },
  { action: "dance", label: "🎵 跳舞" },
  { action: "tennis", label: "🎾 打网球" },
  { action: "meow", label: "🐾 喵喵" },
  { action: "amusement", label: "🎠 玩耍" },
  { action: "look", label: "👀 张望" },
  { action: "squat", label: "🧎‍♀️ 蹲画圈" },
  { action: "crawl", label: "🐛 爬行" },
  { action: "climb", label: "🧗‍♀️ 攀爬" },
  { action: "yawn", label: "🥱 伸懒腰" },
  { action: "boring", label: "😮‍💨 叹气" },
  { action: "hungry", label: "🍙 肚子饿" },
  { action: "thirsty", label: "🧋 想喝水" },
];

export const RadialMenu: React.FC<RadialMenuProps> = ({
  open,
  drawerOnlyOpen = false,
  autoWalk,
  isSleeping,
  isSitting,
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
  onCloseDrawerOnly,
}) => {
  const [showActions, setShowActions] = useState(false);

  useEffect(() => {
    if (!open) {
      setShowActions(false);
    }
  }, [open]);

  if (!open && !drawerOnlyOpen) return null;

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
      label: "全部动作",
      icon: <Sparkles size={14} />,
      x: "78%",
      y: "34%",
      active: showActions || drawerOnlyOpen,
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
      label: isSleeping ? "叫醒" : "睡觉",
      icon: <Moon size={14} />,
      x: "20%",
      y: "58%",
      active: isSleeping,
      onClick: () => {
        onClose();
        onTriggerAction("sleep", true);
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

  const drawerVisible = showActions || drawerOnlyOpen;

  return (
    <div className="radial-menu" data-ui-interactive="true">
      {open &&
        items.map((item) => (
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

      {drawerVisible && (
        <div className="action-drawer ui-interactive" data-ui-interactive="true">
          <div
            style={{
              width: "100%",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              padding: "0 4px 2px",
              fontSize: 11.5,
              fontWeight: 700,
              color: "#7a6354",
            }}
          >
            <span>✨ 互动动作库（共 19 种）</span>
            <button
              type="button"
              className="speech-icon-btn"
              onClick={() => {
                setShowActions(false);
                onCloseDrawerOnly?.();
              }}
              title="收起动作面板"
            >
              <X size={13} />
            </button>
          </div>

          {ACTION_BUTTONS.map(({ action, label }) => (
            <button
              key={action}
              type="button"
              className="mini-chip"
              onClick={() => onTriggerAction(action, true)}
            >
              {label}
            </button>
          ))}

          <button
            type="button"
            className={`mini-chip ${isSitting ? "selected" : ""}`}
            onClick={() => onTriggerAction("sit", true)}
          >
            {isSitting ? "🪑 站起来" : "🪑 乖巧坐下"}
          </button>

          <button
            type="button"
            className={`mini-chip ${isSleeping ? "selected" : ""}`}
            onClick={() => onTriggerAction("sleep", true)}
          >
            {isSleeping ? "☀️ 叫醒" : "💤 睡觉"}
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
