import { createWriteStream, type WriteStream } from 'node:fs';
import { rm } from 'node:fs/promises';
import ExcelJS from 'exceljs';
import { excelDateTimeCells } from './excel-cells';
import {
  addWorksheetInFirstSlot,
  onArchiveError,
  reserveFirstSheetSlot,
  waitForSheetDrain,
  type StreamingWorkbook,
} from './exceljs-stream-internals';
import { EXCEL_MAX_DATA_ROWS, SUMMARY_SHEET_NAME, createSheetNamer } from './gps-export-rules';

export type GpsPoint = { at: Date; lat: number; lng: number };
export type WorkbookDevice = { deviceId: bigint; code: string; name: string | null };
export type WorkbookMeta = {
  fromDate: string;
  toDate: string;
  requestedByName: string;
  generatedAt: Date;
  range?: { startAt: Date; endAt: Date };
};
export type WorkbookResult = { rowCount: number; devices: { deviceId: bigint; rows: number; sheets: string[] }[] };

export type WriteGpsWorkbookInput = {
  filePath: string;
  meta: WorkbookMeta;
  devices: readonly WorkbookDevice[];
  readBatches: (device: WorkbookDevice) => AsyncIterable<GpsPoint[]>;
  onRows?: (rowsWritten: number) => Promise<void>;
  signal?: AbortSignal;
  maxDataRowsPerSheet?: number;
};

const PROGRESS_INTERVAL_MS = 2_000;
const BANGKOK_OFFSET_MS = 7 * 3_600_000;
const DEVICE_HEADER = ['วันที่', 'เวลา', 'Latitude', 'Longitude'];
const DEVICE_COLUMN_WIDTHS = [12, 10, 12, 12];
const DEVICE_AUTO_FILTER = 'A1:D1';
const SUMMARY_TITLE = 'ประวัติเส้นทาง GPS';
const SUMMARY_NOTES = [
  'เวลาเป็นเวลาประเทศไทย (UTC+7)',
  'มีเฉพาะช่วงที่กล้องจับสัญญาณ GPS ได้',
  'ตัดจุดที่กระโดดผิดปกติออกแล้ว',
  'พิกัดเป็นค่าจากกล้อง ไม่ได้ปรับเส้นแบบหน้าแผนที่',
];
const SUMMARY_TABLE_HEADER = ['รหัสกล้อง', 'ชื่อกล้อง', 'จำนวนจุด', 'ชื่อ tab'];
const SUMMARY_COLUMN_WIDTHS = [18, 30, 12, 40];
const SHEET_LIST_SEPARATOR = ', ';

const BOLD: Partial<ExcelJS.Style> = { font: { bold: true } };
const TITLE: Partial<ExcelJS.Style> = { font: { bold: true, size: 14 } };
const DATE_CELL: Partial<ExcelJS.Style> = { numFmt: 'dd/mm/yyyy' };
const TIME_CELL: Partial<ExcelJS.Style> = { numFmt: 'hh:mm:ss' };
const COORDINATE_CELL: Partial<ExcelJS.Style> = { numFmt: '0.000000' };

type DeviceOutcome = { device: WorkbookDevice; rows: number; sheets: string[] };

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function displayDay(day: string): string {
  const [year, month, date] = day.split('-');
  return `${date}/${month}/${year}`;
}

function displayBangkokTime(at: Date): string {
  const local = new Date(at.getTime() + BANGKOK_OFFSET_MS);
  const day = `${pad(local.getUTCDate())}/${pad(local.getUTCMonth() + 1)}/${local.getUTCFullYear()}`;
  return `${day} ${pad(local.getUTCHours())}:${pad(local.getUTCMinutes())}:${pad(local.getUTCSeconds())}`;
}

function styleCells(row: ExcelJS.Row, styles: readonly Partial<ExcelJS.Style>[]): void {
  styles.forEach((style, index) => {
    row.getCell(index + 1).style = style;
  });
}

function addCommittedRow(sheet: ExcelJS.Worksheet, values: unknown[], style?: Partial<ExcelJS.Style>): void {
  const row = sheet.addRow(values);
  if (style) {
    styleCells(
      row,
      values.map(() => style),
    );
  }
  row.commit();
}

function openDeviceSheet(workbook: StreamingWorkbook, name: string): ExcelJS.Worksheet {
  const sheet = workbook.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] });
  sheet.columns = DEVICE_COLUMN_WIDTHS.map((width) => ({ width }));
  sheet.autoFilter = DEVICE_AUTO_FILTER;
  addCommittedRow(sheet, DEVICE_HEADER, BOLD);
  return sheet;
}

function writeSummary(summary: ExcelJS.Worksheet, meta: WorkbookMeta, outcomes: readonly DeviceOutcome[]): void {
  summary.columns = SUMMARY_COLUMN_WIDTHS.map((width) => ({ width }));
  addCommittedRow(summary, [SUMMARY_TITLE], TITLE);
  const period = meta.range
    ? ['ช่วงวันและเวลา', `${displayBangkokTime(meta.range.startAt)} – ${displayBangkokTime(meta.range.endAt)}`]
    : ['ช่วงวันที่', `${displayDay(meta.fromDate)} – ${displayDay(meta.toDate)}`];
  addCommittedRow(summary, period);
  addCommittedRow(summary, ['ผู้ export', meta.requestedByName]);
  addCommittedRow(summary, ['สร้างไฟล์เมื่อ', displayBangkokTime(meta.generatedAt)]);
  addCommittedRow(summary, []);
  addCommittedRow(summary, ['หมายเหตุ'], BOLD);
  for (const note of SUMMARY_NOTES) {
    addCommittedRow(summary, [note]);
  }
  addCommittedRow(summary, []);
  addCommittedRow(summary, SUMMARY_TABLE_HEADER, BOLD);
  for (const outcome of outcomes) {
    addCommittedRow(summary, [
      outcome.device.code,
      outcome.device.name,
      outcome.rows,
      outcome.sheets.join(SHEET_LIST_SEPARATOR),
    ]);
  }
  summary.commit();
}

function rejectWhenAborted(signal: AbortSignal): Promise<never> {
  return new Promise((_, reject) => {
    if (signal.aborted) {
      reject(signal.reason);
      return;
    }
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  });
}

function closedOutput(output: WriteStream): Promise<void> {
  if (output.closed) {
    return Promise.resolve();
  }
  return new Promise((resolve) => output.once('close', () => resolve()));
}

async function discardOutput(output: WriteStream, filePath: string): Promise<void> {
  output.destroy();
  await closedOutput(output);
  await rm(filePath, { force: true }).catch(() => undefined);
}

async function writeSheets(
  workbook: StreamingWorkbook,
  input: WriteGpsWorkbookInput,
  stop: AbortSignal,
): Promise<WorkbookResult> {
  const maxRows = input.maxDataRowsPerSheet ?? EXCEL_MAX_DATA_ROWS;
  const nameSheet = createSheetNamer([SUMMARY_SHEET_NAME]);
  let rowCount = 0;
  let lastReportAt = Date.now();

  const reportProgress = async (): Promise<void> => {
    if (!input.onRows || Date.now() - lastReportAt < PROGRESS_INTERVAL_MS) {
      return;
    }
    lastReportAt = Date.now();
    await input.onRows(rowCount);
  };

  reserveFirstSheetSlot(workbook);
  const outcomes: DeviceOutcome[] = [];
  for (const device of input.devices) {
    const firstName = nameSheet(device.code);
    let sheet = openDeviceSheet(workbook, firstName);
    const outcome: DeviceOutcome = { device, rows: 0, sheets: [firstName] };
    let sheetRows = 0;
    for await (const batch of input.readBatches(device)) {
      stop.throwIfAborted();
      for (const point of batch) {
        if (sheetRows === maxRows) {
          sheet.commit();
          const nextName = nameSheet(firstName);
          sheet = openDeviceSheet(workbook, nextName);
          outcome.sheets.push(nextName);
          sheetRows = 0;
        }
        const { date, time } = excelDateTimeCells(point.at);
        const row = sheet.addRow([date, time, point.lat, point.lng]);
        styleCells(row, [DATE_CELL, TIME_CELL, COORDINATE_CELL, COORDINATE_CELL]);
        row.commit();
        sheetRows += 1;
        outcome.rows += 1;
        rowCount += 1;
      }
      await waitForSheetDrain(sheet, stop);
      await reportProgress();
    }
    sheet.commit();
    outcomes.push(outcome);
  }
  stop.throwIfAborted();
  writeSummary(addWorksheetInFirstSlot(workbook, SUMMARY_SHEET_NAME), input.meta, outcomes);
  await Promise.race([workbook.commit(), rejectWhenAborted(stop)]);
  return {
    rowCount,
    devices: outcomes.map(({ device, rows, sheets }) => ({ deviceId: device.deviceId, rows, sheets })),
  };
}

export async function writeGpsWorkbook(input: WriteGpsWorkbookInput): Promise<WorkbookResult> {
  input.signal?.throwIfAborted();
  const writeFailure = new AbortController();
  const failWrite = (error: Error): void => writeFailure.abort(error);
  const stop = input.signal ? AbortSignal.any([input.signal, writeFailure.signal]) : writeFailure.signal;
  const output = createWriteStream(input.filePath);
  output.on('error', failWrite);
  try {
    const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({ stream: output, useSharedStrings: false, useStyles: true });
    onArchiveError(workbook, failWrite);
    const result = await writeSheets(workbook, input, stop);
    await closedOutput(output);
    writeFailure.signal.throwIfAborted();
    return result;
  } catch (error) {
    const reason: unknown = stop.aborted ? stop.reason : error;
    await discardOutput(output, input.filePath);
    throw reason;
  }
}
