import L from 'leaflet';
import { useLayoutEffect, useRef } from 'react';
import { useMap } from 'react-leaflet';

import type { ClusterMarker } from '@/components/map/MarkerClusterLayer';

export function LiveMapViewport({ markers, selectedId, focusRequest = 0, bottomPadding = 48, topPadding = 48 }: { markers: readonly ClusterMarker[]; selectedId: string | null; focusRequest?: number; bottomPadding?: number; topPadding?: number }) {
  const map = useMap();
  const initialized = useRef(false);
  const previousSelection = useRef<string | null>(null);
  const previousFocusRequest = useRef(focusRequest);
  const previousPadding = useRef(bottomPadding);
  const previousTopPadding = useRef(topPadding);

  useLayoutEffect(() => {
    const selectionChanged = selectedId !== previousSelection.current;
    previousSelection.current = selectedId;
    const focusRequested = focusRequest !== previousFocusRequest.current;
    previousFocusRequest.current = focusRequest;
    const paddingChanged = previousPadding.current !== bottomPadding;
    previousPadding.current = bottomPadding;
    const topPaddingChanged = previousTopPadding.current !== topPadding;
    previousTopPadding.current = topPadding;
    const selected = selectedId ? markers.find((marker) => marker.id === selectedId) : undefined;
    if (initialized.current && !topPaddingChanged && (!selected || (!selectionChanged && !paddingChanged && !focusRequested))) return;
    const points = selected ? [selected] : markers;
    if (points.length === 0) return;
    const bounds = L.latLngBounds(points.map((point) => [point.lat, point.lng]));
    if (selected) {
      const popupSpace = Math.min(380, Math.max(topPadding, map.getSize().y - bottomPadding - 64));
      map.flyToBounds(bounds, {
        paddingTopLeft: [32, popupSpace],
        paddingBottomRight: [32, bottomPadding],
        maxZoom: 15,
        animate: !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
        duration: 0.85,
      });
    } else {
      map.fitBounds(bounds, {
        paddingTopLeft: [32, topPadding],
        paddingBottomRight: [32, bottomPadding],
        maxZoom: 13,
        animate: false,
      });
    }
    initialized.current = true;
  }, [map, markers, selectedId, focusRequest, bottomPadding, topPadding]);

  return null;
}
