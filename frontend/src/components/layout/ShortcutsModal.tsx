import { useEffect } from "react";

interface ShortcutsModalProps {
  onClose: () => void;
}

export default function ShortcutsModal({ onClose }: ShortcutsModalProps) {
  const isMac =
    typeof navigator !== "undefined" &&
    /mac/i.test(navigator.platform || navigator.userAgent);
  const mod = isMac ? "⌘" : "Ctrl";

  useEffect(() => {
    function handler(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [onClose]);

  const rows: { keys: string[]; label: string }[] = [
    { keys: [mod, "K"], label: "Search chats and messages" },
    {
      keys: isMac ? ["⇧", "⌘", "O"] : ["Ctrl", "Shift", "O"],
      label: "Start a new chat",
    },
    { keys: ["Shift", "Esc"], label: "Focus the message input" },
    { keys: ["Esc"], label: "Stop generating reply" },
    { keys: ["/"], label: "Slash commands (prompts & tools)" },
    { keys: [mod, "V"], label: "Paste images from clipboard" },
    { keys: ["Enter"], label: "Send message" },
    { keys: ["Shift", "Enter"], label: "Insert new line" },
    { keys: [mod, "/"], label: "Show keyboard shortcuts" },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Keyboard shortcuts"
      className="fixed inset-0 bg-black/60 flex items-center justify-center z-[200] backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-bg-surface border border-border rounded-[1rem] w-[90%] max-w-[440px] flex flex-col overflow-hidden shadow-[0_20px_72px_rgba(0,0,0,0.45)]">
        <div className="flex items-center justify-between px-5 py-4 border-b border-border">
          <h2 className="text-[1rem] font-semibold text-txt-heading">
            Keyboard shortcuts
          </h2>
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

        <div className="px-5 py-3 flex flex-col divide-y divide-border/60">
          {rows.map((row) => (
            <div
              key={row.label}
              className="flex items-center justify-between gap-4 py-[0.55rem]"
            >
              <span className="text-[0.85rem] text-txt-muted">{row.label}</span>
              <span className="flex items-center gap-1 flex-shrink-0">
                {row.keys.map((k, i) => (
                  <kbd
                    key={i}
                    className="text-[0.72rem] text-txt-primary bg-bg-base border border-border rounded px-[0.4rem] py-[0.15rem] font-mono leading-none"
                  >
                    {k}
                  </kbd>
                ))}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
