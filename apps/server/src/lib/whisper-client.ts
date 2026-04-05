import { env } from "@my-better-t-app/env/server";

const WHISPER_TIMEOUT_MS = 30_000;

interface WhisperSegment {
  id: number;
  text: string;
  start: number;
  end: number;
}

interface WhisperResponse {
  text: string;
  segments: WhisperSegment[];
}

export interface TranscriptionResult {
  segments: Array<{
    text: string;
    startMs: number;
    endMs: number;
  }>;
  fullText: string;
}

export async function transcribeAudio(wavBuffer: ArrayBuffer): Promise<TranscriptionResult> {
  const formData = new FormData();
  formData.append("file", new Blob([wavBuffer], { type: "audio/wav" }), "audio.wav");
  formData.append("response_format", "verbose_json");
  formData.append("language", "en");

  const response = await fetch(`${env.WHISPER_SERVER_URL}/inference`, {
    method: "POST",
    body: formData,
    signal: AbortSignal.timeout(WHISPER_TIMEOUT_MS),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Whisper server error (${response.status}): ${errorText}`);
  }

  const data = (await response.json()) as WhisperResponse;

  if (!data.segments || !Array.isArray(data.segments)) {
    return { segments: [], fullText: data.text?.trim() ?? "" };
  }

  // whisper.cpp returns start/end in seconds, convert to milliseconds
  const segments = data.segments.map((seg) => ({
    text: seg.text.trim(),
    startMs: Math.round(seg.start * 1000),
    endMs: Math.round(seg.end * 1000),
  }));

  const fullText = segments.map((s) => s.text).join(" ");

  return { segments, fullText };
}
