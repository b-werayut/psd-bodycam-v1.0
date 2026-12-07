import L from 'leaflet';
import 'leaflet.markercluster';
import 'leaflet.markercluster/dist/MarkerCluster.css';
import 'leaflet.markercluster/dist/MarkerCluster.Default.css';
import { useEffect, useRef, useState } from 'react';
import { useMap } from 'react-leaflet';

export type ClusterMarker = {
  id: string;
  lat: number;
  lng: number;
  icon: L.DivIcon;
  title?: string;
  onClick?: () => void;
};

const clickHandlers = new WeakMap<L.Marker, () => void>();

export function syncClusterMarkers(
  group: L.MarkerClusterGroup,
  current: ReadonlyMap<string, L.Marker>,
  next: readonly ClusterMarker[],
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
  if (removed.length) group.removeLayers(removed);
  if (added.length) group.addLayers(added);
  return out;
}

export function MarkerClusterLayer({ markers }: { markers: readonly ClusterMarker[] }) {
  const map = useMap();
  const [group] = useState(() =>
    L.markerClusterGroup({ showCoverageOnHover: false, maxClusterRadius: 50, animate: false }),
  );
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
    markersRef.current = syncClusterMarkers(group, markersRef.current, markers);
  }, [map, group, markers]);

  return null;
}
