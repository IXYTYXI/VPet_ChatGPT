import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { ChatTurn, streamChatCompletion } from "./ai/openaiClient";
import {
  PetEmotionDirective,
  TriggerAction,
  buildSystemPrompt,
  parseStreamDirective,
} from "./ai/personaPrompt";
import { AppSettings, DEFAULT_SETTINGS, loadSettings, saveSettings } from "./ai/settings";
import { OpenAITtsPlayer, VoiceRecorder, transcribeWithOpenAI } from "./ai/voiceService";
import { PetStage, PetStageHandle } from "./components/PetStage";
import { RadialMenu } from "./components/RadialMenu";
import { SettingsModal } from "./components/SettingsModal";
import { SpeechBubble } from "./components/SpeechBubble";
import { FrameBitmapCache } from "./vpet/frameCache";
import { PetGraphController } from "./vpet/graphCore";
import { PetMood } from "./vpet/lpsParser";
import { LoadedPetModel, ScannedMod, buildLoadedPets } from "./vpet/petLoader";

const HEAD_PAT_LINES = [
  "嘿嘿，摸头舒服～今天也要一起加油哦！",
  "唔～头发都要被你揉乱啦！✨",
  "充满电啦！有什么需要我帮忙看的吗？",
];

const BODY_TAP_LINES = [
  "呀！戳我干嘛呀～右键点我可以打开菜单哦！",
  "我在呢我在呢，双击我就能直接聊天啦！",
  "哼哼，再戳我就要傲娇啦！",
];

const PINCH_LINES = [
  "呜哇～别捏我脸蛋啦，会变宽的！><",
  "唔唔唔……放手啦！",
];

function randomItem<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

export const App: React.FC = () => {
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
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [inputFocused, setInputFocused] = useState(false);

  const [isBusy, setIsBusy] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [isSleeping, setIsSleeping] = useState(false);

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

  const rescanMods = useCallback(async (extraPaths: string[]): Promise<LoadedPetModel[]> => {
    try {
      const mods = await invoke<ScannedMod[]>("scan_vpet_mods", { extraPaths });
      const models = buildLoadedPets(mods);
      setLoadedPets(models);
      return models;
    } catch (err) {
      console.error("Failed to scan VPet mods:", err);
      return [];
    }
  }, []);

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
      if (models.length === 0) {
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
    showTransientBubble(
      settings.authMode === "codex-login" || settings.apiKey
        ? `嗨！我是${activePetModel.config.petName}～已接入本机 ChatGPT 登录态，双击我直接聊天，右键打开菜单！`
        : `嗨！我是${activePetModel.config.petName}～右键打开「设置」即可配置对话或导出到 ChatGPT 智能伙伴！`,
      7000
    );
  }, [activePetModel, settings.authMode, settings.apiKey, showTransientBubble]);

  // Pixel-accurate click-through coordinator driven by Rust cursor poller
  useEffect(() => {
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
  }, [settingsOpen, radialOpen, chatOpen, inputFocused, isDragging, isRecording]);

  // Autonomous idle animations & gentle desktop stroll
  useEffect(() => {
    let walkInterval: number | null = null;

    const timer = window.setInterval(async () => {
      const ctrl = controllerRef.current;
      if (!ctrl || isBusy || isDragging || isSleeping || settingsOpen || radialOpen) return;
      if (ctrl.getActiveInfo().graphType !== "Default") return;

      const roll = Math.random();
      if (settings.autoWalk && roll < 0.42 && ctrl.hasAnyClip("Move")) {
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

          const walkName = dirLeft ? "walk.left" : "walk.right";
          if (ctrl.play({ graphType: "Move", name: walkName, holdLoop: true })) {
            let curX = bounds.winX;
            const curY = bounds.winY;
            const stepPx = dirLeft ? -3.2 : 3.2;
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
      } else if (ctrl.hasAnyClip("Idel")) {
        ctrl.play({ graphType: "Idel", loopCount: 2 });
      }
    }, 16000);

    return () => {
      window.clearInterval(timer);
      if (walkInterval) window.clearInterval(walkInterval);
    };
  }, [settings.autoWalk, isBusy, isDragging, isSleeping, settingsOpen, radialOpen]);

  const applyMood = useCallback((next: PetMood) => {
    setMood(next);
    controllerRef.current?.setMood(next, true);
  }, []);

  const executeNamedAction = useCallback(
    (action: TriggerAction) => {
      const ctrl = controllerRef.current;
      if (!ctrl || action === "none") return;

      if (action === "sleep") {
        if (isSleeping) {
          setIsSleeping(false);
          ctrl.releaseHold(true);
          showTransientBubble("呼啊～睡得好香，满血复活！", 4000);
        } else if (ctrl.play({ graphType: "Sleep", holdLoop: true })) {
          setIsSleeping(true);
          showTransientBubble("晚安啦，需要我的时候点一下叫醒我哦～💤", 5000);
        }
        return;
      }

      if (isSleeping) {
        setIsSleeping(false);
      }

      if (action === "touch_head") {
        ctrl.play({ graphType: "Touch_Head", loopCount: 1 });
      } else if (action === "touch_body") {
        ctrl.play({ graphType: "Touch_Body", loopCount: 1 });
      } else if (action === "pinch") {
        ctrl.play({ graphType: "Common", name: "pinch", loopCount: 2 });
      } else if (action === "dance") {
        if (!ctrl.play({ graphType: "Common", name: "music", loopCount: 2 })) {
          ctrl.play({ graphType: "Idel", loopCount: 2 });
        }
      } else if (action === "meow") {
        ctrl.play({ graphType: "Idel", name: "meow", loopCount: 1 });
      } else if (action === "yawn") {
        ctrl.play({ graphType: "Idel", name: "yawning", loopCount: 1 });
      }
    },
    [isSleeping, showTransientBubble]
  );

  // Core AI Chat + Vision + Emotion Animation + OpenAI TTS pipeline
  const handleSendQuery = useCallback(
    async (userText: string, includeScreen: boolean) => {
      const ctrl = controllerRef.current;
      if (!activePetModel || !ctrl || isBusy) return;

      if (settings.authMode === "api-key" && !settings.apiKey.trim()) {
        setSettingsOpen(true);
        showTransientBubble("当前为 API Key 模式，请填好 Key 或切回「免 Key · ChatGPT 登录额度」！", 6000);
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

      let screenshotDataUrl: string | undefined;
      try {
        if (includeScreen) {
          setStatusHint("📸 正在观察你的电脑屏幕...");
          screenshotDataUrl = await invoke<string>("capture_screen", {
            hidePet: settings.hidePetOnScreenshot,
          });
        }

        setStatusHint("🤔 正在思考...");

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

    const useKeyless = settings.authMode === "codex-login" && !settings.apiKey.trim();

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

  return (
    <div className="vpet-root">
      <SpeechBubble
        petName={activePetModel.config.petName}
        mood={mood}
        message={bubbleText}
        statusHint={statusHint}
        chatOpen={chatOpen}
        isBusy={isBusy}
        isRecording={isRecording}
        ttsEnabled={settings.ttsEnabled}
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
        autoWalk={settings.autoWalk}
        isSleeping={isSleeping}
        isRecording={isRecording}
        mood={mood}
        onOpenChat={() => setChatOpen(true)}
        onInspectScreen={() => handleSendQuery("", true)}
        onVoiceTalk={handleToggleVoiceRecord}
        onTriggerAction={executeNamedAction}
        onChangeMood={applyMood}
        onToggleWalk={() => {
          handleSaveSettings({ ...settings, autoWalk: !settings.autoWalk });
        }}
        onOpenSettings={() => setSettingsOpen(true)}
        onClose={() => setRadialOpen(false)}
      />

      <PetStage
        ref={petStageRef}
        controller={controllerRef.current}
        frameCache={frameCache}
        scale={settings.petScale}
        menuOpen={radialOpen}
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
