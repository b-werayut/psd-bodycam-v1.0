import { Logger } from '@nestjs/common';
import WebSocket, { type RawData } from 'ws';
import { dssAuthorizationHeader, dssRequest } from '../../../common/dss/dss-auth';
import type { DssConfig, DssHttpConfig } from '../../../common/dss/dss-config';
import { isRecord } from '../../../common/validation/record';
import { textOf } from '../../../common/validation/text';
import {
  TALK_MESSAGE,
  TALK_START_TIMEOUT_MS,
  TALK_VENDOR_CODE,
  talkBusyMessage,
} from '../talk-constants';
import { rawDataToBuffer } from '../talk-frames';
import {
  TalkProviderError,
  type TalkAudioChannel,
  type TalkProvider,
  type TalkStartInput,
  type TalkStartResult,
} from './talk-provider.interface';
import { errorMessage } from '../../../common/errors/describe-error';
import { parseJson } from '../../../common/validation/json';

const DSS_SUCCESS_CODE = 1000;
const DESC_MAX = 200;

type FastApiReply = { code: number; desc: string | null; data: unknown };

function parseReply(text: string): FastApiReply | null {
  const body = parseJson(text);
  if (!isRecord(body) || typeof body.code !== 'number') return null;
  return { code: body.code, desc: textOf(body.desc)?.slice(0, DESC_MAX) ?? null, data: body.data };
}

const replyDetail = ({ code, desc }: Pick<FastApiReply, 'code' | 'desc'>) => `code=${code}${desc === null ? '' : `: ${desc}`}`;

export class DssTalkProvider implements TalkProvider {
  private readonly logger = new Logger(DssTalkProvider.name);

  private readonly config: Pick<DssHttpConfig, 'baseUrl' | 'apiKey' | 'timeoutMs'>;

  constructor({ baseUrl, apiKey, timeoutMs }: Pick<DssConfig, 'baseUrl' | 'apiKey' | 'timeoutMs'>) {
    if (!baseUrl || !apiKey) throw new Error('DssTalkProvider needs DSS_BASE_URL and DSS_API_KEY');
    this.config = { baseUrl, apiKey, timeoutMs };
  }

  private get baseUrl(): string {
    return this.config.baseUrl.replace(/\/+$/, '');
  }

  async start(input: TalkStartInput): Promise<TalkStartResult> {
    const body = await this.post(
      'start',
      { deviceCode: input.vendorDeviceId, maxSeconds: input.maxSeconds },
      TALK_START_TIMEOUT_MS,
    );
    if (body.code !== DSS_SUCCESS_CODE) throw talkStartError(body);
    return parseTalkStartData(body.data);
  }

  async stop(talkId: string): Promise<void> {
    const body = await this.post('stop', { talkId });
    if (body.code !== DSS_SUCCESS_CODE) {
      throw new TalkProviderError(
        TALK_MESSAGE.SYSTEM_ERROR,
        body.code,
        `FastAPI rejected stop (${replyDetail(body)})`,
      );
    }
  }

  async openAudio(talkId: string): Promise<TalkAudioChannel> {
    const url = `${this.baseUrl.replace(/^http/i, 'ws')}/api/v1/talk/${encodeURIComponent(talkId)}/audio`;
    const socket = new WebSocket(url, {
      headers: { Authorization: await dssAuthorizationHeader(this.config.apiKey) },
      handshakeTimeout: this.config.timeoutMs,
    });
    socket.on('error', (error: Error) =>
      this.logger.warn(`audio WS to FastAPI error: ${error.message}`),
    );
    try {
      await waitForOpen(socket);
    } catch (error) {
      socket.terminate();
      throw new TalkProviderError(
        TALK_MESSAGE.SYSTEM_ERROR,
        null,
        `audio WS to FastAPI failed to connect: ${errorMessage(error)}`,
      );
    }
    return new WsTalkAudioChannel(socket);
  }

  private async post(
    action: 'start' | 'stop',
    payload: Record<string, unknown>,
    timeoutMs: number = this.config.timeoutMs,
  ): Promise<FastApiReply> {
    const url = `${this.baseUrl}/api/v1/talk/${action}`;
    let res: { status: number; text: string };
    try {
      res = await dssRequest(
        url,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json;charset=UTF-8',
            Authorization: await dssAuthorizationHeader(this.config.apiKey),
          },
          body: JSON.stringify(payload),
        },
        timeoutMs,
      );
    } catch (error) {
      throw new TalkProviderError(TALK_MESSAGE.SYSTEM_ERROR, null, errorMessage(error));
    }
    const reply = parseReply(res.text);
    if (reply) return reply;
    throw new TalkProviderError(
      TALK_MESSAGE.SYSTEM_ERROR,
      null,
      `FastAPI replied ${res.status} with a body that is not in the {code, desc} format`,
    );
  }
}

class WsTalkAudioChannel implements TalkAudioChannel {
  constructor(private readonly socket: WebSocket) {}

  send(frame: Buffer): void {
    if (this.socket.readyState === WebSocket.OPEN) this.socket.send(frame, { binary: true });
  }

  close(code: number, reason: string): void {
    if (this.socket.readyState === WebSocket.OPEN) this.socket.close(code, reason);
  }

  onMessage(listener: (frame: Buffer) => void): void {
    this.socket.on('message', (data: RawData, isBinary: boolean) => {
      if (isBinary) listener(rawDataToBuffer(data));
    });
  }

  onClose(listener: (code: number, reason: string) => void): void {
    this.socket.on('close', (code: number, reason: Buffer) => listener(code, reason.toString('utf8')));
  }
}

function waitForOpen(socket: WebSocket): Promise<void> {
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      socket.off('open', onOpen);
      socket.off('error', onError);
      socket.off('close', onClose);
    };
    const onOpen = () => {
      cleanup();
      resolve();
    };
    const onError = (error: Error) => {
      cleanup();
      reject(error);
    };
    const onClose = (code: number) => {
      cleanup();
      reject(new Error(`closed before connecting (code ${code})`));
    };
    socket.on('open', onOpen);
    socket.on('error', onError);
    socket.on('close', onClose);
  });
}

export function talkStartError(body: Pick<FastApiReply, 'code' | 'desc'>): TalkProviderError {
  const detail = `FastAPI rejected start (${replyDetail(body)})`;
  switch (body.code) {
    case TALK_VENDOR_CODE.DEVICE_REJECTED:
      return new TalkProviderError(
        TALK_MESSAGE.DEVICE_NOT_READY,
        body.code,
        detail,
      );
    case TALK_VENDOR_CODE.RTSP_FAILED:
      return new TalkProviderError(TALK_MESSAGE.RTSP_FAILED, body.code, detail);
    case TALK_VENDOR_CODE.CODEC_UNSUPPORTED:
      return new TalkProviderError(TALK_MESSAGE.CODEC_UNSUPPORTED, body.code, detail);
    case TALK_VENDOR_CODE.BUSY:
      return new TalkProviderError(talkBusyMessage(null), body.code, detail);
    default:
      return new TalkProviderError(TALK_MESSAGE.SYSTEM_ERROR, body.code, detail);
  }
}

export function parseTalkStartData(data: unknown): TalkStartResult {
  const raw = isRecord(data) ? data : {};
  const talkId = typeof raw.talkId === 'string' ? raw.talkId.trim() : '';
  const uplinkSampleRate = Number(raw.uplinkSampleRate);
  const downlinkSampleRate = Number(raw.downlinkSampleRate);
  const frameMs = Number(raw.frameMs);
  const positive = (n: number) => Number.isInteger(n) && n > 0;
  const valid =
    talkId.length > 0 &&
    talkId.length <= 64 &&
    positive(uplinkSampleRate) &&
    positive(downlinkSampleRate) &&
    positive(frameMs) &&
    Number.isInteger((uplinkSampleRate * frameMs) / 1000);
  if (!valid) {
    throw new TalkProviderError(
      TALK_MESSAGE.SYSTEM_ERROR,
      null,
      'FastAPI start response data is incomplete',
    );
  }
  return { talkId, uplinkSampleRate, downlinkSampleRate, frameMs };
}
