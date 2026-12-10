import { existsSync, mkdtempSync, rmSync, statSync, type WriteStream } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import ExcelJS from 'exceljs';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { measureRoute } from '../tracking/route-builder';
import { metersBetween } from '../tracking/stale-start';
import { excelDateTimeCells } from './excel-cells';
import {
  writeGpsWorkbook,
  type GpsPoint,
  type WorkbookDevice,
  type WorkbookMeta,
} from './gps-workbook';
import { distanceText } from './workbook-text';

const createdOutputs = vi.hoisted(() => [] as WriteStream[]);

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>();
  return {
    ...actual,
    createWriteStream: (...args: Parameters<typeof actual.createWriteStream>) => {
      const output = actual.createWriteStream(...args);
      createdOutputs.push(output);
      return output;
    },
  };
});

const MB = 1024 * 1024;
const META: WorkbookMeta = {
  fromDate: '2026-09-03',
  toDate: '2026-12-03',
  requestedByName: 'สมชาย ใจดี',
  generatedAt: new Date('2026-12-03T05:04:05Z'),
};
const RULES = { stopRadiusM: 50, stopMinMinutes: 5, gapSeconds: 90 };
const CAM_A: WorkbookDevice = { deviceId: 11n, code: 'CAM-A', name: 'กล้องหน้า' };
const CAM_B: WorkbookDevice = { deviceId: 12n, code: 'CAM-B', name: null };
const FIRST_AT = Date.parse('2026-12-03T01:00:00Z');
const NOTES = [
  'เวลาเป็นเวลาประเทศไทย (UTC+7)',
  'มีเฉพาะช่วงที่กล้องจับสัญญาณ GPS ได้',
  'ตัดจุดที่กระโดดผิดปกติออกแล้ว',
  'พิกัดเป็นค่าจากกล้อง ไม่ได้ปรับเส้นแบบหน้าแผนที่',
  'ระยะทางคิดด้วยกฎเดียวกับหน้าแผนที่: ต่อเส้นตรงระหว่างจุด ไม่นับ GPS ที่แกว่งตอนจอด และไม่ได้ปรับตามถนน',
  'ระยะทางแสดงเป็นกิโลเมตร (กม.) และเมตร (ม.) ปัดเศษเป็นเมตร',
  'ค่าประมาณ "ใช่" = มีช่วงที่ GPS ขาดหายนานกว่า 1 นาที 30 วินาที ช่วงนั้นนับเป็นเส้นตรงจากจุดก่อนขาดถึงจุดที่กลับมา ระยะจริงจึงอาจมากกว่าที่แสดง',
  'ค่าประมาณ "ไม่" = ระยะทางคิดจากจุด GPS ครบทุกช่วง ขาดสัญญาณขณะจอดอยู่ที่เดิมไม่นับเป็นค่าประมาณ',
  'ค่าประมาณในตารางสรุปเป็น "ใช่" เมื่อมีวันใดวันหนึ่งของกล้องนั้นเป็นค่าประมาณ',
  'ระยะทางรายวันตัดตามวันเวลาไทย เส้นที่วิ่งข้ามเที่ยงคืนนับในวันถัดไป ยอดรวมต่อกล้องเท่ากับผลรวมรายวัน',
  'ระยะทางเป็นของกล้องที่ติดตัวคน ไม่ใช่ของรถ คนที่นั่งรถคันเดียวกันจะได้ระยะใกล้กัน',
];
const SUMMARY_HEADER = ['รหัสกล้อง', 'ชื่อกล้อง', 'จำนวนจุด', 'ระยะทางรวม', 'ค่าประมาณ', 'ชื่อ tab'];
const DAILY_HEADER = ['รหัสกล้อง', 'ชื่อกล้อง', 'วันที่', 'ระยะทาง', 'ค่าประมาณ', 'จำนวนจุด', 'จุดแรก', 'จุดสุดท้าย'];
const RIGHT_ALIGNED = { horizontal: 'right' };
const BANGKOK_MIDNIGHT = Date.parse('2026-12-03T17:00:00Z');
const LNG_PER_METER = 1 / (111_320 * Math.cos((13.7 * Math.PI) / 180));

let dir: string;
let fileNo = 0;

const nextPath = (): string => join(dir, `gps-${(fileNo += 1)}.xlsx`);

function exposedGarbageCollector(): () => void {
  setFlagsFromString('--expose_gc');
  return runInNewContext('gc') as () => void;
}

function outputFor(filePath: string): WriteStream | undefined {
  return createdOutputs.find((output) => output.path === filePath);
}

function points(count: number, offset = 0): GpsPoint[] {
  return Array.from({ length: count }, (_, i) => ({
    at: new Date(FIRST_AT + (offset + i) * 1000),
    lat: 13.7 + (offset + i) / 1e6,
    lng: 100.5 + (offset + i) / 1e6,
  }));
}

function drive(fromS: number, toS: number, startLng: number): GpsPoint[] {
  const out: GpsPoint[] = [];
  for (let s = fromS, i = 0; s <= toS; s += 15, i += 1) {
    out.push({ at: new Date(BANGKOK_MIDNIGHT + s * 1000), lat: 13.7, lng: startLng + i * 150 * LNG_PER_METER });
  }
  return out;
}

function fromBatches(byDevice: Map<bigint, GpsPoint[][]>) {
  return async function* (device: WorkbookDevice): AsyncGenerator<GpsPoint[]> {
    for (const batch of byDevice.get(device.deviceId) ?? []) {
      yield batch;
    }
  };
}

async function readBack(path: string): Promise<ExcelJS.Workbook> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(path);
  return workbook;
}

function cells(sheet: ExcelJS.Worksheet, rowNumber: number, count = 4): unknown[] {
  const row = sheet.getRow(rowNumber);
  return Array.from({ length: count }, (_, i) => row.getCell(i + 1).value);
}

function sheetText(sheet: ExcelJS.Worksheet): unknown[] {
  const values: unknown[] = [];
  for (let r = 1; r <= sheet.rowCount; r += 1) {
    values.push(...cells(sheet, r));
  }
  return values;
}

function tableRows(summary: ExcelJS.Worksheet): unknown[][] {
  const rows: unknown[][] = [];
  for (let r = 1; r <= summary.rowCount; r += 1) {
    rows.push(cells(summary, r, SUMMARY_HEADER.length));
  }
  const header = rows.findIndex((row) => row[0] === 'รหัสกล้อง');
  return rows.slice(header);
}

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'bodycam-gps-workbook-'));
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('writeGpsWorkbook', () => {
  it('summary sheet comes first with counts of rows written', async () => {
    const filePath = nextPath();
    const result = await writeGpsWorkbook({
      filePath,
      meta: META,
      routeRules: RULES,
      devices: [CAM_A, CAM_B],
      readBatches: fromBatches(new Map([[CAM_A.deviceId, [points(2), points(1, 2)]]])),
    });

    expect(result).toEqual({
      rowCount: 3,
      devices: [
        { deviceId: 11n, rows: 3, sheets: ['CAM-A'] },
        { deviceId: 12n, rows: 0, sheets: ['CAM-B'] },
      ],
    });
    expect(outputFor(filePath)?.closed).toBe(true);
    const workbook = await readBack(filePath);
    expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual(['สรุป', 'ระยะทางรายวัน', 'CAM-A', 'CAM-B']);
    const summary = workbook.worksheets[0];
    const text = sheetText(summary);
    expect(text).toEqual(
      expect.arrayContaining([
        'ประวัติเส้นทาง GPS',
        '03/09/2026 – 03/12/2026',
        'สมชาย ใจดี',
        '03/12/2026 12:04:05',
        ...NOTES,
      ]),
    );
    expect(text.some((value) => typeof value === 'string' && /booking|แหล่งข้อมูล/i.test(value))).toBe(false);
    expect(tableRows(summary)).toEqual([
      SUMMARY_HEADER,
      ['CAM-A', 'กล้องหน้า', 3, '0 ม.', 'ไม่', 'CAM-A'],
      ['CAM-B', null, 0, '0 ม.', 'ไม่', 'CAM-B'],
    ]);
  });

  it('gives each camera its distance in total and per Bangkok day, by the map rules', async () => {
    const filePath = nextPath();
    const evening = drive(-600, -15, 100.5);
    const night = drive(0, 600, evening[evening.length - 1].lng + 150 * LNG_PER_METER);
    const morning = drive(30_000, 30_300, 100.6);
    const afterLoss = drive(31_000, 31_300, 100.62);
    const result = await writeGpsWorkbook({
      filePath,
      meta: META,
      routeRules: RULES,
      devices: [CAM_A, CAM_B],
      readBatches: fromBatches(new Map([[CAM_A.deviceId, [[...evening, ...night], [...morning, ...afterLoss]]]])),
    });

    const crossing = metersBetween(evening[evening.length - 1], night[0]);
    const firstDayM = Math.round(measureRoute(evening, RULES).distanceM);
    const secondDayM = Math.round(measureRoute([...night, ...morning, ...afterLoss], RULES).distanceM + Math.round(crossing));
    expect(measureRoute([...night, ...morning, ...afterLoss], RULES).approx).toBe(true);
    expect(firstDayM).toBeGreaterThan(5000);
    expect(result.rowCount).toBe(evening.length + night.length + morning.length + afterLoss.length);
    const workbook = await readBack(filePath);
    expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual(['สรุป', 'ระยะทางรายวัน', 'CAM-A', 'CAM-B']);
    expect(tableRows(workbook.worksheets[0]).slice(1)).toEqual([
      ['CAM-A', 'กล้องหน้า', result.rowCount, distanceText(firstDayM + secondDayM), 'ใช่', 'CAM-A'],
      ['CAM-B', null, 0, '0 ม.', 'ไม่', 'CAM-B'],
    ]);
    expect(distanceText(firstDayM)).toMatch(/^\d+ กม\. \d{1,3} ม\.$/);
    const summaryRow = workbook.worksheets[0].getRow(workbook.worksheets[0].rowCount - 1);
    expect(summaryRow.getCell(4).alignment).toEqual(RIGHT_ALIGNED);

    const daily = workbook.getWorksheet('ระยะทางรายวัน') as ExcelJS.Worksheet;
    expect(daily.rowCount).toBe(3);
    expect(cells(daily, 1, DAILY_HEADER.length)).toEqual(DAILY_HEADER);
    expect(daily.views[0]).toMatchObject({ state: 'frozen', ySplit: 1 });
    expect(daily.autoFilter).toBe('A1:H1');
    const dayCells = (first: GpsPoint, last: GpsPoint) => [
      excelDateTimeCells(first.at).date,
      new Date(Date.UTC(1899, 11, 30) + excelDateTimeCells(first.at).time * 86_400_000),
      new Date(Date.UTC(1899, 11, 30) + excelDateTimeCells(last.at).time * 86_400_000),
    ];
    const [firstDate, firstFrom, firstTo] = dayCells(evening[0], evening[evening.length - 1]);
    const [secondDate, secondFrom, secondTo] = dayCells(night[0], afterLoss[afterLoss.length - 1]);
    expect(cells(daily, 2, DAILY_HEADER.length)).toEqual([
      'CAM-A', 'กล้องหน้า', firstDate, distanceText(firstDayM), 'ไม่', evening.length, firstFrom, firstTo,
    ]);
    expect(cells(daily, 3, DAILY_HEADER.length)).toEqual([
      'CAM-A', 'กล้องหน้า', secondDate, distanceText(secondDayM), 'ใช่', night.length + morning.length + afterLoss.length, secondFrom, secondTo,
    ]);
    expect([3, 7, 8].map((col) => daily.getRow(2).getCell(col).numFmt)).toEqual([
      'dd/mm/yyyy',
      'hh:mm:ss',
      'hh:mm:ss',
    ]);
    expect(daily.getRow(2).getCell(4).alignment).toEqual(RIGHT_ALIGNED);
  });

  it('device sheet has the four columns', async () => {
    const filePath = nextPath();
    const [first, second] = points(2);
    await writeGpsWorkbook({
      filePath,
      meta: META,
      routeRules: RULES,
      devices: [CAM_A],
      readBatches: fromBatches(new Map([[CAM_A.deviceId, [[first, second]]]])),
    });

    const sheet = (await readBack(filePath)).getWorksheet('CAM-A') as ExcelJS.Worksheet;
    expect(cells(sheet, 1)).toEqual(['วันที่', 'เวลา', 'Latitude', 'Longitude']);
    const data = sheet.getRow(2);
    expect([1, 2, 3, 4].map((col) => data.getCell(col).numFmt)).toEqual([
      'dd/mm/yyyy',
      'hh:mm:ss',
      '0.000000',
      '0.000000',
    ]);
    expect(sheet.views[0]).toMatchObject({ state: 'frozen', ySplit: 1 });
    expect(sheet.autoFilter).toBe('A1:D1');
    expect(data.getCell(1).value).toEqual(excelDateTimeCells(first.at).date);
    expect(data.getCell(2).value).toEqual(new Date('1899-12-30T08:00:00Z'));
    expect(cells(sheet, 2).slice(2)).toEqual([first.lat, first.lng]);
    expect(cells(sheet, 3).slice(2)).toEqual([second.lat, second.lng]);
    expect(sheet.getRow(3).getCell(2).value).toEqual(new Date('1899-12-30T08:00:01Z'));
  });

  it('device without points gets a header-only sheet', async () => {
    const filePath = nextPath();
    await writeGpsWorkbook({
      filePath,
      meta: META,
      routeRules: RULES,
      devices: [CAM_A, CAM_B],
      readBatches: fromBatches(new Map([[CAM_A.deviceId, [points(3)]]])),
    });

    const sheet = (await readBack(filePath)).getWorksheet('CAM-B') as ExcelJS.Worksheet;
    expect(sheet.rowCount).toBe(1);
    expect(cells(sheet, 1)).toEqual(['วันที่', 'เวลา', 'Latitude', 'Longitude']);
    expect(sheet.views[0]).toMatchObject({ state: 'frozen', ySplit: 1 });
    expect(sheet.autoFilter).toBe('A1:D1');
  });

  it('rows beyond the cap continue on a numbered sheet', async () => {
    const filePath = nextPath();
    const all = points(5);
    const result = await writeGpsWorkbook({
      filePath,
      meta: META,
      routeRules: RULES,
      devices: [CAM_A, CAM_B],
      readBatches: fromBatches(new Map([[CAM_A.deviceId, [all.slice(0, 3), all.slice(3)]]])),
      maxDataRowsPerSheet: 2,
    });

    expect(result.devices[0]).toEqual({ deviceId: 11n, rows: 5, sheets: ['CAM-A', 'CAM-A (2)', 'CAM-A (3)'] });
    expect(result.rowCount).toBe(5);
    const workbook = await readBack(filePath);
    expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual([
      'สรุป',
      'ระยะทางรายวัน',
      'CAM-A',
      'CAM-A (2)',
      'CAM-A (3)',
      'CAM-B',
    ]);
    const lats = ['CAM-A', 'CAM-A (2)', 'CAM-A (3)'].map((name) => {
      const sheet = workbook.getWorksheet(name) as ExcelJS.Worksheet;
      expect(cells(sheet, 1)).toEqual(['วันที่', 'เวลา', 'Latitude', 'Longitude']);
      expect(sheet.views[0]).toMatchObject({ state: 'frozen', ySplit: 1 });
      return Array.from({ length: sheet.rowCount - 1 }, (_, i) => sheet.getRow(i + 2).getCell(3).value);
    });
    expect(lats).toEqual([[all[0].lat, all[1].lat], [all[2].lat, all[3].lat], [all[4].lat]]);
    expect(tableRows(workbook.worksheets[0]).slice(1)).toEqual([
      ['CAM-A', 'กล้องหน้า', 5, distanceText(measureRoute(all, RULES).distanceM), 'ไม่', 'CAM-A, CAM-A (2), CAM-A (3)'],
      ['CAM-B', null, 0, '0 ม.', 'ไม่', 'CAM-B'],
    ]);
  });

  it('a sheet filled exactly to the cap gets no empty continuation', async () => {
    const filePath = nextPath();
    const result = await writeGpsWorkbook({
      filePath,
      meta: META,
      routeRules: RULES,
      devices: [CAM_A],
      readBatches: fromBatches(new Map([[CAM_A.deviceId, [points(4)]]])),
      maxDataRowsPerSheet: 2,
    });

    expect(result.devices[0].sheets).toEqual(['CAM-A', 'CAM-A (2)']);
    expect((await readBack(filePath)).worksheets.map((sheet) => sheet.name)).toEqual(['สรุป', 'ระยะทางรายวัน', 'CAM-A', 'CAM-A (2)']);
  });

  it('reports rows written at most every two seconds', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-03T05:00:00Z'));
    const reported: number[] = [];
    async function* slowBatches(): AsyncGenerator<GpsPoint[]> {
      for (let i = 0; i < 5; i += 1) {
        yield points(10, i * 10);
        vi.setSystemTime(Date.now() + 1_000);
      }
    }

    await writeGpsWorkbook({
      filePath: nextPath(),
      meta: META,
      routeRules: RULES,
      devices: [CAM_A],
      readBatches: slowBatches,
      onRows: async (rowsWritten) => {
        reported.push(rowsWritten);
      },
    });

    expect(reported).toEqual([30, 50]);
  });

  it('aborting stops writing and rejects', async () => {
    const abortDir = mkdtempSync(join(tmpdir(), 'bodycam-gps-abort-'));
    const filePath = join(abortDir, 'aborted.xlsx');
    const controller = new AbortController();
    let closed = false;
    let batchesRead = 0;
    async function* abortAfterFirst(): AsyncGenerator<GpsPoint[]> {
      try {
        batchesRead += 1;
        yield points(2);
        controller.abort();
        batchesRead += 1;
        yield points(2, 2);
        batchesRead += 1;
        yield points(2, 4);
      } finally {
        closed = true;
      }
    }

    await expect(
      writeGpsWorkbook({
        filePath,
        meta: META,
        routeRules: RULES,
        devices: [CAM_A, CAM_B],
        readBatches: abortAfterFirst,
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(batchesRead).toBe(2);
    expect(closed).toBe(true);
    expect(existsSync(filePath)).toBe(false);
    expect(outputFor(filePath)?.closed).toBe(true);
    rmSync(abortDir, { recursive: true });
    expect(existsSync(abortDir)).toBe(false);
  });

  it('a write error rejects without crashing and leaves no file', async () => {
    const filePath = join(dir, 'missing-folder', 'gps.xlsx');

    await expect(
      writeGpsWorkbook({
        filePath,
        meta: META,
        routeRules: RULES,
        devices: [CAM_A],
        readBatches: fromBatches(new Map([[CAM_A.deviceId, [points(3)]]])),
      }),
    ).rejects.toMatchObject({ code: 'ENOENT' });
    expect(outputFor(filePath)?.closed).toBe(true);
    expect(existsSync(filePath)).toBe(false);
  });

  it('a failure while reading points rejects with that failure and leaves no file', async () => {
    const filePath = nextPath();
    const failure = new Error('database connection lost');
    async function* failingBatches(): AsyncGenerator<GpsPoint[]> {
      yield points(2);
      throw failure;
    }

    await expect(
      writeGpsWorkbook({ filePath, meta: META, routeRules: RULES, devices: [CAM_A], readBatches: failingBatches }),
    ).rejects.toBe(failure);
    expect(outputFor(filePath)?.closed).toBe(true);
    expect(existsSync(filePath)).toBe(false);
  });

  it('discards the workbook when cancellation happens as the archive starts committing', async () => {
    const filePath = nextPath();
    const exit = new AbortController();
    const reason = new Error('export cancelled during archive commit');
    const commit = vi.spyOn(ExcelJS.stream.xlsx.WorkbookWriter.prototype, 'commit').mockImplementationOnce(() => {
      exit.abort(reason);
      return new Promise<void>(() => undefined);
    });
    try {
      await expect(writeGpsWorkbook({
        filePath,
        meta: META,
        routeRules: RULES,
        devices: [CAM_A],
        readBatches: fromBatches(new Map([[CAM_A.deviceId, [points(2)]]])),
        signal: exit.signal,
      })).rejects.toBe(reason);
    } finally {
      commit.mockRestore();
    }
    expect(outputFor(filePath)?.closed).toBe(true);
    expect(existsSync(filePath)).toBe(false);
  });

  it('memory stays flat', async () => {
    const collectGarbage = exposedGarbageCollector();
    const filePath = nextPath();
    const batchSize = 10_000;
    const batchCount = 30;
    const halfway = batchCount / 2;
    let sizeHalfway = 0;
    const retainedBuffers: number[] = [];
    const rss: number[] = [];
    async function* manyBatches(): AsyncGenerator<GpsPoint[]> {
      for (let i = 0; i < batchCount; i += 1) {
        if (i === halfway) {
          sizeHalfway = statSync(filePath).size;
        }
        collectGarbage();
        const usage = process.memoryUsage();
        retainedBuffers.push(usage.arrayBuffers);
        rss.push(usage.rss);
        yield points(batchSize, i * batchSize);
      }
    }
    collectGarbage();
    const before = process.memoryUsage();

    const result = await writeGpsWorkbook({
      filePath,
      meta: META,
      routeRules: RULES,
      devices: [CAM_A],
      readBatches: manyBatches,
    });

    const after = process.memoryUsage();
    expect(result.rowCount).toBe(300_000);
    expect(after.heapUsed - before.heapUsed).toBeLessThanOrEqual(150 * MB);
    expect(Math.max(...retainedBuffers) - before.arrayBuffers).toBeLessThanOrEqual(32 * MB);
    expect(retainedBuffers[batchCount - 1] - retainedBuffers[halfway]).toBeLessThanOrEqual(16 * MB);
    expect(Math.max(...rss) - before.rss).toBeLessThanOrEqual(150 * MB);
    expect(sizeHalfway).toBeGreaterThan(MB);
    const workbook = await readBack(filePath);
    expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual(['สรุป', 'ระยะทางรายวัน', 'CAM-A']);
    expect(tableRows(workbook.worksheets[0])[1]).toEqual(['CAM-A', 'กล้องหน้า', 300_000, expect.any(String), 'ไม่', 'CAM-A']);
    expect(workbook.getWorksheet('ระยะทางรายวัน')?.rowCount).toBe(5);
  }, 120_000);
});
