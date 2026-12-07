import { AxiosError } from 'axios';
import { z } from 'zod';

import type { TranslationKey } from '@/i18n/locales/th';
import type { TranslationParams } from '@/i18n/types';
import { apiErrorCode, backendMessage } from '@/lib/apiError';
import { TALK_CLOSE_CODE } from './talk.api';

export const TALK_PERMISSION = 'streaming:talk';

export const MIC_CONSTRAINTS: MediaStreamConstraints = {
  audio: {
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true,
    channelCount: 1,
  },
};

export type TalkNotice = { key: TranslationKey; params?: TranslationParams } | { text: string };

const ENDED_KEY: Record<number, TranslationKey> = {
  [TALK_CLOSE_CODE.NORMAL]: 'talk.ended.1000',
  [TALK_CLOSE_CODE.NETWORK]: 'talk.ended.1006',
  [TALK_CLOSE_CODE.FRAME]: 'talk.ended.1008',
  [TALK_CLOSE_CODE.MAX_DURATION]: 'talk.ended.4001',
  [TALK_CLOSE_CODE.IDLE]: 'talk.ended.4002',
  [TALK_CLOSE_CODE.VENDOR_ENDED]: 'talk.ended.4003',
  [TALK_CLOSE_CODE.STOPPED]: 'talk.ended.4004',
  [TALK_CLOSE_CODE.VENDOR_ERROR]: 'talk.ended.4005',
  [TALK_CLOSE_CODE.POLICY]: 'talk.ended.4006',
  [TALK_CLOSE_CODE.TICKET]: 'talk.ended.4401',
};

export function talkEndedKey(code: number): TranslationKey {
  return ENDED_KEY[code] ?? 'talk.ended.other';
}

export function maxMinutesLabel(seconds: number): string {
  const minutes = seconds / 60;
  return Number.isInteger(minutes) ? String(minutes) : minutes.toFixed(1);
}

export function talkEndedNotice(code: number, maxSeconds: number): TalkNotice {
  const key = talkEndedKey(code);
  return code === TALK_CLOSE_CODE.MAX_DURATION
    ? { key, params: { n: maxMinutesLabel(maxSeconds) } }
    : { key };
}

export function formatTalkClock(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(seconds / 60);
  return `${String(minutes).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

export function formatPillClock(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

export function micErrorKey(error: unknown): TranslationKey {
  const name =
    typeof error === 'object' && error !== null && 'name' in error
      ? String(error.name)
      : '';
  switch (name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'talk.mic.notAllowed';
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'talk.mic.notFound';
    case 'NotReadableError':
    case 'AbortError':
      return 'talk.mic.notReadable';
    default:
      return 'talk.mic.failed';
  }
}

export function startFailureNotice(error: unknown): TalkNotice {
  const text = backendMessage(error);
  if (text) return { text };
  if (
    error instanceof AxiosError &&
    (error.code === AxiosError.ECONNABORTED || error.code === AxiosError.ETIMEDOUT)
  ) {
    return { key: 'talk.error.timeout' };
  }
  return { key: 'talk.error.start' };
}

const RETRY_LATER_CODES: ReadonlySet<string> = new Set([
  'TALK_DEVICE_BUSY',
  'TALK_USER_BUSY',
  'TALK_ALREADY_STARTING',
]);

export function isTalkRetryLaterError(error: unknown): boolean {
  if (!(error instanceof AxiosError) || error.response?.status !== 409) return false;
  const code = apiErrorCode(error);
  return code !== null && RETRY_LATER_CODES.has(code);
}

type TalkCapabilityScope = {
  isSecureContext?: boolean;
  navigator?: { mediaDevices?: { getUserMedia?: unknown } };
  AudioWorkletNode?: unknown;
};

export function browserSupportsTalk(scope: TalkCapabilityScope): boolean {
  return (
    scope.isSecureContext === true &&
    typeof scope.navigator?.mediaDevices?.getUserMedia === 'function' &&
    typeof scope.AudioWorkletNode === 'function'
  );
}

export function talkBlockerOf(input: {
  canTalk: boolean;
  supported: boolean;
  liveReady: boolean;
  targetMissing?: boolean;
}): TranslationKey | null {
  if (!input.canTalk) return 'talk.blocked.permission';
  if (!input.supported) return 'talk.blocked.unsupported';
  if (input.targetMissing) return 'talk.blocked.noCamera';
  if (!input.liveReady) return 'talk.blocked.waitingLive';
  return null;
}

export function uplinkFrameSamples(session: { uplinkSampleRate: number; frameMs: number }): number {
  return Math.round((session.uplinkSampleRate * session.frameMs) / 1000);
}

const readyMessageSchema = z.object({ type: z.literal('ready') });

export function isTalkReadyMessage(data: string): boolean {
  try {
    const message: unknown = JSON.parse(data);
    return readyMessageSchema.safeParse(message).success;
  } catch {
    return false;
  }
}
