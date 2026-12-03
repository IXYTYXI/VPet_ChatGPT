import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { AppSettings, normalizeBaseUrl } from "./settings";

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
  hasScreenshot?: boolean;
}

export interface StreamChatParams {
  settings: AppSettings;
  systemPrompt: string;
  history: ChatTurn[];
  userText: string;
  screenshotDataUrl?: string;
  signal?: AbortSignal;
  onToken: (fullRawText: string) => void;
}

export interface CodexAuthStatus {
  cliFound: boolean;
  cliPath: string | null;
  authFound: boolean;
  ready: boolean;
  message: string;
}

export async function checkCodexAuthStatus(): Promise<CodexAuthStatus> {
  try {
    return await invoke<CodexAuthStatus>("check_codex_auth");
  } catch (e) {
    return {
      cliFound: false,
      cliPath: null,
      authFound: false,
      ready: false,
      message: `无法检测本机登录状态: ${e}`,
    };
  }
}

export async function streamChatCompletion(params: StreamChatParams): Promise<string> {
  if (params.settings.authMode === "codex-login") {
    return streamViaCodexSession(params);
  }
  return streamViaOpenAIApi(params);
}

/**
 * Keyless mode: Directly reuses the user's logged-in ChatGPT / Codex Desktop subscription session
 * (~/.codex/auth.json via bundled codex-cli) with zero API key!
 */
async function streamViaCodexSession(params: StreamChatParams): Promise<string> {
  const { systemPrompt, history, userText, screenshotDataUrl, onToken } = params;

  const historyLines = history
    .slice(-10)
    .map((m) => `${m.role === "user" ? "用户" : "桌宠"}: ${m.content}`)
    .join("\n");

  const effectiveUserMsg =
    userText ||
    (screenshotDataUrl ? "请看看我现在的电脑屏幕画面，陪我聊聊或帮我解答上面的内容吧！" : "嗨！");

  const compositePrompt = `${systemPrompt}

${historyLines ? `【近期对话记录】\n${historyLines}\n` : ""}【当前用户消息】
${effectiveUserMsg}

请直接以桌宠身份回复（不要调用任何本地命令，务必在最开头保留 [mood:...|say:...|action:...] 控制标签）：`;

  let unlisten: (() => void) | undefined;
  try {
    unlisten = await listen<string>("codex-stream-token", (ev) => {
      if (typeof ev.payload === "string" && ev.payload.length > 0) {
        onToken(ev.payload);
      }
    });

    const reply = await invoke<string>("codex_session_chat", {
      prompt: compositePrompt,
      screenshotDataUrl: screenshotDataUrl ?? null,
    });
    onToken(reply);
    return reply;
  } finally {
    unlisten?.();
  }
}

async function streamViaOpenAIApi(params: StreamChatParams): Promise<string> {
  const { settings, systemPrompt, history, userText, screenshotDataUrl, signal, onToken } = params;
  if (!settings.apiKey.trim()) {
    throw new Error("当前为 API Key 模式，请填写 API Key 或切换为「免 Key · 本机 ChatGPT 登录额度」");
  }

  const baseUrl = normalizeBaseUrl(settings.apiBaseUrl);
  const recentHistory = history.slice(-14).map((m) => ({
    role: m.role,
    content: m.content,
  }));

  const userContent = screenshotDataUrl
    ? [
        {
          type: "text",
          text: userText || "请看看我现在的电脑屏幕，跟我聊聊或帮我解答上面的内容吧！",
        },
        {
          type: "image_url",
          image_url: {
            url: screenshotDataUrl,
            detail: "auto",
          },
        },
      ]
    : userText;

  const response = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${settings.apiKey.trim()}`,
    },
    body: JSON.stringify({
      model: settings.chatModel.trim() || "gpt-4o-mini",
      stream: true,
      temperature: 0.75,
      messages: [
        { role: "system", content: systemPrompt },
        ...recentHistory,
        { role: "user", content: userContent },
      ],
    }),
    signal,
  });

  if (!response.ok) {
    const errBody = await response.text().catch(() => "");
    throw new Error(`API 请求失败 (${response.status}): ${errBody.slice(0, 200) || response.statusText}`);
  }

  const contentType = response.headers.get("content-type") || "";
  if (!contentType.includes("text/event-stream") || !response.body) {
    const json = await response.json();
    const full = json?.choices?.[0]?.message?.content ?? "";
    onToken(full);
    return full;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";
  let accumulated = "";

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line.startsWith("data:")) continue;
      const dataStr = line.slice(5).trim();
      if (!dataStr || dataStr === "[DONE]") continue;

      try {
        const parsed = JSON.parse(dataStr);
        const delta = parsed?.choices?.[0]?.delta?.content;
        if (typeof delta === "string" && delta.length > 0) {
          accumulated += delta;
          onToken(accumulated);
        }
      } catch {
        // Ignore partial chunk JSON errors
      }
    }
  }

  return accumulated;
}
