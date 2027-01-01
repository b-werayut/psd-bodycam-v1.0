import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type HlsType from 'hls.js';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AxiosError } from 'axios';
import { Eye, Loader2, ShieldAlert, TriangleAlert, VideoOff } from 'lucide-react';
import { toast } from 'sonner';

import { actionToast } from '@/components/ui/action-toast';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { useLanguage } from '@/i18n/useLanguage';
import { backendMessage } from '@/lib/apiError';
import { cn } from '@/lib/utils';
import { useRealtime } from '@/providers/RealtimeProvider';
import {
  canPlayNativeHls,
  hasMediaSource,
  playbackErrorText,
  playbackMode,
  type LiveTarget,
} from '../livePlayer';
import {
  STREAM_END_REASON,
  STREAM_STATUS,
  streamingApi,
  type LiveSession,
} from '../streaming.api';
import { forgetStream, settlePendingStops, stopStream, stopStreamOnPageHide, trackStream } from '../streamStops';

export function StreamPlayer({
  device,
  playback,
  className,
  onSessionChange,
  forceMuted = false,
  nativeControls = true,
  compact = false,
  fill = false,
  hideIdleHint = false,
  hideAuditNotice = false,
  metadataAction,
  statusSlot,
  quietErrors = false,
  errorFeedback = 'inline',
}: {
  device: LiveTarget;
  playback?: { startAt: string; endAt: string };
  className?: string;
  onSessionChange?: (session: LiveSession | null) => void;
  forceMuted?: boolean;
  nativeControls?: boolean;
  compact?: boolean;
  fill?: boolean;
  hideIdleHint?: boolean;
  hideAuditNotice?: boolean;
  metadataAction?: ReactNode;
  statusSlot?: HTMLElement | null | undefined;
  quietErrors?: boolean;
  errorFeedback?: 'inline' | 'toast';
}) {
  const { t } = useLanguage();
  const queryClient = useQueryClient();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [session, setSession] = useState<LiveSession | null>(null);
  const [mediaReady, setMediaReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [playbackError, setPlaybackError] = useState<string | null>(null);
  const [quotaFull, setQuotaFull] = useState(false);
  const [ended, setEnded] = useState(false);
  const tokenRef = useRef<string | null>(null);
  const mounted = useRef(false);
  const frameRequestRef = useRef<{ video: HTMLVideoElement; id: number } | null>(null);

  const markMediaReady = () => {
    const video = videoRef.current;
    if (!video || mediaReady || frameRequestRef.current) return;

    if (typeof video.requestVideoFrameCallback === 'function') {
      const id = video.requestVideoFrameCallback(() => {
        frameRequestRef.current = null;
        setMediaReady(true);
      });
      frameRequestRef.current = { video, id };
      return;
    }

    setMediaReady(true);
  };

  const sessions = useQuery({
    queryKey: ['streamSessions'],
    queryFn: streamingApi.mySessions,
    staleTime: 0,
    gcTime: 0,
    enabled: !compact,
  });

  const start = useMutation({
    mutationFn: async () => {
      await settlePendingStops();
      return playback
        ? streamingApi.startPlayback({
            DeviceCode: device.deviceCode,
            StartAt: playback.startAt,
            EndAt: playback.endAt,
          })
        : streamingApi.startLive({ DeviceCode: device.deviceCode });
    },
    onSuccess: (data) => {
      trackStream(data.sessionToken);
      if (!mounted.current) {
        void stopStream(data.sessionToken);
        return;
      }
      setError(null);
      setQuotaFull(false);
      setMediaReady(false);
      setSession(data);
      tokenRef.current = data.sessionToken;
      void queryClient.invalidateQueries({ queryKey: ['streamSessions'] });
    },
    onError: (startError) => {
      setError(backendMessage(startError) ?? t('streaming.startFailed'));
      setQuotaFull(startError instanceof AxiosError && startError.response?.status === 429);
      void queryClient.invalidateQueries({ queryKey: ['streamSessions'] });
    },
  });

  const requested = useRef(false);
  useEffect(() => {
    mounted.current = true;
    if (requested.current) return;
    requested.current = true;
    start.mutate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    return () => {
      mounted.current = false;
      const frameRequest = frameRequestRef.current;
      frameRequestRef.current = null;
      if (frameRequest && typeof frameRequest.video.cancelVideoFrameCallback === 'function') {
        frameRequest.video.cancelVideoFrameCallback(frameRequest.id);
      }

      const token = tokenRef.current;
      tokenRef.current = null;
      if (!token) return;
      void stopStream(token).then(() =>
        queryClient.invalidateQueries({ queryKey: ['streamSessions'] }),
      );
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onPageHide = () => {
      const token = tokenRef.current;
      if (!token) return;
      tokenRef.current = null;
      stopStreamOnPageHide(token);
    };
    window.addEventListener('pagehide', onPageHide);
    return () => window.removeEventListener('pagehide', onPageHide);
  }, []);

  const { subscribe } = useRealtime();
  useEffect(() => {
    if (!session) return;
    return subscribe('stream:status', (event) => {
      if (event.sessionToken !== session.sessionToken) return;
      if (event.status !== STREAM_STATUS.ENDED) return;
      forgetStream(event.sessionToken);
      tokenRef.current = null;
      setEnded(true);
      setPlaybackError(
        t(
          event.endReason === STREAM_END_REASON.POLICY_DISABLED
            ? 'streaming.endedByPolicy'
            : 'streaming.endedRemotely',
        ),
      );
    });
  }, [session, subscribe, t]);

  const liveSession = !playback && session && mediaReady && !ended && !playbackError ? session : null;
  useEffect(() => {
    onSessionChange?.(liveSession);
  }, [liveSession, onSessionChange]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !session) return;

    let player: HlsType | null = null;
    let cancelled = false;
    const failWith = (detail: string | undefined) =>
      setPlaybackError((shown) => shown ?? playbackErrorText(t('streaming.playbackFailed'), detail));
    const onNativeError = () => failWith(video.error?.message);

    void (async () => {
      const Hls = hasMediaSource(window) ? (await import('hls.js')).default : null;
      if (cancelled) return;
      const mode = playbackMode({
        canPlayNativeHls: canPlayNativeHls(video),
        hlsJsSupported: Hls?.isSupported() ?? false,
      });
      if (mode === 'none') {
        setPlaybackError(t('streaming.unsupported'));
        return;
      }

      if (mode === 'native' || !Hls) {
        video.addEventListener('error', onNativeError);
        video.src = session.playbackUrl;
        void video.play().catch(() => undefined);
        return;
      }

      player = new Hls({ enableWorker: true });
      player.on(Hls.Events.ERROR, (_event, data) => {
        if (data.fatal) failWith(data.details);
      });
      player.on(Hls.Events.MANIFEST_PARSED, () => {
        void video.play().catch(() => undefined);
      });
      player.loadSource(session.playbackUrl);
      player.attachMedia(video);
    })();

    return () => {
      cancelled = true;
      video.removeEventListener('error', onNativeError);
      player?.destroy();
    };
  }, [session, t]);

  const hasPlayableSession = session !== null && !playbackError;

  useEffect(() => {
    const video = videoRef.current;
    if (!forceMuted || !video) return;
    video.muted = true;
    const keepMuted = () => {
      if (!video.muted) video.muted = true;
    };
    video.addEventListener('volumechange', keepMuted);
    return () => video.removeEventListener('volumechange', keepMuted);
  }, [forceMuted, hasPlayableSession]);

  const retryQuietly = () => {
    const token = tokenRef.current;
    tokenRef.current = null;
    if (token) void stopStream(token);
    setSession(null);
    setMediaReady(false);
    setEnded(false);
    setPlaybackError(null);
    setError(null);
    setQuotaFull(false);
    start.mutate();
  };
  const failed = Boolean(error || playbackError);
  const isPlayback = playback !== undefined;
  const connectingText = t(playback ? 'evidence.player.connecting' : 'streaming.connecting');

  const status = (
    <span data-slot="stream-status" className="flex flex-wrap items-center gap-x-3 gap-y-1">
      {hasPlayableSession && session ? (
        <span className="flex items-center gap-1.5 font-medium text-foreground">
          <span
            aria-hidden="true"
            className={cn(
              'size-1.5 rounded-full',
              playback ? 'bg-muted-foreground' : 'bg-destructive',
            )}
          />
          {t(playback ? 'streaming.channelPlayback' : 'streaming.channelLive', {
            channel: session.channel,
          })}
        </span>
      ) : null}
      <span className="flex items-center gap-1.5">
        <Eye aria-hidden="true" size={15} strokeWidth={1.5} />
        {sessions.data
          ? t('streaming.quota', {
              open: sessions.data.data.length,
              limit: sessions.data.limit,
            })
          : '—'}
      </span>
    </span>
  );

  useEffect(() => {
    const detail = error || playbackError;
    if (errorFeedback !== 'toast' || quietErrors || !detail) return;
    const title = error
      ? t(isPlayback ? 'evidence.error.playback' : 'streaming.startFailed')
      : t('streaming.playbackFailed');
    const toastId = actionToast.error(title, detail);
    return () => { toast.dismiss(toastId); };
  }, [errorFeedback, quietErrors, error, playbackError, isPlayback, t]);

  return (
    <div data-slot="stream-player" className={cn('flex flex-col', fill && 'relative h-full min-h-0', className)}>
      {failed && !quietErrors && errorFeedback === 'inline' ? (
        <div
          data-slot="stream-feedback"
          className={cn(
            'flex flex-col gap-2',
            fill
              ? 'absolute inset-0 z-20 overflow-y-auto bg-background/95 p-2'
              : 'border-b border-border px-4 py-3',
          )}
        >
          {error ? (
            <Alert variant="destructive" feedbackScope="operational">
              <TriangleAlert aria-hidden="true" />
              <div>
                <AlertTitle>{t(playback ? 'evidence.error.playback' : 'streaming.startFailed')}</AlertTitle>
                <AlertDescription>{error}</AlertDescription>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="mt-3"
                  onClick={() => {
                    setError(null);
                    start.mutate();
                  }}
                  disabled={start.isPending}
                >
                  {t('streaming.retry')}
                </Button>
              </div>
            </Alert>
          ) : null}

          {playbackError ? (
            <Alert variant="destructive" feedbackScope="operational">
              <TriangleAlert aria-hidden="true" />
              <AlertTitle>{t('streaming.playbackFailed')}</AlertTitle>
              <AlertDescription>{playbackError}</AlertDescription>
            </Alert>
          ) : null}
        </div>
      ) : null}

      <div
        data-slot="stream-stage"
        className={cn(
          'stream-stage relative grid w-full place-items-center',
          fill ? 'min-h-0 flex-1' : 'aspect-video',
        )}
      >
        {hasPlayableSession ? (
          <video
            ref={videoRef}
            className="absolute inset-0 size-full object-contain"
            controls={nativeControls && mediaReady}
            autoPlay
            muted
            playsInline
            onLoadedData={markMediaReady}
            onPlaying={markMediaReady}
            aria-label={
              playback
                ? t('evidence.player.videoLabel', { camera: device.deviceName || device.deviceCode })
                : t('streaming.videoLabel')
            }
          />
        ) : (
          <div className="flex flex-col items-center px-6 text-center">
            {start.isPending && !error ? (
              <>
                <Loader2 aria-hidden="true" className="size-8 animate-spin motion-reduce:animate-none" />
                <p className="mt-3 text-caption">{connectingText}</p>
              </>
            ) : quietErrors && failed ? (
              <>
                <VideoOff
                  aria-hidden="true"
                  size={44}
                  strokeWidth={1.5}
                  className="stream-stage__icon"
                />
                <p role="status" className="stream-stage__title mt-3 text-control font-medium">
                  {t(quotaFull && error ? 'streaming.quotaFullShort' : 'streaming.noSignalShort')}
                </p>
                <button
                  type="button"
                  onClick={retryQuietly}
                  disabled={start.isPending}
                  className="stream-stage__action mt-3 min-h-9 rounded-md px-3 text-caption font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-media-accent disabled:opacity-50 motion-reduce:transition-none [@media(pointer:coarse)]:min-h-11"
                >
                  {t('streaming.retry')}
                </button>
              </>
            ) : (
              <>
                <VideoOff
                  aria-hidden="true"
                  size={52}
                  strokeWidth={1.5}
                  className="stream-stage__icon"
                />
                <p className="stream-stage__title mt-4 text-control font-medium">
                  {playback
                    ? ended
                      ? t('evidence.player.ended')
                      : (error ?? playbackError ?? t('evidence.error.playback'))
                    : t('streaming.noSignal')}
                </p>
                {playback ? null : (
                  <p className="stream-stage__hint mt-1.5 text-caption">
                    {t('streaming.noSignalHint')}
                  </p>
                )}
                {errorFeedback === 'toast' && failed ? (
                  <button type="button" onClick={retryQuietly} disabled={start.isPending}
                    className="stream-stage__action mt-3 min-h-11 rounded-md px-3 text-control font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-media-accent disabled:opacity-50 motion-reduce:transition-none [@media(pointer:fine)]:min-h-9">
                    {t(playback && ended ? 'evidence.player.replayButton' : 'streaming.retry')}
                  </button>
                ) : null}
              </>
            )}
          </div>
        )}
        {hasPlayableSession && !mediaReady ? (
          <div
            role="status"
            className="stream-stage absolute inset-0 z-10 flex flex-col items-center justify-center px-6 text-center"
          >
            <Loader2 aria-hidden="true" className="size-8 animate-spin motion-reduce:animate-none" />
            <p className="mt-3 text-caption">{connectingText}</p>
          </div>
        ) : null}
      </div>

      {compact ? null : (
        <div data-slot="stream-metadata" className={cn(
          'flex min-h-12 flex-wrap items-center justify-between gap-x-4 gap-y-1 border-border px-4 py-2.5 text-caption text-muted-foreground',
          !hideIdleHint && 'border-b',
        )}>
          {statusSlot === undefined ? status : statusSlot ? createPortal(status, statusSlot) : null}
          {hideAuditNotice ? null : <span data-slot="stream-audit" className="flex items-center gap-1.5">
            <ShieldAlert aria-hidden="true" size={15} strokeWidth={1.5} />
            {t('streaming.auditNotice')}
          </span>}
          {metadataAction}
        </div>
      )}

      {session && !compact && !hideIdleHint ? (
        <p className="px-4 py-2 text-caption text-muted-foreground">
          {t(playback ? 'evidence.player.idleHint' : 'streaming.idleHint', {
            seconds: session.idleTimeoutSeconds,
          })}
        </p>
      ) : null}
    </div>
  );
}
