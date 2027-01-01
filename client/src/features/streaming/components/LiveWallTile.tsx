import { useId, useState, type DragEvent } from 'react';
import { ArrowDownLeft, GripVertical, Loader2, Maximize, Mic, Minimize, PanelsTopLeft, PictureInPicture2, TriangleAlert, Video, VideoOff, X } from 'lucide-react';

import { normalizedDeviceName } from '@/lib/deviceName';
import { useLanguage } from '@/i18n/useLanguage';
import { cn } from '@/lib/utils';
import type { WallSlotState } from '../liveWall';
import type { LiveSession } from '../streaming.api';
import { WALL_CAMERA_MIME } from './LiveWallCameraList';
import { useFloatingTile } from './useFloatingTile';
import type { WallTalkProps } from './WallTalk';
import { WallVideo } from './WallVideo';

function hasCamera(event: DragEvent): boolean {
  return Array.from(event.dataTransfer?.types ?? []).includes(WALL_CAMERA_MIME);
}

export function LiveWallTile({
  slotNo,
  state,
  selected,
  talking,
  talk = null,
  expanded = false,
  onExpand,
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
  talk?: WallTalkProps | null;
  expanded?: boolean;
  onExpand?: () => void;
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
  const floating = useFloatingTile(expanded, slotNo);

  const code = state.kind === 'empty' ? null : state.code;
  const name =
    state.kind === 'ready' || state.kind === 'blocked' || state.kind === 'offline'
      ? (normalizedDeviceName(state.device.name) ?? state.code)
      : code ?? '';

  const dragCamera = state.kind === 'ready' && !expanded ? (event: DragEvent) => {
    event.dataTransfer.setData(WALL_CAMERA_MIME, state.code);
    event.dataTransfer.effectAllowed = 'move';
  } : undefined;
  const floatLabel = t(floating.floating ? 'liveWall.dock' : 'liveWall.float');
  const expandLabel = t(expanded ? 'liveWall.restore' : 'liveWall.expand');
  return (
    <>
    {floating.floating && (
      <button type="button" className="wall-home" data-label={floating.labelAt} onClick={floating.toggle}>
        <span className="wall-home-label">
          <PanelsTopLeft aria-hidden="true" className="size-4 shrink-0" />
          <span className="min-w-0 truncate">{t('liveWall.slot', { n: slotNo })} · {name}</span>{' '}
          <span className="wall-home-dock">{t('liveWall.dock')}</span>
        </span>
      </button>
    )}
    <section
      ref={floating.tile}
      style={floating.style}
      data-floating={floating.floating || undefined}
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
      onDragLeave={(event) => {
        if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) setDragOver(false);
      }}
      onDrop={(event) => {
        setDragOver(false);
        if (!hasCamera(event)) return;
        event.preventDefault();
        const dropped = event.dataTransfer.getData(WALL_CAMERA_MIME);
        if (dropped) onDropCamera(dropped);
      }}
      className={cn(
        'live-wall-tile relative flex h-full min-h-0 flex-col overflow-hidden rounded-lg border bg-media-stage text-media-foreground transition-colors motion-reduce:transition-none',
        selected ? 'border-primary ring-1 ring-primary' : 'border-media-line',
        dragOver && 'border-info ring-2 ring-info',
      )}
    >
      <header className={cn(
        'flex h-9 shrink-0 items-center gap-1.5 px-1.5 [@media(pointer:coarse)]:h-11',
        state.kind === 'empty' ? 'absolute inset-x-0 top-0 z-10' : 'bg-media-surface',
      )}>
        <h2 id={headingId} className="min-w-0 flex-1">
          <button
            type="button"
            aria-pressed={selected}
            onClick={onSelect}
            title={floating.floating ? t('liveWall.move') : dragCamera ? t('liveWall.swap') : undefined}
            draggable={!floating.floating && !!dragCamera}
            onDragStart={floating.floating ? undefined : dragCamera}
            onDoubleClick={state.kind === 'ready' ? onExpand : undefined}
            {...(floating.floating ? floating.move : {})}
            className={cn('flex min-h-8 w-full min-w-0 items-center gap-1.5 rounded px-1 [@media(pointer:coarse)]:min-h-11 text-left text-caption font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-media-accent',
              floating.floating ? 'touch-none cursor-move' : dragCamera && 'cursor-grab active:cursor-grabbing')}
          >
            {dragCamera && <GripVertical aria-hidden="true" className="wall-grip size-4 shrink-0 text-media-muted" />}
            <span className={cn('shrink-0 rounded px-1.5 tabular-nums', selected ? 'bg-media-selected text-media-stage' : 'text-media-muted')}>{t('liveWall.slot', { n: slotNo })}</span>
            {name ? (
              <span title={name} className="min-w-0 truncate font-medium">· {name}</span>
            ) : null}
          </button>
        </h2>
        {talking ? (
          <span title={t('liveWall.talking')} className="wall-indicator flex shrink-0 items-center gap-1 rounded bg-media-selected/15 px-1.5 text-caption font-medium text-media-selected">
            <Mic aria-hidden="true" className="size-3" />
            <span>{t('liveWall.talking')}</span>
          </span>
        ) : null}
        {live && state.kind === 'ready' ? (
          <span title={t('liveWall.live')} className="wall-indicator flex shrink-0 items-center gap-1.5 rounded px-1.5 text-caption font-medium">
            <span aria-hidden="true" className="size-1.5 rounded-full bg-media-danger" />
            <span>{t('liveWall.live')}</span>
          </span>
        ) : null}
        {!expanded && (live || floating.floating) && (
          <button type="button" className="wall-tool wall-float" onClick={floating.toggle} title={floatLabel} aria-label={floatLabel}>
            {floating.floating ? <ArrowDownLeft /> : <PictureInPicture2 />}
          </button>
        )}
        {(live || expanded) && (
          <button type="button" className="wall-tool" onClick={onExpand} aria-label={expandLabel} title={expandLabel}>
            {expanded ? <Minimize /> : <Maximize />}
          </button>
        )}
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
          className="grid size-11 shrink-0 place-items-center rounded text-media-muted transition-colors hover:bg-media-raised hover:text-media-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-media-accent disabled:sr-only motion-reduce:transition-none [@media(pointer:fine)]:size-8"
        >
          <X aria-hidden="true" className="size-4" />
        </button>
      </header>

      <div className="relative aspect-video lg:aspect-auto lg:min-h-0 lg:flex-1">
        <div className="absolute inset-0">
          {state.kind === 'ready' ? (
            <WallVideo
              key={state.code}
              target={state.target}
              name={t('liveWall.talk.target', { n: slotNo, camera: name })}
              talk={talk}
              live={live}
              onDragStart={dragCamera}
              onExpand={() => onExpand?.()}
              muteAll={muteAll}
              onLiveChange={setLive}
              onLiveSessionChange={onLiveSessionChange}
            />
          ) : state.kind === 'empty' ? (
            <button type="button" onClick={onChoose ?? onSelect}
              aria-label={t('liveWall.pick', { n: slotNo })}
              className={cn(
                'flex size-full flex-col items-center justify-center gap-2 px-3 pt-4 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-media-accent motion-reduce:transition-none',
                selected ? 'bg-media-surface text-media-foreground' : 'text-media-muted hover:bg-media-surface/60',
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
                    <p role="status" className="stream-stage__title mt-3 text-control font-medium">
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
                    <p role="status" className="stream-stage__title mt-3 text-control font-medium">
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
          <div className="pointer-events-none absolute inset-0 z-30 grid place-items-center bg-media-stage/85 text-control font-semibold text-media-foreground">
            {t('liveWall.dropHere')}
          </div>
        ) : null}
        {floating.floating && (
          <div className="wall-resize" title={t('liveWall.resize')} {...floating.resize} />
        )}
      </div>
    </section>
    </>
  );
}
