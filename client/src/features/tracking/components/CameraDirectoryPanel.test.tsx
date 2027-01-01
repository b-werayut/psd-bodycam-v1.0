import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { LanguageProvider } from '@/i18n/LanguageProvider';
import { signOut } from '@/test/renderPage';
import type { LiveDevice } from '../liveMerge';
import { CameraDirectoryPanel } from './CameraDirectoryPanel';

const device = (id: string, patch: Partial<LiveDevice> = {}): LiveDevice => ({
  id,
  deviceCode: `BC-00${id}`,
  name: `กล้อง ${id}`,
  lat: 13.75,
  lng: 100.5,
  speedKph: null,
  lastFixAt: null,
  platformState: 'online',
  platformStatusFetchedAt: null,
  live: false,
  ...patch,
});

type Props = ComponentProps<typeof CameraDirectoryPanel>;

function renderPanel(patch: Partial<Props> = {}) {
  const props: Props = {
    devices: [device('1'), device('2', { name: null, platformState: 'offline' })],
    total: 2,
    counts: { all: 2, online: 1, offline: 1, unknown: 0 },
    search: '',
    onSearch: vi.fn(),
    state: 'all',
    onState: vi.fn(),
    selectedId: null,
    onSelect: vi.fn(),
    onCloseDetails: vi.fn(),
    unlocatedDetails: (camera) => <p>รายละเอียดกล้อง {camera.deviceCode}</p>,
    isPending: false,
    failed: false,
    onRetry: vi.fn(),
    ...patch,
  };
  render(<LanguageProvider><MemoryRouter><CameraDirectoryPanel {...props} /></MemoryRouter></LanguageProvider>);
  return props;
}

describe('CameraDirectoryPanel', () => {
  afterEach(() => signOut());

  it('shows each total on its filter and one card per camera, a nameless camera by its code', () => {
    renderPanel();
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['ทั้งหมด 2', 'ออนไลน์ 1', 'ออฟไลน์ 1', 'ไม่ทราบ 0']);
    const list = screen.getByRole('list', { name: 'รายการกล้อง' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    expect(within(list).getByText('กล้อง 1')).toBeInTheDocument();
    expect(within(list).getByText('BC-002')).toHaveAttribute('title', 'BC-002');
    expect(screen.getByText('2 รายการ')).toBeInTheDocument();
  });

  it('draws a hairline under every camera row', () => {
    renderPanel();
    expect(screen.getByRole('list', { name: 'รายการกล้อง' })).toHaveClass('divide-y', 'divide-border', 'border-b', 'border-border');
  });

  it('passes search text, state filter and card selection up', () => {
    const props = renderPanel();
    fireEvent.change(screen.getByLabelText('ค้นหากล้อง'), { target: { value: '002' } });
    expect(props.onSearch).toHaveBeenCalledWith('002');
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'ออฟไลน์ 1' }));
    expect(props.onState).toHaveBeenCalledWith('offline');
    fireEvent.click(screen.getByRole('button', { name: 'แสดง BC-002 บนแผนที่' }));
    expect(props.onSelect).toHaveBeenCalledWith('2');
  });

  it('marks the selected card and shows its extra details only there', () => {
    renderPanel({ devices: [device('1'), device('2', { lng: null })], selectedId: '2' });
    expect(screen.getByRole('button', { name: 'ข้อมูลกล้อง BC-002' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'แสดง BC-001 บนแผนที่' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('list')).not.toContainElement(screen.getByText('รายละเอียดกล้อง BC-002'));
  });

  it('a selected card with a position shows no extra details', () => {
    renderPanel({ selectedId: '1' });
    expect(screen.getByRole('button', { name: 'แสดง BC-001 บนแผนที่' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByText(/รายละเอียดกล้อง/)).not.toBeInTheDocument();
  });

  it('while loading shows placeholders, dashes for totals and disables the filters', () => {
    renderPanel({ isPending: true });
    expect(screen.getByRole('status', { name: 'กำลังโหลดข้อมูล' })).toBeInTheDocument();
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['ทั้งหมด —', 'ออนไลน์ —', 'ออฟไลน์ —', 'ไม่ทราบ —']);
    expect(screen.getByRole('tab', { name: 'ออนไลน์ —' })).toBeDisabled();
    expect(screen.getByLabelText('ค้นหากล้อง')).toBeDisabled();
    expect(screen.queryByRole('list', { name: 'รายการกล้อง' })).not.toBeInTheDocument();
  });

  it('says there are no cameras yet when the system has none', () => {
    renderPanel({ devices: [], total: 0, counts: { all: 0, online: 0, offline: 0, unknown: 0 } });
    expect(screen.getByText('ยังไม่มีกล้องในระบบ')).toBeInTheDocument();
  });

  it('says nothing matches when the filters hide every camera', () => {
    renderPanel({ devices: [], total: 2, search: 'zzz' });
    expect(screen.getByText('ไม่พบกล้องที่ตรงกับตัวกรอง')).toBeInTheDocument();
  });
});
