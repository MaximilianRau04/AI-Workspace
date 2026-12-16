A self-hosted AI workspace supporting multiple LLM providers (Gemini, OpenAI, Anthropic, Ollama) with streaming responses, an agentic ReAct loop for autonomous tool use, reasoning/thinking blocks, voice input & output, document upload, code interpreter, and per-user chat history.

![AI Workspace chat view](docs/screenshots/chat.webp)

## Running with Docker (recommended)

**Requirements:** Docker + Docker Compose

**1. Clone the repository**

```bash
git clone https://github.com/MaximilianRau04/AI-Workspace.git
cd AI-Workspace
```

**2. Create a `.env` file** in the project root

```env
SECRET_KEY=your_random_secret_key_here

# Add the key for whichever provider(s) you want to use:
GEMINI_API_KEY=your_gemini_api_key_here
OPENAI_API_KEY=your_openai_api_key_here
ANTHROPIC_API_KEY=your_anthropic_api_key_here

# Shared secret between the app and the code executor service (required for Docker)
CODE_EXECUTOR_TOKEN=another_random_secret_here

# Optional: behind a reverse proxy, trust its X-Forwarded-For header
# FORWARDED_ALLOW_IPS=172.18.0.0/16
# Optional: serve the session cookie over HTTPS only
# SESSION_COOKIE_SECURE=true
# Optional: run sandbox containers under gVisor (must be installed on the host)
# SANDBOX_RUNTIME=runsc
# Optional: max. concurrent code interpreter runs (default 4)
# SANDBOX_MAX_CONCURRENT=4
```

Generate a secure `SECRET_KEY` and `CODE_EXECUTOR_TOKEN` (run once for each):

```bash
python3 -c "import secrets; print(secrets.token_hex(32))"
```

**3. Create empty data files** (first run only)

```bash
touch chatbot.db model_config.json mcp_servers.json system_prompt.txt
```

Docker bind-mounts these as files into the container (see `docker-compose.yml`). If a mounted file doesn't exist on the host yet, Docker creates a *directory* at that path instead, which breaks the app on startup — pre-creating them as empty files avoids that.

**4. Start**

```bash
docker compose up --build
```

Open `http://localhost:5000`. Data (database, config, uploads) is stored in the project root and persists across container restarts.

> **Note:** The code interpreter runs user code in isolated Docker containers with no network access. Docker must be running on the host for this feature to work. With Docker Compose, a separate `executor` service (`Dockerfile.executor`) is the only container with access to the Docker socket; the app talks to it over an internal network and only sends `{code, language}`. Without Docker (`CODE_EXECUTOR_URL` unset), the backend starts the sandbox containers itself.

---

## Running without Docker

**Requirements:** Python 3.10+, Node.js 18+

**1. Clone the repository**

```bash
git clone https://github.com/MaximilianRau04/AI-Workspace.git
cd AI-Workspace
```

**2. Create a virtual environment**

```bash
cd backend
python3 -m venv venv
source venv/bin/activate   # Linux / macOS
venv\Scripts\activate      # Windows
```

**3. Install dependencies**

```bash
pip install -r requirements.txt
cd ../frontend && npm install
```

**4. Create a `.env` file** in the project root (same format as above)

API keys can also be entered directly in the in-app settings instead of the `.env` file.

### Development

Run backend and Vite dev server in two separate terminals:

```bash
# Terminal 1 – API server
cd backend && venv/bin/uvicorn app:app --host 0.0.0.0 --port 5000 --reload

# Terminal 2 – Frontend with HMR
cd frontend && npm run dev
```

Open `http://localhost:5173`. The Vite dev server proxies API calls to port 5000 and provides hot module replacement.

```bash
cd frontend && npm run format   # auto-format source files
```

### Production

```bash
cd frontend && npm run build
cd ../backend && venv/bin/uvicorn app:app --host 0.0.0.0 --port 5000
```

`npm run build` bundles everything into `dist/`. The backend detects `dist/` and serves it automatically. Open `http://localhost:5000`.

## Supported Providers

The active provider and model are configured via the ⚙️ Settings button → **Model** tab. The configuration is saved in `model_config.json` (not tracked by git).

| Provider | Example models | Notes |
|---|---|---|
| **Google Gemini** | `gemini-2.5-flash`, `gemini-2.5-pro` | Default. API key from [Google AI Studio](https://aistudio.google.com/app/apikey). Also used for document RAG embeddings. |
| **OpenAI** | `gpt-4o`, `gpt-4o-mini` | Requires `OPENAI_API_KEY`. |
| **Ollama (local)** | `qwen3:8b`, `llama3.2:3b`, `mistral:7b` | No API key needed. Set provider to *OpenAI / Compatible* and base URL to `http://localhost:11434/v1`. Use "Detect models" to list installed models. |
| **LM Studio / other** | any OpenAI-compatible model | Same as Ollama - set the base URL to the local server's `/v1` endpoint. |
| **Anthropic Claude** | `claude-opus-4-8`, `claude-sonnet-4-6` | Requires `ANTHROPIC_API_KEY`. |

### Using Ollama

1. [Install Ollama](https://ollama.com) and pull a model, e.g. `ollama pull qwen3:8b`
2. Make sure the Ollama service is running before starting a chat:
   ```bash
   ollama serve
   ```
3. In the app: Settings → Model → Provider: *OpenAI / Compatible*
4. Set the base URL to `http://localhost:11434/v1` and click **Detect models** to auto-fill available models
5. Save - no API key or restart required

> **Note:** Every time you start the app with Ollama as the provider, `ollama serve` must be running in the background, otherwise you will get a *Connection error* when sending messages.

## Features

- **Multi-provider LLM & side-by-side compare** - switch between Gemini, OpenAI, Anthropic, or any local model via Ollama/LM Studio without restarting, or open **Compare** (`/compare`) in the sidebar to send the same prompt to two saved presets side by side and promote the better reply into a saved chat
- **User accounts** - register & login; each user has their own isolated chat history
- **Streaming responses** with typewriter effect
- **Persistent chat sessions** with sidebar, pinning, folders, archiving, and multi-select bulk actions (archive, move, delete)
- **Auto-summarization** - old messages are summarized automatically to keep context efficient
- **Syntax highlighting & math** - code blocks highlighted via highlight.js, LaTeX equations rendered via KaTeX, and live artifact previews for HTML, SVG, React (JSX/TSX), and Mermaid diagrams
- **Reasoning effort & generation parameters** - configurable reasoning level (`off` / `low` / `medium` / `high`) globally in Settings or per message via the ➕ tools menu / `/think-*` slash commands, plus optional `temperature`, `top_p`, and `max_tokens` per model preset
- **Reply versions, continue, model badges, branching & quote-to-reply** - regenerate or edit messages while keeping previous versions (`‹ 1 / 2 ›`), continue interrupted or finished replies seamlessly, see which model produced each reply, branch from any reply into a new chat, or highlight text in a reply to quote it into the input
- **Persistent citations** - web search links, RAG document passages, and tool calls stay attached as an expandable sources bar under each reply
- **Agentic ReAct loop** - the model autonomously decides when and how often to call tools; it can chain multiple tool calls in a single turn (e.g. search → read page → run code → answer) up to a configurable step limit (`MAX_AGENT_STEPS`)
- **Web search** - enable via the ➕ tools menu; the agent searches via DuckDuckGo and fetches URLs as needed - you control access, the model decides usage
- **Code interpreter** - enable via the ➕ tools menu; the agent can write and execute code in isolated Docker containers (no network, memory/CPU limits); supported languages: Python, JavaScript, TypeScript (Deno), Bash, Ruby, PHP, Perl, Elixir, Lua, C, C++, Java, Go, Rust, C# (Mono) - Java class must be named `Main`
- **Image generation** - enable via the ➕ tools menu (or `/image`); the agent can generate images via OpenAI Images (`gpt-image-1` / `dall-e-3`) or Gemini Imagen and display them inline with download support
- **MCP servers** - enable individual connected servers via the ➕ tools menu; connect any [MCP](https://modelcontextprotocol.io) server (folder access, GitHub, email, calendar, …) as tools for the agent over stdio, HTTP, or SSE, with built-in OAuth sign-in for remote servers that need it, see [MCP Servers](#mcp-servers) below
- **Voice input** - microphone button (Chrome / Edge only)
- **Voice output** - play button under each reply, or the speaker button next to the mic to read replies aloud while they are generated; playback starts after the first sentence (powered by [edge-tts](https://github.com/rany2/edge-tts))
- **Temporary chats** - toggle in the header on the start screen; not saved, not titled, and they neither use nor update the user's memory
- **Import, export & share** - import AI Workspace JSON exports or ChatGPT `conversations.json` from the sidebar header; from a chat's ⋮ menu, download as Markdown or JSON, or create a public read-only link (`/s/<token>`) that signed-in users can copy and continue
- **Full-text search & slash commands** - `Ctrl/⌘+K` searches chat titles and message contents with snippets; type `/` in the input to quickly pick saved prompts or toggle tools
- **Keyboard shortcuts** - `Ctrl/⌘+K` search, `Ctrl/⌘+Shift+O` new chat, `Esc` stop generating, `Shift+Esc` focus the input, `Ctrl/⌘+/` show all shortcuts
- **Document RAG & direct code/data attachments** - upload `.txt`, `.md`, or `.pdf` files for automatic RAG retrieval (requires Gemini API key for embeddings), or attach up to 5 code/data files (`.py`, `.ts`, `.js`, `.json`, `.csv`, `.yaml`, `.sql`, `.log`, …) directly into the message context via 📎 or drag & drop
- **Image input** - attach up to 6 images (PNG/JPEG/GIF/WebP) per message via the 📎 button, drag & drop, or pasting from the clipboard (`Ctrl/⌘+V`); sent to the model's native vision API (Gemini, OpenAI, Anthropic) and kept in the conversation history for follow-up questions
- **Configurable system prompt** - via the ⚙️ settings button
- **Token usage indicator** - ring graph next to the input bar (Gemini only)
- **Light / dark theme** toggle

## Project Structure

```
ChatBot/
├── backend/
│   ├── app.py              # FastAPI app: setup & router registration
│   ├── auth_store.py       # User storage (SQLite, password hashing)
│   ├── db.py               # SQLite connection & schema initialization
│   ├── history.py          # Per-user session persistence & summarization
│   ├── llm.py              # Provider abstraction (Gemini / OpenAI / Anthropic)
│   ├── rag.py              # Document indexing & retrieval (Gemini embeddings)
│   ├── state.py            # Per-user in-memory chat state
│   ├── mcp_store.py        # MCP server config storage (mcp_servers.json)
│   ├── mcp_manager.py      # MCP client: background event loop, connects to configured servers
│   ├── utils.py            # Shared helpers (login_required dependency)
│   ├── requirements.txt    # Python dependencies
│   ├── venv/               # Virtual environment (not tracked by git)
│   └── routes/
│       ├── auth.py         # /login  /register  /logout  /me
│       ├── chat.py         # /chat (streaming SSE)
│       ├── config.py       # /config  /config/model  /config/ollama-models
│       ├── docs.py         # /docs  /docs/upload  /docs/delete
│       ├── mcp.py          # /mcp/servers - add/edit/delete/list MCP servers; OAuth authorize + callback
│       ├── sessions.py     # /sessions  /sessions/new  /sessions/<id>
│       └── voice.py        # /tts  /stt
├── frontend/
│   ├── index.html          # HTML entry point (React root)
│   ├── vite.config.js      # Vite config (React plugin, dev proxy, build output)
│   ├── tailwind.config.js  # Tailwind theme tokens (colors, dark mode)
│   ├── tsconfig.json       # TypeScript config
│   ├── postcss.config.js
│   ├── package.json
│   └── src/
│       ├── main.tsx        # React entry point
│       ├── App.tsx         # Router setup
│       ├── index.css       # Global styles & Tailwind directives
│       ├── types.ts        # Shared TypeScript interfaces
│       ├── globals.d.ts    # Type declarations for CDN globals (marked, hljs)
│       ├── api/            # Typed fetch wrappers (auth, chats, config, docs, voice)
│       ├── context/        # AppContext - auth, sessions, config, theme
│       ├── hooks/          # useStream (SSE), useVoice (mic + TTS)
│       ├── pages/          # ChatPage, LoginPage
│       ├── components/
│       │   ├── chat/       # ChatArea, MessagePair, InputArea, HomeHero
│       │   ├── layout/     # Header (model switcher), Sidebar
│       │   ├── settings/   # SettingsModal
│       │   └── documents/  # DocsModal
│       └── utils/
│           └── markdown.ts # marked + highlight.js rendering helpers
├── dist/                   # Production build output (not tracked by git)
├── docs/                   # Uploaded documents (not tracked by git)
├── chatbot.db              # SQLite database - users & chats (not tracked by git)
├── model_config.json       # Active model/provider config (not tracked by git)
├── rag_index.json          # Document embeddings (not tracked by git)
├── system_prompt.txt       # Editable system prompt
├── .env                    # API keys & secret key (not tracked by git)
└── README.md
```

## Agent Loop

When web search or code interpreter is enabled, the model runs in a **ReAct loop** (Reasoning + Acting):

```
User message
  └─ LLM thinks → calls tool (web_search / fetch_url / execute_code)
       └─ result returned to LLM
            └─ LLM thinks again → calls another tool (optional)
                 └─ ... repeat up to MAX_AGENT_STEPS (default: 10)
                      └─ LLM produces final answer
```

The toggle buttons in the input bar control **which tools the model has access to** - not whether a tool will be called. The model decides autonomously if and when a tool is needed. Example multi-step flows:

- *"What's the current EUR/USD rate and how much is 1500 EUR in USD?"* → web_search → execute_code → answer
- *"Summarize the article at this URL and translate it to German"* → fetch_url → answer
- *"Write a Python script that sorts a list and show me the output"* → execute_code → answer

The intermediate steps (searches, code executions) are streamed to the frontend in real time so you can follow what the agent is doing.

## MCP Servers

<img src="docs/screenshots/mcp-settings.webp" alt="MCP server settings" width="420" />

The ⚙️ Settings → **MCP Servers** tab lets you connect any [Model Context Protocol](https://modelcontextprotocol.io) server to give the agent new tools - folder access, GitHub, email, calendar, and anything else with an MCP server. Once connected, each server can be individually enabled per chat via the ➕ tools menu → **MCP servers** submenu - only the tools of the servers you actually check are sent to the model.

Each server picks one of three transports in the Add/Edit form:

- **Local (stdio)** - runs as a local subprocess (via `npx` or `uvx`) and stays connected for the lifetime of the backend process. Requires Node.js/npm (already included in the Docker image) and/or [`uv`](https://github.com/astral-sh/uv) (installed as a Python dependency, provides `uvx`).
- **Remote (HTTP)** - connects to a server exposed over the MCP Streamable HTTP transport (just a URL).
- **Remote (SSE)** - connects over the older Server-Sent Events transport, for servers that haven't moved to Streamable HTTP yet.

**Example: folder access (stdio)** - add a server with:
- Transport: Local (stdio)
- Command: `npx`
- Args: `-y @modelcontextprotocol/server-filesystem /path/to/folder`

Any folder passed as an arg becomes readable/writable by the agent. When running via Docker, make sure that folder is also mounted into the container (see `docker-compose.yml`).

**Example: GitHub (stdio)** - add a server with:
- Transport: Local (stdio)
- Command: `npx`
- Args: `-y @modelcontextprotocol/server-github`
- Env: `GITHUB_PERSONAL_ACCESS_TOKEN=<your token>`

Servers with static secrets (tokens, API keys) should pass them via the **Env** field (stdio) or **Headers** field (remote) rather than baking them into args - they're stored in `mcp_servers.json` (not tracked by git, same as `model_config.json`).

**Remote servers with OAuth** - for remote (HTTP/SSE) servers that require interactive sign-in rather than a static token (e.g. Gmail, Google Calendar), check **Sign in via OAuth** instead of setting a header. The backend then runs the full OAuth 2.1 + PKCE + dynamic client registration flow itself: click **Sign in** next to the server in Settings, complete the consent screen it opens, and the backend exchanges and stores the resulting tokens - refreshed automatically on later reconnects, no manual token entry needed.

## Security

- Passwords are hashed with `werkzeug.security` (scrypt + salt) - never stored in plain text.
- The session cookie is signed with `SECRET_KEY` via Starlette's `SessionMiddleware`. If `SECRET_KEY` is missing, a known placeholder, or shorter than 16 characters, the app logs a warning and uses a random key for that run instead (everyone is logged out on restart). Set `SESSION_COOKIE_SECURE=true` when serving over HTTPS so the cookie is never sent over plain HTTP.
- **Admin role:** the first registered account becomes the admin (on existing installs, the oldest account is promoted automatically). Only admins can change global settings: model/provider and API keys, system prompt, voice defaults, pricing, and MCP servers (stdio servers run arbitrary commands on the host). Regular users never receive API keys or MCP secrets (env, headers, args, OAuth tokens) from the API.
- Login and registration are rate-limited (5 failed logins per username from the same IP and 10 per IP within 15 minutes, 5 new accounts per IP per hour). The per-username limit is scoped to the client IP, so failed attempts from elsewhere cannot lock the real user out. Limits are kept in memory and reset on restart.
- Code interpreter containers run without network, as user `nobody`, with a read-only root filesystem, all capabilities dropped, `no-new-privileges`, and limits on memory, CPU, processes, open files and file size. With Docker Compose, the Docker socket is mounted only into the small `executor` service, which accepts nothing but code and a language (authenticated via `CODE_EXECUTOR_TOKEN`) and builds the hardened `docker run` itself, so a compromised app container cannot start arbitrary containers. The executor still has root-equivalent access to the host; for stronger isolation, install [gVisor](https://gvisor.dev) and set `SANDBOX_RUNTIME=runsc`.
- Each run is limited to 30 seconds; timed-out containers are killed. At most `SANDBOX_MAX_CONCURRENT` runs (default 4) execute at the same time, further requests wait up to 30 seconds for a free slot and are then rejected. The limit applies per process: with Docker Compose that is the single `executor` service. Without the executor (`CODE_EXECUTOR_URL` unset), every uvicorn worker has its own limit, so the effective maximum is workers × `SANDBOX_MAX_CONCURRENT`.
- Behind a reverse proxy, set `FORWARDED_ALLOW_IPS` to the proxy's address so the rate limit sees real client IPs instead of the proxy. Don't set it to `*` while the app port is reachable without the proxy, otherwise clients can fake `X-Forwarded-For` and bypass the rate limit.
- API keys and `SECRET_KEY` live in `.env` and are excluded from version control.
- Model config (including any API key entered via the UI) is stored in `model_config.json`, which is also excluded from version control.
- MCP server config (including any tokens entered in the Env/Headers field, and any OAuth tokens obtained via the Sign in flow) is stored in `mcp_servers.json`, also excluded from version control. MCP servers run as local subprocesses or remote connections with full access to whatever the server implementation exposes - only add servers you trust.
- `chatbot.db` contains user data and chat history - never commit it to version control.
