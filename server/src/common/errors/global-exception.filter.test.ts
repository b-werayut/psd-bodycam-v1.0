import 'reflect-metadata';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpException,
  INestApplication,
  Logger,
  MiddlewareConsumer,
  Module,
  NestModule,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { APP_FILTER, NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { IsString } from 'class-validator';
import type { Response } from 'express';
import request from 'supertest';
import { AppController } from '../../app.controller';
import { HEALTH_STUB_PROVIDERS } from '../../test/health-stubs';
import { RequestContextMiddleware } from '../context/request-context.middleware';
import { applyHttpBasics } from '../http/apply-http-basics';
import { AppException } from './app-exception';
import { GlobalExceptionFilter } from './global-exception.filter';
import { ERROR_CODE_BY_STATUS } from './error-codes';

class PlainTextBadRequest extends BadRequestException {
  override getResponse(): string {
    return 'plain text';
  }
}

class EchoDto {
  @IsString()
  name!: string;
}

@Controller('t')
class TestController {
  @Get('app')
  app(): never {
    throw new AppException(409, 'EMPLOYEE_IN_USE', 'มีข้อมูลอ้างอิงอยู่', { users: 1 });
  }
  @Get('http')
  http(): never {
    throw new HttpException('nope', 403);
  }
  @Get('boom')
  boom(): never {
    throw new Error('boom');
  }
  @Get('db-failure')
  dbFailure(): never {
    throw Object.assign(new Error('Failed query: select $1\nparams: someone@example.test'), {
      cause: Object.assign(new Error('password authentication failed for user "bwc"'), { code: '28P01' }),
    });
  }
  @Get('non-error')
  nonError(): Promise<never> {
    return Promise.reject('internal failure');
  }
  @Get('unmapped')
  unmapped(): never {
    throw new HttpException('Conflict with upstream state', 422);
  }
  @Get('sent')
  sent(@Res() res: Response): never {
    res.status(202).json({ accepted: true });
    throw new Error('post-response callback failed');
  }
  @Get('plain-bad-request')
  plainBadRequest(): never {
    throw new PlainTextBadRequest();
  }
  @Get('parser-failure')
  parserFailure(): never {
    throw Object.assign(new SyntaxError('Unexpected end of JSON input'), { type: 'entity.parse.failed' });
  }
  @Post('echo')
  echo(@Body() dto: EchoDto) {
    return dto;
  }
  @Post('raw')
  raw(@Body() _b: unknown, @Req() req: { rawBody?: Buffer }) {
    return { len: req.rawBody?.length ?? -1 };
  }
}

@Module({
  controllers: [AppController, TestController],
  providers: [{ provide: APP_FILTER, useClass: GlobalExceptionFilter }, ...HEALTH_STUB_PROVIDERS],
})
class TestModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(RequestContextMiddleware).forRoutes('*');
  }
}

let app: INestApplication;
let http: ReturnType<typeof request>;

beforeAll(async () => {
  const a = await NestFactory.create<NestExpressApplication>(TestModule, { logger: false, rawBody: true });
  applyHttpBasics(a);
  await a.init();
  app = a;
  http = request(a.getHttpServer());
});
afterAll(async () => {
  await app.close();
});

describe('GlobalExceptionFilter', () => {
  it('AppException passes through', async () => {
    const res = await http.get('/api/t/app');
    expect(res.status).toBe(409);
    expect(res.body).toEqual({
      statusCode: 409,
      code: 'EMPLOYEE_IN_USE',
      message: 'มีข้อมูลอ้างอิงอยู่',
      details: { users: 1 },
      correlationId: expect.any(String),
    });
  });

  it('validation failure -> VALIDATION_FAILED', async () => {
    const res = await http.post('/api/t/echo').send({ unknown: 1 });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION_FAILED');
    expect(res.body.details.messages).toBeInstanceOf(Array);
    expect(res.body.correlationId).toEqual(expect.any(String));
  });

  it('malformed JSON -> 400 BAD_REQUEST json', async () => {
    const res = await http.post('/api/t/echo').set('Content-Type', 'application/json').send('{bad');
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('BAD_REQUEST');
    expect(res.headers['content-type']).toMatch(/json/);
  });

  it('body over 1MB -> 413', async () => {
    const res = await http.post('/api/t/echo').send({ name: 'x'.repeat(1024 * 1024 + 10) });
    expect(res.status).toBe(413);
    expect(res.body.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('a bad request without a message list maps like any other HttpException', async () => {
    const res = await http.get('/api/t/plain-bad-request');
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ statusCode: 400, code: ERROR_CODE_BY_STATUS[400], message: 'Bad Request' });
    expect(res.body.details).toBeUndefined();
  });

  it('other HttpException maps by status', async () => {
    const res = await http.get('/api/t/http');
    expect(res.status).toBe(403);
    expect(res.body.code).toBe(ERROR_CODE_BY_STATUS[403]);
    expect(res.body.message).toBe('nope');
  });

  it('unknown route maps to NOT_FOUND', async () => {
    const res = await http.get('/api/nothing-here');
    expect(res.status).toBe(404);
    expect(res.body.code).toBe('NOT_FOUND');
  });

  it('unknown Error -> 500 without leaking', async () => {
    const res = await http.get('/api/t/boom');
    expect(res.status).toBe(500);
    expect(res.body).toEqual({
      statusCode: 500,
      code: 'INTERNAL_ERROR',
      message: 'เกิดข้อผิดพลาดภายในระบบ',
      correlationId: expect.any(String),
    });
    expect(JSON.stringify(res.body)).not.toContain('boom');
  });

  it('logs the database error behind a failed query without sending it to the client', async () => {
    const log = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    try {
      const res = await http.get('/api/t/db-failure');

      expect(res.status).toBe(500);
      expect(res.body).toMatchObject({ code: 'INTERNAL_ERROR', message: 'เกิดข้อผิดพลาดภายในระบบ' });
      expect(JSON.stringify(res.body)).not.toContain('password authentication failed');
      expect(log).toHaveBeenCalledWith(
        expect.stringContaining('caused by: [28P01] password authentication failed for user "bwc"'),
        expect.any(String),
      );
    } finally {
      log.mockRestore();
    }
  });

  it('logs a failed query without its values and without the query string of the request', async () => {
    const log = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    try {
      await http.get('/api/t/db-failure?ticket=ticket-secret');

      const written = JSON.stringify(log.mock.calls);
      expect(written).toContain('GET /api/t/db-failure: Failed query: select $1');
      expect(written).not.toContain('someone@example.test');
      expect(written).not.toContain('ticket-secret');
    } finally {
      log.mockRestore();
    }
  });

  it('does not expose a rejected non-Error value to the client', async () => {
    const res = await http.get('/api/t/non-error');
    expect(res.status).toBe(500);
    expect(res.body).toMatchObject({ code: 'INTERNAL_ERROR', message: 'เกิดข้อผิดพลาดภายในระบบ' });
    expect(JSON.stringify(res.body)).not.toContain('internal failure');
  });

  it('preserves an unmapped HTTP status with the generic error code', async () => {
    const res = await http.get('/api/t/unmapped');
    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({ code: 'ERROR', message: 'Conflict with upstream state' });
  });

  it('leaves an HTTP response already sent by the handler intact', async () => {
    const res = await http.get('/api/t/sent');
    expect(res.status).toBe(202);
    expect(res.body).toEqual({ accepted: true });
  });

  it('normalizes raw parser failures to the invalid JSON envelope', async () => {
    const res = await http.get('/api/t/parser-failure');
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: 'BAD_REQUEST', message: 'รูปแบบ JSON ไม่ถูกต้อง' });
  });

  it('rawBody is still captured', async () => {
    const res = await http.post('/api/t/raw').send({ a: 1 });
    expect(res.body.len).toBe(JSON.stringify({ a: 1 }).length);
  });
});
