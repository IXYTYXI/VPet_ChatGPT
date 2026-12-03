import { invoke } from "@tauri-apps/api/core";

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

export type AuthMode = "codex-login" | "api-key";

export interface AppSettings {
  authMode: AuthMode;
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

export const DEFAULT_SETTINGS: AppSettings = {
  authMode: "codex-login",
  apiBaseUrl: "https://api.openai.com/v1",
  apiKey: "",
  chatModel: "gpt-4o-mini",
  ttsEnabled: true,
  ttsModel: "gpt-4o-mini-tts",
  ttsVoice: "nova",
  sttModel: "gpt-4o-mini-transcribe",
  petScale: 0.62,
  autoWalk: true,
  hidePetOnScreenshot: true,
  selectedPetId: "0000_core::vup",
  customModPaths: [],
  customPersona:
    "你是住在用户电脑桌面上的元气桌宠萝莉斯（VPet），性格活泼可爱、偶尔有点小傲娇，说话简洁自然口语化（一般1~3句话，除非用户在请教技术/看屏幕问题时才条理清晰地展开解答）。",
};

const LOCAL_STORAGE_KEY = "vpet_gpt_settings_v1";

export function normalizeBaseUrl(url: string): string {
  const trimmed = url.trim().replace(/\/+$/, "");
  return trimmed || "https://api.openai.com/v1";
}

export async function loadSettings(): Promise<AppSettings> {
  try {
    const raw = await invoke<string | null>("load_app_settings");
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AppSettings>;
      return { ...DEFAULT_SETTINGS, ...parsed };
    }
  } catch {
    const local = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (local) {
      try {
        return { ...DEFAULT_SETTINGS, ...(JSON.parse(local) as Partial<AppSettings>) };
      } catch {
        // Ignore
      }
    }
  }
  return { ...DEFAULT_SETTINGS };
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  const json = JSON.stringify(settings, null, 2);
  localStorage.setItem(LOCAL_STORAGE_KEY, json);
  try {
    await invoke("save_app_settings", { json });
  } catch {
    // Browser preview fallback
  }
}
