import { render } from '@testing-library/react';
import L from 'leaflet';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { MapMarker } from '@/components/map/MarkerLayer';
import { LiveMapViewport } from './LiveMapViewport';

const map = vi.hoisted(() => ({
  fitBounds: vi.fn(), stop: vi.fn(), panBy: vi.fn(), getSize: vi.fn(() => ({ x: 728, y: 664 })),
  latLngToContainerPoint: vi.fn(() => ({ x: 100, y: 100 })),
}));
vi.mock('react-leaflet', () => ({ useMap: () => map }));

const markers: MapMarker[] = [{
  id: '1', lat: 13.8462, lng: 99.92336, title: 'Bodytest', icon: L.divIcon({}),
}];

describe('LiveMapViewport selection requests', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    map.latLngToContainerPoint.mockReturnValue({ x: 100, y: 100 });
    map.getSize.mockReturnValue({ x: 728, y: 664 });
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
    map.latLngToContainerPoint.mockReturnValue({ x: 364.4, y: 497.6 });
    const { rerender } = render(<LiveMapViewport markers={markers} selectedId="1" focusRequest={1} />);
    rerender(<LiveMapViewport markers={markers} selectedId="1" focusRequest={2} />);
    expect(map.panBy).not.toHaveBeenCalled();
    expect(map.fitBounds).not.toHaveBeenCalled();
  });

  it('can return to the same camera after a manual pan', () => {
    map.latLngToContainerPoint.mockReturnValue({ x: 364, y: 498 });
    const { rerender } = render(<LiveMapViewport markers={markers} selectedId="1" focusRequest={1} />);
    vi.clearAllMocks();
    map.latLngToContainerPoint.mockReturnValue({ x: 150, y: 200 });
    rerender(<LiveMapViewport markers={markers} selectedId="1" focusRequest={2} />);
    expect(map.panBy).toHaveBeenCalledOnce();
  });

  it('honors reduced motion when focusing a camera', () => {
    vi.mocked(window.matchMedia).mockReturnValue({ ...window.matchMedia(''), matches: true });
    const { rerender } = render(<LiveMapViewport markers={markers} selectedId={null} />);
    rerender(<LiveMapViewport markers={markers} selectedId="1" focusRequest={1} />);
    expect(map.panBy.mock.calls[0][1]).toMatchObject({ animate: false });
  });

  it('animates explicit focus requests and reserves room for the card above the pin', () => {
    const { rerender } = render(<LiveMapViewport markers={markers} selectedId="1" focusRequest={1} bottomPadding={180} />);
    vi.clearAllMocks();
    rerender(<LiveMapViewport markers={markers} selectedId="1" focusRequest={2} bottomPadding={180} />);
    expect(map.panBy).toHaveBeenCalledOnce();
    const [offset, options] = map.panBy.mock.calls[0];
    expect(offset).toEqual([-264, -332]);
    expect(options.animate).toBe(true);
    expect(options.duration).toBeGreaterThan(0.45);
    expect(options.duration).toBeLessThan(1.1);
  });

  it('allows more time for longer pans from the camera list, up to 1.1 seconds', () => {
    const { rerender } = render(<LiveMapViewport markers={markers} selectedId={null} />);
    const durations = [20, 500, 2000].map((distance, index) => {
      map.latLngToContainerPoint.mockReturnValue({ x: 364 + distance, y: 498 });
      rerender(<LiveMapViewport markers={markers} selectedId="1" focusRequest={index + 1} />);
      return map.panBy.mock.calls[index][1].duration;
    });
    expect(durations[0]).toBeGreaterThanOrEqual(0.45);
    expect(durations[1]).toBeGreaterThan(durations[0]);
    expect(durations[2]).toBeGreaterThan(durations[1]);
    expect(durations[2]).toBe(1.1);
  });

  it('pans at the current scale when switching cameras, even during another pan', () => {
    const cameras = [...markers, { ...markers[0], id: '2', lat: 14.2 }];
    const { rerender } = render(<LiveMapViewport markers={cameras} selectedId="1" focusRequest={1} />);
    map.latLngToContainerPoint.mockReturnValue({ x: 1900, y: -150 });
    rerender(<LiveMapViewport markers={cameras} selectedId="2" focusRequest={2} />);
    expect(map.stop).toHaveBeenCalledTimes(2);
    expect(map.latLngToContainerPoint).toHaveBeenLastCalledWith([14.2, 99.92336]);
    expect(map.panBy).toHaveBeenLastCalledWith([1536, -648], expect.anything());
    expect(map.fitBounds).not.toHaveBeenCalled();
  });

  it('pans once to a camera chosen from the list when its first position arrives later', () => {
    const second = { ...markers[0], id: '2', lat: 14.2 };
    const { rerender } = render(<LiveMapViewport markers={markers} selectedId={null} focusRequest={0} />);
    rerender(<LiveMapViewport markers={markers} selectedId="2" focusRequest={1} />);
    expect(map.panBy).not.toHaveBeenCalled();

    rerender(<LiveMapViewport markers={[...markers, second]} selectedId="2" focusRequest={1} />);
    expect(map.latLngToContainerPoint).toHaveBeenLastCalledWith([14.2, 99.92336]);
    expect(map.panBy).toHaveBeenCalledOnce();
    expect(map.panBy.mock.calls[0][1].duration).toBeGreaterThan(0.45);

    rerender(<LiveMapViewport markers={[...markers, { ...second, lat: 14.3 }]} selectedId="2" focusRequest={1} />);
    expect(map.panBy).toHaveBeenCalledOnce();
  });

  it('drops a waiting list choice once its details are closed', () => {
    map.latLngToContainerPoint.mockReturnValue({ x: 100, y: 450 });
    const { rerender } = render(<LiveMapViewport markers={markers} selectedId={null} focusRequest={0} />);
    rerender(<LiveMapViewport markers={markers} selectedId="2" focusRequest={1} />);
    rerender(<LiveMapViewport markers={markers} selectedId={null} focusRequest={1} />);
    rerender(<LiveMapViewport markers={[...markers, { ...markers[0], id: '2' }]} selectedId="2" focusRequest={1} />);
    expect(map.panBy).not.toHaveBeenCalled();
  });

  it('does not reset a manual pan on ordinary realtime position updates', () => {
    const { rerender } = render(<LiveMapViewport markers={markers} selectedId="1" focusRequest={1} />);
    vi.clearAllMocks();
    rerender(<LiveMapViewport markers={[{ ...markers[0], lat: 13.85 }]} selectedId="1" focusRequest={1} />);
    expect(map.fitBounds).not.toHaveBeenCalled();
    expect(map.panBy).not.toHaveBeenCalled();
  });

  it('sets the initial overview immediately and keeps it when an opened marker has room for its card', () => {
    map.latLngToContainerPoint.mockReturnValue({ x: 100, y: 450 });
    const overview = [...markers, { ...markers[0], id: '2', lat: 14.2 }];
    const { rerender } = render(<LiveMapViewport markers={overview} selectedId={null} />);
    expect(map.fitBounds).toHaveBeenCalledOnce();
    expect(map.panBy).not.toHaveBeenCalled();
    vi.clearAllMocks();
    rerender(<LiveMapViewport markers={overview} selectedId="1" />);
    rerender(<LiveMapViewport markers={overview} selectedId="2" />);
    expect(map.fitBounds).not.toHaveBeenCalled();
    expect(map.panBy).not.toHaveBeenCalled();
  });

  it('moves the map down just enough for the whole card when a marker near the top is opened', () => {
    map.latLngToContainerPoint.mockReturnValue({ x: 650, y: 200 });
    const { rerender } = render(<LiveMapViewport markers={markers} selectedId={null} topPadding={80} />);
    rerender(<LiveMapViewport markers={markers} selectedId="1" topPadding={80} />);
    expect(map.panBy).toHaveBeenCalledOnce();
    expect(map.panBy).toHaveBeenCalledWith([0, -260], expect.objectContaining({ duration: 0.2 }));
  });

  it('keeps an opened marker above the bottom edge of a short map', () => {
    map.getSize.mockReturnValue({ x: 728, y: 400 });
    map.latLngToContainerPoint.mockReturnValue({ x: 300, y: 100 });
    const { rerender } = render(<LiveMapViewport markers={markers} selectedId={null} topPadding={80} />);
    rerender(<LiveMapViewport markers={markers} selectedId="1" topPadding={80} />);
    expect(map.panBy.mock.calls[0][0]).toEqual([0, -252]);
  });

  it('does not pull the map back when an opened marker is dragged or moves towards the top', () => {
    map.latLngToContainerPoint.mockReturnValue({ x: 300, y: 500 });
    const { rerender } = render(<LiveMapViewport markers={markers} selectedId={null} />);
    rerender(<LiveMapViewport markers={markers} selectedId="1" />);
    map.latLngToContainerPoint.mockReturnValue({ x: 300, y: 100 });
    rerender(<LiveMapViewport markers={[{ ...markers[0], lat: 13.9 }]} selectedId="1" />);
    expect(map.panBy).not.toHaveBeenCalled();
  });
});
