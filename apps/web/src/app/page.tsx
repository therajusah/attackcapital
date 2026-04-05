"use client";

import { Mic, Square } from "lucide-react";

import { Button } from "@my-better-t-app/ui/components/button";
import { TranscriptView } from "@/components/transcript-view";
import { SessionList } from "@/components/session-list";
import { useTranscriptionWs } from "@/hooks/use-transcription-ws";

function formatElapsed(seconds: number): string {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export default function TranscriptionPage() {
  const { isRecording, segments, speakerCount, elapsed, connectionStatus, error, start, stop } =
    useTranscriptionWs();

  return (
    <div className="container mx-auto flex h-full max-w-4xl gap-4 px-4 py-4">
      {/* Main transcription area */}
      <div className="flex flex-1 flex-col gap-4">
        {/* Header controls */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Button
              size="lg"
              variant={isRecording ? "destructive" : "default"}
              className="gap-2"
              onClick={isRecording ? stop : start}
              disabled={connectionStatus === "connecting"}
            >
              {isRecording ? (
                <>
                  <Square className="size-4" />
                  Stop
                </>
              ) : (
                <>
                  <Mic className="size-4" />
                  {connectionStatus === "connecting" ? "Connecting..." : "Start"}
                </>
              )}
            </Button>

            {isRecording && (
              <div className="flex items-center gap-2">
                <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-red-500" />
                <span className="font-mono text-lg tabular-nums">{formatElapsed(elapsed)}</span>
              </div>
            )}
          </div>

          {speakerCount > 0 && (
            <span className="text-sm text-muted-foreground">
              {speakerCount} speaker{speakerCount > 1 ? "s" : ""} detected
            </span>
          )}
        </div>

        {/* Error display */}
        {error && (
          <div className="rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {error}
          </div>
        )}

        {/* Live transcript */}
        <TranscriptView segments={segments} isRecording={isRecording} />
      </div>

      {/* Sidebar */}
      <div className="hidden w-72 shrink-0 lg:block">
        <SessionList />
      </div>
    </div>
  );
}
