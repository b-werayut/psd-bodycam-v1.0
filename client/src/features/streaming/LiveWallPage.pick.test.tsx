import { screen, waitFor } from '@testing-library/react';
import { deviceCodeSchema, deviceIdSchema } from '@/lib/deviceIdentity';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { renderWithProviders, signIn } from '@/test/renderPage';
import { LiveWallPage } from './LiveWallPage';
import { streamingApi, type WallDevice } from './streaming.api';

vi.mock('./streaming.api', async (original) => ({
  ...await original<typeof import('./streaming.api')>(),
  streamingApi: { devices: vi.fn(), mySessions: vi.fn() },
}));
vi.mock('./components/StreamPlayer', () => ({
  StreamPlayer: ({ device }: { device: { deviceCode: string } }) => <output>Playing {device.deviceCode}</output>,
}));
vi.mock('./components/LiveWallCameraList', async (original) => ({
  ...await original<typeof import('./components/LiveWallCameraList')>(),
  LiveWallCameraList: ({ devices, onPick }: { devices: readonly WallDevice[] | undefined; onPick: (code: string) => void }) => (
    <ul>
      {(devices ?? []).map((device) => (
        <li key={device.id}><button type="button" onClick={() => onPick(device.deviceCode)}>pick {device.deviceCode}</button></li>
      ))}
      <li><button type="button" onClick={() => onPick('CAM-404')}>pick CAM-404</button></li>
    </ul>
  ),
}));

const camera = (id: string, extra: Partial<WallDevice> = {}): WallDevice => ({
  id: deviceIdSchema.parse(id), deviceCode: deviceCodeSchema.parse(`CAM-${id}`), name: `Camera ${id}`, platformState: 'online', status: 1, streamingEnabled: true, ...extra,
});

beforeEach(() => {
  signIn([]);
  window.localStorage.setItem('bodycam.language', 'th');
  vi.mocked(streamingApi.devices).mockResolvedValue([camera('1'), camera('2', { platformState: 'offline' })]);
  vi.mocked(streamingApi.mySessions).mockResolvedValue({ data: [], limit: 16 });
});

describe('LiveWallPage picking a camera', () => {
  it('refuses to place a camera that is blocked or unknown even if the list asks', async () => {
    const user = userEvent.setup();
    renderWithProviders(<MemoryRouter initialEntries={['/live-wall?c=&c=']}><LiveWallPage /></MemoryRouter>);
    await user.click(await screen.findByRole('button', { name: 'pick CAM-2' }));
    await user.click(screen.getByRole('button', { name: 'pick CAM-404' }));
    expect(screen.queryByText(/Playing/)).toBeNull();
    expect(screen.getAllByText('ยังไม่ได้เลือกกล้อง')).toHaveLength(2);
    await user.click(screen.getByRole('button', { name: 'pick CAM-1' }));
    await waitFor(() => expect(screen.getByText('Playing CAM-1')).toBeInTheDocument());
  });
});
