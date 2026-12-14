import DOMPurify from "dompurify";
import katex from "katex";
import { isArtifactLanguage } from "./artifact";

function escapeHtml(text: string): string {
  const div = document.createElement("div");
  div.textContent = text;
  return div.innerHTML;
}

const CODE_MASK = /```[\s\S]*?(?:```|$)|`[^`\n]+`/g;
const DISPLAY_DOLLAR = /(?<!\\)\$\$([\s\S]+?)(?<!\\)\$\$/g;
const DISPLAY_BRACKET = /\\\[([\s\S]+?)\\\]/g;
const INLINE_PAREN = /\\\(([^\n]+?)\\\)/g;
const INLINE_DOLLAR = /(?<!\\)\$(?!\s)((?:\\.|[^$\\\n])+?)(?<!\s)\$(?!\d)/g;

/**
 * Extracts LaTeX math outside code blocks/inline code into safe placeholders,
 * renders each expression with KaTeX (trust: false), and returns a restore fn
 * to re-insert the rendered math after marked + DOMPurify.
 */
function extractMath(text: string): {
  masked: string;
  restore: (html: string) => string;
} {
  const nonce = Math.random().toString(36).slice(2, 10);
  const codeSlots: string[] = [];
  const mathSlots: string[] = [];

  // 1. Protect fenced & inline code so `$` inside code is never parsed as math.
  let out = text.replace(CODE_MASK, (match) => {
    const idx = codeSlots.push(match) - 1;
    return `CODEPH${nonce}X${idx}END`;
  });

  const replaceMath = (pattern: RegExp, displayMode: boolean) => {
    out = out.replace(pattern, (_match, expr: string) => {
      const rendered = katex.renderToString(expr.trim(), {
        displayMode,
        throwOnError: false,
        trust: false,
        strict: false,
      });
      const idx = mathSlots.push(rendered) - 1;
      return `MATHPH${nonce}X${idx}END`;
    });
  };

  // 2. Render display math first, then inline math.
  replaceMath(DISPLAY_DOLLAR, true);
  replaceMath(DISPLAY_BRACKET, true);
  replaceMath(INLINE_PAREN, false);
  replaceMath(INLINE_DOLLAR, false);

  // 3. Put code blocks back so marked renders them normally.
  if (codeSlots.length) {
    out = out.replace(
      new RegExp(`CODEPH${nonce}X(\\d+)END`, "g"),
      (_m, i) => codeSlots[Number(i)],
    );
  }

  return {
    masked: out,
    restore: (html: string) =>
      mathSlots.length
        ? html.replace(
            new RegExp(`MATHPH${nonce}X(\\d+)END`, "g"),
            (_m, i) => mathSlots[Number(i)],
          )
        : html,
  };
}

/**
 * Render markdown (including LaTeX math via KaTeX) to sanitized HTML using
 * marked (loaded from CDN). Model output can carry raw HTML (e.g. injected
 * through a web page or a document), so scripts, event handlers and
 * javascript: links are stripped.
 */
export function renderMarkdown(text: string): string {
  if (typeof marked === "undefined") return escapeHtml(text);
  try {
    const { masked, restore } = extractMath(text);
    return restore(DOMPurify.sanitize(marked.parse(masked)));
  } catch {
    return escapeHtml(text);
  }
}

/**
 * After inserting markdown HTML into the DOM, call this on the container
 * element to add syntax highlighting and copy buttons to code blocks.
 * Pass onPreview to also add a "Preview" button to html/svg/jsx/tsx blocks,
 * which opens that code in the artifact panel.
 */
export function decorateCodeBlocks(
  container: HTMLElement,
  onPreview?: (code: string, language: string) => void,
): void {
  if (!container) return;
  container.querySelectorAll("pre").forEach((pre) => {
    if (pre.parentElement?.classList.contains("code-block-wrap")) return;

    const codeEl = pre.querySelector("code");
    if (codeEl && typeof hljs !== "undefined") {
      hljs.highlightElement(codeEl);
    }

    const wrap = document.createElement("div");
    wrap.className = "code-block-wrap";
    pre.replaceWith(wrap);
    wrap.appendChild(pre);

    const langMatch = codeEl?.className.match(/language-(\w+)/);
    const language = langMatch?.[1].toLowerCase();

    if (onPreview && language && isArtifactLanguage(language)) {
      const previewBtn = document.createElement("button");
      previewBtn.className = "code-copy-btn code-preview-btn";
      previewBtn.title = "Preview";
      previewBtn.textContent = "▶";
      previewBtn.addEventListener("click", () => {
        onPreview(pre.innerText, language);
      });
      wrap.appendChild(previewBtn);
    }

    const btn = document.createElement("button");
    btn.className = "code-copy-btn";
    btn.title = "Copy";
    btn.textContent = "⧉";
    btn.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(pre.innerText);
        const orig = btn.textContent;
        btn.textContent = "✓";
        setTimeout(() => {
          btn.textContent = orig;
        }, 1500);
      } catch {
        /* silent */
      }
    });
    wrap.appendChild(btn);
  });
}
