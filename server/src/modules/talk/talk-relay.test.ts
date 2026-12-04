import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { HttpAdapterHost } from '@nestjs/core';
import { expect, it, vi } from 'vitest';
import type { TalkProvider } from './provider/talk-provider.interface';
import { TALK_END_REASON, TALK_WS_PATH } from './talk-constants';
import { TalkRelay } from './talk-relay';
import type { TalkService } from './talk.service';
import type { TalkSessionRow } from './talk-ticket';

it.each([true, false])('handles the browser disconnecting during ticket lookup (claimed=%s)', async (claimed) => {
  const server = new EventEmitter();
  const adapter = new HttpAdapterHost();
  adapter.httpAdapter = { getHttpServer: () => server } as unknown as HttpAdapterHost['httpAdapter'];
  const socket = new PassThrough();
  const row = { Id: 91n } as TalkSessionRow;
  const consumeTicket = vi.fn<TalkService['consumeTicket']>().mockImplementation(async () => {
    socket.destroy();
    return claimed ? row : null;
  });
  const hangUp = vi.fn<TalkService['hangUp']>().mockResolvedValue(undefined);
  const talk = { consumeTicket, hangUp } as unknown as TalkService;
  const openAudio = vi.fn<TalkProvider['openAudio']>();
  const provider = { openAudio } as unknown as TalkProvider;
  const relay = new TalkRelay(adapter, talk, provider, { revalidateMs: 1_000 });

  try {
    relay.onApplicationBootstrap();
    const ticket = 'a'.repeat(43);
    server.emit('upgrade', { url: `${TALK_WS_PATH}?ticket=${ticket}` }, socket, Buffer.alloc(0));
    await Promise.resolve();

    expect(consumeTicket).toHaveBeenCalledWith(ticket);
    expect(openAudio).not.toHaveBeenCalled();
    if (claimed) {
      expect(hangUp).toHaveBeenCalledWith(row, TALK_END_REASON.DISCONNECTED, { closeCode: null, closedBy: 'browser' });
    } else {
      expect(hangUp).not.toHaveBeenCalled();
    }
  } finally {
    await relay.onModuleDestroy();
    socket.destroy();
  }
});
