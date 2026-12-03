import { io } from 'socket.io-client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { REALTIME_UNAUTHORIZED, connectRealtime } from './socket';

vi.mock('socket.io-client', () => ({ io: vi.fn(() => ({ id: 'socket' })) }));

type AuthCallback = (cb: (data: { token: string }) => void) => void;

function authOf(): AuthCallback {
  const options = vi.mocked(io).mock.calls[0][1] as { auth: AuthCallback };
  return options.auth;
}

describe('connectRealtime', () => {
  beforeEach(() => {
    vi.mocked(io).mockClear();
  });

  it('connects to the realtime namespace over websocket only', () => {
    const socket = connectRealtime(() => 'tok');

    expect(socket).toEqual({ id: 'socket' });
    expect(io).toHaveBeenCalledWith(
      '/realtime',
      expect.objectContaining({ transports: ['websocket'] }),
    );
    expect(REALTIME_UNAUTHORIZED).toBe('unauthorized');
  });

  it('sends the current token on every handshake', () => {
    let token: string | null = 'first';
    connectRealtime(() => token);
    const auth = authOf();

    const seen: string[] = [];
    auth((data) => seen.push(data.token));
    token = 'second';
    auth((data) => seen.push(data.token));

    expect(seen).toEqual(['first', 'second']);
  });

  it('sends an empty token when signed out', () => {
    connectRealtime(() => null);
    const cb = vi.fn();

    authOf()(cb);

    expect(cb).toHaveBeenCalledWith({ token: '' });
  });
});
