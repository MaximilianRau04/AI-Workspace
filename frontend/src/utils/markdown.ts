import DOMPurify from "dompurify";
import { isArtifactLanguage } from "./artifact";

function escapeHtml(text: string): string {
  const div = document.createElement("div");
  div.textContent = text;
  return div.innerHTML;
}

/**
 * Render markdown to sanitized HTML using marked (loaded from CDN).
 * Model output can carry raw HTML (e.g. injected through a web page or a
 * document), so scripts, event handlers and javascript: links are stripped.
 */
export function renderMarkdown(text: string): string {
  if (typeof marked === "undefined") return escapeHtml(text);
  try {
    return DOMPurify.sanitize(marked.parse(text));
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
