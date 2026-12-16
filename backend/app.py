import logging
import os
import secrets
from contextlib import asynccontextmanager

from dotenv import load_dotenv
from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from starlette.middleware.sessions import SessionMiddleware

import db
import mcp_store
import rag
from mcp_manager import manager as mcp_manager
from routes import auth, chat, config, docs, folders, mcp, prompts, usage, voice

load_dotenv()

_INSECURE_SECRET_KEYS = {"", "change-me-in-production", "your_random_secret_key_here"}


def _resolve_secret_key() -> str:
    key = os.getenv("SECRET_KEY", "").strip()
    if key in _INSECURE_SECRET_KEYS or len(key) < 16:
        # A known or guessable key would let anyone forge a session cookie for any
        # user. Fall back to a random per-process key: secure, but logs everyone out
        # on restart.
        logging.getLogger(__name__).warning(
            "SECRET_KEY is missing, a placeholder, or shorter than 16 characters. "
            "Using a random key for this run; all sessions end on restart. "
            "Set SECRET_KEY in .env to keep users logged in."
        )
        return secrets.token_hex(32)
    return key


SECRET_KEY = _resolve_secret_key()
SESSION_COOKIE_SECURE = os.getenv("SESSION_COOKIE_SECURE", "").lower() in ("1", "true", "yes")

_base = os.path.dirname(os.path.abspath(__file__))
_dist = os.path.join(_base, "..", "dist")
_frontend = os.path.join(_base, "..", "frontend")
_serve = _dist if os.path.isdir(_dist) else _frontend


@asynccontextmanager
async def lifespan(app: FastAPI):
    db.init_db()
    _gemini_key = os.getenv("GEMINI_API_KEY")
    if _gemini_key:
        rag.init(_gemini_key)
    mcp_manager.connect_all(mcp_store.load_mcp_servers())
    yield
    mcp_manager.shutdown()


# FastAPI's Swagger UI defaults to /docs, which would shadow the document list route.
app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None)
app.add_middleware(
    SessionMiddleware,
    secret_key=SECRET_KEY,
    same_site="lax",
    https_only=SESSION_COOKIE_SECURE,
)

# --- Routers ---

app.include_router(auth.router)
app.include_router(chat.router)
app.include_router(config.router)
app.include_router(docs.router)
app.include_router(folders.router)
app.include_router(mcp.router)
app.include_router(prompts.router)
app.include_router(usage.router)
app.include_router(voice.router)


# --- SPA routes (must be before StaticFiles mount) ---


@app.get("/")
@app.get("/c/{session_id}")
@app.get("/compare")
async def index(request: Request, session_id: str = None):
    if "user_id" not in request.session:
        return RedirectResponse(url="/login")
    return FileResponse(os.path.join(_serve, "index.html"))


@app.get("/s/{token}")
async def shared_chat_page(token: str):
    # Share links are public; the page loads the chat from /shared/{token}.
    return FileResponse(os.path.join(_serve, "index.html"))


# --- Static files (catch-all, must be last) ---

app.mount("/", StaticFiles(directory=_serve, html=True), name="static")


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("app:app", host="0.0.0.0", port=5000, reload=True)
