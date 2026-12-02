/**
 * LinePutScript (.lps) parser compatible with LorisYounger/VPet mod & pet configuration files.
 */

export interface LpsLine {
  name: string;
  info: string;
  subs: Record<string, string>;
}

export interface RectBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Point2D {
  x: number;
  y: number;
}

export type PetMood = "Happy" | "Nomal" | "PoorCondition" | "Ill";

export interface PetMoveRule {
  graph: string;
  speedX: number;
  speedY: number;
  distance: number;
  locateType?: string;
  modeMask: number;
}

export interface VPetConfig {
  id: string;
  petName: string;
  intro: string;
  relPath: string;
  tags: string[];
  touchHead: RectBox;
  touchBody: RectBox;
  pinch: RectBox;
  raisePoint: Record<PetMood, Point2D>;
  moves: PetMoveRule[];
}

export interface VPetModManifest {
  modName: string;
  author: string;
  intro: string;
  version: string;
}

function unescapeLps(text: string): string {
  return text
    .replace(/\/n/g, "\n")
    .replace(/\/r/g, "\r")
    .replace(/\/\|/g, "|");
}

export function parseLpsDocument(raw: string): LpsLine[] {
  const lines: LpsLine[] = [];
  if (!raw) return lines;

  for (const rawLine of raw.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("///") || trimmed.startsWith("//")) {
      continue;
    }

    const segments = trimmed.split(":|").filter((s) => s.trim().length > 0);
    if (segments.length === 0) continue;

    const first = segments[0];
    const hashIdx = first.indexOf("#");
    const name = (hashIdx >= 0 ? first.slice(0, hashIdx) : first).trim();
    const info = hashIdx >= 0 ? unescapeLps(first.slice(hashIdx + 1).trim()) : "";

    const subs: Record<string, string> = {};
    for (let i = 1; i < segments.length; i++) {
      const seg = segments[i];
      const idx = seg.indexOf("#");
      if (idx >= 0) {
        const k = seg.slice(0, idx).trim().toLowerCase();
        const v = unescapeLps(seg.slice(idx + 1).trim());
        if (k) subs[k] = v;
      } else {
        const k = seg.trim().toLowerCase();
        if (k) subs[k] = "";
      }
    }

    lines.push({ name, info, subs });
  }

  return lines;
}

export function getSubNum(line: LpsLine | undefined, key: string, fallback: number): number {
  if (!line) return fallback;
  const v = line.subs[key.toLowerCase()];
  if (v === undefined || v === "") return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

export function parseModManifest(infoLps: string, fallbackId: string): VPetModManifest {
  const lines = parseLpsDocument(infoLps);
  const head = lines.find((l) => l.name.toLowerCase() === "vupmod") ?? lines[0];
  const introLine = lines.find((l) => l.name.toLowerCase() === "intro");

  let modName = head?.info || fallbackId;
  const author = head?.subs["author"] || "Unknown";
  const version = head?.subs["ver"] || "1.0";
  let intro = head?.subs["intro"] || introLine?.info || "";

  // Localize to zh-Hans if available
  const zhLine = lines.find(
    (l) => l.name.toLowerCase() === "lang" && l.info.toLowerCase().startsWith("zh-hans")
  );
  if (zhLine) {
    if (zhLine.subs[modName.toLowerCase()]) {
      modName = zhLine.subs[modName.toLowerCase()];
    }
  }

  return { modName, author, intro, version };
}

export function parsePetConfig(petLps: string): VPetConfig {
  const lines = parseLpsDocument(petLps);
  const petHead = lines.find((l) => l.name.toLowerCase() === "pet") ?? lines[0];
  const tagLine = lines.find((l) => l.name.toLowerCase() === "tag");
  const headBoxLine = lines.find((l) => l.name.toLowerCase() === "touchhead");
  const bodyBoxLine = lines.find((l) => l.name.toLowerCase() === "touchbody");
  const pinchBoxLine = lines.find((l) => l.name.toLowerCase() === "pinch");
  const raiseLine = lines.find((l) => l.name.toLowerCase() === "raisepoint");

  const id = petHead?.info || "vup";
  const petName = petHead?.subs["petname"] || id;
  const intro = petHead?.subs["intor"] || petHead?.subs["intro"] || "";
  const relPath = petHead?.subs["path"] || id;
  const tags = tagLine?.info
    ? tagLine.info
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean)
    : [];

  // Coordinates in VPet's 500x500 logical canvas space
  const touchHead: RectBox = {
    x: getSubNum(headBoxLine, "px", 159),
    y: getSubNum(headBoxLine, "py", 16),
    w: getSubNum(headBoxLine, "sw", 189),
    h: getSubNum(headBoxLine, "sh", 178),
  };

  const touchBody: RectBox = {
    x: getSubNum(bodyBoxLine, "px", 166),
    y: getSubNum(bodyBoxLine, "py", 206),
    w: getSubNum(bodyBoxLine, "sw", 163),
    h: getSubNum(bodyBoxLine, "sh", 136),
  };

  const pinch: RectBox = {
    x: getSubNum(pinchBoxLine, "px", 149),
    y: getSubNum(pinchBoxLine, "py", 128),
    w: getSubNum(pinchBoxLine, "sw", 56),
    h: getSubNum(pinchBoxLine, "sh", 59),
  };

  const raisePoint: Record<PetMood, Point2D> = {
    Happy: {
      x: getSubNum(raiseLine, "happy_x", 290),
      y: getSubNum(raiseLine, "happy_y", 128),
    },
    Nomal: {
      x: getSubNum(raiseLine, "nomal_x", 290),
      y: getSubNum(raiseLine, "nomal_y", 128),
    },
    PoorCondition: {
      x: getSubNum(raiseLine, "poorcondition_x", 290),
      y: getSubNum(raiseLine, "poorcondition_y", 128),
    },
    Ill: {
      x: getSubNum(raiseLine, "ill_x", 225),
      y: getSubNum(raiseLine, "ill_y", 115),
    },
  };

  const moves: PetMoveRule[] = lines
    .filter((l) => l.name.toLowerCase() === "move")
    .map((l) => ({
      graph: (l.subs["graph"] || "").toLowerCase(),
      speedX: getSubNum(l, "speedx", 0),
      speedY: getSubNum(l, "speedy", 0),
      distance: getSubNum(l, "distance", 7),
      locateType: l.subs["locatetype"],
      modeMask: getSubNum(l, "modetype", 14),
    }))
    .filter((m) => m.graph.length > 0);

  return {
    id,
    petName,
    intro,
    relPath,
    tags,
    touchHead,
    touchBody,
    pinch,
    raisePoint,
    moves,
  };
}
