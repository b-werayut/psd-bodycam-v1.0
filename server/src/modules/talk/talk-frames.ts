import type { RawData } from 'ws';
import {
  TALK_MAX_FRAMES_PER_WINDOW,
  TALK_MAX_PAYLOAD_BYTES,
  TALK_RATE_WINDOW_MS,
} from './talk-constants';

export type FrameVerdict = 'ok' | 'size' | 'rate';

export function uplinkFrameBytes(sampleRate: number, frameMs: number): number {
  return Math.round((sampleRate * frameMs) / 1000) * 2;
}

export class UplinkFrameGuard {
  private windowStartedAt = Number.NEGATIVE_INFINITY;
  private framesInWindow = 0;

  constructor(
    private readonly expectedBytes: number,
    private readonly maxFramesPerWindow: number = TALK_MAX_FRAMES_PER_WINDOW,
    private readonly windowMs: number = TALK_RATE_WINDOW_MS,
  ) {}

  check(byteLength: number, nowMs: number): FrameVerdict {
    if (byteLength !== this.expectedBytes) return 'size';
    if (nowMs - this.windowStartedAt >= this.windowMs) {
      this.windowStartedAt = nowMs;
      this.framesInWindow = 0;
    }
    this.framesInWindow += 1;
    return this.framesInWindow > this.maxFramesPerWindow ? 'rate' : 'ok';
  }
}

export function isValidDownlinkFrame(byteLength: number): boolean {
  return byteLength > 0 && byteLength % 2 === 0 && byteLength <= TALK_MAX_PAYLOAD_BYTES;
}

export function rawDataToBuffer(data: RawData): Buffer {
  if (Buffer.isBuffer(data)) return data;
  if (Array.isArray(data)) return Buffer.concat(data);
  return Buffer.from(data);
}
