"use client";

import { useCallback, useEffect, useState } from "react";
import { Trash2 } from "lucide-react";

import { Button } from "@my-better-t-app/ui/components/button";

const API_URL = process.env.NEXT_PUBLIC_SERVER_URL ?? "http://localhost:3000";

interface Session {
  id: string;
  title: string | null;
  startedAt: string;
  durationSeconds: number | null;
  speakerCount: number | null;
  status: string;
}

interface SessionDetail {
  session: Session;
  segments: Array<{
    speakerLabel: string;
    text: string;
    startTimeMs: number;
  }>;
}

function formatDuration(seconds: number): string {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}

function formatDate(dateStr: string): string {
  const date = new Date(dateStr);
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export function SessionList() {
  const [sessionsList, setSessions] = useState<Session[]>([]);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<SessionDetail | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const fetchSessions = useCallback(async () => {
    try {
      const res = await fetch(`${API_URL}/api/sessions`);
      if (!res.ok) return;
      const data = await res.json();
      setSessions(data.sessions);
    } catch {
      // Server might not be running
    }
  }, []);

  useEffect(() => {
    fetchSessions();
  }, [fetchSessions]);

  const toggleExpand = async (id: string) => {
    if (expandedId === id) {
      setExpandedId(null);
      setDetail(null);
      return;
    }

    setExpandedId(id);
    setIsLoading(true);
    try {
      const res = await fetch(`${API_URL}/api/sessions/${id}`);
      if (res.ok) {
        const data = await res.json();
        setDetail(data);
      }
    } catch {
      // Ignore fetch errors
    } finally {
      setIsLoading(false);
    }
  };

  const deleteSession = async (id: string) => {
    try {
      await fetch(`${API_URL}/api/sessions/${id}`, { method: "DELETE" });
      setSessions((prev) => prev.filter((s) => s.id !== id));
      if (expandedId === id) {
        setExpandedId(null);
        setDetail(null);
      }
    } catch {
      // Ignore delete errors
    }
  };

  if (sessionsList.length === 0) {
    return (
      <div className="rounded-lg border bg-card p-4">
        <h3 className="mb-2 text-sm font-medium">Past Sessions</h3>
        <p className="text-xs text-muted-foreground">No recordings yet</p>
      </div>
    );
  }

  return (
    <div className="rounded-lg border bg-card p-4">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-sm font-medium">Past Sessions</h3>
        <Button variant="ghost" size="icon-xs" onClick={fetchSessions}>
          Refresh
        </Button>
      </div>
      <div className="space-y-2">
        {sessionsList.map((session) => (
          <div key={session.id} className="rounded-md border border-border/50">
            <button
              type="button"
              className="flex w-full items-center justify-between px-3 py-2 text-left text-xs hover:bg-muted/50"
              onClick={() => toggleExpand(session.id)}
            >
              <div className="flex flex-col gap-0.5">
                <span className="font-medium">
                  {session.title ?? formatDate(session.startedAt)}
                </span>
                <span className="text-muted-foreground">
                  {session.durationSeconds
                    ? formatDuration(session.durationSeconds)
                    : "In progress"}
                  {session.speakerCount
                    ? ` \u00B7 ${session.speakerCount} speaker${session.speakerCount > 1 ? "s" : ""}`
                    : ""}
                </span>
              </div>
              <Button
                variant="ghost"
                size="icon-xs"
                onClick={(e) => {
                  e.stopPropagation();
                  deleteSession(session.id);
                }}
              >
                <Trash2 className="size-3" />
              </Button>
            </button>

            {expandedId === session.id && (
              <div className="border-t border-border/50 px-3 py-2">
                {isLoading ? (
                  <p className="text-xs text-muted-foreground">Loading...</p>
                ) : detail ? (
                  <div className="max-h-48 space-y-1 overflow-y-auto text-xs">
                    {detail.segments.map((seg, i) => (
                      <p key={`${seg.startTimeMs}-${i}`}>
                        <span className="font-medium">[{seg.speakerLabel}]</span> {seg.text}
                      </p>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">No transcript data</p>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
