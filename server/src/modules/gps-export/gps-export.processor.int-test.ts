import { Logger } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import ExcelJS from 'exceljs';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { hashPassword } from '../../common/auth/password';
import { SettingsService } from '../../common/settings/settings.service';
import { DRIZZLE } from '../../db/db.constants';
import type { DrizzleDB } from '../../db/db.types';
import { bootHttpContext, createTestUsers, dropTestUsers, type HttpContext } from '../../test/int-helpers';
import { measureRoute } from '../tracking/route-builder';
import { loadRouteRules } from '../tracking/route-rules';
import { bangkokToday, gpsExportFileName } from './gps-export-rules';
import { GPS_EXPORT_BATCH_ROWS, GpsExportProcessor } from './gps-export.processor';
import { writeGpsWorkbook, type GpsPoint } from './gps-workbook';
import { distanceText } from './workbook-text';

const PREFIX = 'gpsx-proc-';
const CODE_A = 'GPSX-PROC-A';
const CODE_B = 'GPSX-PROC-B';
const CODE_LOWER = 'GPSX-PROC-a';
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

let ctx: HttpContext;
let db: DrizzleDB;
let storageDir: string;
let userId: bigint;
let otherUserId: bigint;
let deviceA: bigint;
let deviceB: bigint;
let deviceLower: bigint;

type ExportInput = {
  deviceIds?: bigint[];
  requestedBy?: bigint;
  status?: number;
  startAt?: Date;
  endAt?: Date;
};

const exportDir = () => join(storageDir, 'gps-exports');
const exportFiles = () => (existsSync(exportDir()) ? readdirSync(exportDir()) : []);
const rowOf = async (id: bigint) => (await ctx.sql`select * from "GpsExports" where "Id" = ${id}`)[0];

const insertExport = async (input: ExportInput = {}): Promise<bigint> => {
  const now = Date.now();
  const startAt = input.startAt ?? new Date(now - 6 * HOUR);
  const endAt = input.endAt ?? new Date(now + DAY);
  const [row] = await ctx.sql`
    insert into "GpsExports" ("Status", "DeviceIds", "FromDate", "ToDate", "StartAt", "EndAt", "RequestedBy")
    values (${input.status ?? 1}, ${(input.deviceIds ?? [deviceB, deviceA]).map(String)}::bigint[], ${bangkokToday(startAt)},
            ${bangkokToday(new Date(Math.min(endAt.getTime(), now)))}, ${startAt}, ${endAt}, ${input.requestedBy ?? userId})
    returning "Id"`;
  return row.Id as bigint;
};

const insertPoint = async (deviceId: bigint, at: Date, lat: number, lng: number, valid = true): Promise<void> => {
  await ctx.sql`
    insert into "GpsLocations" ("DeviceId", "RecordedAt", "Lat", "Lng", "IsValidFix")
    values (${deviceId}, ${at}, ${lat}, ${lng}, ${valid})`;
};

const insertReady = async (owner: bigint, name: string, completedAgoMs: number): Promise<bigint> => {
  writeFileSync(join(exportDir(), name), 'old');
  const completedAt = new Date(Date.now() - completedAgoMs);
  const [row] = await ctx.sql`
    insert into "GpsExports" ("Status", "Progress", "DeviceIds", "FromDate", "ToDate", "StartAt", "EndAt", "RequestedBy",
                              "FilePath", "FileName", "CompletedAt", "ExpiresAt")
    values (3, 100, ${[String(deviceA)]}::bigint[], ${bangkokToday()}, ${bangkokToday()}, ${new Date(Date.now() - DAY)}, ${new Date()}, ${owner},
            ${`gps-exports/${name}`}, ${name}, ${completedAt}, ${new Date(completedAt.getTime() + DAY)})
    returning "Id"`;
  return row.Id as bigint;
};

const readBack = async (absolute: string): Promise<ExcelJS.Workbook> => {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(absolute);
  return workbook;
};

const dataRows = (sheet: ExcelJS.Worksheet): unknown[][] => {
  const rows: unknown[][] = [];
  for (let r = 2; r <= sheet.rowCount; r += 1) {
    const row = sheet.getRow(r);
    rows.push([1, 2, 3, 4].map((c) => row.getCell(c).value));
  }
  return rows;
};

const summaryValues = (sheet: ExcelJS.Worksheet): unknown[] => {
  const values: unknown[] = [];
  for (let r = 1; r <= sheet.rowCount; r += 1) {
    const row = sheet.getRow(r);
    values.push(...[1, 2, 3, 4].map((c) => row.getCell(c).value));
  }
  return values;
};

const waitForAbort = (signal: AbortSignal): Promise<never> =>
  new Promise((_resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason);
      return;
    }
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  });

const blockAfterFirstDevice = (onBlocked: () => void): typeof writeGpsWorkbook => (input) =>
  writeGpsWorkbook({
    ...input,
    readBatches: async function* (device) {
      yield* input.readBatches(device);
      onBlocked();
      await waitForAbort(input.signal!);
    },
  });

beforeAll(async () => {
  storageDir = mkdtempSync(join(tmpdir(), 'gpsx-proc-storage-'));
  vi.stubEnv('STORAGE_LOCAL_DIR', storageDir);
  ctx = await bootHttpContext();
  db = ctx.app.get<DrizzleDB>(DRIZZLE);
  await ctx.sql`delete from "GpsLocations" where "DeviceId" in (select "Id" from "Devices" where "DeviceCode" like 'GPSX-PROC-%')`;
  await ctx.sql`delete from "Devices" where "DeviceCode" like 'GPSX-PROC-%'`;
  const ids = await createTestUsers(
    ctx.sql,
    [
      { username: `${PREFIX}op`, role: 'OPERATOR' },
      { username: `${PREFIX}other`, role: 'OPERATOR' },
    ],
    await hashPassword('Test@12345'),
  );
  userId = ids.get(`${PREFIX}op`)!;
  otherUserId = ids.get(`${PREFIX}other`)!;
  const [b] = await ctx.sql`
    insert into "Devices" ("DeviceCode", "VendorDeviceId", "Name", "Kind") values (${CODE_B}, 'vendor-gpsx-proc-b', 'กล้องบี', 1)
    returning "Id"`;
  const [a] = await ctx.sql`
    insert into "Devices" ("DeviceCode", "VendorDeviceId", "Name", "Kind") values (${CODE_A}, 'vendor-gpsx-proc-a', 'กล้องเอ', 1)
    returning "Id"`;
  deviceA = a.Id as bigint;
  deviceB = b.Id as bigint;
  const [lower] = await ctx.sql`
    insert into "Devices" ("DeviceCode", "VendorDeviceId", "Name", "Kind") values (${CODE_LOWER}, 'vendor-gpsx-proc-lower', null, 1)
    returning "Id"`;
  deviceLower = lower.Id as bigint;
});

beforeEach(async () => {
  await ctx.sql`delete from "GpsExports" where "RequestedBy" in ${ctx.sql([userId, otherUserId])}`;
  await ctx.sql`delete from "GpsLocations" where "DeviceId" in ${ctx.sql([deviceA, deviceB, deviceLower])}`;
  await ctx.sql`update "Devices" set "IsDeleted" = false where "Id" in ${ctx.sql([deviceA, deviceB, deviceLower])}`;
  rmSync(exportDir(), { recursive: true, force: true });
  mkdirSync(exportDir(), { recursive: true });
  vi.stubEnv('GPS_EXPORT_TIMEOUT_MINUTES', '60');
  vi.stubEnv('GPS_EXPORT_MIN_FREE_MB', '1');
});

afterAll(async () => {
  if (ctx) {
    await ctx.sql`delete from "GpsLocations" where "DeviceId" in ${ctx.sql([deviceA, deviceB, deviceLower])}`;
    await ctx.sql`delete from "Devices" where "DeviceCode" like 'GPSX-PROC-%'`;
    await dropTestUsers(ctx.sql, [`${PREFIX}%`]);
    await ctx.close();
  }
  vi.unstubAllEnvs();
  rmSync(storageDir, { recursive: true, force: true });
});

describe('GpsExportProcessor.process', () => {
  it('writes a Ready workbook', async () => {
    const now = Date.now();
    await insertPoint(deviceA, new Date(now - 3 * HOUR), 13.1, 100.1);
    await insertPoint(deviceA, new Date(now - 2 * HOUR), 89.5, 179.5, false);
    await insertPoint(deviceA, new Date(now - HOUR), 13.2, 100.2);
    await insertPoint(deviceB, new Date(now - 90 * 60_000), 14.1, 101.1);
    const id = await insertExport();

    await new GpsExportProcessor(db, new SettingsService(db)).process(id);

    const row = await rowOf(id);
    expect(row.Status).toBe(3);
    expect(row.Progress).toBe(100);
    expect(row.RowCount).toBe(3n);
    expect(row.ErrorMessage).toBeNull();
    const [days] = await ctx.sql`select "FromDate"::text as "fromDate", "ToDate"::text as "toDate" from "GpsExports" where "Id" = ${id}`;
    const fileName = gpsExportFileName({ fromDate: days.fromDate, toDate: days.toDate, deviceCodes: [CODE_A, CODE_B] });
    expect(row.FileName).toBe(fileName);
    const diskName = fileName.replace(/\.xlsx$/, `_${id}.xlsx`);
    expect(row.FilePath).toBe(`gps-exports/${diskName}`);
    expect(exportFiles()).toEqual([diskName]);
    const absolute = join(storageDir, row.FilePath as string);
    const bytes = readFileSync(absolute);
    expect(row.Checksum).toBe(createHash('sha256').update(bytes).digest('hex'));
    expect(row.FileSizeBytes).toBe(BigInt(bytes.length));
    expect(row.CompletedAt).toBeInstanceOf(Date);
    expect((row.ExpiresAt as Date).getTime() - (row.CompletedAt as Date).getTime()).toBe(DAY);

    const workbook = await readBack(absolute);
    expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual(['สรุป', 'ระยะทางรายวัน', CODE_A, CODE_B]);
    const a = dataRows(workbook.getWorksheet(CODE_A)!);
    const b = dataRows(workbook.getWorksheet(CODE_B)!);
    expect(a.map((cells) => cells.slice(2))).toEqual([
      [13.1, 100.1],
      [13.2, 100.2],
    ]);
    expect(b.map((cells) => cells.slice(2))).toEqual([[14.1, 101.1]]);
    const summary = summaryValues(workbook.getWorksheet('สรุป')!);
    expect(summary).toEqual(expect.arrayContaining([`Test ${PREFIX}op`, CODE_A, 'กล้องเอ', 2, CODE_B, 'กล้องบี', 1]));
    expect(summary).not.toContain(89.5);
  });

  it('orders the camera tabs by DeviceCode code units, not by locale', async () => {
    expect([CODE_LOWER, CODE_B].sort((x, y) => x.localeCompare(y))).toEqual([CODE_LOWER, CODE_B]);
    await insertPoint(deviceLower, new Date(Date.now() - HOUR), 15.1, 102.1);
    const id = await insertExport({ deviceIds: [deviceLower, deviceB] });

    await new GpsExportProcessor(db, new SettingsService(db)).process(id);

    const row = await rowOf(id);
    expect(row.Status).toBe(3);
    const workbook = await readBack(join(storageDir, row.FilePath as string));
    expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual(['สรุป', 'ระยะทางรายวัน', CODE_B, CODE_LOWER]);
  });

  it('orders cameras sharing a reused code by ID, including a deleted camera', async () => {
    await ctx.sql`update "Devices" set "IsDeleted" = true, "DeviceCode" = ${CODE_A} where "Id" = ${deviceB}`;
    try {
      const id = await insertExport({ deviceIds: [deviceA, deviceB] });
      await new GpsExportProcessor(db, new SettingsService(db)).process(id);

      const row = await rowOf(id);
      expect(row.Status).toBe(3);
      const workbook = await readBack(join(storageDir, row.FilePath as string));
      expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual(['สรุป', 'ระยะทางรายวัน', CODE_A, `${CODE_A} (2)`]);
      const summary = summaryValues(workbook.worksheets[0]);
      expect(summary.indexOf('กล้องบี')).toBeGreaterThanOrEqual(0);
      expect(summary.indexOf('กล้องเอ')).toBeGreaterThan(summary.indexOf('กล้องบี'));
    } finally {
      await ctx.sql`update "Devices" set "DeviceCode" = ${CODE_B}, "IsDeleted" = false where "Id" = ${deviceB}`;
    }
  });

  it('updates progress while the workbook is being written and marks completion at 100', async () => {
    const now = Date.now();
    await insertPoint(deviceA, new Date(now - HOUR), 13.1, 100.1);
    await insertPoint(deviceA, new Date(now - HOUR + 1000), 13.2, 100.2);
    const id = await insertExport({ deviceIds: [deviceA] });
    const processor = new GpsExportProcessor(db, new SettingsService(db));
    const progress: number[] = [];
    processor.writeWorkbook = async ({ filePath, onRows }) => {
      for (const count of [0, 1, 2]) {
        await onRows!(count);
        progress.push((await rowOf(id)).Progress as number);
      }
      writeFileSync(filePath, 'completed workbook fixture');
      return { rowCount: 2, devices: [] };
    };

    await processor.process(id);

    expect(progress).toEqual([0, 49, 99]);
    expect(await rowOf(id)).toMatchObject({ Progress: 100, Status: 3, RowCount: 2n });
  });

  it('discards the finished workbook when another process has already failed the export', async () => {
    const id = await insertExport();
    const processor = new GpsExportProcessor(db, new SettingsService(db));
    processor.writeWorkbook = async ({ filePath }) => {
      writeFileSync(filePath, 'completed workbook fixture');
      await ctx.sql`update "GpsExports" set "Status" = 4, "ErrorMessage" = 'Stopped externally' where "Id" = ${id}`;
      return { rowCount: 0, devices: [] };
    };

    await processor.process(id);

    expect(await rowOf(id)).toMatchObject({ Status: 4, FilePath: null, ErrorMessage: 'Stopped externally' });
    expect(exportFiles()).toEqual([]);
  });

  it('preserves the new Ready file when trimming old exports fails', async () => {
    const id = await insertExport();
    const processor = new GpsExportProcessor(db, new SettingsService(db));
    const select = vi.spyOn(db, 'select');
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    processor.writeWorkbook = async (input) => {
      const result = await writeGpsWorkbook(input);
      select.mockImplementationOnce(() => { throw new Error('temporary cleanup error'); });
      return result;
    };

    try {
      await processor.process(id);
      expect(warn).toHaveBeenCalledWith(`Could not trim old Ready GPS exports of user ${userId}: Error`);
    } finally {
      warn.mockRestore();
      select.mockRestore();
    }
    const row = await rowOf(id);
    expect(row.Status).toBe(3);
    expect(existsSync(join(storageDir, row.FilePath as string))).toBe(true);
  });

  it('puts each camera distance in the summary and the daily tab, measured with the map rules from settings', async () => {
    const bangkokDayStart = Math.floor((Date.now() + 7 * HOUR) / DAY) * DAY - 7 * HOUR;
    const tenOClock = bangkokDayStart - 2 * DAY + 10 * HOUR;
    const lngPerMeter = 1 / (111_320 * Math.cos((13.75 * Math.PI) / 180));
    const driven = Array.from({ length: 41 }, (_, i) => ({
      at: new Date(tenOClock + i * 15_000),
      lat: 13.75,
      lng: 100.5 + i * 150 * lngPerMeter,
    }));
    for (const point of driven) await insertPoint(deviceA, point.at, point.lat, point.lng);
    const id = await insertExport({ deviceIds: [deviceA], startAt: new Date(tenOClock - HOUR) });

    await new GpsExportProcessor(db, new SettingsService(db)).process(id);

    const route = measureRoute(driven, await loadRouteRules(new SettingsService(db)));
    expect(route.distanceM).toBeGreaterThan(5000);
    const distance = distanceText(route.distanceM);
    const workbook = await readBack(join(storageDir, (await rowOf(id)).FilePath as string));
    const summary = workbook.getWorksheet('สรุป')!;
    const cameraRow = summary.getRow(summary.rowCount);
    expect([1, 3, 4, 5].map((c) => cameraRow.getCell(c).value)).toEqual([CODE_A, driven.length, distance, 'ไม่']);
    const daily = workbook.getWorksheet('ระยะทางรายวัน')!;
    expect(daily.rowCount).toBe(2);
    expect([1, 2, 4, 5, 6].map((c) => daily.getRow(2).getCell(c).value)).toEqual([CODE_A, 'กล้องเอ', distance, 'ไม่', driven.length]);
  });

  it('points after the claim time are excluded', async () => {
    const now = Date.now();
    await insertPoint(deviceA, new Date(now - 60_000), 13.3, 100.3);
    await insertPoint(deviceA, new Date(now + 10 * 60_000), 13.4, 100.4);
    const id = await insertExport({ deviceIds: [deviceA], startAt: new Date(now - DAY), endAt: new Date(now + DAY) });

    await new GpsExportProcessor(db, new SettingsService(db)).process(id);

    const row = await rowOf(id);
    expect(row.Status).toBe(3);
    expect(row.RowCount).toBe(1n);
    expect(row.EndAt).toEqual(row.StartedAt);
    expect((row.EndAt as Date).getTime()).toBeLessThan(now + 10 * 60_000);
    const workbook = await readBack(join(storageDir, row.FilePath as string));
    expect(dataRows(workbook.getWorksheet(CODE_A)!).map((cells) => cells.slice(2))).toEqual([[13.3, 100.3]]);
  });

  it('keeps an EndAt that is already before the claim time', async () => {
    const endAt = new Date(Date.now() - HOUR);
    await insertPoint(deviceA, new Date(endAt.getTime() - 60_000), 13.5, 100.5);
    await insertPoint(deviceA, new Date(endAt.getTime() + 60_000), 13.6, 100.6);
    const id = await insertExport({ deviceIds: [deviceA], startAt: new Date(endAt.getTime() - DAY), endAt });

    await new GpsExportProcessor(db, new SettingsService(db)).process(id);

    const row = await rowOf(id);
    expect(row.EndAt).toEqual(endAt);
    expect(row.RowCount).toBe(1n);
  });

  it('export with no points at all is Ready', async () => {
    const id = await insertExport();

    await new GpsExportProcessor(db, new SettingsService(db)).process(id);

    const row = await rowOf(id);
    expect(row.Status).toBe(3);
    expect(row.RowCount).toBe(0n);
    expect(row.Progress).toBe(100);
    const workbook = await readBack(join(storageDir, row.FilePath as string));
    expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual(['สรุป', 'ระยะทางรายวัน', CODE_A, CODE_B]);
    expect(workbook.getWorksheet(CODE_A)!.rowCount).toBe(1);
  });

  it('a camera deleted after the request still gets its tab', async () => {
    await insertPoint(deviceB, new Date(Date.now() - HOUR), 14.2, 101.2);
    await ctx.sql`update "Devices" set "IsDeleted" = true where "Id" = ${deviceB}`;
    const id = await insertExport();

    await new GpsExportProcessor(db, new SettingsService(db)).process(id);

    const row = await rowOf(id);
    expect(row.Status).toBe(3);
    expect(row.RowCount).toBe(1n);
    const workbook = await readBack(join(storageDir, row.FilePath as string));
    expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual(['สรุป', 'ระยะทางรายวัน', CODE_A, CODE_B]);
  });

  it('claims only Queued rows', async () => {
    const processing = await insertExport({ status: 2 });
    const ready = await insertExport({ status: 3 });
    const processor = new GpsExportProcessor(db, new SettingsService(db));
    const write = vi.fn(writeGpsWorkbook);
    processor.writeWorkbook = write;

    await processor.process(processing);
    await processor.process(ready);
    await processor.process(999_999_999n);

    expect((await rowOf(processing)).Status).toBe(2);
    expect((await rowOf(processing)).StartedAt).toBeNull();
    expect((await rowOf(ready)).Status).toBe(3);
    expect(write).not.toHaveBeenCalled();
    expect(exportFiles()).toEqual([]);
  });

  it('low disk fails before reading', async () => {
    vi.stubEnv('GPS_EXPORT_MIN_FREE_MB', '1000000000');
    await insertPoint(deviceA, new Date(Date.now() - HOUR), 13.7, 100.7);
    const id = await insertExport();
    const processor = new GpsExportProcessor(db, new SettingsService(db));
    const write = vi.fn(writeGpsWorkbook);
    processor.writeWorkbook = write;

    await processor.process(id);

    const row = await rowOf(id);
    expect(row.Status).toBe(4);
    expect(row.ErrorMessage).toBe('พื้นที่เก็บไฟล์ไม่พอ ลองใหม่ภายหลัง');
    expect(row.CompletedAt).toBeInstanceOf(Date);
    expect(row.FilePath).toBeNull();
    expect(write).not.toHaveBeenCalled();
    expect(exportFiles()).toEqual([]);
  });

  it('keeps only the three newest Ready files per user', async () => {
    const oldest = await insertReady(userId, 'old-1.xlsx', 3 * HOUR);
    const middle = await insertReady(userId, 'old-2.xlsx', 2 * HOUR);
    const newest = await insertReady(userId, 'old-3.xlsx', HOUR);
    const others = await insertReady(otherUserId, 'other.xlsx', 4 * HOUR);
    const id = await insertExport();

    await new GpsExportProcessor(db, new SettingsService(db)).process(id);

    expect((await rowOf(id)).Status).toBe(3);
    expect((await rowOf(oldest)).Status).toBe(5);
    expect(existsSync(join(exportDir(), 'old-1.xlsx'))).toBe(false);
    expect((await rowOf(middle)).Status).toBe(3);
    expect((await rowOf(newest)).Status).toBe(3);
    expect(existsSync(join(exportDir(), 'old-2.xlsx'))).toBe(true);
    expect(existsSync(join(exportDir(), 'old-3.xlsx'))).toBe(true);
    expect((await rowOf(others)).Status).toBe(3);
    expect(existsSync(join(exportDir(), 'other.xlsx'))).toBe(true);
  });

  it('abort marks the row Failed', async () => {
    await insertPoint(deviceA, new Date(Date.now() - HOUR), 13.8, 100.8);
    const id = await insertExport();
    const processor = new GpsExportProcessor(db, new SettingsService(db));
    let blocked!: () => void;
    const writing = new Promise<void>((resolve) => {
      blocked = resolve;
    });
    processor.writeWorkbook = blockAfterFirstDevice(blocked);

    const running = processor.process(id);
    await writing;
    await vi.waitFor(() => expect(exportFiles().filter((name) => name.endsWith('.part'))).toHaveLength(1));
    processor.abortActive();
    await running;

    const row = await rowOf(id);
    expect(row.Status).toBe(4);
    expect(row.ErrorMessage).toBe('ระบบปิดตัวระหว่างสร้างไฟล์ ให้สั่งใหม่');
    expect(row.CompletedAt).toBeInstanceOf(Date);
    expect(row.FilePath).toBeNull();
    expect(exportFiles()).toEqual([]);
  });

  it('after abortActive() a dequeued job does not start: the row stays Queued', async () => {
    const id = await insertExport();
    const processor = new GpsExportProcessor(db, new SettingsService(db));

    processor.abortActive();
    await processor.process(id);

    const row = await rowOf(id);
    expect(row.Status).toBe(1);
    expect(row.StartedAt).toBeNull();
  });

  it('a shutdown while the row is being claimed fails it before anything is read or written', async () => {
    const id = await insertExport();
    const processor = new GpsExportProcessor(db, new SettingsService(db));
    const write = vi.fn(writeGpsWorkbook);
    processor.writeWorkbook = write;

    const running = processor.process(id);
    processor.abortActive();
    await running;

    const row = await rowOf(id);
    expect(row.Status).toBe(4);
    expect(row.ErrorMessage).toBe('ระบบปิดตัวระหว่างสร้างไฟล์ ให้สั่งใหม่');
    expect(write).not.toHaveBeenCalled();
    expect(exportFiles()).toEqual([]);
  });

  it('timeout marks the row Failed', async () => {
    vi.stubEnv('GPS_EXPORT_TIMEOUT_MINUTES', '0.001');
    const id = await insertExport();
    const processor = new GpsExportProcessor(db, new SettingsService(db));
    processor.writeWorkbook = blockAfterFirstDevice(() => undefined);

    await processor.process(id);

    const row = await rowOf(id);
    expect(row.Status).toBe(4);
    expect(row.ErrorMessage).toBe('ใช้เวลานานเกินกำหนด ให้ลดจำนวนกล้องหรือช่วงวัน');
    expect(exportFiles()).toEqual([]);
  });

  it('a write failure is Failed with the generic Thai message and leaves no .part', async () => {
    const id = await insertExport();
    const processor = new GpsExportProcessor(db, new SettingsService(db));
    processor.writeWorkbook = async (input) => {
      writeFileSync(input.filePath, 'partial');
      throw new Error('EIO: i/o error, write C:\\storage\\gps-exports\\x.part');
    };

    await processor.process(id);

    const row = await rowOf(id);
    expect(row.Status).toBe(4);
    expect(row.ErrorMessage).toBe('สร้างไฟล์ไม่สำเร็จ ลองใหม่อีกครั้ง');
    expect(exportFiles()).toEqual([]);
  });

  it('a failure that is not an Error is logged by a generic name and fails the row with the generic message', async () => {
    const id = await insertExport();
    const processor = new GpsExportProcessor(db, new SettingsService(db));
    const log = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    processor.writeWorkbook = vi.fn<typeof writeGpsWorkbook>().mockRejectedValue('storage detached');
    try {
      await processor.process(id);
      expect(log).toHaveBeenCalledWith(`GPS export ${id} failed at 'write' (error)`);
    } finally {
      log.mockRestore();
    }

    expect(await rowOf(id)).toMatchObject({ Status: 4, ErrorMessage: 'สร้างไฟล์ไม่สำเร็จ ลองใหม่อีกครั้ง', FilePath: null });
    expect(exportFiles()).toEqual([]);
  });

  it('removes the stored file and fails the row when marking it Ready fails', async () => {
    const id = await insertExport();
    const processor = new GpsExportProcessor(db, new SettingsService(db));
    const update = vi.spyOn(db, 'update');
    const log = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    processor.writeWorkbook = async ({ filePath }) => {
      writeFileSync(filePath, 'completed workbook fixture');
      const readyFailure = { set: () => ({ where: () => ({ returning: () => Promise.reject(new Error('database offline')) }) }) };
      update.mockReturnValueOnce(readyFailure as unknown as ReturnType<DrizzleDB['update']>);
      return { rowCount: 0, devices: [] };
    };
    try {
      await processor.process(id);
      expect(log).toHaveBeenCalledWith(`GPS export ${id} failed at 'store' (Error): database offline`);
    } finally {
      update.mockRestore();
      log.mockRestore();
    }

    expect(await rowOf(id)).toMatchObject({ Status: 4, FilePath: null, ErrorMessage: 'สร้างไฟล์ไม่สำเร็จ ลองใหม่อีกครั้ง' });
    expect(exportFiles()).toEqual([]);
  });

  it('a trim failure that is not an Error is logged by a generic name and keeps the Ready file', async () => {
    const id = await insertExport();
    const processor = new GpsExportProcessor(db, new SettingsService(db));
    const select = vi.spyOn(db, 'select');
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    processor.writeWorkbook = async (input) => {
      const result = await writeGpsWorkbook(input);
      select.mockImplementationOnce(() => {
        throw 'cleanup unavailable';
      });
      return result;
    };

    try {
      await processor.process(id);
      expect(warn).toHaveBeenCalledWith(`Could not trim old Ready GPS exports of user ${userId}: error`);
    } finally {
      warn.mockRestore();
      select.mockRestore();
    }
    expect((await rowOf(id)).Status).toBe(3);
  });
});

describe('GpsExportProcessor batches', () => {
  const insertSeries = async (deviceId: bigint, count: number, lastAt: Date): Promise<void> => {
    await ctx.sql`
      insert into "GpsLocations" ("DeviceId", "RecordedAt", "Lat", "Lng", "IsValidFix")
      select ${deviceId}, ${lastAt}::timestamptz - make_interval(secs => g), 13 + g / 1000000.0, 100 + g / 1000000.0, true
      from generate_series(0, ${count - 1}) g`;
  };

  it(`reads ${GPS_EXPORT_BATCH_ROWS}-row keyset batches in time order`, async () => {
    await insertSeries(deviceA, GPS_EXPORT_BATCH_ROWS + 1, new Date(Date.now() - 60_000));
    const id = await insertExport({ deviceIds: [deviceA], startAt: new Date(Date.now() - DAY) });
    const processor = new GpsExportProcessor(db, new SettingsService(db));
    const sizes: number[] = [];
    let previous = 0;
    let ordered = true;
    processor.writeWorkbook = (input) =>
      writeGpsWorkbook({
        ...input,
        readBatches: async function* (device) {
          for await (const batch of input.readBatches(device)) {
            sizes.push(batch.length);
            for (const point of batch) {
              ordered &&= point.at.getTime() > previous;
              previous = point.at.getTime();
            }
            yield batch;
          }
        },
      });

    await processor.process(id);

    expect(sizes).toEqual([GPS_EXPORT_BATCH_ROWS, 1]);
    expect(ordered).toBe(true);
    const row = await rowOf(id);
    expect(row.Status).toBe(3);
    expect(row.RowCount).toBe(BigInt(GPS_EXPORT_BATCH_ROWS + 1));
  });

  it('stops between batches once aborted without another database read', async () => {
    await insertSeries(deviceA, GPS_EXPORT_BATCH_ROWS + 1, new Date(Date.now() - 60_000));
    const id = await insertExport({ deviceIds: [deviceA], startAt: new Date(Date.now() - DAY) });
    const processor = new GpsExportProcessor(db, new SettingsService(db));
    const select = vi.spyOn(db, 'select');
    let readsAfterAbort = -1;
    processor.writeWorkbook = async (input) => {
      const batches = input.readBatches({ deviceId: deviceA, code: CODE_A, name: null })[Symbol.asyncIterator]();
      const first = await batches.next();
      expect((first.value as GpsPoint[]).length).toBe(GPS_EXPORT_BATCH_ROWS);
      processor.abortActive();
      const before = select.mock.calls.length;
      await expect(batches.next()).rejects.toBeDefined();
      readsAfterAbort = select.mock.calls.length - before;
      input.signal!.throwIfAborted();
      return { rowCount: 0, devices: [] };
    };

    await processor.process(id);
    select.mockRestore();

    expect(readsAfterAbort).toBe(0);
    const row = await rowOf(id);
    expect(row.Status).toBe(4);
    expect(row.ErrorMessage).toBe('ระบบปิดตัวระหว่างสร้างไฟล์ ให้สั่งใหม่');
  });
});
