import { useEffect, useState } from "react";
import { archiveChat, deleteChat, getChats } from "../../api/chats";
import type { Session } from "../../types";
import { formatDate } from "./sidebarUtils";

interface ArchivedChatsModalProps {
  onClose: () => void;
  onRestored: () => Promise<void>;
  onOpenChat: (id: string) => void;
}

export default function ArchivedChatsModal({
  onClose,
  onRestored,
  onOpenChat,
}: ArchivedChatsModalProps) {
  const [chats, setChats] = useState<Session[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");

  useEffect(() => {
    let cancelled = false;
    getChats(true)
      .then((data) => {
        if (!cancelled) setChats(data.chats || []);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    function handler(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [onClose]);

  async function handleUnarchive(id: string): Promise<void> {
    await archiveChat(id, false);
    setChats((prev) => prev.filter((c) => c.id !== id));
    await onRestored();
  }

  async function handleOpen(id: string): Promise<void> {
    await archiveChat(id, false);
    setChats((prev) => prev.filter((c) => c.id !== id));
    await onRestored();
    onClose();
    onOpenChat(id);
  }

  async function handleDelete(id: string): Promise<void> {
    if (!confirm("Delete this archived chat permanently?")) return;
    await deleteChat(id);
    setChats((prev) => prev.filter((c) => c.id !== id));
  }

  const filtered = query.trim()
    ? chats.filter((c) =>
        (c.title || "New Chat")
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
      )
    : chats;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Archived chats"
      className="fixed inset-0 bg-black/60 flex items-center justify-center z-[200] backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-bg-surface border border-border rounded-[1rem] w-[92%] max-w-[540px] max-h-[72vh] flex flex-col overflow-hidden shadow-[0_20px_72px_rgba(0,0,0,0.45)]">
        <div className="flex items-center justify-between px-5 py-4 border-b border-border flex-shrink-0">
          <div className="flex items-center gap-2">
            <h2 className="text-[1rem] font-semibold text-txt-heading">
              Archived chats
            </h2>
            {!loading && (
              <span className="text-[0.74rem] text-txt-dim tabular-nums">
                ({chats.length})
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="text-txt-dim hover:text-txt-primary bg-transparent border-none cursor-pointer p-1 rounded-[0.4rem] transition-colors"
          >
            <svg
              viewBox="0 0 24 24"
              width="15"
              height="15"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
            >
              <path d="M18 6L6 18M6 6l12 12" />
            </svg>
          </button>
        </div>

        {chats.length > 0 && (
          <div className="px-4 py-2 border-b border-border flex-shrink-0">
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter archived chats…"
              className="w-full bg-bg-base border border-border rounded-lg px-3 py-[0.4rem] text-[0.85rem] text-txt-primary outline-none focus:border-accent font-[inherit] placeholder:text-txt-dim"
            />
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-3 flex flex-col gap-1">
          {loading ? (
            <div className="text-txt-dim text-[0.85rem] text-center py-8">
              Loading…
            </div>
          ) : filtered.length === 0 ? (
            <div className="text-txt-dim text-[0.85rem] text-center py-8">
              {chats.length === 0 ? "No archived chats" : "No matches"}
            </div>
          ) : (
            filtered.map((c) => (
              <div
                key={c.id}
                className="flex items-center gap-2 px-3 py-2 rounded-[0.65rem] hover:bg-bg-hover transition-colors"
              >
                <button
                  type="button"
                  onClick={() => {
                    void handleOpen(c.id);
                  }}
                  className="flex-1 min-w-0 text-left bg-transparent border-none cursor-pointer p-0 flex flex-col"
                >
                  <span className="text-[0.875rem] text-txt-primary truncate">
                    {c.title || "New Chat"}
                  </span>
                  <span className="text-[0.72rem] text-txt-dim">
                    {formatDate(c.updated_at)}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void handleUnarchive(c.id);
                  }}
                  className="bg-bg-muted hover:bg-bg-base border border-border text-txt-muted hover:text-txt-primary rounded-lg px-[0.6rem] py-[0.28rem] text-[0.76rem] cursor-pointer transition-colors flex-shrink-0"
                >
                  Restore
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void handleDelete(c.id);
                  }}
                  title="Delete permanently"
                  aria-label="Delete"
                  className="bg-transparent hover:bg-[#2d1515] border-none text-txt-dim hover:text-[#e05252] rounded-lg p-[0.35rem] cursor-pointer transition-colors flex-shrink-0"
                >
                  <svg
                    viewBox="0 0 24 24"
                    width="14"
                    height="14"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <polyline points="3 6 5 6 21 6" />
                    <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                    <path d="M10 11v6M14 11v6" />
                  </svg>
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
