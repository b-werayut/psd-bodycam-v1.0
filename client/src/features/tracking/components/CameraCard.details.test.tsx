import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { actionToast } from '@/components/ui/action-toast';
import { LanguageProvider } from '@/i18n/LanguageProvider';
import { signIn, signOut } from '@/test/renderPage';
import type { LiveDevice } from '../liveMerge';
import { CameraCard } from './CameraCard';

vi.mock('@/components/ui/action-toast', () => ({ actionToast: { success: vi.fn(), error: vi.fn() } }));

const NOW = Date.parse('2026-11-23T03:00:00.000Z');
const device = (patch: Partial<LiveDevice> = {}): LiveDevice => ({
  id: '1',
  deviceCode: 'BC-001',
  name: 'กล้อง 1',
  lat: 13.75,
  lng: 100.5,
  speedKph: null,
  lastFixAt: '2026-11-23T02:59:30.000Z',
  platformState: 'online',
  platformStatusFetchedAt: '2026-11-23T02:55:00.000Z',
  live: false,
  ...patch,
});

function renderCard(d: LiveDevice, { selected = false, onWatch }: { selected?: boolean; onWatch?: () => void } = {}) {
  const onSelect = vi.fn();
  const onClose = vi.fn();
  render(
    <LanguageProvider>
      <MemoryRouter>
        <CameraCard device={d} now={NOW} fixActiveSeconds={150} selected={selected}
          onSelect={onSelect} onClose={onClose} onWatch={onWatch} />
      </MemoryRouter>
    </LanguageProvider>,
  );
  return { onSelect, onClose };
}

const writeText = vi.fn<(text: string) => Promise<void>>();

describe('CameraCard details', () => {
  beforeEach(() => {
    signIn(['tracking:view']);
    writeText.mockReset();
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  });
  afterEach(() => {
    signOut();
    vi.clearAllMocks();
  });

  it('shows name, live GPS, coordinates, position age and status age; selecting calls onSelect', () => {
    const { onSelect } = renderCard(device());
    expect(screen.getByText('กล้อง 1')).toBeInTheDocument();
    expect(screen.getByText('GPS: ออนไลน์')).toBeInTheDocument();
    expect(screen.getByText('13.75000, 100.50000')).toBeInTheDocument();
    expect(screen.getByText('พิกัดล่าสุด เมื่อสักครู่')).toBeInTheDocument();
    expect(screen.getByText('อัปเดตล่าสุด 5 นาทีที่แล้ว')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'แสดง BC-001 บนแผนที่' }));
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it('marks an old fix as unknown GPS', () => {
    renderCard(device({ lastFixAt: '2026-11-23T02:00:00.000Z' }));
    expect(screen.getByText('GPS: ไม่ทราบสถานะ')).toBeInTheDocument();
    expect(screen.getByText('พิกัดล่าสุด 1 ชั่วโมงที่แล้ว')).toBeInTheDocument();
  });

  it('a camera without a name, position or status time shows its code and no coordinate tools', () => {
    renderCard(device({ name: null, lat: null, lng: null, lastFixAt: null, platformStatusFetchedAt: null }));
    expect(screen.getAllByText('BC-001')[0]).toHaveAttribute('title', 'BC-001');
    expect(screen.getByText('GPS: ไม่มีพิกัด')).toBeInTheDocument();
    expect(screen.getByText('ยังไม่มีพิกัด (กล้องอาจอยู่ในอาคาร)')).toBeInTheDocument();
    expect(screen.queryByText(/อัปเดตล่าสุด/)).not.toBeInTheDocument();
    expect(screen.queryByText(/พิกัดล่าสุด/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'คัดลอกพิกัด' })).not.toBeInTheDocument();
  });

  it('a camera with an empty name falls back to its code', () => {
    renderCard(device({ name: '' }));
    expect(screen.getAllByText('BC-001')[0]).toHaveAttribute('title', '');
  });

  it('copies the coordinates and confirms', async () => {
    writeText.mockResolvedValue(undefined);
    renderCard(device());
    fireEvent.click(screen.getByRole('button', { name: 'คัดลอกพิกัด' }));
    await waitFor(() => expect(actionToast.success).toHaveBeenCalledWith('คัดลอกพิกัดแล้ว'));
    expect(writeText).toHaveBeenCalledWith('13.75000, 100.50000');
  });

  it('reports a failed copy', async () => {
    writeText.mockRejectedValue(new Error('denied'));
    renderCard(device());
    fireEvent.click(screen.getByRole('button', { name: 'คัดลอกพิกัด' }));
    await waitFor(() => expect(actionToast.error).toHaveBeenCalledWith('คัดลอกพิกัดไม่สำเร็จ'));
    expect(actionToast.success).not.toHaveBeenCalled();
  });

  it('a selected card is highlighted and its close button calls onClose', () => {
    const { onClose } = renderCard(device(), { selected: true });
    expect(screen.getByRole('button', { name: 'แสดง BC-001 บนแผนที่' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'ปิดรายละเอียดกล้อง' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('has no action row without live or history rights, nor a watch button without a handler', () => {
    signIn(['streaming:view-live']);
    const { container } = render(
      <LanguageProvider>
        <MemoryRouter>
          <CameraCard device={device()} now={NOW} fixActiveSeconds={150} selected={false} onSelect={vi.fn()} onClose={vi.fn()} />
        </MemoryRouter>
      </LanguageProvider>,
    );
    expect(screen.queryByRole('button', { name: 'ดูภาพสด' })).not.toBeInTheDocument();
    expect(container.querySelector('[data-slot="camera-card-actions"]')).toBeNull();
  });

  it('shows only the route link with history rights alone', () => {
    signIn(['tracking:history']);
    renderCard(device(), { onWatch: vi.fn() });
    expect(screen.getByRole('link', { name: 'เส้นทาง' }).closest('[data-slot="camera-card-actions"]')).toHaveClass('grid-cols-1');
    expect(screen.queryByRole('button', { name: 'ดูภาพสด' })).not.toBeInTheDocument();
  });
});
