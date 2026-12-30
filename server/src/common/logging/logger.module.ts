import type { IncomingMessage, ServerResponse } from 'node:http';
import type { DestinationStream } from 'pino';
import { LoggerModule as PinoLoggerModule } from 'nestjs-pino';
import type { Params } from 'nestjs-pino';
import { resolveCorrelationId } from '../context/request-context';
import { loggedPath } from './logged-path';

type LoggedRequest = IncomingMessage & { ip?: string; originalUrl?: string };

function requestLine(req: LoggedRequest, res: ServerResponse, responseTime?: number): string {
  const aborted = req.readableAborted || !res.writableEnded ? ' aborted' : '';
  return `${req.method} ${loggedPath(req.originalUrl ?? req.url)} ${res.statusCode} ${responseTime}ms${aborted}`;
}

function requestFields(req: LoggedRequest): { ip: string | undefined } {
  return { ip: req.ip ?? req.socket?.remoteAddress };
}

export function createLoggerOptions(stream?: DestinationStream): Params {
  const isProd = process.env.NODE_ENV === 'production';
  const options = {
    level: process.env.LOG_LEVEL ?? (isProd ? 'info' : 'debug'),
    genReqId: (req: { headers: Record<string, string | string[] | undefined>; id?: unknown }) => {
      const id = resolveCorrelationId(req);
      req.id = id;
      return id;
    },
    customAttributeKeys: { reqId: 'correlationId' },
    quietReqLogger: true,
    quietResLogger: true,
    customSuccessObject: (req: LoggedRequest) => requestFields(req),
    customSuccessMessage: (req: LoggedRequest, res: ServerResponse, responseTime: number) =>
      requestLine(req, res, responseTime),
    customErrorObject: (req: LoggedRequest) => requestFields(req),
    customErrorMessage: (req: LoggedRequest, res: ServerResponse, _error: Error, responseTime?: number) =>
      requestLine(req, res, responseTime),
    transport: !stream && !isProd ? { target: 'pino-pretty', options: { singleLine: true } } : undefined,
  };
  return { pinoHttp: stream ? [options, stream] : options };
}

export const AppLoggerModule = PinoLoggerModule.forRoot(createLoggerOptions());
