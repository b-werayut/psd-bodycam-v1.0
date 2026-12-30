import { useDocumentTitle } from '@/lib/useDocumentTitle';
import { useQuery } from '@tanstack/react-query';
import { Eye, Maximize2, Minimize2, PanelLeftClose, PanelLeftOpen, PhoneOff } from 'lucide-react';
import { useCallback, useEffect, useId, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useSearchParams } from 'react-router-dom';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { browserSupportsTalk, TALK_PERMISSION, talkBlockerOf } from '@/features/talk/talkRules';
import { useTalkOccupancy } from '@/features/talk/useTalkOccupancy';
import { isTalkBusy, useTalkSession } from '@/features/talk/useTalkSession';
import { useLanguage } from '@/i18n/useLanguage';
import { apiErrorOf } from '@/lib/apiError';
import { normalizedDeviceName } from '@/lib/deviceName';
import { usePermission } from '@/lib/usePermission';
import { sidePanelSlide } from '@/lib/motion';
import { cn } from '@/lib/utils';
import { LayoutGlyph } from './components/LayoutGlyph';
import { LiveWallCameraList } from './components/LiveWallCameraList';
import { LiveWallTile } from './components/LiveWallTile';
import { gridShapeFor, layoutBlocker, LIVE_WALL_LAYOUTS, nextEmptySlot, paramsWithSlots, slotsFromParams, wallCameraBlocker, wallSlotState, withCameraPlaced, withLayout, withSlot, type WallSlots } from './liveWall';
import { streamingApi, type LiveSession } from './streaming.api';
import './components/live-wall.css';

export function LiveWallPage() {
  const { t } = useLanguage();
  useDocumentTitle(t('liveWall.title'));
  const titleId = useId();
  const [params, setParams] = useSearchParams();
  const slots = useMemo(() => slotsFromParams(params), [params]);
  const [selected, setSelected] = useState(0);
  const [expanded, setExpanded] = useState<string | null>(null);
  const selectedIndex = Math.min(selected, slots.length - 1);
  const devices = useQuery({ queryKey: ['devices', 'live-wall'], queryFn: streamingApi.devices, refetchInterval: 30_000 });
  const sessions = useQuery({ queryKey: ['streamSessions'], queryFn: streamingApi.mySessions, refetchInterval: 10_000, retry: false });
  const limit = sessions.data?.limit;
  const updateSlots = useCallback((update: (previous: WallSlots) => WallSlots) =>
    setParams((previous) => paramsWithSlots(previous, update(slotsFromParams(previous))), { replace: true }), [setParams]);

  const placeable = (code: string) => {
    const device = devices.data?.find((row) => row.deviceCode === code);
    return Boolean(device && !wallCameraBlocker(device));
  };
  const pickCamera = (code: string) => {
    setExpanded(null);
    const existing = slots.indexOf(code);
    if (existing !== -1) return setSelected(existing);
    if (!placeable(code)) return;
    const next = withSlot(slots, selectedIndex, code);
    updateSlots((previous) => withSlot(previous, selectedIndex, code));
    const empty = nextEmptySlot(next, selectedIndex);
    if (empty !== -1) setSelected(empty);
  };

  const [liveByCode, setLiveByCode] = useState<Readonly<Record<string, LiveSession>>>({});
  const openScreenCount = slots.filter((code) => code !== null && liveByCode[code]).length;
  const onLiveSessionChange = useCallback((code: string, session: LiveSession | null) => {
    setLiveByCode((previous) => {
      if (session) return previous[code] === session ? previous : { ...previous, [code]: session };
      if (!(code in previous)) return previous;
      const next = { ...previous };
      delete next[code];
      return next;
    });
  }, []);
  const [callToken, setCallToken] = useState<string | null>(null);
  const callCode = callToken
    ? slots.find((code) => code && liveByCode[code]?.sessionToken === callToken) ?? null
    : null;
  const canTalk = usePermission(TALK_PERMISSION);
  const occupancy = useTalkOccupancy(canTalk ? Object.keys(liveByCode) : []);
  const talk = useTalkSession(canTalk && callCode ? callToken : null, occupancy.onDeviceBusy);
  const talkBusy = isTalkBusy(talk.state);
  const talkSupported = browserSupportsTalk(window);
  const callDevice = devices.data?.find((row) => row.deviceCode === callCode);
  const talkFor = (code: string | null) => {
    const session = code && liveByCode[code];
    if (!canTalk || !session) return null;
    const blocker = talkBusy && callCode !== code ? 'liveWall.talk.busy' as const
      : talkBlockerOf({ canTalk, supported: talkSupported, liveReady: true });
    return {
      session: callCode === code ? talk : null,
      busyLabel: occupancy.labelFor(session.device.deviceCode),
      blocker,
      onStart: () => {
        setCallToken(session.sessionToken);
        talk.start(session.sessionToken);
      },
    };
  };

  const wallRef = useRef<HTMLElement>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [smallScreen] = useState(() => window.matchMedia('(max-width: 1023px)'));
  const [compact, setCompact] = useState(smallScreen.matches);
  const [panelOpen, setPanelOpen] = useState(!compact);
  const [fullscreenPanelOpen, setFullscreenPanelOpen] = useState(false);
  const showList = fullscreen ? fullscreenPanelOpen : panelOpen;
  const setShowList = fullscreen ? setFullscreenPanelOpen : setPanelOpen;
  const panelId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const resize = () => {
      setCompact(smallScreen.matches);
      setPanelOpen(!smallScreen.matches);
    };
    smallScreen.addEventListener('change', resize);
    return () => smallScreen.removeEventListener('change', resize);
  }, [smallScreen]);

  const chooseForSlot = (index: number) => {
    setSelected(index);
    setShowList(true);
    requestAnimationFrame(() => {
      if (compact) panelRef.current?.focus();
      else panelRef.current?.querySelector('input')?.focus();
    });
  };

  const handlePick = (code: string) => {
    pickCamera(code);
    if (!compact) return;
    setShowList(false);
    const existing = slots.indexOf(code);
    const index = existing === -1 ? selectedIndex : existing;
    requestAnimationFrame(() => {
      const screen = gridRef.current?.querySelector<HTMLElement>(`[data-screen="${index}"]`);
      const target = screen?.querySelector('h2 button');
      if (target instanceof HTMLElement) {
        target.focus({ preventScroll: true });
        screen?.scrollIntoView({ block: 'nearest' });
      }
    });
  };
  useEffect(() => {
    const sync = () => {
      setFullscreen(document.fullscreenElement === wallRef.current);
      setFullscreenPanelOpen(false);
    };
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);
  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    else void wallRef.current?.requestFullscreen?.().catch(() => undefined);
  };
  useEffect(() => {
    if (!expanded) return;
    const restore = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) setExpanded(null);
    };
    window.addEventListener('keydown', restore);
    return () => window.removeEventListener('keydown', restore);
  }, [expanded]);
  const { columns, rows } = gridShapeFor(expanded ? 1 : slots.length);
  const screens = useMemo(() => slots.map((code, index) => ({
    code, index, key: code ? 'camera-' + code : 'empty-' + index,
  })).sort((a, b) => a.key < b.key ? -1 : 1), [slots]);
  const gridStyle: CSSProperties & { '--wall-cols': number; '--wall-rows': number } = {
    '--wall-cols': columns,
    '--wall-rows': rows,
  };

  const listLabel = t(showList ? 'liveWall.list.hide' : 'liveWall.list.show');
  const fullscreenLabel = t(fullscreen ? 'liveWall.fullscreen.exit' : 'liveWall.fullscreen.enter');

  return (
    <section ref={wallRef} aria-labelledby={titleId} className="flex min-h-0 min-w-0 flex-1 flex-col bg-background text-foreground">
      <header className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1.5 border-b border-border bg-card px-3 py-2 short-landscape:flex-nowrap short-landscape:py-1 sm:px-4">
        <Button ref={toggleRef} type="button" variant="ghost" size="icon" aria-label={listLabel} title={listLabel}
          aria-controls={panelId} aria-expanded={showList} onClick={() => setShowList(!showList)}
          className="shrink-0 text-ink hover:bg-muted">
          {showList ? <PanelLeftClose aria-hidden="true" className="size-5" /> : <PanelLeftOpen aria-hidden="true" className="size-5" />}
        </Button>
        <div className="mr-auto flex min-w-0 flex-col short-landscape:whitespace-nowrap sm:flex-row sm:items-center sm:gap-3 short-landscape:max-md:!flex-col short-landscape:max-md:!items-start short-landscape:max-md:!gap-0">
          <h1 id={titleId} className="text-subheading font-semibold text-ink lg:text-heading">{t('liveWall.title')}</h1>
          <span className="flex min-w-0 max-w-full items-center gap-1.5 text-caption tabular-nums text-muted-foreground" aria-live="polite">
            <Eye aria-hidden="true" className="size-4 shrink-0" /><span className="min-w-0 truncate">{t('streaming.quota', { open: openScreenCount, limit: slots.length })}</span>
          </span>
        </div>
        {talkBusy && callCode ? (
          <Button type="button" size="sm" variant="destructive" onClick={talk.hangUp}
            disabled={talk.state === 'ending'} title={t('talk.hangUp')} className="max-w-52">
            <PhoneOff aria-hidden="true" /><span className="sr-only">{t('talk.hangUp')}</span>
            <span className="truncate">{t('liveWall.talk.target', { n: slots.indexOf(callCode) + 1, camera: normalizedDeviceName(callDevice?.name) ?? callCode })}</span>
          </Button>
        ) : null}
        <div className="flex items-center gap-2 max-md:order-last max-md:w-full short-landscape:!order-none short-landscape:!w-auto">
          <div role="group" aria-label={t('liveWall.layout.label')} className="flex min-w-0 items-center gap-0.5 rounded-lg bg-muted p-0.5 max-md:flex-1">
            {LIVE_WALL_LAYOUTS.map((count) => {
              const blocker = layoutBlocker(count, limit);
              const label = t('liveWall.layout.option', { n: count });
              return (
                <button key={count} type="button" aria-label={label} aria-pressed={slots.length === count}
                  title={blocker ? t(blocker.key, blocker.params) : label} disabled={Boolean(blocker)}
                  onClick={() => { setExpanded(null); updateSlots((previous) => withLayout(previous, count)); setSelected((current) => Math.min(current, count - 1)); }}
                  className={cn(
                    'flex min-h-11 items-center justify-center gap-1.5 rounded-md px-2 text-control font-semibold tabular-nums text-muted-foreground enabled:hover:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 max-md:flex-1 md:min-w-11 [@media(pointer:fine)]:min-h-8',
                    slots.length === count && 'bg-primary text-primary-foreground enabled:hover:bg-primary',
                  )}>
                  <LayoutGlyph count={count} /><span aria-hidden="true" className="hidden short-landscape:!hidden sm:inline md:hidden xl:inline">{count}</span>
                </button>
              );
            })}
          </div>
          <Button type="button" variant="outline" size="sm" className="border-border bg-card px-2.5 text-control hover:text-destructive"
            disabled={!slots.some(Boolean)} onClick={() => { setExpanded(null); updateSlots((previous) => previous.map(() => null)); }}>
            {t('liveWall.closeAll')}
          </Button>
        </div>
        {document.fullscreenEnabled ? (
          <Button type="button" variant="ghost" size="icon" aria-label={fullscreenLabel} title={fullscreenLabel} onClick={toggleFullscreen}>
            {fullscreen ? <Minimize2 aria-hidden="true" /> : <Maximize2 aria-hidden="true" />}
          </Button>
        ) : null}
      </header>
      {sessions.isError ? <Alert variant="destructive" className="m-2 w-auto"><AlertDescription>{apiErrorOf(sessions.error, t).message}</AlertDescription></Alert> : null}
      {limit !== undefined && slots.length > limit ? <Alert className="m-2 w-auto short-panel:m-1 short-panel:px-3 short-panel:py-1.5"><AlertDescription className="short-panel:text-caption">{t('liveWall.quotaLimited', { limit })}</AlertDescription></Alert> : null}
      <div className="relative flex min-h-0 flex-1">
        <div ref={panelRef} id={panelId} tabIndex={-1} hidden={compact && !showList} aria-hidden={!showList}
          className={cn(
            'shrink-0 outline-none max-lg:absolute max-lg:inset-0 max-lg:z-40 lg:flex lg:justify-end lg:overflow-hidden',
            showList ? 'lg:w-[288px] xl:w-[312px] 2xl:w-80' : 'lg:w-0',
            sidePanelSlide(showList),
          )}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && compact) {
              event.preventDefault();
              setShowList(false);
              toggleRef.current?.focus();
            }
          }}>
          <div className="h-full lg:w-[288px] lg:shrink-0 xl:w-[312px] 2xl:w-80">
            <LiveWallCameraList devices={devices.data} isLoading={devices.isPending}
              error={devices.isError ? apiErrorOf(devices.error, t).message : null}
              onRetry={() => void devices.refetch()} slots={slots} onPick={handlePick} selectedIndex={selectedIndex} />
          </div>
        </div>
        <div className={cn('min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain', compact && showList && 'invisible')}>
          <div ref={gridRef} role="group" aria-label={t('liveWall.gridLabel')} data-columns={columns} data-rows={rows} style={gridStyle}
            className={cn('live-wall-grid relative grid grid-cols-1 gap-1.5 p-2 [reading-flow:grid-rows]', columns > 1 && 'sm:grid-cols-2')}>
            {screens.map(({ key, code, index }) => (
              <div key={key} data-screen={index} style={{ order: index }} hidden={!!expanded && expanded !== code}
                className="min-h-0 min-w-0 self-start lg:self-stretch">
                <LiveWallTile slotNo={index + 1} state={wallSlotState(code, devices.data)} selected={index === selectedIndex}
                  talking={talkBusy && code !== null && code === callCode} talk={talkFor(code)} muteAll={talkBusy}
                  expanded={!!code && expanded === code} onExpand={() => { setSelected(index); setExpanded(expanded ? null : code); }}
                  onLiveSessionChange={onLiveSessionChange} onChoose={() => chooseForSlot(index)} onSelect={() => setSelected(index)}
                  onClear={() => { if (expanded === code) setExpanded(null); updateSlots((previous) => withSlot(previous, index, null)); }}
                  onDropCamera={(dropped) => {
                    if (!placeable(dropped)) return;
                    setExpanded(null);
                    updateSlots((previous) => withCameraPlaced(previous, index, dropped));
                    setSelected(index);
                  }} />
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
