import type { TranscriptionResult } from "./whisper-client";
import type { DiarizationSegment } from "./diarize-client";

export interface MergedSegment {
  speaker: string;
  text: string;
  startMs: number;
  endMs: number;
  confidence?: number;
}

export function mergeTranscriptionWithSpeakers(
  transcription: TranscriptionResult,
  diarization: DiarizationSegment[],
  windowOffsetMs: number,
): MergedSegment[] {
  if (diarization.length === 0) {
    return transcription.segments.map((seg) => ({
      speaker: "Speaker 1",
      text: seg.text,
      startMs: seg.startMs + windowOffsetMs,
      endMs: seg.endMs + windowOffsetMs,
    }));
  }

  return transcription.segments.map((seg) => {
    const segMidpoint = (seg.startMs + seg.endMs) / 2;
    const matchingSpeaker = findSpeakerAtTime(diarization, segMidpoint);

    return {
      speaker: matchingSpeaker,
      text: seg.text,
      startMs: seg.startMs + windowOffsetMs,
      endMs: seg.endMs + windowOffsetMs,
    };
  });
}

function findSpeakerAtTime(diarization: DiarizationSegment[], timeMs: number): string {
  let bestMatch: DiarizationSegment | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;

  for (const seg of diarization) {
    if (timeMs >= seg.startMs && timeMs <= seg.endMs) {
      return seg.speaker;
    }

    const distance = Math.min(Math.abs(timeMs - seg.startMs), Math.abs(timeMs - seg.endMs));
    if (distance < bestDistance) {
      bestMatch = seg;
      bestDistance = distance;
    }
  }

  return bestMatch?.speaker ?? "Speaker 1";
}
