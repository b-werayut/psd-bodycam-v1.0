import L from 'leaflet';
import { useReducedMotion } from 'motion/react';
import { useEffect, useLayoutEffect, useMemo } from 'react';
import { Marker, Polyline, Popup, Tooltip, useMap } from 'react-leaflet';

import { useLanguage } from '@/i18n/useLanguage';
import type { RouteHistory } from '../history.api';
import { RoutePointDetails } from './RoutePointDetails';

const routePopupOptions = {
  className: 'route-point-popup',
  maxWidth: 320,
  autoPanPaddingTopLeft: [12, 128],
  autoPanPaddingBottomRight: [12, 80],
} satisfies L.PopupOptions;

const pin = (kind: 'start' | 'end' | 'stop', text = '') =>
  L.divIcon({
    className: 'route-pin-icon',
    html: `<span class="route-pin" data-kind="${kind}">${text}</span>`,
    iconSize: [26, 26],
    iconAnchor: [13, 13],
  });

export function RouteLayers({ route, focus, fitRequest = 0 }: { route: RouteHistory; fitRequest?: number; focus: [number, number] | null }) {
  const map = useMap();
  const { t } = useLanguage();
  const reduceMotion = useReducedMotion();
  const renderer = useMemo(() => L.svg({ padding: 0.5 }), []);

  const bounds = useMemo(() => {
    const points: [number, number][] = route.segments.flat();
    if (route.start) points.push([route.start.lat, route.start.lng]);
    if (route.end) points.push([route.end.lat, route.end.lng]);
    return points.length ? L.latLngBounds(points) : null;
  }, [route]);

  useLayoutEffect(() => {
    if (!bounds) return;
    if (fitRequest) map.closePopup();
    map.fitBounds(bounds, {
      paddingTopLeft: window.matchMedia('(min-width: 1024px)').matches ? [32, 32] : [32, 80],
      paddingBottomRight: [32, 32],
      maxZoom: 17,
      animate: false,
    });
  }, [map, bounds, fitRequest]);

  useEffect(() => {
    if (focus) map.fitBounds(L.latLngBounds([focus, focus]), {
      paddingTopLeft: window.matchMedia('(min-width: 1024px)').matches ? [32, 32] : [32, 80],
      paddingBottomRight: [32, 32],
      maxZoom: Math.max(map.getZoom(), 16),
      animate: !reduceMotion,
    });
  }, [map, focus, reduceMotion]);

  const stops = route.timeline.filter((item) => item.kind === 'stop');

  return (
    <>
      {route.segments.map((segment, i) => (
        <Polyline key={`seg-${i}`} positions={segment} renderer={renderer} className="route-line" weight={4} />
      ))}
      {route.gaps.map((gap) => (
        <Polyline
          key={`gap-${gap.startAt}`}
          positions={[
            [gap.from.lat, gap.from.lng],
            [gap.to.lat, gap.to.lng],
          ]}
          renderer={renderer}
          className="route-gap-line"
          weight={3}
          dashArray="6 8"
        />
      ))}
      {stops.map((stop) => (
        <Marker key={`stop-${stop.index}`} position={[stop.lat, stop.lng]} title={t('tracking.history.stopTitle', { index: stop.index })} icon={pin('stop', String(stop.index))}>
          <Popup {...routePopupOptions}>
            <RoutePointDetails kind="stop" point={stop} />
          </Popup>
        </Marker>
      ))}
      {route.start ? (
        <Marker position={[route.start.lat, route.start.lng]} title={t('tracking.history.start')} icon={pin('start')}>
          <Tooltip>{t('tracking.history.start')}</Tooltip>
          <Popup {...routePopupOptions}>
            <RoutePointDetails kind="start" point={route.start} />
          </Popup>
        </Marker>
      ) : null}
      {route.end ? (
        <Marker position={[route.end.lat, route.end.lng]} title={t('tracking.history.end')} icon={pin('end')}>
          <Tooltip>{t('tracking.history.end')}</Tooltip>
          <Popup {...routePopupOptions}>
            <RoutePointDetails kind="end" point={route.end} />
          </Popup>
        </Marker>
      ) : null}
    </>
  );
}
