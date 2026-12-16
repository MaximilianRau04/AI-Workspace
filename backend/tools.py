import json
import os
import urllib.error
import urllib.request

from duckduckgo_search import DDGS

import sandbox

SEARCH_TOOL_NAME = "web_search"
SEARCH_TOOL_DESCRIPTION = (
    "Search the web for current information. Use when the user asks about "
    "recent events, current prices, live data, news, or anything that may "
    "have changed after your training cutoff."
)

FETCH_TOOL_NAME = "fetch_url"
FETCH_TOOL_DESCRIPTION = (
    "Fetch and read the content of a specific URL. Use when the user provides "
    "a link and wants to know what is on that page."
)


def web_search(query: str, max_results: int = 5) -> list[dict]:
    with DDGS() as ddgs:
        results = list(ddgs.text(query, max_results=max_results))
    return [
        {
            "title": r.get("title", ""),
            "url": r.get("href", ""),
            "snippet": r.get("body", ""),
        }
        for r in results
    ]


def format_results(results: list[dict]) -> str:
    if not results:
        return "No results found."
    parts = []
    for i, r in enumerate(results, 1):
        parts.append(f"{i}. {r['title']}\n   URL: {r['url']}\n   {r['snippet']}")
    return "\n\n".join(parts)


def fetch_url(url: str, max_chars: int = 6000) -> str:
    # Use Jina reader to handle JS-rendered pages and extract clean text
    reader_url = f"https://r.jina.ai/{url}"
    req = urllib.request.Request(
        reader_url,
        headers={"User-Agent": "Mozilla/5.0", "Accept": "text/plain"},
    )
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            text = resp.read(300_000).decode("utf-8", errors="replace")
    except urllib.error.HTTPError as e:
        return f"HTTP error {e.code}: {e.reason}"
    except Exception as e:
        return f"Could not fetch URL: {e}"

    if len(text) > max_chars:
        text = text[:max_chars] + "\n\n[content truncated]"
    return text or "No readable content found."


EXECUTE_CODE_TOOL_NAME = "execute_code"
EXECUTE_CODE_TOOL_DESCRIPTION = (
    "Execute code in an isolated Docker container and return stdout/stderr. "
    "Supported languages: python, javascript, typescript, bash, ruby, php, perl, elixir, lua, c, cpp, java, go, rust, csharp. "
    "Java: the public class must be named Main. C#: uses Mono (class-based programs). "
    "Use when asked to run, compute, or test something in code."
)


# The executor may first wait for a free slot, then run the code, then kill a
# timed-out container; the app must wait at least that long for its answer.
EXECUTOR_REQUEST_TIMEOUT = sandbox.QUEUE_TIMEOUT_SECONDS + sandbox.TIMEOUT_SECONDS + 20


def execute_code(code: str, language: str) -> dict:
    executor_url = os.getenv("CODE_EXECUTOR_URL", "").strip()
    if not executor_url:
        return sandbox.run_code(code, language)
    # The app has no Docker socket in this setup; a separate executor service runs the code.
    req = urllib.request.Request(
        executor_url.rstrip("/") + "/run",
        data=json.dumps({"code": code, "language": language}).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {os.getenv('CODE_EXECUTOR_TOKEN', '')}",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=EXECUTOR_REQUEST_TIMEOUT) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except Exception as exc:
        return {"stdout": "", "stderr": f"Code executor unavailable: {exc}", "exit_code": 1}


def format_code_result(result: dict) -> str:
    parts = [f"Exit code: {result['exit_code']}"]
    if result["stdout"]:
        parts.append(f"Stdout:\n{result['stdout'].rstrip()}")
    if result["stderr"]:
        parts.append(f"Stderr:\n{result['stderr'].rstrip()}")
    if not result["stdout"] and not result["stderr"]:
        parts.append("(no output)")
    return "\n\n".join(parts)


IMAGE_GEN_TOOL_NAME = "generate_image"
IMAGE_GEN_TOOL_DESCRIPTION = (
    "Generate an image from a detailed text description. Use when the user asks you "
    "to create, draw, illustrate, or generate a picture."
)
_ALLOWED_IMAGE_SIZES = {"1024x1024", "1536x1024", "1024x1536"}


def _pick_image_key(cfg: dict, provider: str) -> str:
    if cfg.get("provider") == provider and not (provider == "openai" and cfg.get("base_url")):
        if cfg.get("api_key"):
            return str(cfg["api_key"])
    for preset in cfg.get("presets") or []:
        if (
            isinstance(preset, dict)
            and preset.get("provider") == provider
            and preset.get("api_key")
            and not (provider == "openai" and preset.get("base_url"))
        ):
            return str(preset["api_key"])
    env_name = "OPENAI_API_KEY" if provider == "openai" else "GEMINI_API_KEY"
    return os.getenv(env_name, "").strip()


def generate_image(prompt: str, size: str = "1024x1024", cfg: dict | None = None) -> dict:
    """Generate an image via OpenAI Images or Gemini Imagen and return a PNG data URL."""
    import base64

    clean_prompt = (prompt or "").strip()
    if not clean_prompt:
        raise ValueError("Image prompt must not be empty.")
    safe_size = size if size in _ALLOWED_IMAGE_SIZES else "1024x1024"
    cfg = cfg or {}

    openai_key = _pick_image_key(cfg, "openai")
    gemini_key = _pick_image_key(cfg, "gemini")
    prefer_gemini = cfg.get("provider") == "gemini" and bool(gemini_key)

    def _run_openai() -> dict:
        from openai import OpenAI

        client = OpenAI(api_key=openai_key)
        try:
            resp = client.images.generate(
                model="gpt-image-1", prompt=clean_prompt, size=safe_size, n=1
            )
            used_model = "gpt-image-1"
        except Exception:
            dalle_size = (
                "1792x1024"
                if safe_size == "1536x1024"
                else ("1024x1792" if safe_size == "1024x1536" else "1024x1024")
            )
            resp = client.images.generate(
                model="dall-e-3",
                prompt=clean_prompt,
                size=dalle_size,
                response_format="b64_json",
                n=1,
            )
            used_model = "dall-e-3"
        item = resp.data[0]
        b64 = getattr(item, "b64_json", None)
        if not b64 and getattr(item, "url", None):
            with urllib.request.urlopen(item.url, timeout=30) as r:
                b64 = base64.b64encode(r.read(15_000_000)).decode("ascii")
        if not b64:
            raise RuntimeError("OpenAI did not return image data.")
        return {
            "data_url": f"data:image/png;base64,{b64}",
            "prompt": clean_prompt,
            "model": used_model,
        }

    def _run_gemini() -> dict:
        from google import genai
        from google.genai import types

        client = genai.Client(api_key=gemini_key)
        aspect = (
            "16:9" if safe_size == "1536x1024" else ("9:16" if safe_size == "1024x1536" else "1:1")
        )
        resp = client.models.generate_images(
            model="imagen-3.0-generate-002",
            prompt=clean_prompt,
            config=types.GenerateImagesConfig(
                number_of_images=1,
                output_mime_type="image/png",
                aspect_ratio=aspect,
            ),
        )
        images = getattr(resp, "generated_images", None) or []
        if not images or not getattr(images[0], "image", None):
            raise RuntimeError("Gemini did not return image data.")
        raw = images[0].image.image_bytes
        b64 = base64.b64encode(raw).decode("ascii")
        return {
            "data_url": f"data:image/png;base64,{b64}",
            "prompt": clean_prompt,
            "model": "imagen-3.0",
        }

    if prefer_gemini:
        return _run_gemini()
    if openai_key:
        return _run_openai()
    if gemini_key:
        return _run_gemini()
    raise RuntimeError("Image generation requires an OpenAI or Gemini API key.")
