import { useEffect, useId, useRef, useState, type DragEvent } from 'react';
import { Loader2, Mic, TriangleAlert, Video, VideoOff, X } from 'lucide-react';

import { normalizedDeviceName } from '@/lib/deviceName';
import { useLanguage } from '@/i18n/useLanguage';
import { cn } from '@/lib/utils';
import type { LiveTarget } from '../livePlayer';
import type { WallSlotState } from '../liveWall';
import type { LiveSession } from '../streaming.api';
import { WALL_CAMERA_MIME } from './LiveWallCameraList';
import { StreamPlayer } from './StreamPlayer';

function LiveWallScreen({
  target,
  muteAll,
  onLiveChange,
  onLiveSessionChange,
}: {
  target: LiveTarget;
  muteAll: boolean;
  onLiveChange: (live: boolean) => void;
  onLiveSessionChange: (deviceCode: string, session: LiveSession | null) => void;
}) {
  const { deviceCode } = target;
  const callbacks = useRef({ onLiveChange, onLiveSessionChange });
  callbacks.current = { onLiveChange, onLiveSessionChange };
  const [onSessionChange] = useState(() => (session: LiveSession | null) => {
    callbacks.current.onLiveChange(session !== null);
    callbacks.current.onLiveSessionChange(deviceCode, session);
  });

  useEffect(
    () => () => {
      callbacks.current.onLiveChange(false);
      callbacks.current.onLiveSessionChange(deviceCode, null);
    },
    [deviceCode],
  );

  return (
    <StreamPlayer
      compact
      fill
      quietErrors
      device={target}
      onSessionChange={onSessionChange}
      forceMuted={muteAll}
    />
  );
}

function hasCamera(event: DragEvent): boolean {
  return Array.from(event.dataTransfer?.types ?? []).includes(WALL_CAMERA_MIME);
}

export function LiveWallTile({
  slotNo,
  state,
  selected,
  talking,
  muteAll,
  onSelect,
  onChoose,
  onClear,
  onDropCamera,
  onLiveSessionChange,
}: {
  slotNo: number;
  state: WallSlotState;
  selected: boolean;
  talking: boolean;
  muteAll: boolean;
  onSelect: () => void;
  onChoose?: () => void;
  onClear: () => void;
  onDropCamera: (deviceCode: string) => void;
  onLiveSessionChange: (deviceCode: string, session: LiveSession | null) => void;
}) {
  const { t } = useLanguage();
  const headingId = useId();
  const [live, setLive] = useState(false);
  const [dragOver, setDragOver] = useState(false);

  const code = state.kind === 'empty' ? null : state.code;
  const name =
    state.kind === 'ready' || state.kind === 'blocked' || state.kind === 'offline'
      ? (normalizedDeviceName(state.device.name) ?? state.code)
      : code;

  return (
    <section
      aria-labelledby={headingId}
      data-slot="live-wall-tile"
      data-selected={selected ? 'true' : undefined}
      onPointerDown={onSelect}
      onDragOver={(event) => {
        if (!hasCamera(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(event) => {
        setDragOver(false);
        if (!hasCamera(event)) return;
        event.preventDefault();
        const dropped = event.dataTransfer.getData(WALL_CAMERA_MIME);
        if (dropped) onDropCamera(dropped);
      }}
      className={cn(
        'live-wall-tile relative flex h-full min-h-0 flex-col overflow-hidden rounded-lg border bg-[#0c1522] text-slate-100 transition-colors motion-reduce:transition-none',
        selected ? 'border-primary ring-1 ring-primary' : 'border-slate-700',
        dragOver && 'border-info ring-1 ring-info',
      )}
    >
      <header className={cn(
        'flex h-9 shrink-0 items-center gap-1.5 px-1.5 [@media(pointer:coarse)]:h-11',
        state.kind === 'empty' ? 'absolute inset-x-0 top-0 z-10' : 'bg-slate-800/70',
      )}>
        <h2 id={headingId} className="min-w-0 flex-1">
          <button
            type="button"
            aria-pressed={selected}
            onClick={onSelect}
            className="flex min-h-8 w-full min-w-0 items-center gap-1.5 rounded px-1 text-left text-xs font-semibold text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className={cn('shrink-0 rounded px-1.5 py-0.5 tabular-nums', selected ? 'bg-blue-100 text-blue-950' : 'text-slate-300')}>{t('liveWall.slot', { n: slotNo })}</span>
            {name ? (
              <span title={name} className="min-w-0 truncate font-medium text-slate-100">· {name}</span>
            ) : null}
          </button>
        </h2>
        {talking ? (
          <span title={t('liveWall.talking')} className="wall-indicator flex shrink-0 items-center gap-1 rounded bg-sky-400/15 px-1.5 py-0.5 text-xs font-semibold text-sky-200">
            <Mic aria-hidden="true" className="size-3" />
            <span>{t('liveWall.talking')}</span>
          </span>
        ) : null}
        {live && state.kind === 'ready' ? (
          <span title={t('liveWall.live')} className="wall-indicator flex shrink-0 items-center gap-1 rounded bg-red-400/15 px-1.5 py-0.5 text-xs font-semibold text-red-200">
            <span aria-hidden="true" className="size-1.5 rounded-full bg-red-400" />
            <span>{t('liveWall.live')}</span>
          </span>
        ) : null}
        <button
          type="button"
          aria-label={t('liveWall.clearScreen', { n: slotNo })}
          title={t('liveWall.clearScreen', { n: slotNo })}
          disabled={!code}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation();
            onClear();
          }}
          className="grid size-11 shrink-0 place-items-center rounded text-slate-300 hover:bg-red-400/15 hover:text-red-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:sr-only [@media(pointer:fine)]:size-8"
        >
          <X aria-hidden="true" className="size-4" />
        </button>
      </header>

      <div className="relative aspect-video lg:aspect-auto lg:min-h-0 lg:flex-1">
        <div className="absolute inset-0">
          {state.kind === 'ready' ? (
            <LiveWallScreen
              key={state.code}
              target={state.target}
              muteAll={muteAll}
              onLiveChange={setLive}
              onLiveSessionChange={onLiveSessionChange}
            />
          ) : state.kind === 'empty' ? (
            <button type="button" onClick={onChoose ?? onSelect}
              aria-label={t('liveWall.pick', { n: slotNo })}
              className={cn(
                'flex size-full flex-col items-center justify-center gap-2 px-3 pt-4 text-center transition-colors hover:bg-white/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sky-300 motion-reduce:transition-none',
                selected ? 'bg-[#12243b] text-sky-100' : 'text-slate-400',
              )}>
              <Video aria-hidden="true" strokeWidth={1.5} className="size-7" />
              <span className="text-control font-medium">{t('liveWall.choose')}</span>
              <span className="sr-only">{t('liveWall.empty')}</span>
              <span className={cn('stream-stage__hint text-caption', !selected && 'sr-only', 'max-lg:hidden')}>
                {t('liveWall.emptyHint')}
              </span>
            </button>
          ) : (
            <div className="stream-stage grid h-full w-full place-items-center">
              <div className="flex flex-col items-center px-4 text-center">
                {state.kind === 'loading' ? (
                  <>
                    <Loader2 aria-hidden="true" className="size-8 animate-spin motion-reduce:animate-none" />
                    <p className="mt-3 text-caption">{t('common.loading')}</p>
                  </>
                ) : state.kind === 'offline' ? (
                  <>
                    <VideoOff
                      aria-hidden="true"
                      size={44}
                      strokeWidth={1.5}
                      className="stream-stage__icon"
                    />
                    <p role="status" className="stream-stage__title mt-3 text-sm font-medium">
                      {t('streaming.noSignalShort')}
                    </p>
                    <p className="stream-stage__hint mt-1 text-caption">
                      {t(state.status === 'unknown' ? 'liveWall.unknownHint' : 'liveWall.offlineHint')}
                    </p>
                  </>
                ) : (
                  <>
                    <TriangleAlert
                      aria-hidden="true"
                      size={36}
                      strokeWidth={1.5}
                      className="stream-stage__icon"
                    />
                    <p role="status" className="stream-stage__title mt-3 text-sm font-medium">
                      {state.kind === 'missing'
                        ? t('liveWall.missing', { code: state.code })
                        : t(state.reason)}
                    </p>
                    {state.kind === 'missing' ? (
                      <p className="stream-stage__hint mt-1 text-caption">
                        {t('liveWall.missingHint')}
                      </p>
                    ) : null}
                  </>
                )}
              </div>
            </div>
          )}
        </div>
        {dragOver ? (
          <div className="pointer-events-none absolute inset-0 z-30 grid place-items-center bg-slate-950/85 text-sm font-semibold text-white">
            {t('liveWall.dropHere')}
          </div>
        ) : null}
      </div>
    </section>
  );
}
