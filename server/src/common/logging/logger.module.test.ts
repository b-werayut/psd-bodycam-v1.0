import 'reflect-metadata';
import { IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import { Writable } from 'node:stream';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { LoggerModule } from 'nestjs-pino';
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

@Module({
  imports: [LoggerModule.forRoot(createLoggerOptions(sink))],
  controllers: [AppController],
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

const logged = (id: string) =>
  lines.map((l) => JSON.parse(l)).find((o) => o.req?.url === '/api/health' && o.req?.id === id);

it.each([
  ['with a valid header', 'logtest-abcdef12'],
  ['without a header', undefined],
])('log reqId equals X-Correlation-Id %s', async (_n, hdr) => {
  let r = request(app.getHttpServer()).get('/api/health').set('Authorization', 'Bearer secret').set('Cookie', 'a=b');
  if (hdr) r = r.set('X-Correlation-Id', hdr);
  const res = await r;
  const id = res.headers['x-correlation-id'];
  if (hdr) expect(id).toBe(hdr);
  await new Promise((r2) => setTimeout(r2, 50));
  const entry = logged(id);
  expect(entry).toBeDefined();
  expect(entry.correlationId).toBe(id);
  expect(entry.req.headers.authorization).toBe('[Redacted]');
  expect(entry.req.headers.cookie).toBe('[Redacted]');
});

it('redacts the Booking inbound secrets (x-api-key, x-booking-signature) and keeps x-booking-timestamp', async () => {
  const id = 'logtest-booking01';
  await request(app.getHttpServer())
    .get('/api/health')
    .set('X-Correlation-Id', id)
    .set('X-Api-Key', 'shared-secret-value')
    .set('X-Booking-Signature', 'sha256=deadbeef')
    .set('X-Booking-Timestamp', '1764000000');
  await new Promise((r2) => setTimeout(r2, 50));
  const entry = logged(id);
  expect(entry).toBeDefined();
  expect(entry.req.headers['x-api-key']).toBe('[Redacted]');
  expect(entry.req.headers['x-booking-signature']).toBe('[Redacted]');
  expect(entry.req.headers['x-booking-timestamp']).toBe('1764000000');
  expect(JSON.stringify(entry)).not.toContain('shared-secret-value');
  expect(JSON.stringify(entry)).not.toContain('deadbeef');
});

it('redacts the mobile refresh token header', async () => {
  const id = 'logtest-refresh01';
  await request(app.getHttpServer())
    .get('/api/health')
    .set('X-Correlation-Id', id)
    .set('X-Refresh-Token', 'mobile-refresh-secret');
  await new Promise((r2) => setTimeout(r2, 50));
  const entry = logged(id);
  expect(entry).toBeDefined();
  expect(entry.req.headers['x-refresh-token']).toBe('[Redacted]');
  expect(JSON.stringify(entry)).not.toContain('mobile-refresh-secret');
});

it('generates and reuses a correlation ID when request context has not set one', () => {
  const config = createLoggerOptions(sink).pinoHttp;
  if (!Array.isArray(config) || typeof config[0] !== 'object' || !config[0].genReqId) {
    throw new Error('HTTP logger options with request IDs are required');
  }
  const request = new IncomingMessage(new Socket());
  request.headers['x-correlation-id'] = 'logger-fallback-1';
  const response = new ServerResponse(request);
  expect(config[0].genReqId(request, response)).toBe('logger-fallback-1');
  expect((request as IncomingMessage & { id: unknown }).id).toBe('logger-fallback-1');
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
