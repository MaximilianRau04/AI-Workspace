import { describe, expect, it } from "vitest";
import { splitForSpeech, takeSpeech } from "./speech";

describe("splitForSpeech", () => {
  it("returns nothing for blank text", () => {
    expect(splitForSpeech("  \n ")).toEqual([]);
  });

  it("keeps a short text in one chunk", () => {
    expect(splitForSpeech("Hallo. Wie geht's?")).toEqual([
      "Hallo. Wie geht's?",
    ]);
  });

  it("starts with a short chunk and groups the rest into larger ones", () => {
    const sentence = "Das ist ein ganz normaler Satz mit etwas Inhalt.";
    const chunks = splitForSpeech(Array(12).fill(sentence).join(" "));
    expect(chunks[0]).toBe(sentence);
    expect(chunks.length).toBeGreaterThan(2);
    expect(chunks.length).toBeLessThan(12);
    expect(chunks.join(" ")).toBe(Array(12).fill(sentence).join(" "));
  });

  it("does not split inside numbers", () => {
    const text =
      "Version 3.5 ist da und bringt viele kleine Verbesserungen mit.";
    expect(splitForSpeech(text)).toEqual([text]);
  });

  it("splits at line breaks", () => {
    const heading = "Ein Abschnitt mit einer recht langen Überschrift hier";
    expect(splitForSpeech(`${heading}\n\nText.`)).toEqual([heading, "Text."]);
  });
});

describe("takeSpeech", () => {
  it("waits for the first finished sentence", () => {
    expect(takeSpeech("Hallo, das ist ein Satz ohne Ende", false, 10)).toEqual({
      chunks: [],
      consumed: 0,
    });
  });

  it("takes everything up to the last finished sentence", () => {
    const text = "Erster Satz ist hier. Zweiter kommt gleich und";
    expect(takeSpeech(text, false, 10)).toEqual({
      chunks: ["Erster Satz ist hier."],
      consumed: "Erster Satz ist hier.".length,
    });
  });

  it("waits until enough text is ready", () => {
    expect(takeSpeech("Ja. Und dann", false, 40).consumed).toBe(0);
    expect(takeSpeech("Ja. Und dann", true, 40).chunks).toEqual([
      "Ja. Und dann",
    ]);
  });

  it("leaves out code blocks", () => {
    const text =
      "Hier der Code:\n```py\nprint(1)\n```\nFertig ist das Beispiel.";
    expect(takeSpeech(text, true, 0).chunks).toEqual([
      "Hier der Code: Fertig ist das Beispiel.",
    ]);
  });

  it("does not consume into a code block that is still open", () => {
    const text = "Schau:\n```py\nprint(1).\nx = 2\n";
    expect(takeSpeech(text, false, 1)).toEqual({
      chunks: ["Schau:"],
      consumed: "Schau:\n".length,
    });
    expect(takeSpeech(text, true, 1).chunks).toEqual(["Schau:"]);
  });

  it("respects a larger minLength for later batches instead of splitting at FIRST_CHUNK_MIN", () => {
    const s = "Das ist ein normaler Satz mit ungefähr fünfzig Zeichen.";
    const text = `${s} ${s} ${s} ${s} ${s} `;
    const { chunks } = takeSpeech(text, false, 250);
    expect(chunks).toHaveLength(1);
    expect(chunks[0]).toBe(text.trim());
  });
});
