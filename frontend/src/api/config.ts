import type { Config, Preset, TtsVoice } from "../types";

export async function getConfig(): Promise<Config> {
  const res = await fetch("/config");
  return res.json() as Promise<Config>;
}

export async function saveSystemPrompt(
  systemPrompt: string,
): Promise<Record<string, unknown>> {
  const res = await fetch("/config", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ system_prompt: systemPrompt }),
  });
  return res.json() as Promise<Record<string, unknown>>;
}

export async function saveModel(entry: {
  provider: string;
  model: string;
  api_key: string;
  base_url: string;
  reasoning: boolean;
  reasoning_effort?: "off" | "low" | "medium" | "high";
  temperature?: number | null;
  top_p?: number | null;
  max_tokens?: number | null;
}): Promise<Record<string, unknown>> {
  const res = await fetch("/config/model", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(entry),
  });
  return res.json() as Promise<Record<string, unknown>>;
}

export async function savePresets(
  presets: Preset[],
): Promise<Record<string, unknown>> {
  const res = await fetch("/config/presets", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ presets }),
  });
  return res.json() as Promise<Record<string, unknown>>;
}

export async function saveVoiceConfig(
  sttBackend: string,
  ttsVoice?: string,
  ttsRate?: string,
): Promise<Record<string, unknown>> {
  const res = await fetch("/config/voice", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      stt_backend: sttBackend,
      tts_voice: ttsVoice,
      tts_rate: ttsRate,
    }),
  });
  return res.json() as Promise<Record<string, unknown>>;
}

export async function getTtsVoices(): Promise<{ voices: TtsVoice[] }> {
  const res = await fetch("/tts-voices");
  return res.json() as Promise<{ voices: TtsVoice[] }>;
}

export async function saveDisplayName(
  displayName: string,
): Promise<Record<string, unknown>> {
  const res = await fetch("/config/display-name", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ display_name: displayName }),
  });
  return res.json() as Promise<Record<string, unknown>>;
}

export async function saveAvatar(
  avatar: string,
): Promise<Record<string, unknown>> {
  const res = await fetch("/config/avatar", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ avatar }),
  });
  return res.json() as Promise<Record<string, unknown>>;
}

export async function deleteAvatar(): Promise<Record<string, unknown>> {
  const res = await fetch("/config/avatar", { method: "DELETE" });
  return res.json() as Promise<Record<string, unknown>>;
}

export async function clearMemory(): Promise<Record<string, unknown>> {
  const res = await fetch("/config/memory", { method: "DELETE" });
  return res.json() as Promise<Record<string, unknown>>;
}

export async function saveProfile(
  profile: string,
): Promise<Record<string, unknown>> {
  const res = await fetch("/config/profile", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ profile }),
  });
  return res.json() as Promise<Record<string, unknown>>;
}

export async function getOllamaModels(
  baseUrl: string,
): Promise<{ models: string[]; error?: string }> {
  const res = await fetch(
    `/config/ollama-models?base_url=${encodeURIComponent(baseUrl)}`,
  );
  return res.json() as Promise<{ models: string[]; error?: string }>;
}
