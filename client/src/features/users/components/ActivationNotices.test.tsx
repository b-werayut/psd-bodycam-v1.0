import { screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { renderWithProviders, signIn, signOut } from '@/test/renderPage';
import { usersApi, type ActivationRequest } from '../users.api';
import { ActivationNotices } from './ActivationNotices';

vi.mock('../users.api', () => ({ usersApi: { activationRequests: vi.fn() } }));

const request = (overrides: Partial<ActivationRequest>): ActivationRequest => ({
  id: '1',
  userId: '9',
  displayName: 'สมชาย ใจดี',
  employeeCode: 'EMP-0002',
  phoneMasked: '081xxxx678',
  deviceName: 'Pixel 8',
  platform: 1,
  createdAt: '2026-12-17T03:00:00.000Z',
  ...overrides,
});

function renderNotices() {
  return renderWithProviders(
    <MemoryRouter>
      <ActivationNotices />
    </MemoryRouter>,
  );
}

describe('ActivationNotices', () => {
  beforeEach(() => signIn(['users:manage', 'alerts:view']));

  afterEach(() => {
    signOut();
    vi.clearAllMocks();
  });

  it('shows nothing without users:manage', () => {
    signIn(['alerts:view']);
    renderNotices();

    expect(screen.queryByRole('region', { name: 'คำขอเปิดใช้งานแอปมือถือ' })).not.toBeInTheDocument();
    expect(usersApi.activationRequests).not.toHaveBeenCalled();
  });

  it('lists requests awaiting approval with a link to approve and resent codes awaiting entry', async () => {
    vi.mocked(usersApi.activationRequests).mockResolvedValue({
      data: [request({ id: '1' })],
      awaitingCode: [request({ id: '2', displayName: 'สมหญิง ดีใจ', employeeCode: null, deviceName: null })],
    });
    renderNotices();

    const pending = await screen.findByRole('region', { name: 'คำขอเปิดใช้งานแอปมือถือรออนุมัติ (1)' });
    expect(within(pending).getByText('สมชาย ใจดี')).toBeInTheDocument();
    expect(within(pending).getByText('EMP-0002')).toBeInTheDocument();
    expect(within(pending).getByText('Pixel 8')).toBeInTheDocument();
    expect(within(pending).getByRole('link', { name: 'ไปหน้าอนุมัติ' })).toHaveAttribute('href', '/users?tab=requests');

    const resent = screen.getByRole('region', { name: 'หัวหน้าทีมขอรหัสเปิดใช้งานใหม่ รอยืนยันรหัส (1)' });
    expect(within(resent).getByText('สมหญิง ดีใจ')).toBeInTheDocument();
    expect(within(resent).getAllByText('—')).toHaveLength(2);
    expect(within(resent).queryByRole('link')).not.toBeInTheDocument();
  });

  it('shows only the resent panel when nothing awaits approval', async () => {
    vi.mocked(usersApi.activationRequests).mockResolvedValue({ data: [], awaitingCode: [request({ id: '2' })] });
    renderNotices();

    await screen.findByRole('region', { name: 'หัวหน้าทีมขอรหัสเปิดใช้งานใหม่ รอยืนยันรหัส (1)' });
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('shows only the approval panel when no resent code is waiting', async () => {
    vi.mocked(usersApi.activationRequests).mockResolvedValue({ data: [request({ id: '1' })], awaitingCode: [] });
    renderNotices();

    await screen.findByRole('region', { name: 'คำขอเปิดใช้งานแอปมือถือรออนุมัติ (1)' });
    expect(screen.queryByText(/รอยืนยันรหัส/)).not.toBeInTheDocument();
  });

  it('shows nothing when no request is open', async () => {
    vi.mocked(usersApi.activationRequests).mockResolvedValue({ data: [], awaitingCode: [] });
    renderNotices();

    await vi.waitFor(() => expect(usersApi.activationRequests).toHaveBeenCalled());
    expect(screen.queryByRole('region', { name: 'คำขอเปิดใช้งานแอปมือถือ' })).not.toBeInTheDocument();
    expect(screen.queryByText('สมชาย ใจดี')).not.toBeInTheDocument();
  });
});
