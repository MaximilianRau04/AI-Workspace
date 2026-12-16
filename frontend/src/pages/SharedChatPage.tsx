import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { getMe } from "../api/auth";
import { forkSharedChat, getSharedChat } from "../api/chats";
import { decorateCodeBlocks, renderMarkdown } from "../utils/markdown";
import type { SharedChat } from "../types";

function Markdown({ text }: { text: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    ref.current.innerHTML = renderMarkdown(text);
    decorateCodeBlocks(ref.current);
  }, [text]);
  return (
    <div
      ref={ref}
      className="bot-bubble text-[0.95rem] leading-[1.55] text-txt-primary"
    />
  );
}

/** Public, read-only view of a chat someone shared via link. */
export default function SharedChatPage() {
  const { token = "" } = useParams<{ token: string }>();
  const navigate = useNavigate();
  const [chat, setChat] = useState<SharedChat | null>(null);
  const [failed, setFailed] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [continuing, setContinuing] = useState(false);

  // Shared pages live outside AppProvider, so apply the stored or OS theme here.
  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const stored = localStorage.getItem("theme");
      const isDark =
        !stored || stored === "system" ? mq.matches : stored !== "light";
      document.documentElement.classList.toggle("dark", isDark);
    };
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, []);

  useEffect(() => {
    let cancelled = false;
    getMe()
      .then((me) => {
        if (!cancelled) setSignedIn(Boolean(me));
      })
      .catch(() => {
        /* ignore */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setChat(null);
    setFailed(false);
    getSharedChat(token)
      .then((data) => {
        if (cancelled) return;
        setChat(data);
        document.title = data.title || "Shared chat";
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  async function handleContinue(): Promise<void> {
    if (continuing) return;
    setContinuing(true);
    try {
      const forked = await forkSharedChat(token);
      navigate(`/c/${forked.id}`);
    } catch {
      setContinuing(false);
    }
  }

  return (
    <div className="h-full overflow-y-auto bg-bg-base">
      <div className="max-w-[760px] mx-auto px-6 py-10 flex flex-col gap-6">
        {failed ? (
          <p className="text-txt-muted text-center mt-20">
            This chat doesn't exist or is no longer shared.
          </p>
        ) : !chat ? (
          <p className="text-txt-dim text-center mt-20">Loading…</p>
        ) : (
          <>
            <header className="border-b border-border pb-4 flex items-start justify-between gap-4">
              <div className="min-w-0">
                <h1 className="text-[1.5rem] font-bold text-txt-heading tracking-[-0.02em]">
                  {chat.title || "Shared chat"}
                </h1>
                <p className="text-[0.8rem] text-txt-dim mt-1">
                  Shared chat · read-only
                </p>
              </div>
              {signedIn && (
                <button
                  type="button"
                  disabled={continuing}
                  onClick={() => {
                    void handleContinue();
                  }}
                  className="flex items-center gap-[0.4rem] bg-accent hover:bg-accent-hover disabled:opacity-50 text-white border-none rounded-lg px-3 py-[0.45rem] text-[0.82rem] font-medium cursor-pointer transition-colors flex-shrink-0"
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
                    <circle cx="6" cy="6" r="3" />
                    <circle cx="18" cy="6" r="3" />
                    <circle cx="6" cy="18" r="3" />
                    <path d="M6 9v6" />
                    <path d="M18 9a9 9 0 0 1-9 9" />
                  </svg>
                  {continuing ? "Copying…" : "Continue chat"}
                </button>
              )}
            </header>

            {chat.summary && (
              <div className="bg-bg-surface border border-border rounded-[0.75rem] px-4 py-3 text-[0.85rem] text-txt-muted leading-[1.5]">
                <span className="font-medium text-txt-primary">
                  Summary of earlier messages:{" "}
                </span>
                {chat.summary}
              </div>
            )}

            {chat.messages.map((m, i) =>
              m.role === "user" ? (
                <div key={i} className="flex flex-col items-end gap-2">
                  {m.images.length > 0 && (
                    <div className="flex flex-wrap justify-end gap-2">
                      {m.images.map((src, j) => (
                        <img
                          key={j}
                          src={src}
                          alt=""
                          className="max-h-[160px] rounded-[0.6rem] border border-border"
                        />
                      ))}
                    </div>
                  )}
                  <div className="max-w-[85%] bg-gradient-to-br from-accent to-[#5b4af8] text-white px-4 py-[0.65rem] rounded-[1.2rem] rounded-br-[0.3rem] text-[0.95rem] leading-[1.55] break-words whitespace-pre-wrap">
                    {m.content}
                  </div>
                </div>
              ) : (
                <div key={i} className="flex flex-col gap-3">
                  {m.content && <Markdown text={m.content} />}
                  {m.images.length > 0 && (
                    <div className="flex flex-wrap gap-3">
                      {m.images.map((src, j) => (
                        <img
                          key={j}
                          src={src}
                          alt={`Generated image ${j + 1}`}
                          className="max-w-[420px] max-h-[420px] rounded-[0.8rem] border border-border object-contain"
                        />
                      ))}
                    </div>
                  )}
                </div>
              ),
            )}

            <footer className="border-t border-border pt-4 text-center">
              <a href="/" className="text-[0.8rem] text-accent hover:underline">
                Open AI Workspace
              </a>
            </footer>
          </>
        )}
      </div>
    </div>
  );
}
