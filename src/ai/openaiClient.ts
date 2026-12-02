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

export async function streamChatCompletion(params: StreamChatParams): Promise<string> {
  const { settings, systemPrompt, history, userText, screenshotDataUrl, signal, onToken } = params;
  if (!settings.apiKey.trim()) {
    throw new Error("请先在设置中填写 OpenAI API Key");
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
