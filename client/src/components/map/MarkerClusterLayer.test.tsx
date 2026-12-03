import { render } from '@testing-library/react';
import L from 'leaflet';
import 'leaflet.markercluster';
import { useLayoutEffect } from 'react';
import { MapContainer, useMap } from 'react-leaflet';
import { describe, expect, it, vi } from 'vitest';

import { MarkerClusterLayer, syncClusterMarkers, type ClusterMarker } from './MarkerClusterLayer';

const icon = L.divIcon({ className: 'x' });
const marker = (id: string, lat: number, extra: Partial<ClusterMarker> = {}): ClusterMarker => ({
  id,
  lat,
  lng: 100.5,
  icon,
  ...extra,
});

describe('syncClusterMarkers', () => {
  it('adds one Leaflet marker per item', () => {
    const group = L.markerClusterGroup();
    const current = syncClusterMarkers(group, new Map(), [marker('a', 13.1), marker('b', 13.2), marker('c', 13.3)]);
    expect(group.getLayers()).toHaveLength(3);
    expect([...current.keys()]).toEqual(['a', 'b', 'c']);
  });

  it('moves kept markers in place, removes gone ones, adds new ones (no full rebuild)', () => {
    const group = L.markerClusterGroup();
    const first = syncClusterMarkers(group, new Map(), [marker('a', 13.1), marker('b', 13.2), marker('c', 13.3)]);
    const keptA = first.get('a');

    const next = syncClusterMarkers(group, first, [marker('a', 13.5), marker('c', 13.3), marker('d', 13.4)]);
    expect([...next.keys()].sort()).toEqual(['a', 'c', 'd']);
    expect(next.get('a')).toBe(keptA);
    expect(next.get('a')?.getLatLng().lat).toBe(13.5);
    expect(group.getLayers()).toHaveLength(3);
    expect(group.hasLayer(first.get('b')!)).toBe(false);
  });

  it('a click calls the item handler', () => {
    const group = L.markerClusterGroup();
    const onClick = vi.fn();
    const current = syncClusterMarkers(group, new Map(), [marker('a', 13.1, { onClick })]);
    current.get('a')!.fire('click');
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('swaps the icon of a kept marker in place and leaves unchanged markers alone', () => {
    const group = L.markerClusterGroup();
    const first = syncClusterMarkers(group, new Map(), [marker('a', 13.1), marker('b', 13.2)]);
    const kept = first.get('b')!;
    const setLatLng = vi.spyOn(kept, 'setLatLng');
    const addLayers = vi.spyOn(group, 'addLayers');
    const removeLayers = vi.spyOn(group, 'removeLayers');
    const selectedIcon = L.divIcon({ className: 'selected' });

    const next = syncClusterMarkers(group, first, [marker('a', 13.1, { icon: selectedIcon }), marker('b', 13.2)]);

    expect(next.get('a')?.options.icon).toBe(selectedIcon);
    expect(next.get('b')).toBe(kept);
    expect(setLatLng).not.toHaveBeenCalled();
    expect(addLayers).not.toHaveBeenCalled();
    expect(removeLayers).not.toHaveBeenCalled();
  });

  it('a click on a kept marker calls the latest handler', () => {
    const group = L.markerClusterGroup();
    const first = vi.fn();
    const latest = vi.fn();
    const current = syncClusterMarkers(group, new Map(), [marker('a', 13.1, { onClick: first })]);
    const next = syncClusterMarkers(group, current, [marker('a', 13.1, { onClick: latest })]);
    next.get('a')!.fire('click');
    expect(first).not.toHaveBeenCalled();
    expect(latest).toHaveBeenCalledTimes(1);
  });
});

function CaptureMap({ onMap }: { onMap: (map: L.Map) => void }) {
  const map = useMap();
  useLayoutEffect(() => onMap(map), [map, onMap]);
  return null;
}

const clusterGroupOf = (map: L.Map) => {
  const groups: L.MarkerClusterGroup[] = [];
  map.eachLayer((layer) => { if (layer instanceof L.MarkerClusterGroup) groups.push(layer); });
  return groups;
};

describe('MarkerClusterLayer', () => {
  it('adds one cluster group to the map, keeps it in sync with the markers and removes it on unmount', () => {
    let map: L.Map | undefined;
    const view = (markers: ClusterMarker[]) => (
      <MapContainer center={[13.2, 100.5]} zoom={10} maxZoom={18} style={{ height: 400, width: 400 }}>
        <MarkerClusterLayer markers={markers} />
        <CaptureMap onMap={(instance) => { map = instance; }} />
      </MapContainer>
    );
    const { rerender, unmount } = render(view([marker('a', 13.1), marker('b', 13.2)]));
    expect(clusterGroupOf(map!)).toHaveLength(1);
    const [group] = clusterGroupOf(map!);
    expect(group.getLayers()).toHaveLength(2);

    rerender(view([marker('b', 13.2), marker('c', 13.3), marker('d', 13.4)]));
    expect(clusterGroupOf(map!)).toEqual([group]);
    expect(group.getLayers()).toHaveLength(3);

    const mapAfter = map!;
    const removeLayer = vi.spyOn(mapAfter, 'removeLayer');
    unmount();
    expect(removeLayer).toHaveBeenCalledWith(group);
  });
});
