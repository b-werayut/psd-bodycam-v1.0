import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { actionToast } from '@/components/ui/action-toast';
import { Toaster } from '@/components/ui/sonner';
import { LanguageProvider } from '@/i18n/LanguageProvider';
import { createRealtimeSubscribe } from '@/lib/realtimeEvents';
import { AlertRealtimeBridge } from './AlertRealtimeBridge';

type Listener = (payload: unknown) => void;
const realtime = vi.hoisted(() => ({
  connected: true,
  listeners: new Map<string, Set<(p: unknown) => void>>(),
}));

const navigate = vi.hoisted(() => vi.fn());
vi.mock('@/lib/useAppNavigate', () => ({ useAppNavigate: () => navigate }));

vi.mock('@/providers/RealtimeProvider', () => ({
  useRealtime: () => ({
    connected: realtime.connected,
    subscribe,
  }),
}));

const subscribe = createRealtimeSubscribe({
  on: (event, listener: Listener) => {
    const set = realtime.listeners.get(event) ?? new Set<Listener>();
    set.add(listener);
    realtime.listeners.set(event, set);
  },
  off: (event, listener) => realtime.listeners.get(event)?.delete(listener),
});

const emit = (event: string, payload: unknown = {}) =>
  realtime.listeners.get(event)?.forEach((listener) => listener(payload));

function setup() {
  const client = new QueryClient();
  const spy = vi.spyOn(client, 'invalidateQueries');
  const wrapper = ({ children }: { children: ReactNode }) => (
    <LanguageProvider>
      <QueryClientProvider client={client}>
        <MemoryRouter>{children}</MemoryRouter>
        <Toaster />
      </QueryClientProvider>
    </LanguageProvider>
  );
  const view = render(<AlertRealtimeBridge />, { wrapper });
  return { spy, view };
}

beforeEach(() => {
  realtime.connected = true;
  realtime.listeners.clear();
});

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('AlertRealtimeBridge', () => {
  it('alert:new shows a toast and invalidates alerts', async () => {
    const { spy } = setup();

    act(() => emit('alert:new', { alertId: '1', alertType: 13, title: 'กล้อง SIM-0007 หาย', message: 'ตรวจที่ DSS' }));

    expect((await screen.findAllByText('กล้อง SIM-0007 หาย')).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('button', { name: 'ดู' }).length).toBeGreaterThan(0);
    expect(spy).toHaveBeenCalledWith({ queryKey: ['alerts'] });
  });

  it('alert:changed invalidates once after 500 ms for a burst of events', () => {
    vi.useFakeTimers();
    const { spy } = setup();

    act(() => {
      emit('alert:changed', { alertId: '1', alertType: 13, status: 2 });
      emit('alert:changed', { alertId: '2', alertType: 13, status: 3 });
      emit('alert:changed', { alertId: '3', alertType: 13, status: 3 });
      vi.advanceTimersByTime(499);
    });
    expect(spy).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(spy).toHaveBeenCalledExactlyOnceWith({ queryKey: ['alerts'] });
  });

  it('reconnect invalidates alerts but the first connected render does not', () => {
    realtime.connected = false;
    const { spy, view } = setup();
    expect(spy).not.toHaveBeenCalled();

    realtime.connected = true;
    view.rerender(<AlertRealtimeBridge />);

    expect(spy).toHaveBeenCalledExactlyOnceWith({ queryKey: ['alerts'] });
  });

  it('does not invalidate on mount while already connected', () => {
    const { spy } = setup();
    expect(spy).not.toHaveBeenCalled();
  });

  it('alert:new without text fields still toasts and the view action opens new alerts', () => {
    const alert = vi.spyOn(actionToast, 'alert');
    const { spy } = setup();

    act(() => emit('alert:new', { alertId: '1', alertType: 13, title: 42 }));

    expect(alert).toHaveBeenCalledWith('', undefined, { label: 'ดู', onClick: expect.any(Function) });
    expect(spy).toHaveBeenCalledWith({ queryKey: ['alerts'] });
    alert.mock.calls[0][2].onClick();
    expect(navigate).toHaveBeenCalledWith('/notifications?status=1');
    alert.mockRestore();
  });
});
