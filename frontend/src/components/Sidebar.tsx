import { useState } from "react";
import Icon from "./Icon";
import type { Provider, ServerConfig, Settings, Store } from "../types";

interface Props {
  settings: Settings;
  onSettings: (s: Settings) => void;
  config: ServerConfig | null;
  stores: Store[];
  active: string | null;
  onSelect: (name: string) => void;
  onDelete: (name: string) => void;
  onNew: () => void;
  onClear: () => void;
  open: boolean;
  onClose: () => void;
  theme: "dark" | "light";
  onToggleTheme: () => void;
}

function KeyField({ label, value, serverKey, onChange }: {
  label: string; value: string; serverKey?: boolean; onChange: (v: string) => void;
}) {
  const [show, setShow] = useState(false);
  return (
    <label>
      <span className="label-row">{label} {serverKey && <span className="chip">server key set</span>}</span>
      <div className="input-row">
        <input
          type={show ? "text" : "password"} value={value} autoComplete="off"
          placeholder={serverKey ? "Optional — using server key" : "Paste your key"}
          onChange={(e) => onChange(e.target.value)}
        />
        <button className="icon-btn" onClick={() => setShow(!show)} aria-label="Show or hide key">
          <Icon name={show ? "eyeoff" : "eye"} />
        </button>
      </div>
    </label>
  );
}

export default function Sidebar(p: Props) {
  const { settings, config, stores } = p;
  const provider = settings.provider;
  const providers = Object.entries(config?.providers ?? {}) as [Provider, NonNullable<ServerConfig["providers"][Provider]>][];
  const chat = config?.providers[provider];
  const embed = config?.providers[settings.embedder];
  const usesLocal = provider === "local" || settings.embedder === "local";

  const patch = (changes: Partial<Settings>) => p.onSettings({ ...settings, ...changes });
  const setKey = (id: string, v: string) => patch({ apiKeys: { ...settings.apiKeys, [id]: v } });

  return (
    <>
      <div className={`backdrop ${p.open ? "show" : ""}`} onClick={p.onClose} />
      <aside className={`sidebar ${p.open ? "open" : ""}`}>
        <div className="brand">
          <div>
            <h1>RAG</h1>
            <p>Ask your documents</p>
          </div>
          <button className="icon-btn" onClick={p.onToggleTheme} title="Toggle theme" aria-label="Toggle theme">
            <Icon name={p.theme === "dark" ? "sun" : "moon"} />
          </button>
        </div>

        <section>
          <h2>Collections</h2>
          <button className="btn primary block" onClick={p.onNew}>
            <Icon name="plus" /> New collection
          </button>
          <ul className="store-list">
            {stores.length === 0 && <li className="muted small">Nothing here yet.</li>}
            {stores.map((s) => (
              <li key={s.name} className={s.name === p.active ? "active" : ""}>
                <button className="store-main" onClick={() => p.onSelect(s.name)}>
                  <strong>{s.name}</strong>
                  <span className="muted small">
                    {s.document_count} doc{s.document_count === 1 ? "" : "s"} · {s.chunk_count} chunks ·{" "}
                    {s.provider}
                  </span>
                </button>
                <button
                  className="icon-btn danger"
                  title="Delete collection"
                  aria-label={`Delete ${s.name}`}
                  onClick={() => {
                    if (confirm(`Delete collection "${s.name}"? This cannot be undone.`)) p.onDelete(s.name);
                  }}
                >
                  <Icon name="trash" />
                </button>
              </li>
            ))}
          </ul>
        </section>

        <section>
          <h2>Chat model</h2>
          <label>
            Provider
            <select value={provider} onChange={(e) => patch({ provider: e.target.value as Provider })}>
              {providers.map(([id, info]) => <option key={id} value={id}>{info.label}</option>)}
            </select>
          </label>

          {chat?.needs_key && (
            <KeyField
              label="API key" value={settings.apiKeys[provider] ?? ""} serverKey={chat.server_key}
              onChange={(v) => setKey(provider, v)}
            />
          )}

          <label>
            Model
            <input
              list={`models-${provider}`} value={settings.model[provider] ?? ""} spellCheck={false}
              placeholder={provider === "local" ? "e.g. llama3.2" : "Model id"}
              onChange={(e) => patch({ model: { ...settings.model, [provider]: e.target.value } })}
            />
            <datalist id={`models-${provider}`}>
              {(chat?.models ?? []).map((m) => <option key={m} value={m} />)}
            </datalist>
          </label>

          <label>
            <span className="label-row">Temperature <b>{settings.temperature.toFixed(1)}</b></span>
            <input type="range" min={0} max={1} step={0.1} value={settings.temperature}
              onChange={(e) => patch({ temperature: Number(e.target.value) })} />
          </label>
          <label>
            <span className="label-row">Retrieved passages <b>{settings.topK}</b></span>
            <input type="range" min={2} max={12} step={1} value={settings.topK}
              onChange={(e) => patch({ topK: Number(e.target.value) })} />
          </label>
        </section>

        <section>
          <h2>Embeddings</h2>
          <p className="muted small note">Used when you build a new collection. Chat works with any provider above.</p>
          <label>
            Provider
            <select value={settings.embedder} onChange={(e) => patch({ embedder: e.target.value as Provider })}>
              {providers.filter(([, i]) => i.can_embed).map(([id, info]) => (
                <option key={id} value={id}>{info.label}</option>
              ))}
            </select>
          </label>
          {embed?.needs_key && settings.embedder !== provider && (
            <KeyField
              label="Embeddings API key" value={settings.apiKeys[settings.embedder] ?? ""} serverKey={embed.server_key}
              onChange={(v) => setKey(settings.embedder, v)}
            />
          )}
          {settings.embedder === "local" && (
            <label>
              Embedding model
              <input value={settings.localEmbedModel} spellCheck={false} placeholder="nomic-embed-text"
                onChange={(e) => patch({ localEmbedModel: e.target.value })} />
            </label>
          )}
        </section>

        {usesLocal && (
          <section>
            <h2>Local server</h2>
            <label>
              Base URL (OpenAI-compatible)
              <input value={settings.localUrl} spellCheck={false} placeholder={config?.local_url}
                onChange={(e) => patch({ localUrl: e.target.value })} />
            </label>
            <p className="muted small note">
              Ollama: http://localhost:11434/v1 · LM Studio: http://localhost:1234/v1. The backend calls this
              address, so it must be reachable from where the backend runs.
            </p>
          </section>
        )}

        <button className="btn ghost block" onClick={p.onClear}>
          Clear conversation
        </button>
      </aside>
    </>
  );
}
