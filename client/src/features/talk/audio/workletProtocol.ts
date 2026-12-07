import type { PcmFrame } from './pcm';

export const TALK_PROCESSOR = { capture: 'talk-capture', playback: 'talk-playback' } as const;

export type CaptureProcessorOptions = { targetRate: number; frameSamples: number };

export type PlaybackProcessorOptions = { sourceRate: number };

function isObject(value: unknown): value is object {
  return typeof value === 'object' && value !== null;
}

export function captureProcessorOptions(value: unknown): CaptureProcessorOptions {
  if (!isObject(value) || !('targetRate' in value) || typeof value.targetRate !== 'number' ||
      !('frameSamples' in value) || typeof value.frameSamples !== 'number') {
    throw new TypeError('Invalid capture processor options');
  }
  return { targetRate: value.targetRate, frameSamples: value.frameSamples };
}

export function playbackProcessorOptions(value: unknown): PlaybackProcessorOptions {
  if (!isObject(value) || !('sourceRate' in value) || typeof value.sourceRate !== 'number') {
    throw new TypeError('Invalid playback processor options');
  }
  return { sourceRate: value.sourceRate };
}

export function isPcmFrame(value: unknown): value is PcmFrame {
  return isObject(value) && 'bytes' in value && value.bytes instanceof ArrayBuffer &&
    'peak' in value && typeof value.peak === 'number' && Number.isFinite(value.peak);
}
