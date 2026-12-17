import L from 'leaflet';
import { useEffect, useRef, useState } from 'react';
import { useMap } from 'react-leaflet';

export type MapMarker = {
  id: string;
  lat: number;
  lng: number;
  icon: L.DivIcon;
  title?: string;
  onClick?: () => void;
};

const clickHandlers = new WeakMap<L.Marker, () => void>();

export function syncMarkers(
  group: L.FeatureGroup,
  current: ReadonlyMap<string, L.Marker>,
  next: readonly MapMarker[],
): Map<string, L.Marker> {
  const out = new Map<string, L.Marker>();
  const added: L.Marker[] = [];
  for (const item of next) {
    const existing = current.get(item.id);
    if (existing) {
      const at = existing.getLatLng();
      if (at.lat !== item.lat || at.lng !== item.lng) existing.setLatLng([item.lat, item.lng]);
      if (existing.options.icon !== item.icon) existing.setIcon(item.icon);
      if (item.onClick) clickHandlers.set(existing, item.onClick);
      else clickHandlers.delete(existing);
      out.set(item.id, existing);
      continue;
    }
    const marker = L.marker([item.lat, item.lng], { icon: item.icon, title: item.title, keyboard: true });
    if (item.onClick) clickHandlers.set(marker, item.onClick);
    marker.on('click', () => clickHandlers.get(marker)?.());
    out.set(item.id, marker);
    added.push(marker);
  }
  const removed = [...current].filter(([id]) => !out.has(id)).map(([, marker]) => marker);
  for (const marker of removed) group.removeLayer(marker);
  for (const marker of added) group.addLayer(marker);
  return out;
}

export function MarkerLayer({ markers }: { markers: readonly MapMarker[] }) {
  const map = useMap();
  const [group] = useState(() => L.featureGroup());
  const markersRef = useRef<Map<string, L.Marker>>(new Map());

  useEffect(() => {
    map.addLayer(group);
    return () => {
      map.removeLayer(group);
      group.clearLayers();
      markersRef.current = new Map();
    };
  }, [map, group]);

  useEffect(() => {
    markersRef.current = syncMarkers(group, markersRef.current, markers);
  }, [map, group, markers]);

  return null;
}
