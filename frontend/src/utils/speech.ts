// The first chunk is kept short so audio starts quickly; later chunks are
// larger because they are fetched while the previous one is still playing.
export const FIRST_CHUNK_MIN = 40;
export const CHUNK_MIN = 250;

/** Splits text at sentence ends and line breaks into chunks for sequential TTS. */
export function splitForSpeech(
  text: string,
  firstMin = FIRST_CHUNK_MIN,
): string[] {
  const sentences = text
    .split(/(?<=[.!?…:;])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const chunks: string[] = [];
  let current = "";
  for (const sentence of sentences) {
    current = current ? `${current} ${sentence}` : sentence;
    if (current.length >= (chunks.length ? CHUNK_MIN : firstMin)) {
      chunks.push(current);
      current = "";
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

// A closed code block, or an unclosed one running to the end of the text.
const CODE_BLOCK = /```[\s\S]*?(?:```|$)/g;
const SENTENCE_END = /[.!?…:;](?=\s)|\n/g;

/**
 * Takes the speakable part of a reply that may still be streaming: up to the
 * last finished sentence (everything when `final`), without code blocks.
 * `consumed` is how many characters of `text` the chunks cover.
 */
export function takeSpeech(
  text: string,
  final: boolean,
  minLength: number,
): { chunks: string[]; consumed: number } {
  // Same length as the original, so positions in it stay valid.
  const masked = text.replace(CODE_BLOCK, (block) => " ".repeat(block.length));
  let end = text.length;
  if (!final) {
    end = 0;
    for (const m of masked.matchAll(SENTENCE_END)) end = m.index + 1;
  }
  const speakable = masked.slice(0, end);
  if (!final && speakable.trim().length < minLength) {
    return { chunks: [], consumed: 0 };
  }
  return {
    chunks: splitForSpeech(speakable, Math.max(minLength, FIRST_CHUNK_MIN)),
    consumed: end,
  };
}
