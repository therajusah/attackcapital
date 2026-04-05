# How the Live Transcription App Works

## Overview

This app captures audio from your microphone in the browser, streams it over WebSocket to a backend server, which sends it to a local AI model (whisper.cpp) for transcription and optionally to pyannote-audio for speaker identification. The results stream back to the browser in real-time and are saved to PostgreSQL.

## The Complete Flow (Step by Step)

### 1. User Clicks "Start"

```
Browser → requests microphone access
       → opens WebSocket to ws://localhost:3000/ws/transcribe
       → server creates a new session in PostgreSQL
       → server sends back { type: "session_started", sessionId: "uuid" }
```

**Code:** `apps/web/src/hooks/use-transcription-ws.ts` → `start()` function

### 2. Audio Capture

The browser captures audio using the Web Audio API:

```
Microphone → AudioContext → ScriptProcessorNode → PCM samples
```

- Captures at the browser's native sample rate (usually 48kHz)
- Resamples down to 16kHz (what whisper.cpp expects)
- Converts Float32 samples to Int16 PCM (raw audio bytes)
- Sends the PCM buffer over WebSocket as binary data (~every 85ms)

**Code:** `apps/web/src/hooks/use-transcription-ws.ts` → `processor.onaudioprocess`

### 3. OPFS Durability Buffer

Before sending audio over the network, each chunk is also saved to the browser's Origin Private File System (OPFS):

```
PCM chunk → OPFS (local file: "sessionId_000001.pcm")
         → WebSocket (sent to server)
```

If the browser crashes or network drops, the chunks survive in OPFS and can be recovered. After the server confirms it processed and saved the audio, the OPFS files are cleaned up.

**Code:** `apps/web/src/hooks/use-opfs-buffer.ts`

### 4. Server Receives Audio

The Hono WebSocket handler receives binary audio chunks and feeds them into a **sliding window buffer**:

```
chunk1 → [=========                     ] buffer (grows)
chunk2 → [===========                   ] buffer (grows)
...
chunkN → [=============================] buffer (30s max, old data pruned)
```

**Key design:** The buffer only keeps the last 30 seconds of audio in memory. Old audio is discarded. This means a 4-hour recording uses the same ~960KB of memory as a 30-second recording.

Every 5 seconds of new audio, the server triggers transcription.

**Code:** `apps/server/src/lib/audio-buffer.ts` → `AudioBuffer` class

### 5. Transcription via whisper.cpp

The server sends the 30-second audio window as a WAV file to whisper.cpp's HTTP API:

```
Server → POST http://localhost:8080/inference
         Body: WAV file (30s audio)
         Params: response_format=verbose_json, language=en

whisper.cpp → loads audio into Metal GPU
            → runs the Whisper "small" neural network
            → returns JSON with segments:
              {
                "segments": [
                  { "text": "Hello everyone", "start": 0.0, "end": 1.5 },
                  { "text": "let's start the meeting", "start": 1.5, "end": 3.2 }
                ]
              }
```

**How whisper.cpp works internally:**
1. Audio is converted to a mel spectrogram (visual representation of frequencies over time)
2. The spectrogram is fed through an encoder neural network (transformer)
3. A decoder generates text tokens one at a time, attending to the encoded audio
4. The model was trained on 680,000 hours of multilingual audio data
5. On Apple M2, the "small" model (244M parameters) processes 30s of audio in ~3-5 seconds

**Code:** `apps/server/src/lib/whisper-client.ts`

### 6. Speaker Diarization via pyannote (Optional)

In parallel with transcription, the same audio is sent to pyannote-audio:

```
Server → POST http://localhost:8081/diarize
         Body: WAV file (same 30s window)

pyannote → analyzes voice characteristics (pitch, timbre, speaking patterns)
         → clusters audio segments by speaker
         → returns:
           {
             "segments": [
               { "speaker": "Speaker 1", "start_ms": 0, "end_ms": 5000 },
               { "speaker": "Speaker 2", "start_ms": 5000, "end_ms": 12000 }
             ],
             "speaker_count": 2
           }
```

**How pyannote works internally:**
1. Audio is processed by a neural network that generates speaker embeddings
2. Embeddings are clustered to identify distinct speakers
3. Each time segment is assigned to a speaker cluster
4. Speaker labels are consistent within a session (Speaker 1 stays Speaker 1)

If pyannote is not running, the server gracefully falls back to labeling everything "Speaker 1".

**Code:** `apps/server/src/lib/diarize-client.ts`

### 7. Merging Text + Speakers

The server merges whisper's text segments with pyannote's speaker segments:

```
Whisper:  "Hello everyone"     [0-1500ms]
          "let's start"        [1500-3200ms]

Pyannote: Speaker 1            [0-5000ms]
          Speaker 2            [5000-12000ms]

Merged:   Speaker 1: "Hello everyone"      [0-1500ms]
          Speaker 1: "let's start"         [1500-3200ms]
```

The merger finds which speaker was talking at the midpoint of each text segment.

**Code:** `apps/server/src/lib/segment-merger.ts`

### 8. Deduplication

Since we use a 30-second sliding window that overlaps by 25 seconds, whisper re-transcribes old audio each time. To avoid duplicates:

```
Window 1: [0s -------- 30s]  → emit segments from 0-30s
Window 2:      [5s -------- 35s]  → emit ONLY segments from 30-35s (new part)
Window 3:           [10s -------- 40s]  → emit ONLY segments from 35-40s
```

The overlap gives whisper context (better accuracy at boundaries), but we only send NEW segments to the client and database.

**Code:** `apps/server/src/routes/transcribe-ws.ts` → `processWindow()` deduplication filter

### 9. Streaming Results to Browser

The server sends new segments back over the same WebSocket:

```json
{
  "type": "transcription",
  "segments": [
    { "speaker": "Speaker 1", "text": "Hello everyone", "startMs": 0, "endMs": 1500 }
  ],
  "speakerCount": 2
}
```

The React frontend appends these to the transcript view, groups consecutive segments by the same speaker, and auto-scrolls to show the latest text.

**Code:** `apps/web/src/components/transcript-view.tsx`

### 10. Saving to Database

Every batch of segments is saved to PostgreSQL via Drizzle ORM:

```sql
-- Sessions table: one row per recording
INSERT INTO sessions (id, status, started_at) VALUES ('uuid', 'recording', now());

-- Segments table: one row per text segment
INSERT INTO segments (session_id, segment_index, speaker_label, text, start_time_ms, end_time_ms)
VALUES ('uuid', 0, 'Speaker 1', 'Hello everyone', 0, 1500);
```

When the user clicks Stop, the session is finalized:

```sql
UPDATE sessions SET status = 'completed', ended_at = now(), duration_seconds = 3600, speaker_count = 2
WHERE id = 'uuid';
```

Past sessions are browsable in the sidebar via REST API (`GET /api/sessions`).

**Code:** `packages/db/src/schema/` (table definitions), `apps/server/src/routes/sessions.ts` (REST API)

## System Diagram

```
┌──────────────────────────────────────────────────────────────┐
│                        BROWSER                               │
│                                                              │
│  ┌─────────┐    ┌───────────┐    ┌─────────────────────┐    │
│  │ Mic API │───→│ Resample  │───→│ WebSocket (binary)  │────│──→ Server
│  └─────────┘    │ 48k→16kHz │    └─────────────────────┘    │
│                 └─────┬─────┘    ┌─────────────────────┐    │
│                       └─────────→│ OPFS Buffer (save)  │    │
│                                  └─────────────────────┘    │
│  ┌──────────────────────────────────────────────────────┐   │
│  │ Transcript View (auto-scroll, speaker colors)        │   │
│  │  Speaker 1: Hello everyone, let's start the meeting  │   │
│  │  Speaker 2: Sure, I have updates on the migration    │   │
│  └──────────────────────────────────────────────────────┘   │
└──────────────────────────────────────────────────────────────┘
                          │
                    WebSocket connection
                          │
┌──────────────────────────────────────────────────────────────┐
│                     HONO SERVER (:3000)                       │
│                                                              │
│  ┌──────────────────┐                                        │
│  │ Audio Buffer     │  30s sliding window, prunes old data   │
│  │ (memory-safe)    │  triggers processing every 5s          │
│  └────────┬─────────┘                                        │
│           │                                                  │
│     ┌─────┴─────┐                                            │
│     │ parallel  │                                            │
│     ▼           ▼                                            │
│  ┌──────┐  ┌─────────┐                                      │
│  │Whspr │  │Pyannote │  ← HTTP calls to local services      │
│  │client│  │ client  │                                       │
│  └──┬───┘  └────┬────┘                                      │
│     │           │                                            │
│     ▼           ▼                                            │
│  ┌──────────────────┐                                        │
│  │ Segment Merger   │  align text + speaker labels           │
│  └────────┬─────────┘                                        │
│           │                                                  │
│     ┌─────┴─────┐                                            │
│     ▼           ▼                                            │
│  WebSocket   PostgreSQL                                      │
│  (stream     (persist)                                       │
│   back)                                                      │
└──────────────────────────────────────────────────────────────┘
         │                              │
         ▼                              ▼
┌─────────────────┐          ┌──────────────────┐
│ whisper.cpp     │          │ PostgreSQL       │
│ :8080           │          │ :5432 (Docker)   │
│                 │          │                  │
│ Whisper small   │          │ Tables:          │
│ 244M params     │          │  - sessions      │
│ Metal GPU accel │          │  - segments      │
│ ~3s per 30s     │          │  - chunk_acks    │
└─────────────────┘          └──────────────────┘

┌─────────────────┐
│ pyannote-audio  │ (optional)
│ :8081           │
│                 │
│ Speaker diariz. │
│ PyTorch + MPS   │
└─────────────────┘
```

## Key Design Decisions

### Why a sliding window instead of processing each 5s chunk independently?
Whisper works much better with context. A 5-second audio clip often starts mid-sentence, leading to poor transcription. By giving whisper 30 seconds of context but only extracting the NEW 5 seconds of text, we get the accuracy of batch processing with the latency of streaming.

### Why OPFS for durability?
For 3-4 hour recordings, losing data due to a browser crash would be catastrophic. OPFS provides a filesystem in the browser that survives page reloads and crashes. Combined with server-side acknowledgments, this ensures zero data loss.

### Why whisper.cpp instead of OpenAI API?
- Runs locally, no API key or cost
- Metal acceleration on Apple Silicon makes it fast enough for real-time
- No data leaves the machine (privacy)
- Works offline

### Why separate pyannote as a microservice?
pyannote-audio is a Python library with PyTorch dependencies. Rather than trying to embed it in the Bun/TypeScript server, it runs as a standalone FastAPI service. This keeps the main server lightweight and allows pyannote to be optional.
