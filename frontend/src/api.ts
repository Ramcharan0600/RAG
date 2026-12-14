import type { Message, ServerConfig, Settings, Source, Store } from "./types";

async function parseError(res: Response): Promise<string> {
  try {
    const body = await res.json();
    if (typeof body.detail === "string") return body.detail;
    if (Array.isArray(body.detail)) return body.detail.map((d: { msg: string }) => d.msg).join("; ");
  } catch {
    /* fall through */
  }
  return `Request failed (${res.status})`;
}

function keyHeader(key: string): Record<string, string> {
  return key ? { "X-Api-Key": key } : {};
}

export async function getConfig(): Promise<ServerConfig> {
  const res = await fetch("/api/config");
  if (!res.ok) throw new Error(await parseError(res));
  return res.json();
}

export async function getStores(): Promise<Store[]> {
  const res = await fetch("/api/stores");
  if (!res.ok) throw new Error(await parseError(res));
  return res.json();
}

export async function createStore(name: string, settings: Settings, files: File[]): Promise<Store> {
  const form = new FormData();
  form.append("name", name);
  form.append("provider", settings.embedder);
  if (settings.embedder === "local") {
    form.append("embedding_model", settings.localEmbedModel);
    form.append("base_url", settings.localUrl);
  }
  files.forEach((f) => form.append("files", f));
  const res = await fetch("/api/stores", {
    method: "POST",
    headers: keyHeader(settings.apiKeys[settings.embedder] ?? ""),
    body: form,
  });
  if (!res.ok) throw new Error(await parseError(res));
  return res.json();
}

export async function deleteStore(name: string): Promise<void> {
  const res = await fetch(`/api/stores/${encodeURIComponent(name)}`, { method: "DELETE" });
  if (!res.ok) throw new Error(await parseError(res));
}

interface StreamHandlers {
  onSources: (sources: Source[]) => void;
  onToken: (text: string) => void;
}

/** POST /api/chat and consume the Server-Sent Events stream. Resolves when the stream ends. */
export async function streamChat(
  store: Store,
  question: string,
  history: Message[],
  settings: Settings,
  handlers: StreamHandlers,
  signal: AbortSignal,
): Promise<void> {
  const res = await fetch("/api/chat", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...keyHeader(settings.apiKeys[settings.provider] ?? ""),
      // Retrieval needs the key of whichever provider embedded this collection.
      ...(settings.apiKeys[store.provider] ? { "X-Embedding-Key": settings.apiKeys[store.provider] } : {}),
    },
    body: JSON.stringify({
      store: store.name,
      local_url: settings.localUrl,
      question,
      provider: settings.provider,
      model: settings.model[settings.provider],
      temperature: settings.temperature,
      top_k: settings.topK,
      history: history
        .filter((m) => !m.error && m.content)
        .map((m) => ({ role: m.role, content: m.content })),
    }),
    signal,
  });
  if (!res.ok || !res.body) throw new Error(await parseError(res));

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  const dispatch = (raw: string) => {
    let event = "message";
    let data = "";
    for (const line of raw.split("\n")) {
      if (line.startsWith("event:")) event = line.slice(6).trim();
      else if (line.startsWith("data:")) data += line.slice(5).trim();
    }
    if (!data) return;
    const payload = JSON.parse(data);
    if (event === "sources") handlers.onSources(payload.sources);
    else if (event === "token") handlers.onToken(payload.text);
    else if (event === "error") throw new Error(payload.detail);
  };

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx: number;
    while ((idx = buffer.indexOf("\n\n")) !== -1) {
      dispatch(buffer.slice(0, idx));
      buffer = buffer.slice(idx + 2);
    }
  }
}
