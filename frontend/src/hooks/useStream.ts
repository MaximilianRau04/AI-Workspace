import { useRef, useCallback } from "react";
import { streamContinue, streamMessage } from "../api/chats";
import type {
  CodeResult,
  TokenUsage,
  StreamError,
  TitleEvent,
  SourceItem,
  VersionInfo,
  ReasoningEffort,
  TextAttachment,
} from "../types";

export interface StreamCallbacks {
  onChunk?: (char: string, fullText: string) => void;
  onThinking?: (chunk: string) => void;
  onSearching?: (query: string) => void;
  onExecuting?: (info: { language: string; code: string }) => void;
  onCodeResult?: (result: CodeResult) => void;
  onImage?: (payload: { data_url: string; prompt?: string }) => void;
  onMeta?: (payload: { model?: string; provider?: string }) => void;
  onSources?: (sources: SourceItem[]) => void;
  onVersions?: (versions: Record<string, VersionInfo>) => void;
  onDone?: (fullText: string) => void;
  onTitle?: (id: string, title: string) => void;
  onUsage?: (payload: TokenUsage) => void;
  onError?: (payload: StreamError) => void;
  onFlush?: (text: string, thinking: string) => void;
}

/**
 * useStream — drives SSE streaming for chat messages.
 *
 * Returns { stream, abort }
 *
 * stream(chatId, message, attachedFile, pairIndex, callbacks)
 *   callbacks: {
 *     onChunk(char, fullText)   — raw chunk from server
 *     onThinking(chunk)         — thinking block chunk
 *     onDone(fullText)          — stream complete, passes accumulated text
 *     onTitle(id, title)        — auto-generated title
 *     onUsage(payload)          — token counts
 *     onError(payload)          — error event
 *   }
 */
export function useStream(): {
  stream: (
    chatId: string,
    message: string,
    attachedFile: string | null,
    images: string[],
    pairIndex: number | null,
    callbacks: StreamCallbacks,
    webSearch?: boolean,
    codeInterpreter?: boolean,
    mcpServers?: string[],
    promptId?: string | null,
    reasoningEffort?: ReasoningEffort | null,
    imageGeneration?: boolean,
    textFiles?: TextAttachment[],
  ) => Promise<void>;
  continueStream: (
    chatId: string,
    callbacks: StreamCallbacks,
    options?: {
      partialReply?: string;
      userMessage?: string;
      webSearch?: boolean;
      codeInterpreter?: boolean;
      imageGeneration?: boolean;
      mcpServers?: string[];
      promptId?: string | null;
      reasoningEffort?: ReasoningEffort | null;
    },
  ) => Promise<void>;
  abort: () => void;
} {
  const abortRef = useRef<AbortController | null>(null);
  const accRef = useRef<string>("");
  const thinkRef = useRef<string>("");
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const abort = useCallback(() => {
    if (abortRef.current) abortRef.current.abort();
  }, []);

  const consume = useCallback(
    async (
      openRequest: (signal: AbortSignal) => Promise<Response>,
      callbacks: StreamCallbacks,
    ): Promise<void> => {
      const {
        onChunk,
        onThinking,
        onSearching,
        onExecuting,
        onCodeResult,
        onImage,
        onMeta,
        onSources,
        onVersions,
        onDone,
        onTitle,
        onUsage,
        onError,
        onFlush,
      } = callbacks;

      const controller = new AbortController();
      abortRef.current = controller;
      accRef.current = "";
      thinkRef.current = "";

      if (onFlush) {
        timerRef.current = setInterval(() => {
          onFlush(accRef.current, thinkRef.current);
        }, 50);
      }

      try {
        const res = await openRequest(controller.signal);

        if (!res.ok) {
          const body = (await res.json().catch(() => null)) as {
            detail?: unknown;
          } | null;
          onError?.({
            type: "error",
            title: "Message could not be sent",
            detail:
              typeof body?.detail === "string"
                ? body.detail
                : `The server answered with status ${res.status}.`,
          });
          return;
        }

        const reader = res.body!.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let eventType = "message";
        let stopped = false;

        const charDelay = parseInt(
          localStorage.getItem("streamDelay") ?? "8",
          10,
        );

        while (!stopped) {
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

            if (eventType === "usage") {
              onUsage?.(payload as TokenUsage);
              eventType = "message";
              continue;
            }
            if (eventType === "error") {
              onError?.(payload as StreamError);
              stopped = true;
              eventType = "message";
              break;
            }
            if (eventType === "title") {
              const ev = payload as TitleEvent;
              onTitle?.(ev.id, ev.title);
              eventType = "message";
              continue;
            }
            if (eventType === "thinking") {
              thinkRef.current += payload as string;
              onThinking?.(payload as string);
              eventType = "message";
              continue;
            }
            if (eventType === "searching") {
              onSearching?.(payload as string);
              eventType = "message";
              continue;
            }
            if (eventType === "executing") {
              onExecuting?.(payload as { language: string; code: string });
              eventType = "message";
              continue;
            }
            if (eventType === "code_result") {
              onCodeResult?.(payload as import("../types").CodeResult);
              eventType = "message";
              continue;
            }
            if (eventType === "image") {
              onImage?.(payload as { data_url: string; prompt?: string });
              eventType = "message";
              continue;
            }
            if (eventType === "meta") {
              onMeta?.(payload as { model?: string; provider?: string });
              eventType = "message";
              continue;
            }
            if (eventType === "sources") {
              onSources?.(payload as SourceItem[]);
              eventType = "message";
              continue;
            }
            if (eventType === "versions") {
              onVersions?.(payload as Record<string, VersionInfo>);
              eventType = "message";
              continue;
            }

            eventType = "message";

            if (payload === "[DONE]") {
              onDone?.(accRef.current);
              stopped = true;
              break;
            }

            const chunk = payload as string;

            if (charDelay === 0) {
              accRef.current += chunk;
              onChunk?.(chunk, accRef.current);
            } else {
              for (const char of chunk) {
                if (controller.signal.aborted) {
                  stopped = true;
                  break;
                }
                accRef.current += char;
                onChunk?.(char, accRef.current);
                await new Promise<void>((r) => setTimeout(r, charDelay));
              }
            }
          }
        }
      } catch (e) {
        const err = e as Error;
        if (err.name !== "AbortError") {
          onError?.({
            type: "error",
            title: "Connection error",
            detail: err.message,
          });
        }
      } finally {
        if (timerRef.current) {
          clearInterval(timerRef.current);
          timerRef.current = null;
          onFlush?.(accRef.current, thinkRef.current);
        }
        abortRef.current = null;
      }
    },
    [],
  );

  const stream = useCallback(
    async (
      chatId: string,
      message: string,
      attachedFile: string | null,
      images: string[],
      pairIndex: number | null,
      callbacks: StreamCallbacks,
      webSearch: boolean = false,
      codeInterpreter: boolean = false,
      mcpServers: string[] = [],
      promptId: string | null = null,
      reasoningEffort: ReasoningEffort | null = null,
      imageGeneration: boolean = false,
      textFiles: TextAttachment[] = [],
    ): Promise<void> => {
      await consume(
        (signal) =>
          streamMessage(
            chatId,
            message,
            attachedFile,
            images,
            pairIndex,
            signal,
            webSearch,
            codeInterpreter,
            mcpServers,
            promptId,
            reasoningEffort,
            imageGeneration,
            textFiles,
          ),
        callbacks,
      );
    },
    [consume],
  );

  const continueStream = useCallback(
    async (
      chatId: string,
      callbacks: StreamCallbacks,
      options?: {
        partialReply?: string;
        userMessage?: string;
        webSearch?: boolean;
        codeInterpreter?: boolean;
        imageGeneration?: boolean;
        mcpServers?: string[];
        promptId?: string | null;
        reasoningEffort?: ReasoningEffort | null;
      },
    ): Promise<void> => {
      await consume(
        (signal) => streamContinue(chatId, signal, options),
        callbacks,
      );
    },
    [consume],
  );

  return { stream, continueStream, abort };
}
