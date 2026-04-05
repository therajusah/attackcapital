import { env } from "@my-better-t-app/env/server";

const DIARIZE_TIMEOUT_MS = 60_000;

export interface DiarizationSegment {
  speaker: string;
  startMs: number;
  endMs: number;
}

interface DiarizeResponse {
  segments: Array<{
    speaker: string;
    start_ms: number;
    end_ms: number;
  }>;
  speaker_count: number;
}

export async function diarizeAudio(
  wavBuffer: ArrayBuffer,
  numSpeakers?: number,
): Promise<{ segments: DiarizationSegment[]; speakerCount: number }> {
  const formData = new FormData();
  formData.append("file", new Blob([wavBuffer], { type: "audio/wav" }), "audio.wav");

  if (numSpeakers !== undefined) {
    formData.append("num_speakers", String(numSpeakers));
  }

  const response = await fetch(`${env.PYANNOTE_SERVER_URL}/diarize`, {
    method: "POST",
    body: formData,
    signal: AbortSignal.timeout(DIARIZE_TIMEOUT_MS),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Pyannote server error (${response.status}): ${errorText}`);
  }

  const data = (await response.json()) as DiarizeResponse;

  const segments = data.segments.map((seg) => ({
    speaker: seg.speaker,
    startMs: seg.start_ms,
    endMs: seg.end_ms,
  }));

  return { segments, speakerCount: data.speaker_count };
}
