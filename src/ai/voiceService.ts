import { PetEmotionDirective } from "./personaPrompt";
import { AppSettings, normalizeBaseUrl } from "./settings";

/**
 * Cross-WebView audio recorder (auto-detects audio/webm on Chromium/WebView2 vs audio/mp4 on macOS WKWebView)
 */
export class VoiceRecorder {
  private mediaRecorder: MediaRecorder | null = null;
  private stream: MediaStream | null = null;
  private chunks: BlobPart[] = [];
  private mimeType = "";

  async start(): Promise<void> {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error("当前环境不支持麦克风录音，请检查麦克风权限");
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

  async stop(): Promise<{ blob: Blob; ext: string }> {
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

/**
 * OpenAI Speech-to-Text (/v1/audio/transcriptions) using gpt-4o-mini-transcribe or whisper-1
 */
export async function transcribeWithOpenAI(
  settings: AppSettings,
  audioBlob: Blob,
  ext: string
): Promise<string> {
  if (!settings.apiKey.trim()) {
    throw new Error("请先在设置中配置 OpenAI API Key");
  }
  if (audioBlob.size < 400) {
    throw new Error("录音时间太短啦，请按住麦克风说话后再松开");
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
 * OpenAI Text-to-Speech (/v1/audio/speech) using gpt-4o-mini-tts / tts-1 (NO Microsoft Edge TTS)
 */
export class OpenAITtsPlayer {
  private currentAudio: HTMLAudioElement | null = null;
  private currentUrl: string | null = null;
  private abortCtrl: AbortController | null = null;

  stop() {
    this.abortCtrl?.abort();
    this.abortCtrl = null;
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
    if (!cleanText || !params.settings.apiKey.trim()) {
      params.onEnd?.();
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

    // Pass expressive voice instructions when using gpt-4o-mini-tts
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
        params.onEnd?.();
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
}
