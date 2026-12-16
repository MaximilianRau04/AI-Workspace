import { useEffect, useRef, useState } from "react";
import MessagePair from "./MessagePair";
import type {
  ChatPair,
  StreamError,
  TextAttachment,
  VersionInfo,
} from "../../types";

function ChatSkeleton() {
  return (
    <div className="w-full max-w-[760px] flex flex-col gap-[1.4rem] py-6 pointer-events-none">
      <div className="flex flex-col items-end gap-[0.45rem]">
        <div className="skeleton-line" style={{ width: "52%" }} />
      </div>
      <div className="flex flex-col items-start gap-[0.45rem]">
        <div className="skeleton-line" style={{ width: "52%" }} />
        <div className="skeleton-line short" style={{ width: "34%" }} />
      </div>
      <div className="flex flex-col items-end gap-[0.45rem]">
        <div className="skeleton-line short" style={{ width: "34%" }} />
      </div>
      <div className="flex flex-col items-start gap-[0.45rem]">
        <div className="skeleton-line" style={{ width: "52%" }} />
        <div className="skeleton-line" style={{ width: "40%" }} />
        <div className="skeleton-line short" style={{ width: "20%" }} />
      </div>
    </div>
  );
}

interface ChatAreaProps {
  pairs: ChatPair[];
  loading: boolean;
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
  errorMessages: StreamError[];
  onSpeak: (id: number, text: string) => void;
  speakingId: number | null;
  versionInfo?: Record<string, VersionInfo>;
  onSwitchVersion?: (pairIndex: number, versionIndex: number) => void;
  onQuote?: (text: string) => void;
  onFork?: (pairIndex: number) => void;
  onPreviewArtifact: (code: string, language: string) => void;
}

export default function ChatArea({
  pairs,
  loading,
  onRetry,
  onEdit,
  onContinue,
  errorMessages,
  onSpeak,
  speakingId,
  versionInfo,
  onSwitchVersion,
  onQuote,
  onFork,
  onPreviewArtifact,
}: ChatAreaProps) {
  const bottomRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const stickToBottomRef = useRef(true);
  const prevPairCountRef = useRef(0);
  const [showScrollDown, setShowScrollDown] = useState(false);

  function handleScroll() {
    const el = containerRef.current;
    if (!el) return;
    const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distFromBottom < 80;
    stickToBottomRef.current = nearBottom;
    setShowScrollDown(!nearBottom);
  }

  function scrollToBottom(smooth = true) {
    stickToBottomRef.current = true;
    setShowScrollDown(false);
    bottomRef.current?.scrollIntoView({ behavior: smooth ? "smooth" : "auto" });
  }

  useEffect(() => {
    const addedPair = pairs.length > prevPairCountRef.current;
    prevPairCountRef.current = pairs.length;

    if (addedPair) {
      stickToBottomRef.current = true;
      setShowScrollDown(false);
    }

    if (stickToBottomRef.current && containerRef.current) {
      if (addedPair) {
        bottomRef.current?.scrollIntoView({ behavior: "smooth" });
      } else {
        containerRef.current.scrollTop = containerRef.current.scrollHeight;
      }
    }
  }, [pairs, errorMessages]);

  return (
    <div className="relative flex-1 w-full overflow-hidden flex flex-col">
      <div
        ref={containerRef}
        onScroll={handleScroll}
        className="flex-1 w-full overflow-y-auto px-6 pt-6 pb-3 flex flex-col items-center gap-4"
      >
        {loading ? (
          <ChatSkeleton />
        ) : (
          <>
            {pairs.map((pair, idx) => (
              <MessagePair
                key={pair.pairIndex}
                pairIndex={pair.pairIndex}
                userText={pair.userText}
                attachedFile={pair.attachedFile}
                images={pair.images}
                attachments={pair.attachments}
                botText={pair.botText}
                botImages={pair.botImages}
                model={pair.model}
                isLast={idx === pairs.length - 1}
                isStreaming={pair.isStreaming}
                interrupted={pair.interrupted}
                thinkingText={pair.thinkingText}
                thinkingStreaming={pair.thinkingStreaming}
                thinkingElapsed={pair.thinkingElapsed}
                searchQuery={pair.searchQuery}
                codeResults={pair.codeResults}
                sources={pair.sources}
                versionInfo={versionInfo?.[String(pair.pairIndex)]}
                onSwitchVersion={onSwitchVersion}
                onQuote={onQuote}
                onRetry={onRetry}
                onEdit={onEdit}
                onContinue={onContinue}
                onSpeak={onSpeak}
                speaking={speakingId === pair.pairIndex}
                onFork={onFork}
                onPreviewArtifact={onPreviewArtifact}
              />
            ))}
            {errorMessages?.map((err, i) => (
              <div
                key={i}
                className="self-center flex items-start gap-3 bg-[#2a1010] border border-[#5a1f1f] text-[#e88] text-[0.875rem] rounded-[0.8rem] px-4 py-3 max-w-[480px]"
              >
                <span className="text-[1.1rem] leading-none mt-[1px] flex-shrink-0">
                  {err.type === "rate_limit"
                    ? "⏳"
                    : err.type === "auth"
                      ? "🔑"
                      : "⚠️"}
                </span>
                <div className="min-w-0">
                  <strong className="text-[#f66] block">{err.title}</strong>
                  <span className="text-[#c77]">{err.detail}</span>
                  {err.retry_after && (
                    <small className="text-[#a55] mt-1 block">
                      Try again in {err.retry_after}s
                    </small>
                  )}
                </div>
              </div>
            ))}
            <div ref={bottomRef} />
          </>
        )}
      </div>

      {showScrollDown && !loading && pairs.length > 0 && (
        <button
          type="button"
          onClick={() => scrollToBottom(true)}
          title="Scroll to bottom"
          aria-label="Scroll to bottom"
          className="absolute bottom-3 left-1/2 -translate-x-1/2 w-8 h-8 rounded-full bg-bg-surface border border-border shadow-md text-txt-muted hover:text-txt-primary hover:bg-bg-hover flex items-center justify-center cursor-pointer transition-all z-10"
        >
          <svg
            viewBox="0 0 24 24"
            width="15"
            height="15"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M12 5v14M5 12l7 7 7-7" />
          </svg>
        </button>
      )}
    </div>
  );
}
