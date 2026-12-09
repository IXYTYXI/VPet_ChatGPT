import { PetMood, VPetConfig, VPetModManifest } from "./lpsParser";
import { AnimClip, AnimatType, GraphType, LoadedPetModel } from "./petLoader";

function makeAtlasFrames(row: number, count: number, durationMs = 135) {
  return Array.from({ length: count }, (_, col) => ({
    filePath: `atlas://${row}:${col}`,
    durationMs: col === count - 1 ? durationMs + 100 : durationMs,
  }));
}

/**
 * Builds an instant-loading HD `LoadedPetModel` backed by `./mobile-pet/spritesheet.png`
 * (8x9 grid of 192x208 RGBA frames) so Mobile PWA (iOS/Android), Native Android APK,
 * and Native iOS App work offline out-of-the-box with zero filesystem setup!
 */
export function buildEmbeddedMobilePetModel(): LoadedPetModel {
  const modManifest: VPetModManifest = {
    modName: "内置口袋角色 (HD)",
    author: "LorisYounger / VPet-GPT",
    intro: "内置高清萝莉斯口袋桌宠包（支持离线 PWA / iOS / Android）",
    version: "0.3.0",
  };

  // Hitboxes scaled to the cropped 192x208 cell mapped into 500x500 logical coordinates
  const config: VPetConfig = {
    id: "vup-mobile",
    petName: "萝莉斯",
    intro: "住在你手机与电脑桌面上的元气虚拟伙伴萝莉斯",
    relPath: "mobile-pet",
    tags: ["vup", "mobile", "pwa"],
    touchHead: { x: 105, y: 15, w: 290, h: 195 },
    touchBody: { x: 120, y: 220, w: 260, h: 250 },
    pinch: { x: 115, y: 130, w: 120, h: 90 },
    raisePoint: {
      Happy: { x: 250, y: 130 },
      Nomal: { x: 250, y: 130 },
      PoorCondition: { x: 250, y: 130 },
      Ill: { x: 250, y: 130 },
    },
    moves: [
      { graph: "walk.right", speedX: 14, speedY: 0, distance: 6, modeMask: 14 },
      { graph: "walk.left", speedX: -14, speedY: 0, distance: 6, modeMask: 14 },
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
      id: `mobile::${graphType}::${name}::${mood}::${animat}`,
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

  // Row 0: Idle breathing (Happy & Nomal), Row 5: PoorCondition / Ill
  add(clips, "Default", "default", "Single", "Nomal", 0, 6, 180, true);
  add(clips, "Default", "default", "Single", "Happy", 0, 6, 165, true);
  add(clips, "Default", "default", "Single", "PoorCondition", 5, 8, 160, true);
  add(clips, "Default", "default", "Single", "Ill", 5, 8, 190, true);

  // Row 3: Waving / StartUP / Say::self
  add(clips, "StartUP", "startup", "Single", "Nomal", 3, 4, 150);
  add(clips, "Say", "self", "B_Loop", "Nomal", 3, 4, 145, true);

  // Row 4: Happy Jump / Touch_Head / Say::shining / Dance
  add(clips, "Touch_Head", "touch_head", "Single", "Happy", 4, 5, 135);
  add(clips, "Touch_Head", "touch_head", "Single", "Nomal", 4, 5, 135);
  add(clips, "Say", "shining", "B_Loop", "Happy", 4, 5, 135, true);
  add(clips, "Common", "music", "B_Loop", "Happy", 4, 5, 130, true);

  // Row 6: Shy / Touch_Body / Pinch / Sleep / Meow
  add(clips, "Touch_Body", "touch_body", "Single", "Nomal", 6, 6, 145);
  add(clips, "Common", "pinch", "Single", "Nomal", 5, 8, 130);
  add(clips, "Say", "shy", "B_Loop", "Nomal", 6, 6, 150, true);
  add(clips, "Idel", "meow", "Single", "Nomal", 6, 6, 150);
  add(clips, "Idel", "yawning", "Single", "Nomal", 0, 6, 180);
  add(clips, "Sleep", "sleep", "B_Loop", "Nomal", 6, 6, 240, true);

  // Row 7: Thinking, Row 8: Serious Review
  add(clips, "Common", "think", "B_Loop", "Nomal", 7, 6, 140, true);
  add(clips, "Say", "serious", "B_Loop", "Nomal", 8, 6, 150, true);

  // Row 1 & 2: Walk right / left & Raised Dynamic/Static
  add(clips, "Move", "walk.right", "B_Loop", "Nomal", 1, 8, 120, true);
  add(clips, "Move", "walk.left", "B_Loop", "Nomal", 2, 8, 120, true);
  add(clips, "Raised_Dynamic", "raised_dynamic", "Single", "Nomal", 4, 5, 110, true);
  add(clips, "Raised_Static", "raised_static", "B_Loop", "Nomal", 6, 6, 150, true);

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
