import json
import secrets
import uuid
from datetime import datetime

from sqlalchemy import exists, or_
from sqlalchemy.orm import joinedload

from db import get_session
from models.chat import ChatSession, Message
from schemas.chat import ChatSessionSchema, MessageSchema, SessionListItem

MAX_MESSAGES = 20
KEEP_AFTER_SUMMARY = 10


def _now_iso() -> str:
    return datetime.utcnow().isoformat()


def _orm_to_schema(sess: ChatSession) -> ChatSessionSchema:
    return ChatSessionSchema(
        id=sess.id,
        user_id=sess.user_id,
        title=sess.title or "",
        summary=sess.summary or "",
        versions=json.loads(sess.versions or "{}"),
        prompt_id=sess.prompt_id,
        created_at=sess.created_at,
        updated_at=sess.updated_at,
        messages=[
            MessageSchema(
                role=m.role,
                parts=[m.content],
                images=json.loads(m.images or "[]"),
                tool_calls=json.loads(m.tool_calls or "[]"),
                sources=json.loads(m.sources or "[]"),
            )
            for m in sess.messages
        ],
    )


# ---------------------------------------------------------------------------
# DB operations
# ---------------------------------------------------------------------------


def list_sessions(user_id: str, *, archived: bool = False) -> list[SessionListItem]:
    with get_session() as db:
        rows = (
            db.query(ChatSession)
            .filter(ChatSession.user_id == user_id, ChatSession.archived == archived)
            .order_by(ChatSession.pinned.desc(), ChatSession.updated_at.desc())
            .all()
        )
        return [
            SessionListItem(
                id=r.id,
                title=r.title or "",
                updated_at=r.updated_at,
                pinned=r.pinned,
                archived=bool(r.archived),
                folder_id=r.folder_id,
                shared=bool(r.share_token),
            )
            for r in rows
        ]


def _make_snippet(content: str, query: str, radius: int = 55) -> str:
    flat = " ".join(content.split())
    idx = flat.lower().find(query.lower())
    if idx == -1:
        return ""
    start = max(0, idx - radius)
    end = min(len(flat), idx + len(query) + radius)
    prefix = "…" if start > 0 else ""
    suffix = "…" if end < len(flat) else ""
    return f"{prefix}{flat[start:end]}{suffix}"


def search_sessions(user_id: str, query: str, limit: int = 30) -> list[dict]:
    q = query.strip()
    if not q:
        return []
    escaped = q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    pattern = f"%{escaped}%"

    with get_session() as db:
        msg_match = exists().where(
            Message.session_id == ChatSession.id,
            Message.content.ilike(pattern, escape="\\"),
        )
        rows = (
            db.query(ChatSession)
            .filter(
                ChatSession.user_id == user_id,
                ChatSession.archived == False,  # noqa: E712
                or_(ChatSession.title.ilike(pattern, escape="\\"), msg_match),
            )
            .order_by(ChatSession.pinned.desc(), ChatSession.updated_at.desc())
            .limit(limit)
            .all()
        )
        if not rows:
            return []

        session_ids = [r.id for r in rows]
        matching_msgs = (
            db.query(Message.session_id, Message.content)
            .filter(
                Message.session_id.in_(session_ids),
                Message.content.ilike(pattern, escape="\\"),
            )
            .order_by(Message.position.asc())
            .all()
        )
        snippets: dict[str, str] = {}
        for sid, content in matching_msgs:
            if sid not in snippets:
                snippets[sid] = _make_snippet(content, q)

        return [
            {
                "id": r.id,
                "title": r.title or "",
                "updated_at": r.updated_at,
                "pinned": r.pinned,
                "folder_id": r.folder_id,
                "shared": bool(r.share_token),
                "snippet": snippets.get(r.id, ""),
            }
            for r in rows
        ]


def get_session_by_id(session_id: str, user_id: str) -> ChatSessionSchema | None:
    with get_session() as db:
        sess = (
            db.query(ChatSession)
            .options(joinedload(ChatSession.messages))
            .filter(ChatSession.id == session_id, ChatSession.user_id == user_id)
            .first()
        )
        return _orm_to_schema(sess) if sess else None


def get_shared_session(token: str) -> ChatSessionSchema | None:
    with get_session() as db:
        sess = (
            db.query(ChatSession)
            .options(joinedload(ChatSession.messages))
            .filter(ChatSession.share_token == token)
            .first()
        )
        return _orm_to_schema(sess) if sess else None


def set_share_token(session_id: str, user_id: str, share: bool) -> str | None:
    """Shares (keeping an existing link) or unshares a chat. Raises LookupError if not found."""
    with get_session() as db:
        sess = (
            db.query(ChatSession)
            .filter(ChatSession.id == session_id, ChatSession.user_id == user_id)
            .first()
        )
        if not sess:
            raise LookupError(session_id)
        if not share:
            sess.share_token = None
        elif not sess.share_token:
            sess.share_token = secrets.token_urlsafe(16)
        return sess.share_token


def create_session(user_id: str, temporary: bool = False) -> ChatSessionSchema:
    now = _now_iso()
    sess = ChatSessionSchema(
        id=str(uuid.uuid4()),
        user_id=user_id,
        title="",
        messages=[],
        summary="",
        temporary=temporary,
        created_at=now,
        updated_at=now,
    )
    # Not saved to DB here — save_session() is called on first message send
    return sess


def fork_session(
    source: ChatSessionSchema,
    user_id: str,
    *,
    up_to_pair: int | None = None,
    include_private: bool = True,
    title_suffix: str = " (branch)",
    folder_id: str | None = None,
) -> ChatSessionSchema:
    """Create a saved copy of `source` (optionally truncated after `up_to_pair`).

    When `include_private` is False (e.g. forking another user's shared link),
    tool calls, prompt_id and folder_id are omitted.
    """
    msgs = source.messages
    if up_to_pair is not None:
        msgs = msgs[: (up_to_pair + 1) * 2]

    now = _now_iso()
    base_title = (source.title or "Chat").strip()
    title = (
        base_title
        if not title_suffix or base_title.endswith(title_suffix)
        else f"{base_title}{title_suffix}"
    )[:80]

    forked = ChatSessionSchema(
        id=str(uuid.uuid4()),
        user_id=user_id,
        title=title,
        summary=source.summary,
        prompt_id=source.prompt_id if include_private else None,
        messages=[
            MessageSchema(
                role=m.role,
                parts=list(m.parts),
                images=list(m.images),
                tool_calls=list(m.tool_calls) if include_private else [],
                sources=list(m.sources)
                if include_private
                else [s for s in m.sources if s.get("type") == "web"],
            )
            for m in msgs
        ],
        created_at=now,
        updated_at=now,
    )
    save_session(forked, user_id)
    if include_private and folder_id is not None:
        with get_session() as db:
            row = (
                db.query(ChatSession)
                .filter(ChatSession.id == forked.id, ChatSession.user_id == user_id)
                .first()
            )
            if row:
                row.folder_id = folder_id
    return forked


def save_session(session: ChatSessionSchema, user_id: str) -> None:
    if session.temporary:
        return
    now = _now_iso()
    session.updated_at = now
    with get_session() as db:
        sess = db.query(ChatSession).filter(ChatSession.id == session.id).first()
        if sess:
            sess.title = session.title
            sess.summary = session.summary
            sess.versions = json.dumps(session.versions, ensure_ascii=False)
            sess.prompt_id = session.prompt_id
            sess.updated_at = now
        else:
            sess = ChatSession(
                id=session.id,
                user_id=user_id,
                title=session.title,
                summary=session.summary,
                versions=json.dumps(session.versions, ensure_ascii=False),
                prompt_id=session.prompt_id,
                created_at=session.created_at,
                updated_at=now,
            )
            db.add(sess)
            db.flush()
        db.query(Message).filter(Message.session_id == session.id).delete()
        for i, msg in enumerate(session.messages):
            db.add(
                Message(
                    session_id=session.id,
                    role=msg.role,
                    content=msg.parts[0],
                    images=json.dumps(msg.images),
                    tool_calls=json.dumps(msg.tool_calls, ensure_ascii=False),
                    sources=json.dumps(msg.sources, ensure_ascii=False),
                    position=i,
                )
            )


def delete_session(session_id: str, user_id: str) -> None:
    with get_session() as db:
        db.query(ChatSession).filter(
            ChatSession.id == session_id, ChatSession.user_id == user_id
        ).delete()


def rename_session(session_id: str, user_id: str, title: str) -> None:
    with get_session() as db:
        sess = (
            db.query(ChatSession)
            .filter(ChatSession.id == session_id, ChatSession.user_id == user_id)
            .first()
        )
        if sess:
            sess.title = title


# ---------------------------------------------------------------------------
# Export (pure, no DB)
# ---------------------------------------------------------------------------


def _export_role(role: str) -> str:
    return "assistant" if role == "model" else role


def public_messages(sess: ChatSessionSchema) -> list[dict]:
    """Messages as others may see them: no tool calls, which can hold raw tool output."""
    return [
        {
            "role": _export_role(m.role),
            "content": m.parts[0] if m.parts else "",
            "images": m.images,
        }
        for m in sess.messages
    ]


def export_json(sess: ChatSessionSchema) -> str:
    return json.dumps(
        {
            "title": sess.title,
            "created_at": sess.created_at,
            "updated_at": sess.updated_at,
            "summary": sess.summary,
            "messages": public_messages(sess),
        },
        ensure_ascii=False,
        indent=2,
    )


def export_markdown(sess: ChatSessionSchema) -> str:
    lines = [f"# {sess.title or 'Chat'}", ""]
    if sess.summary:
        # Long chats keep only their latest messages; older ones live on as this summary.
        lines += ["> **Summary of earlier messages:** " + " ".join(sess.summary.split()), ""]
    for m in sess.messages:
        lines += [f"## {'You' if m.role == 'user' else 'Assistant'}", ""]
        if m.images:
            lines += [f"_[{len(m.images)} image(s) attached]_", ""]
        lines += [(m.parts[0] if m.parts else "").strip(), ""]
    return "\n".join(lines).rstrip() + "\n"


# ---------------------------------------------------------------------------
# Sources / citations & reply versions (pure, no DB)
# ---------------------------------------------------------------------------


def extract_rag_sources(context: str, scope: str = "global") -> list[dict]:
    """Parse `[filename]\\nchunk` blocks returned by rag.retrieve* into citation dicts."""
    if not context:
        return []
    _, _, body = context.partition("\n\n")
    if not body:
        return []
    sources: list[dict] = []
    seen: set[str] = set()
    for block in body.split("\n\n---\n\n"):
        block = block.strip()
        if not block.startswith("[") or "]" not in block:
            continue
        header, _, snippet = block[1:].partition("]")
        filename = header.strip()
        if not filename or filename in seen:
            continue
        seen.add(filename)
        flat = " ".join(snippet.split())
        sources.append(
            {
                "type": "doc",
                "title": filename,
                "snippet": flat[:200],
                "scope": scope,
            }
        )
    return sources


def merge_sources(existing: list[dict], incoming: list[dict]) -> list[dict]:
    """Deduplicate sources by (type, url or title) while keeping insertion order."""
    merged = list(existing)
    seen = {(s.get("type"), s.get("url") or s.get("title")) for s in merged}
    for s in incoming:
        key = (s.get("type"), s.get("url") or s.get("title"))
        if key not in seen:
            seen.add(key)
            merged.append(s)
    return merged


def version_info(sess: ChatSessionSchema) -> dict[str, dict]:
    """Summary of available reply versions per pair_index for the UI switcher."""
    info: dict[str, dict] = {}
    msg_count = len(sess.messages)
    for k, entry in (sess.versions or {}).items():
        if not isinstance(entry, dict):
            continue
        variants = entry.get("variants") or []
        if len(variants) <= 1:
            continue
        try:
            pair_idx = int(k)
        except ValueError:
            continue
        if pair_idx * 2 >= msg_count:
            continue
        active = int(entry.get("active", 0))
        info[k] = {"index": max(0, min(active, len(variants) - 1)), "total": len(variants)}
    return info


def snapshot_branch_before_edit(sess: ChatSessionSchema, pair_index: int) -> None:
    """Save the current tail from `pair_index` onward before truncating for regenerate/edit."""
    cut = pair_index * 2
    if cut >= len(sess.messages):
        return
    tail = [m.model_dump() for m in sess.messages[cut:]]
    key = str(pair_index)
    entry = sess.versions.get(key)
    if not entry or not entry.get("variants"):
        sess.versions[key] = {"active": 0, "variants": [tail]}
    else:
        active = int(entry.get("active", 0))
        if 0 <= active < len(entry["variants"]):
            entry["variants"][active] = tail
    # Drop deeper branch points from the replaced tail so indices stay consistent.
    for other in [k for k in list(sess.versions.keys()) if k.isdigit() and int(k) > pair_index]:
        del sess.versions[other]


def record_branch_after_reply(sess: ChatSessionSchema, pair_index: int) -> None:
    """Append the newly generated tail as the active variant at `pair_index`."""
    key = str(pair_index)
    entry = sess.versions.get(key)
    if not entry:
        return
    tail = [m.model_dump() for m in sess.messages[pair_index * 2 :]]
    entry["variants"].append(tail)
    entry["active"] = len(entry["variants"]) - 1


def switch_version(sess: ChatSessionSchema, pair_index: int, version_index: int) -> bool:
    """Switch the active branch at `pair_index` to `version_index`, preserving the current tail."""
    key = str(pair_index)
    entry = sess.versions.get(key)
    if not entry:
        return False
    variants = entry.get("variants") or []
    if not (0 <= version_index < len(variants)):
        return False
    cut = pair_index * 2
    active = int(entry.get("active", 0))
    if 0 <= active < len(variants) and cut <= len(sess.messages):
        variants[active] = [m.model_dump() for m in sess.messages[cut:]]
    entry["active"] = version_index
    sess.messages = sess.messages[:cut] + [MessageSchema(**m) for m in variants[version_index]]
    for other in [k for k in list(sess.versions.keys()) if k.isdigit() and int(k) > pair_index]:
        del sess.versions[other]
    return True


# ---------------------------------------------------------------------------
# Conversation logic (pure, no DB)
# ---------------------------------------------------------------------------


TOOL_HISTORY_TURNS = 3  # only the last N assistant replies carry their tool results

TOOL_HISTORY_NOTE = (
    "Some of your earlier replies start with a <tool_history> block. It holds the raw "
    "results of the tools you called for that reply, kept so you can refer back to them. "
    "The user never saw it. Do not write a <tool_history> block yourself."
)


def _format_tool_history(tool_calls: list[dict]) -> str:
    lines = ["<tool_history>"]
    for tc in tool_calls:
        lines.append(f"{tc['name']}({json.dumps(tc.get('args', {}), ensure_ascii=False)}):")
        lines.append(tc.get("result", ""))
        lines.append("")
    lines.append("</tool_history>")
    return "\n".join(lines)


def build_chat_messages(
    messages: list[MessageSchema],
    summary: str,
    user_message: str,
    images: list[str] | None = None,
) -> list[dict]:
    hist: list = []
    if summary:
        hist.append(
            {"role": "user", "parts": [f"Summary of our previous conversation:\n{summary}"]}
        )
        hist.append({"role": "model", "parts": ["Understood. I'll keep that context in mind."]})

    model_positions = [i for i, m in enumerate(messages) if m.role == "model"]
    with_tools = set(model_positions[-TOOL_HISTORY_TURNS:])
    for i, m in enumerate(messages):
        parts = m.parts
        if i in with_tools and m.tool_calls:
            parts = [f"{_format_tool_history(m.tool_calls)}\n\n{m.parts[0]}"]
        hist.append({"role": m.role, "parts": parts, "images": m.images})

    hist.append({"role": "user", "parts": [user_message], "images": images or []})
    return hist


def has_tool_history(messages: list[MessageSchema]) -> bool:
    model_msgs = [m for m in messages if m.role == "model"]
    return any(m.tool_calls for m in model_msgs[-TOOL_HISTORY_TURNS:])


def needs_summarization(messages: list[MessageSchema]) -> bool:
    return len(messages) > MAX_MESSAGES


def summarize_messages(
    messages: list[MessageSchema], previous_summary: str = ""
) -> tuple[list[MessageSchema], str]:
    """Fold the older messages into the running summary and keep only the recent ones.

    The previous summary goes into the prompt, so earlier context survives repeated
    summarization instead of being overwritten each time.
    """
    import llm

    to_summarize = messages[:-KEEP_AFTER_SUMMARY]
    keep = messages[-KEEP_AFTER_SUMMARY:]
    conversation_text = "\n".join(
        f"{'User' if m.role == 'user' else 'Assistant'}: {m.parts[0]}" for m in to_summarize
    )
    if previous_summary:
        prompt = (
            "Below is the running summary of a conversation, followed by newer messages. "
            "Write an updated summary that merges both. Keep facts, decisions, open questions "
            "and context from the old summary unless the newer messages replace them. "
            "Keep it under 250 words. Return only the summary.\n\n"
            f"Running summary:\n{previous_summary}\n\n"
            f"Newer messages:\n{conversation_text}"
        )
    else:
        prompt = (
            "Summarize the following conversation concisely in 3-5 sentences. "
            "Focus on key topics, decisions, and context that would be useful to remember.\n\n"
            f"{conversation_text}"
        )
    return keep, llm.generate_text(prompt).strip()


MEMORY_EXTRACTION_INTERVAL = 5  # extract every N user turns


def should_extract_memory(messages: list[MessageSchema]) -> bool:
    turn_count = sum(1 for m in messages if m.role == "user")
    return turn_count > 0 and turn_count % MEMORY_EXTRACTION_INTERVAL == 0


def extract_memory(messages: list[MessageSchema], current_memory: str) -> str:
    import llm

    conversation_text = "\n".join(
        f"{'User' if m.role == 'user' else 'Assistant'}: {m.parts[0][:500]}" for m in messages[-20:]
    )
    prompt = (
        f"Current memory about this user:\n{current_memory or '(none yet)'}\n\n"
        f"Recent conversation:\n{conversation_text}\n\n"
        "Extract any new facts, preferences, or context about the user from this conversation "
        "that would be useful to remember in future conversations — e.g. profession, interests, "
        "technical level, preferred language, ongoing projects, communication style. "
        "Update and expand the existing memory. Keep it under 150 words. "
        "If nothing new was learned, return the current memory unchanged. "
        "Return ONLY the updated memory text, no explanation."
    )
    return llm.generate_text(prompt).strip()
