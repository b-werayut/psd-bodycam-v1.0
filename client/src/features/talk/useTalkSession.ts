import { useCallback, useEffect, useRef, useState } from 'react';
import { apiErrorCode } from '@/lib/apiError';

import type { PcmFrame } from './audio/pcm';
import { createTalkAudio, type TalkAudio } from './audio/talkAudio';
import { openTalkSocket, TALK_CLOSE_CODE, talkApi, type TalkStartResponse } from './talk.api';
import {
  isTalkReadyMessage,
  isTalkRetryLaterError,
  MIC_CONSTRAINTS,
  micErrorKey,
  startFailureNotice,
  talkEndedNotice,
  uplinkFrameSamples,
  type TalkNotice,
} from './talkRules';

export type TalkState =
  | 'idle'
  | 'requesting-mic'
  | 'connecting'
  | 'active'
  | 'ending'
  | 'ended'
  | 'error';

export type TalkSession = {
  state: TalkState;
  notice: TalkNotice | null;
  elapsedSeconds: number;
  maxSeconds: number | null;
  muted: boolean;
  micLevel: number;
  readLevel: () => number;
  start: (token?: string) => void;
  hangUp: () => void;
  stop: () => void;
  toggleMute: () => void;
};

export const TALK_READY_TIMEOUT_MS = 30_000;

const LEVEL_EVERY_FRAMES = 5;

const STARTABLE: ReadonlySet<TalkState> = new Set<TalkState>(['idle', 'ended', 'error']);

export function isTalkBusy(state: TalkState): boolean {
  return !STARTABLE.has(state);
}

type Call = {
  streamToken: string;
  audio: TalkAudio;
  stream: MediaStream | null;
  talkId: string | null;
  maxSeconds: number | null;
  frameBytes: number;
  socket: WebSocket | null;
  ready: boolean;
  readyTimer: number | undefined;
  clockTimer: number | null;
  levelPeak: number;
  levelFrames: number;
};

type RestStop = 'await' | 'background' | 'keepalive' | 'none';

function releaseCall(call: Call): void {
  call.ready = false;
  window.clearTimeout(call.readyTimer);
  if (call.clockTimer !== null) window.clearInterval(call.clockTimer);
  call.readyTimer = undefined;
  call.clockTimer = null;
  call.stream?.getTracks().forEach((track) => track.stop());
  call.audio.close();
  if (call.socket) {
    call.socket.onmessage = null;
    call.socket.onclose = null;
  }
}

async function teardownCall(call: Call, restStop: RestStop): Promise<void> {
  releaseCall(call);
  const talkId = call.talkId;
  if (talkId && restStop === 'await') {
    await Promise.resolve(talkApi.stop(talkId)).catch(() => undefined);
  } else if (talkId && restStop === 'background') {
    void Promise.resolve(talkApi.stop(talkId)).catch(() => undefined);
  } else if (talkId && restStop === 'keepalive') {
    talkApi.stopOnUnload(talkId);
  }
  const socket = call.socket;
  if (socket && socket.readyState !== WebSocket.CLOSING && socket.readyState !== WebSocket.CLOSED) {
    socket.close(TALK_CLOSE_CODE.NORMAL);
  }
}

export function useTalkSession(streamSessionToken: string | null, onDeviceBusy?: () => void): TalkSession {
  const [state, setState] = useState<TalkState>('idle');
  const [notice, setNotice] = useState<TalkNotice | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [maxSeconds, setMaxSeconds] = useState<number | null>(null);
  const [muted, setMuted] = useState(false);
  const [micLevel, setMicLevel] = useState(0);

  const callRef = useRef<Call | null>(null);
  const stateRef = useRef<TalkState>('idle');
  const mutedRef = useRef(false);
  const liveLevelRef = useRef(0);

  const moveTo = useCallback((next: TalkState) => {
    stateRef.current = next;
    setState(next);
  }, []);

  const finish = useCallback(
    (call: Call, next: TalkNotice | null, final: 'idle' | 'ended' | 'error', restStop: RestStop) => {
      if (callRef.current !== call) return;
      callRef.current = null;
      setMicLevel(0);
      if (restStop === 'await') {
        moveTo('ending');
        void teardownCall(call, restStop).then(() => {
          setNotice(next);
          moveTo(final);
        });
        return;
      }
      void teardownCall(call, restStop);
      setNotice(next);
      moveTo(final);
    },
    [moveTo],
  );

  const start = useCallback((token = streamSessionToken) => {
    if (!token || callRef.current || !STARTABLE.has(stateRef.current)) return;

    const call: Call = {
      streamToken: token,
      audio: createTalkAudio(),
      stream: null,
      talkId: null,
      maxSeconds: null,
      frameBytes: 0,
      socket: null,
      ready: false,
      readyTimer: undefined,
      clockTimer: null,
      levelPeak: 0,
      levelFrames: 0,
    };
    callRef.current = call;
    const current = () => callRef.current === call;
    mutedRef.current = false;
    liveLevelRef.current = 0;
    setMuted(false);
    setNotice(null);
    setElapsedSeconds(0);
    setMicLevel(0);
    setMaxSeconds(null);
    moveTo('requesting-mic');

    const sendFrame = (frame: PcmFrame) => {
      const socket = call.socket;
      if (!call.ready || !socket || socket.readyState !== WebSocket.OPEN) return;
      if (frame.bytes.byteLength !== call.frameBytes) return;
      socket.send(frame.bytes);
      liveLevelRef.current = frame.peak;
      call.levelPeak = Math.max(call.levelPeak, frame.peak);
      call.levelFrames += 1;
      if (call.levelFrames >= LEVEL_EVERY_FRAMES) {
        setMicLevel(call.levelPeak);
        call.levelPeak = 0;
        call.levelFrames = 0;
      }
    };

    const onMessage = (event: MessageEvent<unknown>) => {
      if (typeof event.data === 'string') {
        if (call.ready || !isTalkReadyMessage(event.data)) return;
        call.ready = true;
        window.clearTimeout(call.readyTimer);
        call.readyTimer = undefined;
        const readyAt = Date.now();
        call.clockTimer = window.setInterval(() => {
          setElapsedSeconds(Math.floor((Date.now() - readyAt) / 1000));
        }, 1000);
        moveTo('active');
        return;
      }
      if (call.ready && event.data instanceof ArrayBuffer) call.audio.play(event.data);
    };

    const onClose = (event: CloseEvent) => {
      const wasActive = call.ready;
      finish(
        call,
        talkEndedNotice(event.code, call.maxSeconds ?? 0),
        wasActive ? 'ended' : 'error',
        event.code === TALK_CLOSE_CODE.NETWORK || (event.code === TALK_CLOSE_CODE.TICKET && !wasActive)
          ? 'background'
          : 'none',
      );
    };

    void (async () => {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia(MIC_CONSTRAINTS);
      } catch (error) {
        finish(call, { key: micErrorKey(error) }, 'error', 'none');
        return;
      }
      if (!current()) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      call.stream = stream;
      moveTo('connecting');

      let session: TalkStartResponse;
      try {
        session = await talkApi.start(token);
      } catch (error) {
        if (current() && onDeviceBusy && apiErrorCode(error) === 'TALK_DEVICE_BUSY') {
          finish(call, null, 'idle', 'none');
          onDeviceBusy();
          return;
        }
        finish(
          call,
          startFailureNotice(error),
          isTalkRetryLaterError(error) ? 'idle' : 'error',
          'none',
        );
        return;
      }
      if (!current()) {
        void Promise.resolve(talkApi.stop(session.talkSessionId)).catch(() => undefined);
        return;
      }
      call.talkId = session.talkSessionId;
      call.maxSeconds = session.maxSeconds;
      setMaxSeconds(session.maxSeconds);
      const frameSamples = uplinkFrameSamples(session);
      call.frameBytes = frameSamples * 2;

      try {
        await call.audio.connect(stream, {
          uplinkSampleRate: session.uplinkSampleRate,
          downlinkSampleRate: session.downlinkSampleRate,
          frameSamples,
          onFrame: sendFrame,
        });
      } catch {
        finish(call, { key: 'talk.error.audio' }, 'error', 'background');
        return;
      }
      if (!current()) return;

      const socket = openTalkSocket(session.wsUrl);
      socket.onmessage = onMessage;
      socket.onclose = onClose;
      call.socket = socket;
      call.readyTimer = window.setTimeout(() => {
        finish(call, { key: 'talk.error.timeout' }, 'error', 'background');
      }, TALK_READY_TIMEOUT_MS);
    })();
  }, [streamSessionToken, finish, moveTo, onDeviceBusy]);

  const hangUp = useCallback(() => {
    const call = callRef.current;
    if (call) finish(call, { key: 'talk.ended.1000' }, 'ended', 'await');
  }, [finish]);

  const toggleMute = useCallback(() => {
    const stream = callRef.current?.stream;
    if (!stream) return;
    const next = !mutedRef.current;
    mutedRef.current = next;
    stream.getAudioTracks().forEach((track) => {
      track.enabled = !next;
    });
    setMuted(next);
  }, []);

  useEffect(() => {
    const call = callRef.current;
    if (call && call.streamToken !== streamSessionToken) {
      finish(call, { key: 'talk.ended.4006' }, 'ended', 'await');
    }
  }, [streamSessionToken, finish]);

  useEffect(() => {
    const abandon = (): boolean => {
      const call = callRef.current;
      if (!call) return false;
      callRef.current = null;
      void teardownCall(call, 'keepalive');
      return true;
    };
    const onPageHide = () => {
      if (!abandon()) return;
      setMicLevel(0);
      setNotice({ key: 'talk.ended.1000' });
      moveTo('ended');
    };
    window.addEventListener('pagehide', onPageHide);
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      abandon();
    };
  }, [moveTo]);

  const readLevel = useCallback(() => (callRef.current ? liveLevelRef.current : 0), []);

  return {
    state,
    notice,
    elapsedSeconds,
    maxSeconds,
    muted,
    micLevel,
    readLevel,
    start,
    hangUp,
    stop: hangUp,
    toggleMute,
  };
}
