import { PetMood } from "../vpet/lpsParser";

export type SayStyle = "self" | "shining" | "shy" | "serious";

export type TriggerAction =
  | "none"
  | "touch_head"
  | "touch_body"
  | "pinch"
  | "dance"
  | "meow"
  | "yawn"
  | "sleep";

export interface PetEmotionDirective {
  mood?: PetMood;
  sayStyle: SayStyle;
  action: TriggerAction;
}

export function buildSystemPrompt(params: {
  petName: string;
  petIntro: string;
  currentMood: PetMood;
  customPersona: string;
}): string {
  const moodLabel: Record<PetMood, string> = {
    Happy: "开心元气",
    Nomal: "平静日常",
    PoorCondition: "有点小委屈/傲娇不爽",
    Ill: "疲惫虚弱",
  };

  return `${params.customPersona}

【当前角色信息】
- 名字：${params.petName}
- 设定：${params.petIntro || "桌面虚拟伙伴"}
- 当前状态：${moodLabel[params.currentMood]}

【动作与表情控制协议（严格遵守）】
你每次回复的**最开头**必须先输出一个方括号控制标签，格式如下（不要加代码块）：
[mood:<happy|normal|poor|ill>|say:<self|shining|shy|serious>|action:<none|dance|meow|yawn|sleep>]
紧接着直接输出你要对用户说的话。

字段含义：
- mood：你此刻的心情（happy=开心，normal=正常，poor=傲娇生气/吐槽/委屈，ill=困倦生病）
- say：说话时的表情姿态（shining=兴奋双眼发光，shy=害羞脸红，serious=认真讲解/看屏幕分析，self=自然聊天）
- action：说完话后的附加小动作（平时填 none；特别庆祝/想跳舞填 dance；卖萌喵喵叫填 meow；犯困打哈欠填 yawn；用户让你去睡觉休息填 sleep）

示例：
[mood:happy|say:shining|action:meow]哇！被你摸头好开心呀，今天写代码顺利吗？`;
}

export function parseStreamDirective(rawText: string): {
  directive: PetEmotionDirective | null;
  visibleText: string;
  pendingTag: boolean;
} {
  const trimmedStart = rawText.trimStart();
  if (!trimmedStart.startsWith("[")) {
    return { directive: null, visibleText: rawText, pendingTag: false };
  }

  const closeIdx = trimmedStart.indexOf("]");
  if (closeIdx < 0) {
    // Still streaming the opening tag if short
    if (trimmedStart.length < 80) {
      return { directive: null, visibleText: "", pendingTag: true };
    }
    return { directive: null, visibleText: rawText, pendingTag: false };
  }

  const tagBody = trimmedStart.slice(1, closeIdx);
  const rest = trimmedStart.slice(closeIdx + 1).replace(/^\s+/, "");

  let mood: PetMood | undefined;
  let sayStyle: SayStyle = "self";
  let action: TriggerAction = "none";

  for (const part of tagBody.split("|")) {
    const [kRaw, vRaw] = part.split(":");
    if (!kRaw || !vRaw) continue;
    const k = kRaw.trim().toLowerCase();
    const v = vRaw.trim().toLowerCase();

    if (k === "mood") {
      if (v === "happy") mood = "Happy";
      else if (v === "normal" || v === "nomal") mood = "Nomal";
      else if (v === "poor" || v === "poorcondition" || v === "angry") mood = "PoorCondition";
      else if (v === "ill" || v === "sick") mood = "Ill";
    } else if (k === "say") {
      if (v === "shining" || v === "shy" || v === "serious" || v === "self") {
        sayStyle = v;
      }
    } else if (k === "action") {
      if (
        v === "none" ||
        v === "touch_head" ||
        v === "touch_body" ||
        v === "pinch" ||
        v === "dance" ||
        v === "meow" ||
        v === "yawn" ||
        v === "sleep"
      ) {
        action = v;
      }
    }
  }

  return {
    directive: { mood, sayStyle, action },
    visibleText: rest,
    pendingTag: false,
  };
}
