import type { Session, ChatDetail } from "../types";

export async function getChats(): Promise<{ chats: Session[] }> {
  const res = await fetch("/chats");
  return res.json() as Promise<{ chats: Session[] }>;
}

export async function createChat(temporary = false): Promise<{ id: string }> {
  const res = await fetch("/chats", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ temporary }),
  });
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
  a.click();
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
): Promise<Response> {
  const body: Record<string, unknown> = {
    message,
    attached_file: attachedFile ?? null,
    images,
    web_search: webSearch,
    code_interpreter: codeInterpreter,
    mcp_servers: mcpServers,
    prompt_id: promptId,
  };
  if (pairIndex !== null && pairIndex !== undefined)
    body.pair_index = pairIndex;
  return fetch(`/chats/${chatId}/messages`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
}
