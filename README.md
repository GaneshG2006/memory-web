# Memory Web

[![CI](https://github.com/GaneshG2006/memory-web/actions/workflows/ci.yml/badge.svg)](https://github.com/GaneshG2006/memory-web/actions/workflows/ci.yml)

**Memory Web turns a conversation into a graph you can explore.** Instead of burying every idea in one long transcript, it represents messages and supporting topics as connected nodes. Inspect a point in the conversation, follow its context, and either continue the current line of thought or branch into a new one.

The project is a React and TypeScript frontend backed by a FastAPI API, PostgreSQL persistence, and Google Gemini-generated follow-ups. The current UI works with a seeded `demo` conversation.

| Resource | URL |
| --- | --- |
| Live frontend | [memory-web-cvn.pages.dev](https://memory-web-cvn.pages.dev) |
| Backend API | [memory-web-api.onrender.com](https://memory-web-api.onrender.com) |
| Source repository | [github.com/GaneshG2006/memory-web](https://github.com/GaneshG2006/memory-web) |

## What it does

- **Explore conversation graphs:** View messages and topic nodes as an interactive graph with draggable nodes, zoom, fit-to-view controls, and a minimap.
- **Inspect and copy content:** Select a node to read its full content and metadata; copy a message or topic directly.
- **Search the conversation:** Search message and topic content, inspect matching excerpts, jump to a result in the graph, and copy it.
- **Branch or continue:** Create a follow-up that starts a separate branch, or continue along the selected node's current branch.
- **Keep conversation context:** Follow-ups use the selected node's ancestry rather than unrelated branches or conversations. Topic nodes supply supporting context.
- **Retry safely:** Manually retry failed follow-ups. The client reuses the original `request_id`, while database uniqueness and backend duplicate handling prevent duplicate graph records.
- **Handle upstream failures explicitly:** Gemini timeouts, quota/rate limits, authentication errors, and invalid responses are reported without saving partial follow-up graph data.
- **Persist the graph:** Conversations, nodes, and edges are stored in PostgreSQL and loaded through the API. Demo data is seeded idempotently.

## How conversations work

Each conversation is represented by nodes and directed edges. Message nodes contain user or assistant content; topic nodes represent supporting context. Selecting a node establishes the point from which a follow-up is generated.

- **Continue** adds a user prompt and assistant response on the selected node's existing branch.
- **Branch** creates a new branch from the selected node, leaving sibling paths intact.
- In either mode, the backend walks from the selected node toward its parents within the same conversation, then sends the ancestry in chronological order. Context is limited to 32 nodes and 12,000 characters; topic nodes are included as supporting context, not as user or assistant turns.
- Node positions are saved in browser session storage. Conversation content and graph relationships are stored by the backend in PostgreSQL.

### Follow-up retry and idempotency

The frontend assigns each follow-up a unique UUID `request_id`. When a request fails, the **Retry follow-up** action resubmits the same prompt, parent, mode, and ID. The backend checks for an existing matching result and returns it rather than creating duplicate nodes or edges. A unique database index on `nodes.request_id` protects against duplicate inserts; reusing an ID for a different follow-up is rejected. Retries are user-initiated, not automatic. Gemini quota and rate-limit errors require waiting and retrying later.

## Architecture

```mermaid
flowchart LR
    Browser["React + TypeScript frontend<br/>Vite · React Flow"]
    API["FastAPI backend<br/>HTTP Basic · SQLAlchemy"]
    Gemini["Google Gemini API"]
    DB[("PostgreSQL")]

    Browser -->|"Authenticated graph, search, follow-up requests"| API
    API -->|"Read/write conversations, nodes, edges"| DB
    API -->|"Generate contextual assistant reply"| Gemini
    Gemini -->|"Assistant response"| API
    API -->|"Graph data, search results, follow-up nodes and edges"| Browser
```

## Technology stack

| Area | Technologies |
| --- | --- |
| Frontend | React 18, TypeScript, Vite, React Flow (`@xyflow/react`), Lucide |
| Backend | Python, FastAPI, Pydantic, Uvicorn |
| Persistence | PostgreSQL, SQLAlchemy 2, Psycopg 3, Alembic |
| AI integration | Google GenAI Python SDK with asynchronous Gemini requests |
| Local database | Docker Compose with PostgreSQL 16 |
| Hosting | Cloudflare Pages frontend and Render API (live URLs above; deployment settings are not included in this repository) |
| Quality checks | Node test runner, pytest, GitHub Actions |

## Project structure

```text
memory-web/
├── .github/
│   └── workflows/
│       └── ci.yml
├── backend/
│   ├── alembic/
│   │   ├── versions/
│   │   │   ├── a3bf649a4798_create_initial_schema.py
│   │   │   └── f84d1d6e0c21_add_follow_up_request_id.py
│   │   └── env.py
│   ├── app/
│   │   ├── database.py
│   │   ├── main.py
│   │   ├── models.py
│   │   └── seed.py
│   ├── tests/
│   │   └── test_api.py
│   ├── .env.example
│   └── requirements.txt
├── frontend/
│   ├── src/
│   │   ├── App.tsx
│   │   ├── api.ts
│   │   ├── layout.ts
│   │   ├── search.ts
│   │   ├── api.test.ts
│   │   ├── clipboard.test.ts
│   │   ├── conversationNodeText.test.ts
│   │   ├── layout.test.ts
│   │   └── search.test.ts
│   ├── package-lock.json
│   ├── package.json
│   └── vite.config.ts
├── alembic.ini
├── docker-compose.yml
└── README.md
```

## Data model and persistence

SQLAlchemy models map the application graph to three PostgreSQL tables:

| Table | Purpose |
| --- | --- |
| `conversations` | Conversation ID, optional title, and timestamps. |
| `nodes` | Message and topic content, role, kind, branch, optional parent node, conversation, timestamps, and optional `request_id`. `Message` and `TopicNode` are node subtypes. |
| `graph_edges` | Directed source/target relationships with an edge type such as `reply`, `continue`, `branch`, or `mentions`. |

Foreign keys connect nodes to conversations and parent nodes, and edges to conversations and endpoint nodes. The unique nullable index on `nodes.request_id` supports idempotent follow-up retries. Alembic migration history creates the initial schema and adds the retry ID index. Apply migrations with Alembic; the backend's startup seeding only inserts missing demo records and does not replace migrations.

## API

All graph, search, and follow-up routes require HTTP Basic authentication. `GET /health` is public. Set `MEMORY_WEB_USERNAME` and `MEMORY_WEB_PASSWORD` in the backend environment. The current frontend loads the seeded `demo` conversation.

| Method and path | Description |
| --- | --- |
| `GET /health` | Public service health response. |
| `GET /api/conversations/{conversation_id}/graph` | Return conversation nodes and edges. |
| `GET /api/conversations/{conversation_id}/search?q={query}` | Search message and topic content; returns matching node metadata and excerpts. Blank queries return no results. |
| `POST /api/follow-ups` | Generate a follow-up from a parent node. The JSON body contains `conversation_id`, `parent_node_id`, `mode` (`continue` or `branch`), `prompt`, and `request_id`. Returns the created nodes and edges. |
| `GET /docs` | FastAPI interactive API documentation. |

Search ranks exact phrase matches first, then results matching more distinct query terms. Follow-up prompts must contain non-whitespace text and be no longer than 8,000 characters.

## Local development

### Prerequisites

- Git
- Python 3.11 or newer
- Node.js and npm
- Docker Desktop with Docker Compose, or an available PostgreSQL database
- A Google Gemini API key for generating real AI responses

### Windows (PowerShell)

Run these commands from the repository root. Start the local PostgreSQL service:

```powershell
docker compose up -d
```

Create the backend environment and install dependencies:

```powershell
Set-Location .\backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
Copy-Item .env.example .env
Set-Location ..
```

Edit `backend\.env` locally. Set the required Gemini API key and API credentials; set `DATABASE_URL` if using a database other than the local Compose database. Keep real credentials out of source control. Apply the database migrations:

```powershell
.\backend\.venv\Scripts\python.exe -m alembic -c alembic.ini upgrade head
```

Start the backend in one PowerShell window:

```powershell
Set-Location .\backend
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload
```

Install and start the frontend in a second window:

```powershell
Set-Location .\frontend
npm.cmd ci
npm.cmd run dev
```

Open the Vite URL printed in the terminal. The frontend defaults to `http://127.0.0.1:8000` for the API; `VITE_API_URL` can override the API base URL.

### Linux and macOS (Bash)

From the repository root, start PostgreSQL, create the Python environment, and install the backend:

```bash
docker compose up -d
cd backend
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
cp .env.example .env
cd ..
```

Set the required values in `backend/.env`, then run migrations from the repository root:

```bash
backend/.venv/bin/python -m alembic -c alembic.ini upgrade head
```

Start the backend in one terminal:

```bash
cd backend
source .venv/bin/activate
python -m uvicorn app.main:app --reload
```

Install and start the frontend in a second terminal:

```bash
cd frontend
npm ci
npm run dev
```

### Environment variables

The backend loads `backend/.env`. Use placeholders in documentation and replace them only in your private local environment:

```dotenv
GEMINI_API_KEY=<your-gemini-api-key>
GEMINI_MODEL=<gemini-model-name>
GEMINI_TIMEOUT=<timeout-in-seconds>
MEMORY_WEB_USERNAME=<api-username>
MEMORY_WEB_PASSWORD=<strong-api-password>
DATABASE_URL=<postgresql-connection-url>
```

| Variable | Purpose |
| --- | --- |
| `GEMINI_API_KEY` | Required by the backend to call Gemini. Keep it server-side only. |
| `GEMINI_MODEL` | Gemini model identifier; defaults to `gemini-3.5-flash-lite` when unset. |
| `GEMINI_TIMEOUT` | Gemini request timeout in seconds; defaults to `60` and must be positive. |
| `MEMORY_WEB_USERNAME` | Required HTTP Basic username for protected API routes. |
| `MEMORY_WEB_PASSWORD` | Required HTTP Basic password for protected API routes. |
| `DATABASE_URL` | SQLAlchemy database URL. Defaults to the local PostgreSQL configuration used by Docker Compose. |
| `VITE_API_URL` | Optional frontend build-time API base URL; defaults to `http://127.0.0.1:8000`. |

Do not commit `.env` files or place credentials in frontend variables. `VITE_*` values are exposed to the browser bundle; never use them for secrets.

## Testing and continuous integration

Backend API tests use pytest and an isolated SQLite database; Gemini responses are mocked, so backend tests do not need an API key or make real model requests. Frontend tests run with Node's built-in test runner and cover API request/retry utilities, clipboard and text helpers, graph layout, and search.

Run tests and build locally:

```powershell
Set-Location .\backend
.\.venv\Scripts\python.exe -m pytest tests -q
Set-Location ..\frontend
npm.cmd test
npm.cmd run build
```

The GitHub Actions workflow runs on pushes and pull requests targeting `main`. It installs frontend dependencies with `npm ci`, runs frontend tests, and builds the production bundle using Node.js 22. A separate backend job installs `backend/requirements.txt` and runs `python -m pytest tests -q` on Python 3.11 with SQLite.

## Screenshots

Screenshots are not currently included in the repository. Add representative views of the conversation graph, node inspector, and search results here when image assets are available.

## Deployment

The live frontend and backend links are listed at the top of this README. The frontend uses the `pages.dev` host and the backend uses `onrender.com`; this repository does not include Cloudflare Pages or Render deployment manifests or dashboard settings. Configure the frontend's `VITE_API_URL` to the backend base URL at build time, and configure the backend's private environment variables in its hosting environment. The API CORS allowlist includes the deployed frontend origin.

The service uses shared HTTP Basic credentials rather than individual user accounts. HTTP Basic is not encrypted by itself; use HTTPS in hosted environments and do not treat CORS as authentication.

## Project status and future improvements

Memory Web is an actively developed prototype with a working graph UI, authenticated API, persistent PostgreSQL graph, Gemini follow-ups, retry handling, and automated CI. It is not a multi-user production application: the UI currently uses one seeded conversation, credentials are shared, AI generation is synchronous, and topics are seeded rather than extracted automatically.

Potential future improvements:

- Add conversation creation and selection.
- Extract topics automatically from conversation content.
- Add user accounts and per-user authorization.
- Explore streaming AI responses and additional conversation clients.
