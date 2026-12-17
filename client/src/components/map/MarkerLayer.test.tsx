import { fireEvent, render } from '@testing-library/react';
import L from 'leaflet';
import { useLayoutEffect } from 'react';
import { MapContainer, useMap } from 'react-leaflet';
import { describe, expect, it, vi } from 'vitest';

import { MarkerLayer, syncMarkers, type MapMarker } from './MarkerLayer';
import { cameraMarkerIcon } from './cameraMarkerIcon';

const icon = L.divIcon({ className: 'x' });
const marker = (id: string, lat: number, extra: Partial<MapMarker> = {}): MapMarker => ({
  id,
  lat,
  lng: 100.5,
  icon,
  ...extra,
});

describe('syncMarkers', () => {
  it('adds one Leaflet marker per item', () => {
    const group = L.featureGroup();
    const current = syncMarkers(group, new Map(), [marker('a', 13.1), marker('b', 13.2), marker('c', 13.3)]);
    expect(group.getLayers()).toHaveLength(3);
    expect([...current.keys()]).toEqual(['a', 'b', 'c']);
  });

  it('moves kept markers in place, removes gone ones, adds new ones (no full rebuild)', () => {
    const group = L.featureGroup();
    const first = syncMarkers(group, new Map(), [marker('a', 13.1), marker('b', 13.2), marker('c', 13.3)]);
    const keptA = first.get('a');

    const next = syncMarkers(group, first, [marker('a', 13.5), marker('c', 13.3), marker('d', 13.4)]);
    expect([...next.keys()].sort()).toEqual(['a', 'c', 'd']);
    expect(next.get('a')).toBe(keptA);
    expect(next.get('a')?.getLatLng().lat).toBe(13.5);
    expect(group.getLayers()).toHaveLength(3);
    expect(group.hasLayer(first.get('b')!)).toBe(false);
  });

  it('a click calls the item handler', () => {
    const group = L.featureGroup();
    const onClick = vi.fn();
    const current = syncMarkers(group, new Map(), [marker('a', 13.1, { onClick })]);
    current.get('a')!.fire('click');
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('swaps the icon of a kept marker in place and leaves unchanged markers alone', () => {
    const group = L.featureGroup();
    const first = syncMarkers(group, new Map(), [marker('a', 13.1), marker('b', 13.2)]);
    const kept = first.get('b')!;
    const setLatLng = vi.spyOn(kept, 'setLatLng');
    const addLayer = vi.spyOn(group, 'addLayer');
    const removeLayer = vi.spyOn(group, 'removeLayer');
    const selectedIcon = L.divIcon({ className: 'selected' });

    const next = syncMarkers(group, first, [marker('a', 13.1, { icon: selectedIcon }), marker('b', 13.2)]);

    expect(next.get('a')?.options.icon).toBe(selectedIcon);
    expect(next.get('b')).toBe(kept);
    expect(setLatLng).not.toHaveBeenCalled();
    expect(addLayer).not.toHaveBeenCalled();
    expect(removeLayer).not.toHaveBeenCalled();
  });

  it('a click on a kept marker calls the latest handler', () => {
    const group = L.featureGroup();
    const first = vi.fn();
    const latest = vi.fn();
    const current = syncMarkers(group, new Map(), [marker('a', 13.1, { onClick: first })]);
    const next = syncMarkers(group, current, [marker('a', 13.1, { onClick: latest })]);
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

const markerGroupOf = (map: L.Map) => {
  const groups: L.FeatureGroup[] = [];
  map.eachLayer((layer) => { if (layer instanceof L.FeatureGroup) groups.push(layer); });
  return groups;
};

describe('MarkerLayer', () => {
  it.each([5, 13, 18])('shows nearby cameras as clickable pins without zooming at zoom %i', (zoom) => {
    const onClick = vi.fn();
    const pin = cameraMarkerIcon({ state: 'online', stale: false });
    const { container } = render(
      <MapContainer center={[13.75, 100.5]} zoom={zoom} maxZoom={18}>
        <MarkerLayer markers={[
          marker('a', 13.75, { icon: pin, title: 'CAM-A', onClick }),
          marker('b', 13.7501, { icon: pin, title: 'CAM-B' }),
        ]} />
      </MapContainer>,
    );

    expect(container.querySelectorAll('.tracking-marker__pin')).toHaveLength(2);
    fireEvent.click(container.querySelector('[title="CAM-A"]')!);
    expect(onClick).toHaveBeenCalledOnce();
    expect(container.querySelector('.marker-cluster')).not.toBeInTheDocument();
  });

  it('adds one marker group to the map, keeps it in sync with the markers and removes it on unmount', () => {
    let map: L.Map | undefined;
    const view = (markers: MapMarker[]) => (
      <MapContainer center={[13.2, 100.5]} zoom={10} maxZoom={18} style={{ height: 400, width: 400 }}>
        <MarkerLayer markers={markers} />
        <CaptureMap onMap={(instance) => { map = instance; }} />
      </MapContainer>
    );
    const { rerender, unmount } = render(view([marker('a', 13.1), marker('b', 13.2)]));
    expect(markerGroupOf(map!)).toHaveLength(1);
    const [group] = markerGroupOf(map!);
    expect(group.getLayers()).toHaveLength(2);

    rerender(view([marker('b', 13.2), marker('c', 13.3), marker('d', 13.4)]));
    expect(markerGroupOf(map!)).toEqual([group]);
    expect(group.getLayers()).toHaveLength(3);

    const mapAfter = map!;
    const removeLayer = vi.spyOn(mapAfter, 'removeLayer');
    unmount();
    expect(removeLayer).toHaveBeenCalledWith(group);
  });
});
