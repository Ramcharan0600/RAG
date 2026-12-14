export type Provider = "openai" | "google" | "groq" | "openrouter" | "local";

export interface Source {
  source: string;
  page: number | null;
  content: string;
}

export interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  sources?: Source[];
  error?: string;
  streaming?: boolean;
}

export interface Store {
  name: string;
  provider: Provider;
  embedding_model: string;
  document_count: number;
  chunk_count: number;
  files?: string[];
}

export interface ProviderInfo {
  label: string;
  models: string[];
  needs_key: boolean;
  can_embed: boolean;
  embed_model: string | null;
  server_key: boolean;
}

export interface ServerConfig {
  providers: Partial<Record<Provider, ProviderInfo>>;
  local_url: string;
  extensions: string[];
  max_upload_mb: number;
}

export interface Settings {
  /** Chat (answering) provider. */
  provider: Provider;
  /** Provider used to embed documents of NEW collections. */
  embedder: Provider;
  model: Record<string, string>;
  apiKeys: Record<string, string>;
  /** Base URL of a local OpenAI-compatible server (Ollama, LM Studio...). Empty = server default. */
  localUrl: string;
  localEmbedModel: string;
  temperature: number;
  topK: number;
}
