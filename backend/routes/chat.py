import json
import re
from datetime import datetime
from typing import Any, Literal, Optional
from urllib.parse import quote

from fastapi import APIRouter, Body, Depends, HTTPException
from fastapi.responses import Response, StreamingResponse
from pydantic import BaseModel, Field, field_validator
from starlette.concurrency import iterate_in_threadpool

import llm
import rag
import state
from db import get_session
from models.chat import ChatSession
from models.folder import Folder
from schemas.chat import MessageSchema
from services import chat as chat_service
from utils import login_required

router = APIRouter(tags=["chats"])


# ---------------------------------------------------------------------------
# Request bodies
# ---------------------------------------------------------------------------


MAX_IMAGES_PER_MESSAGE = 6
MAX_TEXT_FILES_PER_MESSAGE = 5
MAX_TEXT_FILE_CHARS = 100_000
ALLOWED_IMAGE_MIME_RE = re.compile(r"^data:image/(png|jpe?g|gif|webp);base64,")


class TextAttachment(BaseModel):
    name: str
    content: str

    @field_validator("name")
    @classmethod
    def _validate_name(cls, v: str) -> str:
        cleaned = v.strip().replace("\x00", "")
        if not cleaned:
            raise ValueError("Attachment filename required")
        return cleaned[:200]

    @field_validator("content")
    @classmethod
    def _validate_content(cls, v: str) -> str:
        if len(v) > MAX_TEXT_FILE_CHARS:
            raise ValueError(f"Attachment too large (max {MAX_TEXT_FILE_CHARS} characters)")
        return v


class _UserAttachments(BaseModel):
    images: list[str] = []
    text_files: list[TextAttachment] = []

    @field_validator("images")
    @classmethod
    def _validate_images(cls, v: list[str]) -> list[str]:
        if len(v) > MAX_IMAGES_PER_MESSAGE:
            raise ValueError(f"Too many images (max {MAX_IMAGES_PER_MESSAGE})")
        for data_url in v:
            if not ALLOWED_IMAGE_MIME_RE.match(data_url):
                raise ValueError("Invalid image data URL")
        return v

    @field_validator("text_files")
    @classmethod
    def _validate_text_files(cls, v: list[TextAttachment]) -> list[TextAttachment]:
        if len(v) > MAX_TEXT_FILES_PER_MESSAGE:
            raise ValueError(f"Too many attached files (max {MAX_TEXT_FILES_PER_MESSAGE})")
        return v


class ChatBody(_UserAttachments):
    message: str = ""
    attached_file: Optional[str] = None
    pair_index: Optional[int] = Field(None, ge=0)
    web_search: bool = False
    code_interpreter: bool = False
    image_generation: bool = False
    mcp_servers: list[str] = []
    prompt_id: Optional[str] = None
    reasoning_effort: Optional[Literal["off", "low", "medium", "high"]] = None
    temperature: Optional[float] = Field(None, ge=0.0, le=2.0)
    top_p: Optional[float] = Field(None, gt=0.0, le=1.0)
    max_tokens: Optional[int] = Field(None, ge=1, le=200000)


class ContinueBody(_UserAttachments):
    """images/text_files belong to user_message when continuing an unsaved interrupted reply."""

    partial_reply: str = ""
    user_message: str = ""
    web_search: bool = False
    code_interpreter: bool = False
    image_generation: bool = False
    mcp_servers: list[str] = []
    prompt_id: Optional[str] = None
    reasoning_effort: Optional[Literal["off", "low", "medium", "high"]] = None
    temperature: Optional[float] = Field(None, ge=0.0, le=2.0)
    top_p: Optional[float] = Field(None, gt=0.0, le=1.0)
    max_tokens: Optional[int] = Field(None, ge=1, le=200000)


class CompareBody(BaseModel):
    message: str
    preset_id: str = "__active__"
    history: list[dict] = []
    reasoning_effort: Optional[Literal["off", "low", "medium", "high"]] = None
    temperature: Optional[float] = Field(None, ge=0.0, le=2.0)
    top_p: Optional[float] = Field(None, gt=0.0, le=1.0)
    max_tokens: Optional[int] = Field(None, ge=1, le=200000)


class CompareSaveBody(BaseModel):
    title: str = ""
    messages: list[dict]
    model: str = ""


class RenameBody(BaseModel):
    title: str = ""


class PinBody(BaseModel):
    pinned: bool


class FolderBody(BaseModel):
    folder_id: str | None = None


class NewChatBody(BaseModel):
    temporary: bool = False


class ForkBody(BaseModel):
    pair_index: Optional[int] = None


class ArchiveBody(BaseModel):
    archived: bool


class BulkChatBody(BaseModel):
    ids: list[str]
    action: Literal["delete", "archive", "unarchive", "move"]
    folder_id: str | None = None


class SwitchVersionBody(BaseModel):
    pair_index: int = Field(ge=0)
    version_index: int = Field(ge=0)


# ---------------------------------------------------------------------------
# Session management
# ---------------------------------------------------------------------------


@router.get("/chats")
async def list_chats(
    archived: bool = False,
    current_user: dict = Depends(login_required),
):
    user_id = current_user["user_id"]
    user_state = state.get_or_init(user_id)
    return {
        "chats": chat_service.list_sessions(user_id, archived=archived),
        "current_id": user_state["current_session"].id,
    }


@router.post("/chats/bulk")
async def bulk_chats(
    body: BulkChatBody,
    current_user: dict = Depends(login_required),
):
    user_id = current_user["user_id"]
    ids = [i for i in dict.fromkeys(body.ids) if i]
    if not ids:
        return {"ok": True, "affected": 0}

    with get_session() as db:
        if body.action == "move" and body.folder_id is not None:
            folder = (
                db.query(Folder)
                .filter(Folder.id == body.folder_id, Folder.user_id == user_id)
                .first()
            )
            if not folder:
                raise HTTPException(status_code=404, detail="Folder not found")

        q = db.query(ChatSession).filter(ChatSession.user_id == user_id, ChatSession.id.in_(ids))
        if body.action == "delete":
            affected = q.delete(synchronize_session=False)
        elif body.action == "archive":
            affected = q.update({"archived": True, "pinned": False}, synchronize_session=False)
        elif body.action == "unarchive":
            affected = q.update({"archived": False}, synchronize_session=False)
        else:  # move
            affected = q.update({"folder_id": body.folder_id}, synchronize_session=False)

    user_state = state.get_or_init(user_id)
    if body.action == "delete" and user_state["current_session"].id in ids:
        remaining = chat_service.list_sessions(user_id)
        new_sess = (
            chat_service.get_session_by_id(remaining[0].id, user_id)
            if remaining
            else chat_service.create_session(user_id)
        )
        state.set_state(user_id, {"current_session": new_sess})

    return {"ok": True, "affected": affected}


@router.post("/chats")
async def create_chat(
    body: NewChatBody | None = None,
    current_user: dict = Depends(login_required),
):
    user_id = current_user["user_id"]
    # shortcut: a temporary chat exists only as the user's current session, so opening
    # another chat (also in a second tab) ends it; keep a per-user dict if that matters.
    new_sess = chat_service.create_session(user_id, temporary=bool(body and body.temporary))
    state.set_state(user_id, {"current_session": new_sess})
    return {"id": new_sess.id}


@router.get("/chats/search")
async def search_chats(
    q: str = "",
    current_user: dict = Depends(login_required),
):
    results = chat_service.search_sessions(current_user["user_id"], q)
    return {"results": results}


@router.post("/chats/import")
async def import_chats(
    payload: Any = Body(...),
    current_user: dict = Depends(login_required),
):
    try:
        ids = chat_service.import_sessions(current_user["user_id"], payload)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    return {"imported": len(ids), "ids": ids}


def _resolve_compare_preset(preset_id: str) -> dict:
    base_cfg = llm.load_config()
    if not preset_id or preset_id == "__active__":
        return base_cfg
    for preset in base_cfg.get("presets") or []:
        if isinstance(preset, dict) and preset.get("id") == preset_id:
            return {**base_cfg, **preset}
    raise HTTPException(status_code=404, detail="Model preset not found")


@router.post("/chats/compare")
async def compare_chat(
    body: CompareBody,
    current_user: dict = Depends(login_required),
):
    """Stream one model's reply for side-by-side comparison without changing the active model."""
    user_id = current_user["user_id"]
    prompt = body.message.strip()
    if not prompt:
        raise HTTPException(status_code=400, detail="Empty message")
    target_cfg = _resolve_compare_preset(body.preset_id)
    model_name = target_cfg.get("model", "")

    hist: list[MessageSchema] = []
    for m in body.history:
        if not isinstance(m, dict):
            continue
        role = "model" if m.get("role") in ("assistant", "model") else "user"
        content = m.get("content")
        if isinstance(content, str) and content.strip():
            hist.append(MessageSchema(role=role, parts=[content]))

    messages = chat_service.build_chat_messages(hist, "", prompt)

    from routes.config import load_system_prompt

    system_prompt = load_system_prompt()

    def sync_compare():
        yield f"event: meta\ndata: {json.dumps({'model': model_name, 'provider': target_cfg.get('provider', '')})}\n\n"
        usage_data: dict | None = None
        stream_kwargs: dict = {"config_override": target_cfg}
        if body.reasoning_effort is not None:
            stream_kwargs["reasoning_effort"] = body.reasoning_effort
        if body.temperature is not None:
            stream_kwargs["temperature"] = body.temperature
        if body.top_p is not None:
            stream_kwargs["top_p"] = body.top_p
        if body.max_tokens is not None:
            stream_kwargs["max_tokens"] = body.max_tokens
        try:
            for item in llm.stream_chat(messages, system_prompt, **stream_kwargs):
                if isinstance(item, dict) and "usage" in item:
                    usage_data = item["usage"]
                    yield f"event: usage\ndata: {json.dumps(item['usage'])}\n\n"
                elif isinstance(item, dict) and "thinking" in item:
                    yield f"event: thinking\ndata: {json.dumps(item['thinking'])}\n\n"
                elif isinstance(item, str):
                    yield f"data: {json.dumps(item)}\n\n"
        except Exception as e:
            yield f"event: error\ndata: {json.dumps(_parse_error(e))}\n\n"
            yield 'data: "[DONE]"\n\n'
            return
        if usage_data:
            _record_usage(user_id, None, True, target_cfg, usage_data)
        yield 'data: "[DONE]"\n\n'

    return StreamingResponse(
        iterate_in_threadpool(sync_compare()),
        media_type="text/event-stream",
    )


@router.post("/chats/compare/save")
async def save_compare_chat(
    body: CompareSaveBody,
    current_user: dict = Depends(login_required),
):
    """Promote one column of a side-by-side comparison into a regular saved chat."""
    user_id = current_user["user_id"]
    # Keep only complete user/model pairs: the UI addresses messages as pairs (index * 2).
    msgs: list[MessageSchema] = []
    pending_user: str | None = None
    for m in body.messages:
        if not isinstance(m, dict):
            continue
        content = m.get("content")
        if not isinstance(content, str) or not content.strip():
            continue
        if m.get("role") not in ("assistant", "model"):
            pending_user = content
        elif pending_user is not None:
            msgs.append(MessageSchema(role="user", parts=[pending_user]))
            msgs.append(MessageSchema(role="model", parts=[content], model=body.model))
            pending_user = None
    if not msgs:
        raise HTTPException(status_code=400, detail="No messages to save")
    sess = chat_service.create_session(user_id)
    first_user = next((m.parts[0] for m in msgs if m.role == "user"), "Compared chat")
    sess.title = (body.title.strip() or first_user.splitlines()[0].strip())[:60]
    sess.messages = msgs
    chat_service.save_session(sess, user_id)
    state.set_state(user_id, {"current_session": sess})
    return {"id": sess.id, "title": sess.title}


@router.get("/chats/{chat_id}")
async def get_chat(chat_id: str, current_user: dict = Depends(login_required)):
    user_id = current_user["user_id"]
    sess = chat_service.get_session_by_id(chat_id, user_id)
    if not sess:
        raise HTTPException(status_code=404, detail="Chat not found")
    state.set_state(user_id, {"current_session": sess})
    return {
        "id": sess.id,
        "title": sess.title or "",
        "messages": [m.model_dump(exclude={"tool_calls"}) for m in sess.messages],
        "prompt_id": sess.prompt_id,
        "version_info": chat_service.version_info(sess),
    }


@router.patch("/chats/{chat_id}/versions")
async def switch_chat_version(
    chat_id: str,
    body: SwitchVersionBody,
    current_user: dict = Depends(login_required),
):
    user_id = current_user["user_id"]
    user_state = state.get_or_init(user_id)
    if user_state["current_session"].id == chat_id:
        sess = user_state["current_session"]
    else:
        sess = chat_service.get_session_by_id(chat_id, user_id)
        if not sess:
            raise HTTPException(status_code=404, detail="Chat not found")
        state.set_state(user_id, {"current_session": sess})

    if not chat_service.switch_version(sess, body.pair_index, body.version_index):
        raise HTTPException(status_code=400, detail="Invalid version index")
    chat_service.save_session(sess, user_id)
    return {
        "id": sess.id,
        "title": sess.title or "",
        "messages": [m.model_dump(exclude={"tool_calls"}) for m in sess.messages],
        "prompt_id": sess.prompt_id,
        "version_info": chat_service.version_info(sess),
    }


@router.patch("/chats/{chat_id}/archive")
async def archive_chat(
    chat_id: str,
    body: ArchiveBody,
    current_user: dict = Depends(login_required),
):
    user_id = current_user["user_id"]
    with get_session() as db:
        sess = (
            db.query(ChatSession)
            .filter(ChatSession.id == chat_id, ChatSession.user_id == user_id)
            .first()
        )
        if not sess:
            raise HTTPException(status_code=404, detail="Chat not found")
        sess.archived = body.archived
        if body.archived:
            sess.pinned = False
    return {"ok": True, "archived": body.archived}


@router.patch("/chats/{chat_id}")
async def rename_chat(
    chat_id: str,
    body: RenameBody,
    current_user: dict = Depends(login_required),
):
    user_id = current_user["user_id"]
    title = body.title.strip()
    if not title:
        raise HTTPException(status_code=400, detail="Title required")
    chat_service.rename_session(chat_id, user_id, title)
    user_state = state.get_or_init(user_id)
    if user_state["current_session"].id == chat_id:
        user_state["current_session"].title = title
    return {"ok": True}


@router.patch("/chats/{chat_id}/pin")
async def pin_chat(
    chat_id: str,
    body: PinBody,
    current_user: dict = Depends(login_required),
):
    user_id = current_user["user_id"]
    with get_session() as db:
        sess = (
            db.query(ChatSession)
            .filter(ChatSession.id == chat_id, ChatSession.user_id == user_id)
            .first()
        )
        if not sess:
            raise HTTPException(status_code=404, detail="Chat not found")
        sess.pinned = body.pinned
    return {"ok": True, "pinned": body.pinned}


@router.patch("/chats/{chat_id}/folder")
async def move_to_folder(
    chat_id: str,
    body: FolderBody,
    current_user: dict = Depends(login_required),
):
    user_id = current_user["user_id"]
    with get_session() as db:
        sess = (
            db.query(ChatSession)
            .filter(ChatSession.id == chat_id, ChatSession.user_id == user_id)
            .first()
        )
        if not sess:
            raise HTTPException(status_code=404, detail="Chat not found")
        if body.folder_id is not None:
            folder = (
                db.query(Folder)
                .filter(Folder.id == body.folder_id, Folder.user_id == user_id)
                .first()
            )
            if not folder:
                raise HTTPException(status_code=404, detail="Folder not found")
        sess.folder_id = body.folder_id
    return {"ok": True}


@router.get("/chats/{chat_id}/export")
async def export_chat(
    chat_id: str,
    format: Literal["md", "json"] = "md",
    current_user: dict = Depends(login_required),
):
    sess = chat_service.get_session_by_id(chat_id, current_user["user_id"])
    if not sess:
        raise HTTPException(status_code=404, detail="Chat not found")

    if format == "json":
        content, media_type = chat_service.export_json(sess), "application/json"
    else:
        content, media_type = chat_service.export_markdown(sess), "text/markdown; charset=utf-8"

    name = re.sub(r"\s+", "-", re.sub(r"[^\w\- ]+", "", sess.title).strip()) or "chat"
    disposition = f"attachment; filename=\"chat.{format}\"; filename*=UTF-8''{quote(name)}.{format}"
    return Response(
        content=content, media_type=media_type, headers={"Content-Disposition": disposition}
    )


@router.post("/chats/{chat_id}/share")
async def share_chat(chat_id: str, current_user: dict = Depends(login_required)):
    try:
        token = chat_service.set_share_token(chat_id, current_user["user_id"], share=True)
    except LookupError:
        raise HTTPException(status_code=404, detail="Chat not found")
    return {"token": token}


@router.delete("/chats/{chat_id}/share")
async def unshare_chat(chat_id: str, current_user: dict = Depends(login_required)):
    try:
        chat_service.set_share_token(chat_id, current_user["user_id"], share=False)
    except LookupError:
        raise HTTPException(status_code=404, detail="Chat not found")
    return {"ok": True}


@router.post("/chats/{chat_id}/fork")
async def fork_chat(
    chat_id: str,
    body: ForkBody | None = None,
    current_user: dict = Depends(login_required),
):
    user_id = current_user["user_id"]
    sess = chat_service.get_session_by_id(chat_id, user_id)
    if not sess:
        raise HTTPException(status_code=404, detail="Chat not found")
    pair_index = body.pair_index if body else None
    if pair_index is not None and pair_index < 0:
        raise HTTPException(status_code=400, detail="Invalid pair_index")

    with get_session() as db:
        row = (
            db.query(ChatSession.folder_id)
            .filter(ChatSession.id == chat_id, ChatSession.user_id == user_id)
            .first()
        )
        folder_id = row[0] if row else None

    forked = chat_service.fork_session(
        sess, user_id, up_to_pair=pair_index, include_private=True, folder_id=folder_id
    )
    state.set_state(user_id, {"current_session": forked})
    return {"id": forked.id, "title": forked.title}


@router.get("/shared/{token}")
async def get_shared_chat(token: str):
    """Public, no login: the read-only view behind a share link."""
    sess = chat_service.get_shared_session(token)
    if not sess:
        raise HTTPException(status_code=404, detail="Shared chat not found")
    return {
        "title": sess.title or "",
        "updated_at": sess.updated_at,
        "summary": sess.summary,
        "messages": chat_service.public_messages(sess),
    }


@router.post("/shared/{token}/fork")
async def fork_shared_chat(token: str, current_user: dict = Depends(login_required)):
    """Copy a publicly shared chat into the signed-in user's workspace."""
    sess = chat_service.get_shared_session(token)
    if not sess:
        raise HTTPException(status_code=404, detail="Shared chat not found")
    user_id = current_user["user_id"]
    forked = chat_service.fork_session(sess, user_id, include_private=False, title_suffix="")
    state.set_state(user_id, {"current_session": forked})
    return {"id": forked.id, "title": forked.title}


@router.delete("/chats/{chat_id}")
async def delete_chat(chat_id: str, current_user: dict = Depends(login_required)):
    user_id = current_user["user_id"]
    user_state = state.get_or_init(user_id)
    chat_service.delete_session(chat_id, user_id)

    if user_state["current_session"].id == chat_id:
        remaining = chat_service.list_sessions(user_id)
        new_sess = (
            chat_service.get_session_by_id(remaining[0].id, user_id)
            if remaining
            else chat_service.create_session(user_id)
        )
        state.set_state(user_id, {"current_session": new_sess})

    return {"ok": True, "current_id": state.get_or_init(user_id)["current_session"].id}


# ---------------------------------------------------------------------------
# Messaging
# ---------------------------------------------------------------------------


def _parse_error(e: Exception) -> dict:
    import re

    msg = str(e)
    if "429" in msg or "quota" in msg.lower() or "rate" in msg.lower():
        m = re.search(r"retry[^\d]*(\d+)", msg, re.IGNORECASE)
        retry_after = int(m.group(1)) if m else None
        err: dict = {
            "type": "rate_limit",
            "title": "Rate limit reached",
            "detail": "You've hit the provider's rate limit.",
        }
        if retry_after:
            err["retry_after"] = retry_after
        return err
    if "401" in msg or "403" in msg or "api key" in msg.lower() or "API key" in msg:
        return {
            "type": "auth",
            "title": "Invalid API key",
            "detail": "Check your API key in Settings.",
        }
    return {"type": "generic", "title": "Something went wrong", "detail": msg}


def _generate_title(user_msg: str, bot_msg: str) -> str:
    prompt = (
        "Generate a very short title (max 5 words, no quotes, no punctuation at the end) "
        "for this conversation based on the first exchange. "
        "Use the same language as the conversation. Respond with only the title.\n\n"
        f"User: {user_msg[:300]}\n"
        f"Assistant: {bot_msg[:300]}"
    )
    return llm.generate_text(prompt).strip().strip("\"'").strip()[:60]


@router.post("/chats/{chat_id}/messages")
async def send_message(
    chat_id: str,
    body: ChatBody,
    current_user: dict = Depends(login_required),
):
    user_id = current_user["user_id"]
    user_state = state.get_or_init(user_id)

    if user_state["current_session"].id != chat_id:
        sess = chat_service.get_session_by_id(chat_id, user_id)
        if not sess:
            raise HTTPException(status_code=404, detail="Chat not found")
        state.set_state(user_id, {"current_session": sess})
        user_state = state.get_or_init(user_id)

    sess = user_state["current_session"]
    user_message = body.message.strip()
    if not user_message:
        raise HTTPException(status_code=400, detail="Empty message")

    saved_before_edit = list(sess.messages) if body.pair_index is not None else None
    saved_versions_before_edit = (
        json.loads(json.dumps(sess.versions)) if body.pair_index is not None else None
    )
    if body.pair_index is not None:
        chat_service.snapshot_branch_before_edit(sess, body.pair_index)
        sess.messages = sess.messages[: body.pair_index * 2]

    sess.prompt_id = body.prompt_id

    def sync_generate():
        is_first = len(sess.messages) == 0
        full_reply = ""
        usage_data: dict | None = None
        tool_traces: list[dict] = []
        reply_images: list[str] = []
        sources: list[dict] = []
        model_cfg = llm.load_config()
        model_name = model_cfg.get("model", "")
        if model_name:
            yield f"event: meta\ndata: {json.dumps({'model': model_name})}\n\n"

        attachments_list = [a.model_dump() for a in body.text_files]
        attachments_block = chat_service.format_attachments(attachments_list)

        context = rag.retrieve(user_message, user_id, filename=body.attached_file)
        folder_context = (
            rag.retrieve_folder(user_message, user_id, sess.folder_id)
            if getattr(sess, "folder_id", None)
            else ""
        )
        sources = chat_service.merge_sources(
            sources, chat_service.extract_rag_sources(folder_context, scope="folder")
        )
        sources = chat_service.merge_sources(
            sources, chat_service.extract_rag_sources(context, scope="global")
        )
        if sources:
            yield f"event: sources\ndata: {json.dumps(sources)}\n\n"

        combined = "\n\n".join(filter(None, [folder_context, context, attachments_block]))
        augmented = f"{combined}\n\nUser: {user_message}" if combined else user_message
        messages = chat_service.build_chat_messages(
            sess.messages, sess.summary, augmented, body.images
        )

        system_prompt = _build_system_prompt(user_id, sess)

        try:
            stream_kwargs: dict = {
                "web_search": body.web_search,
                "code_interpreter": body.code_interpreter,
                "mcp_servers": body.mcp_servers,
            }
            if body.image_generation:
                stream_kwargs["image_generation"] = True
            if body.reasoning_effort is not None:
                stream_kwargs["reasoning_effort"] = body.reasoning_effort
            if body.temperature is not None:
                stream_kwargs["temperature"] = body.temperature
            if body.top_p is not None:
                stream_kwargs["top_p"] = body.top_p
            if body.max_tokens is not None:
                stream_kwargs["max_tokens"] = body.max_tokens
            for item in llm.stream_chat(messages, system_prompt, **stream_kwargs):
                if isinstance(item, dict) and "usage" in item:
                    usage_data = item["usage"]
                    yield f"event: usage\ndata: {json.dumps(item['usage'])}\n\n"
                elif isinstance(item, dict) and "thinking" in item:
                    yield f"event: thinking\ndata: {json.dumps(item['thinking'])}\n\n"
                elif isinstance(item, dict) and "searching" in item:
                    yield f"event: searching\ndata: {json.dumps(item['searching'])}\n\n"
                elif isinstance(item, dict) and "executing" in item:
                    yield f"event: executing\ndata: {json.dumps(item['executing'])}\n\n"
                elif isinstance(item, dict) and "code_result" in item:
                    yield f"event: code_result\ndata: {json.dumps(item['code_result'])}\n\n"
                elif isinstance(item, dict) and "image" in item:
                    data_url = item["image"].get("data_url")
                    if isinstance(data_url, str) and data_url:
                        reply_images.append(data_url)
                        yield f"event: image\ndata: {json.dumps(item['image'])}\n\n"
                elif isinstance(item, dict) and "sources" in item:
                    sources = chat_service.merge_sources(sources, item["sources"])
                    yield f"event: sources\ndata: {json.dumps(sources)}\n\n"
                elif isinstance(item, dict) and "tool_trace" in item:
                    tool_traces.append(item["tool_trace"])
                else:
                    full_reply += item
                    yield f"data: {json.dumps(item)}\n\n"
        except Exception as e:
            if saved_before_edit is not None:
                sess.messages = saved_before_edit
                sess.versions = saved_versions_before_edit or {}
            yield f"event: error\ndata: {json.dumps(_parse_error(e))}\n\n"
            yield 'data: "[DONE]"\n\n'
            return

        sess.messages.append(
            MessageSchema(
                role="user",
                parts=[user_message],
                images=body.images,
                attachments=attachments_list,
            )
        )
        sess.messages.append(
            MessageSchema(
                role="model",
                parts=[full_reply],
                images=reply_images,
                tool_calls=tool_traces,
                sources=sources,
                model=model_name,
            )
        )
        if body.pair_index is not None:
            chat_service.record_branch_after_reply(sess, body.pair_index)

        if usage_data:
            _record_usage(user_id, sess.id, sess.temporary, model_cfg, usage_data)

        if chat_service.needs_summarization(sess.messages):
            sess.messages, sess.summary = chat_service.summarize_messages(
                sess.messages, sess.summary
            )
            sess.versions = {}

        if is_first and full_reply and not sess.temporary:
            try:
                title = _generate_title(user_message, full_reply)
                sess.title = title
                yield f"event: title\ndata: {json.dumps({'id': sess.id, 'title': title})}\n\n"
            except Exception:
                pass

        chat_service.save_session(sess, user_id)

        # Always sent: an empty dict clears a stale switcher after summarization wiped versions.
        yield f"event: versions\ndata: {json.dumps(chat_service.version_info(sess))}\n\n"

        if not sess.temporary and chat_service.should_extract_memory(sess.messages):
            import threading

            from routes.config import get_user_data, save_user_memory

            captured_messages = list(sess.messages)
            captured_user_id = user_id

            def _extract():
                try:
                    data = get_user_data(captured_user_id)
                    new_memory = chat_service.extract_memory(captured_messages, data["memory"])
                    save_user_memory(captured_user_id, new_memory)
                except Exception:
                    pass

            threading.Thread(target=_extract, daemon=True).start()

        yield 'data: "[DONE]"\n\n'

    return StreamingResponse(
        iterate_in_threadpool(sync_generate()),
        media_type="text/event-stream",
    )


def _build_system_prompt(user_id: str, sess) -> str:
    from routes.config import get_user_data, load_system_prompt

    system_prompt = load_system_prompt()
    if sess.prompt_id:
        from models.prompt import Prompt

        with get_session() as db:
            prompt_row = (
                db.query(Prompt)
                .filter(Prompt.id == sess.prompt_id, Prompt.user_id == user_id)
                .first()
            )
            if prompt_row:
                system_prompt = prompt_row.content

    user_data = get_user_data(user_id)
    extra_parts = []
    if user_data["profile"]:
        extra_parts.append(f"User profile:\n{user_data['profile']}")
    if user_data["memory"] and not sess.temporary:
        extra_parts.append(f"Things I've learned about this user:\n{user_data['memory']}")
    if chat_service.has_tool_history(sess.messages):
        extra_parts.append(chat_service.TOOL_HISTORY_NOTE)
    if extra_parts:
        suffix = "\n\n".join(extra_parts)
        system_prompt = f"{system_prompt}\n\n---\n\n{suffix}" if system_prompt else suffix
    return system_prompt


def _record_usage(
    user_id: str, session_id: str | None, temporary: bool, model_cfg: dict, usage_data: dict
) -> None:
    from models.usage import UsageRecord

    with get_session() as db:
        db.add(
            UsageRecord(
                user_id=user_id,
                session_id=None if temporary else session_id,
                provider=model_cfg.get("provider", ""),
                model=model_cfg.get("model", ""),
                prompt_tokens=usage_data.get("prompt", 0),
                reply_tokens=usage_data.get("reply", 0),
                total_tokens=usage_data.get("total", 0),
                created_at=datetime.utcnow().isoformat(),
            )
        )


_CONTINUE_INSTRUCTION = (
    "Continue your previous response directly where you left off. "
    "Do not repeat, summarize, or apologize for the previous text."
)


@router.post("/chats/{chat_id}/continue")
async def continue_message(
    chat_id: str,
    body: ContinueBody | None = None,
    current_user: dict = Depends(login_required),
):
    """Continue an interrupted reply (via partial_reply) or the last saved assistant reply."""
    body = body or ContinueBody()
    user_id = current_user["user_id"]
    user_state = state.get_or_init(user_id)

    if user_state["current_session"].id != chat_id:
        sess = chat_service.get_session_by_id(chat_id, user_id)
        if not sess:
            raise HTTPException(status_code=404, detail="Chat not found")
        state.set_state(user_id, {"current_session": sess})
        user_state = state.get_or_init(user_id)

    sess = user_state["current_session"]
    if body.prompt_id is not None:
        sess.prompt_id = body.prompt_id

    partial = body.partial_reply
    unsaved_user = body.user_message.strip()
    last = sess.messages[-1] if sess.messages else None
    # A stopped continue of a saved reply sends saved text + new partial text: extend it in place.
    extends_saved = (
        bool(partial)
        and last is not None
        and last.role == "model"
        and len(sess.messages) >= 2
        and sess.messages[-2].parts[0].strip() == unsaved_user
        and partial.startswith(last.parts[0])
    )
    is_unsaved_interrupted = bool(partial and unsaved_user) and not extends_saved
    user_attachments = [a.model_dump() for a in body.text_files]
    if is_unsaved_interrupted:
        base_messages = [
            *sess.messages,
            MessageSchema(
                role="user", parts=[unsaved_user], images=body.images, attachments=user_attachments
            ),
            MessageSchema(role="model", parts=[partial]),
        ]
        existing_reply = partial
    else:
        if last is None or last.role != "model":
            raise HTTPException(status_code=400, detail="No assistant reply to continue")
        existing_reply = partial if extends_saved else last.parts[0]
        base_messages = [*sess.messages[:-1], last.model_copy(update={"parts": [existing_reply]})]

    def sync_continue():
        continuation = ""
        usage_data: dict | None = None
        tool_traces: list[dict] = []
        reply_images: list[str] = []
        sources: list[dict] = (
            list(sess.messages[-1].sources)
            if (not is_unsaved_interrupted and sess.messages)
            else []
        )
        model_cfg = llm.load_config()
        model_name = model_cfg.get("model", "")
        if model_name:
            yield f"event: meta\ndata: {json.dumps({'model': model_name})}\n\n"

        messages = chat_service.build_chat_messages(
            base_messages, sess.summary, _CONTINUE_INSTRUCTION
        )
        system_prompt = _build_system_prompt(user_id, sess)

        try:
            stream_kwargs: dict = {
                "web_search": body.web_search,
                "code_interpreter": body.code_interpreter,
                "mcp_servers": body.mcp_servers,
            }
            if body.image_generation:
                stream_kwargs["image_generation"] = True
            if body.reasoning_effort is not None:
                stream_kwargs["reasoning_effort"] = body.reasoning_effort
            if body.temperature is not None:
                stream_kwargs["temperature"] = body.temperature
            if body.top_p is not None:
                stream_kwargs["top_p"] = body.top_p
            if body.max_tokens is not None:
                stream_kwargs["max_tokens"] = body.max_tokens
            for item in llm.stream_chat(messages, system_prompt, **stream_kwargs):
                if isinstance(item, dict) and "usage" in item:
                    usage_data = item["usage"]
                    yield f"event: usage\ndata: {json.dumps(item['usage'])}\n\n"
                elif isinstance(item, dict) and "thinking" in item:
                    yield f"event: thinking\ndata: {json.dumps(item['thinking'])}\n\n"
                elif isinstance(item, dict) and "searching" in item:
                    yield f"event: searching\ndata: {json.dumps(item['searching'])}\n\n"
                elif isinstance(item, dict) and "executing" in item:
                    yield f"event: executing\ndata: {json.dumps(item['executing'])}\n\n"
                elif isinstance(item, dict) and "code_result" in item:
                    yield f"event: code_result\ndata: {json.dumps(item['code_result'])}\n\n"
                elif isinstance(item, dict) and "image" in item:
                    data_url = item["image"].get("data_url")
                    if isinstance(data_url, str) and data_url:
                        reply_images.append(data_url)
                        yield f"event: image\ndata: {json.dumps(item['image'])}\n\n"
                elif isinstance(item, dict) and "sources" in item:
                    sources = chat_service.merge_sources(sources, item["sources"])
                    yield f"event: sources\ndata: {json.dumps(sources)}\n\n"
                elif isinstance(item, dict) and "tool_trace" in item:
                    tool_traces.append(item["tool_trace"])
                else:
                    continuation += item
                    yield f"data: {json.dumps(item)}\n\n"
        except Exception as e:
            yield f"event: error\ndata: {json.dumps(_parse_error(e))}\n\n"
            yield 'data: "[DONE]"\n\n'
            return

        combined_reply = existing_reply + continuation
        if is_unsaved_interrupted:
            is_first = len(sess.messages) == 0
            sess.messages.append(
                MessageSchema(
                    role="user",
                    parts=[unsaved_user],
                    images=body.images,
                    attachments=user_attachments,
                )
            )
            sess.messages.append(
                MessageSchema(
                    role="model",
                    parts=[combined_reply],
                    images=reply_images,
                    tool_calls=tool_traces,
                    sources=sources,
                    model=model_name,
                )
            )
            if is_first and combined_reply and not sess.temporary:
                try:
                    title = _generate_title(unsaved_user, combined_reply)
                    sess.title = title
                    yield f"event: title\ndata: {json.dumps({'id': sess.id, 'title': title})}\n\n"
                except Exception:
                    pass
        else:
            last = sess.messages[-1]
            last.parts = [combined_reply]
            last.images = [*last.images, *reply_images]
            last.tool_calls = [*last.tool_calls, *tool_traces]
            last.sources = sources
            if model_name:
                last.model = model_name

        if usage_data:
            _record_usage(user_id, sess.id, sess.temporary, model_cfg, usage_data)

        chat_service.save_session(sess, user_id)
        yield f"event: versions\ndata: {json.dumps(chat_service.version_info(sess))}\n\n"
        yield 'data: "[DONE]"\n\n'

    return StreamingResponse(
        iterate_in_threadpool(sync_continue()),
        media_type="text/event-stream",
    )
