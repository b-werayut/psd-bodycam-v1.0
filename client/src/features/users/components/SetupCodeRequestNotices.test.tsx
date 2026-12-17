import { screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { renderWithProviders, signIn, signOut } from '@/test/renderPage';
import { usersApi } from '../users.api';
import { SetupCodeRequestNotices } from './SetupCodeRequestNotices';

vi.mock('../users.api', () => ({ usersApi: { setupCodeRequests: vi.fn() } }));

function renderNotices() {
  return renderWithProviders(
    <MemoryRouter>
      <SetupCodeRequestNotices />
    </MemoryRouter>,
  );
}

describe('SetupCodeRequestNotices', () => {
  beforeEach(() => signIn(['users:manage', 'alerts:view']));

  afterEach(() => {
    signOut();
    vi.clearAllMocks();
  });

  it('shows nothing without users:manage', () => {
    signIn(['alerts:view']);
    renderNotices();

    expect(usersApi.setupCodeRequests).not.toHaveBeenCalled();
    expect(screen.queryByRole('region', { name: /^คำขอรหัสตั้งค่า/ })).not.toBeInTheDocument();
  });

  it('lists the requests with a link to the users page', async () => {
    vi.mocked(usersApi.setupCodeRequests).mockResolvedValue([
      { userId: '7', username: 'op9', displayName: 'สมหญิง ดีใจ', roleName: 'เจ้าหน้าที่', requestedAt: '2026-12-17T03:00:00.000Z' },
      { userId: '8', username: 'vw1', displayName: '', roleName: 'ผู้ชม', requestedAt: '2026-12-17T02:00:00.000Z' },
    ]);
    renderNotices();

    const panel = await screen.findByRole('region', { name: 'คำขอรหัสตั้งค่ารหัสผ่านรอผู้ดูแล (2)' });
    expect(within(panel).getByText('สมหญิง ดีใจ')).toBeInTheDocument();
    expect(within(panel).getByText('op9')).toBeInTheDocument();
    expect(within(panel).getByText('เจ้าหน้าที่')).toBeInTheDocument();
    expect(within(panel).getAllByText('vw1')).toHaveLength(2);
    expect(within(panel).getByRole('link', { name: 'ไปหน้าผู้ใช้ระบบ' })).toHaveAttribute('href', '/users?tab=requests');
  });

  it('shows nothing when no request is open', async () => {
    vi.mocked(usersApi.setupCodeRequests).mockResolvedValue([]);
    renderNotices();

    await vi.waitFor(() => expect(usersApi.setupCodeRequests).toHaveBeenCalled());
    expect(screen.queryByRole('region', { name: /^คำขอรหัสตั้งค่า/ })).not.toBeInTheDocument();
  });
});
