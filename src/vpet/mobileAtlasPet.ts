import { PetMood, VPetConfig, VPetModManifest } from "./lpsParser";
import { AnimClip, AnimatType, GraphType, LoadedPetModel } from "./petLoader";

function makeAtlasFrames(row: number, count: number, durationMs = 135) {
  return Array.from({ length: count }, (_, col) => ({
    filePath: `atlas://${row}:${col}`,
    durationMs: col === count - 1 ? durationMs + 90 : durationMs,
  }));
}

/**
 * Builds an instant-loading HD `LoadedPetModel` backed by `./mobile-pet/spritesheet.png`
 * (34-row x 8-col grid of 192x208 RGBA frames) so Mobile PWA (iOS/Android), Native Android APK,
 * and Native iOS App support 25+ authentic VPet animations offline out-of-the-box!
 */
export function buildEmbeddedMobilePetModel(): LoadedPetModel {
  const modManifest: VPetModManifest = {
    modName: "内置口袋全动作包 (34态 HD)",
    author: "LorisYounger / VPet-GPT",
    intro: "内置 34 组高清萝莉斯独立动作精灵图（离线支持比心、吹泡泡、打网球、跳舞、捏脸、坐姿、睡觉、爬行等）",
    version: "0.3.1",
  };

  const config: VPetConfig = {
    id: "vup-mobile",
    petName: "萝莉斯",
    intro: "住在你手机与电脑桌面上的元气虚拟伙伴萝莉斯",
    relPath: "mobile-pet",
    tags: ["vup", "mobile", "pwa"],
    touchHead: { x: 105, y: 15, w: 290, h: 195 },
    touchBody: { x: 120, y: 220, w: 260, h: 250 },
    pinch: { x: 115, y: 130, w: 125, h: 95 },
    raisePoint: {
      Happy: { x: 250, y: 130 },
      Nomal: { x: 250, y: 130 },
      PoorCondition: { x: 250, y: 130 },
      Ill: { x: 250, y: 130 },
    },
    moves: [
      { graph: "walk.right", speedX: 14, speedY: 0, distance: 6, modeMask: 14 },
      { graph: "walk.left", speedX: -14, speedY: 0, distance: 6, modeMask: 14 },
      { graph: "crawl.right", speedX: 9, speedY: 0, distance: 5, modeMask: 14 },
      { graph: "crawl.left", speedX: -9, speedY: 0, distance: 5, modeMask: 14 },
    ],
  };

  const add = (
    clips: AnimClip[],
    graphType: GraphType,
    name: string,
    animat: AnimatType,
    mood: PetMood,
    row: number,
    count: number,
    durationMs = 135,
    isLoop = false
  ) => {
    clips.push({
      id: `mobile::${graphType}::${name}::${mood}::${animat}::r${row}`,
      graphType,
      name,
      animat,
      mood,
      isLoop: isLoop || animat === "B_Loop" || graphType === "Default",
      sourceRelPath: `row_${row}`,
      frames: makeAtlasFrames(row, count, durationMs),
    });
  };

  const clips: AnimClip[] = [];

  // Rows 0..3: 4 distinct Mood Idle Defaults!
  add(clips, "Default", "default", "Single", "Happy", 0, 6, 165, true);
  add(clips, "Default", "default", "Single", "Nomal", 1, 6, 180, true);
  add(clips, "Default", "default", "Single", "PoorCondition", 2, 8, 160, true);
  add(clips, "Default", "default", "Single", "Ill", 3, 6, 195, true);

  // Rows 4..9: Startup, Touch Head, Touch Body (Turn), Real Pinch, Raised Dynamic & Static
  add(clips, "StartUP", "startup", "Single", "Happy", 4, 8, 130);
  add(clips, "Touch_Head", "touch_head", "B_Loop", "Happy", 5, 8, 120);
  add(clips, "Touch_Body", "touch_body", "B_Loop", "Happy", 6, 8, 125);
  add(clips, "Common", "pinch", "B_Loop", "Happy", 7, 6, 130);
  add(clips, "Raised_Dynamic", "raised_dynamic", "Single", "Happy", 8, 8, 95, true);
  add(clips, "Raised_Static", "raised_static", "B_Loop", "Happy", 9, 6, 150, true);

  // Rows 10..23: Rich Interactive Actions & States!
  add(clips, "Common", "music", "B_Loop", "Happy", 10, 8, 125, true);
  add(clips, "Idel", "meow", "Single", "Happy", 11, 8, 135);
  add(clips, "Idel", "yawning", "Single", "Nomal", 12, 8, 150);
  add(clips, "Sleep", "sleep", "B_Loop", "Happy", 13, 6, 240, true);
  add(clips, "Idel", "bubbles", "B_Loop", "Happy", 14, 8, 145, true);
  add(clips, "Idel", "tennis", "B_Loop", "Happy", 15, 8, 115, true);
  add(clips, "Idel", "like520", "Single", "Happy", 16, 8, 135);
  add(clips, "Idel", "squat", "B_Loop", "Nomal", 17, 8, 150, true);
  add(clips, "Idel", "amusement", "B_Loop", "Happy", 18, 8, 125, true);
  add(clips, "Idel", "boring", "B_Loop", "Nomal", 19, 8, 165, true);
  add(clips, "Idel", "meowlook", "Single", "Happy", 20, 8, 140);
  add(clips, "StateONE", "state", "B_Loop", "Happy", 21, 8, 175, true);
  add(clips, "Switch_Hunger", "switch_hunger", "Single", "Nomal", 22, 8, 140);
  add(clips, "Switch_Thirsty", "switch_thirsty", "Single", "Nomal", 23, 8, 140);

  // Rows 24..28: Walk, Crawl, Climb
  add(clips, "Move", "walk.right", "B_Loop", "Happy", 24, 8, 115, true);
  add(clips, "Move", "walk.left", "B_Loop", "Happy", 25, 8, 115, true);
  add(clips, "Move", "crawl.right", "B_Loop", "Happy", 26, 8, 130, true);
  add(clips, "Move", "crawl.left", "B_Loop", "Happy", 27, 8, 130, true);
  add(clips, "Move", "climb.left", "B_Loop", "Happy", 28, 4, 145, true);

  // Rows 29..33: Think & 4 Say Styles
  add(clips, "Common", "think", "B_Loop", "Happy", 29, 6, 140, true);
  add(clips, "Say", "self", "B_Loop", "Nomal", 30, 6, 140, true);
  add(clips, "Say", "shining", "B_Loop", "Happy", 31, 6, 130, true);
  add(clips, "Say", "shy", "B_Loop", "Nomal", 32, 5, 150, true);
  add(clips, "Say", "serious", "B_Loop", "Nomal", 33, 4, 155, true);

  const byTypeAndName = new Map<string, AnimClip[]>();
  const namesByType = new Map<GraphType, string[]>();

  for (const clip of clips) {
    const key = `${clip.graphType}::${clip.name}`;
    const arr = byTypeAndName.get(key) ?? [];
    arr.push(clip);
    byTypeAndName.set(key, arr);

    const existing = namesByType.get(clip.graphType) ?? [];
    if (!existing.includes(clip.name)) {
      existing.push(clip.name);
      namesByType.set(clip.graphType, existing);
    }
  }

  return {
    petId: "builtin::mobile-loris",
    modId: "builtin_mobile",
    petRootAbs: "",
    modManifest,
    iconPath: "./icons/icon-192.png",
    config,
    clips,
    byTypeAndName,
    namesByType,
  };
}
