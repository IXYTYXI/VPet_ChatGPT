import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { Camera, MessageCircle, Settings, Sparkles } from "lucide-react";
import { ChatTurn, streamChatCompletion } from "./ai/openaiClient";
import {
  PetEmotionDirective,
  TriggerAction,
  buildSystemPrompt,
  parseStreamDirective,
} from "./ai/personaPrompt";
import {
  AppSettings,
  DEFAULT_SETTINGS,
  isMobileOrWebRoomMode,
  loadSettings,
  saveSettings,
} from "./ai/settings";
import { OpenAITtsPlayer, VoiceRecorder, transcribeWithOpenAI } from "./ai/voiceService";
import { PetStage, PetStageHandle } from "./components/PetStage";
import { RadialMenu } from "./components/RadialMenu";
import { SettingsModal } from "./components/SettingsModal";
import { SpeechBubble } from "./components/SpeechBubble";
import { FrameBitmapCache, isTauriRuntime } from "./vpet/frameCache";
import { PetGraphController } from "./vpet/graphCore";
import { PetMood } from "./vpet/lpsParser";
import { buildEmbeddedMobilePetModel } from "./vpet/mobileAtlasPet";
import { LoadedPetModel, ScannedMod, buildLoadedPets } from "./vpet/petLoader";

const HEAD_PAT_LINES = [
  "嘿嘿，摸头舒服～今天也要一起加油哦！",
  "唔～头发都要被你揉乱啦！✨",
  "充满电啦！有什么需要我帮忙看的吗？",
];

const BODY_TAP_LINES = [
  "呀！戳我干嘛呀～点右下角菜单按钮可以展开更多互动哦！",
  "我在呢我在呢，双击或点「聊天」就能直接对话啦！",
  "哼哼，再戳我就要傲娇啦！",
];

const PINCH_LINES = [
  "呜哇～别捏我脸蛋啦，会变宽的！><",
  "唔唔唔……放手啦！",
];

const SHAKE_LINES = [
  "呜哇哇～别摇手机啦，脑袋都要转晕啦！🌀",
  "天旋地转啦！！快停下快停下～😵‍💫",
];

const ACTION_BUBBLE_LINES: Partial<Record<TriggerAction, string[]>> = {
  touch_head: HEAD_PAT_LINES,
  touch_body: ["转个圈圈给你看～裙摆好看吗？💃", "嘿咻！原地华丽转身！✨"],
  pinch: PINCH_LINES,
  love520: ["比心比心～最喜欢你啦！💖", "发射超级爱心光波——biu！💗"],
  bubbles: ["呼——看我吹的七彩大泡泡！🫧", "戳破泡泡会有好运发生哦～🫧"],
  dance: ["戴上耳机～跟着节奏一起摇摆！🎵", "啦啦啦～今天心情超好，跳支舞！🎶"],
  tennis: ["看招！超级网球扣杀——嘿呀！🎾", "来打一场元气满满的网球吧！🎾"],
  meow: ["喵呜～假装自己是一只小猫咪！🐾", "喵喵！今天有没有小鱼干奖励呀？🐱"],
  amusement: ["好耶好耶！出来玩最开心啦～🎠", "蹦蹦跳跳，烦恼统统飞走！✨"],
  look: ["探头探脑～看看你在偷偷干什么！👀", "左边看看，右边看看，没有偷懒吧？👀"],
  squat: ["蹲在地上画个小圈圈……🧎‍♀️", "腿有点酸，蹲下来歇一小会儿～"],
  crawl: ["嘿咻嘿咻～趴在地上悄悄爬过去！🐛", "开启潜行爬爬模式！🐾"],
  climb: ["抓紧边缘～看我飞檐走壁！🧗‍♀️", "嘿咻！往上爬呀爬～"],
  yawn: ["哈啊——伸个大懒腰，好舒服呀～🥱", "唔……稍微有点犯困了呢～🥱"],
  boring: ["唉……好无聊呀，快陪我聊聊天嘛！😮‍💨", "发呆中……脑袋空空～"],
  hungry: ["咕噜噜……肚子好饿呀，想吃草莓小蛋糕！🍙", "饿扁啦～快投喂我好吃的！🍰"],
  thirsty: ["嘴巴干干的，想喝冰冰的珍珠奶茶～🧋", "咕咚咕咚～记得自己也要多喝水哦！💧"],
};

function randomItem<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

export const App: React.FC = () => {
  const isMobileMode = useMemo(() => isMobileOrWebRoomMode(), []);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [loadedPets, setLoadedPets] = useState<LoadedPetModel[]>([]);
  const [bootLoading, setBootLoading] = useState(true);
  const [downloadingPet, setDownloadingPet] = useState(false);
  const [downloadMessage, setDownloadMessage] = useState<string>("");
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const [mood, setMood] = useState<PetMood>("Nomal");
  const [bubbleText, setBubbleText] = useState<string>("");
  const [statusHint, setStatusHint] = useState<string | null>(null);
  const [chatOpen, setChatOpen] = useState(false);
  const [radialOpen, setRadialOpen] = useState(false);
  const [actionDrawerOpen, setActionDrawerOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [inputFocused, setInputFocused] = useState(false);
  const [photoTriggerTick, setPhotoTriggerTick] = useState(0);
  const [mobileWalkX, setMobileWalkX] = useState(0);

  const [isBusy, setIsBusy] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [isSleeping, setIsSleeping] = useState(false);
  const [isSitting, setIsSitting] = useState(false);
  const crawlTimerRef = useRef<number | null>(null);

  const historyRef = useRef<ChatTurn[]>([]);
  const bubbleTimerRef = useRef<number | null>(null);
  const petStageRef = useRef<PetStageHandle | null>(null);
  const frameCache = useMemo(() => new FrameBitmapCache(96), []);
  const recorderRef = useRef<VoiceRecorder>(new VoiceRecorder());
  const ttsPlayerRef = useRef<OpenAITtsPlayer>(new OpenAITtsPlayer());
  const controllerRef = useRef<PetGraphController | null>(null);

  const activePetModel = useMemo(() => {
    if (loadedPets.length === 0) return null;
    return (
      loadedPets.find((p) => p.petId === settings.selectedPetId) ?? loadedPets[0]
    );
  }, [loadedPets, settings.selectedPetId]);

  if (activePetModel && !controllerRef.current) {
    controllerRef.current = new PetGraphController(activePetModel, mood);
  }

  const showTransientBubble = useCallback((text: string, durationMs = 5500) => {
    if (bubbleTimerRef.current) {
      window.clearTimeout(bubbleTimerRef.current);
    }
    setBubbleText(text);
    if (durationMs > 0) {
      bubbleTimerRef.current = window.setTimeout(() => {
        setBubbleText("");
      }, durationMs);
    }
  }, []);

  const rescanMods = useCallback(
    async (extraPaths: string[]): Promise<LoadedPetModel[]> => {
      if (!isTauriRuntime()) {
        const embedded = [buildEmbeddedMobilePetModel()];
        setLoadedPets(embedded);
        return embedded;
      }
      try {
        const mods = await invoke<ScannedMod[]>("scan_vpet_mods", { extraPaths });
        const models = buildLoadedPets(mods);
        if (models.length === 0 && isMobileMode) {
          const embedded = [buildEmbeddedMobilePetModel()];
          setLoadedPets(embedded);
          return embedded;
        }
        setLoadedPets(models);
        return models;
      } catch (err) {
        console.error("Failed to scan VPet mods:", err);
        if (isMobileMode) {
          const embedded = [buildEmbeddedMobilePetModel()];
          setLoadedPets(embedded);
          return embedded;
        }
        return [];
      }
    },
    [isMobileMode]
  );

  const triggerAutoDownloadPet = useCallback(
    async (extraPaths: string[]) => {
      setDownloadingPet(true);
      setDownloadError(null);
      setDownloadMessage("⬇️ 首次启动：正在自动下载默认角色「萝莉斯」素材...");
      invoke("set_click_through", { ignore: false }).catch(() => {});

      let unlisten: (() => void) | undefined;
      try {
        unlisten = await listen<string>("pet-download-progress", (ev) => {
          if (ev.payload) setDownloadMessage(ev.payload);
        });
        await invoke<string>("download_default_pet");
        await rescanMods(extraPaths);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setDownloadError(msg);
      } finally {
        unlisten?.();
        setDownloadingPet(false);
      }
    },
    [rescanMods]
  );

  // Boot: load settings + scan built-in & custom VPet mods; auto-download if empty!
  useEffect(() => {
    let mounted = true;
    (async () => {
      const loaded = await loadSettings();
      if (!mounted) return;
      setSettings(loaded);
      const models = await rescanMods(loaded.customModPaths);
      if (!mounted) return;
      setBootLoading(false);
      if (models.length === 0 && !isMobileMode && isTauriRuntime()) {
        await triggerAutoDownloadPet(loaded.customModPaths);
      }
    })();
    return () => {
      mounted = false;
      frameCache.clearAll();
      ttsPlayerRef.current.stop();
      recorderRef.current.cancel();
    };
  }, [frameCache, rescanMods, triggerAutoDownloadPet]);

  // Switch active pet model when user changes character/mod
  useEffect(() => {
    const ctrl = controllerRef.current;
    if (!ctrl || !activePetModel) return;
    if (ctrl.getModel().petId !== activePetModel.petId) {
      frameCache.clearAll();
      ctrl.setModel(activePetModel);
    }
  }, [activePetModel, frameCache]);

  // Play StartUP animation once when pet first loads
  const playedStartupRef = useRef(false);
  useEffect(() => {
    const ctrl = controllerRef.current;
    if (!ctrl || !activePetModel || playedStartupRef.current) return;
    playedStartupRef.current = true;

    if (ctrl.hasAnyClip("StartUP")) {
      ctrl.play({ graphType: "StartUP" });
    }
    if (isMobileMode) {
      showTransientBubble(
        settings.authMode === "lan-bridge"
          ? `嗨！我是口袋版${activePetModel.config.petName}～可以摸头、捏脸、拖拽举起或摇一摇手机，点上方「聊天 / 识图」随时找我玩！`
          : `嗨！我是口袋版${activePetModel.config.petName}～点右上角「设置」可配置局域网免Key连电脑或中转站 API Key！`,
        7000
      );
    } else {
      showTransientBubble(
        settings.authMode === "codex-login" || settings.apiKey
          ? `嗨！我是${activePetModel.config.petName}～已接入本机 ChatGPT 登录态，双击我直接聊天，右键打开菜单！`
          : `嗨！我是${activePetModel.config.petName}～右键打开「设置」即可配置对话或导出到 ChatGPT 智能伙伴！`,
        7000
      );
    }
  }, [activePetModel, isMobileMode, settings.authMode, settings.apiKey, showTransientBubble]);

  // Pixel-accurate click-through coordinator driven by Rust cursor poller (Desktop Tauri only)
  useEffect(() => {
    if (isMobileMode || !isTauriRuntime()) return;

    const forceInteractive =
      settingsOpen || radialOpen || chatOpen || inputFocused || isDragging || isRecording;

    if (forceInteractive) {
      invoke("set_click_through", { ignore: false }).catch(() => {});
    }

    let unlisten: (() => void) | undefined;
    listen<{ x: number; y: number; inside: boolean }>("pet-cursor", (event) => {
      if (forceInteractive) {
        invoke("set_click_through", { ignore: false }).catch(() => {});
        return;
      }

      const { x, y, inside } = event.payload;
      if (!inside) {
        invoke("set_click_through", { ignore: true }).catch(() => {});
        return;
      }

      // Check interactive UI overlays (speech bubble, buttons)
      const hitEl = document.elementFromPoint(x, y);
      const onUiCard = Boolean(hitEl?.closest("[data-ui-interactive='true']"));
      const onPetPixel = Boolean(petStageRef.current?.isOpaqueAt(x, y));

      invoke("set_click_through", { ignore: !(onUiCard || onPetPixel) }).catch(() => {});
    }).then((fn) => {
      unlisten = fn;
    });

    return () => {
      unlisten?.();
    };
  }, [isMobileMode, settingsOpen, radialOpen, chatOpen, inputFocused, isDragging, isRecording]);

  // Phone Shake Sensor (`devicemotion`) on Mobile / PWA
  useEffect(() => {
    if (!isMobileMode || typeof window === "undefined") return;

    let lastShakeAt = 0;
    let lastAcc: { x: number; y: number; z: number } | null = null;

    const onMotion = (ev: DeviceMotionEvent) => {
      const acc = ev.accelerationIncludingGravity || ev.acceleration;
      if (!acc || acc.x === null || acc.y === null || acc.z === null) return;

      if (lastAcc) {
        const delta =
          Math.abs(acc.x - lastAcc.x) + Math.abs(acc.y - lastAcc.y) + Math.abs(acc.z - lastAcc.z);
        const now = Date.now();
        if (delta > 25 && now - lastShakeAt > 3200 && !isBusy) {
          lastShakeAt = now;
          const ctrl = controllerRef.current;
          if (ctrl) {
            if (ctrl.hasAnyClip("Raised_Dynamic")) {
              ctrl.play({ graphType: "Raised_Dynamic", holdLoop: true });
              window.setTimeout(() => ctrl.releaseHold(true), 1350);
            } else {
              ctrl.play({ graphType: "Touch_Body", loopCount: 2 });
            }
          }
          showTransientBubble(randomItem(SHAKE_LINES), 4500);
        }
      }
      lastAcc = { x: acc.x, y: acc.y, z: acc.z };
    };

    window.addEventListener("devicemotion", onMotion);
    return () => window.removeEventListener("devicemotion", onMotion);
  }, [isMobileMode, isBusy, showTransientBubble]);

  // Autonomous idle animations & gentle desktop / mobile room stroll
  useEffect(() => {
    let walkInterval: number | null = null;

    const timer = window.setInterval(async () => {
      const ctrl = controllerRef.current;
      if (
        !ctrl ||
        isBusy ||
        isDragging ||
        isSleeping ||
        isSitting ||
        settingsOpen ||
        radialOpen ||
        actionDrawerOpen
      ) {
        return;
      }
      if (ctrl.getActiveInfo().graphType !== "Default") return;

      const roll = Math.random();
      if (settings.autoWalk && roll < 0.36 && ctrl.hasAnyClip("Move")) {
        const useCrawl = Math.random() < 0.25 && ctrl.hasAnyClip("Move", "crawl.right");
        if (isMobileMode) {
          const maxRoomX = Math.max(60, (window.innerWidth - 260) / 2);
          let dirLeft = Math.random() < 0.5;
          if (mobileWalkX < -maxRoomX + 40) dirLeft = false;
          if (mobileWalkX > maxRoomX - 40) dirLeft = true;

          const moveName = useCrawl
            ? dirLeft
              ? "crawl.left"
              : "crawl.right"
            : dirLeft
              ? "walk.left"
              : "walk.right";
          if (ctrl.play({ graphType: "Move", name: moveName, holdLoop: true })) {
            const stepPx = (dirLeft ? -1 : 1) * (useCrawl ? 1.6 : 2.4);
            let ticks = 0;
            walkInterval = window.setInterval(() => {
              ticks += 1;
              setMobileWalkX((prev) => {
                const next = Math.max(-maxRoomX, Math.min(maxRoomX, prev + stepPx));
                if (ticks >= 40 || next <= -maxRoomX || next >= maxRoomX) {
                  if (walkInterval) window.clearInterval(walkInterval);
                  walkInterval = null;
                  ctrl.releaseHold(true);
                }
                return next;
              });
            }, 45);
          }
        } else if (isTauriRuntime()) {
          try {
            const bounds = await invoke<{
              x: number;
              width: number;
              winX: number;
              winY: number;
              winWidth: number;
            }>("get_screen_bounds");

            const minX = bounds.x + 20;
            const maxX = bounds.x + bounds.width - bounds.winWidth - 20;
            let dirLeft = Math.random() < 0.5;
            if (bounds.winX < minX + 120) dirLeft = false;
            if (bounds.winX > maxX - 120) dirLeft = true;

            const moveName = useCrawl
              ? dirLeft
                ? "crawl.left"
                : "crawl.right"
              : dirLeft
                ? "walk.left"
                : "walk.right";
            if (ctrl.play({ graphType: "Move", name: moveName, holdLoop: true })) {
              let curX = bounds.winX;
              const curY = bounds.winY;
              const stepPx = (dirLeft ? -1 : 1) * (useCrawl ? 2.1 : 3.2);
              let ticks = 0;

              walkInterval = window.setInterval(() => {
                ticks += 1;
                curX = Math.max(minX, Math.min(maxX, curX + stepPx));
                invoke("move_pet_window", { x: curX, y: curY }).catch(() => {});
                if (ticks >= 48 || curX <= minX || curX >= maxX) {
                  if (walkInterval) window.clearInterval(walkInterval);
                  walkInterval = null;
                  ctrl.releaseHold(true);
                }
              }, 45);
            }
          } catch {
            // Ignore
          }
        }
      } else if (roll < 0.85 && ctrl.hasAnyClip("Idel")) {
        const idleCandidates = [
          "bubbles",
          "meowlook",
          "meow",
          "yawning",
          "amusement",
          "like520",
          "squat",
          "boring",
        ].filter((n) => ctrl.hasAnyClip("Idel", n));
        if (idleCandidates.length > 0) {
          ctrl.play({ graphType: "Idel", name: randomItem(idleCandidates), loopCount: 2 });
        } else {
          ctrl.play({ graphType: "Idel", loopCount: 2 });
        }
      } else if (ctrl.hasAnyClip("Common", "music")) {
        ctrl.play({ graphType: "Common", name: "music", loopCount: 2 });
      }
    }, 14000);

    return () => {
      window.clearInterval(timer);
      if (walkInterval) window.clearInterval(walkInterval);
    };
  }, [
    isMobileMode,
    mobileWalkX,
    settings.autoWalk,
    isBusy,
    isDragging,
    isSleeping,
    isSitting,
    settingsOpen,
    radialOpen,
    actionDrawerOpen,
  ]);

  const applyMood = useCallback((next: PetMood) => {
    setMood(next);
    controllerRef.current?.setMood(next, true);
  }, []);

  const executeNamedAction = useCallback(
    (action: TriggerAction, fromUserClick = false) => {
      const ctrl = controllerRef.current;
      if (!ctrl || action === "none") return;

      if (crawlTimerRef.current) {
        window.clearInterval(crawlTimerRef.current);
        crawlTimerRef.current = null;
      }

      if (action === "sleep") {
        setIsSitting(false);
        if (isSleeping) {
          setIsSleeping(false);
          ctrl.releaseHold(true);
          showTransientBubble("呼啊～睡得好香，满血复活！☀️", 4000);
        } else if (ctrl.play({ graphType: "Sleep", holdLoop: true })) {
          setIsSleeping(true);
          showTransientBubble("钻进小被窝晚安啦，需要我时点一下叫醒我哦～💤", 5000);
        }
        return;
      }

      if (action === "sit") {
        setIsSleeping(false);
        if (isSitting) {
          setIsSitting(false);
          ctrl.releaseHold(true);
          showTransientBubble("站起来活动一下筋骨啦！✨", 3800);
        } else if (
          ctrl.play({ graphType: "StateONE", holdLoop: true }) ||
          ctrl.play({ graphType: "StateTWO", holdLoop: true })
        ) {
          setIsSitting(true);
          showTransientBubble("搬个小板凳乖巧坐好，静静陪着你～🪑", 4500);
        }
        return;
      }

      if (isSleeping) setIsSleeping(false);
      if (isSitting) setIsSitting(false);

      if (action === "touch_head") {
        ctrl.play({ graphType: "Touch_Head", loopCount: 2 });
      } else if (action === "touch_body") {
        ctrl.play({ graphType: "Touch_Body", loopCount: 2 });
      } else if (action === "pinch") {
        if (!ctrl.play({ graphType: "Common", name: "pinch", loopCount: 2 })) {
          ctrl.play({ graphType: "Touch_Body", loopCount: 2 });
        }
      } else if (action === "love520") {
        if (!ctrl.play({ graphType: "Idel", name: "like520", loopCount: 2 })) {
          ctrl.play({ graphType: "Touch_Head", loopCount: 2 });
        }
      } else if (action === "bubbles") {
        ctrl.play({ graphType: "Idel", name: "bubbles", loopCount: 2 });
      } else if (action === "dance") {
        if (!ctrl.play({ graphType: "Common", name: "music", loopCount: 3 })) {
          ctrl.play({ graphType: "Idel", loopCount: 2 });
        }
      } else if (action === "tennis") {
        ctrl.play({ graphType: "Idel", name: "tennis", loopCount: 2 });
      } else if (action === "meow") {
        ctrl.play({ graphType: "Idel", name: "meow", loopCount: 2 });
      } else if (action === "amusement") {
        ctrl.play({ graphType: "Idel", name: "amusement", loopCount: 2 });
      } else if (action === "look") {
        if (!ctrl.play({ graphType: "Idel", name: "meowlook", loopCount: 2 })) {
          ctrl.play({ graphType: "Idel", name: "aside", loopCount: 2 });
        }
      } else if (action === "squat") {
        ctrl.play({ graphType: "Idel", name: "squat", loopCount: 2 });
      } else if (action === "crawl") {
        const maxRoomX = typeof window !== "undefined" ? Math.max(60, (window.innerWidth - 260) / 2) : 100;
        const dirLeft = isMobileMode ? mobileWalkX > 20 : Math.random() < 0.5;
        const crawlName = dirLeft ? "crawl.left" : "crawl.right";
        if (ctrl.play({ graphType: "Move", name: crawlName, holdLoop: true })) {
          let ticks = 0;
          crawlTimerRef.current = window.setInterval(() => {
            ticks += 1;
            if (isMobileMode) {
              setMobileWalkX((prev) =>
                Math.max(-maxRoomX, Math.min(maxRoomX, prev + (dirLeft ? -1.8 : 1.8)))
              );
            }
            if (ticks >= 32) {
              if (crawlTimerRef.current) window.clearInterval(crawlTimerRef.current);
              crawlTimerRef.current = null;
              ctrl.releaseHold(true);
            }
          }, 50);
        }
      } else if (action === "climb") {
        if (!ctrl.play({ graphType: "Move", name: "climb.left", loopCount: 3 })) {
          ctrl.play({ graphType: "Move", name: "fall.right", loopCount: 2 });
        }
      } else if (action === "yawn") {
        ctrl.play({ graphType: "Idel", name: "yawning", loopCount: 1 });
      } else if (action === "boring") {
        ctrl.play({ graphType: "Idel", name: "boring", loopCount: 2 });
      } else if (action === "hungry") {
        ctrl.play({ graphType: "Switch_Hunger", loopCount: 2 });
      } else if (action === "thirsty") {
        ctrl.play({ graphType: "Switch_Thirsty", loopCount: 2 });
      }

      if (fromUserClick && !isBusy) {
        const lines = ACTION_BUBBLE_LINES[action];
        if (lines && lines.length > 0) {
          showTransientBubble(randomItem(lines), 4200);
        }
      }
    },
    [isBusy, isMobileMode, isSitting, isSleeping, mobileWalkX, showTransientBubble]
  );

  // Core AI Chat + Vision + Emotion Animation + OpenAI TTS pipeline
  const handleSendQuery = useCallback(
    async (userText: string, includeScreen: boolean, customImageDataUrl?: string) => {
      const ctrl = controllerRef.current;
      if (!activePetModel || !ctrl || isBusy) return;

      if (settings.authMode === "api-key" && !settings.apiKey.trim()) {
        setSettingsOpen(true);
        showTransientBubble(
          isMobileMode
            ? "请先填写中转站 / OpenAI API Key，或切换为「局域网连电脑 (蹭免 Key)」！"
            : "当前为 API Key 模式，请填好 Key 或切回「免 Key · ChatGPT 登录额度」！",
          6000
        );
        return;
      }

      if (bubbleTimerRef.current) {
        window.clearTimeout(bubbleTimerRef.current);
      }
      ttsPlayerRef.current.stop();
      if (isSleeping) setIsSleeping(false);

      setIsBusy(true);
      setBubbleText("");

      // Play VPet native Think animation while waiting
      if (ctrl.hasAnyClip("Common", "think")) {
        ctrl.play({ graphType: "Common", name: "think", holdLoop: true });
      }

      let screenshotDataUrl: string | undefined = customImageDataUrl;
      try {
        if (!screenshotDataUrl && includeScreen && !isMobileMode && isTauriRuntime()) {
          setStatusHint("📸 正在观察你的电脑屏幕...");
          screenshotDataUrl = await invoke<string>("capture_screen", {
            hidePet: settings.hidePetOnScreenshot,
          });
        }

        setStatusHint(screenshotDataUrl ? "🖼️ 正在看你的图片并思考..." : "🤔 正在思考...");

        const sysPrompt = buildSystemPrompt({
          petName: activePetModel.config.petName,
          petIntro: activePetModel.config.intro,
          currentMood: mood,
          customPersona: settings.customPersona,
        });

        let appliedDirective: PetEmotionDirective | null = null;
        let startedSayAnim = false;

        const fullRaw = await streamChatCompletion({
          settings,
          systemPrompt: sysPrompt,
          history: historyRef.current,
          userText:
            userText || (includeScreen ? "看看我的屏幕现在在做什么，陪我聊聊或给点建议吧！" : ""),
          screenshotDataUrl,
          onToken: (rawSoFar) => {
            const parsed = parseStreamDirective(rawSoFar);
            if (parsed.directive && !appliedDirective) {
              appliedDirective = parsed.directive;
              if (parsed.directive.mood) {
                setMood(parsed.directive.mood);
                ctrl.setMood(parsed.directive.mood, false);
              }
            }

            if (!parsed.pendingTag && parsed.visibleText) {
              setStatusHint(null);
              setBubbleText(parsed.visibleText);

              if (!startedSayAnim) {
                startedSayAnim = true;
                const sayStyle = appliedDirective?.sayStyle || "self";
                ctrl.play({ graphType: "Say", name: sayStyle, holdLoop: true });
              }
            }
          },
        });

        const finalParsed = parseStreamDirective(fullRaw);
        const cleanReply = finalParsed.visibleText || fullRaw;
        const finalDirective = finalParsed.directive ?? appliedDirective;

        setStatusHint(null);
        setBubbleText(cleanReply);

        historyRef.current = [
          ...historyRef.current.slice(-14),
          {
            role: "user",
            content: userText || "[查看了桌面屏幕]",
            hasScreenshot: includeScreen,
          },
          {
            role: "assistant",
            content: cleanReply,
          },
        ];

        const finishTalkingAndAct = () => {
          ctrl.releaseHold(true);
          if (finalDirective?.action && finalDirective.action !== "none") {
            window.setTimeout(() => {
              executeNamedAction(finalDirective.action);
            }, 650);
          }
        };

        if (settings.ttsEnabled && cleanReply.trim()) {
          if (!startedSayAnim) {
            ctrl.play({
              graphType: "Say",
              name: finalDirective?.sayStyle || "self",
              holdLoop: true,
            });
          }
          await ttsPlayerRef.current.speak({
            settings,
            text: cleanReply,
            directive: finalDirective,
            onEnd: finishTalkingAndAct,
          });
        } else {
          finishTalkingAndAct();
        }
      } catch (err) {
        ctrl.releaseHold(true);
        setStatusHint(null);
        const msg = err instanceof Error ? err.message : String(err);
        showTransientBubble(`呜…出错啦：${msg}`, 8000);
      } finally {
        setIsBusy(false);
      }
    },
    [activePetModel, executeNamedAction, isBusy, isSleeping, mood, settings, showTransientBubble]
  );

  // Voice recording toggle -> OpenAI Transcriptions or Native Keyless Speech -> Chat
  const handleToggleVoiceRecord = useCallback(async () => {
    if (isBusy) return;

    const useKeyless = settings.authMode !== "api-key" || !settings.apiKey.trim();

    if (!isRecording) {
      try {
        ttsPlayerRef.current.stop();
        await recorderRef.current.start(useKeyless);
        setIsRecording(true);
        setStatusHint("🎙️ 正在倾听…说完后再点一次麦克风发送");
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        showTransientBubble(`麦克风启动失败：${msg}`, 6000);
      }
    } else {
      setIsRecording(false);
      setStatusHint("📝 正在识别语音...");
      try {
        const { blob, ext, nativeText } = await recorderRef.current.stop();
        const transcript =
          nativeText !== undefined
            ? nativeText
            : blob
              ? await transcribeWithOpenAI(settings, blob, ext)
              : "";
        setStatusHint(null);
        if (!transcript) {
          showTransientBubble("没有听清你说的话，可以再试一次吗？", 4500);
          return;
        }
        await handleSendQuery(transcript, false);
      } catch (err) {
        setStatusHint(null);
        const msg = err instanceof Error ? err.message : String(err);
        showTransientBubble(`语音识别出错：${msg}`, 6500);
      }
    }
  }, [handleSendQuery, isBusy, isRecording, settings, showTransientBubble]);

  const handleSaveSettings = useCallback(async (next: AppSettings) => {
    setSettings(next);
    await saveSettings(next);
  }, []);

  const handleTestVoice = useCallback(
    async (draftSettings: AppSettings) => {
      const ctrl = controllerRef.current;
      ctrl?.play({ graphType: "Say", name: "shining", holdLoop: true });
      await ttsPlayerRef.current.speak({
        settings: draftSettings,
        text: `你好呀！我是${activePetModel?.config.petName || "萝莉斯"}，很高兴在桌面上陪伴你！`,
        directive: { mood: "Happy", sayStyle: "shining", action: "none" },
        onEnd: () => ctrl?.releaseHold(true),
      });
    },
    [activePetModel]
  );

  if (bootLoading) {
    return null;
  }

  if (!activePetModel || !controllerRef.current) {
    return (
      <div className="vpet-root">
        <div className="speech-area ui-interactive" data-ui-interactive="true">
          <div className="speech-bubble">
            <div style={{ fontWeight: 700, marginBottom: 6 }}>
              {downloadingPet ? "🌸 正在初始化默认桌宠角色" : "未检测到 VPet 角色素材"}
            </div>
            <div style={{ fontSize: 12.5, marginBottom: 10, lineHeight: 1.5 }}>
              {downloadingPet
                ? downloadMessage || "正在联网拉取默认角色「萝莉斯」到本地数据目录，请稍候..."
                : downloadError
                  ? `自动下载失败：${downloadError}`
                  : "首次运行可自动联网拉取默认角色，或直接导入本地已有的 VPet Mod 目录。"}
            </div>
            {!downloadingPet && (
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="btn primary"
                  onClick={() => triggerAutoDownloadPet(settings.customModPaths)}
                >
                  重试自动下载角色
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => setSettingsOpen(true)}
                >
                  手动导入本地 Mod
                </button>
              </div>
            )}
          </div>
        </div>
        <SettingsModal
          open={settingsOpen}
          settings={settings}
          loadedPets={loadedPets}
          isMobileMode={isMobileMode}
          onSave={handleSaveSettings}
          onRescanMods={async (paths) => {
            await rescanMods(paths);
          }}
          onTestVoice={handleTestVoice}
          onClose={() => setSettingsOpen(false)}
        />
      </div>
    );
  }

  // Request iOS 13+ DeviceMotion permission on first user tap if required by Safari
  const requestIosMotionIfNeeded = () => {
    if (!isMobileMode) return;
    const dm = DeviceMotionEvent as unknown as {
      requestPermission?: () => Promise<string>;
    };
    if (typeof dm?.requestPermission === "function") {
      dm.requestPermission().catch(() => {});
    }
  };

  return (
    <div
      className={`vpet-root ${isMobileMode ? "mobile-room" : ""}`}
      onPointerDown={requestIosMotionIfNeeded}
    >
      {isMobileMode && (
        <>
          <div className="mobile-room-decor">
            <div className="mobile-room-sun" />
            <div className="mobile-room-floor" />
          </div>

          <div className="mobile-top-bar ui-interactive" data-ui-interactive="true">
            <div className="mobile-brand-pill">
              <span>🌸 {activePetModel.config.petName}</span>
              <span className="mobile-auth-tag">
                {settings.authMode === "lan-bridge" ? "🔗 局域网免Key" : "🔑 直连API"}
              </span>
            </div>
            <div className="mobile-top-actions">
              <button
                type="button"
                className="mobile-icon-pill"
                onClick={() => {
                  setRadialOpen(false);
                  setActionDrawerOpen((v) => !v);
                }}
              >
                <Sparkles size={14} />
                动作
              </button>
              <button
                type="button"
                className="mobile-icon-pill"
                onClick={() => setChatOpen((v) => !v)}
              >
                <MessageCircle size={14} />
                聊天
              </button>
              <button
                type="button"
                className="mobile-icon-pill"
                onClick={() => {
                  setChatOpen(true);
                  setPhotoTriggerTick((t) => t + 1);
                }}
              >
                <Camera size={14} />
                识图
              </button>
              <button
                type="button"
                className="mobile-icon-pill"
                onClick={() => setSettingsOpen(true)}
                aria-label="设置"
              >
                <Settings size={14} />
              </button>
            </div>
          </div>
        </>
      )}

      <SpeechBubble
        petName={activePetModel.config.petName}
        mood={mood}
        message={bubbleText}
        statusHint={statusHint}
        chatOpen={chatOpen}
        isBusy={isBusy}
        isRecording={isRecording}
        ttsEnabled={settings.ttsEnabled}
        isMobileMode={isMobileMode}
        photoTriggerTick={photoTriggerTick}
        onCloseMessage={() => {
          ttsPlayerRef.current.stop();
          controllerRef.current?.releaseHold(true);
          setBubbleText("");
        }}
        onCloseChat={() => setChatOpen(false)}
        onToggleTts={() => {
          const next = { ...settings, ttsEnabled: !settings.ttsEnabled };
          if (!next.ttsEnabled) ttsPlayerRef.current.stop();
          handleSaveSettings(next);
        }}
        onSendText={handleSendQuery}
        onToggleVoiceRecord={handleToggleVoiceRecord}
        onInputFocusChange={setInputFocused}
      />

      <RadialMenu
        open={radialOpen}
        drawerOnlyOpen={actionDrawerOpen}
        autoWalk={settings.autoWalk}
        isSleeping={isSleeping}
        isSitting={isSitting}
        isRecording={isRecording}
        isMobileMode={isMobileMode}
        mood={mood}
        onOpenChat={() => setChatOpen(true)}
        onInspectScreen={() => {
          if (isMobileMode) {
            setChatOpen(true);
            setPhotoTriggerTick((t) => t + 1);
          } else {
            handleSendQuery("", true);
          }
        }}
        onVoiceTalk={handleToggleVoiceRecord}
        onTriggerAction={executeNamedAction}
        onChangeMood={applyMood}
        onToggleWalk={() => {
          handleSaveSettings({ ...settings, autoWalk: !settings.autoWalk });
        }}
        onOpenSettings={() => setSettingsOpen(true)}
        onClose={() => {
          setRadialOpen(false);
          setActionDrawerOpen(false);
        }}
        onCloseDrawerOnly={() => setActionDrawerOpen(false)}
      />

      <PetStage
        ref={petStageRef}
        controller={controllerRef.current}
        frameCache={frameCache}
        scale={settings.petScale}
        menuOpen={radialOpen}
        inRoomDrag={isMobileMode}
        walkOffsetX={mobileWalkX}
        onTouchHead={() => {
          if (isSleeping) {
            executeNamedAction("sleep");
            return;
          }
          applyMood("Happy");
          executeNamedAction("touch_head");
          if (!isBusy) showTransientBubble(randomItem(HEAD_PAT_LINES), 4000);
        }}
        onTouchBody={() => {
          if (isSleeping) {
            executeNamedAction("sleep");
            return;
          }
          executeNamedAction("touch_body");
          if (!isBusy) showTransientBubble(randomItem(BODY_TAP_LINES), 4000);
        }}
        onPinch={() => {
          if (isSleeping) {
            executeNamedAction("sleep");
            return;
          }
          executeNamedAction("pinch");
          if (!isBusy) showTransientBubble(randomItem(PINCH_LINES), 4000);
        }}
        onToggleMenu={() => setRadialOpen((v) => !v)}
        onDoubleClickPet={() => {
          setRadialOpen(false);
          setChatOpen((v) => !v);
        }}
        onDragChange={setIsDragging}
      />

      <SettingsModal
        open={settingsOpen}
        settings={settings}
        loadedPets={loadedPets}
        isMobileMode={isMobileMode}
        onSave={handleSaveSettings}
        onRescanMods={async (paths) => {
          await rescanMods(paths);
        }}
        onTestVoice={handleTestVoice}
        onClose={() => setSettingsOpen(false)}
      />
    </div>
  );
};
