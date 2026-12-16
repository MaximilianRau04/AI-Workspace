import type {
  Session,
  ChatDetail,
  SharedChat,
  ChatSearchResult,
  ReasoningEffort,
  TextAttachment,
} from "../types";

export async function getChats(
  archived = false,
): Promise<{ chats: Session[] }> {
  const url = archived ? "/chats?archived=true" : "/chats";
  const res = await fetch(url);
  return res.json() as Promise<{ chats: Session[] }>;
}

export async function searchChats(
  query: string,
  signal?: AbortSignal,
): Promise<{ results: ChatSearchResult[] }> {
  const res = await fetch(`/chats/search?q=${encodeURIComponent(query)}`, {
    signal,
  });
  if (!res.ok) throw new Error(`Search failed (${res.status})`);
  return res.json() as Promise<{ results: ChatSearchResult[] }>;
}

export async function createChat(temporary = false): Promise<{ id: string }> {
  const res = await fetch("/chats", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ temporary }),
  });
  if (!res.ok) throw new Error(`Could not create chat (${res.status})`);
  return res.json() as Promise<{ id: string }>;
}

export async function getChat(id: string): Promise<ChatDetail> {
  const res = await fetch(`/chats/${id}`);
  if (!res.ok) throw new Error(`Chat not found (${res.status})`);
  return res.json() as Promise<ChatDetail>;
}

export async function renameChat(
  id: string,
  title: string,
): Promise<Record<string, unknown>> {
  const res = await fetch(`/chats/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title }),
  });
  return res.json() as Promise<Record<string, unknown>>;
}

export async function deleteChat(id: string): Promise<Record<string, unknown>> {
  const res = await fetch(`/chats/${id}`, { method: "DELETE" });
  return res.json() as Promise<Record<string, unknown>>;
}

/** Starts a file download; the server sends it as an attachment. */
export function downloadChatExport(id: string, format: "md" | "json"): void {
  const a = document.createElement("a");
  a.href = `/chats/${id}/export?format=${format}`;
  a.download = "";
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/** Shares a chat (or keeps its existing link) and returns the public URL. */
export async function shareChat(id: string): Promise<string> {
  const res = await fetch(`/chats/${id}/share`, { method: "POST" });
  if (!res.ok) throw new Error(`Sharing failed (${res.status})`);
  const { token } = (await res.json()) as { token: string };
  return `${window.location.origin}/s/${token}`;
}

export async function unshareChat(id: string): Promise<void> {
  const res = await fetch(`/chats/${id}/share`, { method: "DELETE" });
  if (!res.ok) throw new Error(`Unsharing failed (${res.status})`);
}

export async function getSharedChat(token: string): Promise<SharedChat> {
  const res = await fetch(`/shared/${encodeURIComponent(token)}`);
  if (!res.ok) throw new Error(`Shared chat not found (${res.status})`);
  return res.json() as Promise<SharedChat>;
}

export async function forkChat(
  id: string,
  pairIndex?: number,
): Promise<{ id: string; title: string }> {
  const res = await fetch(`/chats/${id}/fork`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(
      pairIndex !== undefined ? { pair_index: pairIndex } : {},
    ),
  });
  if (!res.ok) throw new Error(`Could not branch chat (${res.status})`);
  return res.json() as Promise<{ id: string; title: string }>;
}

export async function forkSharedChat(
  token: string,
): Promise<{ id: string; title: string }> {
  const res = await fetch(`/shared/${encodeURIComponent(token)}/fork`, {
    method: "POST",
  });
  if (!res.ok) throw new Error(`Could not continue chat (${res.status})`);
  return res.json() as Promise<{ id: string; title: string }>;
}

export async function moveChatToFolder(
  id: string,
  folderId: string | null,
): Promise<Record<string, unknown>> {
  const res = await fetch(`/chats/${id}/folder`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ folder_id: folderId }),
  });
  return res.json() as Promise<Record<string, unknown>>;
}

export async function pinChat(
  id: string,
  pinned: boolean,
): Promise<Record<string, unknown>> {
  const res = await fetch(`/chats/${id}/pin`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ pinned }),
  });
  return res.json() as Promise<Record<string, unknown>>;
}

export async function archiveChat(
  id: string,
  archived: boolean,
): Promise<Record<string, unknown>> {
  const res = await fetch(`/chats/${id}/archive`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ archived }),
  });
  if (!res.ok) throw new Error(`Archive failed (${res.status})`);
  return res.json() as Promise<Record<string, unknown>>;
}

export async function bulkChats(
  ids: string[],
  action: "delete" | "archive" | "unarchive" | "move",
  folderId?: string | null,
): Promise<{ ok: boolean; affected: number }> {
  const res = await fetch("/chats/bulk", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ids, action, folder_id: folderId ?? null }),
  });
  if (!res.ok) throw new Error(`Bulk action failed (${res.status})`);
  return res.json() as Promise<{ ok: boolean; affected: number }>;
}

export async function switchChatVersion(
  id: string,
  pairIndex: number,
  versionIndex: number,
): Promise<ChatDetail> {
  const res = await fetch(`/chats/${id}/versions`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      pair_index: pairIndex,
      version_index: versionIndex,
    }),
  });
  if (!res.ok) throw new Error(`Could not switch version (${res.status})`);
  return res.json() as Promise<ChatDetail>;
}

export async function importChats(
  payload: unknown,
): Promise<{ imported: number; ids: string[] }> {
  const res = await fetch("/chats/import", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as {
      detail?: string;
    } | null;
    throw new Error(body?.detail || `Import failed (${res.status})`);
  }
  return res.json() as Promise<{ imported: number; ids: string[] }>;
}

export function streamCompare(
  presetId: string,
  message: string,
  history: { role: "user" | "assistant"; content: string }[],
  signal: AbortSignal,
  reasoningEffort: ReasoningEffort | null = null,
): Promise<Response> {
  const body: Record<string, unknown> = {
    preset_id: presetId,
    message,
    history,
  };
  if (reasoningEffort !== null) body.reasoning_effort = reasoningEffort;
  return fetch("/chats/compare", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
}

export async function saveCompareChat(
  messages: { role: "user" | "assistant"; content: string }[],
  model: string,
  title = "",
): Promise<{ id: string; title: string }> {
  const res = await fetch("/chats/compare/save", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messages, model, title }),
  });
  if (!res.ok) throw new Error(`Could not save chat (${res.status})`);
  return res.json() as Promise<{ id: string; title: string }>;
}

export function streamContinue(
  chatId: string,
  signal: AbortSignal,
  options: {
    partialReply?: string;
    userMessage?: string;
    images?: string[];
    textFiles?: TextAttachment[];
    webSearch?: boolean;
    codeInterpreter?: boolean;
    imageGeneration?: boolean;
    mcpServers?: string[];
    promptId?: string | null;
    reasoningEffort?: ReasoningEffort | null;
  } = {},
): Promise<Response> {
  const body: Record<string, unknown> = {
    partial_reply: options.partialReply ?? "",
    user_message: options.userMessage ?? "",
    images: options.images ?? [],
    text_files: options.textFiles ?? [],
    web_search: options.webSearch ?? false,
    code_interpreter: options.codeInterpreter ?? false,
    image_generation: options.imageGeneration ?? false,
    mcp_servers: options.mcpServers ?? [],
    prompt_id: options.promptId ?? null,
  };
  if (options.reasoningEffort != null)
    body.reasoning_effort = options.reasoningEffort;
  return fetch(`/chats/${chatId}/continue`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
}

export function streamMessage(
  chatId: string,
  message: string,
  attachedFile: string | null,
  images: string[],
  pairIndex: number | null | undefined,
  signal: AbortSignal,
  webSearch: boolean = false,
  codeInterpreter: boolean = false,
  mcpServers: string[] = [],
  promptId: string | null = null,
  reasoningEffort: ReasoningEffort | null = null,
  imageGeneration: boolean = false,
  textFiles: TextAttachment[] = [],
): Promise<Response> {
  const body: Record<string, unknown> = {
    message,
    attached_file: attachedFile ?? null,
    images,
    text_files: textFiles,
    web_search: webSearch,
    code_interpreter: codeInterpreter,
    image_generation: imageGeneration,
    mcp_servers: mcpServers,
    prompt_id: promptId,
  };
  if (reasoningEffort !== null) body.reasoning_effort = reasoningEffort;
  if (pairIndex !== null && pairIndex !== undefined)
    body.pair_index = pairIndex;
  return fetch(`/chats/${chatId}/messages`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
}
