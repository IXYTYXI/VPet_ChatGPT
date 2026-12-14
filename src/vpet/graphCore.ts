import { AnimClip, AnimatType, GraphType, LoadedPetModel } from "./petLoader";
import { PetMood } from "./lpsParser";

export interface PlayOptions {
  graphType: GraphType;
  name?: string;
  /** Keep looping `B_Loop` indefinitely until `releaseHold()` is called */
  holdLoop?: boolean;
  /** Minimum B_Loop repetitions when holdLoop is false (default 1) */
  loopCount?: number;
  /** Callback when the sequence finishes completely */
  onComplete?: () => void;
}

const MOOD_FALLBACKS: Record<PetMood, PetMood[]> = {
  Happy: ["Happy", "Nomal", "PoorCondition", "Ill"],
  Nomal: ["Nomal", "Happy", "PoorCondition", "Ill"],
  PoorCondition: ["PoorCondition", "Nomal", "Ill", "Happy"],
  Ill: ["Ill", "PoorCondition", "Nomal", "Happy"],
};

function pickRandom<T>(items: T[]): T | null {
  if (items.length === 0) return null;
  return items[Math.floor(Math.random() * items.length)];
}

/**
 * VPet GraphCore state machine:
 * Drives A_Start -> B_Loop (1..N or held) -> C_End -> Default breathing,
 * plus frame timing accumulation.
 */
export class PetGraphController {
  private model: LoadedPetModel;
  private mood: PetMood = "Nomal";

  private activeType: GraphType = "Default";
  private activeName = "default";
  private activePhase: AnimatType = "Single";
  private activeClip: AnimClip | null = null;

  private frameIndex = 0;
  private frameElapsedMs = 0;
  private holdLoop = false;
  private remainingLoops = 0;
  private onComplete?: () => void;

  constructor(model: LoadedPetModel, initialMood: PetMood = "Nomal") {
    this.model = model;
    this.mood = initialMood;
    this.playDefault();
  }

  setModel(model: LoadedPetModel) {
    this.model = model;
    this.playDefault();
  }

  getModel(): LoadedPetModel {
    return this.model;
  }

  getMood(): PetMood {
    return this.mood;
  }

  setMood(nextMood: PetMood, playSwitchAnim = false) {
    if (this.mood === nextMood) return;
    const prevOrder = ["Ill", "PoorCondition", "Nomal", "Happy"];
    const goingUp = prevOrder.indexOf(nextMood) > prevOrder.indexOf(this.mood);
    this.mood = nextMood;

    if (playSwitchAnim && this.activeType === "Default") {
      const switchType: GraphType = goingUp ? "Switch_Up" : "Switch_Down";
      if (this.hasAnyClip(switchType)) {
        this.play({ graphType: switchType });
        return;
      }
    }
    if (this.activeType === "Default") {
      this.playDefault();
    }
  }

  getActiveInfo() {
    return {
      graphType: this.activeType,
      name: this.activeName,
      phase: this.activePhase,
      clip: this.activeClip,
      frameIndex: this.frameIndex,
      holdLoop: this.holdLoop,
    };
  }

  getCurrentFramePath(): string | null {
    if (!this.activeClip || this.activeClip.frames.length === 0) return null;
    const idx = Math.min(this.frameIndex, this.activeClip.frames.length - 1);
    return this.activeClip.frames[idx]?.filePath ?? null;
  }

  hasAnyClip(graphType: GraphType, name?: string): boolean {
    if (name) {
      const list = this.model.byTypeAndName.get(`${graphType}::${name.toLowerCase()}`);
      return Boolean(list && list.length > 0);
    }
    const names = this.model.namesByType.get(graphType);
    return Boolean(names && names.length > 0);
  }

  playDefault() {
    this.holdLoop = false;
    this.remainingLoops = 0;
    this.onComplete = undefined;
    this.activeType = "Default";
    this.activeName = "default";

    const clip =
      this.selectClip("Default", "default", ["Single", "B_Loop", "A_Start"]) ??
      this.model.clips[0] ??
      null;
    this.setClip(clip, clip?.animat ?? "Single");
  }

  play(opts: PlayOptions): boolean {
    const names = this.model.namesByType.get(opts.graphType) ?? [];
    let chosenName = opts.name?.toLowerCase();
    if (!chosenName || !this.model.byTypeAndName.has(`${opts.graphType}::${chosenName}`)) {
      chosenName = pickRandom(names) ?? opts.graphType.toLowerCase();
    }

    // Try A_Start first, then B_Loop, then Single
    const startClip = this.selectClip(opts.graphType, chosenName, ["A_Start"]);
    const loopClip = this.selectClip(opts.graphType, chosenName, ["B_Loop"]);
    const singleClip = this.selectClip(opts.graphType, chosenName, ["Single"]);

    const firstClip = startClip ?? loopClip ?? singleClip;
    if (!firstClip) {
      return false;
    }

    this.activeType = opts.graphType;
    this.activeName = chosenName;
    this.holdLoop = Boolean(opts.holdLoop);
    this.remainingLoops = Math.max(0, (opts.loopCount ?? 1) - 1);
    this.onComplete = opts.onComplete;

    if (startClip) {
      this.setClip(startClip, "A_Start");
    } else if (loopClip) {
      this.setClip(loopClip, "B_Loop");
    } else {
      this.setClip(firstClip, "Single");
    }
    return true;
  }

  /**
   * Releases a held loop (e.g. when mouse drag ends, TTS speech ends, or waking up from sleep)
   * so the animation smoothly transitions into `C_End` and returns to `Default`.
   */
  releaseHold(immediateEnd = false) {
    if (!this.holdLoop) return;
    this.holdLoop = false;
    this.remainingLoops = 0;

    if (immediateEnd) {
      const endClip = this.selectClip(this.activeType, this.activeName, ["C_End"]);
      if (endClip) {
        this.setClip(endClip, "C_End");
      } else {
        const cb = this.onComplete;
        this.playDefault();
        cb?.();
      }
    }
  }

  /**
   * Advances frame timer by `dtMs` milliseconds. Returns true if active clip or frame changed.
   */
  tick(dtMs: number): boolean {
    if (!this.activeClip || this.activeClip.frames.length === 0) return false;

    const clampedDt = Math.min(dtMs, 200);
    this.frameElapsedMs += clampedDt;

    const currentSpec = this.activeClip.frames[this.frameIndex];
    const targetDuration = currentSpec?.durationMs ?? 125;

    if (this.frameElapsedMs < targetDuration) {
      return false;
    }

    this.frameElapsedMs -= targetDuration;
    if (this.frameIndex + 1 < this.activeClip.frames.length) {
      this.frameIndex += 1;
      return true;
    }

    // Reached the end of current clip! Transition phase:
    this.advancePhase();
    return true;
  }

  private setClip(clip: AnimClip | null, phase: AnimatType) {
    this.activeClip = clip;
    this.activePhase = phase;
    this.frameIndex = 0;
    this.frameElapsedMs = 0;
  }

  private advancePhase() {
    if (this.activeType === "Default") {
      // Re-pick a Default variant for natural blinking/breathing variety!
      const nextDefault =
        this.selectClip("Default", "default", ["Single", "B_Loop"]) ?? this.activeClip;
      this.setClip(nextDefault, nextDefault?.animat ?? "Single");
      return;
    }

    if (this.activePhase === "A_Start") {
      const loopClip = this.selectClip(this.activeType, this.activeName, ["B_Loop"]);
      if (loopClip) {
        this.setClip(loopClip, "B_Loop");
        return;
      }
      const endClip = this.selectClip(this.activeType, this.activeName, ["C_End"]);
      if (endClip && !this.holdLoop) {
        this.setClip(endClip, "C_End");
        return;
      }
      if (this.holdLoop) {
        // Hold last frame of A_Start if no B_Loop exists
        if (this.activeClip) {
          this.frameIndex = Math.max(0, this.activeClip.frames.length - 1);
        }
        return;
      }
    } else if (this.activePhase === "B_Loop") {
      if (this.holdLoop || this.remainingLoops > 0) {
        if (!this.holdLoop) {
          this.remainingLoops -= 1;
        }
        // Pick among B_1, B_2, ... variants of the same action name!
        const nextLoop =
          this.selectClip(this.activeType, this.activeName, ["B_Loop"]) ?? this.activeClip;
        this.setClip(nextLoop, "B_Loop");
        return;
      }
      const endClip = this.selectClip(this.activeType, this.activeName, ["C_End"]);
      if (endClip) {
        this.setClip(endClip, "C_End");
        return;
      }
    } else if (this.activePhase === "Single" && (this.holdLoop || this.remainingLoops > 0)) {
      if (!this.holdLoop) {
        this.remainingLoops -= 1;
      }
      // E.g. Raised_Dynamic or Single action clips with loopCount > 1
      const again =
        this.selectClip(this.activeType, this.activeName, ["Single"]) ?? this.activeClip;
      this.setClip(again, "Single");
      return;
    }

    // Sequence complete -> back to Default
    const cb = this.onComplete;
    this.playDefault();
    cb?.();
  }

  private selectClip(
    graphType: GraphType,
    name: string,
    allowedPhases: AnimatType[]
  ): AnimClip | null {
    const candidates = this.model.byTypeAndName.get(`${graphType}::${name.toLowerCase()}`);
    if (!candidates || candidates.length === 0) return null;

    const moodOrder = MOOD_FALLBACKS[this.mood];
    for (const phase of allowedPhases) {
      for (const m of moodOrder) {
        const matches = candidates.filter((c) => c.animat === phase && c.mood === m);
        if (matches.length > 0) {
          return pickRandom(matches);
        }
      }
    }
    return null;
  }
}
