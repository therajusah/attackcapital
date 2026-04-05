"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useOpfsBuffer } from "./use-opfs-buffer";

const SAMPLE_RATE = 16_000;
const BUFFER_SIZE = 4096;

function getWsUrl(): string {
  const serverUrl = process.env.NEXT_PUBLIC_SERVER_URL ?? "http://localhost:3000";
  const protocol = serverUrl.startsWith("https") ? "wss:" : "ws:";
  const host = serverUrl.replace(/^https?:\/\//, "");
  return `${protocol}//${host}/ws/transcribe`;
}

const WS_URL = getWsUrl();

export interface TranscriptSegment {
  speaker: string;
  text: string;
  startMs: number;
  endMs: number;
}

type ConnectionStatus = "disconnected" | "connecting" | "connected";

function resample(input: Float32Array, fromRate: number, toRate: number): Float32Array {
  if (fromRate === toRate) return new Float32Array(input);
  const ratio = fromRate / toRate;
  const length = Math.round(input.length / ratio);
  const output = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    const srcIndex = i * ratio;
    const low = Math.floor(srcIndex);
    const high = Math.min(low + 1, input.length - 1);
    const frac = srcIndex - low;
    output[i] = input[low] * (1 - frac) + input[high] * frac;
  }
  return output;
}

export function useTranscriptionWs() {
  const [isRecording, setIsRecording] = useState(false);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [segments, setSegments] = useState<TranscriptSegment[]>([]);
  const [speakerCount, setSpeakerCount] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>("disconnected");
  const [error, setError] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const startTimeRef = useRef(0);
  const sessionIdRef = useRef<string | null>(null);
  const chunkIndexRef = useRef(0);

  const { saveChunk, clearSession } = useOpfsBuffer();

  const cleanup = useCallback(() => {
    processorRef.current?.disconnect();
    streamRef.current?.getTracks().forEach((t) => t.stop());
    if (audioCtxRef.current?.state !== "closed") {
      audioCtxRef.current?.close();
    }
    if (timerRef.current) clearInterval(timerRef.current);

    processorRef.current = null;
    audioCtxRef.current = null;
    streamRef.current = null;
    timerRef.current = null;
  }, []);

  const start = useCallback(async () => {
    setError(null);
    setSegments([]);
    setSpeakerCount(0);
    setElapsed(0);
    setConnectionStatus("connecting");

    try {
      const mediaStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
      });

      const ws = new WebSocket(WS_URL);
      ws.binaryType = "arraybuffer";

      ws.onopen = () => {
        setConnectionStatus("connected");
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);

          if (msg.type === "session_started") {
            setSessionId(msg.sessionId);
            sessionIdRef.current = msg.sessionId;
            chunkIndexRef.current = 0;
          } else if (msg.type === "transcription") {
            setSegments((prev) => [...prev, ...msg.segments]);
            setSpeakerCount(msg.speakerCount);
          } else if (msg.type === "session_ended") {
            setIsRecording(false);
            setConnectionStatus("disconnected");
          } else if (msg.type === "error") {
            setError(msg.message);
          }
        } catch {
          // Ignore non-JSON messages
        }
      };

      ws.onclose = () => {
        setConnectionStatus("disconnected");
        setIsRecording(false);
        cleanup();
      };

      ws.onerror = () => {
        setError("WebSocket connection failed. Is the server running?");
        setConnectionStatus("disconnected");
        setIsRecording(false);
        cleanup();
      };

      wsRef.current = ws;

      const audioCtx = new AudioContext();
      const source = audioCtx.createMediaStreamSource(mediaStream);
      const processor = audioCtx.createScriptProcessor(BUFFER_SIZE, 1, 1);
      const nativeSampleRate = audioCtx.sampleRate;

      processor.onaudioprocess = (e) => {
        if (ws.readyState !== WebSocket.OPEN) return;

        const input = e.inputBuffer.getChannelData(0);
        const resampled = resample(input, nativeSampleRate, SAMPLE_RATE);

        const pcm = new Int16Array(resampled.length);
        for (let i = 0; i < resampled.length; i++) {
          const s = Math.max(-1, Math.min(1, resampled[i]));
          pcm[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
        }

        ws.send(pcm.buffer);

        // Save to OPFS for durability
        const currentChunkIndex = chunkIndexRef.current;
        chunkIndexRef.current++;
        if (sessionIdRef.current) {
          saveChunk(sessionIdRef.current, currentChunkIndex, pcm.buffer).catch(() => {
            // OPFS save non-critical — audio already sent via WebSocket
          });
        }
      };

      source.connect(processor);
      processor.connect(audioCtx.destination);

      streamRef.current = mediaStream;
      audioCtxRef.current = audioCtx;
      processorRef.current = processor;

      startTimeRef.current = Date.now();
      setIsRecording(true);

      timerRef.current = setInterval(() => {
        setElapsed((Date.now() - startTimeRef.current) / 1000);
      }, 100);
    } catch {
      setError("Failed to access microphone");
      setConnectionStatus("disconnected");
      cleanup();
    }
  }, [cleanup, saveChunk]);

  const stop = useCallback(() => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: "stop" }));
    }
    cleanup();
    setIsRecording(false);
    setConnectionStatus("disconnected");

    if (sessionIdRef.current) {
      clearSession(sessionIdRef.current).catch(() => {});
      sessionIdRef.current = null;
    }
  }, [cleanup, clearSession]);

  useEffect(() => {
    return () => {
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.close();
      }
      cleanup();
    };
  }, [cleanup]);

  return {
    isRecording,
    sessionId,
    segments,
    speakerCount,
    elapsed,
    connectionStatus,
    error,
    start,
    stop,
  };
}
