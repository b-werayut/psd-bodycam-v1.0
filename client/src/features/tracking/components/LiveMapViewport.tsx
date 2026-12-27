import L from 'leaflet';
import { useLayoutEffect, useRef } from 'react';
import { useMap } from 'react-leaflet';

import type { MapMarker } from '@/components/map/MarkerLayer';

export function LiveMapViewport({ markers, selectedId, focusRequest = 0, bottomPadding = 48, topPadding = 48 }: { markers: readonly MapMarker[]; selectedId: string | null; focusRequest?: number; bottomPadding?: number; topPadding?: number }) {
  const map = useMap();
  const initialized = useRef(false);
  const previousSelectedId = useRef(selectedId);
  const previousFocusRequest = useRef(focusRequest);
  const awaitingFocusId = useRef<string | null>(null);
  const previousPadding = useRef(bottomPadding);
  const previousTopPadding = useRef(topPadding);

  useLayoutEffect(() => {
    const selectionChanged = previousSelectedId.current !== selectedId;
    previousSelectedId.current = selectedId;
    if (focusRequest !== previousFocusRequest.current) awaitingFocusId.current = selectedId;
    else if (selectionChanged) awaitingFocusId.current = null;
    previousFocusRequest.current = focusRequest;
    const paddingChanged = previousPadding.current !== bottomPadding;
    previousPadding.current = bottomPadding;
    const topPaddingChanged = previousTopPadding.current !== topPadding;
    previousTopPadding.current = topPadding;
    const selected = selectedId ? markers.find((marker) => marker.id === selectedId) : undefined;
    const focusRequested = selected !== undefined && awaitingFocusId.current === selected.id;
    if (focusRequested) awaitingFocusId.current = null;
    const mustFrame = !initialized.current || topPaddingChanged || (selected && (paddingChanged || focusRequested));
    const openedFromMarker = selected && selectionChanged;
    if ((!mustFrame && !openedFromMarker) || markers.length === 0) return;
    initialized.current = true;
    if (selected) {
      map.stop();
      const size = map.getSize();
      const popupSpace = Math.min(380, Math.max(topPadding, size.y - bottomPadding - 64));
      const anchor = map.latLngToContainerPoint([selected.lat, selected.lng]);
      const highestPinY = Math.min(popupSpace + topPadding, size.y - bottomPadding);
      const dx = mustFrame ? anchor.x - size.x / 2 : 0;
      const dy = mustFrame ? anchor.y - (size.y + popupSpace - bottomPadding) / 2 : Math.min(0, anchor.y - highestPinY);
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
      map.panBy([dx, dy], {
        animate: !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
        duration: focusRequested ? Math.min(1.1, 0.45 + Math.hypot(dx, dy) / 1_400) : 0.2,
      });
    } else {
      const bounds = L.latLngBounds(markers.map((point) => [point.lat, point.lng]));
      map.fitBounds(bounds, {
        paddingTopLeft: [32, topPadding],
        paddingBottomRight: [32, bottomPadding],
        maxZoom: 13,
        animate: false,
      });
    }
  }, [map, markers, selectedId, focusRequest, bottomPadding, topPadding]);

  return null;
}
