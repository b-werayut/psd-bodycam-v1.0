import { useDocumentTitle } from '@/lib/useDocumentTitle';
import { ListFilter, RotateCw, TriangleAlert } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { cameraMarkerIcon } from '@/components/map/cameraMarkerIcon';
import { MapCanvas } from '@/components/map/MapCanvas';
import { MarkerLayer, type MapMarker } from '@/components/map/MarkerLayer';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { LiveStreamDialog } from '@/features/streaming/components/LiveStreamDialog';
import type { LiveTarget } from '@/features/streaming/livePlayer';
import { Skeleton } from '@/components/ui/skeleton';
import { useLanguage } from '@/i18n/useLanguage';
import { deviceCodeSchema } from '@/lib/deviceIdentity';
import type { DeviceStateFilterValue } from '@/components/status/DeviceStateFilter';
import { CameraDirectoryPanel } from './components/CameraDirectoryPanel';
import { CameraPopup, CameraPopupContent } from './components/CameraPopup';
import { LiveMapViewport } from './components/LiveMapViewport';
import type { LiveDevice } from './liveMerge';
import { isStaleFix } from './positionAge';
import { useLivePositions } from './useLivePositions';

function useNow(ms: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(timer);
  }, [ms]);
  return now;
}

export function LiveMapPage() {
  const { t } = useLanguage();
  useDocumentTitle(t('navigation.tracking'));
  const { devices, fixActiveSeconds, isPending, isError, refetch } = useLivePositions();
  const [search, setSearch] = useState('');
  const [state, setState] = useState<DeviceStateFilterValue>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [watching, setWatching] = useState<LiveTarget | null>(null);
  const [directoryOpen, setDirectoryOpen] = useState(false);
  const [focusRequest, setFocusRequest] = useState(0);
  const watchCamera = (device: LiveDevice) => {
    const code = deviceCodeSchema.safeParse(device.deviceCode);
    if (code.success) setWatching({ deviceCode: code.data, deviceName: device.name, onlineStatus: 1 });
  };
  const focusCamera = useCallback((id: string) => {
    setSelectedId(id);
    setFocusRequest((request) => request + 1);
    const device = devices.find((item) => item.id === id);
    if (device && device.lat !== null && device.lng !== null) setDirectoryOpen(false);
  }, [devices]);
  const now = useNow(15_000);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return devices.filter(
      (d) =>
        (state === 'all' || d.platformState === state) &&
        (!term || d.deviceCode.toLowerCase().includes(term) || (d.name ?? '').toLowerCase().includes(term)),
    );
  }, [devices, search, state]);

  const markers = useMemo<MapMarker[]>(
    () =>
      filtered.flatMap((d) =>
        d.lat === null || d.lng === null
          ? []
          : [
              {
                id: d.id,
                lat: d.lat,
                lng: d.lng,
                title: d.deviceCode,
                icon: cameraMarkerIcon({
                  state: d.platformState,
                  stale: isStaleFix(d.lastFixAt, fixActiveSeconds, now),
                  selected: d.id === selectedId,
                }),
                onClick: () => setSelectedId(d.id),
              },
            ],
      ),
    [filtered, fixActiveSeconds, selectedId, now],
  );

  const counts = { all: devices.length, online: 0, offline: 0, unknown: 0 };
  for (const device of devices) counts[device.platformState] += 1;
  const selectedDevice = selectedId ? filtered.find((device) => device.id === selectedId) : undefined;
  const hasSelectedPosition = selectedDevice && selectedDevice.lat !== null && selectedDevice.lng !== null;
  const awaitingPosition = useRef(false);
  useEffect(() => {
    if (hasSelectedPosition && awaitingPosition.current) setDirectoryOpen(false);
    awaitingPosition.current = hasSelectedPosition === false;
  }, [hasSelectedPosition]);
  const closeSelected = () => setSelectedId((current) => current === selectedDevice?.id ? null : current);
  const directory = (
    <CameraDirectoryPanel devices={filtered} total={devices.length} counts={counts} search={search}
      onSearch={(value) => { setSearch(value); setSelectedId(null); }}
      state={state} onState={(value) => { setState(value); setSelectedId(null); }}
      selectedId={selectedId} onSelect={focusCamera} onCloseDetails={closeSelected} inDialog={directoryOpen}
      isPending={isPending} unlocatedDetails={(device) => (
        <CameraPopupContent device={device} now={now} fixActiveSeconds={fixActiveSeconds}
          onWatch={() => watchCamera(device)} onClose={closeSelected} />
      )} />
  );

  return (
    <>
    <Dialog open={directoryOpen} onOpenChange={(open) => {
      setDirectoryOpen(open);
      if (!open && !hasSelectedPosition) closeSelected();
    }}>
      <section aria-label={t('navigation.tracking')} aria-busy={isPending} className="relative isolate flex min-h-0 min-w-0 flex-1 overflow-hidden bg-muted">
        <aside aria-label={t('tracking.list.label')} className="hidden min-h-0 w-80 shrink-0 flex-col overflow-hidden border-r border-border bg-card lg:flex xl:w-[356px]">{directoryOpen ? null : directory}</aside>
        <div className="relative isolate min-h-0 min-w-0 flex-1 overflow-hidden">
        {isPending ? <Skeleton aria-hidden="true" className="absolute inset-0 z-[400] rounded-none" /> : null}
        <div className="absolute inset-0 z-0" aria-label={t('tracking.list.mapTitle')}>
          <MapCanvas zoomControlPosition="topright" className="tracking-live-map">
            <MarkerLayer markers={markers} />
            <LiveMapViewport markers={markers} selectedId={selectedId} focusRequest={focusRequest}
              topPadding={80} />
            {selectedDevice && hasSelectedPosition ? <CameraPopup key={selectedDevice.id} device={selectedDevice}
              now={now} fixActiveSeconds={fixActiveSeconds} focusRequest={focusRequest}
              onWatch={() => watchCamera(selectedDevice)} onClose={closeSelected} /> : null}
          </MapCanvas>
        </div>
        <div className="absolute left-3 top-3 z-[500] lg:hidden">
          <DialogTrigger asChild><Button type="button" variant="outline" className="bg-card shadow-sm"><ListFilter aria-hidden="true" />{t('tracking.list.label')}</Button></DialogTrigger>
        </div>
        {isError ? (
          <Alert variant="destructive" className="absolute bottom-7 right-3 z-[500] w-[calc(100%-1.5rem)] bg-card sm:max-w-sm">
            <TriangleAlert aria-hidden="true" />
            <div>
              <AlertTitle>{t('tracking.loadFailed')}</AlertTitle>
              <AlertDescription><Button type="button" variant="outline" size="sm" className="mt-2" onClick={() => void refetch()}>
                <RotateCw aria-hidden="true" />{t('tracking.retry')}
              </Button></AlertDescription>
            </div>
          </Alert>
        ) : null}
        </div>
      </section>
      <DialogContent closeLabel={t('tracking.list.close')} className="flex h-[clamp(80dvh,38rem,92dvh)] flex-col gap-0 overflow-hidden p-0 [&_[data-slot=directory-heading]]:pr-12">
        <DialogHeader className="sr-only"><DialogTitle>{t('tracking.list.open')}</DialogTitle><DialogDescription>{t('tracking.live.description')}</DialogDescription></DialogHeader>
        {directory}
      </DialogContent>
    </Dialog>
    {watching ? (
      <LiveStreamDialog
        device={watching}
        onClose={() => setWatching(null)}
      />
    ) : null}
    </>
  );
}
