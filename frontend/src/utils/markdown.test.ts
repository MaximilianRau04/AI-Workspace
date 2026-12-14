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

  it("renders inline and display LaTeX math with KaTeX while skipping code and currency", () => {
    g.marked = { parse: (t) => t };
    const html = renderMarkdown(
      "Inline $E = mc^2$, display $$x^2 + y^2$$, code `$a+b$` and costs $5 and $10 or $5-$10.",
    );
    expect(html).toContain('class="katex"');
    expect(html).toContain('class="katex-display"');
    expect(html).toContain("`$a+b$`");
    expect(html).toContain("$5 and $10 or $5-$10");
  });

  it("does not allow javascript: links inside LaTeX math", () => {
    g.marked = { parse: (t) => t };
    const html = renderMarkdown("$\\href{javascript:alert(1)}{click}$");
    expect(html).not.toMatch(/<a\b|href=/i);
  });
});
