import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useApp } from "../context/AppContext";
import { saveCompareChat, streamCompare } from "../api/chats";
import Sidebar from "../components/layout/Sidebar";
import SettingsModal from "../components/settings/SettingsModal";
import { decorateCodeBlocks, renderMarkdown } from "../utils/markdown";
import type { Preset, StreamError, TokenUsage } from "../types";

interface CompareTurn {
  user: string;
  reply: string;
  thinking: string;
  model: string;
  usage: TokenUsage | null;
  elapsedMs: number | null;
  error: string | null;
  streaming: boolean;
}

function MarkdownBlock({ text }: { text: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    ref.current.innerHTML = renderMarkdown(text);
    decorateCodeBlocks(ref.current);
  }, [text]);
  return (
    <div
      ref={ref}
      className="bot-bubble text-[0.92rem] leading-[1.55] text-txt-primary break-words"
    />
  );
}

async function consumeCompareStream(
  res: Response,
  signal: AbortSignal,
  handlers: {
    onChunk: (chunk: string) => void;
    onThinking: (chunk: string) => void;
    onMeta: (model: string) => void;
    onUsage: (usage: TokenUsage) => void;
    onError: (msg: string) => void;
  },
): Promise<void> {
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as {
      detail?: string;
    } | null;
    handlers.onError(body?.detail || `Server answered with ${res.status}`);
    return;
  }
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let eventType = "message";

  while (!signal.aborted) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      if (line.startsWith("event: ")) {
        eventType = line.slice(7).trim();
        continue;
      }
      if (!line.startsWith("data: ")) continue;
      let payload: unknown;
      try {
        payload = JSON.parse(line.slice(6));
      } catch {
        payload = line.slice(6);
      }
      const ev = eventType;
      eventType = "message";
      if (ev === "thinking") {
        handlers.onThinking(String(payload));
      } else if (ev === "meta") {
        const m = (payload as { model?: string }).model;
        if (m) handlers.onMeta(m);
      } else if (ev === "usage") {
        handlers.onUsage(payload as TokenUsage);
      } else if (ev === "error") {
        const err = payload as StreamError;
        handlers.onError(err.detail || err.title || "Error");
        return;
      } else if (payload === "[DONE]") {
        return;
      } else if (typeof payload === "string") {
        handlers.onChunk(payload);
      }
    }
  }
}

export default function ComparePage() {
  const navigate = useNavigate();
  const { user, config, sidebarOpen, toggleSidebar, refreshSessions } =
    useApp();
  const presets: Preset[] = config?.model?.presets || [];
  const activeModel = config?.model?.model || "Active model";

  const [leftPreset, setLeftPreset] = useState<string>("__active__");
  const [rightPreset, setRightPreset] = useState<string>("__active__");
  const [initializedPresets, setInitializedPresets] = useState(false);

  const [leftTurns, setLeftTurns] = useState<CompareTurn[]>([]);
  const [rightTurns, setRightTurns] = useState<CompareTurn[]>([]);
  const [input, setInput] = useState("");
  const [savingSide, setSavingSide] = useState<"left" | "right" | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState("model");

  const controllersRef = useRef<AbortController[]>([]);

  useEffect(() => {
    if (initializedPresets || !config) return;
    if (presets.length >= 2) {
      setLeftPreset(presets[0].id);
      setRightPreset(presets[1].id);
    } else if (presets.length === 1) {
      setLeftPreset("__active__");
      setRightPreset(presets[0].id);
    }
    setInitializedPresets(true);
  }, [config, presets, initializedPresets]);

  useEffect(() => {
    return () => {
      controllersRef.current.forEach((c) => c.abort());
    };
  }, []);

  const isStreaming =
    leftTurns.some((t) => t.streaming) || rightTurns.some((t) => t.streaming);

  function presetLabel(id: string): string {
    if (id === "__active__") return `${activeModel} (active)`;
    const p = presets.find((x) => x.id === id);
    return p ? `${p.model} (${p.provider})` : id;
  }

  function handleStop() {
    controllersRef.current.forEach((c) => c.abort());
    controllersRef.current = [];
    setLeftTurns((prev) => prev.map((t) => ({ ...t, streaming: false })));
    setRightTurns((prev) => prev.map((t) => ({ ...t, streaming: false })));
  }

  function handleClear() {
    handleStop();
    setLeftTurns([]);
    setRightTurns([]);
  }

  function buildHistory(
    turns: CompareTurn[],
  ): { role: "user" | "assistant"; content: string }[] {
    const out: { role: "user" | "assistant"; content: string }[] = [];
    for (const t of turns) {
      out.push({ role: "user", content: t.user });
      if (t.reply) out.push({ role: "assistant", content: t.reply });
    }
    return out;
  }

  async function handleSend() {
    const prompt = input.trim();
    if (!prompt || isStreaming) return;
    setInput("");

    const leftHist = buildHistory(leftTurns);
    const rightHist = buildHistory(rightTurns);
    const turnIdx = leftTurns.length;

    const blank: CompareTurn = {
      user: prompt,
      reply: "",
      thinking: "",
      model: "",
      usage: null,
      elapsedMs: null,
      error: null,
      streaming: true,
    };
    setLeftTurns((prev) => [...prev, { ...blank }]);
    setRightTurns((prev) => [...prev, { ...blank }]);

    const leftCtrl = new AbortController();
    const rightCtrl = new AbortController();
    controllersRef.current = [leftCtrl, rightCtrl];

    const runSide = async (
      presetId: string,
      history: { role: "user" | "assistant"; content: string }[],
      ctrl: AbortController,
      setter: React.Dispatch<React.SetStateAction<CompareTurn[]>>,
    ) => {
      const started = performance.now();
      const patch = (fn: (t: CompareTurn) => CompareTurn) =>
        setter((prev) => prev.map((t, i) => (i === turnIdx ? fn(t) : t)));
      try {
        const res = await streamCompare(presetId, prompt, history, ctrl.signal);
        await consumeCompareStream(res, ctrl.signal, {
          onChunk: (chunk) => patch((t) => ({ ...t, reply: t.reply + chunk })),
          onThinking: (chunk) =>
            patch((t) => ({ ...t, thinking: t.thinking + chunk })),
          onMeta: (model) => patch((t) => ({ ...t, model })),
          onUsage: (usage) => patch((t) => ({ ...t, usage })),
          onError: (msg) => patch((t) => ({ ...t, error: msg })),
        });
      } catch (e) {
        if (!(e instanceof Error && e.name === "AbortError")) {
          patch((t) => ({
            ...t,
            error: e instanceof Error ? e.message : "Request failed",
          }));
        }
      } finally {
        const elapsedMs = Math.round(performance.now() - started);
        patch((t) => ({ ...t, streaming: false, elapsedMs }));
      }
    };

    await Promise.all([
      runSide(leftPreset, leftHist, leftCtrl, setLeftTurns),
      runSide(rightPreset, rightHist, rightCtrl, setRightTurns),
    ]);
  }

  async function handleSave(side: "left" | "right") {
    const turns = side === "left" ? leftTurns : rightTurns;
    const msgs = buildHistory(turns);
    if (!msgs.length || isStreaming) return;
    const lastModel =
      [...turns].reverse().find((t) => t.model)?.model || activeModel;
    setSavingSide(side);
    try {
      const saved = await saveCompareChat(msgs, lastModel);
      await refreshSessions();
      navigate(`/c/${saved.id}`);
    } catch {
      setSavingSide(null);
    }
  }

  if (user === undefined) return null;

  const renderColumn = (
    side: "left" | "right",
    label: string,
    presetId: string,
    setPresetId: (id: string) => void,
    turns: CompareTurn[],
  ) => {
    const hasReply = turns.some((t) => t.reply.trim().length > 0);
    return (
      <section className="flex flex-col min-h-0 border border-border rounded-[0.9rem] bg-bg-surface/40 overflow-hidden">
        <div className="flex items-center gap-2 px-3 py-2.5 border-b border-border bg-bg-surface flex-shrink-0">
          <span className="text-[0.7rem] font-semibold uppercase tracking-[0.06em] text-txt-dim flex-shrink-0">
            {label}
          </span>
          <select
            value={presetId}
            disabled={isStreaming}
            onChange={(e) => setPresetId(e.target.value)}
            aria-label={`Select ${label}`}
            className="flex-1 min-w-0 bg-bg-base border border-border rounded-lg px-2.5 py-[0.3rem] text-[0.82rem] text-txt-primary outline-none focus:border-accent font-[inherit] cursor-pointer"
          >
            <option value="__active__">{presetLabel("__active__")}</option>
            {presets.map((p) => (
              <option key={p.id} value={p.id}>
                {p.model} ({p.provider})
              </option>
            ))}
          </select>
          {hasReply && (
            <button
              type="button"
              disabled={isStreaming || savingSide !== null}
              onClick={() => {
                void handleSave(side);
              }}
              className="bg-accent/10 hover:bg-accent/20 disabled:opacity-40 border border-accent/30 text-accent rounded-lg px-2.5 py-[0.3rem] text-[0.75rem] font-medium cursor-pointer transition-colors flex-shrink-0"
            >
              {savingSide === side ? "Saving…" : "Use this chat"}
            </button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-5">
          {turns.length === 0 ? (
            <div className="flex-1 flex items-center justify-center text-txt-dim text-[0.85rem] text-center px-4">
              Send a prompt below to compare responses side by side.
            </div>
          ) : (
            turns.map((t, i) => (
              <div key={i} className="flex flex-col gap-2.5">
                <div className="self-end max-w-[90%] bg-gradient-to-br from-accent to-[#5b4af8] text-white px-3.5 py-2 rounded-[1rem] rounded-br-[0.25rem] text-[0.9rem] leading-[1.5] whitespace-pre-wrap break-words">
                  {t.user}
                </div>
                {t.thinking && (
                  <details className="thinking-block">
                    <summary className="thinking-summary">
                      <span className="thinking-dot" />
                      <span className="italic">
                        {t.streaming && !t.reply ? "Thinking…" : "Thought"}
                      </span>
                    </summary>
                    <div className="thinking-body">{t.thinking}</div>
                  </details>
                )}
                {t.error ? (
                  <div className="bg-[#2a1010] border border-[#5a1f1f] text-[#e88] text-[0.84rem] rounded-lg px-3 py-2">
                    {t.error}
                  </div>
                ) : t.reply ? (
                  <MarkdownBlock text={t.reply} />
                ) : t.streaming ? (
                  <span className="thinking-dots text-[0.86rem]">
                    Thinking<span>.</span>
                    <span>.</span>
                    <span>.</span>
                  </span>
                ) : null}
                {!t.streaming && (t.elapsedMs !== null || t.usage) && (
                  <div className="flex items-center gap-2 text-[0.7rem] text-txt-dim tabular-nums">
                    {t.model && <span className="font-mono">{t.model}</span>}
                    {t.elapsedMs !== null && (
                      <span>{(t.elapsedMs / 1000).toFixed(1)}s</span>
                    )}
                    {t.usage && <span>{t.usage.reply} tok</span>}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </section>
    );
  };

  return (
    <div className="flex h-full overflow-hidden">
      <Sidebar
        onOpenSettings={(tab = "model") => {
          setSettingsTab(tab);
          setSettingsOpen(true);
        }}
        onNewChat={() => navigate("/")}
      />

      <div
        className={`flex flex-col flex-1 overflow-hidden min-w-0 main-transition ${sidebarOpen ? "ml-[280px]" : "ml-0"}`}
      >
        <header className="w-full px-6 py-[1.05rem] border-b border-border flex items-center justify-between flex-shrink-0 bg-bg-base/80 backdrop-blur-sm gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              onClick={toggleSidebar}
              title="Toggle sidebar"
              className={`w-[32px] h-[32px] rounded-[0.5rem] flex items-center justify-center border-none cursor-pointer transition-all flex-shrink-0 ${
                sidebarOpen
                  ? "bg-bg-muted text-txt-primary"
                  : "bg-transparent text-txt-dim hover:bg-bg-muted hover:text-txt-primary"
              }`}
            >
              <svg
                viewBox="0 0 18 18"
                width="17"
                height="17"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <rect x="1.5" y="1.5" width="15" height="15" rx="2.5" />
                <path d="M6.5 1.5v15" />
              </svg>
            </button>
            <h1 className="text-[1.05rem] font-semibold text-txt-heading truncate">
              Compare models
            </h1>
            {presets.length < 2 && user?.is_admin && (
              <button
                type="button"
                onClick={() => {
                  setSettingsTab("model");
                  setSettingsOpen(true);
                }}
                className="text-[0.74rem] text-txt-dim hover:text-accent bg-transparent border-none cursor-pointer underline"
              >
                Save presets in Settings to compare different models
              </button>
            )}
          </div>

          {leftTurns.length > 0 && (
            <button
              type="button"
              onClick={handleClear}
              className="bg-bg-surface hover:bg-bg-hover border border-border rounded-lg px-3 py-[0.3rem] text-[0.78rem] text-txt-muted hover:text-txt-primary cursor-pointer transition-colors"
            >
              Clear
            </button>
          )}
        </header>

        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-2 gap-4 p-4">
          {renderColumn(
            "left",
            "Model A",
            leftPreset,
            setLeftPreset,
            leftTurns,
          )}
          {renderColumn(
            "right",
            "Model B",
            rightPreset,
            setRightPreset,
            rightTurns,
          )}
        </div>

        <div className="px-4 pb-4 flex-shrink-0">
          <div className="max-w-[920px] mx-auto flex items-end gap-2 bg-bg-surface border border-border rounded-[1rem] px-3 py-2 input-glow">
            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
              placeholder="Ask both models the same question…"
              rows={1}
              className="flex-1 bg-transparent border-none outline-none resize-none text-[0.94rem] text-txt-primary placeholder:text-txt-dim font-[inherit] leading-[1.5] max-h-[140px] py-1"
            />
            {isStreaming ? (
              <button
                type="button"
                onClick={handleStop}
                title="Stop both"
                className="w-8 h-8 rounded-full bg-bg-muted hover:bg-bg-hover border-none text-txt-primary flex items-center justify-center cursor-pointer flex-shrink-0"
              >
                <svg
                  viewBox="0 0 24 24"
                  width="12"
                  height="12"
                  fill="currentColor"
                >
                  <rect x="4" y="4" width="16" height="16" rx="2" />
                </svg>
              </button>
            ) : (
              <button
                type="button"
                disabled={!input.trim()}
                onClick={() => {
                  void handleSend();
                }}
                title="Send to both"
                className="w-8 h-8 rounded-full bg-gradient-to-br from-accent to-[#5b4af8] disabled:opacity-30 border-none text-white flex items-center justify-center cursor-pointer flex-shrink-0"
              >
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
              </button>
            )}
          </div>
        </div>
      </div>

      {settingsOpen && (
        <SettingsModal
          initialTab={settingsTab}
          onClose={() => setSettingsOpen(false)}
        />
      )}
    </div>
  );
}
