import { PetEmotionDirective } from "./personaPrompt";
import { AppSettings, normalizeBaseUrl } from "./settings";

interface SpeechRecLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

/**
 * Cross-WebView audio & speech input:
 * - Uses OpenAI `/v1/audio/transcriptions` when API Key is provided
 * - Automatically falls back to native Web Speech Recognition in keyless ChatGPT login mode!
 */
export class VoiceRecorder {
  private mediaRecorder: MediaRecorder | null = null;
  private stream: MediaStream | null = null;
  private chunks: BlobPart[] = [];
  private mimeType = "";
  private nativeRec: SpeechRecLike | null = null;
  private nativeTranscript = "";
  private usingNative = false;

  async start(useKeylessNative = false): Promise<void> {
    const SpeechRecCtor =
      (window as unknown as Record<string, new () => SpeechRecLike>).SpeechRecognition ||
      (window as unknown as Record<string, new () => SpeechRecLike>).webkitSpeechRecognition;

    if (useKeylessNative && SpeechRecCtor) {
      this.usingNative = true;
      this.nativeTranscript = "";
      const rec = new SpeechRecCtor();
      rec.lang = "zh-CN";
      rec.interimResults = true;
      rec.continuous = true;
      rec.onresult = (ev) => {
        let text = "";
        for (let i = 0; i < ev.results.length; i++) {
          text += ev.results[i][0]?.transcript || "";
        }
        this.nativeTranscript = text.trim();
      };
      this.nativeRec = rec;
      rec.start();
      return;
    }

    this.usingNative = false;
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error("当前环境不支持麦克风录音，请检查系统麦克风权限");
    }

    this.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    this.chunks = [];

    const candidates = [
      "audio/webm;codecs=opus",
      "audio/webm",
      "audio/mp4",
      "audio/ogg;codecs=opus",
    ];
    this.mimeType = candidates.find((m) => MediaRecorder.isTypeSupported(m)) || "";

    this.mediaRecorder = this.mimeType
      ? new MediaRecorder(this.stream, { mimeType: this.mimeType })
      : new MediaRecorder(this.stream);

    this.mediaRecorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) {
        this.chunks.push(e.data);
      }
    };

    this.mediaRecorder.start(100);
  }

  isUsingNativeRecognition(): boolean {
    return this.usingNative;
  }

  async stop(): Promise<{ blob: Blob | null; ext: string; nativeText?: string }> {
    if (this.usingNative && this.nativeRec) {
      const rec = this.nativeRec;
      this.nativeRec = null;
      await new Promise<void>((resolve) => {
        rec.onend = () => resolve();
        rec.onerror = () => resolve();
        try {
          rec.stop();
        } catch {
          resolve();
        }
        window.setTimeout(resolve, 600);
      });
      return { blob: null, ext: "", nativeText: this.nativeTranscript };
    }

    return new Promise((resolve, reject) => {
      const recorder = this.mediaRecorder;
      if (!recorder) {
        this.cleanup();
        reject(new Error("录音尚未启动"));
        return;
      }

      recorder.onstop = () => {
        const finalType = recorder.mimeType || this.mimeType || "audio/mp4";
        const blob = new Blob(this.chunks, { type: finalType });
        const ext = finalType.includes("webm")
          ? "webm"
          : finalType.includes("ogg")
            ? "ogg"
            : finalType.includes("wav")
              ? "wav"
              : "m4a";
        this.cleanup();
        resolve({ blob, ext });
      };

      recorder.onerror = () => {
        this.cleanup();
        reject(new Error("录音过程中发生错误"));
      };

      if (recorder.state !== "inactive") {
        recorder.stop();
      } else {
        this.cleanup();
        reject(new Error("录音已结束"));
      }
    });
  }

  cancel() {
    if (this.nativeRec) {
      try {
        this.nativeRec.stop();
      } catch {
        // Ignore
      }
      this.nativeRec = null;
    }
    if (this.mediaRecorder && this.mediaRecorder.state !== "inactive") {
      try {
        this.mediaRecorder.stop();
      } catch {
        // Ignore
      }
    }
    this.cleanup();
  }

  private cleanup() {
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
    }
    this.stream = null;
    this.mediaRecorder = null;
    this.chunks = [];
  }
}

export async function transcribeWithOpenAI(
  settings: AppSettings,
  audioBlob: Blob,
  ext: string
): Promise<string> {
  if (!settings.apiKey.trim()) {
    throw new Error("免 API Key 模式下若浏览器不支持系统听写，可配置 API Key 启用 OpenAI Whisper/Transcribe");
  }
  if (audioBlob.size < 400) {
    throw new Error("录音时间太短啦，请说话后再结束录音");
  }

  const baseUrl = normalizeBaseUrl(settings.apiBaseUrl);
  const form = new FormData();
  form.append("file", audioBlob, `voice.${ext}`);
  form.append("model", settings.sttModel.trim() || "gpt-4o-mini-transcribe");

  const resp = await fetch(`${baseUrl}/audio/transcriptions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${settings.apiKey.trim()}`,
    },
    body: form,
  });

  if (!resp.ok) {
    const errText = await resp.text().catch(() => "");
    throw new Error(`语音识别失败 (${resp.status}): ${errText.slice(0, 180) || resp.statusText}`);
  }

  const data = await resp.json();
  return (data?.text || "").trim();
}

/**
 * TTS Player:
 * - Uses OpenAI `/v1/audio/speech` (gpt-4o-mini-tts / tts-1) whenever API Key is provided
 * - Seamlessly falls back to system Web Speech Synthesis in zero-key ChatGPT login mode so
 *   speech + mouth animation still work with zero API key!
 */
export class OpenAITtsPlayer {
  private currentAudio: HTMLAudioElement | null = null;
  private currentUrl: string | null = null;
  private abortCtrl: AbortController | null = null;

  stop() {
    this.abortCtrl?.abort();
    this.abortCtrl = null;
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    if (this.currentAudio) {
      this.currentAudio.pause();
      this.currentAudio.src = "";
      this.currentAudio = null;
    }
    if (this.currentUrl) {
      URL.revokeObjectURL(this.currentUrl);
      this.currentUrl = null;
    }
  }

  async speak(params: {
    settings: AppSettings;
    text: string;
    directive?: PetEmotionDirective | null;
    onStart?: () => void;
    onEnd?: () => void;
  }): Promise<void> {
    this.stop();

    const cleanText = params.text.trim();
    if (!cleanText) {
      params.onEnd?.();
      return;
    }

    // If no API key is configured (e.g. pure keyless ChatGPT login mode), use zero-key Web Speech Synthesis
    if (!params.settings.apiKey.trim()) {
      await this.speakViaSystemWebSpeech(cleanText, params.directive, params.onStart, params.onEnd);
      return;
    }

    const ctrl = new AbortController();
    this.abortCtrl = ctrl;

    const baseUrl = normalizeBaseUrl(params.settings.apiBaseUrl);
    const model = params.settings.ttsModel.trim() || "gpt-4o-mini-tts";

    const bodyPayload: Record<string, unknown> = {
      model,
      voice: params.settings.ttsVoice || "nova",
      input: cleanText.slice(0, 1200),
      response_format: "mp3",
    };

    if (model.includes("gpt-4o") && params.directive) {
      const toneMap: Record<string, string> = {
        shining: "Speak in a cheerful, lively, energetic desktop pet girl voice.",
        shy: "Speak in a soft, slightly shy and cute voice.",
        serious: "Speak clearly, warmly, and thoughtfully.",
        self: "Speak in a friendly, natural, cute companion tone.",
      };
      bodyPayload.instructions = toneMap[params.directive.sayStyle] || toneMap.self;
    }

    try {
      const resp = await fetch(`${baseUrl}/audio/speech`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${params.settings.apiKey.trim()}`,
        },
        body: JSON.stringify(bodyPayload),
        signal: ctrl.signal,
      });

      if (!resp.ok) {
        await this.speakViaSystemWebSpeech(cleanText, params.directive, params.onStart, params.onEnd);
        return;
      }

      const blob = await resp.blob();
      if (ctrl.signal.aborted) {
        params.onEnd?.();
        return;
      }

      const url = URL.createObjectURL(blob);
      this.currentUrl = url;
      const audio = new Audio(url);
      this.currentAudio = audio;

      await new Promise<void>((resolve) => {
        audio.onplay = () => params.onStart?.();
        audio.onended = () => {
          this.stop();
          params.onEnd?.();
          resolve();
        };
        audio.onerror = () => {
          this.stop();
          params.onEnd?.();
          resolve();
        };
        audio.play().catch(() => {
          this.stop();
          params.onEnd?.();
          resolve();
        });
      });
    } catch {
      this.stop();
      params.onEnd?.();
    }
  }

  private speakViaSystemWebSpeech(
    text: string,
    directive: PetEmotionDirective | null | undefined,
    onStart?: () => void,
    onEnd?: () => void
  ): Promise<void> {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      onEnd?.();
      return Promise.resolve();
    }

    return new Promise<void>((resolve) => {
      const utter = new SpeechSynthesisUtterance(text.slice(0, 600));
      utter.lang = "zh-CN";
      utter.pitch = directive?.sayStyle === "shining" ? 1.22 : directive?.sayStyle === "shy" ? 1.15 : 1.12;
      utter.rate = 1.05;

      const voices = window.speechSynthesis.getVoices();
      const zhVoice =
        voices.find((v) => v.lang.toLowerCase().startsWith("zh") && v.name.includes(" Ting")) ||
        voices.find((v) => v.lang.toLowerCase().startsWith("zh"));
      if (zhVoice) utter.voice = zhVoice;

      utter.onstart = () => onStart?.();
      utter.onend = () => {
        onEnd?.();
        resolve();
      };
      utter.onerror = () => {
        onEnd?.();
        resolve();
      };
      window.speechSynthesis.speak(utter);
    });
  }
}
