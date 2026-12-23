import { act, render, screen } from '@testing-library/react';
import L from 'leaflet';
import { useLayoutEffect } from 'react';
import { MapContainer, useMap } from 'react-leaflet';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { LanguageProvider } from '@/i18n/LanguageProvider';
import type { RouteHistory } from '../history.api';
import { RouteLayers } from './RouteLayers';

const route: RouteHistory = {
  device: { id: '1', code: 'SIM-0001', name: null },
  from: '2026-11-22T17:00:00.000Z',
  to: '2026-11-23T17:00:00.000Z',
  rules: { stopRadiusM: 50, stopMinMinutes: 5, gapSeconds: 150 },
  pointCount: 4,
  suspectCount: 0,
  staleStartCount: 0,
  spikeCount: 0,
  smoothedCount: 0,
  truncated: false,
  start: { lat: 13.75, lng: 100.5, at: '2026-11-23T01:00:00.000Z' },
  end: { lat: 13.8, lng: 100.6, at: '2026-11-23T03:00:00.000Z' },
  totalDistanceM: 13_000,
  totalDistanceApprox: true,
  segments: [
    [
      [13.75, 100.5],
      [13.76, 100.5],
    ],
    [
      [13.79, 100.6],
      [13.8, 100.6],
    ],
  ],
  gaps: [
    {
      kind: 'gap',
      startAt: '2026-11-23T01:30:00.000Z',
      endAt: '2026-11-23T02:30:00.000Z',
      seconds: 3600,
      from: { lat: 13.76, lng: 100.5 },
      to: { lat: 13.79, lng: 100.6 },
      distanceM: 11_300,
    },
  ],
  timeline: [],
};

function ViewBeforePaint({ onView }: { onView: (center: L.LatLng) => void }) {
  const map = useMap();
  useLayoutEffect(() => onView(map.getCenter()), [map, onView]);
  return null;
}

describe('RouteLayers (review #1)', () => {
  const browser = L.Browser as { svg: boolean };
  const hadSvg = browser.svg;
  beforeAll(() => {
    browser.svg = true;
  });
  afterAll(() => {
    browser.svg = hadSvg;
  });

  it('positions the route before its first paint instead of showing pins at the default view', () => {
    let center: L.LatLng | undefined;
    render(
      <LanguageProvider>
        <MapContainer center={[0, 0]} zoom={4} style={{ height: 400, width: 400 }}>
          <RouteLayers route={route} focus={null} />
          <ViewBeforePaint onView={(view) => { center = view; }} />
        </MapContainer>
      </LanguageProvider>,
    );
    expect(center?.lat).toBeGreaterThan(13);
    expect(center?.lat).toBeLessThan(14);
    expect(center?.lng).toBeGreaterThan(100);
    expect(center?.lng).toBeLessThan(101);
  });

  it('draws travelled segments solid and no-signal gaps dashed, even on a canvas-preferring map', () => {
    const { container } = render(
      <LanguageProvider>
        {}
        <MapContainer center={[13.77, 100.55]} zoom={12} preferCanvas style={{ height: 400, width: 400 }}>
          <RouteLayers route={route} focus={null} />
        </MapContainer>
      </LanguageProvider>,
    );
    const lines = container.querySelectorAll('path.route-line');
    const gaps = container.querySelectorAll('path.route-gap-line');
    expect(lines).toHaveLength(2);
    expect(gaps).toHaveLength(1);
    expect(gaps[0].getAttribute('stroke-dasharray')).toBe('6 8');
    expect(lines[0].getAttribute('stroke-dasharray')).toBeNull();
  });

  describe('framing and pins', () => {
    afterEach(() => vi.restoreAllMocks());

    const renderRoute = (value: RouteHistory, focus: [number, number] | null = null) => render(
      <LanguageProvider>
        <MapContainer center={[13.77, 100.55]} zoom={12} style={{ height: 400, width: 400 }}>
          <RouteLayers route={value} focus={focus} />
        </MapContainer>
      </LanguageProvider>,
    );
    const desktop = (matches: boolean) => {
      const base = window.matchMedia('');
      vi.spyOn(window, 'matchMedia').mockImplementation((query) => ({
        ...base,
        media: query,
        matches: query.includes('min-width') ? matches : query.includes('prefers-reduced-motion'),
      }));
    };

    it('draws a numbered pin per stop and labels the start and end', () => {
      const stop = (index: number, lat: number) => ({
        kind: 'stop' as const, index, startAt: '2026-11-23T01:00:00.000Z', endAt: '2026-11-23T01:10:00.000Z',
        seconds: 600, lat, lng: 100.5, noSignalSeconds: 0, distanceFromPrevM: 0, distanceFromPrevApprox: false,
      });
      const { container } = renderRoute({ ...route, timeline: [stop(1, 13.76), route.gaps[0], stop(2, 13.78)] });
      const stops = [...container.querySelectorAll('.route-pin[data-kind="stop"]')].map((pin) => pin.textContent);
      expect(stops).toEqual(['1', '2']);
      expect(container.querySelectorAll('.route-pin[data-kind="start"]')).toHaveLength(1);
      expect(container.querySelectorAll('.route-pin[data-kind="end"]')).toHaveLength(1);
    });

    it('frames only the drawn segments when the route has no start or end pin', () => {
      desktop(true);
      const fitBounds = vi.spyOn(L.Map.prototype, 'fitBounds');
      const { container } = renderRoute({ ...route, start: null, end: null, gaps: [] });
      expect(container.querySelectorAll('.route-pin')).toHaveLength(0);
      expect(fitBounds).toHaveBeenCalledOnce();
      const [bounds, options] = fitBounds.mock.calls[0];
      expect((bounds as L.LatLngBounds).getNorth()).toBe(13.8);
      expect(options).toMatchObject({ paddingTopLeft: [32, 32], maxZoom: 17 });
    });

    it('does not move the map for a route with nothing to draw', () => {
      const fitBounds = vi.spyOn(L.Map.prototype, 'fitBounds');
      renderRoute({ ...route, start: null, end: null, segments: [], gaps: [] });
      expect(fitBounds).not.toHaveBeenCalled();
    });

    it('zooms in on a focused point, leaving room for the panel button on small screens', () => {
      desktop(false);
      const fitBounds = vi.spyOn(L.Map.prototype, 'fitBounds');
      renderRoute(route, [13.79, 100.6]);
      const [bounds, options] = fitBounds.mock.calls[1];
      expect((bounds as L.LatLngBounds).getCenter()).toEqual(L.latLng(13.79, 100.6));
      expect(options).toMatchObject({ paddingTopLeft: [32, 80], paddingBottomRight: [32, 32], animate: false });
      expect((options as { maxZoom: number }).maxZoom).toBeGreaterThanOrEqual(16);
    });

    it('zooms in on a focused point with even padding on a wide screen', () => {
      desktop(true);
      const fitBounds = vi.spyOn(L.Map.prototype, 'fitBounds');
      renderRoute(route, [13.79, 100.6]);
      expect(fitBounds.mock.calls[1][1]).toMatchObject({ paddingTopLeft: [32, 32] });
    });
  });

  describe('point popups', () => {
    let map: L.Map | undefined;
    function CaptureMap() {
      map = useMap();
      return null;
    }
    const renderWithMap = (value: RouteHistory) => render(
      <LanguageProvider>
        <MapContainer center={[13.77, 100.55]} zoom={12} style={{ height: 400, width: 400 }}>
          <RouteLayers route={value} focus={null} />
          <CaptureMap />
        </MapContainer>
      </LanguageProvider>,
    );
    const layersOf = <T extends L.Layer>(kind: abstract new (...args: never[]) => T): T[] => {
      const found: T[] = [];
      map?.eachLayer((layer) => {
        if (layer instanceof kind) found.push(layer);
      });
      return found;
    };
    const markerAt = (lat: number, lng: number) =>
      layersOf(L.Marker).find((marker) => marker.getLatLng().equals([lat, lng]))!;
    const openPopups = () => document.querySelectorAll('.route-point-popup');
    const stop = {
      kind: 'stop' as const, index: 1, startAt: '2026-11-23T01:00:00.000Z', endAt: '2026-11-23T01:10:00.000Z',
      seconds: 600, lat: 13.765, lng: 100.52, noSignalSeconds: 0, distanceFromPrevM: 0, distanceFromPrevApprox: false,
    };

    it('shows the time and coordinates of the start, end and stop pins with a copy button', () => {
      renderWithMap({ ...route, timeline: [stop] });

      act(() => markerAt(13.75, 100.5).openPopup());
      expect(openPopups()).toHaveLength(1);
      expect(openPopups()[0]).toHaveTextContent('จุดเริ่ม');
      expect(openPopups()[0]).toHaveTextContent('13.750000, 100.500000');
      expect(screen.getByRole('button', { name: 'คัดลอกพิกัด จุดเริ่ม' })).toBeInTheDocument();

      act(() => markerAt(13.8, 100.6).openPopup());
      expect(openPopups()).toHaveLength(1);
      expect(openPopups()[0]).toHaveTextContent('จุดสิ้นสุด');
      expect(openPopups()[0]).toHaveTextContent('13.800000, 100.600000');

      act(() => markerAt(13.765, 100.52).openPopup());
      expect(openPopups()[0]).toHaveTextContent('จุดแวะที่ 1');
      expect(openPopups()[0]).toHaveTextContent('เริ่มแวะ 08:00:00');
      expect(openPopups()[0]).toHaveTextContent('สิ้นสุดแวะ 08:10:00');
      expect(openPopups()[0]).toHaveTextContent('รวม 10 นาที');
      expect(screen.getByRole('button', { name: 'คัดลอกพิกัด จุดแวะที่ 1' })).toBeInTheDocument();
    });

    it('shows both dates for a stop that crosses midnight in Bangkok', () => {
      renderWithMap({ ...route, timeline: [{
        ...stop, startAt: '2026-11-23T16:55:00.000Z', endAt: '2026-11-23T17:10:00.000Z', seconds: 900,
      }] });
      act(() => markerAt(13.765, 100.52).openPopup());
      expect(openPopups()[0]).toHaveTextContent('23 พ.ย. 2569');
      expect(openPopups()[0]).toHaveTextContent('24 พ.ย. 2569');
      expect(openPopups()[0]).toHaveTextContent('เริ่มแวะ 23:55:00');
      expect(openPopups()[0]).toHaveTextContent('สิ้นสุดแวะ 00:10:00');
      expect(openPopups()[0]).toHaveTextContent('รวม 15 นาที');
    });

    it('keeps the card compact: no paragraph margins from the map popup styles', () => {
      renderWithMap(route);
      act(() => markerAt(13.75, 100.5).openPopup());
      expect(openPopups()[0].querySelector('p')).toBeNull();
    });

    it('closes the open popup and frames the whole route again when asked to refit', () => {
      const mapWith = (fitRequest: number) => (
        <LanguageProvider>
          <MapContainer center={[13.77, 100.55]} zoom={12} style={{ height: 400, width: 400 }}>
            <RouteLayers route={route} focus={null} fitRequest={fitRequest} />
            <CaptureMap />
          </MapContainer>
        </LanguageProvider>
      );
      const { rerender } = render(mapWith(0));
      act(() => markerAt(13.75, 100.5).openPopup());
      expect(openPopups()).toHaveLength(1);
      const fitBounds = vi.spyOn(map!, 'fitBounds');

      rerender(mapWith(1));

      expect(openPopups()).toHaveLength(0);
      expect(fitBounds).toHaveBeenCalledOnce();
      expect((fitBounds.mock.calls[0]![0] as L.LatLngBounds).getNorth()).toBe(13.8);
    });

    it('opens no popup for a click on the route or a no-signal line', () => {
      renderWithMap(route);
      act(() => {
        for (const line of layersOf(L.Polyline)) line.fire('click', { latlng: L.latLng(13.76, 100.5) });
      });
      expect(openPopups()).toHaveLength(0);
    });
  });
});
