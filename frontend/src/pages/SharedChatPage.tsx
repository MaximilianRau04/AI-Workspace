import { useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { getSharedChat } from "../api/chats";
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
  const [chat, setChat] = useState<SharedChat | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    getSharedChat(token)
      .then((data) => {
        setChat(data);
        document.title = data.title || "Shared chat";
      })
      .catch(() => setFailed(true));
  }, [token]);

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
            <header className="border-b border-border pb-4">
              <h1 className="text-[1.5rem] font-bold text-txt-heading tracking-[-0.02em]">
                {chat.title || "Shared chat"}
              </h1>
              <p className="text-[0.8rem] text-txt-dim mt-1">
                Shared chat · read-only
              </p>
            </header>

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
                <Markdown key={i} text={m.content} />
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
