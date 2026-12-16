from __future__ import annotations

from sqlalchemy import Boolean, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from models.base import Base


class ChatSession(Base):
    __tablename__ = "sessions"

    id: Mapped[str] = mapped_column(String, primary_key=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), nullable=False)
    title: Mapped[str] = mapped_column(String, default="")
    summary: Mapped[str] = mapped_column(Text, default="")
    pinned: Mapped[bool] = mapped_column(Boolean, default=False, server_default="0")
    archived: Mapped[bool] = mapped_column(Boolean, default=False, server_default="0")
    versions: Mapped[str] = mapped_column(Text, default="{}", server_default="{}")
    folder_id: Mapped[str | None] = mapped_column(
        ForeignKey("folders.id", ondelete="SET NULL"), nullable=True
    )
    prompt_id: Mapped[str | None] = mapped_column(
        ForeignKey("prompts.id", ondelete="SET NULL"), nullable=True
    )
    # Set while the chat is shared: anyone with /s/<token> can read it.
    share_token: Mapped[str | None] = mapped_column(String, nullable=True, index=True)
    created_at: Mapped[str] = mapped_column(String, nullable=False)
    updated_at: Mapped[str] = mapped_column(String, nullable=False)

    user: Mapped[User] = relationship(back_populates="sessions")  # noqa: F821
    folder: Mapped["Folder | None"] = relationship(back_populates="sessions")  # noqa: F821
    messages: Mapped[list[Message]] = relationship(
        back_populates="session",
        order_by="Message.position",
        cascade="all, delete-orphan",
    )


class Message(Base):
    __tablename__ = "messages"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    session_id: Mapped[str] = mapped_column(
        ForeignKey("sessions.id", ondelete="CASCADE"), nullable=False
    )
    role: Mapped[str] = mapped_column(String, nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    images: Mapped[str] = mapped_column(Text, default="[]", server_default="[]")
    attachments: Mapped[str] = mapped_column(Text, default="[]", server_default="[]")
    tool_calls: Mapped[str] = mapped_column(Text, default="[]", server_default="[]")
    sources: Mapped[str] = mapped_column(Text, default="[]", server_default="[]")
    model: Mapped[str] = mapped_column(String, default="", server_default="")
    position: Mapped[int] = mapped_column(Integer, nullable=False)

    session: Mapped[ChatSession] = relationship(back_populates="messages")
