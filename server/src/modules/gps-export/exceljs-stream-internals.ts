import { once, type EventEmitter } from 'node:events';
import type ExcelJS from 'exceljs';

export type StreamingWorkbook = ExcelJS.stream.xlsx.WorkbookWriter;

type DrainablePipe = EventEmitter & { _writableState: { needDrain: boolean } };

const FIRST_SHEET_ID = 1;
const RESERVED_FIRST_SHEET = Object.freeze({ reservedFirstSheet: true });

function internalsChanged(detail: string): Error {
  return new Error(`exceljs stream internals changed (${detail}); gps-workbook supports exceljs 4.4.0 only`);
}

function worksheetSlots(workbook: StreamingWorkbook): unknown[] {
  const slots = (workbook as unknown as { _worksheets?: unknown })._worksheets;
  if (!Array.isArray(slots)) {
    throw internalsChanged('WorkbookWriter._worksheets is not an array');
  }
  return slots;
}

function isDrainablePipe(value: unknown): value is DrainablePipe {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const candidate = value as { once?: unknown; _writableState?: { needDrain?: unknown } };
  return typeof candidate.once === 'function' && typeof candidate._writableState?.needDrain === 'boolean';
}

function zipEntryPipeOf(worksheet: ExcelJS.Worksheet): DrainablePipe {
  const stream = (worksheet as unknown as { stream?: { pipes?: unknown } }).stream;
  const pipe: unknown = Array.isArray(stream?.pipes) ? stream.pipes[0] : undefined;
  if (!isDrainablePipe(pipe)) {
    throw internalsChanged('the worksheet stream is not piped into a drainable zip entry');
  }
  return pipe;
}

export function reserveFirstSheetSlot(workbook: StreamingWorkbook): void {
  const slots = worksheetSlots(workbook);
  if (slots.length > FIRST_SHEET_ID) {
    throw new Error('reserveFirstSheetSlot must run before any worksheet is added');
  }
  slots[FIRST_SHEET_ID] = RESERVED_FIRST_SHEET;
}

export function addWorksheetInFirstSlot(workbook: StreamingWorkbook, name: string): ExcelJS.Worksheet {
  const slots = worksheetSlots(workbook);
  if (slots[FIRST_SHEET_ID] !== RESERVED_FIRST_SHEET) {
    throw new Error('the first sheet slot was not reserved with reserveFirstSheetSlot');
  }
  slots[FIRST_SHEET_ID] = undefined;
  const worksheet = workbook.addWorksheet(name);
  if (worksheet.id !== FIRST_SHEET_ID) {
    throw internalsChanged(`the worksheet took id ${worksheet.id} instead of the reserved first slot`);
  }
  return worksheet;
}

export async function waitForSheetDrain(worksheet: ExcelJS.Worksheet, signal: AbortSignal): Promise<void> {
  const pipe = zipEntryPipeOf(worksheet);
  if (pipe._writableState.needDrain) {
    await once(pipe, 'drain', { signal });
  }
}

export function onArchiveError(workbook: StreamingWorkbook, listener: (error: Error) => void): void {
  const zip = (workbook as unknown as { zip?: { on?: unknown } }).zip;
  if (typeof zip?.on !== 'function') {
    throw internalsChanged('WorkbookWriter.zip is not an event emitter');
  }
  (zip as EventEmitter).on('error', listener);
}
