import 'reflect-metadata';
import { IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import { Writable } from 'node:stream';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { Controller, Get, MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { LoggerModule, PinoLogger } from 'nestjs-pino';
import request from 'supertest';
import { AppController } from '../../app.controller';
import { HEALTH_STUB_PROVIDERS } from '../../test/health-stubs';
import { RequestContextMiddleware } from '../context/request-context.middleware';
import { createLoggerOptions } from './logger.module';

const lines: string[] = [];
const sink = new Writable({
  write(chunk, _enc, cb) {
    lines.push(...chunk.toString().split('\n').filter(Boolean));
    cb();
  },
});

@Controller('t')
class LoggingController {
  constructor(private readonly logger: PinoLogger) {}

  @Get('inside')
  inside() {
    this.logger.info('handler ran');
    return { ok: true };
  }

  @Get('boom')
  boom(): never {
    throw new Error('boom');
  }
}

@Module({
  imports: [LoggerModule.forRoot(createLoggerOptions(sink))],
  controllers: [AppController, LoggingController],
  providers: HEALTH_STUB_PROVIDERS,
})
class M implements NestModule {
  configure(c: MiddlewareConsumer) {
    c.apply(RequestContextMiddleware).forRoutes('*');
  }
}

let app: Awaited<ReturnType<typeof NestFactory.create>>;
beforeAll(async () => {
  app = await NestFactory.create(M, { logger: false });
  app.setGlobalPrefix('api');
  await app.init();
});
afterAll(async () => {
  await app.close();
});

type Entry = Record<string, unknown> & { msg?: string; correlationId?: string };

const settle = () => new Promise((done) => setTimeout(done, 50));
const entries = (id: string): Entry[] =>
  lines.map((l) => JSON.parse(l) as Entry).filter((o) => o.correlationId === id);
const completion = (id: string, path: string) =>
  entries(id).find((o) => typeof o.msg === 'string' && o.msg.startsWith(`GET ${path} `));

it.each([
  ['with a valid header', 'logtest-abcdef12'],
  ['without a header', undefined],
])('writes one short completion line keyed by the X-Correlation-Id %s', async (_n, hdr) => {
  let r = request(app.getHttpServer()).get('/api/health');
  if (hdr) r = r.set('X-Correlation-Id', hdr);
  const res = await r;
  const id = res.headers['x-correlation-id'];
  if (hdr) expect(id).toBe(hdr);
  await settle();

  const entry = completion(id, '/api/health');
  expect(entry?.msg).toMatch(/^GET \/api\/health 200 \d+ms$/);
  expect(entry).toMatchObject({ correlationId: id, ip: expect.any(String) });
  expect(entry).not.toHaveProperty('req');
  expect(entry).not.toHaveProperty('res');
  expect(entry).not.toHaveProperty('err');
});

it('never writes request headers, so secrets in them stay out of the log', async () => {
  const id = 'logtest-secrets01';
  await request(app.getHttpServer())
    .get('/api/health')
    .set('X-Correlation-Id', id)
    .set('Authorization', 'Bearer access-secret')
    .set('Cookie', 'refresh=cookie-secret')
    .set('X-Api-Key', 'shared-secret-value')
    .set('X-Booking-Signature', 'sha256=deadbeef')
    .set('X-Refresh-Token', 'mobile-refresh-secret');
  await settle();

  const written = JSON.stringify(entries(id));
  expect(entries(id)).not.toHaveLength(0);
  for (const secret of ['access-secret', 'cookie-secret', 'shared-secret-value', 'deadbeef', 'mobile-refresh-secret']) {
    expect(written).not.toContain(secret);
  }
});

it('never writes the token, ticket or search text of a URL', async () => {
  const id = 'logtest-urlsecret';
  for (const url of [
    '/api/streams/token-secret/playlist.m3u8?s=sealed-secret',
    '/api/evidence-exports/download?ticket=ticket-secret',
    '/api/t/inside?search=someone%40example.test',
  ]) {
    await request(app.getHttpServer()).get(url).set('X-Correlation-Id', id);
  }
  await settle();

  expect(entries(id).filter((o) => o.msg?.startsWith('GET /api/'))).toHaveLength(3);
  const written = JSON.stringify(entries(id));
  for (const secret of ['token-secret', 'sealed-secret', 'ticket-secret', 'someone']) {
    expect(written).not.toContain(secret);
  }
});

it('tags a log written inside the request with the correlation ID only', async () => {
  const id = 'logtest-inside01';
  await request(app.getHttpServer()).get('/api/t/inside').set('X-Correlation-Id', id);
  await settle();

  const inside = entries(id).find((o) => o.msg === 'handler ran');
  expect(inside).toBeDefined();
  expect(inside).not.toHaveProperty('req');
  expect(inside).not.toHaveProperty('res');
});

it('logs a server error as one line without the placeholder error pino-http invents', async () => {
  const id = 'logtest-boom01';
  await request(app.getHttpServer()).get('/api/t/boom').set('X-Correlation-Id', id);
  await settle();

  const entry = completion(id, '/api/t/boom');
  expect(entry?.msg).toMatch(/^GET \/api\/t\/boom 500 \d+ms$/);
  expect(entry).not.toHaveProperty('err');
  expect(JSON.stringify(entry)).not.toContain('failed with status code');
});

function httpOptions() {
  const config = createLoggerOptions(sink).pinoHttp;
  if (!Array.isArray(config)) throw new Error('HTTP logger options with a stream are required');
  return config[0];
}

it('generates and reuses a correlation ID when request context has not set one', () => {
  const { genReqId } = httpOptions();
  if (!genReqId) throw new Error('HTTP logger options with request IDs are required');
  const request = new IncomingMessage(new Socket());
  request.headers['x-correlation-id'] = 'logger-fallback-1';
  const response = new ServerResponse(request);
  expect(genReqId(request, response)).toBe('logger-fallback-1');
  expect((request as IncomingMessage & { id: unknown }).id).toBe('logger-fallback-1');
});

it('marks an unfinished response as aborted and falls back to the raw URL and socket address', () => {
  const { customSuccessMessage, customSuccessObject } = httpOptions();
  if (!customSuccessMessage || !customSuccessObject) throw new Error('HTTP completion log options are required');
  const socket = new Socket();
  Object.defineProperty(socket, 'remoteAddress', { value: '10.0.0.7' });
  const request = new IncomingMessage(socket);
  request.method = 'GET';
  request.url = '/api/raw?page=2';
  const response = new ServerResponse(request);

  expect(customSuccessMessage(request, response, 12)).toBe('GET /api/raw 200 12ms aborted');
  expect(customSuccessObject(request, response, {})).toEqual({ ip: '10.0.0.7' });
});

it('honors the explicit log level in production', () => {
  vi.stubEnv('NODE_ENV', 'production');
  vi.stubEnv('LOG_LEVEL', 'warn');
  try {
    expect(createLoggerOptions().pinoHttp).toMatchObject({ level: 'warn', transport: undefined });
  } finally {
    vi.unstubAllEnvs();
  }
});

it('defaults to the info level in production and debug elsewhere when LOG_LEVEL is unset', () => {
  vi.stubEnv('LOG_LEVEL', undefined);
  try {
    vi.stubEnv('NODE_ENV', 'production');
    expect(createLoggerOptions().pinoHttp).toMatchObject({ level: 'info' });
    vi.stubEnv('NODE_ENV', 'test');
    expect(createLoggerOptions(sink).pinoHttp).toEqual([expect.objectContaining({ level: 'debug' }), sink]);
  } finally {
    vi.unstubAllEnvs();
  }
});
