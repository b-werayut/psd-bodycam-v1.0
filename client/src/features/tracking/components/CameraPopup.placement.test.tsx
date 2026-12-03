import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { actionToast } from '@/components/ui/action-toast';
import { LanguageProvider } from '@/i18n/LanguageProvider';
import { signIn, signOut } from '@/test/renderPage';
import type { LiveDevice } from '../liveMerge';
import { CameraPopup, CameraPopupContent } from './CameraPopup';

vi.mock('@/components/ui/action-toast', () => ({ actionToast: { success: vi.fn(), error: vi.fn() } }));

type FakePopup = {
  options: Record<string, unknown>;
  getElement: () => HTMLElement | undefined;
  getLatLng: () => { lat: number; lng: number } | undefined;
  setLatLng: ReturnType<typeof vi.fn>;
  update: ReturnType<typeof vi.fn>;
};

const leaflet = vi.hoisted(() => ({
  popup: null as FakePopup | null,
  position: null as [number, number] | null,
  handlers: {} as Record<string, () => void>,
  listeners: new Map<string, () => void>(),
}));

vi.mock('react-leaflet', async () => {
  const { forwardRef, useEffect, useImperativeHandle } = await import('react');
  const map = { getSize: () => ({ x: 728, y: 664 }), latLngToContainerPoint: () => ({ x: 300, y: 300 }) };
  return {
    useMap: () => map,
    useMapEvent: (name: string, callback: () => void) => {
      useEffect(() => {
        leaflet.listeners.set(name, callback);
      }, [name, callback]);
      return map;
    },
    Popup: forwardRef(({ children, position, eventHandlers }: {
      children: ReactNode; position: [number, number]; eventHandlers: Record<string, () => void>;
    }, ref) => {
      useImperativeHandle(ref, () => leaflet.popup);
      leaflet.position = position;
      leaflet.handlers = eventHandlers;
      return <div>{children}</div>;
    }),
  };
});

const NOW = Date.parse('2026-11-23T03:00:00.000Z');
const device = (patch: Partial<LiveDevice> = {}): LiveDevice => ({
  id: '1', deviceCode: '1000027', name: 'Bodytest', lat: 13.84, lng: 99.92,
  lastFixAt: '2026-11-23T02:59:30.000Z', speedKph: null, platformState: 'online', platformStatusFetchedAt: null, live: false,
  ...patch,
});

const fakePopup = (patch: Partial<FakePopup> = {}): FakePopup => {
  const element = document.createElement('div');
  element.getBoundingClientRect = () => ({ width: 224, height: 160, top: 0, left: 0, right: 224, bottom: 160 } as DOMRect);
  return {
    options: {},
    getElement: () => element,
    getLatLng: () => ({ lat: 13.84, lng: 99.92 }),
    setLatLng: vi.fn(),
    update: vi.fn(),
    ...patch,
  };
};

function showPopup(d: LiveDevice, focusRequest = 0) {
  const onClose = vi.fn();
  const view = render(
    <LanguageProvider><MemoryRouter>
      <CameraPopup device={d} now={NOW} fixActiveSeconds={150} onClose={onClose} focusRequest={focusRequest} />
    </MemoryRouter></LanguageProvider>,
  );
  return { onClose, view };
}

describe('CameraPopup placement', () => {
  beforeEach(() => {
    leaflet.popup = fakePopup();
    leaflet.listeners.clear();
    leaflet.handlers = {};
  });

  it('moves the open card with its camera and places it beside the pin', () => {
    showPopup(device());
    const popup = leaflet.popup!;
    expect(popup.setLatLng).toHaveBeenCalledWith([13.84, 99.92]);
    expect(popup.options.autoPan).toBe(false);
    expect(popup.options.maxHeight).toBe(280);
    expect(popup.options.offset).toBeDefined();
    expect(popup.getElement()!.style.getPropertyValue('--tracking-popup-shift-x')).toMatch(/px$/);
    expect(popup.update).toHaveBeenCalled();
  });

  it('closes through the map popup remove event', () => {
    const { onClose } = showPopup(device());
    act(() => leaflet.handlers.remove());
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('a camera without a position opens at the map origin and is not moved', () => {
    showPopup(device({ lat: null, lng: null }));
    expect(leaflet.position).toEqual([0, 0]);
    expect(leaflet.popup!.setLatLng).not.toHaveBeenCalled();
  });

  it('does nothing before the map popup exists', () => {
    leaflet.popup = null;
    showPopup(device());
    expect(() => act(() => {
      leaflet.listeners.get('move')?.();
      leaflet.listeners.get('moveend')?.();
    })).not.toThrow();
    expect(screen.getByRole('region', { name: 'ข้อมูลกล้อง 1000027' })).toBeInTheDocument();
  });

  it('does not place a popup whose element is not in the page yet', () => {
    leaflet.popup = fakePopup({ getElement: () => undefined });
    showPopup(device());
    expect(leaflet.popup.update).not.toHaveBeenCalled();
    expect(leaflet.popup.options.offset).toBeUndefined();
  });

  it('does not place a popup that has no position yet', () => {
    leaflet.popup = fakePopup({ getLatLng: () => undefined });
    showPopup(device());
    expect(leaflet.popup.update).not.toHaveBeenCalled();
    expect(leaflet.popup.getElement()).not.toHaveAttribute('aria-hidden');
  });
});

const writeText = vi.fn<(text: string) => Promise<void>>();

function renderContent(d: LiveDevice, onClose?: () => void) {
  render(
    <LanguageProvider><MemoryRouter>
      <CameraPopupContent device={d} now={NOW} fixActiveSeconds={150} onClose={onClose} />
    </MemoryRouter></LanguageProvider>,
  );
}

describe('CameraPopupContent details', () => {
  beforeEach(() => {
    signIn(['tracking:view']);
    writeText.mockReset();
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  });
  afterEach(() => {
    signOut();
    vi.clearAllMocks();
  });

  it('shows a fresh fix with a clock and live GPS', () => {
    renderContent(device());
    expect(screen.getByText('GPS: ออนไลน์')).toBeInTheDocument();
    expect(screen.getByText('พิกัดล่าสุด เมื่อสักครู่').parentElement).not.toHaveClass('text-warning-foreground');
  });

  it('warns about an old fix', () => {
    renderContent(device({ lastFixAt: '2026-11-23T02:00:00.000Z' }));
    expect(screen.getByText('GPS: ไม่ทราบสถานะ')).toBeInTheDocument();
    expect(screen.getByText('พิกัดล่าสุด 1 ชั่วโมงที่แล้ว').parentElement).toHaveClass('text-warning-foreground');
  });

  it('a camera without name or position shows its code and no coordinates', () => {
    renderContent(device({ name: '  ', lat: null, lng: null, lastFixAt: null }));
    expect(screen.getByText('1000027')).toBeInTheDocument();
    expect(screen.getAllByText('ไม่มีพิกัด')).toHaveLength(1);
    expect(screen.getByText('GPS: ไม่มีพิกัด')).toBeInTheDocument();
    expect(screen.queryByText(/พิกัดล่าสุด/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'คัดลอกพิกัด' })).not.toBeInTheDocument();
  });

  it('has a close button only when it can be closed', () => {
    const onClose = vi.fn();
    renderContent(device(), onClose);
    fireEvent.click(screen.getByRole('button', { name: 'ปิดรายละเอียดกล้อง' }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('has no close button without a close handler', () => {
    renderContent(device());
    expect(screen.queryByRole('button', { name: 'ปิดรายละเอียดกล้อง' })).not.toBeInTheDocument();
  });

  it('copies the coordinates and confirms', async () => {
    writeText.mockResolvedValue(undefined);
    renderContent(device());
    fireEvent.click(screen.getByRole('button', { name: 'คัดลอกพิกัด' }));
    await waitFor(() => expect(actionToast.success).toHaveBeenCalledWith('คัดลอกพิกัดแล้ว'));
    expect(writeText).toHaveBeenCalledWith('13.84000, 99.92000');
  });

  it('reports a failed copy', async () => {
    writeText.mockRejectedValue(new Error('denied'));
    renderContent(device());
    fireEvent.click(screen.getByRole('button', { name: 'คัดลอกพิกัด' }));
    await waitFor(() => expect(actionToast.error).toHaveBeenCalledWith('คัดลอกพิกัดไม่สำเร็จ'));
  });
});
