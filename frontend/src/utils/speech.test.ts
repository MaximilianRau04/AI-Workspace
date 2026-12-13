import { describe, expect, it } from "vitest";
import { splitForSpeech } from "./speech";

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
