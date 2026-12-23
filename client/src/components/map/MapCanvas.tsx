import 'leaflet/dist/leaflet.css';
import type { ControlPosition } from 'leaflet';
import { TriangleAlert } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { MapContainer, TileLayer, ZoomControl, useMap } from 'react-leaflet';

import { useLanguage } from '@/i18n/useLanguage';
import { cn } from '@/lib/utils';
import { MAP_DEFAULT_CENTER, MAP_DEFAULT_ZOOM, tileLayerConfig } from './mapConfig';

function SyncMapSize() {
  const map = useMap();
  useEffect(() => {
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      map.invalidateSize({ animate: false, debounceMoveend: true });
    });
    observer.observe(map.getContainer());
    return () => observer.disconnect();
  }, [map]);
  return null;
}

export function MapCanvas({
  center = MAP_DEFAULT_CENTER,
  zoom = MAP_DEFAULT_ZOOM,
  className,
  zoomControlPosition = 'topleft',
  children,
}: {
  center?: [number, number];
  zoom?: number;
  className?: string;
  zoomControlPosition?: ControlPosition;
  children?: ReactNode;
}) {
  const { language, t } = useLanguage();
  const [tileFailed, setTileFailed] = useState(false);
  const tiles = tileLayerConfig();

  return (
    <div className={cn('relative isolate h-full min-h-[320px] w-full', className)}>
      <MapContainer center={center} zoom={zoom} className="map-canvas h-full w-full" zoomControl={false} preferCanvas>
        <SyncMapSize />
        <ZoomControl key={language} position={zoomControlPosition} zoomInTitle={t('map.zoomIn')} zoomOutTitle={t('map.zoomOut')} />
        <TileLayer
          className="map-base-tiles"
          url={tiles.url}
          attribution={tiles.attribution}
          eventHandlers={{ tileerror: () => setTileFailed(true), tileload: () => setTileFailed(false) }}
        />
        {children}
      </MapContainer>
      {tileFailed ? (
        <p
          role="status"
          className={cn(
            'map-tile-notice pointer-events-none absolute inset-x-3 top-3 z-[500] mx-auto flex max-w-fit items-start gap-2 rounded-lg border border-warning/40 bg-card px-3 py-2 text-caption text-card-foreground shadow-sm',
            zoomControlPosition === 'topleft' && 'left-16',
            zoomControlPosition === 'topright' && 'right-16 top-16 lg:left-16 lg:top-3',
          )}
        >
          <TriangleAlert aria-hidden="true" className="mt-px size-4 shrink-0 text-warning-foreground" />
          <span className="text-balance">{t('map.tileError')}</span>
        </p>
      ) : null}
    </div>
  );
}
