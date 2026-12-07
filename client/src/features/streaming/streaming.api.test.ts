import { beforeEach, describe, expect, expectTypeOf, it, vi } from 'vitest';

import { api } from '@/lib/apiClient';
import { deviceCodeSchema, deviceIdSchema } from '@/lib/deviceIdentity';

import { streamingApi } from './streaming.api';
import type { historyApi } from '../tracking-history/history.api';

vi.mock('@/lib/apiClient', () => ({ api: { get: vi.fn(), post: vi.fn() } }));

it('uses distinct request types for a camera code and its database ID', () => {
  type LiveCode = Parameters<typeof streamingApi.startLive>[0]['DeviceCode'];
  type HistoryId = Parameters<typeof historyApi.history>[0];
  expectTypeOf<LiveCode>().not.toExtend<HistoryId>();
  expectTypeOf<HistoryId>().not.toExtend<LiveCode>();
});

describe('streamingApi.recordings', () => {
  beforeEach(() => vi.clearAllMocks());

  it('sends deviceId / from / to as query params and returns the body', async () => {
    const body = { data: [], from: 'a', to: 'b' };
    vi.mocked(api.get).mockResolvedValue({ data: body });
    const query = { deviceId: deviceIdSchema.parse('7'), from: '2026-11-25T17:00:00.000Z', to: '2026-11-26T08:00:00.000Z' };
    await expect(streamingApi.recordings(query)).resolves.toEqual(body);
    expect(api.get).toHaveBeenCalledWith('/streams/recordings', { params: query, timeout: 35_000 });
  });
});

describe('streamingApi.devices', () => {
  beforeEach(() => vi.clearAllMocks());

  const device = (id: string) => ({ id, deviceCode: `CAM-${id}`, name: null, platformState: 'online', status: 1, streamingEnabled: true });

  it('walks every page until the total is reached', async () => {
    vi.mocked(api.get)
      .mockResolvedValueOnce({ data: { data: [device('1'), device('2')], page: 1, pageSize: 100, total: 3 } })
      .mockResolvedValueOnce({ data: { data: [device('3')], page: 2, pageSize: 100, total: 3 } });
    await expect(streamingApi.devices()).resolves.toEqual([device('1'), device('2'), device('3')]);
    expect(api.get).toHaveBeenNthCalledWith(1, '/devices', { params: { page: 1, pageSize: 100 } });
    expect(api.get).toHaveBeenNthCalledWith(2, '/devices', { params: { page: 2, pageSize: 100 } });
  });

  it('stops on an empty page even when the total says more rows exist', async () => {
    vi.mocked(api.get)
      .mockResolvedValueOnce({ data: { data: [device('1')], page: 1, pageSize: 100, total: 5 } })
      .mockResolvedValueOnce({ data: { data: [], page: 2, pageSize: 100, total: 5 } });
    await expect(streamingApi.devices()).resolves.toEqual([device('1')]);
    expect(api.get).toHaveBeenCalledTimes(2);
  });
});

describe('streamingApi live and playback sessions', () => {
  beforeEach(() => vi.clearAllMocks());

  const code = deviceCodeSchema.parse('CAM-1');
  const session = {
    sessionToken: 't', protocol: 1, device: { id: '1', deviceCode: code, deviceName: null },
    channel: 1, playbackUrl: '/live/1.m3u8', idleTimeoutSeconds: 300,
  };

  it('starts live on channel 1 by default or on the requested channel', async () => {
    vi.mocked(api.post).mockResolvedValue({ data: session });
    await expect(streamingApi.startLive({ DeviceCode: code })).resolves.toEqual(session);
    await streamingApi.startLive({ DeviceCode: code, Channel: 2 });
    expect(api.post).toHaveBeenNthCalledWith(1, '/streams/live', { deviceCode: 'CAM-1', channel: 1 });
    expect(api.post).toHaveBeenNthCalledWith(2, '/streams/live', { deviceCode: 'CAM-1', channel: 2 });
  });

  it('starts playback of a range on channel 1 by default or on the requested channel', async () => {
    const playbackSession = { ...session, sessionToken: 'p' };
    vi.mocked(api.post).mockResolvedValue({ data: playbackSession });
    const range = { DeviceCode: code, StartAt: 'a', EndAt: 'b' };
    await expect(streamingApi.startPlayback(range)).resolves.toEqual(playbackSession);
    await streamingApi.startPlayback({ ...range, Channel: 3 });
    expect(api.post).toHaveBeenNthCalledWith(1, '/streams/playback', { deviceCode: 'CAM-1', startAt: 'a', endAt: 'b', channel: 1 });
    expect(api.post).toHaveBeenNthCalledWith(2, '/streams/playback', { deviceCode: 'CAM-1', startAt: 'a', endAt: 'b', channel: 3 });
  });

  it('stops a session with an encoded token and lists my sessions', async () => {
    vi.mocked(api.post).mockResolvedValue({ data: { success: true } });
    vi.mocked(api.get).mockResolvedValue({ data: { data: [], limit: 4 } });
    await expect(streamingApi.stopLive('a/b')).resolves.toEqual({ success: true });
    expect(api.post).toHaveBeenCalledWith('/streams/a%2Fb/stop');
    await expect(streamingApi.mySessions()).resolves.toEqual({ data: [], limit: 4 });
    expect(api.get).toHaveBeenCalledWith('/streams/sessions');
  });

  it('rejects an invalid stop result and a session with an unknown session type', async () => {
    vi.mocked(api.post).mockResolvedValue({ data: { success: 'true' } });
    vi.mocked(api.get).mockResolvedValue({
      data: { limit: 4, data: [{
        sessionToken: 't', deviceId: '7', status: 2, channel: 1, protocol: 1,
        requestedAt: '2026-11-25T17:00:00.000Z', startedAt: null, lastAccessAt: null,
        endedAt: null, durationSeconds: null, endReason: null, errorMessage: null,
        sessionType: 5,
      }] },
    });

    await expect(streamingApi.stopLive('t')).rejects.toThrow();
    await expect(streamingApi.mySessions()).rejects.toThrow();
  });
});
