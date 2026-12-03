import {
  LpsLine,
  PetMood,
  VPetConfig,
  VPetModManifest,
  parseLpsDocument,
  parseModManifest,
  parsePetConfig,
} from "./lpsParser";

/**
 * Exact GraphType enum matching LorisYounger/VPet GraphInfo.cs
 */
export const GRAPH_TYPES = [
  "Common",
  "Raised_Dynamic",
  "Raised_Static",
  "Move",
  "Default",
  "Touch_Head",
  "Touch_Body",
  "Idel",
  "Sleep",
  "Say",
  "StateONE",
  "StateTWO",
  "StartUP",
  "Shutdown",
  "Work",
  "Switch_Up",
  "Switch_Down",
  "Switch_Thirsty",
  "Switch_Hunger",
  "SideHide_Left_Main",
  "SideHide_Left_Rise",
  "SideHide_Right_Main",
  "SideHide_Right_Rise",
] as const;

export type GraphType = (typeof GRAPH_TYPES)[number];

export type AnimatType = "Single" | "A_Start" | "B_Loop" | "C_End";

export interface ScannedAnimDir {
  relPath: string;
  absPath: string;
  infoLps: string | null;
  pngFiles: string[];
}

export interface ScannedPet {
  petId: string;
  lpsFileName: string;
  lpsContent: string;
  petRootAbs: string;
  animDirs: ScannedAnimDir[];
}

export interface ScannedMod {
  modId: string;
  modPath: string;
  infoLps: string;
  iconPath: string | null;
  pets: ScannedPet[];
}

export interface AnimFrameSpec {
  filePath: string;
  durationMs: number;
}

export interface AnimClip {
  id: string;
  graphType: GraphType;
  name: string;
  animat: AnimatType;
  mood: PetMood;
  isLoop: boolean;
  sourceRelPath: string;
  frames: AnimFrameSpec[];
}

export interface LoadedPetModel {
  petId: string;
  modId: string;
  petRootAbs: string;
  modManifest: VPetModManifest;
  iconPath: string | null;
  config: VPetConfig;
  clips: AnimClip[];
  /** Quick lookup: `${graphType}::${name}` -> clips */
  byTypeAndName: Map<string, AnimClip[]>;
  /** Quick lookup: `graphType` -> distinct action names */
  namesByType: Map<GraphType, string[]>;
}

const GRAPH_TYPE_TOKENS: Array<{ type: GraphType; tokens: string[] }> = GRAPH_TYPES.map((t) => ({
  type: t,
  tokens: t.toLowerCase().split("_"),
}));

export function normalizeMood(raw?: string): PetMood | null {
  if (!raw) return null;
  const s = raw.trim().toLowerCase();
  if (s === "happy") return "Happy";
  if (s === "nomal" || s === "normal") return "Nomal";
  if (s === "poorcondition" || s === "poor" || s === "angry" || s === "sad") return "PoorCondition";
  if (s === "ill" || s === "sick") return "Ill";
  return null;
}

function matchGraphTypeFromName(raw?: string): GraphType | null {
  if (!raw) return null;
  const lower = raw.trim().toLowerCase();
  const found = GRAPH_TYPES.find((g) => g.toLowerCase() === lower);
  return found ?? null;
}

function matchAnimatFromName(raw?: string): AnimatType | null {
  if (!raw) return null;
  const lower = raw.trim().toLowerCase();
  if (lower === "single") return "Single";
  if (lower === "a_start" || lower === "a" || lower === "start") return "A_Start";
  if (lower === "b_loop" || lower === "b" || lower === "loop") return "B_Loop";
  if (lower === "c_end" || lower === "c" || lower === "end") return "C_End";
  return null;
}

function removeFirstToken(arr: string[], target: string): boolean {
  const idx = arr.indexOf(target);
  if (idx >= 0) {
    arr.splice(idx, 1);
    return true;
  }
  return false;
}

/**
 * Port of VPet's `GraphInfo(FileSystemInfo path, ILine info)` (GraphInfo.cs lines 50-153)
 */
export function parseGraphInfoFromPath(
  relPath: string,
  lineInfo?: LpsLine
): {
  graphType: GraphType;
  name: string;
  animat: AnimatType;
  mood: PetMood;
  isLoop: boolean;
} {
  const pathTokens = relPath
    .toLowerCase()
    .replace(/[\\/]/g, "_")
    .split("_")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  // 1. ModeType
  let mood = normalizeMood(lineInfo?.subs["mode"]);
  if (!mood) {
    if (removeFirstToken(pathTokens, "happy")) {
      mood = "Happy";
    } else if (removeFirstToken(pathTokens, "nomal") || removeFirstToken(pathTokens, "normal")) {
      mood = "Nomal";
    } else if (removeFirstToken(pathTokens, "poorcondition")) {
      mood = "PoorCondition";
    } else if (removeFirstToken(pathTokens, "ill")) {
      mood = "Ill";
    } else {
      mood = "Nomal";
    }
  }

  // 2. GraphType
  let graphType = matchGraphTypeFromName(lineInfo?.subs["graph"]);
  if (!graphType) {
    graphType = "Common";
    for (const candidate of GRAPH_TYPE_TOKENS) {
      if (candidate.type === "Common") continue;
      const firstIdx = pathTokens.indexOf(candidate.tokens[0]);
      if (firstIdx >= 0 && firstIdx + candidate.tokens.length <= pathTokens.length) {
        let isMatch = true;
        for (let b = 1; b < candidate.tokens.length; b++) {
          if (pathTokens[firstIdx + b] !== candidate.tokens[b]) {
            isMatch = false;
            break;
          }
        }
        if (isMatch) {
          graphType = candidate.type;
          pathTokens.splice(firstIdx, candidate.tokens.length);
          break;
        }
      }
    }
  }

  // 3. AnimatType
  let animat = matchAnimatFromName(lineInfo?.subs["animat"]);
  if (!animat) {
    if (removeFirstToken(pathTokens, "a") || removeFirstToken(pathTokens, "start")) {
      animat = "A_Start";
    } else if (removeFirstToken(pathTokens, "b") || removeFirstToken(pathTokens, "loop")) {
      animat = "B_Loop";
    } else if (removeFirstToken(pathTokens, "c") || removeFirstToken(pathTokens, "end")) {
      animat = "C_End";
    } else if (removeFirstToken(pathTokens, "single")) {
      animat = "Single";
    } else {
      animat = "Single";
    }
  }

  // 4. Name
  let name = (lineInfo?.info || "").trim().toLowerCase();
  if (!name) {
    while (pathTokens.length > 0) {
      const last = pathTokens[pathTokens.length - 1];
      if (!Number.isNaN(Number(last)) || last.startsWith("~")) {
        pathTokens.pop();
      } else {
        break;
      }
    }
    if (pathTokens.length > 0) {
      name = pathTokens[pathTokens.length - 1];
    }
  }
  if (!name) {
    name = graphType.toLowerCase();
  }

  const explicitLoop =
    lineInfo?.subs["loop"]?.toLowerCase() === "true" || lineInfo?.subs["loop"] === "1";
  const isLoop =
    explicitLoop ||
    animat === "B_Loop" ||
    graphType === "Default" ||
    graphType === "Raised_Dynamic";

  return { graphType, name, animat, mood, isLoop };
}

export function parseFrameDurationMs(fileName: string): number {
  const dotIdx = fileName.lastIndexOf(".");
  const stem = dotIdx >= 0 ? fileName.slice(0, dotIdx) : fileName;
  const underIdx = stem.lastIndexOf("_");
  if (underIdx >= 0) {
    const num = Number.parseInt(stem.slice(underIdx + 1), 10);
    if (Number.isFinite(num) && num >= 16 && num <= 10000) {
      return num;
    }
  }
  return 125;
}

function joinFsPath(dir: string, file: string): string {
  const sep = dir.includes("\\") ? "\\" : "/";
  return dir.endsWith(sep) ? `${dir}${file}` : `${dir}${sep}${file}`;
}

export function buildLoadedPets(mods: ScannedMod[]): LoadedPetModel[] {
  const models: LoadedPetModel[] = [];

  for (const mod of mods) {
    const modManifest = parseModManifest(mod.infoLps, mod.modId);

    for (const pet of mod.pets) {
      const config = parsePetConfig(pet.lpsContent);
      const dirByRel = new Map<string, ScannedAnimDir>();
      for (const d of pet.animDirs) {
        dirByRel.set(d.relPath.toLowerCase(), d);
      }

      const handledDirs = new Set<string>();
      const clips: AnimClip[] = [];

      // First pass: directories with explicit info.lps (matching PetLoader.cs lines 82-112)
      for (const dir of pet.animDirs) {
        if (!dir.infoLps) continue;
        const lines = parseLpsDocument(dir.infoLps);
        for (const line of lines) {
          const kind = line.name.toLowerCase();
          if (kind !== "pnganimation" && kind !== "picture") continue;

          const subRel = (line.subs["path"] || "").replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
          const targetRel = subRel
            ? dir.relPath
              ? `${dir.relPath}/${subRel}`
              : subRel
            : dir.relPath;
          const targetDir = dirByRel.get(targetRel.toLowerCase()) ?? dir;

          if (targetDir.pngFiles.length === 0) continue;
          handledDirs.add(targetDir.relPath.toLowerCase());

          const meta = parseGraphInfoFromPath(targetDir.relPath, line);
          clips.push({
            id: `${pet.petId}::${targetDir.relPath}::${clips.length}`,
            ...meta,
            sourceRelPath: targetDir.relPath,
            frames: targetDir.pngFiles.map((f) => ({
              filePath: joinFsPath(targetDir.absPath, f),
              durationMs: parseFrameDurationMs(f),
            })),
          });
        }
      }

      // Second pass: auto-discovered leaf PNG sequence directories
      for (const dir of pet.animDirs) {
        if (dir.pngFiles.length === 0) continue;
        if (handledDirs.has(dir.relPath.toLowerCase())) continue;

        // Skip layered Eat/Drink/Gift back_lay/front_lay helper folders unless explicitly requested
        const lowerRel = dir.relPath.toLowerCase();
        if (lowerRel.endsWith("/back_lay") || lowerRel.endsWith("/front_lay")) {
          continue;
        }

        const meta = parseGraphInfoFromPath(dir.relPath);
        clips.push({
          id: `${pet.petId}::${dir.relPath}`,
          ...meta,
          sourceRelPath: dir.relPath,
          frames: dir.pngFiles.map((f) => ({
            filePath: joinFsPath(dir.absPath, f),
            durationMs: parseFrameDurationMs(f),
          })),
        });
      }

      const byTypeAndName = new Map<string, AnimClip[]>();
      const namesByType = new Map<GraphType, Set<string>>();

      for (const clip of clips) {
        const key = `${clip.graphType}::${clip.name}`;
        const list = byTypeAndName.get(key) ?? [];
        list.push(clip);
        byTypeAndName.set(key, list);

        const set = namesByType.get(clip.graphType) ?? new Set<string>();
        set.add(clip.name);
        namesByType.set(clip.graphType, set);
      }

      const namesMap = new Map<GraphType, string[]>();
      for (const [gt, set] of namesByType.entries()) {
        namesMap.set(gt, Array.from(set));
      }

      if (clips.length > 0) {
        models.push({
          petId: pet.petId,
          modId: mod.modId,
          petRootAbs: pet.petRootAbs,
          modManifest,
          iconPath: mod.iconPath,
          config,
          clips,
          byTypeAndName,
          namesByType: namesMap,
        });
      }
    }
  }

  return models;
}
