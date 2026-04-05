"use client";

import { useEffect, useMemo, useRef } from "react";
import type { TranscriptSegment } from "@/hooks/use-transcription-ws";

const SPEAKER_COLORS: Record<string, string> = {
  "Speaker 1": "text-blue-600 dark:text-blue-400",
  "Speaker 2": "text-green-600 dark:text-green-400",
  "Speaker 3": "text-orange-600 dark:text-orange-400",
  "Speaker 4": "text-purple-600 dark:text-purple-400",
  "Speaker 5": "text-rose-600 dark:text-rose-400",
  "Speaker 6": "text-teal-600 dark:text-teal-400",
  "Speaker 7": "text-amber-600 dark:text-amber-400",
  "Speaker 8": "text-indigo-600 dark:text-indigo-400",
};

function getSpeakerColor(speaker: string): string {
  return SPEAKER_COLORS[speaker] ?? "text-foreground";
}

function formatTimestamp(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (hours > 0) {
    return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  }
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

interface GroupedSegment {
  speaker: string;
  startMs: number;
  endMs: number;
  texts: string[];
}

function groupConsecutiveSpeakers(segments: TranscriptSegment[]): GroupedSegment[] {
  const groups: GroupedSegment[] = [];

  for (const seg of segments) {
    const lastGroup = groups[groups.length - 1];
    if (lastGroup && lastGroup.speaker === seg.speaker) {
      lastGroup.texts.push(seg.text);
      lastGroup.endMs = seg.endMs;
    } else {
      groups.push({
        speaker: seg.speaker,
        startMs: seg.startMs,
        endMs: seg.endMs,
        texts: [seg.text],
      });
    }
  }

  return groups;
}

interface TranscriptViewProps {
  segments: TranscriptSegment[];
  isRecording: boolean;
}

export function TranscriptView({ segments, isRecording }: TranscriptViewProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const isAutoScrollRef = useRef(true);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !isAutoScrollRef.current) return;
    el.scrollTop = el.scrollHeight;
  }, [segments]);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const isAtBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 50;
    isAutoScrollRef.current = isAtBottom;
  };

  const grouped = useMemo(() => groupConsecutiveSpeakers(segments), [segments]);

  return (
    <div
      ref={scrollRef}
      onScroll={handleScroll}
      className="flex-1 overflow-y-auto rounded-lg border bg-card p-4"
    >
      {grouped.length === 0 ? (
        <p className="text-center text-muted-foreground">
          {isRecording ? "Listening..." : "Click Start to begin transcription"}
        </p>
      ) : (
        <div className="space-y-3">
          {grouped.map((group, i) => (
            <div key={`${group.startMs}-${i}`} className="flex gap-3">
              <div className="flex flex-col items-end pt-0.5">
                <span
                  className={`whitespace-nowrap text-xs font-semibold ${getSpeakerColor(group.speaker)}`}
                >
                  {group.speaker}
                </span>
                <span className="text-[10px] tabular-nums text-muted-foreground">
                  {formatTimestamp(group.startMs)}
                </span>
              </div>
              <p className="flex-1 text-sm leading-relaxed">{group.texts.join(" ")}</p>
            </div>
          ))}
          {isRecording && (
            <div className="flex items-center gap-2 text-muted-foreground">
              <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-red-500" />
              <span className="text-xs">Listening...</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
