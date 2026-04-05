const WAV_HEADER_SIZE = 44;
const SAMPLE_RATE = 16_000;
const BYTES_PER_SAMPLE = 2;
const BYTES_PER_SECOND = SAMPLE_RATE * BYTES_PER_SAMPLE;
const WINDOW_DURATION_SECONDS = 30;
const WINDOW_SIZE_BYTES = WINDOW_DURATION_SECONDS * BYTES_PER_SECOND;
const PROCESS_INTERVAL_SECONDS = 5;
const PROCESS_THRESHOLD_BYTES = PROCESS_INTERVAL_SECONDS * BYTES_PER_SECOND;

/**
 * Sliding window audio buffer that keeps only the last 30s of audio in memory.
 * Tracks the absolute byte offset to compute correct timestamps.
 * Returns only the NEW (non-overlapping) portion's time range for deduplication.
 */
export class AudioBuffer {
  private buffer: Uint8Array = new Uint8Array(0);
  private absoluteOffset = 0;
  private lastProcessedEndByte = 0;

  append(pcmData: Uint8Array): void {
    const newBuffer = new Uint8Array(this.buffer.length + pcmData.length);
    newBuffer.set(this.buffer);
    newBuffer.set(pcmData, this.buffer.length);
    this.buffer = newBuffer;

    // Prune: keep only the last WINDOW_SIZE_BYTES + margin
    const maxRetain = WINDOW_SIZE_BYTES + PROCESS_THRESHOLD_BYTES;
    if (this.buffer.length > maxRetain) {
      const excess = this.buffer.length - WINDOW_SIZE_BYTES;
      this.buffer = this.buffer.slice(excess);
      this.absoluteOffset += excess;
    }
  }

  hasEnoughForProcessing(): boolean {
    const currentAbsoluteEnd = this.absoluteOffset + this.buffer.length;
    return currentAbsoluteEnd - this.lastProcessedEndByte >= PROCESS_THRESHOLD_BYTES;
  }

  /**
   * Returns the full window (up to 30s) for whisper context, plus the
   * NEW segment time range (only the unprocessed portion) for deduplication.
   */
  extractWindow(): {
    wavBuffer: ArrayBuffer;
    windowStartMs: number;
    windowEndMs: number;
    newSegmentStartMs: number;
    newSegmentEndMs: number;
  } {
    const windowPcm = this.buffer;
    const windowAbsStart = this.absoluteOffset;
    const windowAbsEnd = this.absoluteOffset + this.buffer.length;

    // The NEW audio starts where we last stopped processing
    const newStartByte = Math.max(this.lastProcessedEndByte, windowAbsStart);
    this.lastProcessedEndByte = windowAbsEnd;

    const windowStartMs = Math.round((windowAbsStart / BYTES_PER_SECOND) * 1000);
    const windowEndMs = Math.round((windowAbsEnd / BYTES_PER_SECOND) * 1000);
    const newSegmentStartMs = Math.round((newStartByte / BYTES_PER_SECOND) * 1000);
    const newSegmentEndMs = windowEndMs;

    const wavBuffer = this.encodeWav(windowPcm);
    return { wavBuffer, windowStartMs, windowEndMs, newSegmentStartMs, newSegmentEndMs };
  }

  extractFinal(): {
    wavBuffer: ArrayBuffer;
    windowStartMs: number;
    windowEndMs: number;
    newSegmentStartMs: number;
    newSegmentEndMs: number;
  } | null {
    if (this.buffer.length === 0) return null;

    const windowAbsStart = this.absoluteOffset;
    const windowAbsEnd = this.absoluteOffset + this.buffer.length;
    const newStartByte = Math.max(this.lastProcessedEndByte, windowAbsStart);

    // If everything was already processed, nothing new to flush
    if (newStartByte >= windowAbsEnd) return null;

    const windowStartMs = Math.round((windowAbsStart / BYTES_PER_SECOND) * 1000);
    const windowEndMs = Math.round((windowAbsEnd / BYTES_PER_SECOND) * 1000);
    const newSegmentStartMs = Math.round((newStartByte / BYTES_PER_SECOND) * 1000);
    const newSegmentEndMs = windowEndMs;

    const wavBuffer = this.encodeWav(this.buffer);
    return { wavBuffer, windowStartMs, windowEndMs, newSegmentStartMs, newSegmentEndMs };
  }

  getTotalDurationMs(): number {
    return Math.round(((this.absoluteOffset + this.buffer.length) / BYTES_PER_SECOND) * 1000);
  }

  clear(): void {
    this.buffer = new Uint8Array(0);
    this.absoluteOffset = 0;
    this.lastProcessedEndByte = 0;
  }

  private encodeWav(pcmData: Uint8Array): ArrayBuffer {
    const buffer = new ArrayBuffer(WAV_HEADER_SIZE + pcmData.length);
    const view = new DataView(buffer);

    const writeStr = (offset: number, str: string) => {
      for (let i = 0; i < str.length; i++) {
        view.setUint8(offset + i, str.charCodeAt(i));
      }
    };

    writeStr(0, "RIFF");
    view.setUint32(4, 36 + pcmData.length, true);
    writeStr(8, "WAVE");
    writeStr(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, SAMPLE_RATE, true);
    view.setUint32(28, BYTES_PER_SECOND, true);
    view.setUint16(32, BYTES_PER_SAMPLE, true);
    view.setUint16(34, 16, true);
    writeStr(36, "data");
    view.setUint32(40, pcmData.length, true);

    new Uint8Array(buffer, WAV_HEADER_SIZE).set(pcmData);

    return buffer;
  }
}
