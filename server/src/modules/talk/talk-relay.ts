import { Inject, Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { HttpAdapterHost, type AbstractHttpAdapter } from '@nestjs/core';
import type { IncomingMessage, Server as HttpServer } from 'node:http';
import type { Duplex } from 'node:stream';
import WebSocket, { WebSocketServer, type RawData } from 'ws';
import { TALK_PROVIDER, type TalkAudioChannel, type TalkProvider } from './provider/talk-provider.interface';
import {
  TALK_CLOSE_CODE,
  TALK_END_REASON,
  TALK_MAX_PAYLOAD_BYTES,
  TALK_WS_PATH,
  browserCodeForUpstreamClose,
  closeReasonFor,
  endReasonForBrowserClose,
  endReasonForUpstreamClose,
  upstreamCodeForBrowserClose,
  type TalkEndReason,
} from './talk-constants';
import { UplinkFrameGuard, isValidDownlinkFrame, rawDataToBuffer, uplinkFrameBytes } from './talk-frames';
import { isTalkWsRequest, talkTicketFromUrl, type TalkSessionRow } from './talk-ticket';
import { TalkService, type TalkClosedBy } from './talk.service';
import { errorMessage } from '../../common/errors/describe-error';

export const TALK_RELAY_OPTIONS = Symbol('TALK_RELAY_OPTIONS');

export type TalkRelayOptions = { revalidateMs: number };

type TalkCall = {
  row: TalkSessionRow;
  browser: WebSocket;
  upstream: TalkAudioChannel | null;
  guard: UplinkFrameGuard;
  timer: NodeJS.Timeout | null;
  checking: boolean;
  finished: boolean;
};

type CallOutcome = {
  browserCode: number | null;
  upstreamCode: number | null;
  reason: TalkEndReason | null;
  closeCode: number | null;
  closedBy: TalkClosedBy;
};

@Injectable()
export class TalkRelay implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(TalkRelay.name);
  private readonly wss = new WebSocketServer({ noServer: true, maxPayload: TALK_MAX_PAYLOAD_BYTES });
  private readonly calls = new Set<TalkCall>();
  private server: HttpServer | null = null;

  private readonly onUpgrade = (req: IncomingMessage, socket: Duplex, head: Buffer): void => {
    if (!isTalkWsRequest(req.url)) return;
    void this.accept(req, socket, head);
  };

  constructor(
    private readonly adapterHost: HttpAdapterHost<AbstractHttpAdapter<HttpServer>>,
    private readonly talk: TalkService,
    @Inject(TALK_PROVIDER) private readonly provider: TalkProvider,
    @Inject(TALK_RELAY_OPTIONS) private readonly options: TalkRelayOptions,
  ) {}

  onApplicationBootstrap(): void {
    const adapter = this.adapterHost.httpAdapter;
    if (!adapter) return;
    this.server = adapter.getHttpServer();
    this.server.on('upgrade', this.onUpgrade);
  }

  async onModuleDestroy(): Promise<void> {
    this.server?.off('upgrade', this.onUpgrade);
    this.server = null;
    await Promise.allSettled([...this.calls].map((call) => this.shutdown(call)));
    this.wss.close();
  }

  private async accept(req: IncomingMessage, socket: Duplex, head: Buffer): Promise<void> {
    socket.on('error', (error: Error) => this.logger.debug(`socket of ${TALK_WS_PATH}: ${error.message}`));

    const ticket = talkTicketFromUrl(req.url);
    let row: TalkSessionRow | null = null;
    if (ticket) {
      try {
        row = await this.talk.consumeTicket(ticket);
      } catch (error) {
        this.logger.error(`failed to consume audio WS ticket: ${errorMessage(error)}`);
      }
    }

    if (!socket.writable) {
      if (row) void this.talk.hangUp(row, TALK_END_REASON.DISCONNECTED, { closeCode: null, closedBy: 'browser' });
      return;
    }

    this.wss.handleUpgrade(req, socket, head, (browser) => {
      browser.on('error', (error: Error) => this.logger.warn(`audio WS error on the browser side: ${error.message}`));
      if (!row) {
        browser.close(TALK_CLOSE_CODE.TICKET, closeReasonFor(TALK_CLOSE_CODE.TICKET));
        return;
      }
      this.begin(row, browser);
    });
  }

  private begin(row: TalkSessionRow, browser: WebSocket): void {
    if (!row.VendorTalkId || row.UplinkSampleRate === null || row.FrameMs === null) {
      this.logger.error(`call ${row.Id} has incomplete data from FastAPI, dropping the call`);
      browser.close(TALK_CLOSE_CODE.VENDOR_ERROR, closeReasonFor(TALK_CLOSE_CODE.VENDOR_ERROR));
      void this.talk.hangUp(row, TALK_END_REASON.VENDOR_ERROR, {
        closeCode: TALK_CLOSE_CODE.VENDOR_ERROR,
        closedBy: 'system',
      });
      return;
    }

    const call: TalkCall = {
      row,
      browser,
      upstream: null,
      guard: new UplinkFrameGuard(uplinkFrameBytes(row.UplinkSampleRate, row.FrameMs)),
      timer: null,
      checking: false,
      finished: false,
    };
    this.calls.add(call);
    browser.on('message', (data: RawData, isBinary: boolean) => this.fromBrowser(call, data, isBinary));
    browser.on('close', (code: number) => this.onBrowserClose(call, code));
    void this.connectUpstream(call, row.VendorTalkId);
  }

  private async connectUpstream(call: TalkCall, talkId: string): Promise<void> {
    let channel: TalkAudioChannel;
    try {
      channel = await this.provider.openAudio(talkId);
    } catch (error) {
      this.logger.error(`failed to open audio channel of call ${call.row.Id}: ${errorMessage(error)}`);
      this.finish(call, {
        browserCode: TALK_CLOSE_CODE.VENDOR_ERROR,
        upstreamCode: null,
        reason: TALK_END_REASON.VENDOR_ERROR,
        closeCode: TALK_CLOSE_CODE.VENDOR_ERROR,
        closedBy: 'vendor',
      });
      return;
    }
    if (call.finished) {
      channel.close(TALK_CLOSE_CODE.GOING_AWAY, closeReasonFor(TALK_CLOSE_CODE.GOING_AWAY));
      return;
    }
    call.upstream = channel;
    channel.onMessage((frame) => this.fromUpstream(call, frame));
    channel.onClose((code) => this.onUpstreamClose(call, code));
    call.browser.send(JSON.stringify({ type: 'ready' }));
    call.timer = setInterval(() => void this.revalidate(call), this.options.revalidateMs);
    call.timer.unref();
  }

  private fromBrowser(call: TalkCall, data: RawData, isBinary: boolean): void {
    if (call.finished) return;
    const frame = rawDataToBuffer(data);
    if (!isBinary || call.guard.check(frame.length, Date.now()) !== 'ok') {
      this.finish(call, {
        browserCode: TALK_CLOSE_CODE.FRAME,
        upstreamCode: TALK_CLOSE_CODE.FRAME,
        reason: TALK_END_REASON.DISCONNECTED,
        closeCode: TALK_CLOSE_CODE.FRAME,
        closedBy: 'system',
      });
      return;
    }
    call.upstream?.send(frame);
  }

  private fromUpstream(call: TalkCall, frame: Buffer): void {
    if (call.finished || call.browser.readyState !== WebSocket.OPEN) return;
    if (!isValidDownlinkFrame(frame.length)) {
      this.logger.debug(`dropped ${frame.length}-byte downlink frame of call ${call.row.Id}`);
      return;
    }
    call.browser.send(frame, { binary: true });
  }

  private onBrowserClose(call: TalkCall, code: number): void {
    this.finish(call, {
      browserCode: null,
      upstreamCode: upstreamCodeForBrowserClose(code),
      reason: endReasonForBrowserClose(code),
      closeCode: code,
      closedBy: 'browser',
    });
  }

  private onUpstreamClose(call: TalkCall, code: number): void {
    this.finish(call, {
      browserCode: browserCodeForUpstreamClose(code),
      upstreamCode: null,
      reason: endReasonForUpstreamClose(code),
      closeCode: code,
      closedBy: 'vendor',
    });
  }

  private async revalidate(call: TalkCall): Promise<void> {
    if (call.finished || call.checking) return;
    call.checking = true;
    try {
      const verdict = await this.talk.revalidate(call.row.Id);
      if (!verdict.ok) {
        this.finish(call, {
          browserCode: verdict.closeCode,
          upstreamCode: verdict.closeCode,
          reason: null,
          closeCode: verdict.closeCode,
          closedBy: 'system',
        });
      }
    } catch (error) {
      this.logger.warn(`revalidation of call ${call.row.Id} failed: ${errorMessage(error)}`);
    } finally {
      call.checking = false;
    }
  }

  private finish(call: TalkCall, outcome: CallOutcome): void {
    if (!this.settle(call)) return;
    if (outcome.upstreamCode !== null) {
      call.upstream?.close(outcome.upstreamCode, closeReasonFor(outcome.upstreamCode));
    }
    if (outcome.browserCode !== null && call.browser.readyState === WebSocket.OPEN) {
      call.browser.close(outcome.browserCode, closeReasonFor(outcome.browserCode));
    }
    if (outcome.reason !== null) {
      void this.talk.hangUp(call.row, outcome.reason, {
        closeCode: outcome.closeCode,
        closedBy: outcome.closedBy,
      });
    }
  }

  private async shutdown(call: TalkCall): Promise<void> {
    if (!this.settle(call)) return;
    call.upstream?.close(TALK_CLOSE_CODE.GOING_AWAY, closeReasonFor(TALK_CLOSE_CODE.GOING_AWAY));
    call.browser.terminate();
    await this.talk.hangUp(call.row, TALK_END_REASON.DISCONNECTED, { closeCode: null, closedBy: 'system' });
  }

  private settle(call: TalkCall): boolean {
    if (call.finished) return false;
    call.finished = true;
    this.calls.delete(call);
    if (call.timer) clearInterval(call.timer);
    call.timer = null;
    return true;
  }
}
