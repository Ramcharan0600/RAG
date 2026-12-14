"""FastAPI app: JSON/SSE API for the RAG engine + static hosting of the React build."""
from __future__ import annotations

import json
import shutil
import tempfile
from pathlib import Path
from typing import AsyncIterator, List, Literal, Optional

from fastapi import FastAPI, File, Form, Header, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from langchain_core.messages import AIMessage, BaseMessage, HumanMessage
from pydantic import BaseModel, Field

from . import rag, settings

app = FastAPI(title="RAG API", version="2.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173", *settings.CORS_ORIGINS],
    allow_methods=["*"],
    allow_headers=["*"],
)

Provider = Literal["openai", "google", "groq", "openrouter", "local"]


@app.exception_handler(rag.RagError)
async def rag_error_handler(_, exc: rag.RagError):
    from fastapi.responses import JSONResponse

    return JSONResponse(status_code=400, content={"detail": str(exc)})


def resolve_key(provider: str, header_key: Optional[str]) -> str:
    return (header_key or "").strip() or settings.env_key(provider)


def user_base_url(value: str) -> str:
    """Only the local provider may use a caller-supplied URL; require http(s)."""
    value = value.strip()
    if value and not value.startswith(("http://", "https://")):
        raise rag.RagError("The local server URL must start with http:// or https://")
    return value


# ------------------------------------------------------------------ meta
@app.get("/api/health")
def health():
    return {"status": "ok"}


@app.get("/api/config")
def config():
    return {
        "providers": {
            pid: {
                "label": cfg["label"],
                "models": cfg["models"],
                "needs_key": cfg["needs_key"],
                "can_embed": bool(cfg["embed_model"]),
                "embed_model": cfg["embed_model"],
                "server_key": bool(settings.env_key(pid)),
            }
            for pid, cfg in rag.PROVIDERS.items()
            if pid != "local" or settings.LOCAL_MODELS_ENABLED
        },
        "local_url": settings.LOCAL_LLM_URL,
        "extensions": sorted(rag.SUPPORTED_EXTENSIONS),
        "max_upload_mb": settings.MAX_UPLOAD_MB,
    }


# ---------------------------------------------------------------- stores
@app.get("/api/stores")
def get_stores():
    return rag.list_vectorstores()


@app.post("/api/stores")
def create_store(
    name: str = Form(...),
    provider: Provider = Form(...),
    embedding_model: str = Form(""),
    base_url: str = Form(""),
    files: List[UploadFile] = File(...),
    x_api_key: Optional[str] = Header(None),
):
    if not name.strip():
        raise rag.RagError("Enter a knowledge base name.")
    api_key = resolve_key(provider, x_api_key)
    max_bytes = settings.MAX_UPLOAD_MB * 1024 * 1024

    tmp_dir = Path(tempfile.mkdtemp(prefix="rag_upload_"))
    try:
        paths: List[Path] = []
        total = 0
        for upload in files:
            filename = Path(upload.filename or "").name
            if Path(filename).suffix.lower() not in rag.SUPPORTED_EXTENSIONS:
                raise rag.RagError(f"Unsupported file type: {filename or '(unnamed)'}")
            target = tmp_dir / filename
            with target.open("wb") as out:
                while chunk := upload.file.read(1024 * 1024):
                    total += len(chunk)
                    if total > max_bytes:
                        raise HTTPException(413, f"Uploads exceed the {settings.MAX_UPLOAD_MB} MB limit.")
                    out.write(chunk)
            paths.append(target)
        return rag.build_vectorstore(paths, name, provider, api_key, embedding_model, user_base_url(base_url))
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


@app.delete("/api/stores/{name}", status_code=204)
def remove_store(name: str):
    rag.delete_vectorstore(name)


# ------------------------------------------------------------------ chat
class HistoryItem(BaseModel):
    role: Literal["user", "assistant"]
    content: str


class ChatRequest(BaseModel):
    store: str
    question: str = Field(min_length=1, max_length=8000)
    provider: Provider
    model: str
    temperature: float = Field(0.2, ge=0, le=1)
    top_k: int = Field(6, ge=1, le=20)
    local_url: str = ""
    history: List[HistoryItem] = []


def sse(event: str, data: dict) -> str:
    return f"event: {event}\ndata: {json.dumps(data)}\n\n"


@app.post("/api/chat")
async def chat(
    req: ChatRequest,
    x_api_key: Optional[str] = Header(None),
    x_embedding_key: Optional[str] = Header(None),
):
    api_key = resolve_key(req.provider, x_api_key)
    base_url = user_base_url(req.local_url)
    # Retrieval uses whichever provider embedded the store (recorded in its metadata); chat can differ.
    embed_provider = next((s["provider"] for s in rag.list_vectorstores() if s["name"] == req.store), "")
    embed_key = resolve_key(embed_provider, x_embedding_key)
    # Build everything up-front so config problems become a clean 400, not a broken stream.
    vectorstore = rag.load_vectorstore(req.store, embed_key, base_url)
    chain = rag.create_rag_chain(
        vectorstore, req.provider, req.model, req.temperature, req.top_k, api_key, base_url
    )
    history: List[BaseMessage] = [
        HumanMessage(content=h.content) if h.role == "user" else AIMessage(content=h.content)
        for h in req.history
    ]

    async def stream() -> AsyncIterator[str]:
        try:
            async for part in chain.astream({"input": req.question, "chat_history": history}):
                if "context" in part:
                    yield sse("sources", {"sources": [rag.serialize_source(d) for d in part["context"]]})
                if part.get("answer"):
                    yield sse("token", {"text": part["answer"]})
            yield sse("done", {})
        except Exception as exc:  # surface provider errors (bad key, quota...) to the UI
            yield sse("error", {"detail": str(exc)})

    return StreamingResponse(
        stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


# -------------------------------------------------------------- frontend
dist = settings.FRONTEND_DIST
if dist.exists():
    app.mount("/assets", StaticFiles(directory=dist / "assets"), name="assets")

    @app.get("/{path:path}", include_in_schema=False)
    def spa(path: str):
        if path.startswith("api/"):
            raise HTTPException(404)
        candidate = (dist / path).resolve()
        if path and candidate.is_file() and dist.resolve() in candidate.parents:
            return FileResponse(candidate)
        return FileResponse(dist / "index.html")
