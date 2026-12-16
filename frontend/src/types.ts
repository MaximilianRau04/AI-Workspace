export interface User {
  user_id: string;
  username: string;
  is_admin?: boolean;
}

export type ReasoningEffort = "off" | "low" | "medium" | "high";

export interface SourceItem {
  type: "web" | "doc" | "tool";
  title: string;
  url?: string;
  snippet?: string;
  scope?: "global" | "folder";
  name?: string;
}

export interface VersionInfo {
  index: number;
  total: number;
}

export interface TextAttachment {
  name: string;
  content: string;
}

export interface MessagePart {
  role: "user" | "model";
  parts: string[];
  images?: string[];
  attachments?: TextAttachment[];
  sources?: SourceItem[];
  model?: string;
}

export interface Folder {
  id: string;
  name: string;
  created_at: string;
}

export interface Session {
  id: string;
  title: string;
  updated_at: string;
  pinned: boolean;
  folder_id: string | null;
  shared?: boolean;
  archived?: boolean;
}

export interface ChatSearchResult extends Session {
  snippet: string;
}

export interface SharedChat {
  title: string;
  updated_at: string;
  summary?: string;
  messages: { role: "user" | "assistant"; content: string; images: string[] }[];
}

export interface ChatDetail {
  id: string;
  title: string;
  messages: MessagePart[];
  prompt_id: string | null;
  version_info?: Record<string, VersionInfo>;
}

export interface Prompt {
  id: string;
  name: string;
  content: string;
  created_at: string;
}

export interface ModelConfig {
  provider: string;
  model: string;
  api_key: string;
  base_url: string;
  reasoning: boolean;
  reasoning_effort?: ReasoningEffort;
  temperature?: number | null;
  top_p?: number | null;
  max_tokens?: number | null;
  presets: Preset[];
}

export interface Preset {
  id: string;
  provider: string;
  model: string;
  api_key: string;
  base_url: string;
  reasoning: boolean;
  reasoning_effort?: ReasoningEffort;
  temperature?: number | null;
  top_p?: number | null;
  max_tokens?: number | null;
}

export interface Config {
  system_prompt: string;
  profile: string;
  memory: string;
  display_name: string;
  avatar: string;
  model: ModelConfig;
  stt_backend: string;
  tts_voice: string;
  tts_rate: string;
}

export interface UsageTotals {
  prompt: number;
  reply: number;
  total: number;
}

export interface UsageByModel {
  provider: string;
  model: string;
  prompt: number;
  reply: number;
  total: number;
  requests: number;
  cost_usd: number;
}

export interface UsageSummary {
  today: UsageTotals;
  last_7d: UsageTotals;
  last_30d: UsageTotals;
  all_time: UsageTotals;
  all_time_cost_usd: number;
  by_model: UsageByModel[];
}

export interface PriceRate {
  input: number;
  output: number;
}

export interface TtsVoice {
  short_name: string;
  locale: string;
  locale_name: string;
  gender: string;
}

export interface TokenUsage {
  prompt: number;
  reply: number;
}

export interface StreamError {
  type: string;
  title: string;
  detail: string;
  retry_after?: number;
}

export interface TitleEvent {
  id: string;
  title: string;
}

export interface CodeResult {
  language: string;
  code: string;
  stdout: string;
  stderr: string;
  exit_code: number;
}

export interface McpServerStatus {
  server_id: string;
  name: string;
  connected: boolean;
  tool_count: number;
  tools: { name: string; description: string }[];
  error: string | null;
  needs_authorization: boolean;
  authorization_url: string | null;
}

export type McpTransport = "stdio" | "http" | "sse";
export type McpAuth = "none" | "oauth";

export interface McpServer {
  id: string;
  name: string;
  enabled: boolean;
  transport: McpTransport;
  command: string;
  args: string[];
  env: Record<string, string>;
  url: string;
  headers: Record<string, string>;
  auth: McpAuth;
  status: McpServerStatus | null;
}

export interface ChatPair {
  pairIndex: number;
  userText: string;
  attachedFile: string | null;
  images: string[];
  attachments: TextAttachment[];
  botText: string;
  botImages: string[];
  model?: string;
  isStreaming: boolean;
  interrupted: boolean;
  thinkingText: string;
  thinkingStreaming: boolean;
  thinkingElapsed: number;
  searchQuery: string | null;
  codeResults: CodeResult[];
  sources: SourceItem[];
}
