import { Hono } from "hono";
import { createBunWebSocket } from "hono/bun";
import { db } from "@my-better-t-app/db";
import { sessions, segments } from "@my-better-t-app/db/schema";
import { eq } from "drizzle-orm";
import { AudioBuffer } from "../lib/audio-buffer";
import { transcribeAudio } from "../lib/whisper-client";
import { diarizeAudio } from "../lib/diarize-client";
import { mergeTranscriptionWithSpeakers, type MergedSegment } from "../lib/segment-merger";

const { upgradeWebSocket, websocket } = createBunWebSocket();

const transcribeWs = new Hono();

interface SessionState {
  sessionId: string;
  audioBuffer: AudioBuffer;
  segmentIndex: number;
  isProcessing: boolean;
  isStopping: boolean;
  processingPromise: Promise<void> | null;
  allSpeakers: Set<string>;
}

transcribeWs.get(
  "/ws/transcribe",
  upgradeWebSocket(() => {
    let state: SessionState | null = null;

    return {
      async onOpen(_event, ws) {
        const results = await db.insert(sessions).values({ status: "recording" }).returning();

        const session = results[0];
        if (!session) {
          ws.close(1011, "Failed to create session");
          return;
        }

        state = {
          sessionId: session.id,
          audioBuffer: new AudioBuffer(),
          segmentIndex: 0,
          isProcessing: false,
          isStopping: false,
          processingPromise: null,
          allSpeakers: new Set(),
        };

        ws.send(
          JSON.stringify({
            type: "session_started",
            sessionId: session.id,
          }),
        );
      },

      async onMessage(event, ws) {
        if (!state || state.isStopping) return;

        const { data } = event;
        if (data instanceof ArrayBuffer) {
          state.audioBuffer.append(new Uint8Array(data));
        } else if (data instanceof Blob) {
          const arrayBuffer = await data.arrayBuffer();
          state.audioBuffer.append(new Uint8Array(arrayBuffer));
        } else {
          try {
            const msg = JSON.parse(String(data));
            if (msg.type === "stop") {
              await handleStop(state, ws);
            }
          } catch {
            // Ignore non-JSON text messages
          }
          return;
        }

        if (
          state.audioBuffer.hasEnoughForProcessing() &&
          !state.isProcessing &&
          !state.isStopping
        ) {
          state.isProcessing = true;
          state.processingPromise = processWindow(state, ws).finally(() => {
            state!.isProcessing = false;
            state!.processingPromise = null;
          });
        }
      },

      async onClose(_event, ws) {
        if (!state) return;
        // Flush on unexpected close too
        if (!state.isStopping) {
          await handleStop(state, ws);
        }
        state.audioBuffer.clear();
        state = null;
      },

      onError(event) {
        console.error("WebSocket error:", event);
      },
    };
  }),
);

async function handleStop(
  state: SessionState,
  ws: { send: (data: string) => void },
): Promise<void> {
  state.isStopping = true;

  // Wait for any in-flight processing to finish
  if (state.processingPromise) {
    await state.processingPromise;
  }

  await flushFinalSegment(state, ws);
  await finalizeSession(state);

  ws.send(
    JSON.stringify({
      type: "session_ended",
      sessionId: state.sessionId,
    }),
  );
}

async function processWindow(
  state: SessionState,
  ws: { send: (data: string) => void },
): Promise<void> {
  const window = state.audioBuffer.extractWindow();

  try {
    const [transcription, diarization] = await Promise.all([
      transcribeAudio(window.wavBuffer),
      diarizeAudio(window.wavBuffer).catch((err) => {
        console.error("Diarization failed, falling back to single speaker:", err);
        return { segments: [], speakerCount: 1 };
      }),
    ]);

    if (!transcription.fullText.trim()) return;

    const merged = mergeTranscriptionWithSpeakers(
      transcription,
      diarization.segments,
      window.windowStartMs,
    );

    // Deduplicate: only keep segments whose startMs falls in the NEW range
    const newSegments = merged.filter(
      (seg) => seg.startMs >= window.newSegmentStartMs && seg.startMs < window.newSegmentEndMs,
    );

    if (newSegments.length === 0) return;

    for (const seg of newSegments) {
      state.allSpeakers.add(seg.speaker);
    }

    await saveSegmentsBatch(state, newSegments);

    ws.send(
      JSON.stringify({
        type: "transcription",
        segments: newSegments,
        speakerCount: state.allSpeakers.size,
      }),
    );
  } catch (err) {
    console.error("Processing window failed:", err);
    ws.send(
      JSON.stringify({
        type: "error",
        message: "Transcription processing failed",
      }),
    );
  }
}

async function flushFinalSegment(
  state: SessionState,
  ws: { send: (data: string) => void },
): Promise<void> {
  const finalWindow = state.audioBuffer.extractFinal();
  if (!finalWindow) return;

  try {
    const [transcription, diarization] = await Promise.all([
      transcribeAudio(finalWindow.wavBuffer),
      diarizeAudio(finalWindow.wavBuffer).catch(() => ({
        segments: [],
        speakerCount: 1,
      })),
    ]);

    if (!transcription.fullText.trim()) return;

    const merged = mergeTranscriptionWithSpeakers(
      transcription,
      diarization.segments,
      finalWindow.windowStartMs,
    );

    // Only keep segments in the new (unprocessed) range
    const newSegments = merged.filter(
      (seg) =>
        seg.startMs >= finalWindow.newSegmentStartMs && seg.startMs < finalWindow.newSegmentEndMs,
    );

    if (newSegments.length === 0) return;

    await saveSegmentsBatch(state, newSegments);

    ws.send(
      JSON.stringify({
        type: "transcription",
        segments: newSegments,
        speakerCount: state.allSpeakers.size,
      }),
    );
  } catch (err) {
    console.error("Final flush failed:", err);
  }
}

async function saveSegmentsBatch(state: SessionState, newSegments: MergedSegment[]): Promise<void> {
  const values = newSegments.map((seg) => {
    const idx = state.segmentIndex;
    state.segmentIndex++;
    return {
      sessionId: state.sessionId,
      segmentIndex: idx,
      speakerLabel: seg.speaker,
      text: seg.text,
      startTimeMs: seg.startMs,
      endTimeMs: seg.endMs,
      confidence: seg.confidence ?? null,
    };
  });

  if (values.length > 0) {
    await db.insert(segments).values(values).onConflictDoNothing();
  }
}

async function finalizeSession(state: SessionState): Promise<void> {
  const durationMs = state.audioBuffer.getTotalDurationMs();
  await db
    .update(sessions)
    .set({
      status: "completed",
      endedAt: new Date(),
      durationSeconds: Math.round(durationMs / 1000),
      speakerCount: state.allSpeakers.size || 1,
    })
    .where(eq(sessions.id, state.sessionId));
}

export { transcribeWs, websocket };
