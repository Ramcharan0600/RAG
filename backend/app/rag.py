"""RAG core: ingestion, vector store management and chain construction.

Framework-agnostic (no Streamlit / FastAPI imports) so it can be reused anywhere.
"""
from __future__ import annotations

import json
import re
import shutil
from pathlib import Path
from typing import List

from langchain.chains import create_history_aware_retriever, create_retrieval_chain
from langchain.chains.combine_documents import create_stuff_documents_chain
from langchain_chroma import Chroma
from langchain_community.document_loaders import CSVLoader, Docx2txtLoader, PyPDFLoader, TextLoader
from langchain_core.documents import Document
from langchain_core.prompts import ChatPromptTemplate, MessagesPlaceholder
from langchain_google_genai import ChatGoogleGenerativeAI, GoogleGenerativeAIEmbeddings
from langchain_openai import ChatOpenAI, OpenAIEmbeddings
from langchain_text_splitters import RecursiveCharacterTextSplitter

from . import settings
from .settings import VECTOR_DIR

SUPPORTED_EXTENSIONS = {".pdf", ".txt", ".csv", ".docx"}

# Everything except Google speaks the OpenAI chat protocol, so one client covers them.
PROVIDERS = {
    "openai": {
        "label": "OpenAI", "base_url": None, "needs_key": True, "embed_model": "text-embedding-3-small",
        "models": ["gpt-4o-mini", "gpt-4.1-mini", "gpt-4.1"],
    },
    "google": {
        "label": "Google Gemini", "base_url": None, "needs_key": True, "embed_model": "models/gemini-embedding-001",
        "models": ["gemini-2.5-flash", "gemini-2.5-pro"],
    },
    "groq": {
        "label": "Groq", "base_url": "https://api.groq.com/openai/v1", "needs_key": True, "embed_model": None,
        "models": ["llama-3.3-70b-versatile", "llama-3.1-8b-instant", "openai/gpt-oss-20b", "openai/gpt-oss-120b"],
    },
    "openrouter": {
        "label": "OpenRouter", "base_url": "https://openrouter.ai/api/v1", "needs_key": True, "embed_model": None,
        "models": ["openai/gpt-4o-mini", "anthropic/claude-sonnet-4.5", "google/gemini-2.5-flash",
                   "meta-llama/llama-3.3-70b-instruct:free"],
    },
    "local": {
        "label": "Local (Ollama / LM Studio)", "base_url": settings.LOCAL_LLM_URL, "needs_key": False,
        "embed_model": "nomic-embed-text", "models": ["llama3.2", "qwen2.5", "mistral"],
    },
}
_NAME_RE = re.compile(r"^[a-zA-Z0-9_-]{1,80}$")


class RagError(ValueError):
    """User-facing error (bad input, missing key, ...)."""


def slugify(value: str) -> str:
    value = re.sub(r"[^a-zA-Z0-9_-]+", "_", value.strip())
    return value.strip("_")[:80] or "my_knowledge_base"


def store_path(name: str) -> Path:
    """Resolve a store directory, rejecting anything that could escape VECTOR_DIR."""
    if not _NAME_RE.match(name):
        raise RagError("Invalid knowledge base name.")
    return VECTOR_DIR / name


# ---------------------------------------------------------------- models
def _provider(provider: str) -> dict:
    cfg = PROVIDERS.get(provider)
    if not cfg:
        raise RagError(f"Unknown provider: {provider}")
    if provider == "local" and not settings.LOCAL_MODELS_ENABLED:
        raise RagError("Local models are disabled on this server.")
    return cfg


def _check_key(provider: str, cfg: dict, api_key: str) -> str:
    if cfg["needs_key"] and not api_key:
        raise RagError(f"Add your {cfg['label']} API key in Settings.")
    return api_key or "not-needed"


def get_llm(provider: str, model: str, temperature: float, api_key: str, base_url: str = ""):
    cfg = _provider(provider)
    key = _check_key(provider, cfg, api_key)
    if not model.strip():
        raise RagError("Choose a chat model in Settings.")
    if provider == "google":
        return ChatGoogleGenerativeAI(model=model, temperature=temperature, google_api_key=key)
    return ChatOpenAI(
        model=model, temperature=temperature, api_key=key, streaming=True,
        base_url=(base_url.strip() or cfg["base_url"]) if provider == "local" else cfg["base_url"],
    )


def get_embeddings(provider: str, api_key: str, model: str = "", base_url: str = ""):
    cfg = _provider(provider)
    if not cfg["embed_model"]:
        raise RagError(
            f"{cfg['label']} has no embedding models. Embed your documents with OpenAI, Google or a local model "
            "(you can still chat with any provider)."
        )
    key = _check_key(provider, cfg, api_key)
    model = model.strip() or cfg["embed_model"]
    if provider == "openai":
        return OpenAIEmbeddings(model=model, api_key=key)
    if provider == "google":
        return GoogleGenerativeAIEmbeddings(model=model, google_api_key=key)
    return OpenAIEmbeddings(  # local, OpenAI-compatible
        model=model, api_key=key, base_url=base_url.strip() or cfg["base_url"], check_embedding_ctx_length=False
    )


# ------------------------------------------------------------- ingestion
def load_file(path: Path) -> List[Document]:
    suffix = path.suffix.lower()
    if suffix == ".pdf":
        return PyPDFLoader(str(path)).load()
    if suffix == ".txt":
        return TextLoader(str(path), encoding="utf-8").load()
    if suffix == ".csv":
        return CSVLoader(str(path), encoding="utf-8").load()
    if suffix == ".docx":
        return Docx2txtLoader(str(path)).load()
    raise RagError(f"Unsupported file type: {suffix}")


def build_vectorstore(
    paths: List[Path], name: str, provider: str, api_key: str, embed_model: str = "", base_url: str = ""
) -> dict:
    documents: List[Document] = []
    for path in paths:
        documents.extend(load_file(path))
    if not documents:
        raise RagError("No readable content was found in the uploaded files.")

    splitter = RecursiveCharacterTextSplitter(
        chunk_size=1200, chunk_overlap=180, separators=["\n\n", "\n", ". ", " ", ""]
    )
    chunks = splitter.split_documents(documents)
    for chunk in chunks:
        chunk.metadata["source_name"] = Path(str(chunk.metadata.get("source", "unknown"))).name

    safe_name = slugify(name)
    persist_dir = store_path(safe_name)
    embeddings = get_embeddings(provider, api_key, embed_model, base_url)  # fail on missing key before touching disk

    if persist_dir.exists():
        release_chroma_handles()
        shutil.rmtree(persist_dir)
    persist_dir.mkdir(parents=True, exist_ok=True)
    try:
        vectorstore = Chroma(
            collection_name="documents",
            embedding_function=embeddings,
            persist_directory=str(persist_dir),
        )
        vectorstore.add_documents(chunks)
    except Exception:
        shutil.rmtree(persist_dir, ignore_errors=True)
        raise

    metadata = {
        "name": safe_name,
        "provider": provider,  # embedding provider (name kept for older stores)
        "embedding_model": embeddings.model if hasattr(embeddings, "model") else (embed_model or PROVIDERS[provider]["embed_model"]),
        "document_count": len(paths),
        "chunk_count": len(chunks),
        "files": sorted({p.name for p in paths}),
    }
    (persist_dir / "rag_metadata.json").write_text(json.dumps(metadata, indent=2), encoding="utf-8")
    return metadata


def list_vectorstores() -> List[dict]:
    stores = []
    for directory in VECTOR_DIR.iterdir():
        meta_file = directory / "rag_metadata.json"
        if directory.is_dir() and meta_file.exists():
            try:
                meta = json.loads(meta_file.read_text(encoding="utf-8"))
            except json.JSONDecodeError:
                continue
            # Older stores wrote "Google"/"OpenAI"; normalise.
            meta["provider"] = str(meta.get("provider", "")).lower()
            stores.append(meta)
    return sorted(stores, key=lambda m: m.get("name", ""))


def release_chroma_handles() -> None:
    """Chroma caches open clients per directory; drop them so files can be deleted (needed on Windows)."""
    import gc

    from chromadb.api.shared_system_client import SharedSystemClient

    SharedSystemClient.clear_system_cache()
    gc.collect()


def delete_vectorstore(name: str) -> None:
    path = store_path(name)
    if not path.exists():
        raise RagError("Knowledge base not found.")
    release_chroma_handles()
    shutil.rmtree(path)


def load_vectorstore(name: str, embed_key: str, base_url: str = "") -> Chroma:
    """Open a store with the embedder it was built with (read from its metadata)."""
    persist_dir = store_path(name)
    meta_file = persist_dir / "rag_metadata.json"
    if not meta_file.exists():
        raise RagError("The selected knowledge base is missing or incomplete.")
    meta = json.loads(meta_file.read_text(encoding="utf-8"))
    provider = str(meta.get("provider", "")).lower()
    return Chroma(
        collection_name="documents",
        embedding_function=get_embeddings(provider, embed_key, meta.get("embedding_model", ""), base_url),
        persist_directory=str(persist_dir),
    )


# ----------------------------------------------------------------- chain
def create_rag_chain(
    vectorstore: Chroma, provider: str, model: str, temperature: float, top_k: int, api_key: str, base_url: str = ""
):
    llm = get_llm(provider, model, temperature, api_key, base_url)
    retriever = vectorstore.as_retriever(search_type="similarity", search_kwargs={"k": top_k})

    contextualize_prompt = ChatPromptTemplate.from_messages(
        [
            (
                "system",
                "Given the chat history and the latest user question, rewrite the latest question as a "
                "standalone search query. Do not answer the question. Preserve important names, terms, "
                "dates, and constraints.",
            ),
            MessagesPlaceholder("chat_history"),
            ("human", "{input}"),
        ]
    )
    qa_prompt = ChatPromptTemplate.from_messages(
        [
            (
                "system",
                "You are a helpful document-grounded assistant. Answer using the provided context whenever "
                "possible. If the answer is not supported by the context, say that the information was not "
                "found in the uploaded documents. Do not invent citations or facts. Keep answers clear and "
                "practical. Use Markdown for formatting.\n\nCONTEXT:\n{context}",
            ),
            MessagesPlaceholder("chat_history"),
            ("human", "{input}"),
        ]
    )
    history_aware = create_history_aware_retriever(llm, retriever, contextualize_prompt)
    answer_chain = create_stuff_documents_chain(llm, qa_prompt)
    return create_retrieval_chain(history_aware, answer_chain)


def serialize_source(doc: Document) -> dict:
    page = doc.metadata.get("page")
    return {
        "source": doc.metadata.get("source_name") or Path(str(doc.metadata.get("source", "unknown"))).name,
        "page": int(page) + 1 if isinstance(page, (int, float)) else None,
        "content": doc.page_content,
    }
