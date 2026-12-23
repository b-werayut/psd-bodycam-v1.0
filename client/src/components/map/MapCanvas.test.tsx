import { act, fireEvent, render, screen } from '@testing-library/react';
import L from 'leaflet';
import { useLayoutEffect } from 'react';
import { useMap } from 'react-leaflet';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { LanguageProvider } from '@/i18n/LanguageProvider';
import { useLanguage } from '@/i18n/useLanguage';
import { LiveMapViewport } from '@/features/tracking/components/LiveMapViewport';
import { MapCanvas } from './MapCanvas';

function CaptureMap({ onMap }: { onMap: (map: L.Map) => void }) {
  const map = useMap();
  useLayoutEffect(() => onMap(map), [map, onMap]);
  return null;
}

describe('MapCanvas container resizing', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('fits the first live snapshot before camera markers can be painted', () => {
    let center: L.LatLng | undefined;
    render(
      <LanguageProvider>
        <MapCanvas center={[0, 0]} zoom={4}>
          <LiveMapViewport markers={[{ id: '1', lat: 13.75, lng: 100.5, icon: L.divIcon({}) }]} selectedId={null} />
          <CaptureMap onMap={(map) => { center = map.getCenter(); }} />
        </MapCanvas>
      </LanguageProvider>,
    );
    expect(center?.lat).toBeGreaterThan(13);
    expect(center?.lat).toBeLessThan(14);
    expect(center?.lng).toBeGreaterThan(100);
    expect(center?.lng).toBeLessThan(101);
  });

  it('updates the map viewport and preserves its geographic center when the sidebar changes width', () => {
    let width = 400;
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => width);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(400);
    const observers = new Set<ResizeObserverCallback>();
    vi.stubGlobal('ResizeObserver', class {
      constructor(private callback: ResizeObserverCallback) {}
      observe() { observers.add(this.callback); }
      disconnect() { observers.delete(this.callback); }
    });
    let map: L.Map | undefined;
    const { unmount } = render(
      <LanguageProvider>
        <MapCanvas><CaptureMap onMap={(instance) => { map = instance; }} /></MapCanvas>
      </LanguageProvider>,
    );
    const before = map!.getCenter();
    expect(map!.getSize().x).toBe(400);

    width = 600;
    for (const callback of observers) callback([], {} as ResizeObserver);

    expect(map!.getSize().x).toBe(600);
    expect(map!.project(map!.getCenter()).distanceTo(map!.project(before))).toBeLessThan(1);
    unmount();
    expect(observers.size).toBe(0);
  });

  it('updates the zoom controls in place when switching languages without resetting the map', () => {
    function LanguageSwitch() {
      const { toggleLanguage } = useLanguage();
      return <button onClick={toggleLanguage}>Language</button>;
    }
    const { container } = render(
      <LanguageProvider>
        <LanguageSwitch />
        <MapCanvas zoomControlPosition="topright" />
      </LanguageProvider>,
    );
    const toggle = screen.getByRole('button', { name: 'Language' });
    const map = container.querySelector('.leaflet-container');
    expect(screen.getByRole('button', { name: 'ขยายแผนที่' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'ย่อแผนที่' })).toBeInTheDocument();

    fireEvent.click(toggle);
    expect(screen.getByRole('button', { name: 'Zoom in' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Zoom out' })).toBeInTheDocument();
    expect(container.querySelectorAll('.leaflet-control-zoom')).toHaveLength(1);
    expect(container.querySelector('.leaflet-container')).toBe(map);
    fireEvent.click(toggle);
  });

  it.each(['topleft', 'topright'] as const)('keeps tile errors clear of %s zoom controls and clears them on recovery', (position) => {
    let map: L.Map | undefined;
    render(
      <LanguageProvider>
        <MapCanvas zoomControlPosition={position}><CaptureMap onMap={(instance) => { map = instance; }} /></MapCanvas>
      </LanguageProvider>,
    );
    let tiles: L.TileLayer | undefined;
    map!.eachLayer((layer) => { if (layer instanceof L.TileLayer) tiles = layer; });
    expect(screen.queryByRole('status')).not.toBeInTheDocument();

    act(() => { tiles!.fire('tileerror'); });
    expect(screen.getByRole('status')).toHaveTextContent('โหลดแผนที่พื้นหลังไม่ได้');
    expect(screen.getByRole('status')).toHaveClass(position === 'topright' ? 'right-16' : 'left-16');

    act(() => { tiles!.fire('tileload'); });
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('renders without resize syncing where ResizeObserver is unavailable', () => {
    vi.stubGlobal('ResizeObserver', undefined);
    let map: L.Map | undefined;
    const { unmount } = render(
      <LanguageProvider>
        <MapCanvas className="extra"><CaptureMap onMap={(instance) => { map = instance; }} /></MapCanvas>
      </LanguageProvider>,
    );
    expect(map).toBeDefined();
    expect(() => unmount()).not.toThrow();
  });
});
