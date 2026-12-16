import { useState, useRef, useEffect } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { useApp } from "../../context/AppContext";
import { logout } from "../../api/auth";
import { bulkChats, importChats } from "../../api/chats";
import type { Session } from "../../types";
import ArchivedChatsModal from "./ArchivedChatsModal";
import ChatSearchModal from "./ChatSearchModal";
import SessionItem from "./SessionItem";
import ShortcutsModal from "./ShortcutsModal";
import { SearchIcon } from "./SidebarIcons";

interface SidebarProps {
  onOpenSettings: (tab?: string) => void;
  onNewChat: () => void;
}

export default function Sidebar({ onOpenSettings, onNewChat }: SidebarProps) {
  const {
    user,
    sessions,
    setSessions,
    folders,
    currentSessionId,
    setCurrentSessionId,
    refreshSessions,
    sidebarOpen,
    config,
  } = useApp();
  const navigate = useNavigate();
  const location = useLocation();
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkFolderOpen, setBulkFolderOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [importNotice, setImportNotice] = useState<string | null>(null);
  const accountMenuRef = useRef<HTMLDivElement>(null);
  const importInputRef = useRef<HTMLInputElement>(null);
  const onNewChatRef = useRef(onNewChat);
  useEffect(() => {
    onNewChatRef.current = onNewChat;
  });

  const onFoldersPage = location.pathname.startsWith("/folders");
  const onComparePage = location.pathname.startsWith("/compare");
  const isMac =
    typeof navigator !== "undefined" &&
    /mac/i.test(navigator.platform || navigator.userAgent);

  useEffect(() => {
    if (!accountMenuOpen) return;
    function handleClickOutside(e: MouseEvent) {
      if (
        accountMenuRef.current &&
        !accountMenuRef.current.contains(e.target as Node)
      ) {
        setAccountMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [accountMenuOpen]);

  useEffect(() => {
    function handler(e: KeyboardEvent) {
      if (!(e.metaKey || e.ctrlKey)) return;
      if (e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen(true);
      } else if (e.shiftKey && e.key.toLowerCase() === "o") {
        e.preventDefault();
        onNewChatRef.current();
      } else if (e.key === "/") {
        e.preventDefault();
        setShortcutsOpen((v) => !v);
      }
    }
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, []);

  async function handleSelect(id: string): Promise<void> {
    if (id === currentSessionId) return;
    setCurrentSessionId(id);
    navigate(`/c/${id}`);
  }

  async function handleLogout(): Promise<void> {
    await logout();
    window.location.href = "/login";
  }

  async function handleDeleted(id: string): Promise<void> {
    await refreshSessions();
    if (id === currentSessionId) {
      setCurrentSessionId(null);
      navigate("/");
    }
  }

  async function handleArchived(id: string): Promise<void> {
    await refreshSessions();
    if (id === currentSessionId) {
      setCurrentSessionId(null);
      navigate("/");
    }
  }

  function toggleSelectMode(): void {
    setSelectMode((v) => !v);
    setSelectedIds([]);
    setBulkFolderOpen(false);
    setOpenMenuId(null);
  }

  function toggleSelectId(id: string): void {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }

  async function runBulk(
    action: "delete" | "archive" | "move",
    folderId?: string | null,
  ): Promise<void> {
    if (!selectedIds.length) return;
    if (
      action === "delete" &&
      !confirm(`Delete ${selectedIds.length} selected chat(s) permanently?`)
    ) {
      return;
    }
    const ids = [...selectedIds];
    await bulkChats(ids, action, folderId);
    await refreshSessions();
    if (
      (action === "delete" || action === "archive") &&
      currentSessionId &&
      ids.includes(currentSessionId)
    ) {
      setCurrentSessionId(null);
      navigate("/");
    }
    setSelectedIds([]);
    setBulkFolderOpen(false);
    setSelectMode(false);
  }

  function handleRenamed(_id: string, _newTitle: string): void {}

  function handlePinToggled(id: string, pinned: boolean): void {
    setSessions((prev) =>
      [...prev.map((s) => (s.id === id ? { ...s, pinned } : s))].sort(
        (a, b) => Number(b.pinned) - Number(a.pinned),
      ),
    );
  }

  function handleSharedChanged(id: string, shared: boolean): void {
    setSessions((prev) =>
      prev.map((s) => (s.id === id ? { ...s, shared } : s)),
    );
  }

  function handleMoved(chatId: string, folderId: string | null): void {
    setSessions((prev) =>
      prev.map((s) => (s.id === chatId ? { ...s, folder_id: folderId } : s)),
    );
  }

  async function handleImportFile(
    e: React.ChangeEvent<HTMLInputElement>,
  ): Promise<void> {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const parsed: unknown = JSON.parse(await file.text());
      const res = await importChats(parsed);
      await refreshSessions();
      if (res.imported === 1 && res.ids[0]) {
        setCurrentSessionId(res.ids[0]);
        navigate(`/c/${res.ids[0]}`);
      } else {
        setImportNotice(`Imported ${res.imported} chats`);
        setTimeout(() => setImportNotice(null), 3500);
      }
    } catch (err) {
      setImportNotice(
        err instanceof Error ? err.message : "Could not import JSON",
      );
      setTimeout(() => setImportNotice(null), 4000);
    }
  }

  return (
    <>
      {/* Sidebar panel */}
      <aside
        className={`fixed top-0 left-0 w-[280px] h-full bg-bg-surface dark:bg-[#0e0e14] border-r border-border z-50 flex flex-col sidebar-transition ${
          sidebarOpen
            ? "translate-x-0 shadow-[4px_0_32px_rgba(0,0,0,0.3)]"
            : "-translate-x-full shadow-none"
        }`}
      >
        {/* Sidebar header */}
        <div className="flex items-center justify-between px-4 py-[0.85rem] border-b border-border">
          <span className="text-[0.72rem] font-semibold tracking-[0.07em] uppercase text-txt-dim">
            Chats
          </span>
          <div className="flex items-center gap-1">
            <input
              ref={importInputRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(e) => {
                void handleImportFile(e);
              }}
            />
            <button
              type="button"
              onClick={() => importInputRef.current?.click()}
              title="Import chats (JSON)"
              aria-label="Import chats"
              className="w-6 h-6 rounded-[0.4rem] bg-transparent hover:bg-bg-hover border-none text-txt-dim hover:text-txt-primary flex items-center justify-center cursor-pointer transition-colors"
            >
              <svg
                viewBox="0 0 24 24"
                width="13"
                height="13"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="17 8 12 3 7 8" />
                <line x1="12" y1="3" x2="12" y2="15" />
              </svg>
            </button>
            <button
              type="button"
              onClick={() => setArchiveOpen(true)}
              title="Archived chats"
              aria-label="Archived chats"
              className="w-6 h-6 rounded-[0.4rem] bg-transparent hover:bg-bg-hover border-none text-txt-dim hover:text-txt-primary flex items-center justify-center cursor-pointer transition-colors"
            >
              <svg
                viewBox="0 0 24 24"
                width="13"
                height="13"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <polyline points="21 8 21 21 3 21 3 8" />
                <rect x="1" y="3" width="22" height="5" />
                <line x1="10" y1="12" x2="14" y2="12" />
              </svg>
            </button>
            {sessions.length > 0 && (
              <button
                type="button"
                onClick={toggleSelectMode}
                title={selectMode ? "Done selecting" : "Select chats"}
                aria-label={selectMode ? "Done selecting" : "Select chats"}
                className={`w-6 h-6 rounded-[0.4rem] border-none flex items-center justify-center cursor-pointer transition-colors ${
                  selectMode
                    ? "bg-accent/15 text-accent"
                    : "bg-transparent hover:bg-bg-hover text-txt-dim hover:text-txt-primary"
                }`}
              >
                <svg
                  viewBox="0 0 24 24"
                  width="13"
                  height="13"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <polyline points="9 11 12 14 22 4" />
                  <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
                </svg>
              </button>
            )}
          </div>
        </div>

        {importNotice && (
          <div className="px-3 py-[0.35rem] text-[0.74rem] text-txt-primary bg-accent/10 border-b border-border truncate">
            {importNotice}
          </div>
        )}

        {/* Bulk action toolbar */}
        {selectMode && (
          <div className="px-[0.55rem] py-[0.45rem] border-b border-border bg-bg-muted/60 flex flex-col gap-[0.35rem]">
            <div className="flex items-center justify-between gap-2 text-[0.74rem]">
              <button
                type="button"
                onClick={() =>
                  setSelectedIds(
                    selectedIds.length === sessions.length
                      ? []
                      : sessions.map((s) => s.id),
                  )
                }
                className="bg-transparent border-none text-accent hover:underline cursor-pointer p-0 font-medium"
              >
                {selectedIds.length === sessions.length
                  ? "Deselect all"
                  : "Select all"}
              </button>
              <span className="text-txt-dim tabular-nums">
                {selectedIds.length} selected
              </span>
            </div>
            <div className="flex items-center gap-1 relative">
              <button
                type="button"
                disabled={!selectedIds.length}
                onClick={() => {
                  void runBulk("archive");
                }}
                className="flex-1 bg-bg-surface hover:bg-bg-hover disabled:opacity-40 border border-border rounded-[0.45rem] py-[0.28rem] text-[0.74rem] text-txt-primary cursor-pointer transition-colors"
              >
                Archive
              </button>
              <button
                type="button"
                disabled={!selectedIds.length}
                onClick={() => setBulkFolderOpen((v) => !v)}
                className="flex-1 bg-bg-surface hover:bg-bg-hover disabled:opacity-40 border border-border rounded-[0.45rem] py-[0.28rem] text-[0.74rem] text-txt-primary cursor-pointer transition-colors"
              >
                Move
              </button>
              <button
                type="button"
                disabled={!selectedIds.length}
                onClick={() => {
                  void runBulk("delete");
                }}
                className="flex-1 bg-bg-surface hover:bg-[#2d1515] disabled:opacity-40 border border-border rounded-[0.45rem] py-[0.28rem] text-[0.74rem] text-[#e05252] cursor-pointer transition-colors"
              >
                Delete
              </button>
              {bulkFolderOpen && (
                <div className="absolute top-full left-0 right-0 mt-1 bg-bg-surface border border-border rounded-[0.55rem] shadow-lg p-1 z-30 flex flex-col gap-[0.1rem]">
                  {folders.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => {
                        void runBulk("move", f.id);
                      }}
                      className="w-full text-left px-2.5 py-[0.35rem] text-[0.8rem] text-txt-primary bg-transparent hover:bg-bg-hover border-none rounded-[0.35rem] cursor-pointer truncate"
                    >
                      {f.name}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => {
                      void runBulk("move", null);
                    }}
                    className="w-full text-left px-2.5 py-[0.35rem] text-[0.78rem] text-txt-dim bg-transparent hover:bg-bg-hover border-none rounded-[0.35rem] cursor-pointer"
                  >
                    Remove from folder
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* New chat + Folders buttons */}
        <div className="px-[0.4rem] py-[0.4rem] border-b border-border flex flex-col gap-[0.1rem]">
          <button
            onClick={onNewChat}
            className="w-full flex items-center gap-[0.55rem] px-[0.65rem] py-[0.55rem] bg-transparent hover:bg-bg-hover rounded-[0.65rem] text-txt-dim hover:text-txt-primary text-[0.875rem] font-medium cursor-pointer transition-all border-none"
          >
            <svg
              viewBox="0 0 24 24"
              width="15"
              height="15"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="flex-shrink-0"
            >
              <path d="M12 20h9" />
              <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
            </svg>
            <span className="flex-1 text-left">New chat</span>
            <kbd className="text-[0.6rem] text-txt-dim bg-bg-base border border-border rounded px-[0.35rem] py-[0.1rem] font-mono leading-none flex-shrink-0">
              {isMac ? "⇧⌘O" : "Ctrl+⇧+O"}
            </kbd>
          </button>
          <button
            onClick={() => navigate("/folders")}
            className={`w-full flex items-center gap-[0.55rem] px-[0.65rem] py-[0.55rem] rounded-[0.65rem] text-[0.875rem] font-medium cursor-pointer transition-all border-none ${
              onFoldersPage
                ? "bg-accent-dim text-txt-primary"
                : "bg-transparent hover:bg-bg-hover text-txt-dim hover:text-txt-primary"
            }`}
          >
            <svg
              viewBox="0 0 24 24"
              width="15"
              height="15"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="flex-shrink-0"
            >
              <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
            </svg>
            Folders
          </button>
          <button
            onClick={() => navigate("/compare")}
            className={`w-full flex items-center gap-[0.55rem] px-[0.65rem] py-[0.55rem] rounded-[0.65rem] text-[0.875rem] font-medium cursor-pointer transition-all border-none ${
              onComparePage
                ? "bg-accent-dim text-txt-primary"
                : "bg-transparent hover:bg-bg-hover text-txt-dim hover:text-txt-primary"
            }`}
          >
            <svg
              viewBox="0 0 24 24"
              width="15"
              height="15"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="flex-shrink-0"
            >
              <rect x="3" y="3" width="7" height="18" rx="1" />
              <rect x="14" y="3" width="7" height="18" rx="1" />
            </svg>
            Compare
          </button>
        </div>

        {/* Search trigger */}
        <div className="px-[0.5rem] pt-[0.4rem] pb-[0.25rem]">
          <button
            onClick={() => setSearchOpen(true)}
            className="w-full flex items-center gap-[0.45rem] bg-bg-muted hover:bg-bg-hover rounded-[0.6rem] px-[0.6rem] py-[0.45rem] border-none cursor-pointer transition-colors"
          >
            <span className="text-txt-dim flex-shrink-0">
              <SearchIcon />
            </span>
            <span className="flex-1 text-left text-[0.8rem] text-txt-dim">
              Search chats…
            </span>
            <kbd className="text-[0.6rem] text-txt-dim bg-bg-base border border-border rounded px-[0.35rem] py-[0.1rem] font-mono leading-none flex-shrink-0">
              {isMac ? "⌘K" : "Ctrl+K"}
            </kbd>
          </button>
        </div>

        {/* Chat list — pinned + ungrouped only */}
        <div className="flex-1 overflow-y-auto px-[0.4rem] py-[0.25rem] flex flex-col gap-[0.1rem]">
          {(() => {
            const pinned = sessions.filter((s) => s.pinned);
            const ungrouped = sessions.filter((s) => !s.pinned);
            const sessionItem = (s: Session) => (
              <SessionItem
                key={s.id}
                session={s}
                folders={folders}
                isActive={s.id === currentSessionId}
                isMenuOpen={openMenuId === s.id}
                selectable={selectMode}
                selected={selectedIds.includes(s.id)}
                onToggleSelect={toggleSelectId}
                onOpenMenu={() => setOpenMenuId(s.id)}
                onCloseMenu={() => setOpenMenuId(null)}
                onSelect={(id) => {
                  void handleSelect(id);
                }}
                onDeleted={(id) => {
                  void handleDeleted(id);
                }}
                onArchived={(id) => {
                  void handleArchived(id);
                }}
                onRenamed={handleRenamed}
                onPinToggled={handlePinToggled}
                onSharedChanged={handleSharedChanged}
                onMoved={handleMoved}
              />
            );
            return (
              <>
                {pinned.length > 0 && (
                  <>
                    <div className="text-[0.67rem] font-semibold tracking-[0.07em] uppercase text-txt-dim px-[0.65rem] pt-[0.4rem] pb-[0.1rem]">
                      Pinned
                    </div>
                    {pinned.map(sessionItem)}
                  </>
                )}
                {ungrouped.length > 0 && (
                  <>
                    {pinned.length > 0 && (
                      <div className="text-[0.67rem] font-semibold tracking-[0.07em] uppercase text-txt-dim px-[0.65rem] pt-[0.3rem] pb-[0.1rem]">
                        Chats
                      </div>
                    )}
                    {ungrouped.map(sessionItem)}
                  </>
                )}
                {sessions.length === 0 && (
                  <div className="text-txt-dim text-[0.85rem] text-center py-8">
                    No chats yet
                  </div>
                )}
              </>
            );
          })()}
        </div>

        {/* Footer */}
        <div
          className="relative px-4 py-3 border-t border-border"
          ref={accountMenuRef}
        >
          {accountMenuOpen && (
            <div className="absolute bottom-full left-4 right-4 mb-2 bg-bg-surface border border-border rounded-[0.75rem] shadow-lg py-1 z-20 overflow-hidden">
              <button
                type="button"
                onClick={() => {
                  setAccountMenuOpen(false);
                  onOpenSettings("model");
                }}
                className="w-full flex items-center gap-[0.6rem] px-3 py-[0.5rem] text-[0.85rem] text-txt-primary bg-transparent border-none cursor-pointer hover:bg-bg-muted transition-colors text-left"
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  width="16"
                  height="16"
                >
                  <circle cx="12" cy="12" r="3" />
                  <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
                </svg>
                Settings
              </button>
              <button
                type="button"
                onClick={() => {
                  setAccountMenuOpen(false);
                  setShortcutsOpen(true);
                }}
                className="w-full flex items-center gap-[0.6rem] px-3 py-[0.5rem] text-[0.85rem] text-txt-primary bg-transparent border-none cursor-pointer hover:bg-bg-muted transition-colors text-left"
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  width="16"
                  height="16"
                >
                  <rect x="2" y="4" width="20" height="16" rx="2" />
                  <path d="M6 8h.01M10 8h.01M14 8h.01M18 8h.01M8 12h.01M12 12h.01M16 12h.01M7 16h10" />
                </svg>
                <span className="flex-1">Shortcuts</span>
                <kbd className="text-[0.6rem] text-txt-dim bg-bg-base border border-border rounded px-[0.35rem] py-[0.1rem] font-mono leading-none">
                  {isMac ? "⌘/" : "Ctrl+/"}
                </kbd>
              </button>
              <button
                type="button"
                onClick={() => {
                  setAccountMenuOpen(false);
                  void handleLogout();
                }}
                className="w-full flex items-center gap-[0.6rem] px-3 py-[0.5rem] text-[0.85rem] text-txt-primary bg-transparent border-none cursor-pointer hover:bg-[#2a1010] hover:text-[#e74c3c] transition-colors text-left"
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  width="16"
                  height="16"
                >
                  <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                  <polyline points="16 17 21 12 16 7" />
                  <line x1="21" y1="12" x2="9" y2="12" />
                </svg>
                Log out
              </button>
            </div>
          )}
          <button
            type="button"
            onClick={() => setAccountMenuOpen((v) => !v)}
            className="w-full flex items-center gap-[0.55rem] min-w-0 bg-transparent border-none cursor-pointer px-1 py-1 -mx-1 rounded-[0.5rem] hover:bg-bg-muted transition-colors text-left"
          >
            <div className="w-7 h-7 rounded-full bg-bg-muted dark:bg-[#222] border border-border flex items-center justify-center flex-shrink-0 text-txt-dim overflow-hidden">
              {config?.avatar ? (
                <img
                  src={config.avatar}
                  alt=""
                  className="w-full h-full object-cover"
                />
              ) : (
                <svg
                  viewBox="0 0 24 24"
                  fill="currentColor"
                  width="16"
                  height="16"
                >
                  <circle cx="12" cy="8" r="4" />
                  <path d="M4 20c0-3.9 3.6-7 8-7s8 3.1 8 7" />
                </svg>
              )}
            </div>
            <span className="text-[0.8rem] text-txt-dim whitespace-nowrap overflow-hidden text-ellipsis">
              {config?.display_name || user?.username || ""}
            </span>
          </button>
        </div>
      </aside>

      {searchOpen && (
        <ChatSearchModal
          sessions={sessions}
          currentId={currentSessionId}
          onSelect={(id) => {
            void handleSelect(id);
            setSearchOpen(false);
          }}
          onNewChat={() => {
            onNewChat();
            setSearchOpen(false);
          }}
          onClose={() => setSearchOpen(false)}
        />
      )}
      {shortcutsOpen && (
        <ShortcutsModal onClose={() => setShortcutsOpen(false)} />
      )}
      {archiveOpen && (
        <ArchivedChatsModal
          onClose={() => setArchiveOpen(false)}
          onRestored={refreshSessions}
          onOpenChat={(id) => {
            void handleSelect(id);
          }}
        />
      )}
    </>
  );
}
