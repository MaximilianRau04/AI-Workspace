// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { renderMarkdown } from "./markdown";

const g = globalThis as { marked?: { parse: (t: string) => string } };

describe("renderMarkdown", () => {
  afterEach(() => {
    delete g.marked;
  });

  it("strips scripts, event handlers and javascript: links from the HTML", () => {
    g.marked = { parse: (t) => t }; // pass raw HTML through, as marked does
    const html = renderMarkdown(
      '<p>hi</p><img src="x" onerror="alert(1)"><script>alert(2)</script><a href="javascript:alert(3)">x</a>',
    );
    expect(html).toContain("<p>hi</p>");
    expect(html).not.toMatch(/onerror|<script|javascript:/);
  });

  it("escapes the text when marked is not loaded", () => {
    expect(renderMarkdown("<b>x</b>")).toBe("&lt;b&gt;x&lt;/b&gt;");
  });
});
