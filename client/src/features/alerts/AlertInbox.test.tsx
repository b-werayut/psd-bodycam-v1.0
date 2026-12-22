import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { usersApi } from '@/features/users/users.api';
import { apiError, renderWithProviders, signIn, signOut } from '@/test/renderPage';
import { AlertInbox } from './AlertInbox';
import { alertsApi, type AlertRow } from './alerts.api';

vi.mock('./alerts.api', () => ({
  alertsApi: { list: vi.fn(), counts: vi.fn(), acknowledge: vi.fn(), resolve: vi.fn() },
}));

vi.mock('@/features/users/users.api', () => ({ usersApi: { activationRequests: vi.fn(), setupCodeRequests: vi.fn() } }));

const alertRow = (over: Partial<AlertRow> = {}): AlertRow => ({
  id: '7',
  alertType: 13,
  severity: 3,
  status: 1,
  title: 'กล้องหายจากรายการอุปกรณ์',
  message: 'ตรวจรอบล่าสุดไม่พบกล้องนี้',
  device: { id: '4', code: '1000025', name: 'หนองคาย' },
  occurredAt: '2026-12-22T13:47:00.000Z',
  acknowledgedAt: null,
  acknowledgedBy: null,
  resolvedAt: null,
  resolvedBy: null,
  resolvedBySystem: false,
  availableActions: [],
  ...over,
});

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

const page = (data: AlertRow[]) => ({ data, page: 1, pageSize: 20, total: data.length });

function renderInbox() {
  const onClose = vi.fn();
  renderWithProviders(
    <MemoryRouter>
      <AlertInbox titleId="inbox-title" onClose={onClose} />
    </MemoryRouter>,
  );
  return onClose;
}

describe('AlertInbox', () => {
  beforeEach(() => {
    signIn(['alerts:view']);
  });

  afterEach(() => {
    signOut();
    vi.clearAllMocks();
  });

  it('shows severity, title, time, message and camera of each new alert', async () => {
    vi.mocked(alertsApi.list).mockResolvedValue(page([alertRow()]));
    renderInbox();

    const row = await screen.findByRole('listitem');
    expect(row).toHaveTextContent('วิกฤต');
    expect(row).toHaveTextContent('กล้องหายจากรายการอุปกรณ์');
    expect(row).toHaveTextContent('20:47');
    expect(row).toHaveTextContent('ตรวจรอบล่าสุดไม่พบกล้องนี้');
    expect(row).toHaveTextContent('กล้อง 1000025 · หนองคาย');
    expect(within(row).getByRole('link')).toHaveAttribute('href', '/notifications?status=1');
  });

  it('omits the message and camera when the alert has neither', async () => {
    vi.mocked(alertsApi.list).mockResolvedValue(page([alertRow({ message: '', device: null, severity: 2 })]));
    renderInbox();

    const row = await screen.findByRole('listitem');
    expect(row).toHaveTextContent('คำเตือน');
    expect(row).toHaveTextContent(/กล้องหายจากรายการอุปกรณ์$/);
  });

  it('shows only the five newest alerts', async () => {
    vi.mocked(alertsApi.list).mockResolvedValue(
      page(Array.from({ length: 8 }, (_, index) => alertRow({ id: String(index), title: `เหตุการณ์ ${index + 1}` }))),
    );
    renderInbox();

    expect(await screen.findAllByRole('listitem')).toHaveLength(5);
    expect(screen.getByText('เหตุการณ์ 5')).toBeInTheDocument();
    expect(screen.queryByText('เหตุการณ์ 6')).not.toBeInTheDocument();
  });

  it('closes when an alert or the view-all link is followed', async () => {
    vi.mocked(alertsApi.list).mockResolvedValue(page([alertRow()]));
    const user = userEvent.setup();
    const onClose = renderInbox();

    await user.click(within(await screen.findByRole('listitem')).getByRole('link'));
    await user.click(screen.getByRole('link', { name: 'ดูการแจ้งเตือนทั้งหมด' }));

    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('lists the requests the bell counts above the alerts for user managers', async () => {
    signIn(['alerts:view', 'users:manage']);
    vi.mocked(alertsApi.list).mockResolvedValue(page([]));
    vi.mocked(usersApi.activationRequests).mockResolvedValue({
      data: [request('1'), request('2')],
      awaitingCode: [request('3')],
    });
    vi.mocked(usersApi.setupCodeRequests).mockResolvedValue([
      { userId: '7', username: 'op9', displayName: 'Op Nine', roleName: 'เจ้าหน้าที่', requestedAt: '2026-12-17T03:00:00.000Z' },
    ]);
    const user = userEvent.setup();
    const onClose = renderInbox();

    expect(await screen.findByRole('link', { name: /คำขอเปิดใช้งานแอปมือถือรออนุมัติ \(2\)/ })).toHaveAttribute(
      'href',
      '/users?tab=requests',
    );
    expect(screen.getByRole('link', { name: /หัวหน้าทีมขอรหัสเปิดใช้งานใหม่ รอยืนยันรหัส \(1\)/ })).toHaveAttribute(
      'href',
      '/notifications?status=requests',
    );
    const setup = await screen.findByRole('link', { name: /คำขอรหัสตั้งค่ารหัสผ่านรอผู้ดูแล \(1\)/ });
    expect(setup).toHaveAttribute('href', '/users?tab=requests');
    expect(screen.queryByText('ไม่มีการแจ้งเตือนใหม่')).not.toBeInTheDocument();

    await user.click(setup);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('shows a loading placeholder, then the empty message', async () => {
    vi.mocked(alertsApi.list).mockResolvedValue(page([]));
    renderInbox();

    expect(screen.getByRole('status', { name: 'กำลังโหลดการแจ้งเตือน' })).toBeInTheDocument();
    expect(await screen.findByRole('status', { name: 'ไม่มีการแจ้งเตือนใหม่' })).toBeInTheDocument();
  });

  it('reports a failed load and retries', async () => {
    vi.mocked(alertsApi.list)
      .mockRejectedValueOnce(apiError(500, { code: 'INTERNAL', message: 'ระบบขัดข้อง' }))
      .mockResolvedValueOnce(page([alertRow()]));
    const user = userEvent.setup();
    renderInbox();

    expect(await screen.findByRole('alert')).toHaveTextContent('โหลดการแจ้งเตือนไม่สำเร็จ');
    await user.click(screen.getByRole('button', { name: 'ลองใหม่' }));

    expect(await screen.findByText('กล้องหายจากรายการอุปกรณ์')).toBeInTheDocument();
  });
});
