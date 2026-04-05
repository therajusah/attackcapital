"use client";

import { useCallback, useRef } from "react";

const OPFS_DIR_NAME = "transcription-chunks";

export function useOpfsBuffer() {
  const dirHandleRef = useRef<FileSystemDirectoryHandle | null>(null);

  const getDir = useCallback(async (): Promise<FileSystemDirectoryHandle> => {
    if (dirHandleRef.current) return dirHandleRef.current;

    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle(OPFS_DIR_NAME, { create: true });
    dirHandleRef.current = dir;
    return dir;
  }, []);

  const saveChunk = useCallback(
    async (sessionId: string, chunkIndex: number, data: ArrayBuffer): Promise<void> => {
      const dir = await getDir();
      const fileName = `${sessionId}_${String(chunkIndex).padStart(6, "0")}.pcm`;
      const fileHandle = await dir.getFileHandle(fileName, { create: true });
      const writable = await fileHandle.createWritable();
      await writable.write(data);
      await writable.close();
    },
    [getDir],
  );

  const removeChunk = useCallback(
    async (sessionId: string, chunkIndex: number): Promise<void> => {
      const dir = await getDir();
      const fileName = `${sessionId}_${String(chunkIndex).padStart(6, "0")}.pcm`;
      try {
        await dir.removeEntry(fileName);
      } catch {
        // File already removed
      }
    },
    [getDir],
  );

  const getUnackedChunks = useCallback(
    async (sessionId: string): Promise<Array<{ chunkIndex: number; data: ArrayBuffer }>> => {
      const dir = await getDir();
      const prefix = `${sessionId}_`;
      const chunks: Array<{ chunkIndex: number; data: ArrayBuffer }> = [];

      for await (const [name, handle] of dir.entries()) {
        if (name.startsWith(prefix) && handle.kind === "file") {
          const file = await (handle as FileSystemFileHandle).getFile();
          const data = await file.arrayBuffer();
          const indexStr = name.replace(prefix, "").replace(".pcm", "");
          chunks.push({
            chunkIndex: Number.parseInt(indexStr, 10),
            data,
          });
        }
      }

      chunks.sort((a, b) => a.chunkIndex - b.chunkIndex);
      return chunks;
    },
    [getDir],
  );

  const clearSession = useCallback(
    async (sessionId: string): Promise<void> => {
      const dir = await getDir();
      const prefix = `${sessionId}_`;
      const toDelete: string[] = [];

      for await (const [name] of dir.entries()) {
        if (name.startsWith(prefix)) {
          toDelete.push(name);
        }
      }

      for (const name of toDelete) {
        await dir.removeEntry(name);
      }
    },
    [getDir],
  );

  return { saveChunk, removeChunk, getUnackedChunks, clearSession };
}
