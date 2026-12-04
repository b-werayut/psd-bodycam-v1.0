import { EventEmitter } from 'node:events';
import { expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import { readDssConfig } from '../../../common/dss/dss-config';
import { DssTalkProvider } from './dss-talk.provider';

vi.mock('ws', () => ({ default: vi.fn() }));

it('rejects and releases the vendor socket if it closes before connecting', async () => {
  const socket = Object.assign(new EventEmitter(), { terminate: vi.fn() });
  vi.mocked(WebSocket).mockImplementation(function () {
    queueMicrotask(() => socket.emit('close', 1006));
    return socket as unknown as WebSocket;
  });
  const provider = new DssTalkProvider(readDssConfig({
    DSS_DRIVER: 'dss', DSS_BASE_URL: 'https://dss.test', DSS_API_KEY: 'fixture-api-key',
  }));

  await expect(provider.openAudio('fixture-id')).rejects.toMatchObject({
    message: expect.stringContaining('closed before connecting (code 1006)'),
  });
  expect(socket.terminate).toHaveBeenCalledOnce();
  expect(socket.listenerCount('open')).toBe(0);
  expect(socket.listenerCount('close')).toBe(0);
});
