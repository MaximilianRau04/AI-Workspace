import { useState, useEffect, useRef, useCallback } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useApp } from "../context/AppContext";
import { useStream } from "../hooks/useStream";
import { useVoice } from "../hooks/useVoice";
import { getChat, createChat, forkChat, switchChatVersion } from "../api/chats";
import { uploadDoc, deleteDoc } from "../api/docs";
import { getMcpServers } from "../api/mcp";
import { getPrompts } from "../api/prompts";
import Sidebar from "../components/layout/Sidebar";
import Header from "../components/layout/Header";
import ChatArea from "../components/chat/ChatArea";
import InputArea from "../components/chat/InputArea";
import HomeHero from "../components/chat/HomeHero";
import ArtifactPanel from "../components/chat/ArtifactPanel";
import SettingsModal from "../components/settings/SettingsModal";
import DocsModal from "../components/documents/DocsModal";
import type {
  ChatDetail,
  ChatPair,
  TokenUsage,
  StreamError,
  McpServer,
  Prompt,
  ReasoningEffort,
  TextAttachment,
  VersionInfo,
} from "../types";

interface PendingImage {
  name: string;
  dataUrl: string;
}

const MAX_IMAGES = 6;
const ALLOWED_IMAGE_TYPES = [
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
];

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

function loadStoredMcpServerIds(): string[] {
  try {
    const raw = localStorage.getItem("mcpServerIds");
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

const ALLOWED_EXTS = [".txt", ".md", ".pdf"];
const MAX_TEXT_FILES = 5;
const MAX_TEXT_FILE_CHARS = 100_000;
const INLINE_CODE_EXTS = new Set([
  ".py",
  ".js",
  ".jsx",
  ".ts",
  ".tsx",
  ".mjs",
  ".cjs",
  ".json",
  ".csv",
  ".tsv",
  ".yaml",
  ".yml",
  ".toml",
  ".xml",
  ".html",
  ".htm",
  ".css",
  ".scss",
  ".sql",
  ".sh",
  ".bash",
  ".zsh",
  ".log",
  ".ini",
  ".cfg",
  ".conf",
  ".java",
  ".c",
  ".cc",
  ".cpp",
  ".h",
  ".hpp",
  ".cs",
  ".go",
  ".rs",
  ".rb",
  ".php",
  ".swift",
  ".kt",
  ".r",
]);

export default function ChatPage() {
  const { sessionId } = useParams<{ sessionId: string }>();
  const navigate = useNavigate();
  const {
    user,
    currentSessionId,
    setCurrentSessionId,
    refreshSessions,
    sidebarOpen,
  } = useApp();

  // ── UI state ────────────────────────────────────────────────────────────────
  const [pairs, setPairs] = useState<ChatPair[]>([]);
  const [loading, setLoading] = useState(false);
  const [isStreaming, setIsStreaming] = useState(false);
  const [tokenUsage, setTokenUsage] = useState<TokenUsage | null>(null);
  const [pendingFile, setPendingFile] = useState<string | null>(null);
  const [pendingImages, setPendingImages] = useState<PendingImage[]>([]);
  const [pendingTextFiles, setPendingTextFiles] = useState<TextAttachment[]>(
    [],
  );
  const [errorMessages, setErrorMessages] = useState<StreamError[]>([]);
  const [restoredDraft, setRestoredDraft] = useState<{
    text: string;
    key: number;
  } | null>(null);
  const [quotedInsert, setQuotedInsert] = useState<{
    text: string;
    key: number;
  } | null>(null);
  const [versionInfo, setVersionInfo] = useState<Record<string, VersionInfo>>(
    {},
  );
  const [reasoningEffort, setReasoningEffort] =
    useState<ReasoningEffort | null>(() => {
      const saved = localStorage.getItem("reasoningEffort");
      return saved === "off" ||
        saved === "low" ||
        saved === "medium" ||
        saved === "high"
        ? saved
        : null;
    });
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState("model");
  const [docsOpen, setDocsOpen] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [webSearch, setWebSearch] = useState<boolean>(
    () => localStorage.getItem("webSearch") === "true",
  );
  const [codeInterpreter, setCodeInterpreter] = useState<boolean>(
    () => localStorage.getItem("codeInterpreter") === "true",
  );
  const [imageGeneration, setImageGeneration] = useState<boolean>(
    () => localStorage.getItem("imageGeneration") === "true",
  );
  const [mcpServers, setMcpServers] = useState<McpServer[]>([]);
  const [mcpServerIds, setMcpServerIds] = useState<string[]>(
    loadStoredMcpServerIds,
  );
  const [prompts, setPrompts] = useState<Prompt[]>([]);
  const [selectedPromptId, setSelectedPromptId] = useState<string | null>(null);
  // Toggle on the home screen; the chat it creates is remembered by id.
  const [temporaryMode, setTemporaryMode] = useState(false);
  const [temporaryChatId, setTemporaryChatId] = useState<string | null>(null);
  const [activeArtifact, setActiveArtifact] = useState<{
    code: string;
    language: string;
  } | null>(null);

  const pairCounterRef = useRef<number>(0);
  const streamingPairRef = useRef<number | null>(null);
  const dragCounterRef = useRef<number>(0);
  const loadedSessionRef = useRef<string | null>(null);

  const { stream, continueStream, abort } = useStream();
  const {
    speakingId,
    speak,
    startSpeaking,
    feedSpeech,
    stopSpeaking,
    isRecording,
    toggleRecording,
  } = useVoice();
  const [autoRead, setAutoRead] = useState<boolean>(
    () => localStorage.getItem("autoRead") === "true",
  );

  const homeMode = !sessionId; // URL param is immediately available, avoids race with context state
  const isTemporary = homeMode ? temporaryMode : sessionId === temporaryChatId;

  // ── MCP servers ──────────────────────────────────────────────────────────────
  const reloadMcpServers = useCallback(() => {
    getMcpServers().then((data) => {
      const servers = data.servers || [];
      setMcpServers(servers);
      setMcpServerIds((prev) => {
        const next = prev.filter((id) => servers.some((s) => s.id === id));
        if (next.length !== prev.length) {
          localStorage.setItem("mcpServerIds", JSON.stringify(next));
        }
        return next;
      });
    });
  }, []);

  useEffect(() => {
    if (user) reloadMcpServers();
  }, [user, reloadMcpServers]);

  // ── Prompt library ───────────────────────────────────────────────────────────
  const reloadPrompts = useCallback(() => {
    getPrompts().then((data) => setPrompts(data.prompts || []));
  }, []);

  useEffect(() => {
    if (user) reloadPrompts();
  }, [user, reloadPrompts]);

  // ── Load session from URL ───────────────────────────────────────────────────
  useEffect(() => {
    if (!user) return;
    if (sessionId) {
      setCurrentSessionId(sessionId);
      if (sessionId !== loadedSessionRef.current) {
        loadedSessionRef.current = sessionId;
        void loadSession(sessionId);
      }
    } else {
      loadedSessionRef.current = null;
      setCurrentSessionId(null);
      setPairs([]);
      setVersionInfo({});
      pairCounterRef.current = 0;
      setSelectedPromptId(null);
      setActiveArtifact(null);
    }
  }, [sessionId, user]); // eslint-disable-line react-hooks/exhaustive-deps

  function applyChatDetail(data: ChatDetail): void {
    setSelectedPromptId(data.prompt_id ?? null);
    setVersionInfo(data.version_info ?? {});
    const messages = data.messages || [];
    const newPairs: ChatPair[] = [];
    pairCounterRef.current = 0;
    for (let i = 0; i < messages.length; i += 2) {
      const userMsg = messages[i];
      const botMsg = messages[i + 1];
      newPairs.push({
        pairIndex: pairCounterRef.current++,
        userText: userMsg?.parts?.[0] || "",
        attachedFile: null,
        images: userMsg?.images || [],
        attachments: userMsg?.attachments || [],
        botText: botMsg?.parts?.[0] || "",
        botImages: botMsg?.images || [],
        model: botMsg?.model || "",
        isStreaming: false,
        interrupted: false,
        thinkingText: "",
        thinkingStreaming: false,
        thinkingElapsed: 0,
        searchQuery: null,
        codeResults: [],
        sources: botMsg?.sources || [],
      });
    }
    setPairs(newPairs);
  }

  async function loadSession(id: string): Promise<void> {
    setLoading(true);
    stopSpeaking(); // pair indexes restart at 0 in every chat
    setPairs([]);
    setVersionInfo({});
    pairCounterRef.current = 0;
    setActiveArtifact(null);
    try {
      const data = await getChat(id);
      applyChatDetail(data);
    } catch (e) {
      // Deleted, foreign or temporary (gone after a reload) chat: back to home.
      console.error("Load session failed:", e);
      navigate("/", { replace: true });
    } finally {
      setLoading(false);
    }
  }

  // ── Send message ────────────────────────────────────────────────────────────
  const handleSend = useCallback(
    async (
      text: string,
      editingIndex: number | null = null,
      existingImages?: string[],
      existingFile?: string | null,
      existingAttachments?: TextAttachment[],
    ): Promise<void> => {
      if (!text.trim()) return;

      if (streamingPairRef.current !== null) {
        abort();
        stopSpeaking(streamingPairRef.current);
      }

      let chatId = currentSessionId;
      if (!chatId) {
        try {
          const data = await createChat(temporaryMode);
          chatId = data.id;
          if (temporaryMode) setTemporaryChatId(chatId);
          loadedSessionRef.current = chatId; // prevent useEffect from calling loadSession on the empty new chat
          setCurrentSessionId(chatId);
          navigate(`/c/${chatId}`, { replace: true });
        } catch (e) {
          setRestoredDraft({ text, key: Date.now() });
          setErrorMessages([
            {
              type: "error",
              title: "Message could not be sent",
              detail:
                e instanceof Error ? e.message : "Could not start a new chat.",
            },
          ]);
          return;
        }
      }

      const isEdit = editingIndex !== null;
      if (isEdit) {
        setPairs((prev) =>
          prev.filter((p) => p.pairIndex < (editingIndex as number)),
        );
        pairCounterRef.current = editingIndex as number;
      }

      const fileForSend = isEdit ? (existingFile ?? null) : pendingFile;
      if (!isEdit && fileForSend) setPendingFile(null);

      const imagesForSend = isEdit
        ? (existingImages ?? [])
        : pendingImages.map((img) => img.dataUrl);
      if (!isEdit && imagesForSend.length) setPendingImages([]);

      const attachmentsForSend = isEdit
        ? (existingAttachments ?? [])
        : pendingTextFiles;
      if (!isEdit && attachmentsForSend.length) setPendingTextFiles([]);

      const newPairIdx = pairCounterRef.current;
      pairCounterRef.current = newPairIdx + 1;

      const newPair: ChatPair = {
        pairIndex: newPairIdx,
        userText: text,
        attachedFile: fileForSend,
        images: imagesForSend,
        attachments: attachmentsForSend,
        botText: "",
        botImages: [],
        model: "",
        isStreaming: true,
        interrupted: false,
        thinkingText: "",
        thinkingStreaming: false,
        thinkingElapsed: 0,
        searchQuery: null,
        codeResults: [],
        sources: [],
      };
      setPairs((prev) => [
        ...prev.filter((p) => p.pairIndex < newPairIdx),
        newPair,
      ]);
      streamingPairRef.current = newPairIdx;
      if (autoRead) startSpeaking(newPairIdx);

      setIsStreaming(true);
      setErrorMessages([]);

      const thinkingStartRef = { current: 0 };

      await stream(
        chatId,
        text,
        fileForSend,
        imagesForSend,
        isEdit ? editingIndex : null,
        {
          onChunk: (_char, fullText) => {
            feedSpeech(newPairIdx, fullText);
            setPairs((prev) =>
              prev.map((p) =>
                p.pairIndex === newPairIdx ? { ...p, botText: fullText } : p,
              ),
            );
          },
          onThinking: (_chunk) => {
            setPairs((prev) =>
              prev.map((p) => {
                if (p.pairIndex !== newPairIdx) return p;
                if (!p.thinkingText) thinkingStartRef.current = Date.now();
                return {
                  ...p,
                  thinkingText: p.thinkingText + _chunk,
                  thinkingStreaming: true,
                };
              }),
            );
          },
          onSearching: (query) => {
            setPairs((prev) =>
              prev.map((p) =>
                p.pairIndex === newPairIdx ? { ...p, searchQuery: query } : p,
              ),
            );
          },
          onExecuting: (info) => {
            setPairs((prev) =>
              prev.map((p) =>
                p.pairIndex === newPairIdx
                  ? { ...p, searchQuery: `Running ${info.language}…` }
                  : p,
              ),
            );
          },
          onCodeResult: (result) => {
            setPairs((prev) =>
              prev.map((p) =>
                p.pairIndex === newPairIdx
                  ? {
                      ...p,
                      codeResults: [...p.codeResults, result],
                      searchQuery: null,
                    }
                  : p,
              ),
            );
          },
          onImage: (img) => {
            setPairs((prev) =>
              prev.map((p) =>
                p.pairIndex === newPairIdx
                  ? {
                      ...p,
                      botImages: [...p.botImages, img.data_url],
                      searchQuery: null,
                    }
                  : p,
              ),
            );
          },
          onMeta: (meta) => {
            if (!meta.model) return;
            setPairs((prev) =>
              prev.map((p) =>
                p.pairIndex === newPairIdx ? { ...p, model: meta.model } : p,
              ),
            );
          },
          onSources: (sources) => {
            setPairs((prev) =>
              prev.map((p) =>
                p.pairIndex === newPairIdx ? { ...p, sources } : p,
              ),
            );
          },
          onVersions: (versions) => {
            setVersionInfo(versions);
          },
          onDone: (fullText) => {
            feedSpeech(newPairIdx, fullText, true);
            const elapsed = Math.round(
              (Date.now() - (thinkingStartRef.current || Date.now())) / 1000,
            );
            setPairs((prev) =>
              prev.map((p) =>
                p.pairIndex === newPairIdx
                  ? {
                      ...p,
                      botText: fullText,
                      isStreaming: false,
                      thinkingStreaming: false,
                      thinkingElapsed: elapsed,
                    }
                  : p,
              ),
            );
            void refreshSessions();
          },
          onTitle: () => {
            void refreshSessions();
          },
          onUsage: (payload) => {
            setTokenUsage({ prompt: payload.prompt, reply: payload.reply });
          },
          onError: (payload) => {
            stopSpeaking(newPairIdx);
            setPairs((prev) => prev.filter((p) => p.pairIndex !== newPairIdx));
            if (!isEdit) setRestoredDraft({ text, key: Date.now() });
            setErrorMessages((prev) => [...prev, payload]);
          },
        },
        webSearch,
        codeInterpreter,
        mcpServerIds,
        selectedPromptId,
        reasoningEffort,
        imageGeneration,
        attachmentsForSend,
      );

      if (streamingPairRef.current === newPairIdx) {
        setIsStreaming(false);
        streamingPairRef.current = null;
      }
    },
    [
      currentSessionId,
      pendingFile,
      pendingImages,
      pendingTextFiles,
      selectedPromptId,
      reasoningEffort,
      imageGeneration,
      temporaryMode,
      autoRead,
      startSpeaking,
      feedSpeech,
      stopSpeaking,
      stream,
      abort,
      navigate,
      refreshSessions,
      setCurrentSessionId,
    ],
  );

  // ── Retry / Edit ─────────────────────────────────────────────────────────────
  const handleRetry = useCallback(
    (
      pairIndex: number,
      text: string,
      images: string[],
      attachedFile: string | null,
      attachments: TextAttachment[],
    ) => {
      void handleSend(text, pairIndex, images, attachedFile, attachments);
    },
    [handleSend],
  );

  const handleEdit = useCallback(
    (
      pairIndex: number,
      newText: string,
      images: string[],
      attachedFile: string | null,
      attachments: TextAttachment[],
    ) => {
      void handleSend(newText, pairIndex, images, attachedFile, attachments);
    },
    [handleSend],
  );

  const handleContinue = useCallback(
    async (pairIndex: number) => {
      if (!currentSessionId || streamingPairRef.current !== null) return;
      const target = pairs.find((p) => p.pairIndex === pairIndex);
      if (!target) return;
      const baseText = target.botText;

      streamingPairRef.current = pairIndex;
      setIsStreaming(true);
      setErrorMessages([]);
      setPairs((prev) =>
        prev.map((p) =>
          p.pairIndex === pairIndex
            ? { ...p, isStreaming: true, interrupted: false }
            : p,
        ),
      );
      if (autoRead) {
        startSpeaking(pairIndex);
      }

      await continueStream(
        currentSessionId,
        {
          onChunk: (_char, added) => {
            feedSpeech(pairIndex, added);
            setPairs((prev) =>
              prev.map((p) =>
                p.pairIndex === pairIndex
                  ? { ...p, botText: baseText + added }
                  : p,
              ),
            );
          },
          onImage: (img) => {
            setPairs((prev) =>
              prev.map((p) =>
                p.pairIndex === pairIndex
                  ? { ...p, botImages: [...p.botImages, img.data_url] }
                  : p,
              ),
            );
          },
          onMeta: (meta) => {
            if (!meta.model) return;
            setPairs((prev) =>
              prev.map((p) =>
                p.pairIndex === pairIndex ? { ...p, model: meta.model } : p,
              ),
            );
          },
          onSources: (sources) => {
            setPairs((prev) =>
              prev.map((p) =>
                p.pairIndex === pairIndex ? { ...p, sources } : p,
              ),
            );
          },
          onVersions: (versions) => setVersionInfo(versions),
          onUsage: (payload) =>
            setTokenUsage({ prompt: payload.prompt, reply: payload.reply }),
          onTitle: () => {
            void refreshSessions();
          },
          onDone: (added) => {
            feedSpeech(pairIndex, added, true);
            setPairs((prev) =>
              prev.map((p) =>
                p.pairIndex === pairIndex
                  ? {
                      ...p,
                      botText: baseText + added,
                      isStreaming: false,
                      interrupted: false,
                    }
                  : p,
              ),
            );
            void refreshSessions();
          },
          onError: (payload) => {
            stopSpeaking(pairIndex);
            setPairs((prev) =>
              prev.map((p) =>
                p.pairIndex === pairIndex
                  ? {
                      ...p,
                      isStreaming: false,
                      interrupted: target.interrupted,
                    }
                  : p,
              ),
            );
            setErrorMessages((prev) => [...prev, payload]);
          },
        },
        {
          partialReply: target.interrupted ? baseText : "",
          userMessage: target.interrupted ? target.userText : "",
          images: target.interrupted ? target.images : [],
          textFiles: target.interrupted ? target.attachments : [],
          webSearch,
          codeInterpreter,
          imageGeneration,
          mcpServers: mcpServerIds,
          promptId: selectedPromptId,
          reasoningEffort,
        },
      );

      if (streamingPairRef.current === pairIndex) {
        setIsStreaming(false);
        streamingPairRef.current = null;
      }
    },
    [
      currentSessionId,
      pairs,
      autoRead,
      startSpeaking,
      feedSpeech,
      stopSpeaking,
      continueStream,
      webSearch,
      codeInterpreter,
      imageGeneration,
      mcpServerIds,
      selectedPromptId,
      reasoningEffort,
      refreshSessions,
    ],
  );

  const handleFork = useCallback(
    async (pairIndex: number) => {
      if (!currentSessionId || isTemporary) return;
      try {
        const forked = await forkChat(currentSessionId, pairIndex);
        await refreshSessions();
        navigate(`/c/${forked.id}`);
      } catch (e) {
        setErrorMessages([
          {
            type: "error",
            title: "Could not branch chat",
            detail: e instanceof Error ? e.message : "Unknown error",
          },
        ]);
      }
    },
    [currentSessionId, isTemporary, refreshSessions, navigate],
  );

  const handleSwitchVersion = useCallback(
    async (pairIndex: number, versionIndex: number) => {
      if (!currentSessionId || isStreaming) return;
      try {
        stopSpeaking();
        const detail = await switchChatVersion(
          currentSessionId,
          pairIndex,
          versionIndex,
        );
        applyChatDetail(detail);
      } catch (e) {
        setErrorMessages([
          {
            type: "error",
            title: "Could not switch version",
            detail: e instanceof Error ? e.message : "Unknown error",
          },
        ]);
      }
    },
    [currentSessionId, isStreaming, stopSpeaking],
  );

  const handleQuote = useCallback((quotedText: string) => {
    setQuotedInsert({ text: quotedText, key: Date.now() });
  }, []);

  // ── Stop streaming ────────────────────────────────────────────────────────────
  function handleStop(): void {
    abort();
    if (streamingPairRef.current !== null)
      stopSpeaking(streamingPairRef.current);
    setIsStreaming(false);
    if (streamingPairRef.current !== null) {
      const idx = streamingPairRef.current;
      setPairs((prev) =>
        prev.map((p) =>
          p.pairIndex === idx
            ? {
                ...p,
                isStreaming: false,
                thinkingStreaming: false,
                interrupted: true,
              }
            : p,
        ),
      );
    }
  }

  // ── Keyboard: Esc stops generating, Shift+Esc focuses the input ──────────────
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent): void {
      if (e.key !== "Escape" || e.defaultPrevented || settingsOpen || docsOpen)
        return;
      const input = document.getElementById("chat-input");
      if (e.shiftKey) {
        e.preventDefault();
        input?.focus();
        return;
      }
      // Don't hijack Esc from an inline edit, another input, or an open menu/dialog.
      const target = e.target as HTMLElement | null;
      const inOtherControl =
        target &&
        target !== input &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable ||
          Boolean(target.closest('[role="menu"], [role="dialog"]')));
      if (isStreaming && !inOtherControl) {
        e.preventDefault();
        handleStop();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
    // handleStop only touches setters, refs and the stable abort().
  }, [isStreaming, settingsOpen, docsOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── New chat ──────────────────────────────────────────────────────────────────
  function handleNewChat(): void {
    if (isStreaming) abort();
    stopSpeaking();
    setCurrentSessionId(null);
    setPairs([]);
    setVersionInfo({});
    setErrorMessages([]);
    pairCounterRef.current = 0;
    setSelectedPromptId(null);
    setActiveArtifact(null);
    setTemporaryMode(false);
    navigate("/");
  }

  // ── File attach (documents + images share one button) ──────────────────────────
  async function handleAttachDoc(file: File): Promise<void> {
    await uploadDoc(file);
    setPendingFile(file.name);
  }

  async function handleRemoveFile(): Promise<void> {
    if (pendingFile) {
      await deleteDoc(pendingFile);
    }
    setPendingFile(null);
  }

  async function handleAttachFiles(files: FileList | File[]): Promise<void> {
    const all = Array.from(files);
    const images = all
      .filter((f) => ALLOWED_IMAGE_TYPES.includes(f.type))
      .slice(0, Math.max(0, MAX_IMAGES - pendingImages.length));
    const doc = all.find((f) => {
      const ext = f.name.includes(".")
        ? f.name.slice(f.name.lastIndexOf(".")).toLowerCase()
        : "";
      return ALLOWED_EXTS.includes(ext);
    });
    const codeFiles = all
      .filter((f) => {
        if (ALLOWED_IMAGE_TYPES.includes(f.type)) return false;
        const ext = f.name.includes(".")
          ? f.name.slice(f.name.lastIndexOf(".")).toLowerCase()
          : "";
        return (
          INLINE_CODE_EXTS.has(ext) ||
          (!ALLOWED_EXTS.includes(ext) && f.type.startsWith("text/"))
        );
      })
      .slice(0, Math.max(0, MAX_TEXT_FILES - pendingTextFiles.length));

    if (images.length) {
      const loaded = await Promise.all(
        images.map(async (file) => ({
          name: file.name,
          dataUrl: await readFileAsDataUrl(file),
        })),
      );
      setPendingImages((prev) => [...prev, ...loaded]);
    }
    if (codeFiles.length) {
      const loadedTexts: TextAttachment[] = [];
      for (const file of codeFiles) {
        const content = await file.text();
        if (content.length > MAX_TEXT_FILE_CHARS) {
          setErrorMessages([
            {
              type: "error",
              title: "File too large",
              detail: `${file.name} exceeds the ${MAX_TEXT_FILE_CHARS.toLocaleString("en")}-character limit for direct attachments.`,
            },
          ]);
          continue;
        }
        loadedTexts.push({ name: file.name, content });
      }
      if (loadedTexts.length) {
        setPendingTextFiles((prev) => [...prev, ...loadedTexts]);
      }
    }
    if (doc) await handleAttachDoc(doc);
  }

  function handleRemoveImage(index: number): void {
    setPendingImages((prev) => prev.filter((_, i) => i !== index));
  }

  function handleRemoveTextFile(index: number): void {
    setPendingTextFiles((prev) => prev.filter((_, i) => i !== index));
  }

  // ── Drag & drop ───────────────────────────────────────────────────────────────
  function handleDragEnter(e: React.DragEvent<HTMLDivElement>): void {
    if (!e.dataTransfer.types.includes("Files")) return;
    dragCounterRef.current++;
    setDragOver(true);
  }
  function handleDragLeave(): void {
    dragCounterRef.current--;
    if (dragCounterRef.current <= 0) {
      dragCounterRef.current = 0;
      setDragOver(false);
    }
  }
  function handleDragOver(e: React.DragEvent<HTMLDivElement>): void {
    e.preventDefault();
  }
  async function handleDrop(e: React.DragEvent<HTMLDivElement>): Promise<void> {
    e.preventDefault();
    dragCounterRef.current = 0;
    setDragOver(false);
    if (e.dataTransfer.files?.length)
      await handleAttachFiles(e.dataTransfer.files);
  }

  // ── Settings open ─────────────────────────────────────────────────────────────
  function openSettings(tab = "model"): void {
    setSettingsTab(tab);
    setSettingsOpen(true);
  }

  if (user === undefined) return null;

  return (
    <div
      className="flex h-full overflow-hidden"
      onDragEnter={handleDragEnter}
      onDragLeave={handleDragLeave}
      onDragOver={handleDragOver}
      onDrop={(e) => {
        void handleDrop(e);
      }}
    >
      {/* Sidebar */}
      <Sidebar onOpenSettings={openSettings} onNewChat={handleNewChat} />

      {/* Main content */}
      <div
        className={`flex flex-col flex-1 overflow-hidden min-w-0 main-transition ${sidebarOpen ? "ml-[280px]" : "ml-0"}`}
      >
        <Header
          onOpenSettings={openSettings}
          temporary={
            homeMode
              ? {
                  active: temporaryMode,
                  onToggle: () => setTemporaryMode((t) => !t),
                }
              : isTemporary
                ? { active: true }
                : undefined
          }
        />

        <div
          className={`flex-1 flex flex-col overflow-hidden ${homeMode ? "justify-center" : ""}`}
        >
          {homeMode ? (
            <HomeHero
              temporary={isTemporary}
              onSend={(text) => {
                void handleSend(text);
              }}
            />
          ) : (
            <ChatArea
              pairs={pairs}
              loading={loading}
              onRetry={handleRetry}
              onEdit={handleEdit}
              onContinue={(pairIdx) => {
                void handleContinue(pairIdx);
              }}
              errorMessages={errorMessages}
              onSpeak={speak}
              speakingId={speakingId}
              versionInfo={versionInfo}
              onSwitchVersion={(pairIdx, verIdx) => {
                void handleSwitchVersion(pairIdx, verIdx);
              }}
              onQuote={handleQuote}
              onFork={
                !isTemporary && currentSessionId
                  ? (idx) => {
                      void handleFork(idx);
                    }
                  : undefined
              }
              onPreviewArtifact={(code, language) =>
                setActiveArtifact({ code, language })
              }
            />
          )}

          <InputArea
            onSend={(text) => {
              void handleSend(text);
            }}
            onStop={handleStop}
            restoredDraft={restoredDraft}
            quotedInsert={quotedInsert}
            isStreaming={isStreaming}
            pendingFile={pendingFile}
            onRemoveFile={() => {
              void handleRemoveFile();
            }}
            pendingImages={pendingImages}
            pendingTextFiles={pendingTextFiles}
            onAttachFiles={(files) => {
              void handleAttachFiles(files);
            }}
            onRemoveImage={handleRemoveImage}
            onRemoveTextFile={handleRemoveTextFile}
            isRecording={isRecording}
            autoRead={autoRead}
            onToggleAutoRead={() => {
              const next = !autoRead;
              setAutoRead(next);
              localStorage.setItem("autoRead", String(next));
              if (!next) stopSpeaking();
            }}
            onToggleRecording={(fill) =>
              toggleRecording(
                fill ??
                  (() => {
                    /* noop */
                  }),
              )
            }
            tokenUsage={tokenUsage}
            webSearch={webSearch}
            onToggleWebSearch={() => {
              setWebSearch((prev) => {
                const next = !prev;
                localStorage.setItem("webSearch", String(next));
                return next;
              });
            }}
            codeInterpreter={codeInterpreter}
            onToggleCodeInterpreter={() => {
              setCodeInterpreter((prev) => {
                const next = !prev;
                localStorage.setItem("codeInterpreter", String(next));
                return next;
              });
            }}
            imageGeneration={imageGeneration}
            onToggleImageGeneration={() => {
              setImageGeneration((prev) => {
                const next = !prev;
                localStorage.setItem("imageGeneration", String(next));
                return next;
              });
            }}
            reasoningEffort={reasoningEffort}
            onSelectReasoningEffort={(effort) => {
              setReasoningEffort(effort);
              if (effort) localStorage.setItem("reasoningEffort", effort);
              else localStorage.removeItem("reasoningEffort");
            }}
            mcpServers={mcpServers}
            enabledMcpServerIds={mcpServerIds}
            onToggleMcpServer={(id) => {
              setMcpServerIds((prev) => {
                const next = prev.includes(id)
                  ? prev.filter((x) => x !== id)
                  : [...prev, id];
                localStorage.setItem("mcpServerIds", JSON.stringify(next));
                return next;
              });
            }}
            prompts={prompts}
            selectedPromptId={selectedPromptId}
            onSelectPrompt={setSelectedPromptId}
          />
        </div>
      </div>

      {/* Artifact panel */}
      {activeArtifact && (
        <ArtifactPanel
          code={activeArtifact.code}
          language={activeArtifact.language}
          onClose={() => setActiveArtifact(null)}
        />
      )}

      {/* Drop overlay */}
      {dragOver && (
        <div className="fixed inset-0 bg-accent/10 border-2 border-dashed border-accent rounded-[1rem] z-[200] flex items-center justify-center pointer-events-none m-3">
          <span className="bg-bg-base text-accent text-[1rem] font-semibold px-6 py-3 rounded-[0.75rem] border border-accent">
            Drop document here
          </span>
        </div>
      )}

      {/* Modals */}
      {settingsOpen && (
        <SettingsModal
          initialTab={settingsTab}
          onClose={() => {
            setSettingsOpen(false);
            reloadMcpServers();
            reloadPrompts();
          }}
        />
      )}
      {docsOpen && (
        <DocsModal
          onClose={() => setDocsOpen(false)}
          onFileAttached={(name) => {
            setPendingFile(name);
            setDocsOpen(false);
          }}
        />
      )}
    </div>
  );
}
