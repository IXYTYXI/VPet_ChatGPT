import { invoke } from "@tauri-apps/api/core";
import { isTauriRuntime } from "../vpet/frameCache";

export type OpenAIVoice =
  | "alloy"
  | "ash"
  | "ballad"
  | "coral"
  | "echo"
  | "fable"
  | "nova"
  | "onyx"
  | "sage"
  | "shimmer";

export type AuthMode = "codex-login" | "lan-bridge" | "api-key";

export function isMobileOrWebRoomMode(): boolean {
  if (typeof window === "undefined") return false;
  if (!isTauriRuntime()) return true;
  return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
}

export function detectDefaultLanUrl(): string {
  if (typeof window !== "undefined" && !isTauriRuntime()) {
    const { protocol, hostname, port } = window.location;
    if ((protocol === "http:" || protocol === "https:") && !hostname.endsWith("github.io")) {
      return `${protocol}//${hostname}${port ? `:${port}` : ""}`;
    }
  }
  return "http://192.168.1.100:14280";
}

export interface AppSettings {
  authMode: AuthMode;
  lanBridgeUrl: string;
  apiBaseUrl: string;
  apiKey: string;
  chatModel: string;
  ttsEnabled: boolean;
  ttsModel: string;
  ttsVoice: OpenAIVoice;
  sttModel: string;
  petScale: number;
  autoWalk: boolean;
  hidePetOnScreenshot: boolean;
  selectedPetId: string;
  customModPaths: string[];
  customPersona: string;
}

function buildDefaultSettings(): AppSettings {
  const mobileRoom = isMobileOrWebRoomMode();
  const servedFromLan =
    typeof window !== "undefined" &&
    !isTauriRuntime() &&
    !window.location.hostname.endsWith("github.io") &&
    window.location.protocol.startsWith("http");

  return {
    authMode: mobileRoom ? (servedFromLan ? "lan-bridge" : "api-key") : "codex-login",
    lanBridgeUrl: detectDefaultLanUrl(),
    apiBaseUrl: "https://api.openai.com/v1",
    apiKey: "",
    chatModel: "gpt-4o-mini",
    ttsEnabled: true,
    ttsModel: "gpt-4o-mini-tts",
    ttsVoice: "nova",
    sttModel: "gpt-4o-mini-transcribe",
    petScale: mobileRoom ? 0.66 : 0.62,
    autoWalk: true,
    hidePetOnScreenshot: true,
    selectedPetId: "0000_core::vup",
    customModPaths: [],
    customPersona:
      "你是住在用户设备上的元气虚拟桌宠萝莉斯（VPet），性格活泼可爱、偶尔有点小傲娇，说话简洁自然口语化（一般1~3句话，除非用户在请教技术/看图片问题时才条理清晰地展开解答）。",
  };
}

export const DEFAULT_SETTINGS: AppSettings = buildDefaultSettings();

const LOCAL_STORAGE_KEY = "vpet_gpt_settings_v1";

export function normalizeBaseUrl(url: string): string {
  const trimmed = url.trim().replace(/\/+$/, "");
  return trimmed || "https://api.openai.com/v1";
}

export async function loadSettings(): Promise<AppSettings> {
  const defaults = buildDefaultSettings();
  if (isTauriRuntime()) {
    try {
      const raw = await invoke<string | null>("load_app_settings");
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<AppSettings>;
        return { ...defaults, ...parsed };
      }
    } catch {
      // Fallback to localStorage
    }
  }
  const local = localStorage.getItem(LOCAL_STORAGE_KEY);
  if (local) {
    try {
      return { ...defaults, ...(JSON.parse(local) as Partial<AppSettings>) };
    } catch {
      // Ignore
    }
  }
  return defaults;
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  const json = JSON.stringify(settings, null, 2);
  localStorage.setItem(LOCAL_STORAGE_KEY, json);
  if (isTauriRuntime()) {
    try {
      await invoke("save_app_settings", { json });
    } catch {
      // Fallback already in localStorage
    }
  }
}
