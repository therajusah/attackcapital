# Live Transcription App

Real-time speech-to-text transcription with speaker diarization. Speak into your mic and see a live transcript with speaker labels, powered by whisper.cpp (local, no API keys).

## How It Works

```
Browser (mic) → WebSocket → Hono Server → whisper.cpp (local AI) → Live Transcript
                                        → pyannote (speaker ID)  → Speaker Labels
                                        → PostgreSQL              → Saved Transcripts
```

- **Live streaming** — real-time transcription as you speak
- **Speaker diarization** — identifies 3-4 different speakers (optional, requires pyannote)
- **Long recordings** — handles 3-4 hour sessions with flat memory usage
- **Durability** — OPFS client-side buffer ensures no data loss on crashes
- **Session history** — past transcripts saved and browsable
- **100% local** — all AI runs on your machine, no cloud APIs

## Tech Stack

- **Next.js 16** — Frontend (App Router)
- **Hono + Bun** — Backend API + WebSocket server
- **whisper.cpp** — Speech-to-text (Metal accelerated on Apple Silicon)
- **pyannote-audio** — Speaker diarization (optional)
- **Drizzle ORM + PostgreSQL** — Database
- **TailwindCSS + shadcn/ui** — UI
- **Turborepo** — Monorepo build system

## Prerequisites

- **Node.js** >= 18
- **Bun** runtime (`curl -fsSL https://bun.sh/install | bash`)
- **Docker** (for PostgreSQL)
- **CMake** (`brew install cmake` on macOS)
- **Python 3.10+** (only if using speaker diarization)

## Quick Start (5 minutes)

### 1. Install dependencies

```bash
npm install
```

### 2. Start PostgreSQL

```bash
npm run db:start
```

### 3. Create environment files

**`apps/server/.env`:**
```
DATABASE_URL=postgresql://postgres:password@localhost:5432/my-better-t-app
CORS_ORIGIN=http://localhost:3001
WHISPER_SERVER_URL=http://localhost:8080
PYANNOTE_SERVER_URL=http://localhost:8081
```

**`apps/web/.env`:**
```
NEXT_PUBLIC_SERVER_URL=http://localhost:3000
```

### 4. Push database schema

```bash
npm run db:push
```

### 5. Build and start whisper.cpp

```bash
# One-time setup (clones, builds with Metal, downloads model ~466MB)
bash services/whisper/setup.sh

# Start the whisper server
cd services/whisper/whisper.cpp
./build/bin/whisper-server -m models/ggml-small.bin --host 0.0.0.0 --port 8080
```

### 6. Start the app

In a new terminal:
```bash
npm run dev
```

Open **http://localhost:3001**, click **Start**, and speak!

## Optional: Speaker Diarization

To identify different speakers, set up pyannote-audio:

### 1. Get a free HuggingFace token

1. Create account at https://huggingface.co
2. Go to https://huggingface.co/settings/tokens and create a token
3. Accept model terms at https://huggingface.co/pyannote/speaker-diarization-3.1

### 2. Install and start pyannote

```bash
cd services/pyannote
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt

# Start the service (replace with your token)
HUGGINGFACE_TOKEN=hf_your_token_here uvicorn main:app --port 8081
```

Without pyannote, the app works fine — all speech is labeled "Speaker 1".

## Architecture

```
┌─────────────────────────────────────────────────────────┐
│ Browser (localhost:3001)                                │
│  ├─ Mic capture → PCM 16kHz mono                       │
│  ├─ WebSocket stream to server                         │
│  ├─ OPFS buffer (crash durability)                     │
│  └─ Live transcript display with speaker colors        │
└───────────────────┬─────────────────────────────────────┘
                    │ WebSocket (binary audio)
┌───────────────────┴─────────────────────────────────────┐
│ Hono Server (localhost:3000)                            │
│  ├─ Sliding window buffer (30s, memory-safe)            │
│  ├─ Sends audio to whisper.cpp → text + timestamps      │
│  ├─ Sends audio to pyannote → speaker labels            │
│  ├─ Merges & deduplicates results                       │
│  ├─ Streams back to client via WebSocket                │
│  └─ Saves segments to PostgreSQL                        │
└──────┬──────────────────┬───────────────────────────────┘
       │                  │
┌──────┴──────┐  ┌────────┴────────┐  ┌──────────────────┐
│ whisper.cpp │  │ pyannote-audio  │  │ PostgreSQL       │
│ :8080       │  │ :8081 (optional)│  │ :5432            │
│ Metal/GPU   │  │ Python/FastAPI  │  │ Docker           │
└─────────────┘  └─────────────────┘  └──────────────────┘
```

## Project Structure

```
├── apps/
│   ├── web/                  # Next.js frontend
│   │   ├── src/app/page.tsx           # Main transcription page
│   │   ├── src/hooks/use-transcription-ws.ts  # WebSocket streaming hook
│   │   ├── src/hooks/use-opfs-buffer.ts       # OPFS durability hook
│   │   ├── src/components/transcript-view.tsx  # Live transcript display
│   │   └── src/components/session-list.tsx     # Past sessions sidebar
│   └── server/               # Hono + Bun backend
│       ├── src/routes/transcribe-ws.ts  # WebSocket handler
│       ├── src/routes/sessions.ts       # REST API for sessions
│       ├── src/lib/whisper-client.ts    # whisper.cpp HTTP client
│       ├── src/lib/diarize-client.ts    # pyannote HTTP client
│       ├── src/lib/audio-buffer.ts      # Sliding window buffer
│       └── src/lib/segment-merger.ts    # Text + speaker merger
├── packages/
│   ├── db/                   # Drizzle ORM schemas (sessions, segments, chunk_acks)
│   ├── ui/                   # Shared shadcn/ui components
│   ├── env/                  # Type-safe environment config
│   └── config/               # Shared TypeScript config
└── services/
    ├── whisper/              # whisper.cpp setup script
    └── pyannote/             # Python diarization microservice
```

## API Endpoints

| Endpoint | Method | Description |
|----------|--------|-------------|
| `ws://localhost:3000/ws/transcribe` | WebSocket | Live transcription stream |
| `/api/sessions` | GET | List past sessions (paginated) |
| `/api/sessions/:id` | GET | Get session with full transcript |
| `/api/sessions/:id` | DELETE | Delete a session |
| `/api/sessions/:id/export` | GET | Export transcript as plain text |

## Available Scripts

- `npm run dev` — Start all apps in development mode
- `npm run build` — Build all apps
- `npm run dev:web` — Start only the web app
- `npm run dev:server` — Start only the server
- `npm run check-types` — TypeScript type checking
- `npm run db:push` — Push schema changes to database
- `npm run db:studio` — Open database studio UI
- `npm run db:start` — Start PostgreSQL container
- `npm run db:stop` — Stop PostgreSQL container

## Troubleshooting

**"WebSocket connection failed"** — Make sure the Hono server is running (`npm run dev:server`)

**"Transcription processing failed"** — Make sure whisper.cpp server is running on port 8080

**"Diarization failed, falling back to single speaker"** — pyannote isn't running. This is fine — transcription still works, just without speaker labels.

**Database errors** — Run `npm run db:start` then `npm run db:push`

**CMake not found** — Install with `brew install cmake` (macOS) or `apt install cmake` (Linux)
