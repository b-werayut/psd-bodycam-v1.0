import { PassThrough } from 'node:stream';
import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import {
  addWorksheetInSlot,
  onArchiveError,
  reserveLeadingSheetSlots,
  waitForSheetDrain,
  type StreamingWorkbook,
} from './exceljs-stream-internals';

const INTERNALS_CHANGED = /exceljs stream internals changed/;

function inMemoryWorkbook(): { workbook: StreamingWorkbook; bytes: () => ArrayBuffer; receivedBytes: () => number } {
  const output = new PassThrough();
  const chunks: Buffer[] = [];
  output.on('data', (chunk: Buffer) => chunks.push(chunk));
  const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({ stream: output, useSharedStrings: false, useStyles: true });
  return {
    workbook,
    bytes: () => new Uint8Array(Buffer.concat(chunks)).buffer,
    receivedBytes: () => chunks.reduce((total, chunk) => total + chunk.length, 0),
  };
}

function writeRows(sheet: ExcelJS.Worksheet, count: number): void {
  for (let i = 0; i < count; i += 1) {
    sheet.addRow([i, i / 7, `row ${i}`]).commit();
  }
}

describe('leading sheet slots', () => {
  it('puts sheets added last into the reserved leading tabs, in slot order', async () => {
    const { workbook, bytes } = inMemoryWorkbook();
    reserveLeadingSheetSlots(workbook, 2);
    const device = workbook.addWorksheet('CAM-A');
    writeRows(device, 3);
    device.commit();
    const summary = addWorksheetInSlot(workbook, 1, 'สรุป');
    summary.addRow(['total', 3]).commit();
    summary.commit();
    const daily = addWorksheetInSlot(workbook, 2, 'ระยะทางรายวัน');
    daily.addRow(['CAM-A', 1.5]).commit();
    daily.commit();
    await workbook.commit();

    expect([summary.id, daily.id, device.id]).toEqual([1, 2, 3]);
    const readBack = new ExcelJS.Workbook();
    await readBack.xlsx.load(bytes());
    expect(readBack.worksheets.map((sheet) => sheet.name)).toEqual(['สรุป', 'ระยะทางรายวัน', 'CAM-A']);
    expect(readBack.getWorksheet('สรุป')?.getCell('B1').value).toBe(3);
    expect(readBack.getWorksheet('ระยะทางรายวัน')?.getCell('B1').value).toBe(1.5);
    expect(readBack.getWorksheet('CAM-A')?.rowCount).toBe(3);
  });

  it('refuses to reserve after a worksheet was added', () => {
    const { workbook } = inMemoryWorkbook();
    workbook.addWorksheet('CAM-A');
    expect(() => reserveLeadingSheetSlots(workbook, 2)).toThrow(/before any worksheet is added/);
  });

  it('refuses to fill a slot that was not reserved, or a later slot before an earlier one', () => {
    const { workbook } = inMemoryWorkbook();
    expect(() => addWorksheetInSlot(workbook, 1, 'สรุป')).toThrow(/not reserved/);
    reserveLeadingSheetSlots(workbook, 2);
    expect(() => addWorksheetInSlot(workbook, 2, 'ระยะทางรายวัน')).toThrow(/earlier reserved slot is still empty/);
    expect(() => addWorksheetInSlot(workbook, 3, 'CAM-A')).toThrow(/not reserved/);
  });

  it('rejects an ExcelJS writer that puts a sheet in an unexpected slot', () => {
    const workbook = {
      _worksheets: [],
      addWorksheet: () => ({ id: 2 }),
    } as unknown as StreamingWorkbook;
    reserveLeadingSheetSlots(workbook, 1);

    expect(() => addWorksheetInSlot(workbook, 1, 'สรุป')).toThrow(/worksheet took id 2 instead of the reserved slot 1/);
  });
});

describe('waitForSheetDrain', () => {
  it('returns once the zip has taken the rows written so far', async () => {
    const { workbook, receivedBytes } = inMemoryWorkbook();
    const sheet = workbook.addWorksheet('CAM-A');
    writeRows(sheet, 20_000);
    expect(receivedBytes()).toBe(0);

    await waitForSheetDrain(sheet, new AbortController().signal);

    expect(receivedBytes()).toBeGreaterThan(100_000);
    sheet.commit();
    await workbook.commit();
  });

  it('stops waiting when the signal aborts while an earlier entry holds the zip', async () => {
    const { workbook } = inMemoryWorkbook();
    workbook.addWorksheet('held open');
    const queued = workbook.addWorksheet('queued');
    writeRows(queued, 20_000);

    await expect(waitForSheetDrain(queued, AbortSignal.timeout(50))).rejects.toMatchObject({ name: 'AbortError' });
  });
});

describe('onArchiveError', () => {
  it('hands archive errors to the listener instead of throwing', async () => {
    const { workbook } = inMemoryWorkbook();
    const errors: Error[] = [];
    onArchiveError(workbook, (error) => errors.push(error));
    workbook.addWorksheet('CAM-A').commit();
    await workbook.commit();

    workbook.addWorksheet('after commit');

    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({ code: 'QUEUECLOSED' });
  });
});

describe('missing internals', () => {
  it('fails fast with a clear error', async () => {
    const notAWriter = {} as StreamingWorkbook;
    expect(() => reserveLeadingSheetSlots(notAWriter, 2)).toThrow(INTERNALS_CHANGED);
    expect(() => addWorksheetInSlot(notAWriter, 1, 'สรุป')).toThrow(INTERNALS_CHANGED);
    expect(() => onArchiveError(notAWriter, () => undefined)).toThrow(INTERNALS_CHANGED);
    const plainSheet = new ExcelJS.Workbook().addWorksheet('CAM-A');
    await expect(waitForSheetDrain(plainSheet, new AbortController().signal)).rejects.toThrow(INTERNALS_CHANGED);
  });
});
