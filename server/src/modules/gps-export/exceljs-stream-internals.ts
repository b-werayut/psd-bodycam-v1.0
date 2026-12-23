import { once, type EventEmitter } from 'node:events';
import type ExcelJS from 'exceljs';
import { isRecord } from '../../common/validation/record';

export type StreamingWorkbook = ExcelJS.stream.xlsx.WorkbookWriter;

type DrainablePipe = EventEmitter & { _writableState: { needDrain: boolean } };

const FIRST_SHEET_ID = 1;
const RESERVED_SHEET = Object.freeze({ reservedSheet: true });

function internalsChanged(detail: string): Error {
  return new Error(`exceljs stream internals changed: ${detail}. gps-workbook supports exceljs 4.4.0 only`);
}

function worksheetSlots(workbook: StreamingWorkbook): unknown[] {
  const slots: unknown = Reflect.get(workbook, '_worksheets');
  if (!Array.isArray(slots)) {
    throw internalsChanged('WorkbookWriter._worksheets is not an array');
  }
  return slots;
}

function isDrainablePipe(value: unknown): value is DrainablePipe {
  if (!isRecord(value) || !isRecord(value._writableState)) {
    return false;
  }
  return typeof value.once === 'function' && typeof value._writableState.needDrain === 'boolean';
}

function isEventEmitter(value: unknown): value is EventEmitter {
  return isRecord(value) && typeof value.on === 'function';
}

function zipEntryPipeOf(worksheet: ExcelJS.Worksheet): DrainablePipe {
  const stream: unknown = Reflect.get(worksheet, 'stream');
  const pipe: unknown = isRecord(stream) && Array.isArray(stream.pipes) ? stream.pipes[0] : undefined;
  if (!isDrainablePipe(pipe)) {
    throw internalsChanged('the worksheet stream is not piped into a drainable zip entry');
  }
  return pipe;
}

export function reserveLeadingSheetSlots(workbook: StreamingWorkbook, count: number): void {
  const slots = worksheetSlots(workbook);
  if (slots.length > FIRST_SHEET_ID) {
    throw new Error('reserveLeadingSheetSlots must run before any worksheet is added');
  }
  for (let slot = FIRST_SHEET_ID; slot < FIRST_SHEET_ID + count; slot += 1) {
    slots[slot] = RESERVED_SHEET;
  }
}

export function addWorksheetInSlot(
  workbook: StreamingWorkbook,
  slot: number,
  name: string,
  options?: Partial<ExcelJS.AddWorksheetOptions>,
): ExcelJS.Worksheet {
  const slots = worksheetSlots(workbook);
  if (slots[slot] !== RESERVED_SHEET || slots.slice(FIRST_SHEET_ID, slot).includes(RESERVED_SHEET)) {
    throw new Error(`sheet slot ${slot} was not reserved with reserveLeadingSheetSlots, or an earlier reserved slot is still empty`);
  }
  slots[slot] = undefined;
  const worksheet = workbook.addWorksheet(name, options);
  if (worksheet.id !== slot) {
    throw internalsChanged(`the worksheet took id ${worksheet.id} instead of the reserved slot ${slot}`);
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
  const zip: unknown = Reflect.get(workbook, 'zip');
  if (!isEventEmitter(zip)) {
    throw internalsChanged('WorkbookWriter.zip is not an event emitter');
  }
  zip.on('error', listener);
}
