import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { isTauriRuntime } from "../vpet/frameCache";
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

export interface LanPingStatus {
  ok: boolean;
  codexReady: boolean;
  message: string;
}

export async function checkCodexAuthStatus(): Promise<CodexAuthStatus> {
  if (!isTauriRuntime()) {
    return {
      cliFound: false,
      cliPath: null,
      authFound: false,
      ready: false,
      message: "手机/网页端请使用「局域网连电脑免Key」或「中转站/API Key直连」",
    };
  }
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

export async function pingLanBridge(lanUrl: string): Promise<LanPingStatus> {
  const clean = lanUrl.trim().replace(/\/+$/, "");
  if (!clean) {
    return { ok: false, codexReady: false, message: "请填写电脑局域网地址" };
  }
  try {
    const resp = await fetch(`${clean}/api/ping`, { method: "GET" });
    if (!resp.ok) {
      return { ok: false, codexReady: false, message: `连接返回 HTTP ${resp.status}` };
    }
    const data = await resp.json();
    return {
      ok: Boolean(data?.ok),
      codexReady: Boolean(data?.codexReady),
      message: data?.message || "局域网电脑网关已连通！",
    };
  } catch {
    return {
      ok: false,
      codexReady: false,
      message: "未连上电脑网关（请确认手机与电脑在同一 Wi-Fi 且电脑端已开启手机局域网服务）",
    };
  }
}

function buildCompositePrompt(
  systemPrompt: string,
  history: ChatTurn[],
  userText: string,
  hasImage: boolean
): string {
  const historyLines = history
    .slice(-10)
    .map((m) => `${m.role === "user" ? "用户" : "桌宠"}: ${m.content}`)
    .join("\n");

  const effectiveUserMsg =
    userText || (hasImage ? "请看看我发给你的这张图片/屏幕画面，陪我聊聊或帮我解答吧！" : "嗨！");

  return `${systemPrompt}

${historyLines ? `【近期对话记录】\n${historyLines}\n` : ""}【当前用户消息】
${effectiveUserMsg}

请直接以桌宠身份回复（不要调用任何本地命令，务必在最开头保留 [mood:...|say:...|action:...] 控制标签）：`;
}

export async function streamChatCompletion(params: StreamChatParams): Promise<string> {
  if (params.settings.authMode === "codex-login") {
    return streamViaCodexSession(params);
  }
  if (params.settings.authMode === "lan-bridge") {
    return streamViaLanBridge(params);
  }
  return streamViaOpenAIApi(params);
}

async function streamViaCodexSession(params: StreamChatParams): Promise<string> {
  const { systemPrompt, history, userText, screenshotDataUrl, onToken } = params;
  const compositePrompt = buildCompositePrompt(
    systemPrompt,
    history,
    userText,
    Boolean(screenshotDataUrl)
  );

  let unlisten: (() => void) | undefined;
  try {
    if (isTauriRuntime()) {
      unlisten = await listen<string>("codex-stream-token", (ev) => {
        if (typeof ev.payload === "string" && ev.payload.length > 0) {
          onToken(ev.payload);
        }
      });
    }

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

/**
 * Mobile -> PC LAN Gateway mode: shares the PC's keyless ChatGPT / Codex Desktop session over Wi-Fi!
 */
async function streamViaLanBridge(params: StreamChatParams): Promise<string> {
  const { settings, systemPrompt, history, userText, screenshotDataUrl, signal, onToken } = params;
  const base = settings.lanBridgeUrl.trim().replace(/\/+$/, "");
  if (!base) {
    throw new Error("请先在设置中填写电脑局域网桥接地址（如 http://192.168.1.x:14280）");
  }

  const compositePrompt = buildCompositePrompt(
    systemPrompt,
    history,
    userText,
    Boolean(screenshotDataUrl)
  );

  const resp = await fetch(`${base}/api/codex-chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      prompt: compositePrompt,
      screenshotDataUrl: screenshotDataUrl ?? null,
    }),
    signal,
  });

  const data = await resp.json().catch(() => null);
  if (!resp.ok || !data?.ok) {
    throw new Error(data?.error || `局域网网关请求失败 (${resp.status})`);
  }

  const reply = String(data.reply || "");
  onToken(reply);
  return reply;
}

async function streamViaOpenAIApi(params: StreamChatParams): Promise<string> {
  const { settings, systemPrompt, history, userText, screenshotDataUrl, signal, onToken } = params;
  if (!settings.apiKey.trim()) {
    throw new Error("请先在设置中填写中转站 / OpenAI API Key，或切换为「局域网连电脑免Key」模式");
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
          text: userText || "请看看这张图片画面，跟我聊聊或帮我解答上面的内容吧！",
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
