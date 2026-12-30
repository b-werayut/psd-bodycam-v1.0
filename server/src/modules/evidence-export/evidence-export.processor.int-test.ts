import { Logger } from '@nestjs/common';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { hashPassword } from '../../common/auth/password';
import { SettingsService } from '../../common/settings/settings.service';
import { DRIZZLE } from '../../db/db.constants';
import type { DrizzleDB } from '../../db/db.types';
import { bootHttpContext, createTestUsers, dropTestUsers, type HttpContext } from '../../test/int-helpers';
import { LiveStreamProvider } from '../streaming/live-stream.provider';
import { RecordingProvider } from '../streaming/recording-provider';
import { evidenceExportEnv } from './evidence-export-env';
import { EvidenceExportProcessor } from './evidence-export.processor';
import { ExportFailure } from './evidence-export-failure';
import { remuxToMp4, type MediaDeps } from './evidence-media';

const PREFIX = 't_evp_';
const CODE = 'TEST-EVP-CAM';
const HOST = 'dss.local';
const PLAYLIST_URL = `http://${HOST}/proxy/evp/stream.m3u8`;

let ctx: HttpContext;
let db: DrizzleDB;
let storageDir: string;
let workDir: string;
let userId: bigint;
let deviceId: bigint;
let segmentBytes: Buffer[];
let realFfmpeg = false;

function probeFfmpeg(): boolean {
  const probe = spawnSync(evidenceExportEnv().ffmpegPath, ['-version'], { stdio: 'ignore', windowsHide: true });
  return probe.status === 0;
}

function makeSegments(dir: string): Buffer[] {
  const result = spawnSync(
    evidenceExportEnv().ffmpegPath,
    [
      '-hide_banner', '-loglevel', 'error',
      '-f', 'lavfi', '-i', 'testsrc=duration=2:size=64x64:rate=5',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-g', '5',
      '-force_key_frames', 'expr:gte(t,n_forced*1)',
      '-f', 'segment', '-segment_time', '1', '-segment_format', 'mpegts',
      join(dir, 'seg%d.ts'),
    ],
    { windowsHide: true },
  );
  if (result.status !== 0) throw new Error(`ffmpeg could not generate test segments: ${String(result.stderr)}`);
  return [readFileSync(join(dir, 'seg0.ts')), readFileSync(join(dir, 'seg1.ts'))];
}

const PLAYLIST = [
  '#EXTM3U', '#EXT-X-TARGETDURATION:1', '#EXT-X-MEDIA-SEQUENCE:0',
  '#EXTINF:1,', 'seg0.ts', '#EXTINF:1,', 'seg1.ts', '#EXT-X-ENDLIST',
].join('\n');

function fakeMediaDeps(): MediaDeps {
  return {
    fetchText: () => Promise.resolve({ body: PLAYLIST, contentType: 'application/vnd.apple.mpegurl' }),
    fetchBytes: (url) => Promise.resolve(segmentBytes[url.endsWith('seg0.ts') ? 0 : 1]),
    sleep: () => Promise.resolve(),
    now: () => 0,
    assertAllowed: (url) => {
      new LiveStreamProvider().assertAllowed(url);
    },
  };
}

const fakeRemux: typeof remuxToMp4 = async (input) => {
  const parts: Buffer[] = [];
  for (const seg of input.media.segments) parts.push(await input.deps.fetchBytes(seg.url, input.signal));
  writeFileSync(input.outFile, Buffer.concat([Buffer.from('....ftyp'), ...parts]));
  await input.onProgress(input.media.segments.length, input.media.segments.length);
};

const requestPlayback = vi.fn();
const makeProcessor = (): EvidenceExportProcessor => {
  const processor = new EvidenceExportProcessor(
    db,
    { requestPlayback } as unknown as RecordingProvider,
    new LiveStreamProvider(),
    ctx.app.get(SettingsService),
  );
  processor.mediaDeps = fakeMediaDeps();
  if (!realFfmpeg) processor.remux = fakeRemux;
  return processor;
};

const startAt = new Date('2026-11-20T03:00:00.000Z');
const insertExport = async (overrides: { start?: Date; status?: number; seconds?: number } = {}): Promise<bigint> => {
  const start = overrides.start ?? startAt;
  const [row] = await ctx.sql`
    insert into "EvidenceExports" ("DeviceId", "StartAt", "EndAt", "Status", "RequestedBy")
    values (${deviceId}, ${start}, ${new Date(start.getTime() + (overrides.seconds ?? 2) * 1000)}, ${overrides.status ?? 1}, ${userId})
    returning "Id"`;
  return row.Id as bigint;
};
const rowOf = async (id: bigint) => (await ctx.sql`select * from "EvidenceExports" where "Id" = ${id}`)[0];
const evidenceFiles = () => (existsSync(join(storageDir, 'evidence')) ? readdirSync(join(storageDir, 'evidence')) : []);
const setSetting = async (key: string, value: string) => {
  await ctx.sql`update "Settings" set "SettingValue" = ${value} where "SettingKey" = ${key}`;
  ctx.app.get(SettingsService).invalidate(key);
};

beforeAll(async () => {
  realFfmpeg = probeFfmpeg();
  storageDir = mkdtempSync(join(tmpdir(), 'evp-storage-'));
  workDir = mkdtempSync(join(tmpdir(), 'evp-seg-'));
  vi.stubEnv('STORAGE_LOCAL_DIR', storageDir);
  vi.stubEnv('STREAM_ALLOWED_HOSTS', HOST);
  segmentBytes = realFfmpeg ? makeSegments(workDir) : [Buffer.from('segment-0'), Buffer.from('segment-1')];
  ctx = await bootHttpContext();
  db = ctx.app.get<DrizzleDB>(DRIZZLE);
  await ctx.sql`delete from "EvidenceExports" where "DeviceId" in (select "Id" from "Devices" where "DeviceCode" = ${CODE})`;
  await ctx.sql`delete from "Devices" where "DeviceCode" = ${CODE}`;
  const ids = await createTestUsers(ctx.sql, [{ username: `${PREFIX}op`, role: 'OPERATOR' }], await hashPassword('Test@12345'));
  userId = ids.get(`${PREFIX}op`)!;
  const [device] = await ctx.sql`
    insert into "Devices" ("DeviceCode", "VendorDeviceId", "Name", "Kind") values (${CODE}, 'vendor-test-evp', 'Test export camera', 1)
    returning "Id"`;
  deviceId = device.Id as bigint;
});

beforeEach(async () => {
  requestPlayback.mockReset();
  requestPlayback.mockResolvedValue({ vendorUrl: PLAYLIST_URL, vendorSessionId: 'sess' });
  await ctx.sql`delete from "EvidenceExports" where "DeviceId" = ${deviceId}`;
  await ctx.sql`update "Devices" set "StreamingEnabled" = true, "Status" = 1, "IsDeleted" = false where "Id" = ${deviceId}`;
  await setSetting('streaming.enabled', 'true');
  rmSync(join(storageDir, 'evidence'), { recursive: true, force: true });
  vi.stubEnv('EVIDENCE_EXPORT_TIMEOUT_MINUTES', '180');
});

afterAll(async () => {
  if (ctx) {
    await ctx.sql`delete from "EvidenceExports" where "DeviceId" = ${deviceId}`;
    await ctx.sql`delete from "Devices" where "DeviceCode" = ${CODE}`;
    await dropTestUsers(ctx.sql, [`${PREFIX}%`]);
    await ctx.close();
  }
  vi.unstubAllEnvs();
  rmSync(storageDir, { recursive: true, force: true });
  rmSync(workDir, { recursive: true, force: true });
});

describe('EvidenceExportProcessor.process', () => {
  it('keeps a video shorter than the range, with its real length, and says so in the log', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    try {
      const short = await insertExport({ seconds: 600 });
      const full = await insertExport({ start: new Date(startAt.getTime() + 3_600_000) });
      await makeProcessor().process(short);
      await makeProcessor().process(full);
      expect(await rowOf(short)).toMatchObject({ Status: 3, MediaSeconds: 2 });
      expect(warn.mock.calls).toEqual([[`Evidence export ${short} is shorter than requested: 2 of 600 seconds`]]);
    } finally {
      warn.mockRestore();
    }
  });

  it('Queued -> Ready: file under evidence/, checksum of the file, Progress 100, no .part', async () => {
    const id = await insertExport();

    await makeProcessor().process(id);

    const row = await rowOf(id);
    expect(row.Status).toBe(3);
    expect(row.Progress).toBe(100);
    expect(row.ErrorMessage).toBeNull();
    expect(row.FileName).toBe('evidence_TEST-EVP-CAM_20261120-100000.mp4');
    const diskName = `evidence_TEST-EVP-CAM_20261120-100000_${id}.mp4`;
    expect(row.FilePath).toBe(`evidence/${diskName}`);
    const absolute = join(storageDir, row.FilePath as string);
    expect(existsSync(absolute)).toBe(true);
    const bytes = readFileSync(absolute);
    expect(row.Checksum).toBe(createHash('sha256').update(bytes).digest('hex'));
    expect(row.FileSizeBytes).toBe(BigInt(bytes.length));
    expect(row.MediaSeconds).toBe(2);
    expect(bytes.subarray(4, 8).toString('latin1')).toBe('ftyp');
    expect(evidenceFiles()).toEqual([diskName]);
    expect(row.CompletedAt).toBeInstanceOf(Date);
    expect((row.ExpiresAt as Date).getTime() - (row.CompletedAt as Date).getTime()).toBe(24 * 3_600_000);
    expect(row.StartedAt).toBeInstanceOf(Date);
    expect(requestPlayback).toHaveBeenCalledTimes(1);
    expect(requestPlayback.mock.calls[0][0]).toBe('vendor-test-evp');
    expect(requestPlayback.mock.calls[0][1]).toEqual(startAt);
  });

  it('discards its file if another process has already failed the export during remux', async () => {
    const id = await insertExport();
    const processor = makeProcessor();
    processor.remux = async (input) => {
      await fakeRemux(input);
      await ctx.sql`update "EvidenceExports" set "Status" = 4, "ErrorMessage" = 'Stopped externally' where "Id" = ${id}`;
    };

    await processor.process(id);

    expect(await rowOf(id)).toMatchObject({ Status: 4, FilePath: null, ErrorMessage: 'Stopped externally' });
    expect(evidenceFiles()).toEqual([]);
  });

  it('a second export with the same start keeps both files (export id is always in the name on disk)', async () => {
    const first = await insertExport();
    const second = await insertExport();
    const processor = makeProcessor();

    await processor.process(first);
    await processor.process(second);

    const a = await rowOf(first);
    const b = await rowOf(second);
    expect(a.FileName).toBe(b.FileName);
    expect(a.FilePath).not.toBe(b.FilePath);
    expect(a.FilePath).toContain(`_${first}.mp4`);
    expect(b.FilePath).toContain(`_${second}.mp4`);
    expect(evidenceFiles().sort()).toEqual([basename(a.FilePath as string), basename(b.FilePath as string)].sort());
  });

  it("'no-recordings' -> Failed with the Thai reason, no file", async () => {
    requestPlayback.mockResolvedValue('no-recordings');
    const id = await insertExport();

    await makeProcessor().process(id);

    const row = await rowOf(id);
    expect(row.Status).toBe(4);
    expect(row.ErrorMessage).toBe('ไม่พบไฟล์บันทึกในช่วงเวลานี้');
    expect(row.FilePath).toBeNull();
    expect(evidenceFiles()).toEqual([]);
  });

  it('vendor failure -> Failed with a generic Thai message (no vendor text)', async () => {
    requestPlayback.mockRejectedValue(new Error('DSS playback request returned HTTP 502 http://dss.local/?token=secret'));
    const id = await insertExport();

    await makeProcessor().process(id);

    const row = await rowOf(id);
    expect(row.Status).toBe(4);
    expect(row.ErrorMessage).not.toContain('secret');
    expect(row.ErrorMessage).not.toContain('DSS');
    expect(row.ErrorMessage).toMatch(/[฀-๿]/);
  });

  it('device deleted while queued -> Failed, the vendor is never asked', async () => {
    const id = await insertExport();
    await ctx.sql`update "Devices" set "IsDeleted" = true where "Id" = ${deviceId}`;

    await makeProcessor().process(id);

    const row = await rowOf(id);
    expect(row.Status).toBe(4);
    expect(row.ErrorMessage).toBe('อุปกรณ์ถูกลบจากระบบแล้ว');
    expect(requestPlayback).not.toHaveBeenCalled();
  });

  it('StreamingEnabled turned off while queued -> Failed', async () => {
    const id = await insertExport();
    await ctx.sql`update "Devices" set "StreamingEnabled" = false where "Id" = ${deviceId}`;

    await makeProcessor().process(id);

    const row = await rowOf(id);
    expect(row.Status).toBe(4);
    expect(row.ErrorMessage).toBe('ผู้ดูแลปิดการดูภาพของกล้องตัวนี้แล้ว');
    expect(requestPlayback).not.toHaveBeenCalled();
  });

  it('streaming.enabled = false at run time -> Failed', async () => {
    const id = await insertExport();
    await setSetting('streaming.enabled', 'false');

    await makeProcessor().process(id);

    const row = await rowOf(id);
    expect(row.Status).toBe(4);
    expect(row.ErrorMessage).toBe('ระบบปิดการดูวิดีโอไว้');
    expect(requestPlayback).not.toHaveBeenCalled();
  });

  it('a retired camera continues (its recordings stay exportable)', async () => {
    const id = await insertExport();
    await ctx.sql`update "Devices" set "Status" = 4 where "Id" = ${deviceId}`;

    await makeProcessor().process(id);

    expect((await rowOf(id)).Status).toBe(3);
  });

  it('after abortActive() (shutdown) a dequeued job does not start: the row stays Queued', async () => {
    const id = await insertExport();
    const processor = makeProcessor();

    processor.abortActive();
    await processor.process(id);

    const row = await rowOf(id);
    expect(row.Status).toBe(1);
    expect(row.StartedAt).toBeNull();
    expect(requestPlayback).not.toHaveBeenCalled();
  });

  it('a shutdown while the row is being claimed fails it with the shutdown message, the vendor is never asked', async () => {
    const id = await insertExport();
    const processor = makeProcessor();

    const running = processor.process(id);
    processor.abortActive();
    await running;

    const row = await rowOf(id);
    expect(row.Status).toBe(4);
    expect(row.ErrorMessage).toBe('ระบบหยุดทำงานระหว่างแปลงไฟล์ ให้สั่งใหม่');
    expect(requestPlayback).not.toHaveBeenCalled();
    expect(evidenceFiles()).toEqual([]);
  });

  it('a row that is not Queued is skipped untouched', async () => {
    const processing = await insertExport({ status: 2 });
    const ready = await insertExport({ start: new Date(startAt.getTime() + 60_000), status: 3 });
    const processor = makeProcessor();

    await processor.process(processing);
    await processor.process(ready);
    await processor.process(999_999_999n);

    expect((await rowOf(processing)).Status).toBe(2);
    expect((await rowOf(ready)).Status).toBe(3);
    expect(requestPlayback).not.toHaveBeenCalled();
  });

  it('runs past EVIDENCE_EXPORT_TIMEOUT_MINUTES -> Failed and leaves no files', async () => {
    vi.stubEnv('EVIDENCE_EXPORT_TIMEOUT_MINUTES', '0.0005');
    const id = await insertExport();
    const processor = makeProcessor();
    processor.mediaDeps = {
      ...fakeMediaDeps(),
      fetchText: (_url, signal) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason), { once: true });
        }),
    };

    await processor.process(id);

    const row = await rowOf(id);
    expect(row.Status).toBe(4);
    expect(row.ErrorMessage).toContain('นานเกิน');
    expect(evidenceFiles()).toEqual([]);
  });

  it('a playlist URL outside the allowed host fails the export', async () => {
    requestPlayback.mockResolvedValue({ vendorUrl: 'http://evil.example/stream.m3u8', vendorSessionId: 's' });
    const id = await insertExport();

    await makeProcessor().process(id);

    expect((await rowOf(id)).Status).toBe(4);
  });

  it('ErrorMessage is the short Thai summary: no ffmpeg stderr, temp path, exit code or FFMPEG_PATH text', async () => {
    const id = await insertExport();
    const processor = makeProcessor();
    processor.remux = () =>
      Promise.reject(
        new ExportFailure('แปลงไฟล์ไม่สำเร็จ', 'ffmpeg exit 1: C:\\Users\\x\\Temp\\out.mp4 Invalid data found; FFMPEG_PATH=C:\\ffmpeg'),
      );

    await processor.process(id);

    const row = await rowOf(id);
    expect(row.Status).toBe(4);
    expect(row.ErrorMessage).toBe('แปลงไฟล์ไม่สำเร็จ');
    expect(row.ErrorMessage).not.toMatch(/ffmpeg|Temp|exit|Invalid|FFMPEG/i);
  });

  it('writes progress at most every 2 s, but always for the last segment', async () => {
    const id = await insertExport();
    const processor = makeProcessor();
    const seen: number[] = [];
    processor.remux = async (input) => {
      writeFileSync(input.outFile, '....ftyp');
      for (const [done, total] of [[1, 4], [1, 4], [2, 4], [4, 4]]) {
        await input.onProgress(done, total);
        seen.push((await rowOf(id)).Progress as number);
      }
    };

    await processor.process(id);

    expect(seen).toEqual([23, 23, 23, 95]);
    expect((await rowOf(id)).Status).toBe(3);
  });

  it('a failure that is not an Error is logged by a generic name and fails the row with the generic message', async () => {
    const id = await insertExport();
    const processor = makeProcessor();
    const log = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    processor.remux = vi.fn<typeof remuxToMp4>().mockRejectedValue('ffmpeg vanished');
    try {
      await processor.process(id);
      expect(log).toHaveBeenCalledWith(`Evidence export ${id} failed at 'remux' (error)`);
    } finally {
      log.mockRestore();
    }

    expect(await rowOf(id)).toMatchObject({ Status: 4, ErrorMessage: 'แปลงไฟล์ไม่สำเร็จ', FilePath: null });
  });

  it('removes the stored file and fails the row when marking it Ready fails', async () => {
    const id = await insertExport();
    const processor = makeProcessor();
    const update = vi.spyOn(db, 'update');
    const log = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    processor.remux = async ({ outFile }) => {
      writeFileSync(outFile, '....ftyp');
      const readyFailure = { set: () => ({ where: () => ({ returning: () => Promise.reject(new Error('database offline')) }) }) };
      update.mockReturnValueOnce(readyFailure as unknown as ReturnType<DrizzleDB['update']>);
    };
    try {
      await processor.process(id);
      expect(log).toHaveBeenCalledWith(`Evidence export ${id} failed at 'store' (Error): database offline`);
    } finally {
      update.mockRestore();
      log.mockRestore();
    }

    expect(await rowOf(id)).toMatchObject({ Status: 4, FilePath: null, ErrorMessage: 'แปลงไฟล์ไม่สำเร็จ' });
    expect(evidenceFiles()).toEqual([]);
  });

  it('a store-phase failure removes the .part, leaves a pre-existing final-name file alone, row Failed', async () => {
    const id = await insertExport();
    const dir = join(storageDir, 'evidence');
    mkdirSync(dir, { recursive: true });
    const name = 'evidence_TEST-EVP-CAM_20261120-100000.mp4';
    writeFileSync(join(dir, name), 'someone-elses-file');
    const blocked = join(dir, `evidence_TEST-EVP-CAM_20261120-100000_${id}.mp4`);
    mkdirSync(blocked);
    writeFileSync(join(blocked, 'blocker'), 'x');

    await makeProcessor().process(id);

    const row = await rowOf(id);
    expect(row.Status).toBe(4);
    expect(row.FilePath).toBeNull();
    expect(readFileSync(join(dir, name), 'utf8')).toBe('someone-elses-file');
    expect(evidenceFiles().filter((f) => f.endsWith('.part'))).toEqual([]);
  });
});

it('logs a failed status update and leaves the row recoverable by cleanup', async () => {
  const id = await insertExport();
  const processor = makeProcessor();
  const log = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  const update = vi.spyOn(db, 'update');
  processor.remux = async ({ outFile }) => {
    writeFileSync(outFile, 'partial file');
    const error = new Error('database offline');
    const returningFailure = { set: () => ({ where: () => Promise.reject(error) }) };
    update.mockReturnValueOnce(returningFailure as unknown as ReturnType<DrizzleDB['update']>);
    throw new Error('remux failed');
  };
  try {
    await expect(processor.process(id)).resolves.toBeUndefined();
    expect(log).toHaveBeenCalledWith(`Could not record failure of evidence export ${id} (Error)`);
  } finally {
    update.mockRestore();
    log.mockRestore();
  }
  expect(await rowOf(id)).toMatchObject({ Status: 2, FilePath: null, CompletedAt: null });
  expect(evidenceFiles()).toEqual([]);
});
