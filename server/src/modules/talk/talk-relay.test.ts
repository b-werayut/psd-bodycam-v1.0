import { EventEmitter } from 'node:events';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { PassThrough } from 'node:stream';
import { HttpAdapterHost } from '@nestjs/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import type { TalkAudioChannel, TalkProvider } from './provider/talk-provider.interface';
import { TALK_CLOSE_CODE, TALK_END_REASON, TALK_WS_PATH } from './talk-constants';
import { TalkRelay } from './talk-relay';
import type { TalkService, TalkVerdict } from './talk.service';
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

const FRAME = Buffer.alloc(640, 7);
const READY = JSON.stringify({ type: 'ready' });

class FakeChannel implements TalkAudioChannel {
  readonly sent: Buffer[] = [];
  readonly closes: number[] = [];
  private readonly messageListeners: Array<(frame: Buffer) => void> = [];
  private readonly closeListeners: Array<(code: number, reason: string) => void> = [];

  send(frame: Buffer): void {
    this.sent.push(frame);
  }

  close(code: number, reason: string): void {
    this.closes.push(code);
    for (const listener of this.closeListeners) listener(code, reason);
  }

  onMessage(listener: (frame: Buffer) => void): void {
    this.messageListeners.push(listener);
  }

  onClose(listener: (code: number, reason: string) => void): void {
    this.closeListeners.push(listener);
  }

  deliver(frame: Buffer): void {
    for (const listener of this.messageListeners) listener(frame);
  }
}

type Browser = { ws: WebSocket; texts: string[]; frames: Buffer[]; closed: Promise<number> };

const servers: Server[] = [];
const relays: TalkRelay[] = [];
const browsers: WebSocket[] = [];

afterEach(async () => {
  for (const ws of browsers.splice(0)) ws.terminate();
  for (const relay of relays.splice(0)) await relay.onModuleDestroy();
  for (const server of servers.splice(0)) await new Promise((resolve) => server.close(resolve));
});

async function startRelay(options: { channel: FakeChannel; revalidate?: () => Promise<TalkVerdict>; revalidateMs?: number }) {
  const server = createServer();
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const adapter = new HttpAdapterHost();
  adapter.httpAdapter = { getHttpServer: () => server } as unknown as HttpAdapterHost['httpAdapter'];
  let calls = 0;
  const consumeTicket = vi.fn<TalkService['consumeTicket']>().mockImplementation(async () => {
    calls += 1;
    return { Id: BigInt(calls), VendorTalkId: `talk-${calls}`, UplinkSampleRate: 8000, FrameMs: 40 } as TalkSessionRow;
  });
  const hangUp = vi.fn<TalkService['hangUp']>().mockResolvedValue(undefined);
  const revalidate = vi.fn<TalkService['revalidate']>().mockImplementation(options.revalidate ?? (async () => ({ ok: true })));
  const talk = { consumeTicket, hangUp, revalidate } as unknown as TalkService;
  const provider = { openAudio: vi.fn<TalkProvider['openAudio']>().mockResolvedValue(options.channel) } as unknown as TalkProvider;
  const relay = new TalkRelay(adapter, talk, provider, { revalidateMs: options.revalidateMs ?? 60_000 });
  relays.push(relay);
  relay.onApplicationBootstrap();
  const port = (server.address() as AddressInfo).port;
  const connect = async (): Promise<Browser> => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}${TALK_WS_PATH}?ticket=${'a'.repeat(43)}`);
    browsers.push(ws);
    const texts: string[] = [];
    const frames: Buffer[] = [];
    ws.on('message', (data, isBinary) => (isBinary ? frames.push(Buffer.from(data as Buffer)) : texts.push(data.toString())));
    ws.on('error', () => undefined);
    const closed = new Promise<number>((resolve) => ws.on('close', (code) => resolve(code)));
    await vi.waitFor(() => expect(texts).toContain(READY));
    return { ws, texts, frames, closed };
  };
  return { relay, connect, hangUp, revalidate };
}

describe('TalkRelay after a call has finished', () => {
  it('ignores audio still arriving from either side once the call is over', async () => {
    const channel = new FakeChannel();
    const { connect, hangUp } = await startRelay({ channel });
    const browser = await connect();
    channel.deliver(FRAME);
    await vi.waitFor(() => expect(browser.frames).toHaveLength(1));

    browser.ws.send('not audio');
    browser.ws.send(FRAME);
    expect(await browser.closed).toBe(TALK_CLOSE_CODE.FRAME);
    channel.deliver(FRAME);

    expect(channel.sent).toEqual([]);
    expect(browser.frames).toEqual([FRAME]);
    expect(hangUp).toHaveBeenCalledOnce();
    expect(hangUp).toHaveBeenCalledWith(expect.objectContaining({ Id: 1n }), TALK_END_REASON.DISCONNECTED, {
      closeCode: TALK_CLOSE_CODE.FRAME,
      closedBy: 'system',
    });
  });

  it('does not start a second permission check while one is still running', async () => {
    const channel = new FakeChannel();
    let release: (verdict: TalkVerdict) => void = () => undefined;
    const pending = new Promise<TalkVerdict>((resolve) => {
      release = resolve;
    });
    const { connect, revalidate } = await startRelay({ channel, revalidate: () => pending, revalidateMs: 10 });
    await connect();

    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(revalidate).toHaveBeenCalledOnce();

    release({ ok: true });
    await vi.waitFor(() => expect(revalidate.mock.calls.length).toBeGreaterThan(1));
  });

  it('shutdown hangs up every open call once, even when closing one call also ends another', async () => {
    const shared = new FakeChannel();
    const { relay, connect, hangUp } = await startRelay({ channel: shared });
    await connect();
    await connect();

    await relay.onModuleDestroy();

    expect(hangUp).toHaveBeenCalledTimes(2);
    expect(hangUp).toHaveBeenCalledWith(expect.objectContaining({ Id: 1n }), TALK_END_REASON.DISCONNECTED, {
      closeCode: null,
      closedBy: 'system',
    });
    expect(hangUp).toHaveBeenCalledWith(expect.objectContaining({ Id: 2n }), TALK_END_REASON.VENDOR_ERROR, {
      closeCode: TALK_CLOSE_CODE.GOING_AWAY,
      closedBy: 'vendor',
    });
    expect(shared.closes).toEqual([TALK_CLOSE_CODE.GOING_AWAY]);
  });
});
