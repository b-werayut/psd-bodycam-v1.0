import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { alertsApi } from '@/features/alerts/alerts.api';
import { usersApi } from '@/features/users/users.api';
import { renderWithProviders, signIn, signOut } from '@/test/renderPage';
import { AlertBell } from './AlertBell';

vi.mock('@/features/alerts/alerts.api', () => ({
  alertsApi: { list: vi.fn(), counts: vi.fn(), acknowledge: vi.fn(), resolve: vi.fn() },
}));

vi.mock('@/features/users/users.api', () => ({ usersApi: { activationRequests: vi.fn(), setupCodeRequests: vi.fn() } }));

const request = (id: string) => ({
  id,
  userId: '9',
  displayName: 'สมชาย ใจดี',
  employeeCode: 'EMP-0002',
  phoneMasked: '081xxxx678',
  deviceName: 'Pixel 8',
  platform: 1,
  createdAt: '2026-12-17T03:00:00.000Z',
});

function renderBell() {
  return renderWithProviders(
    <MemoryRouter>
      <AlertBell />
    </MemoryRouter>,
  );
}

describe('AlertBell', () => {
  beforeEach(() => {
    signIn(['alerts:view']);
    vi.mocked(alertsApi.counts).mockResolvedValue({ new: 3, acknowledged: 0 });
  });

  afterEach(() => {
    signOut();
    vi.clearAllMocks();
  });

  it('is hidden without alerts:view', () => {
    signIn(['dashboard:view']);
    renderBell();

    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(alertsApi.counts).not.toHaveBeenCalled();
  });

  it('shows the new count in the badge and the label', async () => {
    renderBell();

    const bell = await screen.findByRole('button', { name: 'แจ้งเตือน มี 3 รายการใหม่' });
    expect(bell).toHaveTextContent('3');
  });

  it('opens its inbox without a hint on top', async () => {
    renderBell();
    expect(await screen.findByRole('button', { name: 'แจ้งเตือน มี 3 รายการใหม่' })).not.toHaveAttribute('data-tooltip');
  });

  it('adds activation requests awaiting approval or code entry for user managers', async () => {
    signIn(['alerts:view', 'users:manage']);
    vi.mocked(usersApi.activationRequests).mockResolvedValue({
      data: [request('1'), request('2')],
      awaitingCode: [request('3')],
    });
    vi.mocked(usersApi.setupCodeRequests).mockResolvedValue([]);
    renderBell();

    const bell = await screen.findByRole('button', { name: 'แจ้งเตือน มี 6 รายการใหม่' });
    expect(bell).toHaveTextContent('6');
  });

  it('adds setup code requests for user managers', async () => {
    signIn(['alerts:view', 'users:manage']);
    vi.mocked(usersApi.activationRequests).mockResolvedValue({ data: [], awaitingCode: [] });
    vi.mocked(usersApi.setupCodeRequests).mockResolvedValue([
      { userId: '7', username: 'op9', displayName: 'Op Nine', roleName: 'เจ้าหน้าที่', requestedAt: '2026-12-17T03:00:00.000Z' },
      { userId: '8', username: 'vw1', displayName: '', roleName: 'ผู้ชม', requestedAt: '2026-12-17T02:00:00.000Z' },
    ]);
    renderBell();

    const bell = await screen.findByRole('button', { name: 'แจ้งเตือน มี 5 รายการใหม่' });
    expect(bell).toHaveTextContent('5');
  });

  it('does not load activation or setup code requests without users:manage', async () => {
    renderBell();

    await screen.findByRole('button', { name: 'แจ้งเตือน มี 3 รายการใหม่' });
    expect(usersApi.activationRequests).not.toHaveBeenCalled();
    expect(usersApi.setupCodeRequests).not.toHaveBeenCalled();
  });

  it('caps the badge at 99+', async () => {
    vi.mocked(alertsApi.counts).mockResolvedValue({ new: 120, acknowledged: 0 });
    renderBell();

    const bell = await screen.findByRole('button', { name: 'แจ้งเตือน มี 120 รายการใหม่' });
    expect(bell).toHaveTextContent('99+');
  });

  it('has no badge at zero', async () => {
    vi.mocked(alertsApi.counts).mockResolvedValue({ new: 0, acknowledged: 4 });
    renderBell();

    await vi.waitFor(() => expect(alertsApi.counts).toHaveBeenCalled());
    const bell = await screen.findByRole('button', { name: 'แจ้งเตือน' });
    expect(bell).not.toHaveTextContent(/\d/);
  });

  it('opens the alert list on press and loads it only then', async () => {
    vi.mocked(alertsApi.list).mockResolvedValue({ data: [], page: 1, pageSize: 20, total: 0 });
    const user = userEvent.setup();
    renderBell();
    const bell = await screen.findByRole('button', { name: 'แจ้งเตือน มี 3 รายการใหม่' });
    expect(alertsApi.list).not.toHaveBeenCalled();

    await user.click(bell);

    const panel = await screen.findByRole('dialog', { name: 'รายการแจ้งเตือนระบบ' });
    expect(within(panel).getByRole('link', { name: 'ดูการแจ้งเตือนทั้งหมด' })).toHaveAttribute(
      'href',
      '/notifications?status=1',
    );
    expect(alertsApi.list).toHaveBeenCalledWith({ status: 1, page: 1, pageSize: 20 });
  });

  it('closes from the close button and returns focus to the bell', async () => {
    vi.mocked(alertsApi.list).mockResolvedValue({ data: [], page: 1, pageSize: 20, total: 0 });
    const user = userEvent.setup();
    renderBell();
    const bell = await screen.findByRole('button', { name: 'แจ้งเตือน มี 3 รายการใหม่' });
    await user.click(bell);

    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'ปิด' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(bell).toHaveFocus();
  });
});
