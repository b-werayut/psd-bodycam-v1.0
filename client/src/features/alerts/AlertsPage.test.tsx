import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { apiError, renderWithProviders, signIn, signOut } from '@/test/renderPage';
import { AlertsPage } from './AlertsPage';
import { alertsApi, type AlertListParams, type AlertRow } from './alerts.api';

vi.mock('./alerts.api', () => ({
  alertsApi: { list: vi.fn(), counts: vi.fn(), acknowledge: vi.fn(), resolve: vi.fn() },
}));

const alertRow = (over: Partial<AlertRow> = {}): AlertRow => ({
  id: '7',
  alertType: 13,
  severity: 2,
  status: 1,
  title: 'กล้อง SIM-0007 หายจากรายการอุปกรณ์',
  message: 'ตรวจรอบล่าสุดไม่พบกล้องนี้',
  device: { id: '70', code: 'SIM-0007', name: 'Body Cam 7' },
  occurredAt: '2026-12-02T03:42:00.000Z',
  acknowledgedAt: null,
  acknowledgedBy: null,
  resolvedAt: null,
  resolvedBy: null,
  resolvedBySystem: false,
  availableActions: ['acknowledge', 'resolve'],
  ...over,
});

const paged = (rows: AlertRow[], page = 1, total = rows.length) => ({
  data: rows,
  page,
  pageSize: 20,
  total,
});

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{location.search}</output>;
}

function renderAt(path: string) {
  return renderWithProviders(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route
          path="/notifications"
          element={
            <>
              <AlertsPage />
              <LocationProbe />
            </>
          }
        />
      </Routes>
    </MemoryRouter>,
  );
}

const listCalls = () => vi.mocked(alertsApi.list).mock.calls.map(([params]) => params);
const toastText = () => document.querySelector('[data-sonner-toast]')?.textContent ?? '';

describe('AlertsPage', () => {
  beforeEach(() => {
    signIn(['alerts:view', 'alerts:manage']);
    vi.mocked(alertsApi.counts).mockResolvedValue({ new: 2, acknowledged: 1 });
    vi.mocked(alertsApi.list).mockResolvedValue(paged([alertRow()]));
  });

  afterEach(() => {
    signOut();
    vi.clearAllMocks();
  });

  it('shows new alerts with counts on tabs', async () => {
    renderAt('/notifications');

    expect(await screen.findByRole('heading', { level: 1, name: 'แจ้งเตือน' })).toBeInTheDocument();
    expect(await screen.findByText('กล้อง SIM-0007 หายจากรายการอุปกรณ์')).toBeInTheDocument();
    expect(screen.getByText('ตรวจรอบล่าสุดไม่พบกล้องนี้')).toBeInTheDocument();
    expect(screen.getByText('กล้อง SIM-0007 · Body Cam 7')).toBeInTheDocument();
    expect(screen.getByText('คำเตือน')).toBeInTheDocument();

    const newTab = screen.getByRole('tab', { name: /ใหม่/ });
    expect(newTab).toHaveAttribute('aria-selected', 'true');
    await waitFor(() => expect(newTab).toHaveTextContent('2'));
    expect(screen.getByRole('tab', { name: /รับทราบแล้ว/ })).toHaveTextContent('1');
    expect(screen.getByRole('tab', { name: /ปิดแล้ว/ })).not.toHaveTextContent(/\d/);
    expect(listCalls()[0]).toEqual<AlertListParams>({ status: 1, page: 1, pageSize: 20 });
  });

  it('unknown status falls back to new', async () => {
    renderAt('/notifications?status=abc');

    await screen.findByText('กล้อง SIM-0007 หายจากรายการอุปกรณ์');
    expect(screen.getByRole('tab', { name: /ใหม่/ })).toHaveAttribute('aria-selected', 'true');
    expect(listCalls().every((p) => p.status === 1)).toBe(true);
  });

  it('switching tab updates the URL and resets the page', async () => {
    vi.mocked(alertsApi.list).mockImplementation((params) =>
      Promise.resolve(paged([alertRow({ id: `${params.status}-${params.page}` })], params.page, 40)),
    );
    renderAt('/notifications?status=1&page=2');
    await waitFor(() => expect(listCalls()).toContainEqual({ status: 1, page: 2, pageSize: 20 }));

    await userEvent.click(screen.getByRole('tab', { name: /รับทราบแล้ว/ }));

    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('?status=2'));
    expect(screen.getByTestId('location')).not.toHaveTextContent('page');
    await waitFor(() => expect(listCalls()).toContainEqual({ status: 2, page: 1, pageSize: 20 }));
  });

  it('viewer sees no action buttons', async () => {
    signIn(['alerts:view']);
    vi.mocked(alertsApi.list).mockResolvedValue(paged([alertRow({ availableActions: [] })]));
    renderAt('/notifications');

    await screen.findByText('กล้อง SIM-0007 หายจากรายการอุปกรณ์');
    expect(screen.queryByRole('button', { name: 'รับทราบ' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'ปิดเรื่อง' })).not.toBeInTheDocument();
  });

  it('shows only the actions the server allows', async () => {
    vi.mocked(alertsApi.list).mockResolvedValue(
      paged([alertRow({ status: 2, availableActions: ['resolve'] })]),
    );
    renderAt('/notifications?status=2');

    expect(await screen.findByRole('button', { name: 'ปิดเรื่อง' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'รับทราบ' })).not.toBeInTheDocument();
  });

  it('acknowledge calls the API, marks the row busy and shows success', async () => {
    let finish: (row: AlertRow) => void = () => undefined;
    vi.mocked(alertsApi.acknowledge).mockReturnValue(
      new Promise<AlertRow>((resolve) => {
        finish = resolve;
      }),
    );
    renderAt('/notifications');
    const button = await screen.findByRole('button', { name: 'รับทราบ' });
    const callsBefore = listCalls().length;

    await userEvent.click(button);

    expect(alertsApi.acknowledge).toHaveBeenCalledWith('7');
    await waitFor(() => expect(button).toHaveAttribute('aria-disabled', 'true'));
    await userEvent.click(button);
    expect(alertsApi.acknowledge).toHaveBeenCalledTimes(1);

    finish(alertRow({ status: 2 }));
    await waitFor(() => expect(toastText()).toContain('รับทราบแล้ว'));
    await waitFor(() => expect(listCalls().length).toBeGreaterThan(callsBefore));
  });

  it('resolve needs confirmation', async () => {
    vi.mocked(alertsApi.resolve).mockResolvedValue(alertRow({ status: 3 }));
    renderAt('/notifications');
    const button = await screen.findByRole('button', { name: 'ปิดเรื่อง' });

    await userEvent.click(button);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('ปิดเรื่องนี้?')).toBeInTheDocument();
    expect(within(dialog).getByText('กล้อง SIM-0007 หายจากรายการอุปกรณ์')).toBeInTheDocument();
    expect(
      within(dialog).getByText(
        'ปิดแล้วเปิดคืนไม่ได้ ระบบจะไม่แจ้งเรื่องนี้ซ้ำจนกว่าต้นเหตุจะหายไปแล้วเกิดขึ้นใหม่',
      ),
    ).toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole('button', { name: 'ยกเลิก' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(alertsApi.resolve).not.toHaveBeenCalled();

    await userEvent.click(button);
    const again = await screen.findByRole('dialog');
    await userEvent.click(within(again).getByRole('button', { name: 'ปิดเรื่อง' }));

    await waitFor(() => expect(alertsApi.resolve).toHaveBeenCalledTimes(1));
    expect(alertsApi.resolve).toHaveBeenCalledWith('7');
    await waitFor(() => expect(toastText()).toContain('ปิดเรื่องแล้ว'));
  });

  it('cancelling the confirmation returns focus to the resolve button', async () => {
    renderAt('/notifications');
    const button = await screen.findByRole('button', { name: 'ปิดเรื่อง' });

    await userEvent.click(button);
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'ยกเลิก' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(button).toHaveFocus());
  });

  it('409 shows the server message and refetches', async () => {
    vi.mocked(alertsApi.acknowledge).mockRejectedValue(
      apiError(409, { code: 'ALERT_STATE_CONFLICT', message: 'การแจ้งเตือนนี้ถูกเปลี่ยนสถานะแล้ว' }),
    );
    renderAt('/notifications');
    const button = await screen.findByRole('button', { name: 'รับทราบ' });
    const callsBefore = listCalls().length;
    const countsBefore = vi.mocked(alertsApi.counts).mock.calls.length;

    await userEvent.click(button);

    await waitFor(() => expect(toastText()).toContain('การแจ้งเตือนนี้ถูกเปลี่ยนสถานะแล้ว'));
    expect(toastText()).toContain('ทำรายการไม่สำเร็จ');
    await waitFor(() => expect(listCalls().length).toBeGreaterThan(callsBefore));
    await waitFor(() =>
      expect(vi.mocked(alertsApi.counts).mock.calls.length).toBeGreaterThan(countsBefore),
    );
  });

  it('clamps a page beyond the last page', async () => {
    vi.mocked(alertsApi.list).mockImplementation((params) =>
      Promise.resolve(
        params.page === 3 ? paged([], 3, 21) : paged([alertRow({ id: '21' })], params.page, 21),
      ),
    );
    renderAt('/notifications?status=1&page=3');

    await waitFor(() => expect(listCalls()).toContainEqual({ status: 1, page: 2, pageSize: 20 }));
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('page=2'));
  });

  it.each([
    ['1', 'ไม่มีการแจ้งเตือนใหม่'],
    ['2', 'ไม่มีรายการที่รับทราบแล้ว'],
    ['3', 'ไม่มีรายการที่ปิดแล้ว'],
  ])('shows the empty state of tab %s', async (status, text) => {
    vi.mocked(alertsApi.list).mockResolvedValue(paged([]));
    renderAt(`/notifications?status=${status}`);

    expect(await screen.findByText(text)).toBeInTheDocument();
  });

  it('shows who acknowledged and the system close line', async () => {
    vi.mocked(alertsApi.list).mockResolvedValue(
      paged([
        alertRow({
          id: '8',
          status: 3,
          acknowledgedAt: '2026-12-02T04:00:00.000Z',
          acknowledgedBy: { name: 'สมชาย ใจดี' },
          resolvedAt: '2026-12-02T05:00:00.000Z',
          resolvedBySystem: true,
          availableActions: [],
        }),
      ]),
    );
    renderAt('/notifications?status=3');

    expect(await screen.findByText(/^รับทราบโดย สมชาย ใจดี เมื่อ /)).toBeInTheDocument();
    expect(screen.getByText(/^ระบบปิดเอง เมื่อ /)).toBeInTheDocument();
  });

  it('shows the load error with a retry', async () => {
    vi.mocked(alertsApi.list).mockRejectedValue(apiError(500, { message: 'ระบบขัดข้อง' }));
    renderAt('/notifications');

    expect(await screen.findByText('โหลดการแจ้งเตือนไม่สำเร็จ')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'ลองใหม่' })).toBeInTheDocument();
  });

  it('moves between pages through the pagination and drops page 1 from the URL', async () => {
    vi.mocked(alertsApi.list).mockImplementation((params) =>
      Promise.resolve(paged([alertRow({ id: `p${params.page}` })], params.page, 40)),
    );
    renderAt('/notifications?status=1');
    const nav = await screen.findByRole('navigation', { name: 'เลขหน้าของหน้ารายการแจ้งเตือน' });

    await userEvent.click(within(nav).getByRole('button', { name: /^ไปหน้า 2 / }));
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('page=2'));

    await userEvent.click(within(nav).getByRole('button', { name: /^ไปหน้า 1 / }));
    await waitFor(() => expect(screen.getByTestId('location')).not.toHaveTextContent('page'));
    expect(screen.getByTestId('location')).toHaveTextContent('status=1');
  });

  it('retries loading after an error', async () => {
    vi.mocked(alertsApi.list).mockRejectedValueOnce(apiError(500, { message: 'ระบบขัดข้อง' }));
    renderAt('/notifications');

    await userEvent.click(await screen.findByRole('button', { name: 'ลองใหม่' }));

    expect(await screen.findByText('กล้อง SIM-0007 หายจากรายการอุปกรณ์')).toBeInTheDocument();
  });

  it('ignores a second action on an alert whose first action is still running', async () => {
    vi.mocked(alertsApi.acknowledge).mockReturnValue(new Promise<AlertRow>(() => {}));
    renderAt('/notifications');
    const acknowledge = await screen.findByRole('button', { name: 'รับทราบ' });

    await userEvent.click(screen.getByRole('button', { name: 'ปิดเรื่อง' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(acknowledge);
    await userEvent.click(within(dialog).getByRole('button', { name: 'ปิดเรื่อง' }));

    expect(alertsApi.acknowledge).toHaveBeenCalledTimes(1);
    expect(alertsApi.resolve).not.toHaveBeenCalled();
  });
});
