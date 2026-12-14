import { useCallback, useEffect, useRef, useState } from "react";
import { createStore, deleteStore, getConfig, getStores, streamChat } from "./api";
import Chat from "./components/Chat";
import Sidebar from "./components/Sidebar";
import UploadDialog from "./components/UploadDialog";
import { useSettings, useTheme, useToasts } from "./hooks";
import type { Message, ServerConfig, Store } from "./types";

const uid = () => crypto.randomUUID();

export default function App() {
  const [settings, setSettings] = useSettings();
  const [theme, toggleTheme] = useTheme();
  const { toasts, push, dismiss } = useToasts();

  const [config, setConfig] = useState<ServerConfig | null>(null);
  const [stores, setStores] = useState<Store[]>([]);
  const [active, setActive] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [dialog, setDialog] = useState(false);
  const [menu, setMenu] = useState(false);
  const abort = useRef<AbortController | null>(null);

  const store = stores.find((s) => s.name === active) ?? null;

  useEffect(() => {
    Promise.all([getConfig(), getStores()])
      .then(([c, s]) => {
        setConfig(c);
        setStores(s);
      })
      .catch((e) => push("error", `Could not reach the API: ${e.message}`));
  }, [push]);

  const stop = useCallback(() => abort.current?.abort(), []);

  const clear = useCallback(() => {
    stop();
    setMessages([]);
  }, [stop]);

  const select = (name: string) => {
    const s = stores.find((x) => x.name === name);
    if (!s || name === active) return setMenu(false);
    clear();
    setActive(name);
    // Chat can use any provider; only retrieval is tied to the embedder (its key is sent automatically).
    if (s.provider !== settings.embedder) setSettings({ ...settings, embedder: s.provider });
    setMenu(false);
  };

  const ask = useCallback(
    async (question: string, history: Message[]) => {
      if (!store) return;
      const reply: Message = { id: uid(), role: "assistant", content: "", streaming: true };
      setMessages([...history, { id: uid(), role: "user", content: question }, reply]);
      setBusy(true);
      const ctrl = new AbortController();
      abort.current = ctrl;

      const update = (fn: (m: Message) => Message) =>
        setMessages((prev) => prev.map((m) => (m.id === reply.id ? fn(m) : m)));

      try {
        await streamChat(
          store, question, history, settings,
          {
            onSources: (sources) => update((m) => ({ ...m, sources })),
            onToken: (text) => update((m) => ({ ...m, content: m.content + text })),
          },
          ctrl.signal,
        );
        update((m) => ({ ...m, streaming: false }));
      } catch (e) {
        const aborted = e instanceof DOMException && e.name === "AbortError";
        update((m) => ({
          ...m,
          streaming: false,
          error: aborted ? undefined : (e as Error).message,
          content: aborted && !m.content ? "_Generation stopped._" : m.content,
        }));
      } finally {
        setBusy(false);
        abort.current = null;
      }
    },
    [store, settings],
  );

  const send = (text: string) => ask(text, messages);

  const regenerate = () => {
    // Drop the last assistant reply and re-ask the preceding user question.
    const lastUser = [...messages].reverse().findIndex((m) => m.role === "user");
    if (lastUser === -1) return;
    const idx = messages.length - 1 - lastUser;
    ask(messages[idx].content, messages.slice(0, idx));
  };

  const build = async (name: string, files: File[]) => {
    setUploading(true);
    try {
      const created = await createStore(name, settings, files);
      setStores(await getStores());
      clear();
      setActive(created.name);
      setDialog(false);
      push("success", `Indexed ${created.document_count} document(s) into ${created.chunk_count} chunks.`);
    } catch (e) {
      push("error", (e as Error).message);
    } finally {
      setUploading(false);
    }
  };

  const remove = async (name: string) => {
    try {
      await deleteStore(name);
      setStores((s) => s.filter((x) => x.name !== name));
      if (name === active) {
        clear();
        setActive(null);
      }
    } catch (e) {
      push("error", (e as Error).message);
    }
  };

  return (
    <div className="app">
      <Sidebar
        settings={settings} onSettings={setSettings} config={config}
        stores={stores} active={active} onSelect={select} onDelete={remove}
        onNew={() => { setDialog(true); setMenu(false); }}
        onClear={() => { clear(); setMenu(false); }}
        open={menu} onClose={() => setMenu(false)}
        theme={theme} onToggleTheme={toggleTheme}
      />
      <Chat
        store={store} messages={messages} busy={busy}
        onSend={send} onStop={stop} onRegenerate={regenerate}
        onNew={() => setDialog(true)} onMenu={() => setMenu(true)}
        providerLabel={`${config?.providers[settings.provider]?.label ?? settings.provider} · ${settings.model[settings.provider]}`}
      />
      {dialog && config && (
        <UploadDialog
          extensions={config.extensions} maxMb={config.max_upload_mb}
          busy={uploading} onSubmit={build} onClose={() => setDialog(false)}
        />
      )}
      <div className="toasts" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.kind}`} onClick={() => dismiss(t.id)}>
            {t.text}
          </div>
        ))}
      </div>
    </div>
  );
}
