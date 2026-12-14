import { useCallback, useEffect, useState } from "react";
import type { Settings } from "./types";

const DEFAULT_SETTINGS: Settings = {
  provider: "openai",
  embedder: "openai",
  model: {
    openai: "gpt-4o-mini",
    google: "gemini-2.5-flash",
    groq: "llama-3.3-70b-versatile",
    openrouter: "openai/gpt-4o-mini",
    local: "llama3.2",
  },
  apiKeys: {},
  localUrl: "",
  localEmbedModel: "nomic-embed-text",
  temperature: 0.2,
  topK: 6,
};

/** useState that mirrors to localStorage. */
export function usePersistentState<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key);
      return raw ? ({ ...(initial as object), ...JSON.parse(raw) } as T) : initial;
    } catch {
      return initial;
    }
  });
  useEffect(() => {
    localStorage.setItem(key, JSON.stringify(value));
  }, [key, value]);
  return [value, setValue] as const;
}

export function useSettings() {
  const [settings, setSettings] = usePersistentState<Settings>("rag-studio:settings", DEFAULT_SETTINGS);
  // Saved settings from older versions lack newer providers; fill the gaps one level deep.
  const merged: Settings = {
    ...settings,
    model: { ...DEFAULT_SETTINGS.model, ...settings.model },
    apiKeys: { ...settings.apiKeys },
  };
  return [merged, setSettings] as const;
}

export type Theme = "dark" | "light";

export function useTheme() {
  const [theme, setTheme] = useState<Theme>(() => {
    const saved = localStorage.getItem("rag-studio:theme") as Theme | null;
    if (saved) return saved;
    return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
  });
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("rag-studio:theme", theme);
  }, [theme]);
  const toggle = useCallback(() => setTheme((t) => (t === "dark" ? "light" : "dark")), []);
  return [theme, toggle] as const;
}

export interface Toast {
  id: number;
  kind: "error" | "success";
  text: string;
}

export function useToasts() {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const push = useCallback(
    (kind: Toast["kind"], text: string) => {
      const id = Date.now() + Math.random();
      setToasts((t) => [...t, { id, kind, text }]);
      setTimeout(() => dismiss(id), 6000);
    },
    [dismiss],
  );
  return { toasts, push, dismiss };
}
