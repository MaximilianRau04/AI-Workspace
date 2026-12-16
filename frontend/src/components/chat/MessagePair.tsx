import { useEffect, useRef, useState } from "react";
import { renderMarkdown, decorateCodeBlocks } from "../../utils/markdown";
import type {
  CodeResult,
  SourceItem,
  TextAttachment,
  VersionInfo,
} from "../../types";

// ── Attachment chip inside user message ──────────────────────────────────────
interface AttachmentChipProps {
  filename: string;
}

function AttachmentChip({ filename }: AttachmentChipProps) {
  const ext = filename?.includes(".")
    ? filename.split(".").pop()!.toUpperCase()
    : "FILE";
  return (
    <div className="self-end flex items-center gap-[0.55rem] bg-bg-muted border border-border rounded-[0.75rem] px-[0.7rem] py-[0.5rem] max-w-[280px] overflow-hidden">
      <div className="w-9 h-9 bg-accent rounded-[0.45rem] flex items-center justify-center flex-shrink-0 text-white">
        <svg viewBox="0 0 24 24" width="17" height="17" fill="currentColor">
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6zm-1 1.5L18.5 9H13V3.5zM6 20V4h5v7h7v9H6z" />
        </svg>
      </div>
      <div className="flex flex-col min-w-0 gap-[0.1rem]">
        <span className="text-[0.82rem] text-[#e0e0e0] whitespace-nowrap overflow-hidden text-ellipsis font-medium leading-[1.2]">
          {filename}
        </span>
        <span className="text-[0.7rem] text-[#888] uppercase">{ext}</span>
      </div>
    </div>
  );
}

// ── Image attachments inside user message ─────────────────────────────────────
interface ImageAttachmentsProps {
  images: string[];
}

function ImageAttachments({ images }: ImageAttachmentsProps) {
  if (!images.length) return null;
  return (
    <div className="self-end flex flex-wrap justify-end gap-[0.4rem] max-w-[280px]">
      {images.map((src, i) => (
        <img
          key={i}
          src={src}
          alt=""
          className="w-20 h-20 object-cover rounded-[0.7rem] border border-border"
        />
      ))}
    </div>
  );
}

// ── Action button ─────────────────────────────────────────────────────────────
interface ActionBtnProps {
  icon: React.ReactNode;
  title: string;
  active?: boolean;
  onClick: (e: React.MouseEvent<HTMLButtonElement>) => void;
}

function ActionBtn({ icon, title, active, onClick }: ActionBtnProps) {
  return (
    <button
      onClick={onClick}
      title={title}
      className={`bg-transparent border-none cursor-pointer px-[0.55rem] py-[0.45rem] rounded-[0.4rem] leading-none transition-all flex items-center justify-center hover:bg-bg-hover ${
        active
          ? "text-accent hover:text-accent"
          : "text-txt-dim hover:text-txt-muted"
      }`}
    >
      {icon}
    </button>
  );
}

// ── Icon components (Lucide-style, matches the rest of the app) ───────────────
function RetryIcon() {
  return (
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
      <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
      <path d="M3 3v5h5" />
    </svg>
  );
}

function CopyIcon() {
  return (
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
      <rect width="14" height="14" x="8" y="8" rx="2" ry="2" />
      <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
    </svg>
  );
}

function EditIcon() {
  return (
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
      <path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z" />
      <path d="m15 5 4 4" />
    </svg>
  );
}

const CHECK_SVG_HTML =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" ' +
  'stroke-linecap="round" stroke-linejoin="round" width="15" height="15">' +
  '<path d="M20 6 9 17l-5-5"/></svg>';

// ── Speaker icon (matches the icon previously used for the global TTS toggle) ─
function SpeakerIcon() {
  return (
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
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
      <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
      <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
    </svg>
  );
}

function ForkIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      width="15"
      height="15"
    >
      <circle cx="6" cy="6" r="3" />
      <circle cx="18" cy="6" r="3" />
      <circle cx="6" cy="18" r="3" />
      <path d="M6 9v6" />
      <path d="M18 9a9 9 0 0 1-9 9" />
    </svg>
  );
}

async function copyToClipboard(
  getText: () => string,
  btn: HTMLButtonElement,
): Promise<void> {
  try {
    await navigator.clipboard.writeText(getText());
    const orig = btn.innerHTML;
    btn.innerHTML = CHECK_SVG_HTML;
    setTimeout(() => {
      btn.innerHTML = orig;
    }, 1500);
  } catch {
    /* silent */
  }
}

// ── Thinking block ────────────────────────────────────────────────────────────
interface ThinkingBlockProps {
  text: string;
  streaming: boolean;
  elapsed: number;
}

function ThinkingBlock({ text, streaming, elapsed }: ThinkingBlockProps) {
  const [open, setOpen] = useState(true);
  const label = streaming
    ? "Thinking…"
    : elapsed > 0
      ? `Thought for ${elapsed}s`
      : "Thought";

  return (
    <details
      open={open}
      onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}
      className={`thinking-block mb-[0.6rem] ${streaming ? "thinking-streaming" : ""}`}
    >
      <summary className="thinking-summary">
        <span className="thinking-dot" />
        <span className="italic">{label}</span>
      </summary>
      <div className="thinking-body">{text}</div>
    </details>
  );
}

// ── Inline edit ───────────────────────────────────────────────────────────────
interface InlineEditProps {
  initialText: string;
  onSave: (text: string) => void;
  onCancel: () => void;
}

function InlineEdit({ initialText, onSave, onCancel }: InlineEditProps) {
  const [value, setValue] = useState(initialText);
  const taRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (taRef.current) {
      taRef.current.style.height = "auto";
      taRef.current.style.height = taRef.current.scrollHeight + "px";
      taRef.current.focus();
      taRef.current.setSelectionRange(value.length, value.length);
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  function handleInput() {
    if (taRef.current) {
      taRef.current.style.height = "auto";
      taRef.current.style.height = taRef.current.scrollHeight + "px";
    }
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Escape") {
      e.preventDefault();
      onCancel();
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      onSave(value.trim());
    }
  }

  return (
    <div className="w-full">
      <textarea
        ref={taRef}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onInput={handleInput}
        onKeyDown={handleKeyDown}
        className="w-full bg-bg-muted border border-border focus:border-accent rounded-[0.75rem] text-txt-primary font-[inherit] text-[0.95rem] leading-[1.55] min-h-[44px] outline-none px-[0.85rem] py-[0.6rem] resize-none word-break-break-word"
      />
      <div className="flex gap-[0.4rem] justify-end mt-[0.3rem]">
        <button
          onClick={onCancel}
          className="bg-bg-muted border-none rounded-lg text-txt-muted cursor-pointer text-[0.8rem] px-3 py-[0.3rem] transition-all hover:bg-bg-hover hover:text-txt-primary"
        >
          Cancel
        </button>
        <button
          onClick={() => onSave(value.trim())}
          className="bg-accent hover:bg-accent-hover border-none rounded-lg text-white cursor-pointer text-[0.8rem] px-3 py-[0.3rem] transition-colors"
        >
          Save
        </button>
      </div>
    </div>
  );
}

// ── Code execution result block ───────────────────────────────────────────────
interface CodeResultBlockProps {
  result: CodeResult;
}

const LANG_LABELS: Record<string, string> = {
  python: "Python",
  python3: "Python",
  javascript: "JavaScript",
  js: "JavaScript",
  typescript: "TypeScript",
  ts: "TypeScript",
  bash: "Bash",
  sh: "Bash",
  ruby: "Ruby",
  rb: "Ruby",
  php: "PHP",
  perl: "Perl",
  pl: "Perl",
  elixir: "Elixir",
  ex: "Elixir",
  lua: "Lua",
  c: "C",
  cpp: "C++",
  "c++": "C++",
  java: "Java",
  go: "Go",
  rust: "Rust",
  rs: "Rust",
  csharp: "C#",
  cs: "C#",
};

function CodeResultBlock({ result }: CodeResultBlockProps) {
  const [open, setOpen] = useState(true);
  const label = LANG_LABELS[result.language.toLowerCase()] ?? result.language;
  const success = result.exit_code === 0;

  return (
    <details
      open={open}
      onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}
      className="mb-[0.6rem] rounded-[0.6rem] border border-border overflow-hidden"
    >
      <summary className="flex items-center gap-2 px-3 py-[0.4rem] bg-bg-muted cursor-pointer select-none text-[0.8rem] text-txt-muted list-none">
        <span
          className={`w-[7px] h-[7px] rounded-full flex-shrink-0 ${success ? "bg-[#2ecc71]" : "bg-[#e74c3c]"}`}
        />
        <span className="font-mono">{label}</span>
        <span className="text-txt-dim">·</span>
        <span className="text-txt-dim">exit {result.exit_code}</span>
        <span className="ml-auto text-[0.72rem]">{open ? "▲" : "▼"}</span>
      </summary>
      <div className="px-3 py-2 bg-bg-base text-[0.82rem] font-mono leading-[1.5] overflow-x-auto">
        {result.stdout && (
          <pre className="whitespace-pre-wrap break-words text-txt-primary m-0">
            {result.stdout}
          </pre>
        )}
        {result.stderr && (
          <pre className="whitespace-pre-wrap break-words text-[#e74c3c] m-0 mt-1">
            {result.stderr}
          </pre>
        )}
        {!result.stdout && !result.stderr && (
          <span className="text-txt-dim italic">(no output)</span>
        )}
      </div>
    </details>
  );
}

// ── Sources / Citations bar ───────────────────────────────────────────────────
function formatHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function SourcesBar({ sources }: { sources: SourceItem[] }) {
  const [expanded, setExpanded] = useState(false);
  if (!sources.length) return null;

  return (
    <div className="mt-2">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="inline-flex items-center gap-[0.35rem] bg-bg-surface hover:bg-bg-hover border border-border rounded-full px-[0.65rem] py-[0.2rem] text-[0.74rem] text-txt-muted hover:text-txt-primary cursor-pointer transition-colors"
      >
        <svg
          viewBox="0 0 24 24"
          width="12"
          height="12"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
          <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
        </svg>
        <span>
          {sources.length} {sources.length === 1 ? "source" : "sources"}
        </span>
        <span className="text-[0.62rem] opacity-70">
          {expanded ? "▲" : "▼"}
        </span>
      </button>

      {expanded && (
        <div className="mt-2 flex flex-wrap gap-[0.4rem]">
          {sources.map((src, i) => {
            const safeUrl =
              src.url && /^https?:\/\//i.test(src.url) ? src.url : null;
            const badgeText =
              src.type === "web" && safeUrl
                ? formatHost(safeUrl)
                : src.type === "doc"
                  ? src.scope === "folder"
                    ? "Folder doc"
                    : "Doc"
                  : "Tool";
            const content = (
              <>
                <span className="text-[0.65rem] uppercase tracking-[0.04em] text-txt-dim flex-shrink-0">
                  {badgeText}
                </span>
                <span className="text-[0.78rem] text-txt-primary truncate max-w-[220px]">
                  {src.title}
                </span>
              </>
            );
            const cls =
              "inline-flex items-center gap-[0.4rem] bg-bg-surface border border-border rounded-lg px-[0.6rem] py-[0.3rem] text-left transition-colors max-w-full no-underline";
            return safeUrl ? (
              <a
                key={i}
                href={safeUrl}
                target="_blank"
                rel="noopener noreferrer"
                title={src.snippet || src.url}
                className={`${cls} hover:border-accent/50 hover:bg-bg-hover`}
              >
                {content}
              </a>
            ) : (
              <span key={i} title={src.snippet || src.title} className={cls}>
                {content}
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ── Bot bubble with markdown ──────────────────────────────────────────────────
interface BotBubbleProps {
  text: string;
  isStreaming: boolean;
  thinkingText: string;
  thinkingStreaming: boolean;
  thinkingElapsed: number;
  codeResults: CodeResult[];
  onPreviewArtifact: (code: string, language: string) => void;
}

function BotBubble({
  text,
  isStreaming,
  thinkingText,
  thinkingStreaming,
  thinkingElapsed,
  codeResults,
  onPreviewArtifact,
}: BotBubbleProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const prevTextRef = useRef<string>("");

  const renderTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!containerRef.current || !text) return;
    if (text === prevTextRef.current) return;
    prevTextRef.current = text;

    if (!isStreaming) {
      if (renderTimerRef.current) clearTimeout(renderTimerRef.current);
      containerRef.current.innerHTML = renderMarkdown(text);
      decorateCodeBlocks(containerRef.current, onPreviewArtifact);
      return;
    }

    // During streaming: render immediately on block boundaries, debounce otherwise
    const endsBlock = text.endsWith("\n\n") || /```\s*$/.test(text);
    if (endsBlock) {
      if (renderTimerRef.current) clearTimeout(renderTimerRef.current);
      containerRef.current.innerHTML = renderMarkdown(text);
    } else {
      if (renderTimerRef.current) clearTimeout(renderTimerRef.current);
      renderTimerRef.current = setTimeout(() => {
        if (containerRef.current) {
          containerRef.current.innerHTML = renderMarkdown(prevTextRef.current);
        }
      }, 80);
    }
  }, [text, isStreaming]);

  return (
    <div>
      {thinkingText && (
        <ThinkingBlock
          text={thinkingText}
          streaming={thinkingStreaming}
          elapsed={thinkingElapsed}
        />
      )}
      {codeResults.map((r, i) => (
        <CodeResultBlock key={i} result={r} />
      ))}
      <div
        ref={containerRef}
        className="bot-bubble text-[0.95rem] leading-[1.55] word-break-break-word text-txt-primary dark:text-txt-primary"
      />
    </div>
  );
}

// ── MessagePair ───────────────────────────────────────────────────────────────
interface MessagePairProps {
  pairIndex: number;
  userText: string;
  attachedFile: string | null;
  images: string[];
  attachments: TextAttachment[];
  botText: string;
  botImages: string[];
  model?: string;
  isLast?: boolean;
  isStreaming: boolean;
  interrupted: boolean;
  thinkingText: string;
  thinkingStreaming: boolean;
  thinkingElapsed: number;
  searchQuery: string | null;
  codeResults: CodeResult[];
  sources: SourceItem[];
  versionInfo?: VersionInfo;
  onSwitchVersion?: (pairIndex: number, versionIndex: number) => void;
  onQuote?: (text: string) => void;
  onRetry: (
    pairIndex: number,
    text: string,
    images: string[],
    attachedFile: string | null,
    attachments: TextAttachment[],
  ) => void;
  onEdit: (
    pairIndex: number,
    newText: string,
    images: string[],
    attachedFile: string | null,
    attachments: TextAttachment[],
  ) => void;
  onContinue?: (pairIndex: number) => void;
  onSpeak: (id: number, text: string) => void;
  speaking: boolean;
  onFork?: (pairIndex: number) => void;
  onPreviewArtifact: (code: string, language: string) => void;
}

export default function MessagePair({
  pairIndex,
  userText,
  attachedFile,
  images,
  attachments,
  botText,
  botImages,
  model,
  isLast = false,
  isStreaming,
  interrupted,
  thinkingText,
  thinkingStreaming,
  thinkingElapsed,
  searchQuery,
  codeResults,
  sources,
  versionInfo,
  onSwitchVersion,
  onQuote,
  onRetry,
  onEdit,
  onContinue,
  onSpeak,
  speaking,
  onFork,
  onPreviewArtifact,
}: MessagePairProps) {
  const [editing, setEditing] = useState(false);
  const [quotePopup, setQuotePopup] = useState<{
    text: string;
    left: number;
    top: number;
  } | null>(null);
  const botAreaRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!quotePopup) return;
    function dismiss(e: MouseEvent) {
      if ((e.target as HTMLElement | null)?.closest("[data-quote-popup]"))
        return;
      setQuotePopup(null);
    }
    document.addEventListener("mousedown", dismiss);
    return () => document.removeEventListener("mousedown", dismiss);
  }, [quotePopup]);

  function handleBotMouseUp() {
    if (!onQuote || isStreaming || !botAreaRef.current) return;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed) {
      setQuotePopup(null);
      return;
    }
    const selectedText = sel.toString().trim();
    if (!selectedText) {
      setQuotePopup(null);
      return;
    }
    const range = sel.getRangeAt(0);
    if (!botAreaRef.current.contains(range.commonAncestorContainer)) {
      setQuotePopup(null);
      return;
    }
    const rect = range.getBoundingClientRect();
    setQuotePopup({
      text: selectedText,
      left: Math.max(
        80,
        Math.min(window.innerWidth - 80, rect.left + rect.width / 2),
      ),
      top: Math.max(12, rect.top - 38),
    });
  }

  function handleRetry() {
    onRetry(pairIndex, userText, images, attachedFile, attachments);
  }
  function handleEdit() {
    setEditing(true);
  }
  function handleEditSave(newText: string) {
    setEditing(false);
    if (newText) onEdit(pairIndex, newText, images, attachedFile, attachments);
  }

  return (
    <div className="w-full max-w-[760px]">
      {/* User message */}
      <div className="flex flex-col items-end gap-[0.25rem] group mb-4">
        {attachedFile && <AttachmentChip filename={attachedFile} />}
        {attachments.length > 0 && (
          <div className="self-end flex flex-wrap justify-end gap-[0.35rem] max-w-[420px]">
            {attachments.map((att, i) => (
              <AttachmentChip key={`${att.name}-${i}`} filename={att.name} />
            ))}
          </div>
        )}
        <ImageAttachments images={images} />

        {editing ? (
          <div className="w-full">
            <InlineEdit
              initialText={userText}
              onSave={handleEditSave}
              onCancel={() => setEditing(false)}
            />
          </div>
        ) : (
          <>
            <div className="bg-gradient-to-br from-accent to-[#5b4af8] text-white px-4 py-[0.65rem] rounded-[1.2rem] rounded-br-[0.3rem] text-[0.95rem] leading-[1.55] break-words whitespace-pre-wrap shadow-[0_4px_16px_rgba(47,109,245,0.2)]">
              {userText}
            </div>
            <div className="flex flex-row gap-[0.15rem] opacity-0 group-hover:opacity-100 transition-opacity">
              <ActionBtn
                icon={<RetryIcon />}
                title="Try again"
                onClick={handleRetry}
              />
              <ActionBtn
                icon={<CopyIcon />}
                title="Copy"
                onClick={(e) => {
                  void copyToClipboard(() => userText, e.currentTarget);
                }}
              />
              <ActionBtn
                icon={<EditIcon />}
                title="Edit"
                onClick={handleEdit}
              />
            </div>
          </>
        )}
      </div>

      {/* Bot message */}
      {(botText !== undefined || isStreaming) && (
        <div
          ref={botAreaRef}
          onMouseUp={handleBotMouseUp}
          className="group w-full max-w-[760px]"
        >
          {quotePopup && onQuote && (
            <button
              type="button"
              data-quote-popup
              onMouseDown={(e) => {
                e.preventDefault();
                onQuote(quotePopup.text);
                window.getSelection()?.removeAllRanges();
                setQuotePopup(null);
              }}
              style={{
                position: "fixed",
                left: quotePopup.left,
                top: quotePopup.top,
                transform: "translateX(-50%)",
                zIndex: 150,
              }}
              className="flex items-center gap-[0.35rem] bg-bg-surface border border-border hover:border-accent/50 text-txt-primary text-[0.78rem] font-medium px-3 py-[0.35rem] rounded-full shadow-[0_6px_24px_rgba(0,0,0,0.3)] cursor-pointer transition-colors"
            >
              <span className="text-accent leading-none text-[0.95rem]">❝</span>
              Ask about this
            </button>
          )}
          {isStreaming && searchQuery && !botText ? (
            <span className="thinking-dots text-[#888] text-[0.88rem]">
              Searching for &ldquo;{searchQuery}&rdquo;<span>.</span>
              <span>.</span>
              <span>.</span>
            </span>
          ) : isStreaming && !botText ? (
            <span className="thinking-dots">
              Thinking<span>.</span>
              <span>.</span>
              <span>.</span>
            </span>
          ) : (
            <BotBubble
              text={botText || ""}
              isStreaming={isStreaming}
              thinkingText={thinkingText}
              thinkingStreaming={thinkingStreaming}
              thinkingElapsed={thinkingElapsed}
              codeResults={codeResults}
              onPreviewArtifact={onPreviewArtifact}
            />
          )}
          {botImages.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-3">
              {botImages.map((src, i) => (
                <div
                  key={i}
                  className="relative group/img rounded-[0.8rem] overflow-hidden border border-border bg-bg-surface max-w-[420px]"
                >
                  <img
                    src={src}
                    alt={`Generated image ${i + 1}`}
                    className="block max-w-full max-h-[420px] object-contain"
                  />
                  <a
                    href={src}
                    download={`generated-image-${pairIndex + 1}-${i + 1}.png`}
                    title="Download image"
                    className="absolute top-2 right-2 bg-black/65 hover:bg-black/85 text-white text-[0.72rem] rounded-md px-2 py-1 no-underline opacity-0 group-hover/img:opacity-100 transition-opacity"
                  >
                    Download
                  </a>
                </div>
              ))}
            </div>
          )}
          {sources.length > 0 && <SourcesBar sources={sources} />}
          {!isStreaming && interrupted && (
            <div className="mt-2 mb-1">
              <span className="inline-flex items-center gap-1 text-[0.72rem] text-[#888] bg-[#1e1e1e] border border-[#2e2e2e] rounded-full px-[0.55rem] py-[0.2rem]">
                <span>⏸</span> Interrupted
              </span>
            </div>
          )}
          {!isStreaming && (botText || botImages.length > 0) && (
            <div
              className={`flex flex-row flex-wrap items-center gap-[0.15rem] transition-opacity mt-[0.25rem] ${speaking || interrupted || (versionInfo && versionInfo.total > 1) ? "opacity-100" : "opacity-0 group-hover:opacity-100"}`}
            >
              {botText && (
                <>
                  <ActionBtn
                    icon={<CopyIcon />}
                    title="Copy"
                    onClick={(e) => {
                      void copyToClipboard(() => botText, e.currentTarget);
                    }}
                  />
                  <ActionBtn
                    icon={<SpeakerIcon />}
                    title={speaking ? "Stop" : "Play"}
                    active={speaking}
                    onClick={() => onSpeak(pairIndex, botText)}
                  />
                </>
              )}
              <ActionBtn
                icon={<RetryIcon />}
                title="Regenerate"
                onClick={handleRetry}
              />
              {onContinue && (interrupted || isLast) && botText && (
                <button
                  type="button"
                  onClick={() => onContinue(pairIndex)}
                  title="Continue generating"
                  className="inline-flex items-center gap-1 bg-transparent hover:bg-bg-hover border border-transparent hover:border-border text-txt-dim hover:text-txt-primary text-[0.74rem] rounded-[0.4rem] px-[0.5rem] py-[0.3rem] cursor-pointer transition-colors"
                >
                  <svg
                    viewBox="0 0 24 24"
                    width="13"
                    height="13"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <polygon points="5 3 19 12 5 21 5 3" />
                  </svg>
                  Continue
                </button>
              )}
              {onFork && (
                <ActionBtn
                  icon={<ForkIcon />}
                  title="Branch into new chat"
                  onClick={() => onFork(pairIndex)}
                />
              )}
              {versionInfo && versionInfo.total > 1 && onSwitchVersion && (
                <div className="inline-flex items-center gap-[0.15rem] ml-1 text-[0.75rem] text-txt-dim select-none tabular-nums">
                  <button
                    type="button"
                    disabled={versionInfo.index <= 0}
                    onClick={() =>
                      onSwitchVersion(pairIndex, versionInfo.index - 1)
                    }
                    title="Previous version"
                    aria-label="Previous version"
                    className="bg-transparent border-none text-txt-dim hover:text-txt-primary hover:bg-bg-hover disabled:opacity-30 disabled:cursor-default cursor-pointer rounded px-[0.35rem] py-[0.15rem] leading-none"
                  >
                    ‹
                  </button>
                  <span className="px-[0.15rem]">
                    {versionInfo.index + 1} / {versionInfo.total}
                  </span>
                  <button
                    type="button"
                    disabled={versionInfo.index >= versionInfo.total - 1}
                    onClick={() =>
                      onSwitchVersion(pairIndex, versionInfo.index + 1)
                    }
                    title="Next version"
                    aria-label="Next version"
                    className="bg-transparent border-none text-txt-dim hover:text-txt-primary hover:bg-bg-hover disabled:opacity-30 disabled:cursor-default cursor-pointer rounded px-[0.35rem] py-[0.15rem] leading-none"
                  >
                    ›
                  </button>
                </div>
              )}
              {model && (
                <span className="ml-auto text-[0.7rem] text-txt-dim font-mono px-2 py-[0.15rem] rounded-md bg-bg-surface/70 border border-border/60 select-none">
                  {model}
                </span>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
