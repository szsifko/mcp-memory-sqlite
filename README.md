# Persistent SQLite Memory for AI Agents

> **Give your AI a long-term memory it actually remembers.** `mcp-memory-sqlite` is a lightweight [Model Context Protocol (MCP)](https://modelcontextprotocol.io) server that gives AI assistants persistent knowledge. It stores structured information in a local SQLite database with full-text search, topic organisation, importance levels, and built-in memory defragmentation — no cloud, no vendor lock-in, no unnecessary dependencies. Works with any MCP-capable assistant: Claude Desktop, Open WebUI, or custom agents.

> **Origin:** Based on [pavex/mcp-memory-sqlite](https://github.com/pavex/mcp-memory-sqlite). This fork adds operations-based targeted edits with `expected` guards, topic moves via `update`, an expanded unit/integration test suite, and assorted robustness fixes.

**Built for every user who ever wished their AI could just... remember.** 🧠

---

# 🧠 mcp-memory-sqlite

**Keywords:** MCP server, persistent memory, AI memory, LLM memory, SQLite MCP, long-term memory, Model Context Protocol, Open WebUI, agent memory

---

## Features

- 💾 **SQLite storage** — structured, queryable, durable, zero-config
- 🔍 **FTS5 full-text search** across content, topic and keywords (`unicode61`, diacritics-aware)
- 🗂️ **Topics, keywords and importance** for selective context loading; `update` can move an entry to another topic (consolidate inconsistently-named topics without touching the DB directly)
- 🔁 **Duplicate detection** on `add` — searches for similar entries in the same topic before inserting
- ✂️ **Targeted text edits** on `update` via `operations` — replace text by find-string or offsets, with an optional `expected` guard enforced on every locator path; failed matches throw instead of silently succeeding
- 🚀 **8 focused tools:** `add`, `update`, `delete`, `get`, `list`, `search`, `topics`, `dreaming`
- 🧹 **`dreaming`** — paginated memory defragmentation with LLM workflow instructions
- 🔒 **Narrowable surface** — hide tools per instance to save tokens, or run a read-only instance without the write tools
- 🏷️ **Self-describing tool names** — `MEMORY_TOOL_PREFIX` names an instance's tools (`valerie_add`), so several instances behind one client stay distinguishable in the prompt instead of being told apart by the order the client happened to load them
- ⚡ **Bootstrap strategy** — `_bootstrap` record gives the agent identity + memory map in a single call
- 📊 **`stats.js`** — standalone CLI dashboard showing topic distribution, importance and health indicators
- 📐 **`schema:size`** — reports what each tool definition costs per request
- 🔐 **Clean DB shutdown** — `repo.close()` is called on `SIGINT`, `SIGTERM` and `exit`, releasing WAL locks before any cleanup
- 📦 **Self-contained build** — `dist/` contains everything including the native SQLite binary
- ⚡ **Lightweight** — built on the official MCP SDK with minimal dependencies
- 🔒 **Clean DB on disk** — WAL checkpoint after every operation, safe for backups
- 🪟 **Cross-platform** — Linux, macOS and Windows

---

## Tools

| Tool | Description |
|---|---|
| `list` | List entries sorted by importance + recency. **Start here** — call `list(topic="_bootstrap", limit=1)` at session start. |
| `add` | Add a new memory entry with topic, keywords and importance. Checks for duplicates first. |
| `update` | Partially update an existing entry by ID — only the fields you provide change (`content`, `keywords`, `importance`, and optionally `topic` to move/rename an entry's topic). Supports targeted text edits via `operations` (find-based or offset-based, with optional `expected` guard on all paths). Failed matches throw instead of silently succeeding. |
| `delete` | Delete entry by ID. |
| `get` | Fetch a single entry by ID. |
| `search` | FTS5 full-text search across content, topic and keywords. |
| `topics` | List all distinct topics — fallback if `_bootstrap` does not exist yet. Not advertised by default. |
| `dreaming` | Paginated memory defragmentation — retrieve batches and reorganize with the LLM. Not advertised by default. |

### Targeted edits with `update` operations

Instead of replacing the whole `content`, you can pass `operations` for surgical edits:

```json
{
  "tool": "update",
  "arguments": {
    "id": 42,
    "operations": [
      { "find": "old value", "content": "new value" }
    ]
  }
}
```

Options per operation:

- **Find-based:** `find` (+ optional `occurrence` — 0-based index of which match to replace, or `replace_all: true`), plus optional `expected` string as a guard: the edit is rejected unless `expected` occurs somewhere in the current content
- **Offset-based:** `start` + `end` (0-indexed character range), with optional `expected` string as a guard: the edit is rejected unless the characters in `[start, end)` equal `expected` exactly
- Any mismatch (find text missing, invalid range, `expected` mismatch on either path) **throws** — a failed operation never reports success, and the content stays untouched
- The response includes `changed` and `content_length`; `content` and `operations` are mutually exclusive

### Moving entries between topics

Setting `topic` on `update` moves the entry — useful to consolidate case-variant topics (e.g. merging `haushalt` into `Haushalt`) through the API instead of direct SQL. The FTS sync triggers update the search index automatically:

```json
{
  "tool": "update",
  "arguments": { "id": 41, "topic": "Haushalt" }
}
```

---

## Requirements

- **Node.js 18+**
- **OS:** Linux / macOS / Windows

---

## Install & Build

Clone the repository and run the build script. It installs dependencies, bundles everything into `dist/` and runs all tests (unit + integration):

```bash
# Linux / macOS
chmod +x build.sh
./build.sh

# Windows
.\build.cmd
```

The result is a **self-contained `dist/` folder** — copy it anywhere you need. The native SQLite binary (`better_sqlite3.node`) is included alongside the bundled server.

---

## Usage

Run the server directly with Node.js. The first argument controls where the database file is stored:

```bash
# Default: .var/memory.db  (relative to the dist/ folder)
node dist/mcp.js

# Named prefix: .var/work.db
node dist/mcp.js work

# Direct path — any path containing / or \ is treated as absolute or relative path
node dist/mcp.js /data/myproject.db
node dist/mcp.js C:\notes.db
```

> **Note:** In direct-path mode the target directory must already exist.

### Naming and narrowing the tool surface

Three variables control what a given instance exposes and what its tools are called. All are per instance, like the database path.

**`MEMORY_HIDDEN_TOOLS`** keeps tools out of `tools/list` while leaving them callable over `tools/call`. The schema is never sent, which is what costs tokens; the ability stays.

| Tool | Why it is hidden by default |
|---|---|
| `topics` | Fallback for when `_bootstrap` does not exist yet — `list` and `search` cover the normal case. |
| `dreaming` | Batch defragmentation, run deliberately rather than mid-conversation. |

In native function-calling mode a model can only call tools present in the `tools` array, so a hidden tool cannot be triggered by the model — call it from a client that knows the name, or from an instance that advertises it. Hiding is **not** a security boundary: the tool still answers if something calls it.

**`MEMORY_TOOLS`** is an allowlist and does remove capability. Tools outside it are dropped from the registry, so they are absent from `tools/list` *and* rejected by `tools/call`. Use it when a client must not be able to write — a voice satellite, for instance. When both are set, `MEMORY_TOOLS` wins.

```bash
# Advertise everything (e.g. a dedicated maintenance instance)
MEMORY_HIDDEN_TOOLS="" node dist/mcp.js maintenance

# Hide a different set
MEMORY_HIDDEN_TOOLS="topics,dreaming,delete" node dist/mcp.js work

# Read-only instance: add, update and delete do not exist here at all
MEMORY_TOOLS="list,search,get" node dist/mcp.js readonly
```

**`MEMORY_TOOL_PREFIX`** changes no capabilities — only the names. Set it when several instances run behind the same client, because they all expose `add`, `update`, `delete`, `get`, `list`, `search`: nothing in their schemas says which store a call reaches. Clients that load more than one tend to fall back to numbering them by load order, which is invisible to the model, changes on reconnect, and cannot be explained in a system prompt.

```bash
# This instance's tools become valerie_add, valerie_list, ...
MEMORY_TOOL_PREFIX="valerie_" node dist/mcp.js /data/valerie.db
```

An MCP-to-OpenAPI proxy turns the tool name into a path segment, so the model ends up with a self-describing name such as `valerie_add_post` and the prompt can simply state which pool is which. The prefix is applied **after** `MEMORY_TOOLS` and `MEMORY_HIDDEN_TOOLS` are evaluated, so both lists keep using the plain tool names (`list,search,get`, not `valerie_list,...`). Without the variable nothing changes.

---

## Memory Stats

`stats.js` is a standalone CLI dashboard that reads the database directly — no MCP server required. It uses the **same argument convention** as `mcp.js`.

```bash
# Same DB as the default MCP instance
node dist/stats.js

# Named instance
node dist/stats.js work

# Direct path
node dist/stats.js C:\notes.db
```

**Example output:**

```
=== MEMORY STATS ===  48 records · 9 topics  .var/memory.db
────────────────────────────────────────────────────────────────────────────────
projects          ████████████████████░░░░░░░░░░  12  imp:4.2  today
                  ↳ merkd, php, builder, sqlite
coding            ██████████████████░░░░░░░░░░   9  imp:3.8  yesterday
                  ↳ javascript, nodejs, esbuild
workflow          ████████████░░░░░░░░░░░░░░░░░░   5  imp:4.5  3d ago
────────────────────────────────────────────────────────────────────────────────
⚠  3 records without keywords
✓  No low-importance candidates
────────────────────────────────────────────────────────────────────────────────
```

Color coding: 🟢 avg importance < 3.5 · 🟡 3.5–4.4 · 🔴 ≥ 4.5

---

## Tool Schema Size

Every advertised tool definition is sent with every request, so it is worth knowing what each one costs:

```bash
npm run schema:size
```

The report lists each tool with its character count and a rough token estimate (characters / 3.8), sorted by size, and totals the advertised and hidden definitions separately. Tools suppressed via [`MEMORY_HIDDEN_TOOLS`](#naming-and-narrowing-the-tool-surface) are marked with `·`. `MEMORY_TOOLS` is honoured too, so a narrowed instance only reports what it registers, and `MEMORY_TOOL_PREFIX` is applied, so the names in the report match what the client will see.

---

## MCP Client Config

Add the server to your MCP client's config. The example below is the stdio format used by Claude Desktop's `claude_desktop_config.json`; other clients (e.g. Open WebUI) typically launch the same command via their MCP/tool-server settings or through an MCP-to-OpenAPI proxy. Always use **absolute paths**.

### Single instance

```json
{
  "mcpServers": {
    "memory": {
      "command": "node",
      "args": ["/absolute/path/to/mcp-memory-sqlite/dist/mcp.js"]
    }
  }
}
```

### Multiple isolated instances

Run separate instances with different database files — useful for keeping work and personal memories apart. Give each one its own prefix so they stay distinguishable in the client:

```json
{
  "mcpServers": {
    "memory-work": {
      "command": "node",
      "args": ["/absolute/path/to/mcp-memory-sqlite/dist/mcp.js", "work"],
      "env": { "MEMORY_TOOL_PREFIX": "work_" }
    },
    "memory-personal": {
      "command": "node",
      "args": ["/absolute/path/to/mcp-memory-sqlite/dist/mcp.js", "personal"],
      "env": { "MEMORY_TOOL_PREFIX": "personal_" }
    }
  }
}
```

Each instance maintains a completely independent database.

### Remote / proxied setups (browser-based clients)

Browser-based frontends such as Open WebUI cannot spawn local processes. Instead, run the server on a host and expose it through an MCP proxy (e.g. `mcpo` or any MCP-to-HTTP/OpenAPI gateway), then register the proxy URL in your frontend:

```yaml
# docker-compose.yml — minimal host-side setup
services:
  mcp-memory:
    image: node:20-alpine
    working_dir: /app
    command: node dist/mcp.js /data/memory.db
    environment:
      - MEMORY_TOOL_PREFIX=household_
    volumes:
      - ./mcp-memory-sqlite/dist:/app/dist:ro
      - memory-data:/data
    restart: unless-stopped

volumes:
  memory-data:
```

Registering the tool server in the frontend (generic steps):

1. Wrap the stdio server with your proxy so it is reachable over HTTP (optionally with an API key header).
2. Add the proxy as a tool/MCP server in the client (e.g. Open WebUI: connection settings → add server by URL, auth header if configured).
3. Reconnect or refresh the connection afterwards — clients cache tool lists from the moment they connect, so schema changes only appear after a refresh and a new session.

---

## System Prompt

Add these instructions to your assistant's system prompt to get the most out of the memory server:

```
At the start of each conversation call list(topic="_bootstrap", limit=1) to load identity and memory map.
Use the memory_map in the _bootstrap record to fetch specific records by ID — avoid blind listing.
Before adding new information always call search to check for duplicates.
Use update instead of add when similar information already exists.
```

This prompt covers the tools that are advertised by default. If you re-enable `topics` or `dreaming` via [`MEMORY_HIDDEN_TOOLS`](#naming-and-narrowing-the-tool-surface), add the matching instructions back.

> **Tool names differ per client.** The names above are the MCP tool names. A client that reaches the server through an MCP-to-OpenAPI proxy renames them — Open WebUI via `mcpo`, for example, prefixes the server and the HTTP method, so `add` shows up as something like `memory_add_post`. Set [`MEMORY_TOOL_PREFIX`](#naming-and-narrowing-the-tool-surface) to an instance-specific prefix and write the resulting names into the prompt; without it you are reading names off whatever the client happened to display, and several instances of this server become indistinguishable.

---

## Bootstrap Strategy

The `_bootstrap` record is a single high-importance entry (`topic: "_bootstrap"`) that acts as the agent's **session manifest**. It eliminates the need for broad topic scans at the start of every conversation.

### What it contains

```json
{
  "identity": { "user": "...", "ai_name": "...", "lang": "...", "style": "..." },
  "workflow":  ["rule 1", "rule 2"],
  "memory_map": {
    "active_project": 30,
    "preferences":    42
  },
  "session_strategy": "Instructions for the agent on how to proceed."
}
```

### Startup sequence (2 calls max)

```
1. list(topic="_bootstrap", limit=1)   → identity + workflow + memory_map
2. get(id=<active_project_id>)         → full project context
```

### Creating the bootstrap record

Run this once via any MCP client:

```json
{
  "tool": "add",
  "arguments": {
    "topic": "_bootstrap",
    "importance": 5,
    "keywords": "bootstrap identity workflow memory_map startup",
    "content": "{ ... your JSON manifest ... }"
  }
}
```

Keep the bootstrap record updated via `update` whenever a new project becomes active or workflow rules change. The `list` tool description contains inline bootstrap instructions visible to the agent at tool-discovery time.

---

## How It Works

### Storage

Each memory entry consists of:

| Field | Type | Description |
|---|---|---|
| `id` | integer | Auto-incremented primary key |
| `topic` | text | Category / namespace (e.g. `projects`, `workflow`) |
| `content` | text | The memory itself |
| `keywords` | text | Space or comma-separated tags included in FTS index |
| `importance` | 1–5 | Priority level — controls sort order in `list` |
| `created_at` | ISO 8601 | Creation timestamp |
| `updated_at` | ISO 8601 | Last update timestamp |

### Full-Text Search

The FTS5 virtual table indexes `content`, `topic` and `keywords` together. The tokenizer is `unicode61 remove_diacritics 1` — diacritics are normalized at index time, so searching for `"testovaci"` matches `"testovací"`. Three sync triggers (`INSERT`, `UPDATE`, `DELETE`) keep the FTS index consistent with the main table automatically.

### Duplicate Detection

`add` extracts the first 8 words from the content (stripping all non-alphanumeric characters), runs an FTS search within the same topic, and returns `duplicate: true` with the existing ID if a similar entry is found. This prevents redundant entries without extra round-trips.

### Clean DB Shutdown

`mcp.js` registers handlers for `SIGINT`, `SIGTERM` and the Node.js `exit` event. Each handler calls `repo.close()` which flushes the WAL and releases all file locks before the process exits. This ensures that any cleanup code (e.g. test teardown deleting the DB file) runs only after SQLite has fully released its handles.

### Dreaming

`dreaming` retrieves memories in pages and returns a `instructions` field telling the LLM exactly what to do next — analyse the batch, propose changes, apply them, then fetch the next page:

```
dreaming()           → batch 1, has_more: true,  next_offset: 20
  → delete duplicates, merge related, update importance
dreaming(offset=20)  → batch 2, has_more: true,  next_offset: 40
  → continue
dreaming(offset=40)  → batch 3, has_more: false
  → dreaming complete
```

---

## DB Schema

```sql
CREATE TABLE memories (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  topic       TEXT    NOT NULL DEFAULT 'general',
  content     TEXT    NOT NULL,
  keywords    TEXT    NOT NULL DEFAULT '',
  importance  INTEGER NOT NULL DEFAULT 3,
  created_at  TEXT    NOT NULL DEFAULT (STRFTIME('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at  TEXT    NOT NULL DEFAULT (STRFTIME('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

-- FTS5 virtual table (content + topic + keywords)
CREATE VIRTUAL TABLE memories_fts
  USING fts5(content, topic, keywords,
             content='memories', content_rowid='id',
             tokenize='unicode61 remove_diacritics 1');

-- Sync triggers keep FTS in sync with the main table
CREATE TRIGGER tr_fts_ai AFTER INSERT ON memories ...
CREATE TRIGGER tr_fts_au AFTER UPDATE ON memories ...
CREATE TRIGGER tr_fts_ad AFTER DELETE ON memories ...

-- Indexes
CREATE INDEX idx_memories_topic ON memories(topic);
```

---

## Project Structure

```
mcp-memory-sqlite/
├── src/
│   ├── mcp.js                        # Entry point — MCP server + graceful shutdown
│   ├── stats.js                      # CLI memory dashboard (topic bars, health check)
│   ├── Config.js                     # DB path resolution (argv, prefix, direct path)
│   ├── Datastore/
│   │   ├── InstallerDatastore.js     # Schema + trigger creation on first run
│   │   ├── MemoryDatastore.js        # All SQL queries + close() lifecycle method
│   │   └── SqliteNativeBinding.js    # Native .node binary resolver (src/ vs dist/)
│   ├── Tools/
│   │   ├── MemoryTool.js             # add, update, delete, get, list, search, topics
│   │   ├── DreamingTool.js           # dreaming tool with LLM workflow instructions
│   │   ├── ToolDefinitions.js        # Tool registry
│   │   └── ToolSelection.js          # Allowlist, hidden list and tool-name prefix per instance
│   └── Utils/
│       └── Schemas.js                # Zod input schemas for all tools
├── dist/                             # Self-contained build output
│   ├── mcp.js                        # Bundled MCP server (esbuild)
│   ├── stats.js                      # Bundled CLI stats utility (esbuild)
│   └── better_sqlite3.node           # Native SQLite binary
├── test/
│   ├── unit.js                       # Unit tests
│   └── integration.js                # Integration tests — waits for process close before DB cleanup
├── scripts/
│   └── schema-size.js                # Reports the size of each tool definition
├── build.cmd                         # Build & test script (Windows)
├── build.sh                          # Build & test script (Linux / macOS)
├── package.json
└── README.md
```

---

## See Also

- [mcp-memory-md](https://github.com/pavex/mcp-memory-md) — lightweight PHP alternative using a plain `.md` file; no database, easy to inspect and version-control.

---

## License

MIT