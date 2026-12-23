import { createWriteStream, type WriteStream } from 'node:fs';
import { rm } from 'node:fs/promises';
import ExcelJS from 'exceljs';
import type { RouteRules } from '../tracking/route-builder';
import { DailyDistance, type DayDistance } from './daily-distance';
import { excelDateTimeCells } from './excel-cells';
import {
  addWorksheetInSlot,
  onArchiveError,
  reserveLeadingSheetSlots,
  waitForSheetDrain,
  type StreamingWorkbook,
} from './exceljs-stream-internals';
import { DAILY_DISTANCE_SHEET_NAME, EXCEL_MAX_DATA_ROWS, SUMMARY_SHEET_NAME, createSheetNamer } from './gps-export-rules';
import { distanceText, durationText } from './workbook-text';
import type { DeviceId } from '../../db/ids';

export type GpsPoint = { at: Date; lat: number; lng: number };
export type WorkbookDevice = { deviceId: DeviceId; code: string; name: string | null };
export type WorkbookMeta = {
  fromDate: string;
  toDate: string;
  requestedByName: string;
  generatedAt: Date;
  range?: { startAt: Date; endAt: Date };
};
export type WorkbookResult = { rowCount: number; devices: { deviceId: DeviceId; rows: number; sheets: string[] }[] };

export type WriteGpsWorkbookInput = {
  filePath: string;
  meta: WorkbookMeta;
  devices: readonly WorkbookDevice[];
  routeRules: RouteRules;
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
const summaryNotes = (gapSeconds: number) => [
  'เวลาเป็นเวลาประเทศไทย (UTC+7)',
  'มีเฉพาะช่วงที่กล้องจับสัญญาณ GPS ได้',
  'ตัดจุดที่กระโดดผิดปกติออกแล้ว',
  'พิกัดเป็นค่าจากกล้อง ไม่ได้ปรับเส้นแบบหน้าแผนที่',
  'ระยะทางคิดด้วยกฎเดียวกับหน้าแผนที่: ต่อเส้นตรงระหว่างจุด ไม่นับ GPS ที่แกว่งตอนจอด และไม่ได้ปรับตามถนน',
  'ระยะทางแสดงเป็นกิโลเมตร (กม.) และเมตร (ม.) ปัดเศษเป็นเมตร',
  `ค่าประมาณ "ใช่" = มีช่วงที่ GPS ขาดหายนานกว่า ${durationText(gapSeconds)} ช่วงนั้นนับเป็นเส้นตรงจากจุดก่อนขาดถึงจุดที่กลับมา ระยะจริงจึงอาจมากกว่าที่แสดง`,
  'ค่าประมาณ "ไม่" = ระยะทางคิดจากจุด GPS ครบทุกช่วง ขาดสัญญาณขณะจอดอยู่ที่เดิมไม่นับเป็นค่าประมาณ',
  'ค่าประมาณในตารางสรุปเป็น "ใช่" เมื่อมีวันใดวันหนึ่งของกล้องนั้นเป็นค่าประมาณ',
  'ระยะทางรายวันตัดตามวันเวลาไทย เส้นที่วิ่งข้ามเที่ยงคืนนับในวันถัดไป ยอดรวมต่อกล้องเท่ากับผลรวมรายวัน',
  'ระยะทางเป็นของกล้องที่ติดตัวคน ไม่ใช่ของรถ คนที่นั่งรถคันเดียวกันจะได้ระยะใกล้กัน',
];
const SUMMARY_TABLE_HEADER = ['รหัสกล้อง', 'ชื่อกล้อง', 'จำนวนจุด', 'ระยะทางรวม', 'ค่าประมาณ', 'ชื่อ tab'];
const SUMMARY_COLUMN_WIDTHS = [18, 30, 12, 18, 10, 40];
const DAILY_HEADER = ['รหัสกล้อง', 'ชื่อกล้อง', 'วันที่', 'ระยะทาง', 'ค่าประมาณ', 'จำนวนจุด', 'จุดแรก', 'จุดสุดท้าย'];
const DAILY_COLUMN_WIDTHS = [18, 30, 12, 18, 10, 10, 10, 10];
const DAILY_AUTO_FILTER = 'A1:H1';
const APPROX_YES = 'ใช่';
const APPROX_NO = 'ไม่';
const SHEET_LIST_SEPARATOR = ', ';

const BOLD: Partial<ExcelJS.Style> = { font: { bold: true } };
const TITLE: Partial<ExcelJS.Style> = { font: { bold: true, size: 14 } };
const DATE_CELL: Partial<ExcelJS.Style> = { numFmt: 'dd/mm/yyyy' };
const TIME_CELL: Partial<ExcelJS.Style> = { numFmt: 'hh:mm:ss' };
const COORDINATE_CELL: Partial<ExcelJS.Style> = { numFmt: '0.000000' };
const DISTANCE_CELL: Partial<ExcelJS.Style> = { alignment: { horizontal: 'right' } };
const PLAIN_CELL: Partial<ExcelJS.Style> = {};
const FROZEN_HEADER: Partial<ExcelJS.AddWorksheetOptions> = { views: [{ state: 'frozen', ySplit: 1 }] };

type DeviceOutcome = { device: WorkbookDevice; rows: number; sheets: string[]; days: DayDistance[] };

function totalMeters(days: readonly DayDistance[]): number {
  return days.reduce((sum, day) => sum + Math.round(day.distanceM), 0);
}

const approxText = (approx: boolean) => (approx ? APPROX_YES : APPROX_NO);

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
  const sheet = workbook.addWorksheet(name, FROZEN_HEADER);
  sheet.columns = DEVICE_COLUMN_WIDTHS.map((width) => ({ width }));
  sheet.autoFilter = DEVICE_AUTO_FILTER;
  addCommittedRow(sheet, DEVICE_HEADER, BOLD);
  return sheet;
}

function writeDailyDistances(sheet: ExcelJS.Worksheet, outcomes: readonly DeviceOutcome[]): void {
  sheet.columns = DAILY_COLUMN_WIDTHS.map((width) => ({ width }));
  sheet.autoFilter = DAILY_AUTO_FILTER;
  addCommittedRow(sheet, DAILY_HEADER, BOLD);
  for (const outcome of outcomes) {
    for (const day of outcome.days) {
      const first = excelDateTimeCells(day.firstAt);
      const row = sheet.addRow([
        outcome.device.code,
        outcome.device.name,
        first.date,
        distanceText(day.distanceM),
        approxText(day.approx),
        day.points,
        first.time,
        excelDateTimeCells(day.lastAt).time,
      ]);
      styleCells(row, [PLAIN_CELL, PLAIN_CELL, DATE_CELL, DISTANCE_CELL, PLAIN_CELL, PLAIN_CELL, TIME_CELL, TIME_CELL]);
      row.commit();
    }
  }
  sheet.commit();
}

function writeSummary(
  summary: ExcelJS.Worksheet,
  meta: WorkbookMeta,
  gapSeconds: number,
  outcomes: readonly DeviceOutcome[],
): void {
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
  for (const note of summaryNotes(gapSeconds)) {
    addCommittedRow(summary, [note]);
  }
  addCommittedRow(summary, []);
  addCommittedRow(summary, SUMMARY_TABLE_HEADER, BOLD);
  for (const outcome of outcomes) {
    const row = summary.addRow([
      outcome.device.code,
      outcome.device.name,
      outcome.rows,
      distanceText(totalMeters(outcome.days)),
      approxText(outcome.days.some((day) => day.approx)),
      outcome.sheets.join(SHEET_LIST_SEPARATOR),
    ]);
    row.getCell(4).style = DISTANCE_CELL;
    row.commit();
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
  const nameSheet = createSheetNamer([SUMMARY_SHEET_NAME, DAILY_DISTANCE_SHEET_NAME]);
  let rowCount = 0;
  let lastReportAt = Date.now();

  const reportProgress = async (): Promise<void> => {
    if (!input.onRows || Date.now() - lastReportAt < PROGRESS_INTERVAL_MS) {
      return;
    }
    lastReportAt = Date.now();
    await input.onRows(rowCount);
  };

  reserveLeadingSheetSlots(workbook, 2);
  const outcomes: DeviceOutcome[] = [];
  for (const device of input.devices) {
    const firstName = nameSheet(device.code);
    let sheet = openDeviceSheet(workbook, firstName);
    const outcome: DeviceOutcome = { device, rows: 0, sheets: [firstName], days: [] };
    const distance = new DailyDistance(input.routeRules);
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
        distance.add(point);
        sheetRows += 1;
        outcome.rows += 1;
        rowCount += 1;
      }
      await waitForSheetDrain(sheet, stop);
      await reportProgress();
    }
    sheet.commit();
    outcome.days = distance.finish();
    outcomes.push(outcome);
  }
  stop.throwIfAborted();
  writeSummary(addWorksheetInSlot(workbook, 1, SUMMARY_SHEET_NAME), input.meta, input.routeRules.gapSeconds, outcomes);
  writeDailyDistances(addWorksheetInSlot(workbook, 2, DAILY_DISTANCE_SHEET_NAME, FROZEN_HEADER), outcomes);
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
