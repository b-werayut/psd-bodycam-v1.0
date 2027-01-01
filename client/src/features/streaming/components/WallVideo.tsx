import { ArrowDownLeft, ExternalLink, Maximize2, Minus, Plus, RotateCcw, Volume2, VolumeX, X } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type DragEventHandler } from 'react';
import { createPortal } from 'react-dom';
import { useLanguage } from '@/i18n/useLanguage';
import { cn } from '@/lib/utils';
import type { LiveTarget } from '../livePlayer';
import type { LiveSession } from '../streaming.api';
import { HOME, limitPan, MAX_ZOOM, zoomAt, type Zoom } from '../wallGeometry';
import { StreamPlayer } from './StreamPlayer';
import { WallMirror, useWallPopup } from './WallPopup';
import { WallTalk, type WallTalkProps } from './WallTalk';

export function WallVideo({
  target, name, muteAll, live, talk, onLiveChange, onLiveSessionChange, onDragStart, onExpand,
}: {
  target: LiveTarget;
  name: string;
  muteAll: boolean;
  live: boolean;
  talk: WallTalkProps | null;
  onLiveChange: (live: boolean) => void;
  onLiveSessionChange: (deviceCode: string, session: LiveSession | null) => void;
  onDragStart: DragEventHandler | undefined;
  onExpand: () => void;
}) {
  const { t } = useLanguage();
  const { deviceCode } = target;
  const callbacks = useRef({ onLiveChange, onLiveSessionChange });
  callbacks.current = { onLiveChange, onLiveSessionChange };
  const [onSessionChange] = useState(() => (session: LiveSession | null) => {
    callbacks.current.onLiveChange(session !== null);
    callbacks.current.onLiveSessionChange(deviceCode, session);
  });
  useEffect(() => () => onSessionChange(null), [onSessionChange]);

  const player = useRef<HTMLDivElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const size = useRef(new DOMRect());
  const source = useCallback(() => player.current?.querySelector('video'), []);
  const aspect = useCallback(() => {
    const video = source();
    return video?.videoWidth && video.videoHeight ? video.videoWidth / video.videoHeight : 16 / 9;
  }, [source]);
  const [zoom, setZoom] = useState(HOME);
  const drag = useRef<{ pointer: number; x: number; y: number; start: Zoom } | null>(null);
  const [muted, setMuted] = useState(true);
  const { popup, open, blocked, dismiss, restore } = useWallPopup(live, name);
  const pictureStyle = { transform: `translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.scale})` };

  const adjust = useCallback((step: number, event?: WheelEvent) => {
    const rect = size.current;
    const anchor = event
      ? { x: event.clientX - rect.left - rect.width / 2, y: event.clientY - rect.top - rect.height / 2 }
      : { x: 0, y: 0 };
    const ratio = aspect();
    setZoom((prev) => zoomAt(prev, step, anchor, rect, ratio));
  }, [aspect]);
  useLayoutEffect(() => {
    const area = viewport.current;
    if (!area) {
      setZoom(HOME);
      setMuted(true);
      return;
    }
    const wheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey || !event.deltaY) return;
      event.preventDefault();
      size.current = area.getBoundingClientRect();
      adjust(event.deltaY < 0 ? 0.5 : -0.5, event);
    };
    const observer = new ResizeObserver(() => {
      const rect = area.getBoundingClientRect();
      size.current = rect;
      const ratio = aspect();
      if (rect.width && rect.height) setZoom((prev) => limitPan(prev, rect, ratio));
    });
    size.current = area.getBoundingClientRect();
    observer.observe(area);
    area.addEventListener('wheel', wheel, { passive: false });
    return () => {
      drag.current = null;
      observer.disconnect();
      area.removeEventListener('wheel', wheel);
    };
  }, [live, popup, adjust, aspect]);

  const toggleSound = () => {
    const video = source();
    if (video) {
      video.muted = !video.muted;
      setMuted(video.muted);
    }
  };
  const expand = () => {
    if (!popup) return onExpand();
    const doc = popup.document;
    if (doc.fullscreenElement) void doc.exitFullscreen().catch(() => undefined);
    else void doc.documentElement.requestFullscreen?.().catch(() => undefined);
  };
  const soundLabel = t(muteAll || muted ? 'liveWall.unmute' : 'liveWall.mute');
  const draggable = !!onDragStart && zoom.scale === 1 && !popup;
  const controls = (
    <>
      <div ref={viewport} data-slot="wall-viewport" draggable={draggable} onDragStart={draggable ? onDragStart : undefined}
        className="absolute inset-0 select-none"
        style={{ cursor: draggable || zoom.scale > 1 ? 'grab' : 'zoom-in', touchAction: zoom.scale > 1 ? 'none' : 'auto' }}
        title={t(zoom.scale > 1 ? 'liveWall.pan' : 'liveWall.zoomHint')}
        onDoubleClick={expand}
        onPointerDown={(event) => {
          if (zoom.scale === 1 || event.button !== 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = { pointer: event.pointerId, start: zoom, x: event.clientX, y: event.clientY };
        }}
        onPointerMove={(event) => {
          const pan = drag.current;
          if (!pan || event.pointerId !== pan.pointer) return;
          const { start } = pan;
          setZoom(limitPan({ scale: start.scale, x: start.x + event.clientX - pan.x, y: start.y + event.clientY - pan.y },
            event.currentTarget.getBoundingClientRect(), aspect()));
        }}
        onLostPointerCapture={() => { drag.current = null; }}
        onPointerCancel={() => { drag.current = null; }}
        onPointerUp={() => { drag.current = null; }}
      />
      <div role="group" aria-label={t('liveWall.tools')} className="wall-tools">
        <button type="button" className="wall-tool wall-spare" disabled={zoom.scale === 1} onClick={() => adjust(-0.5)}
          aria-label={t('liveWall.zoomOut')} title={t('liveWall.zoomOut')}><Minus /></button>
        <button type="button" className={cn('wall-tool wall-reset', zoom.scale === 1 && 'wall-spare')} onClick={() => setZoom(HOME)}
          aria-label={t('liveWall.resetZoom')} title={t('liveWall.resetZoom')}>
          <RotateCcw />{zoom.scale}×
        </button>
        <button type="button" className="wall-tool wall-spare" disabled={zoom.scale === MAX_ZOOM} onClick={() => adjust(0.5)}
          aria-label={t('liveWall.zoomIn')} title={t('liveWall.zoomIn')}><Plus /></button>
        <span className="flex-1" />
        <button type="button" className="wall-tool" disabled={muteAll} onClick={toggleSound}
          aria-label={soundLabel} title={soundLabel}>{muteAll || muted ? <VolumeX /> : <Volume2 />}</button>
        {talk && <WallTalk {...talk} />}
        {popup ? (
          <button type="button" className="wall-tool" onClick={expand}
            title={t('liveWall.fullscreen.enter')} aria-label={t('liveWall.fullscreen.enter')}><Maximize2 /></button>
        ) : (
          <button type="button" className="wall-tool wall-spare" onClick={open}
            title={t('liveWall.popout')} aria-label={t('liveWall.popout')}><ExternalLink /></button>
        )}
        {blocked && <div className="wall-message flex items-center justify-between gap-1" role="alert">
          {t('liveWall.blockedPopup')}
          <button type="button" className="wall-tool" aria-label={t('common.close')} onClick={dismiss}><X /></button>
        </div>}
      </div>
    </>
  );

  const video = live && popup ? source() : null;
  return (
    <div className="absolute inset-0 overflow-hidden">
      <div ref={player} className="absolute inset-0" style={live ? pictureStyle : undefined}
        onVolumeChange={() => setMuted(source()?.muted !== false)}>
        <StreamPlayer compact fill quietErrors nativeControls={false} device={target}
          onSessionChange={onSessionChange} forceMuted={muteAll} />
      </div>
      {popup && video ? (
        <>
          <div className="absolute inset-0 flex flex-wrap items-center justify-center gap-1 bg-media-stage p-1 text-caption">
            <button type="button" className="wall-tool gap-1" onClick={() => popup.focus()}><ExternalLink />{t('liveWall.showPopup')}</button>
            <button type="button" className="wall-tool gap-1" onClick={restore}><ArrowDownLeft />{t('liveWall.dock')}</button>
          </div>
          {createPortal(
            <section className="live-wall-tile flex h-full flex-col bg-media-stage text-media-foreground">
              <header className="flex h-10 items-center gap-2 bg-media-surface px-3 text-control">
                <span className="size-2 rounded-full bg-media-danger" /> <strong className="mr-auto truncate font-semibold">{name}</strong>
                <button type="button" className="wall-tool gap-1" onClick={restore}><ArrowDownLeft />{t('liveWall.dock')}</button>
              </header>
              <div className="relative min-h-0 flex-1 overflow-hidden">
                <div className="absolute inset-0" style={pictureStyle}><WallMirror source={video} /></div>
                {controls}
              </div>
            </section>, popup.document.body,
          )}
        </>
      ) : live ? controls : null}
    </div>
  );
}
