import { useRef, useState, useEffect } from "react";
import type {
  McpServer,
  Prompt,
  ReasoningEffort,
  TextAttachment,
  TokenUsage,
} from "../../types";
import ToolsMenu from "./ToolsMenu";

interface PendingImage {
  name: string;
  dataUrl: string;
}

interface InputAreaProps {
  onSend: (text: string) => void;
  onStop: () => void;
  restoredDraft?: { text: string; key: number } | null;
  quotedInsert?: { text: string; key: number } | null;
  autoRead: boolean;
  onToggleAutoRead: () => void;
  isStreaming: boolean;
  pendingFile: string | null;
  onRemoveFile: () => void;
  pendingImages: PendingImage[];
  pendingTextFiles: TextAttachment[];
  onAttachFiles: (files: FileList | File[]) => void;
  onRemoveImage: (index: number) => void;
  onRemoveTextFile: (index: number) => void;
  isRecording: boolean;
  onToggleRecording: (fill?: (text: string) => void) => void;
  tokenUsage: TokenUsage | null;
  webSearch: boolean;
  onToggleWebSearch: () => void;
  codeInterpreter: boolean;
  onToggleCodeInterpreter: () => void;
  imageGeneration: boolean;
  onToggleImageGeneration: () => void;
  reasoningEffort: ReasoningEffort | null;
  onSelectReasoningEffort: (effort: ReasoningEffort | null) => void;
  mcpServers: McpServer[];
  enabledMcpServerIds: string[];
  onToggleMcpServer: (id: string) => void;
  prompts: Prompt[];
  selectedPromptId: string | null;
  onSelectPrompt: (id: string | null) => void;
}

/* ── Icon components ── */

function PaperclipIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" />
    </svg>
  );
}

function MicIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="9" y="2" width="6" height="11" rx="3" />
      <path d="M5 10a7 7 0 0 0 14 0M12 19v3M8 22h8" />
    </svg>
  );
}

function ArrowUpIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="15"
      height="15"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M12 19V5M5 12l7-7 7 7" />
    </svg>
  );
}

function StopSquareIcon() {
  return (
    <svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor">
      <rect x="4" y="4" width="16" height="16" rx="2.5" />
    </svg>
  );
}

function FileIcon() {
  return (
    <svg viewBox="0 0 24 24" width="17" height="17" fill="currentColor">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6zm-1 1.5L18.5 9H13V3.5zM6 20V4h5v7h7v9H6z" />
    </svg>
  );
}

/* ── ToolBtn ── */
interface ToolBtnProps {
  onClick: () => void;
  title: string;
  active?: boolean;
  danger?: boolean;
  children: React.ReactNode;
}

function SpeakerIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
      <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
      <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
    </svg>
  );
}

function ToolBtn({ onClick, title, active, danger, children }: ToolBtnProps) {
  return (
    <button
      onClick={onClick}
      title={title}
      className={`w-[30px] h-[30px] rounded-[0.45rem] flex items-center justify-center border-none cursor-pointer transition-all flex-shrink-0 ${
        danger
          ? "text-txt-dim hover:text-[#e74c3c] hover:bg-[#e74c3c]/10"
          : active
            ? "bg-accent/10 text-accent hover:bg-accent/15"
            : "bg-transparent text-txt-dim hover:text-txt-muted hover:bg-bg-muted"
      }`}
    >
      {children}
    </button>
  );
}

export default function InputArea({
  onSend,
  onStop,
  restoredDraft,
  quotedInsert,
  autoRead,
  onToggleAutoRead,
  isStreaming,
  pendingFile,
  onRemoveFile,
  pendingImages,
  pendingTextFiles,
  onAttachFiles,
  onRemoveImage,
  onRemoveTextFile,
  isRecording,
  onToggleRecording,
  tokenUsage,
  webSearch,
  onToggleWebSearch,
  codeInterpreter,
  onToggleCodeInterpreter,
  imageGeneration,
  onToggleImageGeneration,
  reasoningEffort,
  onSelectReasoningEffort,
  mcpServers,
  enabledMcpServerIds,
  onToggleMcpServer,
  prompts,
  selectedPromptId,
  onSelectPrompt,
}: InputAreaProps) {
  const [text, setText] = useState("");
  const [slashDismissed, setSlashDismissed] = useState(false);
  const [slashIndex, setSlashIndex] = useState(0);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const slashMatch = !slashDismissed && /^\/([^\s]*)$/.exec(text);
  const slashQuery = slashMatch ? slashMatch[1].toLowerCase() : null;

  interface SlashItem {
    id: string;
    command: string;
    description: string;
    badge?: string;
    run: () => void;
  }

  const slashItems: SlashItem[] =
    slashQuery === null
      ? []
      : [
          {
            id: "tool:search",
            command: "/search",
            description: "Toggle web search",
            badge: webSearch ? "On" : "Off",
            run: onToggleWebSearch,
          },
          {
            id: "tool:code",
            command: "/code",
            description: "Toggle code interpreter",
            badge: codeInterpreter ? "On" : "Off",
            run: onToggleCodeInterpreter,
          },
          {
            id: "tool:image",
            command: "/image",
            description: "Toggle image generation",
            badge: imageGeneration ? "On" : "Off",
            run: onToggleImageGeneration,
          },
          {
            id: "tool:read",
            command: "/read",
            description: "Toggle read replies aloud",
            badge: autoRead ? "On" : "Off",
            run: onToggleAutoRead,
          },
          {
            id: "reasoning:high",
            command: "/think-high",
            description: "Set reasoning effort to high",
            badge: reasoningEffort === "high" ? "Active" : undefined,
            run: () => onSelectReasoningEffort("high"),
          },
          {
            id: "reasoning:medium",
            command: "/think-medium",
            description: "Set reasoning effort to medium",
            badge: reasoningEffort === "medium" ? "Active" : undefined,
            run: () => onSelectReasoningEffort("medium"),
          },
          {
            id: "reasoning:low",
            command: "/think-low",
            description: "Set reasoning effort to low",
            badge: reasoningEffort === "low" ? "Active" : undefined,
            run: () => onSelectReasoningEffort("low"),
          },
          {
            id: "reasoning:off",
            command: "/think-off",
            description: "Turn reasoning off for this chat",
            badge: reasoningEffort === "off" ? "Active" : undefined,
            run: () => onSelectReasoningEffort("off"),
          },
          ...(selectedPromptId
            ? [
                {
                  id: "prompt:default",
                  command: "/default",
                  description: "Reset to default system prompt",
                  run: () => onSelectPrompt(null),
                },
              ]
            : []),
          ...prompts.map((p) => ({
            id: `prompt:${p.id}`,
            command: `/${p.name.toLowerCase().replace(/\s+/g, "-")}`,
            description: p.name,
            badge: selectedPromptId === p.id ? "Active" : "Prompt",
            run: () => onSelectPrompt(p.id),
          })),
        ].filter(
          (item) =>
            item.command.slice(1).includes(slashQuery) ||
            item.description.toLowerCase().includes(slashQuery),
        );

  const showSlashMenu = slashQuery !== null && slashItems.length > 0;
  const activeSlashIdx = showSlashMenu ? slashIndex % slashItems.length : 0;

  function runSlashItem(item: SlashItem) {
    item.run();
    setText("");
    setSlashDismissed(false);
    setSlashIndex(0);
    if (textareaRef.current) {
      textareaRef.current.style.height = "40px";
      textareaRef.current.focus();
    }
  }

  function autoResize() {
    const ta = textareaRef.current;
    if (!ta) return;
    ta.style.height = "auto";
    const newH = Math.min(ta.scrollHeight, 160);
    ta.style.height = newH + "px";
    ta.style.overflowY = newH >= 160 ? "auto" : "hidden";
  }

  useEffect(() => {
    autoResize();
  }, [text]);

  useEffect(() => {
    if (!restoredDraft?.text) return;
    setText((prev) => (prev.trim() ? prev : restoredDraft.text));
  }, [restoredDraft]);

  useEffect(() => {
    if (!quotedInsert?.text) return;
    const quoted = quotedInsert.text
      .split("\n")
      .map((line) => `> ${line}`)
      .join("\n");
    setText((prev) => (prev.trim() ? `${quoted}\n\n${prev}` : `${quoted}\n\n`));
    setTimeout(() => {
      const ta = textareaRef.current;
      if (!ta) return;
      ta.focus();
      ta.setSelectionRange(ta.value.length, ta.value.length);
    }, 0);
  }, [quotedInsert]);

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (showSlashMenu) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setSlashIndex((i) => (i + 1) % slashItems.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setSlashIndex((i) => (i - 1 + slashItems.length) % slashItems.length);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setSlashDismissed(true);
        return;
      }
      if ((e.key === "Enter" && !e.shiftKey) || e.key === "Tab") {
        e.preventDefault();
        runSlashItem(slashItems[activeSlashIdx]);
        return;
      }
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  }

  function handleSend() {
    const trimmed = text.trim();
    if (!trimmed) return;
    onSend(trimmed);
    setText("");
    if (textareaRef.current) textareaRef.current.style.height = "40px";
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    if (e.target.files?.length) onAttachFiles(e.target.files);
    e.target.value = "";
  }

  function handlePaste(e: React.ClipboardEvent<HTMLTextAreaElement>) {
    const items = Array.from(e.clipboardData?.items ?? []);
    const imageFiles = items
      .filter((item) => item.kind === "file" && item.type.startsWith("image/"))
      .map((item) => item.getAsFile())
      .filter((f): f is File => f !== null);
    if (imageFiles.length === 0) return;
    if (!e.clipboardData.getData("text/plain")) e.preventDefault();
    onAttachFiles(imageFiles);
  }

  // Token ring
  const TOKEN_LIMIT = 1_000_000;
  const prompt = tokenUsage?.prompt ?? 0;
  const reply = tokenUsage?.reply ?? 0;
  const pct = Math.min(prompt / TOKEN_LIMIT, 1);
  const arc = (pct * 100).toFixed(1);
  const arcColor = pct > 0.85 ? "#e74c3c" : pct > 0.6 ? "#e67e22" : "#2f6df5";
  const fmt = (n: number) =>
    n >= 1000 ? (n / 1000).toFixed(1) + "k" : String(n);
  const tokenTitle = `Context: ${prompt.toLocaleString("en")} tokens\nReply: ${reply.toLocaleString("en")} tokens\nLimit: 1,000,000 tokens`;

  const selectedPrompt = prompts.find((p) => p.id === selectedPromptId) ?? null;

  return (
    <div className="w-[calc(100%-3rem)] max-w-[760px] mx-auto mb-5 flex-shrink-0">
      {/* Active prompt / reasoning badges */}
      {(selectedPrompt || reasoningEffort) && (
        <div className="flex items-center flex-wrap gap-2 pb-[0.4rem]">
          {selectedPrompt && (
            <span className="inline-flex items-center gap-[0.4rem] bg-accent/10 border border-accent/30 text-accent rounded-full px-3 py-[0.2rem] text-[0.76rem] font-medium">
              <span>Prompt: {selectedPrompt.name}</span>
              <button
                type="button"
                onClick={() => onSelectPrompt(null)}
                title="Reset to default prompt"
                aria-label="Reset prompt"
                className="bg-transparent border-none text-accent/80 hover:text-accent cursor-pointer p-0 leading-none flex items-center"
              >
                ×
              </button>
            </span>
          )}
          {reasoningEffort && (
            <span className="inline-flex items-center gap-[0.4rem] bg-bg-muted border border-border text-txt-muted rounded-full px-3 py-[0.2rem] text-[0.76rem] font-medium">
              <span className="capitalize">Reasoning: {reasoningEffort}</span>
              <button
                type="button"
                onClick={() => onSelectReasoningEffort(null)}
                title="Reset to model default"
                aria-label="Reset reasoning effort"
                className="bg-transparent border-none text-txt-dim hover:text-txt-primary cursor-pointer p-0 leading-none flex items-center"
              >
                ×
              </button>
            </span>
          )}
        </div>
      )}

      {/* Image thumbnails */}
      {pendingImages.length > 0 && (
        <div className="flex items-center gap-2 pb-[0.4rem] flex-wrap">
          {pendingImages.map((img, i) => (
            <div
              key={i}
              className="relative w-14 h-14 rounded-[0.6rem] overflow-hidden border border-border flex-shrink-0 group"
            >
              <img
                src={img.dataUrl}
                alt={img.name}
                className="w-full h-full object-cover"
              />
              <button
                onClick={() => onRemoveImage(i)}
                title="Remove"
                className="absolute top-[2px] right-[2px] w-[18px] h-[18px] rounded-full bg-black/60 hover:bg-black/80 border-none text-white flex items-center justify-center cursor-pointer opacity-0 group-hover:opacity-100 transition-opacity"
              >
                <svg
                  viewBox="0 0 24 24"
                  width="10"
                  height="10"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="3"
                  strokeLinecap="round"
                >
                  <path d="M18 6L6 18M6 6l12 12" />
                </svg>
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Inline code / data file chips */}
      {pendingTextFiles.length > 0 && (
        <div className="flex items-center gap-2 pb-[0.4rem] flex-wrap">
          {pendingTextFiles.map((file, i) => {
            const lines = file.content ? file.content.split("\n").length : 0;
            return (
              <span
                key={`${file.name}-${i}`}
                className="inline-flex items-center gap-[0.45rem] bg-bg-muted border border-border rounded-[0.65rem] px-[0.65rem] py-[0.3rem] text-[0.78rem] text-txt-primary max-w-[260px]"
              >
                <span className="truncate font-mono text-[0.76rem]">
                  {file.name}
                </span>
                <span className="text-[0.68rem] text-txt-dim flex-shrink-0 tabular-nums">
                  {lines}L
                </span>
                <button
                  type="button"
                  onClick={() => onRemoveTextFile(i)}
                  title="Remove"
                  aria-label={`Remove ${file.name}`}
                  className="bg-transparent border-none text-txt-dim hover:text-txt-primary cursor-pointer p-0 leading-none flex items-center"
                >
                  ×
                </button>
              </span>
            );
          })}
        </div>
      )}

      {/* Attachment chip */}
      {pendingFile && (
        <div className="flex items-center gap-2 pb-[0.4rem]">
          <div className="flex items-center gap-[0.55rem] bg-bg-muted border border-border rounded-[0.75rem] px-[0.7rem] py-[0.45rem] max-w-[280px] overflow-hidden">
            <div className="w-8 h-8 bg-gradient-to-br from-accent to-[#5b4af8] rounded-[0.4rem] flex items-center justify-center flex-shrink-0 text-white">
              <FileIcon />
            </div>
            <div className="flex flex-col min-w-0 gap-[0.05rem]">
              <span className="text-[0.82rem] text-txt-primary whitespace-nowrap overflow-hidden text-ellipsis font-medium leading-[1.2]">
                {pendingFile}
              </span>
              <span className="text-[0.7rem] text-txt-dim uppercase">
                {pendingFile.includes(".")
                  ? pendingFile.split(".").pop()!.toUpperCase()
                  : "FILE"}
              </span>
            </div>
          </div>
          <ToolBtn onClick={onRemoveFile} title="Remove">
            <svg
              viewBox="0 0 24 24"
              width="14"
              height="14"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
            >
              <path d="M18 6L6 18M6 6l12 12" />
            </svg>
          </ToolBtn>
        </div>
      )}

      {/* Input pill */}
      <div className="relative flex flex-col bg-bg-surface border border-border rounded-[1.1rem] transition-all input-glow shadow-sm">
        {/* Slash command popup */}
        {showSlashMenu && (
          <div
            role="menu"
            className="absolute bottom-full left-0 right-0 mb-2 bg-bg-surface border border-border rounded-[0.8rem] shadow-lg p-1 z-30 max-h-[240px] overflow-y-auto"
          >
            {slashItems.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                role="menuitem"
                onMouseDown={(e) => {
                  e.preventDefault();
                  runSlashItem(item);
                }}
                onMouseEnter={() => setSlashIndex(idx)}
                className={`w-full flex items-center gap-3 px-3 py-[0.45rem] rounded-[0.5rem] border-none cursor-pointer text-left transition-colors ${
                  idx === activeSlashIdx
                    ? "bg-bg-hover text-txt-heading"
                    : "bg-transparent text-txt-primary hover:bg-bg-hover"
                }`}
              >
                <span className="font-mono text-[0.82rem] text-accent flex-shrink-0">
                  {item.command}
                </span>
                <span className="text-[0.82rem] text-txt-muted truncate flex-1">
                  {item.description}
                </span>
                {item.badge && (
                  <span className="text-[0.68rem] text-txt-dim bg-bg-base border border-border rounded px-[0.4rem] py-[0.1rem] flex-shrink-0">
                    {item.badge}
                  </span>
                )}
              </button>
            ))}
          </div>
        )}

        {/* Textarea */}
        <textarea
          id="chat-input"
          aria-label="Message"
          ref={textareaRef}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setSlashDismissed(false);
            setSlashIndex(0);
          }}
          onKeyDown={handleKeyDown}
          onPaste={handlePaste}
          placeholder="Ask me anything… (type / for commands)"
          rows={1}
          className="w-full bg-transparent border-none text-txt-primary outline-none resize-none px-4 pt-[0.8rem] pb-[0.4rem] text-[0.95rem] leading-[1.55] overflow-y-hidden placeholder:text-txt-dim font-[inherit]"
          style={{ height: "40px", maxHeight: "160px", minHeight: "40px" }}
        />

        {/* Bottom toolbar */}
        <div className="flex items-center gap-[0.15rem] px-[0.55rem] pb-[0.55rem] pt-[0.1rem]">
          {/* Attach */}
          <ToolBtn
            onClick={() => fileInputRef.current?.click()}
            title="Attach file"
          >
            <PaperclipIcon />
          </ToolBtn>
          <input
            ref={fileInputRef}
            type="file"
            accept=".txt,.md,.pdf,.py,.js,.jsx,.ts,.tsx,.mjs,.cjs,.json,.csv,.tsv,.yaml,.yml,.toml,.xml,.html,.htm,.css,.scss,.sql,.sh,.bash,.zsh,.log,.ini,.cfg,.conf,.java,.c,.cc,.cpp,.h,.hpp,.cs,.go,.rs,.rb,.php,.swift,.kt,.r,image/png,image/jpeg,image/gif,image/webp"
            multiple
            className="hidden"
            onChange={handleFileChange}
          />

          {/* Web search / Code interpreter / Image generation / MCP servers */}
          <ToolsMenu
            webSearch={webSearch}
            onToggleWebSearch={onToggleWebSearch}
            codeInterpreter={codeInterpreter}
            onToggleCodeInterpreter={onToggleCodeInterpreter}
            imageGeneration={imageGeneration}
            onToggleImageGeneration={onToggleImageGeneration}
            reasoningEffort={reasoningEffort}
            onSelectReasoningEffort={onSelectReasoningEffort}
            mcpServers={mcpServers}
            enabledMcpServerIds={enabledMcpServerIds}
            onToggleMcpServer={onToggleMcpServer}
            prompts={prompts}
            selectedPromptId={selectedPromptId}
            onSelectPrompt={onSelectPrompt}
          />

          {/* Mic */}
          <ToolBtn
            onClick={() =>
              onToggleRecording((t) =>
                setText((prev) => (prev ? prev + " " + t : t)),
              )
            }
            title="Voice input"
            danger={isRecording}
            active={isRecording}
          >
            <span className={isRecording ? "mic-recording" : ""}>
              <MicIcon />
            </span>
          </ToolBtn>

          {/* Read replies aloud */}
          <ToolBtn
            onClick={onToggleAutoRead}
            title={
              autoRead
                ? "Reading replies aloud (click to turn off)"
                : "Read replies aloud"
            }
            active={autoRead}
          >
            <SpeakerIcon />
          </ToolBtn>

          {/* Spacer */}
          <div className="flex-1" />

          {/* Token ring */}
          {tokenUsage !== null && (
            <div
              className="flex items-center gap-[0.35rem] cursor-default flex-shrink-0 mr-1"
              title={tokenTitle}
            >
              <svg viewBox="0 0 36 36" width="22" height="22">
                <circle
                  cx="18"
                  cy="18"
                  r="15.9"
                  fill="none"
                  stroke="var(--border)"
                  strokeWidth="3.5"
                />
                <circle
                  cx="18"
                  cy="18"
                  r="15.9"
                  fill="none"
                  stroke={arcColor}
                  strokeWidth="3.5"
                  strokeDasharray={`${arc} ${100 - parseFloat(arc)}`}
                  strokeDashoffset="25"
                  strokeLinecap="round"
                  className="token-arc"
                />
              </svg>
              <span className="text-[0.7rem] text-txt-dim whitespace-nowrap tabular-nums">
                {fmt(prompt)} / 1M
              </span>
            </div>
          )}

          {/* Send / Stop */}
          {isStreaming ? (
            <button
              onClick={onStop}
              title="Stop generating (Esc)"
              className="w-[32px] h-[32px] rounded-full bg-bg-muted hover:bg-bg-hover border-none text-txt-muted hover:text-txt-primary flex items-center justify-center cursor-pointer transition-all flex-shrink-0"
            >
              <StopSquareIcon />
            </button>
          ) : (
            <button
              onClick={handleSend}
              disabled={!text.trim()}
              title="Send"
              className="w-[32px] h-[32px] rounded-full bg-gradient-to-br from-accent to-[#5b4af8] hover:from-[#1a5de0] hover:to-[#4a3ae0] disabled:opacity-30 disabled:cursor-not-allowed border-none text-white flex items-center justify-center cursor-pointer transition-all flex-shrink-0 hover:shadow-[0_2px_12px_rgba(47,109,245,0.4)]"
            >
              <ArrowUpIcon />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
