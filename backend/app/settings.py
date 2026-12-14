import os
from pathlib import Path

from dotenv import load_dotenv

load_dotenv()

ROOT_DIR = Path(__file__).resolve().parents[2]
DATA_DIR = Path(os.getenv("DATA_DIR", ROOT_DIR / "data")).resolve()
VECTOR_DIR = DATA_DIR / "vector_stores"
VECTOR_DIR.mkdir(parents=True, exist_ok=True)

# Built React app (copied here by the Dockerfile, or `npm run build` output locally).
FRONTEND_DIST = Path(os.getenv("FRONTEND_DIST", ROOT_DIR / "frontend" / "dist"))

# Comma-separated list of extra allowed origins (the Vite dev server is always allowed).
CORS_ORIGINS = [o.strip() for o in os.getenv("CORS_ORIGINS", "").split(",") if o.strip()]

MAX_UPLOAD_MB = int(os.getenv("MAX_UPLOAD_MB", "50"))


ENV_KEYS = {
    "openai": "OPENAI_API_KEY",
    "google": "GOOGLE_API_KEY",
    "groq": "GROQ_API_KEY",
    "openrouter": "OPENROUTER_API_KEY",
}

# Default endpoint for the "local" provider (Ollama; LM Studio is http://localhost:1234/v1).
LOCAL_LLM_URL = os.getenv("LOCAL_LLM_URL", "http://localhost:11434/v1")
# The local provider makes the *server* call a user-supplied URL. Turn off on public deployments.
LOCAL_MODELS_ENABLED = os.getenv("LOCAL_MODELS_ENABLED", "true").lower() in ("1", "true", "yes")


def env_key(provider: str) -> str:
    name = ENV_KEYS.get(provider)
    return os.getenv(name, "") if name else ""
