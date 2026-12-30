import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { api } from '@/lib/apiClient';
import { createRealtimeSubscribe } from '@/lib/realtimeEvents';
import { signIn, signOut } from '@/test/renderPage';
import { LanguageProvider } from '@/i18n/LanguageProvider';
import { translate } from '@/i18n/translate';
import { UserDevicesDialog } from './components/UserDevicesDialog';
import { UsersPage } from './UsersPage';
import { UsersRealtimeBridge } from './UsersRealtimeBridge';
import type { UserRow } from './users.api';

const realtime = vi.hoisted(() => ({ connected: true }));
const listeners = vi.hoisted(() => new Map<string, (payload: unknown) => void>());
vi.mock('@/providers/RealtimeProvider', () => ({
  useRealtime: () => ({ connected: realtime.connected, subscribe }),
}));
vi.mock('@/lib/apiClient', () => ({ api: { get: vi.fn() } }));

const subscribe = createRealtimeSubscribe({
  on: (event, listener) => listeners.set(event, listener),
  off: (event) => listeners.delete(event),
});

const user: UserRow = {
  id: '21', username: 'lead21', firstName: 'Somchai', lastName: 'Test',
  email: null, phone: null, roleId: '3', roleCode: 'TEAM_LEADER', roleName: 'หัวหน้าทีม',
  status: 1, lastLoginAt: null, azureLinked: false, ssoEnabled: true, bookingEmployeeRef: null,
  employeeCode: null, mobileAccess: null, passwordSetup: null, hasPassword: false, availableActions: [],
};
let linked: boolean;
let ssoEnabled: boolean;
let deviceName: string;

beforeEach(() => {
  vi.useFakeTimers();
  linked = false;
  ssoEnabled = true;
  deviceName = 'Old phone';
  realtime.connected = true;
  listeners.clear();
  signIn(['users:read']);
  vi.mocked(api.get).mockImplementation((url: string) => {
    if (url === '/users') return Promise.resolve({ data: {
      data: [{ ...user, azureLinked: linked, ssoEnabled }], page: 1, pageSize: 50, total: 1,
    } });
    if (url === '/users/21/devices') return Promise.resolve({ data: { data: [{
      id: '8', installationId: 'install-8', platform: 1, deviceName,
      pushEnabled: true, isRevoked: false, lastSeenAt: null,
      createdAt: '2026-12-17T00:00:00.000Z', boundAt: '2026-12-17T00:00:00.000Z', pinLocked: false,
    }] } });
    return Promise.reject(new Error(`unexpected GET ${url}`));
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
  signOut();
});

async function flush(ms = 1) {
  await act(async () => { await vi.advanceTimersByTimeAsync(ms); });
}

function content(devices = false) {
  return <MemoryRouter><UsersRealtimeBridge />{
    devices ? <UserDevicesDialog user={user} onClose={() => undefined} /> : <UsersPage />
  }</MemoryRouter>;
}

function linkedBadge() {
  return within(screen.getByText('lead21').closest('tr')!).getByText(translate('th', 'users.azure.linked'));
}

function renderWithProviders(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <LanguageProvider><QueryClientProvider client={client}>{children}</QueryClientProvider></LanguageProvider>
  );
  return render(ui, { wrapper });
}

it('updates a read-only user table after an external account change and batches event bursts', async () => {
  const view = renderWithProviders(content());
  await flush();
  expect(within(screen.getByText('lead21').closest('tr')!).getByText(translate('th', 'users.azure.notLinked'))).toBeInTheDocument();
  linked = true;
  ssoEnabled = false;
  const before = vi.mocked(api.get).mock.calls.filter(([url]) => url === '/users').length;
  act(() => {
    listeners.get('users:changed')?.({});
    listeners.get('users:changed')?.({});
  });
  await flush(600);
  expect(linkedBadge()).toBeInTheDocument();
  expect(within(screen.getByText('lead21').closest('tr')!).getByText(translate('th', 'users.sso.disabled'))).toBeInTheDocument();
  expect(vi.mocked(api.get).mock.calls.filter(([url]) => url === '/users')).toHaveLength(before + 1);
  view.unmount();
  expect(listeners.has('users:changed')).toBe(false);
});

it('refreshes missed account changes when the socket connects again', async () => {
  const view = renderWithProviders(content());
  await flush();
  realtime.connected = false;
  view.rerender(content());
  linked = true;
  realtime.connected = true;
  view.rerender(content());
  await flush();
  expect(linkedBadge()).toBeInTheDocument();
});

it('refreshes user statuses through fallback polling even when no event arrives', async () => {
  renderWithProviders(content());
  await flush();
  linked = true;
  await flush(60_000);
  expect(linkedBadge()).toBeInTheDocument();
});

it('refreshes an open device dialog on external changes and through fallback polling', async () => {
  signIn(['users:read', 'users:manage']);
  renderWithProviders(content(true));
  await flush();
  expect(screen.getByText('Old phone')).toBeInTheDocument();
  deviceName = 'New phone';
  act(() => listeners.get('users:changed')?.({}));
  await flush(600);
  expect(screen.getByText('New phone')).toBeInTheDocument();
  deviceName = 'Renamed phone';
  await flush(60_000);
  expect(screen.getByText('Renamed phone')).toBeInTheDocument();
});
