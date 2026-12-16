from pydantic import BaseModel, ConfigDict


class MessageSchema(BaseModel):
    role: str
    parts: list[str]
    images: list[str] = []
    # [{"name", "content"}] inline code/data files attached to a user message
    attachments: list[dict] = []
    # [{"name", "args", "result"}] for the tools the model called while writing this reply
    tool_calls: list[dict] = []
    # [{"type": "web"|"doc"|"tool", "title", ...}] shown as persistent citations under the reply
    sources: list[dict] = []
    # Model name that generated this assistant reply (empty for user messages / legacy rows)
    model: str = ""


class SessionListItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    title: str
    updated_at: str
    pinned: bool = False
    archived: bool = False
    folder_id: str | None = None
    shared: bool = False


class ChatSessionSchema(BaseModel):
    id: str
    user_id: str
    title: str = ""
    summary: str = ""
    messages: list[MessageSchema] = []
    # Keyed by str(pair_index) -> {"active": int, "variants": [[msg_dict, ...], ...]}
    versions: dict[str, dict] = {}
    prompt_id: str | None = None
    # Lives only in memory: never saved, never titled, never read from or written to memory.
    temporary: bool = False
    created_at: str
    updated_at: str
