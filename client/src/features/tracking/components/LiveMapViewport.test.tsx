import { render } from '@testing-library/react';
import L from 'leaflet';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ClusterMarker } from '@/components/map/MarkerClusterLayer';
import { LiveMapViewport } from './LiveMapViewport';

const map = vi.hoisted(() => ({
  fitBounds: vi.fn(), flyToBounds: vi.fn(), getSize: () => ({ x: 728, y: 664 }),
  getZoom: vi.fn(() => 13), getMaxZoom: () => 18,
  latLngToContainerPoint: vi.fn(() => ({ x: 100, y: 100 })),
}));
vi.mock('react-leaflet', () => ({ useMap: () => map }));

const markers: ClusterMarker[] = [{
  id: '1', lat: 13.8462, lng: 99.92336, title: 'Bodytest', icon: L.divIcon({}),
}];

describe('LiveMapViewport selection requests', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    map.getZoom.mockReturnValue(13);
    map.latLngToContainerPoint.mockReturnValue({ x: 100, y: 100 });
    vi.spyOn(window, 'matchMedia').mockReturnValue({ ...window.matchMedia(''), matches: false });
  });
  afterEach(() => vi.restoreAllMocks());

  it('leaves the map alone until there is a camera to show', () => {
    const { rerender } = render(<LiveMapViewport markers={[]} selectedId={null} />);
    expect(map.fitBounds).not.toHaveBeenCalled();
    rerender(<LiveMapViewport markers={markers} selectedId={null} />);
    expect(map.fitBounds).toHaveBeenCalledOnce();
  });

  it('keeps the view still when a repeat request is already framed, including subpixel rounding', () => {
    map.getZoom.mockReturnValue(15);
    map.latLngToContainerPoint.mockReturnValue({ x: 364.4, y: 497.6 });
    const { rerender } = render(<LiveMapViewport markers={markers} selectedId="1" focusRequest={1} />);
    rerender(<LiveMapViewport markers={markers} selectedId="1" focusRequest={2} />);
    expect(map.flyToBounds).not.toHaveBeenCalled();
    expect(map.fitBounds).not.toHaveBeenCalled();
  });

  it('can return to the same camera after a manual pan', () => {
    map.getZoom.mockReturnValue(15);
    map.latLngToContainerPoint.mockReturnValue({ x: 364, y: 498 });
    const { rerender } = render(<LiveMapViewport markers={markers} selectedId="1" focusRequest={1} />);
    vi.clearAllMocks();
    map.latLngToContainerPoint.mockReturnValue({ x: 150, y: 200 });
    rerender(<LiveMapViewport markers={markers} selectedId="1" focusRequest={2} />);
    expect(map.flyToBounds).toHaveBeenCalledOnce();
  });

  it('honors reduced motion when focusing a camera', () => {
    vi.mocked(window.matchMedia).mockReturnValue({ ...window.matchMedia(''), matches: true });
    render(<LiveMapViewport markers={markers} selectedId="1" />);
    expect(map.flyToBounds.mock.calls[0][1]).toMatchObject({ animate: false });
  });

  it('animates explicit focus requests and reserves room for the card above the pin', () => {
    const { rerender } = render(<LiveMapViewport markers={markers} selectedId="1" focusRequest={1} bottomPadding={180} />);
    vi.clearAllMocks();
    rerender(<LiveMapViewport markers={markers} selectedId="1" focusRequest={2} bottomPadding={180} />);
    expect(map.flyToBounds).toHaveBeenCalledOnce();
    const [bounds, options] = map.flyToBounds.mock.calls[0];
    expect(bounds.getCenter()).toEqual(L.latLng(13.8462, 99.92336));
    expect(options).toMatchObject({ paddingBottomRight: [32, 180], maxZoom: 15, animate: true });
    expect(options.paddingTopLeft[1]).toBeGreaterThan(300);
    expect(options.duration).toBeGreaterThan(0);
  });

  it('does not reset a manual pan on ordinary realtime position updates', () => {
    const { rerender } = render(<LiveMapViewport markers={markers} selectedId="1" focusRequest={1} />);
    vi.clearAllMocks();
    rerender(<LiveMapViewport markers={[{ ...markers[0], lat: 13.85 }]} selectedId="1" focusRequest={1} />);
    expect(map.fitBounds).not.toHaveBeenCalled();
    expect(map.flyToBounds).not.toHaveBeenCalled();
  });

  it('sets the initial overview immediately and animates subsequent marker selections', () => {
    const overview = [...markers, { ...markers[0], id: '2', lat: 14.2 }];
    const { rerender } = render(<LiveMapViewport markers={overview} selectedId={null} />);
    expect(map.fitBounds).toHaveBeenCalledOnce();
    expect(map.flyToBounds).not.toHaveBeenCalled();
    vi.clearAllMocks();
    rerender(<LiveMapViewport markers={overview} selectedId="1" />);
    rerender(<LiveMapViewport markers={overview} selectedId="2" />);
    expect(map.fitBounds).not.toHaveBeenCalled();
    expect(map.flyToBounds).toHaveBeenCalledTimes(2);
  });
});
