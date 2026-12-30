import { describe, expect, it } from 'vitest';
import { AppException } from '../../common/errors/app-exception';
import {
  EXCEL_MAX_DATA_ROWS,
  GPS_EXPORT_KEEP_READY_PER_USER,
  GPS_EXPORT_MAX_DEVICES,
  GPS_EXPORT_STATUS,
  GPS_EXPORT_TTL_MS,
  SUMMARY_SHEET_NAME,
  byDeviceCode,
  createSheetNamer,
  earliestExportDay,
  gpsExportFileName,
  parseExportDays,
  parseExportInstants,
  writeProgress,
} from './gps-export-rules';

const NOW = new Date('2026-12-03T05:00:00Z');

function rangeError(run: () => unknown): AppException {
  try {
    run();
  } catch (error) {
    return error as AppException;
  }
  throw new Error('did not throw');
}

describe('constants', () => {
  it('exposes the agreed values', () => {
    expect(GPS_EXPORT_STATUS).toEqual({ QUEUED: 1, PROCESSING: 2, READY: 3, FAILED: 4, EXPIRED: 5 });
    expect(GPS_EXPORT_MAX_DEVICES).toBe(30);
    expect(GPS_EXPORT_TTL_MS).toBe(24 * 3_600_000);
    expect(GPS_EXPORT_KEEP_READY_PER_USER).toBe(3);
    expect(EXCEL_MAX_DATA_ROWS).toBe(1_048_575);
    expect(SUMMARY_SHEET_NAME).toBe('สรุป');
  });
});

describe('earliestExportDay', () => {
  it('subtracts three calendar months in Bangkok', () => {
    expect(earliestExportDay(NOW)).toBe('2026-09-03');
    expect(earliestExportDay(new Date('2026-05-31T05:00:00Z'))).toBe('2026-02-28');
    expect(earliestExportDay(new Date('2028-05-31T05:00:00Z'))).toBe('2028-02-29');
    expect(earliestExportDay(new Date('2026-12-02T18:00:00Z'))).toBe('2026-09-03');
  });
});

describe('parseExportDays', () => {
  it('maps days to Bangkok midnight instants', () => {
    const range = parseExportDays('2026-09-03', '2026-12-03', NOW);
    expect(range.fromDate).toBe('2026-09-03');
    expect(range.toDate).toBe('2026-12-03');
    expect(range.startAt.toISOString()).toBe('2026-09-02T17:00:00.000Z');
    expect(range.endAt.toISOString()).toBe('2026-12-03T17:00:00.000Z');
  });

  it.each([
    ['2026-9-3', '2026-12-03', 'วันที่ไม่ถูกต้อง'],
    ['2026-02-30', '2026-12-03', 'วันที่ไม่ถูกต้อง'],
    ['2026-12-03', '2026-12-02', 'วันเริ่มต้องไม่หลังวันสิ้นสุด'],
    ['2026-12-03', '2026-12-04', 'เลือกวันในอนาคตไม่ได้'],
    ['2026-09-02', '2026-12-03', 'ย้อนหลังได้ไม่เกิน 3 เดือน เริ่มได้ตั้งแต่ 03/09/2026'],
  ])('rejects %s..%s', (from, to, message) => {
    const error = rangeError(() => parseExportDays(from, to, NOW));
    expect(error).toBeInstanceOf(AppException);
    expect(error.getStatus()).toBe(400);
    expect(error.code).toBe('INVALID_RANGE');
    expect(error.message).toBe(message);
  });
});

describe('parseExportInstants', () => {
  it('preserves exact instants and names the range in Bangkok calendar days', () => {
    const range = parseExportInstants('2026-12-01T17:00:15.000Z', '2026-12-02T17:00:00.000Z', NOW);
    expect(range).toEqual({
      startAt: new Date('2026-12-01T17:00:15.000Z'),
      endAt: new Date('2026-12-02T17:00:00.000Z'),
      fromDate: '2026-12-02',
      toDate: '2026-12-02',
    });
  });

  it.each([
    ['2026-11-31T00:00:00.000Z', '2026-12-03T04:00:00.000Z'],
    ['2026-12-03T04:00:00.000Z', '2026-12-03T03:00:00.000Z'],
    ['2026-12-03T04:00:00.000Z', '2026-12-03T04:00:00.000Z'],
    ['2026-12-03T04:00:00.000Z', '2026-12-03T05:00:00.001Z'],
    ['2026-09-02T16:59:59.999Z', '2026-12-03T04:00:00.000Z'],
  ])('rejects invalid, empty, future or expired bounds %s..%s', (start, end) => {
    expect(rangeError(() => parseExportInstants(start, end, NOW)).code).toBe('INVALID_RANGE');
  });

  it('honors the UTC partition cutoff when it is later than Bangkok midnight', () => {
    const now = new Date('2026-12-01T03:00:00.000Z');
    const end = '2026-09-01T00:01:00.000Z';
    expect(rangeError(() => parseExportInstants('2026-08-31T23:59:59.999Z', end, now)).code).toBe('INVALID_RANGE');
    expect(parseExportInstants('2026-09-01T00:00:00.000Z', end, now).fromDate).toBe('2026-09-01');
  });

  it.each([
    ['2026-12-03T04:00:00Z', '2026-12-03T04:30:00.000Z'],
    ['2026-12-03T04:00:00.000Z', '2026-12-03 04:30'],
    ['2026-12-03T11:00:00.000+07:00', '2026-12-03T04:30:00.000Z'],
  ])('rejects instants that are not UTC ISO strings with milliseconds %s..%s', (start, end) => {
    expect(rangeError(() => parseExportInstants(start, end, NOW)).code).toBe('INVALID_RANGE');
  });
});

describe('createSheetNamer', () => {
  it('stays unique case-insensitively', () => {
    const name = createSheetNamer(['สรุป']);
    const long = 'A'.repeat(40);
    expect(name('CAM:01')).toBe('CAM01');
    expect(name('CAM/01')).toBe('CAM01 (2)');
    expect(name('cam?01')).toBe('cam01 (3)');
    expect(name('สรุป')).toBe('สรุป (2)');
    expect(name('')).toBe('กล้อง');
    expect(name("'X'")).toBe('X');
    const truncated = name(long);
    expect(truncated).toBe('A'.repeat(31));
  });

  it('falls back to the default name when only quotes and spaces are left', () => {
    expect(createSheetNamer([])("' '")).toBe('กล้อง');
  });

  it('keeps names within 31 characters without forbidden characters', () => {
    const name = createSheetNamer([]);
    for (const wanted of ['[a]:b*c?d/e\\f', 'x'.repeat(100), 'x'.repeat(100)]) {
      const result = name(wanted);
      expect(result.length).toBeLessThanOrEqual(31);
      expect(Array.from('[]:*?/\\').some((char) => result.includes(char))).toBe(false);
    }
  });

  it('never ends a truncated name with a space or quote or splits a surrogate pair', () => {
    const name = createSheetNamer([]);
    expect(name(`${'A'.repeat(30)} B`)).toBe('A'.repeat(30));
    expect(name(`${'C'.repeat(30)}'D`)).toBe('C'.repeat(30));
    expect(name(`${'E'.repeat(30)}😀`)).toBe('E'.repeat(30));
    const suffixed = createSheetNamer([]);
    const base = `${'F'.repeat(26)} G${'H'.repeat(10)}`;
    suffixed(base);
    expect(suffixed(base)).toBe(`${'F'.repeat(26)} (2)`);
  });

  it('truncates a colliding 31 character name to fit the suffix', () => {
    const name = createSheetNamer([]);
    const long = 'B'.repeat(31);
    expect(name(long)).toBe(long);
    const second = name(long);
    expect(second).toBe(`${'B'.repeat(27)} (2)`);
    expect(second.length).toBe(31);
  });
});

describe('gpsExportFileName', () => {
  it('omits the code for several cameras', () => {
    expect(
      gpsExportFileName({ fromDate: '2026-09-03', toDate: '2026-12-03', deviceCodes: ['A', 'B'] }),
    ).toBe('gps-history_20260903-20261203.xlsx');
  });

  it('includes a sanitised code for one camera', () => {
    expect(
      gpsExportFileName({ fromDate: '2026-09-03', toDate: '2026-12-03', deviceCodes: ['SIM 0001/x'] }),
    ).toBe('gps-history_SIM-0001-x_20260903-20261203.xlsx');
  });
});

describe('gpsExportFileName ascii', () => {
  const span = { fromDate: '2026-09-03', toDate: '2026-12-03' };

  it('drops non-ascii characters from the code', () => {
    expect(gpsExportFileName({ ...span, deviceCodes: ['กล้อง-01'] })).toBe('gps-history_01_20260903-20261203.xlsx');
  });

  it('leaves no dash or dot at either end of the code', () => {
    expect(gpsExportFileName({ ...span, deviceCodes: ['.(cam.01).'] })).toBe('gps-history_cam.01_20260903-20261203.xlsx');
  });

  it('falls back to the no-code form when nothing safe remains', () => {
    expect(gpsExportFileName({ ...span, deviceCodes: ['กล้อง'] })).toBe('gps-history_20260903-20261203.xlsx');
    expect(gpsExportFileName({ ...span, deviceCodes: ['/\\:*?'] })).toBe('gps-history_20260903-20261203.xlsx');
  });
});

describe('byDeviceCode', () => {
  it('orders by code unit, then by id', () => {
    const devices = [
      { deviceId: 4n, code: 'sim-1' },
      { deviceId: 3n, code: 'SIM-9' },
      { deviceId: 2n, code: 'SIM-10' },
      { deviceId: 5n, code: 'SIM-10' },
      { deviceId: 1n, code: 'SIM-10' },
    ];
    expect(devices.sort(byDeviceCode).map((d) => d.deviceId)).toEqual([1n, 2n, 5n, 3n, 4n]);
  });
});

describe('writeProgress', () => {
  it('stays between 0 and 99', () => {
    expect(writeProgress(0, 0)).toBe(0);
    expect(writeProgress(50, 100)).toBe(49);
    expect(writeProgress(100, 100)).toBe(99);
    expect(writeProgress(150, 100)).toBe(99);
  });
});
