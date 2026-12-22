import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';

import { actionToast } from '@/components/ui/action-toast';
import { LanguageProvider } from '@/i18n/LanguageProvider';
import { createRealtimeSubscribe } from '@/lib/realtimeEvents';
import { signIn, signOut } from '@/test/renderPage';
import { setupRequesterSummary, UsersRealtimeBridge } from './UsersRealtimeBridge';

type Listener = (payload: unknown) => void;
const listeners = vi.hoisted(() => new Map<string, Set<(p: unknown) => void>>());

const navigate = vi.hoisted(() => vi.fn());
vi.mock('@/lib/useAppNavigate', () => ({ useAppNavigate: () => navigate }));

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

const requester = { displayName: 'สมชาย ใจดี', employeeCode: 'EMP-0002', deviceName: 'Pixel 8' };

const emit = (payload: unknown = requester) =>
  listeners.get('users:activation-requested')?.forEach((listener) => listener(payload));

function setup() {
  const client = new QueryClient();
  const spy = vi.spyOn(client, 'invalidateQueries');
  const wrapper = ({ children }: { children: ReactNode }) => (
    <LanguageProvider>
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    </LanguageProvider>
  );
  const view = render(<UsersRealtimeBridge />, { wrapper });
  return { spy, view };
}

let alert: MockInstance<typeof actionToast.alert>;

beforeEach(() => {
  signIn(['users:manage']);
  listeners.clear();
  navigate.mockReset();
  alert = vi.spyOn(actionToast, 'alert').mockReturnValue('toast');
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  alert.mockRestore();
  signOut();
});

describe('UsersRealtimeBridge', () => {
  it('refetches users and activation requests once per burst of activation requests', () => {
    const { spy, view } = setup();

    emit();
    emit();
    act(() => vi.advanceTimersByTime(499));
    expect(spy).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(spy).toHaveBeenCalledTimes(2);
    expect(spy).toHaveBeenCalledWith({ queryKey: ['users'] });
    expect(spy).toHaveBeenCalledWith({ queryKey: ['activation-requests'] });

    view.unmount();
    expect(listeners.get('users:activation-requested')?.size ?? 0).toBe(0);
  });

  it('toasts every request with the requester and opens the users page', () => {
    setup();

    emit();
    emit();

    expect(alert).toHaveBeenCalledTimes(2);
    expect(alert).toHaveBeenCalledWith(
      'มีคำขอเปิดใช้งานแอปมือถือ',
      'สมชาย ใจดี · รหัสพนักงาน EMP-0002 · เครื่อง Pixel 8',
      { label: 'ดูคำขอ', onClick: expect.any(Function) },
    );
    alert.mock.calls[0][2].onClick();
    expect(navigate).toHaveBeenCalledWith('/users?tab=requests');
  });

  it('leaves out missing requester fields', () => {
    setup();

    emit({ displayName: 'สมชาย', employeeCode: null, deviceName: 42 });
    emit({ displayName: '', employeeCode: null, deviceName: null });

    expect(alert.mock.calls.map((call) => call[1])).toEqual(['สมชาย', undefined]);
  });

  it('toasts a new code request and opens the requests tab of the notifications page for alert viewers', () => {
    signIn(['users:manage', 'alerts:view']);
    setup();

    emit({ ...requester, kind: 'resend' });

    expect(alert).toHaveBeenCalledWith(
      'หัวหน้าทีมขอรหัสเปิดใช้งานใหม่',
      'สมชาย ใจดี · รหัสพนักงาน EMP-0002 · เครื่อง Pixel 8',
      { label: 'ดูรายการ', onClick: expect.any(Function) },
    );
    alert.mock.calls[0][2].onClick();
    expect(navigate).toHaveBeenCalledWith('/notifications?status=requests');
  });

  it('opens the users page for a new code request when alerts are hidden', () => {
    signIn(['users:manage']);
    setup();

    emit({ ...requester, kind: 'resend' });
    alert.mock.calls[0][2].onClick();

    expect(navigate).toHaveBeenCalledWith('/users?tab=requests');
  });

  it('treats an unknown kind as a new request', () => {
    setup();

    emit({ ...requester, kind: 'other' });

    expect(alert.mock.calls[0][0]).toBe('มีคำขอเปิดใช้งานแอปมือถือ');
  });

  it('toasts a setup code request, opens the users page and refetches once per burst', () => {
    const { spy, view } = setup();
    const emitSetup = (payload: unknown) =>
      listeners.get('users:setup-code-requested')?.forEach((listener) => listener(payload));

    emitSetup({ userId: '9', username: 'op1', displayName: 'สมหญิง ดีใจ' });
    emitSetup({ userId: '9', username: 'op1', displayName: 'สมหญิง ดีใจ' });

    expect(alert).toHaveBeenCalledTimes(2);
    expect(alert).toHaveBeenCalledWith('มีผู้ใช้ขอรหัสตั้งค่ารหัสผ่าน', 'สมหญิง ดีใจ · op1', {
      label: 'ดูคำขอ',
      onClick: expect.any(Function),
    });
    alert.mock.calls[0][2].onClick();
    expect(navigate).toHaveBeenCalledWith('/users?tab=requests');

    act(() => vi.advanceTimersByTime(500));
    expect(spy).toHaveBeenCalledTimes(2);
    expect(spy).toHaveBeenCalledWith({ queryKey: ['users'] });
    expect(spy).toHaveBeenCalledWith({ queryKey: ['setup-code-requests'] });

    view.unmount();
    expect(listeners.get('users:setup-code-requested')?.size ?? 0).toBe(0);
  });

  it('summarizes a setup code requester without repeats', () => {
    expect(setupRequesterSummary({ displayName: 'op1', username: 'op1' })).toBe('op1');
    expect(setupRequesterSummary({ displayName: '', username: 'op1' })).toBe('op1');
    expect(setupRequesterSummary({ displayName: '', username: '' })).toBeUndefined();
  });
});
