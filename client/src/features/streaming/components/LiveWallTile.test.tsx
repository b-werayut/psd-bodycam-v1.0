import { useEffect } from 'react';
import { deviceCodeSchema, deviceIdSchema } from '@/lib/deviceIdentity';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { LanguageProvider } from '@/i18n/LanguageProvider';
import type { WallSlotState } from '../liveWall';
import type { LiveSession, WallDevice } from '../streaming.api';
import { WALL_CAMERA_MIME } from './LiveWallCameraList';
import { LiveWallTile } from './LiveWallTile';

const player = vi.hoisted(() => ({ live: true }));
vi.mock('./StreamPlayer', () => ({
  StreamPlayer: ({ device, onSessionChange, forceMuted }: { device: { deviceCode: string }; onSessionChange?: (session: unknown) => void; forceMuted?: boolean }) => {
    useEffect(() => {
      if (player.live) onSessionChange?.({ sessionToken: `tok-${device.deviceCode}` });
    }, [device.deviceCode, onSessionChange]);
    return <output data-muted={forceMuted ? 'true' : 'false'}>Playing {device.deviceCode}</output>;
  },
}));

const device = (extra: Partial<WallDevice> = {}): WallDevice => ({
  id: deviceIdSchema.parse('1'), deviceCode: deviceCodeSchema.parse('CAM-1'), name: 'Camera 1', platformState: 'online', status: 1, streamingEnabled: true, ...extra,
});

const handlers = {
  onSelect: vi.fn(),
  onClear: vi.fn(),
  onDropCamera: vi.fn(),
  onLiveSessionChange: vi.fn<(code: string, session: LiveSession | null) => void>(),
};

function renderTile(state: WallSlotState, extra: { selected?: boolean; talking?: boolean; muteAll?: boolean } = {}) {
  return render(
    <LanguageProvider>
      <LiveWallTile slotNo={2} state={state} selected={extra.selected ?? false} talking={extra.talking ?? false}
        muteAll={extra.muteAll ?? false} {...handlers} />
    </LanguageProvider>,
  );
}

const cameraTransfer = (code: string) => ({ types: [WALL_CAMERA_MIME], getData: (mime: string) => mime === WALL_CAMERA_MIME ? code : '', dropEffect: 'none' });

beforeEach(() => {
  vi.clearAllMocks();
  player.live = true;
  window.localStorage.setItem('bodycam.language', 'th');
});

describe('LiveWallTile states', () => {
  it('shows an empty screen with clear disabled', () => {
    renderTile({ kind: 'empty' });
    expect(screen.getByRole('region', { name: 'จอ 2' })).not.toHaveAttribute('data-selected');
    expect(screen.getByText('ยังไม่ได้เลือกกล้อง')).toBeInTheDocument();
    expect(screen.getByText('คลิกกล้องในรายการ หรือลากมาวางที่จอนี้')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'ปิดภาพจอ 2' })).toBeDisabled();
  });

  it('shows loading with the camera code while devices load', () => {
    renderTile({ kind: 'loading', code: 'CAM-9' }, { selected: true });
    expect(screen.getByRole('region', { name: 'จอ 2 · CAM-9' })).toHaveAttribute('data-selected', 'true');
    expect(screen.getByText('กำลังโหลดข้อมูล')).toBeInTheDocument();
  });

  it('explains an offline camera and a camera of unknown state', () => {
    const offline = device({ platformState: 'offline' });
    const { unmount } = renderTile({ kind: 'offline', code: 'CAM-1', device: offline, status: 'offline' });
    expect(screen.getByRole('status')).toHaveTextContent('ไม่พบสัญญาณ');
    expect(screen.getByText('กล้องออฟไลน์ ภาพจะเริ่มเองเมื่อกล้องกลับมาออนไลน์')).toBeInTheDocument();
    unmount();
    renderTile({ kind: 'offline', code: 'CAM-1', device: device({ platformState: 'unknown' }), status: 'unknown' });
    expect(screen.getByText('ยังไม่ทราบสถานะกล้อง ภาพจะเริ่มเองเมื่อกล้องออนไลน์')).toBeInTheDocument();
  });

  it('reports a missing camera with a hint', () => {
    renderTile({ kind: 'missing', code: 'CAM-404' });
    expect(screen.getByRole('status')).toHaveTextContent('ไม่พบกล้องรหัส CAM-404 ในขอบเขตของคุณ');
    expect(screen.getByText('กล้องอาจถูกลบหรือปิดการใช้งาน เลือกกล้องใหม่')).toBeInTheDocument();
  });

  it('reports a blocked camera with its reason and no missing hint', () => {
    renderTile({ kind: 'blocked', code: 'CAM-1', device: device({ status: 4, name: null }), reason: 'streaming.blocked.retired' });
    expect(screen.getByRole('region', { name: 'จอ 2 · CAM-1' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('อุปกรณ์ถูกปลดระวางแล้ว ดูภาพสดไม่ได้');
    expect(screen.queryByText('กล้องอาจถูกลบหรือปิดการใช้งาน เลือกกล้องใหม่')).toBeNull();
  });

  it('plays a ready camera, shows live and talking badges and reports the session', () => {
    const ready = device();
    renderTile({ kind: 'ready', code: 'CAM-1', device: ready, target: { deviceCode: deviceCodeSchema.parse('CAM-1'), deviceName: 'Camera 1' } }, { talking: true, muteAll: true });
    expect(screen.getByRole('region', { name: 'จอ 2 · Camera 1' })).toBeInTheDocument();
    expect(screen.getByText('Playing CAM-1')).toHaveAttribute('data-muted', 'true');
    expect(screen.getByText('สด')).toBeInTheDocument();
    expect(screen.getByText('กำลังคุย')).toBeInTheDocument();
    expect(handlers.onLiveSessionChange).toHaveBeenLastCalledWith('CAM-1', { sessionToken: 'tok-CAM-1' });
  });

  it('hides the live badge until the player has a session and clears the session on unmount', () => {
    player.live = false;
    const { unmount } = renderTile({ kind: 'ready', code: 'CAM-1', device: device(), target: { deviceCode: deviceCodeSchema.parse('CAM-1'), deviceName: 'Camera 1' } });
    expect(screen.queryByText('สด')).toBeNull();
    expect(screen.queryByText('กำลังคุย')).toBeNull();
    unmount();
    expect(handlers.onLiveSessionChange).toHaveBeenLastCalledWith('CAM-1', null);
  });

  it('keeps an isolated tile in place when no grid or media element is available', () => {
    const ready = device();
    renderTile({ kind: 'ready', code: 'CAM-1', device: ready, target: { deviceCode: ready.deviceCode, deviceName: ready.name } });
    fireEvent.click(screen.getByRole('button', { name: 'เปิดเป็นหน้าต่างลอย' }));
    expect(screen.getByRole('region')).not.toHaveAttribute('data-floating');
    fireEvent.click(screen.getByRole('button', { name: 'เปิดเสียงกล้อง' }));
    fireEvent.volumeChange(screen.getByText('Playing CAM-1'), { bubbles: true });
    expect(screen.getByRole('button', { name: 'เปิดเสียงกล้อง' })).toBeEnabled();
  });
});

describe('LiveWallTile interaction', () => {
  it('selects on click and clears without selecting', () => {
    renderTile({ kind: 'missing', code: 'CAM-1' });
    fireEvent.click(screen.getByRole('button', { name: /^จอ 2/ }));
    expect(handlers.onSelect).toHaveBeenCalled();
    handlers.onSelect.mockClear();
    const clear = screen.getByRole('button', { name: 'ปิดภาพจอ 2' });
    fireEvent.pointerDown(clear);
    fireEvent.click(clear);
    expect(handlers.onClear).toHaveBeenCalledTimes(1);
    expect(handlers.onSelect).not.toHaveBeenCalled();
  });

  it('highlights while a camera is dragged over and drops it', () => {
    renderTile({ kind: 'empty' });
    const tile = screen.getByRole('region', { name: 'จอ 2' });
    const dataTransfer = cameraTransfer('CAM-7');
    fireEvent.dragOver(tile, { dataTransfer });
    expect(dataTransfer.dropEffect).toBe('move');
    expect(screen.getByText('วางกล้องที่จอนี้')).toBeInTheDocument();
    expect(tile).toHaveClass('border-info');
    fireEvent(tile, new MouseEvent('dragleave', { bubbles: true, relatedTarget: tile.querySelector('header') }));
    expect(tile).toHaveClass('border-info');
    fireEvent.dragLeave(tile);
    expect(screen.queryByText('วางกล้องที่จอนี้')).toBeNull();
    fireEvent.dragOver(tile, { dataTransfer });
    fireEvent.drop(tile, { dataTransfer });
    expect(handlers.onDropCamera).toHaveBeenCalledWith('CAM-7');
    expect(screen.queryByText('วางกล้องที่จอนี้')).toBeNull();
  });

  it('ignores drags that do not carry a camera or carry an empty code', () => {
    renderTile({ kind: 'empty' });
    const tile = screen.getByRole('region', { name: 'จอ 2' });
    fireEvent.dragOver(tile);
    fireEvent.dragOver(tile, { dataTransfer: { types: ['text/plain'], getData: () => 'x' } });
    expect(screen.queryByText('วางกล้องที่จอนี้')).toBeNull();
    fireEvent.drop(tile, { dataTransfer: { types: ['text/plain'], getData: () => 'x' } });
    fireEvent.drop(tile, { dataTransfer: cameraTransfer('') });
    expect(handlers.onDropCamera).not.toHaveBeenCalled();
  });
});
