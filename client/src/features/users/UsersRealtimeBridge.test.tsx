import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createRealtimeSubscribe } from '@/lib/realtimeEvents';
import { UsersRealtimeBridge } from './UsersRealtimeBridge';

type Listener = (payload: unknown) => void;
const listeners = vi.hoisted(() => new Map<string, Set<(p: unknown) => void>>());

vi.mock('@/providers/RealtimeProvider', () => ({
  useRealtime: () => ({ connected: true, subscribe }),
}));

const subscribe = createRealtimeSubscribe({
  on: (event, listener: Listener) => {
    const set = listeners.get(event) ?? new Set<Listener>();
    set.add(listener);
    listeners.set(event, set);
  },
  off: (event, listener) => listeners.get(event)?.delete(listener),
});

const emit = (event: string) => listeners.get(event)?.forEach((listener) => listener({}));

beforeEach(() => {
  listeners.clear();
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

describe('UsersRealtimeBridge', () => {
  it('refetches users and activation requests once per burst of activation requests', () => {
    const client = new QueryClient();
    const spy = vi.spyOn(client, 'invalidateQueries');
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const view = render(<UsersRealtimeBridge />, { wrapper });

    emit('users:activation-requested');
    emit('users:activation-requested');
    act(() => vi.advanceTimersByTime(499));
    expect(spy).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(spy).toHaveBeenCalledTimes(2);
    expect(spy).toHaveBeenCalledWith({ queryKey: ['users'] });
    expect(spy).toHaveBeenCalledWith({ queryKey: ['activation-requests'] });

    view.unmount();
    expect(listeners.get('users:activation-requested')?.size ?? 0).toBe(0);
  });
});
