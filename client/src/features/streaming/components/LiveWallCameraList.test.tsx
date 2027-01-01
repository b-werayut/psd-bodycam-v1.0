import { fireEvent, render, screen, within } from '@testing-library/react';
import { deviceCodeSchema, deviceIdSchema } from '@/lib/deviceIdentity';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { LanguageProvider } from '@/i18n/LanguageProvider';
import type { WallDevice } from '../streaming.api';
import { LiveWallCameraList, WALL_CAMERA_MIME } from './LiveWallCameraList';

const camera = (id: string, extra: Partial<WallDevice> = {}): WallDevice => ({
  id: deviceIdSchema.parse(id), deviceCode: deviceCodeSchema.parse(`CAM-${id}`), name: `Camera ${id}`, platformState: 'online', status: 1, streamingEnabled: true, ...extra,
});

const onRetry = vi.fn();
const onPick = vi.fn();

function renderList(props: { devices?: WallDevice[]; isLoading?: boolean; error?: string | null; slots?: (string | null)[] } = {}) {
  return render(
    <LanguageProvider>
      <LiveWallCameraList devices={props.devices} isLoading={props.isLoading ?? false} error={props.error ?? null}
        onRetry={onRetry} slots={props.slots ?? [null]} onPick={onPick} />
    </LanguageProvider>,
  );
}

const cameraButtons = () => within(screen.getByRole('list')).getAllByRole('button');

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.setItem('bodycam.language', 'th');
});

describe('LiveWallCameraList', () => {
  it('shows the load error with a retry button', async () => {
    renderList({ error: 'boom' });
    expect(screen.getByText('โหลดรายชื่อกล้องไม่สำเร็จ')).toBeInTheDocument();
    expect(screen.getByText('boom')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'ลองใหม่' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/ออนไลน์ \d+ จาก/)).toBeNull();
  });

  it('draws a hairline under every camera row', () => {
    renderList({ devices: [camera('1'), camera('2')] });
    expect(screen.getByRole('list')).toHaveClass('divide-y', 'divide-border', 'border-b', 'border-border');
  });

  it('says there are no cameras when the scope is empty', () => {
    renderList({ devices: [] });
    expect(screen.getByText('ยังไม่มีกล้องในขอบเขตของคุณ')).toBeInTheDocument();
    expect(screen.queryByText('คลิกเพื่อแสดงในจอที่เลือก หรือลากไปวางที่จอ')).toBeNull();
  });

  it('hides retired cameras unless they are on a screen and marks the screen number', () => {
    renderList({
      devices: [camera('1'), camera('2', { status: 4 }), camera('3', { status: 4 })],
      slots: [null, 'CAM-3'],
    });
    expect(screen.getByText('ออนไลน์ 2 จาก 2')).toBeInTheDocument();
    expect(screen.queryByText('Camera 2')).toBeNull();
    const retired = screen.getByRole('button', { name: /Camera 3/ });
    expect(retired).toBeDisabled();
    expect(within(retired).getByText('จอ 2')).toBeInTheDocument();
    expect(within(retired).getByText('อุปกรณ์ถูกปลดระวางแล้ว ดูภาพสดไม่ได้')).toBeInTheDocument();
  });

  it('labels unnamed cameras by code, sorts by state then name and searches unnamed rows by code', async () => {
    renderList({
      devices: [
        camera('9', { name: null, platformState: 'offline' }),
        camera('5', { name: '   ' }),
        camera('4', { name: null }),
        camera('6', { name: null }),
        camera('1', { name: 'Alpha', platformState: 'unknown' }),
      ],
    });
    expect(cameraButtons().map((button) => within(button).getByText(/^(CAM-\d|Alpha)$/).textContent)).toEqual(['CAM-5', 'CAM-4', 'CAM-6', 'Alpha', 'CAM-9']);
    expect(screen.getAllByTitle('CAM-4')).toHaveLength(1);
    expect(cameraButtons()[0].querySelector('[title]')).toHaveAttribute('title', '   ');
    await userEvent.type(screen.getByRole('searchbox'), 'cam-4');
    expect(cameraButtons()).toHaveLength(1);
    expect(screen.getByText('1 จาก 5 กล้อง')).toBeInTheDocument();
  });

  it('heads the rows with the system cameras title and the number of rows shown', async () => {
    renderList({ devices: [camera('1'), camera('2', { platformState: 'offline' })] });
    const heading = screen.getByRole('heading', { level: 3, name: 'กล้องในระบบ' });
    expect(heading.parentElement).toHaveTextContent('2 รายการ');
    await userEvent.type(screen.getByRole('searchbox'), 'cam-2');
    expect(heading.parentElement).toHaveTextContent('1 รายการ');
    await userEvent.type(screen.getByRole('searchbox'), 'zzz');
    expect(screen.queryByRole('heading', { name: 'กล้องในระบบ' })).toBeNull();
  });

  it('says nothing matches when the filter excludes every camera', async () => {
    renderList({ devices: [camera('1')] });
    await userEvent.type(screen.getByRole('searchbox'), 'zzz');
    expect(screen.getByText('ไม่พบกล้องที่ตรงกับตัวกรอง')).toBeInTheDocument();
  });

  it('picks a camera on click and carries its code when dragged', async () => {
    renderList({ devices: [camera('1')] });
    const button = screen.getByRole('button', { name: /Camera 1/ });
    await userEvent.click(button);
    expect(onPick).toHaveBeenCalledWith('CAM-1');
    const dataTransfer = { setData: vi.fn(), effectAllowed: 'none' };
    fireEvent.dragStart(button, { dataTransfer });
    expect(dataTransfer.setData).toHaveBeenCalledWith(WALL_CAMERA_MIME, 'CAM-1');
    expect(dataTransfer.effectAllowed).toBe('move');
  });
});
