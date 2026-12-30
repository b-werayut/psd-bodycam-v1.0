import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { bangkokDateOf, shiftDay } from '@/features/tracking-history/historyRange';
import { apiError, renderWithProviders, signIn, signOut } from '@/test/renderPage';
import { streamingApi, type WallDevice } from '../streaming/streaming.api';
import { EvidencePage } from './EvidencePage';
import { evidenceExportsApi, type EvidenceExportView } from './evidenceExports.api';

vi.mock('@/components/ui/date-time-picker', () => import('@/test/nativeDateTimePicker'));
vi.mock('../streaming/components/StreamPlayer', () => ({ StreamPlayer: () => <div data-testid="player" /> }));
vi.mock('../streaming/streaming.api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../streaming/streaming.api')>();
  return { ...actual, streamingApi: { ...actual.streamingApi, devices: vi.fn(), recordings: vi.fn() } };
});
vi.mock('./evidenceExports.api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./evidenceExports.api')>();
  return {
    ...actual,
    evidenceExportsApi: { policy: vi.fn(), request: vi.fn(), get: vi.fn(), ticket: vi.fn() },
  };
});

const DAY = shiftDay(bangkokDateOf(new Date()), -1);
const DOWNLOAD_LABEL = `ดาวน์โหลด ${DAY}.mp4 (310 MB)`;
const view = (status: number, extra: Partial<EvidenceExportView> = {}): EvidenceExportView => ({
  id: '7',
  status,
  progress: 0,
  fileName: null,
  fileSizeBytes: null,
  startAt: '',
  endAt: '',
  expiresAt: null,
  errorMessage: null,
  mediaSeconds: null,
  incomplete: false,
  ...extra,
});
const READY = view(3, {
  fileName: 'evidence_CAM-1_20261125-100000.mp4',
  fileSizeBytes: String(310 * 1024 ** 2),
});

const renderPage = async () => {
  const view = renderWithProviders(
    <MemoryRouter initialEntries={[`/evidence?deviceId=1&date=${DAY}`]}>
      <Routes>
        <Route path="/evidence" element={<EvidencePage />} />
      </Routes>
    </MemoryRouter>,
  );
  await screen.findByRole('list', { name: 'ช่วงวิดีโอที่บันทึกไว้ทั้งหมด' });
  return view;
};

const setRange = (from: string, to: string) => {
  const list = screen.getByRole('list', { name: 'ช่วงวิดีโอที่บันทึกไว้ทั้งหมด' });
  fireEvent.click(within(list).getByRole('button', { name: new RegExp(`${from} – .*${to}`) }));
};
const confirmExport = () => fireEvent.click(screen.getByRole('button', { name: 'ยืนยันดาวน์โหลด' }));
const exportButton = () => screen.queryByRole('button', { name: 'ดาวน์โหลด MP4' });
const tick = (ms = 2000) => act(() => vi.advanceTimersByTimeAsync(ms));

describe('EvidencePage download', () => {
  let clicked: { href: string; download: string }[];
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    clicked = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push({ href: this.getAttribute('href') ?? '', download: this.download });
    });
    signIn(['playback:view', 'devices:read', 'evidence:export', 'evidence:download']);
    vi.mocked(streamingApi.devices).mockResolvedValue([
      { id: '1', deviceCode: 'CAM-1', name: 'CAM-1', platformState: 'online', status: 1, streamingEnabled: true },
    ] as WallDevice[]);
    vi.mocked(streamingApi.recordings).mockResolvedValue({
      data: ['10:30:00', '10:45:00', '12:00:00', '12:01:00'].map((end) => ({
        startAt: new Date(`${DAY}T10:00:00+07:00`).toISOString(),
        endAt: new Date(`${DAY}T${end}+07:00`).toISOString(),
        durationSeconds: (Date.parse(`${DAY}T${end}+07:00`) - Date.parse(`${DAY}T10:00:00+07:00`)) / 1000,
        workOrder: null,
      })), from: '', to: '',
    });
    vi.mocked(evidenceExportsApi.policy).mockResolvedValue({ maxMinutes: 120 });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    signOut();
    vi.clearAllMocks();
  });

  it('hides the button without evidence:export', async () => {
    signIn(['playback:view', 'devices:read']);
    await renderPage();
    await screen.findByRole('list', { name: 'ช่วงวิดีโอที่บันทึกไว้ทั้งหมด' });
    expect(exportButton()).toBeNull();
    expect(screen.queryByRole('region', { name: 'สถานะดาวน์โหลด MP4' })).toBeNull();
    expect(evidenceExportsApi.policy).not.toHaveBeenCalled();
  });

  it('hides download status before an export is requested', async () => {
    await renderPage();
    expect(screen.queryByRole('region', { name: 'สถานะดาวน์โหลด MP4' })).toBeNull();
    expect(screen.queryByText('ยังไม่มีรายการดาวน์โหลด')).toBeNull();
    expect(evidenceExportsApi.request).not.toHaveBeenCalled();
  });

  it('shows pending download feedback with the range actions after clicking download', async () => {
    let resolveRequest!: (value: EvidenceExportView) => void;
    vi.mocked(evidenceExportsApi.request).mockReturnValue(new Promise((resolve) => { resolveRequest = resolve; }));
    await renderPage();
    setRange('10:00:00', '10:30:00');
    fireEvent.click(exportButton()!);
    confirmExport();

    const controls = screen.getByRole('complementary', { name: 'ตั้งค่าการดูย้อนหลัง' });
    const status = within(controls).getByRole('region', { name: 'สถานะดาวน์โหลด MP4' });
    expect(within(controls).getByRole('button', { name: 'ดาวน์โหลด MP4' })).toBeDisabled();
    expect(within(status).getByText('กำลังส่งคำขอ…')).toBeInTheDocument();
    await act(async () => resolveRequest(view(1)));
    expect(await within(status).findByText('รอคิว')).toBeInTheDocument();
  });

  it('opens a trim dialog for a long segment and enforces the policy on the chosen portion', async () => {
    await renderPage();
    setRange('10:00:00', '12:01:00');
    expect(exportButton()).toBeEnabled();
    fireEvent.click(exportButton()!);
    const dialog = screen.getByRole('dialog', { name: 'เลือกช่วงวิดีโอสำหรับดาวน์โหลด' });
    const confirm = within(dialog).getByRole('button', { name: 'ยืนยันดาวน์โหลด' });
    expect(confirm).toBeDisabled();
    expect(evidenceExportsApi.request).not.toHaveBeenCalled();
    fireEvent.change(within(dialog).getByLabelText('เริ่มต้น'), { target: { value: `${DAY}T10:01:00` } });
    expect(confirm).toBeEnabled();
    fireEvent.click(confirm);
    expect(evidenceExportsApi.request).toHaveBeenCalledExactlyOnceWith({
      deviceCode: 'CAM-1', startAt: new Date(`${DAY}T10:01:00+07:00`).toISOString(), endAt: new Date(`${DAY}T12:01:00+07:00`).toISOString(),
    });
  });

  it('does not export on opening or cancelling, and only submits the confirmed interval', async () => {
    vi.mocked(evidenceExportsApi.request).mockResolvedValue(view(1));
    await renderPage();
    setRange('10:00:00', '10:30:00');
    fireEvent.click(exportButton()!);
    let dialog = screen.getByRole('dialog', { name: 'เลือกช่วงวิดีโอสำหรับดาวน์โหลด' });
    expect(evidenceExportsApi.request).not.toHaveBeenCalled();
    expect(within(dialog).getByLabelText('เริ่มต้น')).toHaveValue(`${DAY}T10:00`);
    expect(within(dialog).getByLabelText('สิ้นสุด')).toHaveValue(`${DAY}T10:30`);
    expect(within(dialog).getByRole('term')).toHaveTextContent('ความยาววิดีโอ');
    expect(within(dialog).getByRole('definition')).toHaveTextContent('30:00');
    expect(dialog).not.toHaveTextContent('วันและเวลาไทย (UTC+7)');
    expect(dialog).not.toHaveTextContent('ถึง');
    fireEvent.change(within(dialog).getByLabelText('เริ่มต้น'), { target: { value: `${DAY}T10:05:12` } });
    fireEvent.change(within(dialog).getByLabelText('สิ้นสุด'), { target: { value: `${DAY}T10:06:48` } });
    expect(within(dialog).getByRole('definition')).toHaveTextContent('1:36');
    fireEvent.click(within(dialog).getByRole('button', { name: 'ยกเลิก' }));
    expect(evidenceExportsApi.request).not.toHaveBeenCalled();
    fireEvent.click(exportButton()!);
    dialog = screen.getByRole('dialog', { name: 'เลือกช่วงวิดีโอสำหรับดาวน์โหลด' });
    expect(within(dialog).getByRole('definition')).toHaveTextContent('30:00');
    expect(within(dialog).getByLabelText('เริ่มต้น')).toHaveValue(`${DAY}T10:00`);
    fireEvent.change(within(dialog).getByLabelText('เริ่มต้น'), { target: { value: `${DAY}T10:05:12` } });
    fireEvent.change(within(dialog).getByLabelText('สิ้นสุด'), { target: { value: `${DAY}T10:06:48` } });
    confirmExport();
    expect(evidenceExportsApi.request).toHaveBeenCalledExactlyOnceWith({
      deviceCode: 'CAM-1', startAt: new Date(`${DAY}T10:05:12+07:00`).toISOString(), endAt: new Date(`${DAY}T10:06:48+07:00`).toISOString(),
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(await screen.findByText('รอคิว')).toBeInTheDocument();
    setRange('10:00:00', '10:45:00');
    expect(screen.queryByText('รอคิว')).toBeNull();
    fireEvent.click(exportButton()!);
    expect(screen.getByLabelText('สิ้นสุด')).toHaveValue(`${DAY}T10:45`);
  });

  it('blocks bounds outside the segment or reversed times before any API request', async () => {
    await renderPage();
    setRange('10:00:00', '10:30:00');
    fireEvent.click(exportButton()!);
    const confirm = screen.getByRole('button', { name: 'ยืนยันดาวน์โหลด' });
    expect(screen.getByLabelText('เริ่มต้น')).toHaveAttribute('max', `${DAY}T10:30:00`);
    fireEvent.change(screen.getByLabelText('เริ่มต้น'), { target: { value: `${DAY}T09:59:59` } });
    expect(confirm).toBeDisabled();
    expect(screen.getByRole('alert')).toHaveTextContent('เลือกเวลาให้อยู่ภายในช่วงวิดีโอที่เลือก');
    fireEvent.change(screen.getByLabelText('เริ่มต้น'), { target: { value: `${DAY}T10:20:00` } });
    expect(screen.getByLabelText('สิ้นสุด')).toHaveAttribute('min', expect.stringContaining(`${DAY}T10:20`));
    fireEvent.change(screen.getByLabelText('สิ้นสุด'), { target: { value: `${DAY}T10:10:00` } });
    expect(confirm).toBeDisabled();
    expect(screen.getByLabelText('เริ่มต้น')).toHaveAttribute('max', expect.stringContaining(`${DAY}T10:10`));
    expect(screen.getByRole('alert')).toHaveTextContent('เวลาเริ่มต้นต้องน้อยกว่าเวลาสิ้นสุด');
    fireEvent.submit(confirm);
    expect(evidenceExportsApi.request).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('สิ้นสุด'), { target: { value: `${DAY}T10:20:00` } });
    expect(confirm).toBeDisabled();
    expect(screen.getByRole('alert')).toHaveTextContent('เวลาเริ่มต้นต้องน้อยกว่าเวลาสิ้นสุด');
    fireEvent.change(screen.getByLabelText('สิ้นสุด'), { target: { value: `${DAY}T10:30:01` } });
    expect(confirm).toBeDisabled();
    expect(evidenceExportsApi.request).not.toHaveBeenCalled();
  });

  it('keeps confirmation disabled until the export policy loads and lets a failed policy retry', async () => {
    let resolvePolicy!: (value: { maxMinutes: number }) => void;
    vi.mocked(evidenceExportsApi.policy).mockRejectedValueOnce(new Error('policy unavailable'))
      .mockImplementationOnce(() => new Promise((resolve) => { resolvePolicy = resolve; }));
    await renderPage();
    setRange('10:00:00', '10:30:00');
    fireEvent.click(exportButton()!);
    expect(screen.getByRole('button', { name: 'ยืนยันดาวน์โหลด' })).toBeDisabled();
    expect(await screen.findByText('ตรวจสอบระยะเวลาดาวน์โหลดสูงสุดไม่สำเร็จ')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'ลองใหม่' }));
    await screen.findByText('กำลังตรวจสอบระยะเวลาดาวน์โหลดสูงสุด…');
    expect(screen.getByRole('button', { name: 'ยืนยันดาวน์โหลด' })).toBeDisabled();
    await act(async () => resolvePolicy({ maxMinutes: 120 }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'ยืนยันดาวน์โหลด' })).toBeEnabled());
    expect(evidenceExportsApi.request).not.toHaveBeenCalled();
  });

  it('reopens a failed export with its last confirmed trimmed range', async () => {
    vi.mocked(evidenceExportsApi.request).mockResolvedValueOnce(view(4)).mockResolvedValueOnce(view(1));
    await renderPage();
    setRange('10:00:00', '10:30:00');
    fireEvent.click(exportButton()!);
    fireEvent.change(screen.getByLabelText('เริ่มต้น'), { target: { value: `${DAY}T10:05:12` } });
    fireEvent.change(screen.getByLabelText('สิ้นสุด'), { target: { value: `${DAY}T10:06:48` } });
    confirmExport();
    fireEvent.click(await screen.findByRole('button', { name: 'ลองอีกครั้ง' }));
    expect(screen.getByLabelText('เริ่มต้น')).toHaveValue(`${DAY}T10:05:12.000`);
    expect(screen.getByLabelText('สิ้นสุด')).toHaveValue(`${DAY}T10:06:48.000`);
    expect(evidenceExportsApi.request).toHaveBeenCalledTimes(1);
    confirmExport();
    expect(evidenceExportsApi.request).toHaveBeenCalledTimes(2);
    expect(vi.mocked(evidenceExportsApi.request).mock.calls[1]).toEqual(vi.mocked(evidenceExportsApi.request).mock.calls[0]);
  });

  it('requests, polls Queued -> Processing 42% -> Ready, then downloads through a ticket', async () => {
    vi.mocked(evidenceExportsApi.request).mockResolvedValue(view(1));
    vi.mocked(evidenceExportsApi.get)
      .mockResolvedValueOnce(view(2, { progress: 42 }))
      .mockResolvedValueOnce(READY);
    vi.mocked(evidenceExportsApi.ticket).mockResolvedValue({
      url: '/api/evidence-exports/download?ticket=abc',
      fileName: `${DAY}.mp4`,
    });
    await renderPage();
    setRange('10:00:00', '10:30:00');
    fireEvent.click(exportButton()!);
    confirmExport();
    const status = screen.getByRole('region', { name: 'สถานะดาวน์โหลด MP4' });
    expect(await within(status).findByText('รอคิว')).toBeInTheDocument();
    expect(vi.mocked(evidenceExportsApi.request).mock.calls[0]![0]).toMatchObject({ deviceCode: 'CAM-1' });
    await tick();
    expect(await within(status).findByText('กำลังแปลงไฟล์ 42%')).toBeInTheDocument();
    await tick();
    expect(await within(status).findByText('พร้อมดาวน์โหลด')).toBeInTheDocument();
    const download = screen.getByRole('button', { name: DOWNLOAD_LABEL });
    expect(download).toHaveTextContent('310 MB');
    await tick(6000);
    expect(evidenceExportsApi.get).toHaveBeenCalledTimes(2);
    await userEvent.click(download);
    await waitFor(() => expect(clicked).toHaveLength(1));
    expect(evidenceExportsApi.ticket).toHaveBeenCalledWith('7', `${DAY}.mp4`);
    expect(clicked[0]).toEqual({
      href: '/api/evidence-exports/download?ticket=abc',
      download: `${DAY}.mp4`,
    });
  });

  it('shows a row that is already ready at once, without polling', async () => {
    vi.mocked(evidenceExportsApi.request).mockResolvedValue(READY);
    await renderPage();
    setRange('10:00:00', '10:30:00');
    fireEvent.click(exportButton()!);
    confirmExport();
    expect(await screen.findByText('พร้อมดาวน์โหลด')).toBeInTheDocument();
    await tick(4000);
    expect(evidenceExportsApi.get).not.toHaveBeenCalled();
  });

  it('shows the ready state without a download button and a hint when evidence:download is missing', async () => {
    signIn(['playback:view', 'devices:read', 'evidence:export']);
    vi.mocked(evidenceExportsApi.request).mockResolvedValue(READY);
    await renderPage();
    setRange('10:00:00', '10:30:00');
    fireEvent.click(exportButton()!);
    confirmExport();
    expect(await screen.findByText('พร้อมดาวน์โหลด')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: DOWNLOAD_LABEL })).toBeNull();
    expect(screen.getByText('ไม่มีสิทธิ์ดาวน์โหลดไฟล์')).toBeInTheDocument();
  });

  it('exports a short file again with the range that was confirmed', async () => {
    const short = view(3, {
      fileName: 'evidence_CAM-1_20261125-100000.mp4', fileSizeBytes: '1048576',
      startAt: new Date(`${DAY}T10:00:00+07:00`).toISOString(), endAt: new Date(`${DAY}T10:30:00+07:00`).toISOString(),
      mediaSeconds: 95, incomplete: true,
    });
    vi.mocked(evidenceExportsApi.request).mockResolvedValueOnce(short).mockResolvedValueOnce(view(1, { id: '8' }));
    await renderPage();
    setRange('10:00:00', '10:30:00');
    fireEvent.click(exportButton()!);
    confirmExport();
    const status = await screen.findByRole('region', { name: 'สถานะดาวน์โหลด MP4' });
    expect(await within(status).findByText(/1:35.*30:00/)).toBeInTheDocument();
    expect(within(status).getByRole('button', { name: /^ดาวน์โหลด .*\.mp4/ })).toBeEnabled();
    await userEvent.click(within(status).getByRole('button', { name: 'ส่งออกอีกครั้ง' }));
    confirmExport();
    expect(await within(status).findByText('รอคิว')).toBeInTheDocument();
    expect(vi.mocked(evidenceExportsApi.request).mock.calls[1]).toEqual(vi.mocked(evidenceExportsApi.request).mock.calls[0]);
  });

  it('shows the failure message and retries with a new request', async () => {
    vi.mocked(evidenceExportsApi.request)
      .mockResolvedValueOnce(view(4, { errorMessage: 'แปลงไฟล์ไม่สำเร็จ' }))
      .mockResolvedValueOnce(view(1));
    await renderPage();
    setRange('10:00:00', '10:30:00');
    fireEvent.click(exportButton()!);
    confirmExport();
    expect(await screen.findByText('แปลงไฟล์ไม่สำเร็จ')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'ลองอีกครั้ง' }));
    confirmExport();
    expect(await screen.findByText('รอคิว')).toBeInTheDocument();
    expect(evidenceExportsApi.request).toHaveBeenCalledTimes(2);
  });

  it('shows the server message when the request is refused', async () => {
    vi.mocked(evidenceExportsApi.request).mockRejectedValue(
      apiError(400, { code: 'INVALID_RANGE', message: 'ช่วงเวลาเกินกำหนด' }),
    );
    await renderPage();
    setRange('10:00:00', '10:30:00');
    fireEvent.click(exportButton()!);
    confirmExport();
    expect(await screen.findByText('ช่วงเวลาเกินกำหนด')).toBeInTheDocument();
  });

  it('turns an expired ticket (404) into หมดอายุ with an export-again button', async () => {
    vi.mocked(evidenceExportsApi.request).mockResolvedValueOnce(READY).mockResolvedValueOnce(view(1));
    vi.mocked(evidenceExportsApi.ticket).mockRejectedValue(
      apiError(404, { code: 'EXPORT_EXPIRED', message: 'ไฟล์หมดอายุแล้ว' }),
    );
    await renderPage();
    setRange('10:00:00', '10:30:00');
    fireEvent.click(exportButton()!);
    confirmExport();
    await userEvent.click(await screen.findByRole('button', { name: DOWNLOAD_LABEL }));
    expect(await screen.findByText('หมดอายุ')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'ส่งออกอีกครั้ง' }));
    confirmExport();
    expect(await screen.findByText('รอคิว')).toBeInTheDocument();
    expect(evidenceExportsApi.request).toHaveBeenCalledTimes(2);
  });

  it('a Ready row answered EXPORT_NOT_READY shows the server message and stays Ready (no polling loop)', async () => {
    vi.mocked(evidenceExportsApi.request).mockResolvedValue(READY);
    vi.mocked(evidenceExportsApi.ticket).mockRejectedValue(
      apiError(404, { code: 'EXPORT_NOT_READY', message: 'ไฟล์ยังไม่พร้อมดาวน์โหลด' }),
    );
    await renderPage();
    setRange('10:00:00', '10:30:00');
    fireEvent.click(exportButton()!);
    confirmExport();
    await userEvent.click(await screen.findByRole('button', { name: DOWNLOAD_LABEL }));
    await tick();
    expect(await screen.findByText('ไฟล์ยังไม่พร้อมดาวน์โหลด')).toBeInTheDocument();
    expect(screen.getByText('พร้อมดาวน์โหลด')).toBeInTheDocument();
    expect(evidenceExportsApi.get).not.toHaveBeenCalled();
  });

  it('a 403 while polling stops the polling and shows the server message', async () => {
    vi.mocked(evidenceExportsApi.request).mockResolvedValue(view(1));
    vi.mocked(evidenceExportsApi.get).mockRejectedValue(apiError(403, { code: 'FORBIDDEN', message: 'ไม่มีสิทธิ์' }));
    await renderPage();
    setRange('10:00:00', '10:30:00');
    fireEvent.click(exportButton()!);
    confirmExport();
    await screen.findByText('รอคิว');
    await tick();
    expect(await screen.findByText('ไม่มีสิทธิ์')).toBeInTheDocument();
    await tick();
    expect(evidenceExportsApi.get).toHaveBeenCalledTimes(1);
  });

  it('treats a 404 while polling as expired', async () => {
    vi.mocked(evidenceExportsApi.request).mockResolvedValue(view(1));
    vi.mocked(evidenceExportsApi.get).mockRejectedValue(apiError(404, { code: 'EXPORT_NOT_FOUND', message: 'x' }));
    await renderPage();
    setRange('10:00:00', '10:30:00');
    fireEvent.click(exportButton()!);
    confirmExport();
    await screen.findByText('รอคิว');
    await tick();
    expect(await screen.findByText('หมดอายุ')).toBeInTheDocument();
  });

  it('clears the status when the range changes, and stops polling', async () => {
    vi.mocked(evidenceExportsApi.request).mockResolvedValue(view(1));
    vi.mocked(evidenceExportsApi.get).mockResolvedValue(view(1));
    await renderPage();
    setRange('10:00:00', '10:30:00');
    fireEvent.click(exportButton()!);
    confirmExport();
    await screen.findByText('รอคิว');
    setRange('10:00:00', '10:45:00');
    expect(screen.queryByText('รอคิว')).toBeNull();
    expect(screen.queryByRole('region', { name: 'สถานะดาวน์โหลด MP4' })).toBeNull();
    const calls = vi.mocked(evidenceExportsApi.get).mock.calls.length;
    await tick(6000);
    expect(evidenceExportsApi.get).toHaveBeenCalledTimes(calls);
  });
});
