# RAG

Conversational Retrieval-Augmented Generation over your own documents.
**React + TypeScript** frontend, **FastAPI + LangChain + ChromaDB** backend. Chat with OpenAI, Google Gemini, Groq, OpenRouter or a local model.

## ✨ Features

- Streaming answers (token by token) with a **Stop** button and **Regenerate**
- Drag-and-drop upload of PDF / TXT / DOCX / CSV into named, persistent knowledge bases
- Switch or delete knowledge bases from the sidebar; the provider auto-matches the one that embedded the store
- Expandable source cards (file, page, matched passage) on every answer
- Markdown rendering, copy button, suggested prompts, light/dark theme, mobile-friendly layout
- API keys are kept in the browser (localStorage) and sent per request — or set them server-side in `.env`

## 🔌 Model providers

| Provider | Chat | Embeddings | Key env var |
|---|---|---|---|
| OpenAI | yes | yes | `OPENAI_API_KEY` |
| Google Gemini | yes | yes | `GOOGLE_API_KEY` |
| Groq | yes | no | `GROQ_API_KEY` |
| OpenRouter | yes (any model id) | no | `OPENROUTER_API_KEY` |
| Local (Ollama, LM Studio, llama.cpp, vLLM…) | yes | yes | none |

- **Embeddings are chosen per collection**, separately from chat. Groq and OpenRouter have no embedding models, so
  embed with OpenAI, Google or a local model — then chat with whichever provider you like. A collection remembers its embedder.
- **Local models** use any OpenAI-compatible server. Ollama: `ollama pull llama3.2 && ollama pull nomic-embed-text`,
  then pick *Local* in the sidebar (default URL `http://localhost:11434/v1`; LM Studio uses `:1234/v1`).
  The *backend* calls that URL, so in Docker use `host.docker.internal` (preconfigured in `docker-compose.yml`),
  and a cloud deployment cannot reach a model on your own computer.
- Switching the embedding model after building a collection is not possible; rebuild the collection instead.

## 🗂 Project layout

```text
backend/app/
  main.py        FastAPI routes (REST + SSE streaming) and static hosting of the React build
  rag.py         ingestion, Chroma stores, history-aware retrieval chain
  settings.py    paths and env config
frontend/src/
  App.tsx        state + orchestration          api.ts    fetch / SSE client
  components/    Sidebar, Chat, MessageBubble, UploadDialog
  styles.css     themes and layout
legacy/          the previous Streamlit app (reference only)
```

### API

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/config` | models, supported extensions, which provider keys the server has |
| GET | `/api/stores` | list knowledge bases |
| POST | `/api/stores` | multipart: `name`, `provider`, `files[]` → build a knowledge base |
| DELETE | `/api/stores/{name}` | delete a knowledge base |
| POST | `/api/chat` | JSON body → SSE stream of `sources`, `token`, `done` / `error` events |

Keys go in the `X-Api-Key` header (chat) and `X-Embedding-Key` (retrieval, when the collection's embedder differs); if omitted the server falls back to its env vars.

## 🚀 Run locally (development)

```bash
# 1. backend  (Python 3.11+)
python -m venv .venv && source .venv/bin/activate      # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env                                   # optional: add server-side keys
uvicorn backend.app.main:app --reload --port 8000

# 2. frontend (Node 20+), in another terminal
cd frontend
npm install
npm run dev                                            # http://localhost:5173, proxies /api to :8000
```

## 🐳 Run / deploy with Docker

The Dockerfile builds the React app and serves it from FastAPI, so there is **one container, one port**.

```bash
docker compose up --build        # http://localhost:8000
```

Knowledge bases persist in `./data` (mounted at `/app/data`).

### Deploy to Render (or any Docker host)

1. Push the repo and create a **Web Service** with runtime **Docker** (the app listens on `$PORT`).
2. Add a **persistent disk** mounted at `/app/data`, otherwise knowledge bases vanish on redeploy.
3. Optionally set `OPENAI_API_KEY` / `GOOGLE_API_KEY`. Without them, each user pastes their own key in the UI.

### Environment variables

| Variable | Default | Meaning |
|---|---|---|
| `OPENAI_API_KEY`, `GOOGLE_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY` | – | server-side fallback keys |
| `LOCAL_LLM_URL` | `http://localhost:11434/v1` | default endpoint for the local provider |
| `LOCAL_MODELS_ENABLED` | `true` | set `false` on public deployments (see security notes) |
| `DATA_DIR` | `./data` | where vector stores live |
| `MAX_UPLOAD_MB` | `50` | total upload limit per request |
| `CORS_ORIGINS` | – | extra allowed origins (only if the UI is hosted separately) |
| `FRONTEND_DIST` | `frontend/dist` | location of the built React app |

## ⚠️ Security notes

- The API has **no authentication**. If you set server-side keys on a public deployment, anyone can spend them and
  delete knowledge bases — put it behind auth (reverse proxy, Render private service, etc.) or leave the keys unset.
- Knowledge bases are shared by everyone using the instance.
- The *local* provider lets a caller make the server request an arbitrary http(s) URL (SSRF). Fine on your own machine; on a public deployment set `LOCAL_MODELS_ENABLED=false`.
