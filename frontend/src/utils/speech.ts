// The first chunk is kept short so audio starts quickly; later chunks are
// larger because they are fetched while the previous one is still playing.
const FIRST_CHUNK_MIN = 40;
const CHUNK_MIN = 250;

/** Splits text at sentence ends and line breaks into chunks for sequential TTS. */
export function splitForSpeech(text: string): string[] {
  const sentences = text
    .split(/(?<=[.!?…:;])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const chunks: string[] = [];
  let current = "";
  for (const sentence of sentences) {
    current = current ? `${current} ${sentence}` : sentence;
    if (current.length >= (chunks.length ? CHUNK_MIN : FIRST_CHUNK_MIN)) {
      chunks.push(current);
      current = "";
    }
  }
  if (current) chunks.push(current);
  return chunks;
}
