import type { Logger } from '@nestjs/common';
import type { Response } from 'express';
import { mkdirSync, mkdtempSync, promises, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { requestContext } from '../../common/context/request-context';
import { resolveReadyFile, sendExportFile, type ReadyCandidate } from './export-download';

const READY = 3;
const EXPIRED = 5;

let storageDir: string;

beforeAll(() => {
  storageDir = mkdtempSync(join(tmpdir(), 'export-download-'));
  mkdirSync(join(storageDir, 'evidence', 'folder.mp4'), { recursive: true });
  writeFileSync(join(storageDir, 'evidence', 'ready.mp4'), 'twelve bytes');
  vi.stubEnv('STORAGE_LOCAL_DIR', storageDir);
});

afterAll(() => {
  vi.unstubAllEnvs();
  rmSync(storageDir, { recursive: true, force: true });
});

const candidate = (overrides: Partial<ReadyCandidate> = {}): ReadyCandidate => ({
  id: 9n,
  status: READY,
  readyStatus: READY,
  expiredStatus: EXPIRED,
  filePath: 'evidence/ready.mp4',
  fileName: 'evidence_CAM_20261125-170630.mp4',
  expiresAt: new Date(Date.now() + 60_000),
  ...overrides,
});

const quietLogger = () => ({ warn: vi.fn(), error: vi.fn() }) as unknown as Logger;

describe('resolveReadyFile', () => {
  it('returns the absolute path, name and size of a Ready file', async () => {
    const markExpired = vi.fn();

    await expect(resolveReadyFile(candidate(), markExpired, quietLogger(), 'Evidence export')).resolves.toEqual({
      absolutePath: join(storageDir, 'evidence', 'ready.mp4'),
      fileName: 'evidence_CAM_20261125-170630.mp4',
      size: 12,
    });
    expect(markExpired).not.toHaveBeenCalled();
  });

  it('an Expired row is EXPORT_EXPIRED without touching the disk or the row', async () => {
    const markExpired = vi.fn();

    await expect(
      resolveReadyFile(candidate({ status: EXPIRED }), markExpired, quietLogger(), 'Evidence export'),
    ).rejects.toMatchObject({ code: 'EXPORT_EXPIRED' });
    expect(markExpired).not.toHaveBeenCalled();
  });

  it.each(['evidence/gone.mp4', 'evidence/folder.mp4'])('a Ready row with no file at %s is marked Expired', async (filePath) => {
    const markExpired = vi.fn().mockResolvedValue(undefined);
    const logger = quietLogger();

    await expect(resolveReadyFile(candidate({ filePath }), markExpired, logger, 'Evidence export')).rejects.toMatchObject({
      code: 'EXPORT_EXPIRED',
    });
    expect(markExpired).toHaveBeenCalledOnce();
    expect(logger.warn).toHaveBeenCalledWith(`Evidence export 9 is Ready but its file is gone (${filePath}), marking it Expired`);
  });

  it.each([
    ['the disk answers with an error', 'evidence/ready.mp4', 'EIO'],
    ['the whole storage folder is away', 'not-mounted/ready.mp4', 'ENOENT'],
  ])('when %s the row stays Ready and the request can be tried again', async (_name, filePath, code) => {
    const markExpired = vi.fn();
    const logger = quietLogger();
    const stat = vi.spyOn(promises, 'stat').mockRejectedValueOnce(Object.assign(new Error(`${code}: cannot stat`), { code }));
    try {
      const failure = await resolveReadyFile(candidate({ filePath }), markExpired, logger, 'Evidence export').catch((error: unknown) => error);
      expect(failure).toMatchObject({ status: 503, code: 'SERVICE_UNAVAILABLE' });
    } finally {
      stat.mockRestore();
    }
    expect(markExpired).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalledWith(expect.stringMatching(/^Evidence export 9 stays Ready, its file cannot be read now \(.+\): .+/));
  });
});

type SendError = Error & { status?: number; statusCode?: number; headers?: Record<string, string> };

function fakeResponse(failure: SendError | undefined, options: { headersSent?: boolean; correlationHeader?: string } = {}) {
  const json = vi.fn();
  const res = {
    headersSent: options.headersSent ?? false,
    attachment: vi.fn(),
    removeHeader: vi.fn(),
    setHeader: vi.fn(),
    type: vi.fn(),
    getHeader: vi.fn(() => options.correlationHeader),
    status: vi.fn(() => ({ json })),
    sendFile: vi.fn((_path: string, _options: unknown, done: (err: SendError | undefined) => void) => done(failure)),
  };
  return { res, json, send: () => sendExportFile(res as unknown as Response, { absolutePath: '/x/a.mp4', fileName: 'a.mp4' }, 'video/mp4', quietLogger(), 'Evidence') };
}

const sendError = (fields: Partial<SendError>): SendError => Object.assign(new Error('send failed'), fields);

describe('sendExportFile', () => {
  it('a 416 keeps its Content-Range header and uses the request correlation id', async () => {
    const { res, json, send } = fakeResponse(sendError({ status: 416, headers: { 'Content-Range': 'bytes */36' } }));

    await requestContext.run({ correlationId: 'corr-from-context' }, send);

    expect(res.setHeader).toHaveBeenCalledWith('Content-Range', 'bytes */36');
    expect(res.status).toHaveBeenCalledWith(416);
    expect(json).toHaveBeenCalledWith({
      statusCode: 416,
      code: 'RANGE_NOT_SATISFIABLE',
      message: 'ช่วงข้อมูลที่ขอไม่ถูกต้อง',
      correlationId: 'corr-from-context',
    });
  });

  it('an error with only statusCode answers that status and takes the correlation id from the response header', async () => {
    const { res, json, send } = fakeResponse(sendError({ statusCode: 403 }), { correlationHeader: 'corr-from-header' });

    await send();

    expect(res.setHeader).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(403);
    expect(json).toHaveBeenCalledWith({
      statusCode: 403,
      code: 'EXPORT_NOT_FOUND',
      message: 'ไม่พบไฟล์ หรือไฟล์หมดอายุแล้ว',
      correlationId: 'corr-from-header',
    });
  });

  it('an error without a status is a 404 with an unknown correlation id', async () => {
    const { res, json, send } = fakeResponse(sendError({}));

    await send();

    for (const name of ['Content-Disposition', 'ETag', 'Last-Modified', 'Accept-Ranges', 'Content-Length']) {
      expect(res.removeHeader).toHaveBeenCalledWith(name);
    }
    expect(res.type).toHaveBeenCalledWith('application/json');
    expect(json).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 404, code: 'EXPORT_NOT_FOUND', correlationId: 'unknown' }));
  });

  it('a disk error is a 503, not a missing file', async () => {
    const { res, json, send } = fakeResponse(sendError({ status: 500, message: 'EIO: i/o error, stat' }));

    await send();

    expect(res.status).toHaveBeenCalledWith(503);
    expect(json).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 503, code: 'SERVICE_UNAVAILABLE' }));
  });

  it('leaves the response alone once headers are already sent, and after a clean send', async () => {
    const late = fakeResponse(sendError({ status: 500 }), { headersSent: true });
    const clean = fakeResponse(undefined);

    await late.send();
    await clean.send();

    expect(late.res.status).not.toHaveBeenCalled();
    expect(clean.res.status).not.toHaveBeenCalled();
    expect(clean.res.attachment).toHaveBeenCalledWith('a.mp4');
  });
});
