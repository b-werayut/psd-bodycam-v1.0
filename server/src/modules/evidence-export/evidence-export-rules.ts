import { AppException } from '../../common/errors/app-exception';
import { FUTURE_SKEW_MS, earliestRecordingFrom } from '../streaming/recording-range';
import { EXPORT_JOB_STATUS } from './export-job-status';

export const EVIDENCE_EXPORT_STATUS = EXPORT_JOB_STATUS;

export const EXPORT_TTL_MS = 24 * 3_600_000;

const BANGKOK_OFFSET_MS = 7 * 3_600_000;

const invalid = (message: string) => new AppException(400, 'INVALID_RANGE', message);

export function assertExportRange(
  startAt: Date,
  endAt: Date,
  maxMinutes: number,
  now: Date = new Date(),
): void {
  if (Number.isNaN(startAt.getTime()) || Number.isNaN(endAt.getTime())) {
    throw invalid('ช่วงเวลาที่ขอดาวน์โหลดไม่ถูกต้อง');
  }
  if (endAt.getTime() <= startAt.getTime()) {
    throw invalid('เวลาสิ้นสุดต้องมากกว่าเวลาเริ่ม');
  }
  const minutes = (endAt.getTime() - startAt.getTime()) / 60_000;
  if (minutes > maxMinutes) {
    throw invalid(
      `ดาวน์โหลดได้ครั้งละไม่เกิน ${maxMinutes} นาที แต่ขอมา ${Math.ceil(minutes)} นาที ให้แบ่งเป็นหลายช่วง`,
    );
  }
  if (endAt.getTime() > now.getTime() + FUTURE_SKEW_MS) {
    throw invalid('เวลาสิ้นสุดยังมาไม่ถึง ดาวน์โหลดภาพของเวลาในอนาคตไม่ได้');
  }
  if (startAt.getTime() < earliestRecordingFrom(now).getTime()) {
    throw invalid('ดาวน์โหลดภาพย้อนหลังได้ไม่เกิน 30 วัน');
  }
}

const TOLERATED_SHORT_SECONDS = 10;
const TOLERATED_SHORT_SHARE = 0.1;

type RequestedRange = { StartAt: Date; EndAt: Date };
type RequestedMedia = RequestedRange & { MediaSeconds: number | null };

export function requestedSecondsOf(range: RequestedRange): number {
  return (range.EndAt.getTime() - range.StartAt.getTime()) / 1000;
}

export function isIncompleteMedia(row: RequestedMedia): boolean {
  if (row.MediaSeconds === null) return false;
  const requested = requestedSecondsOf(row);
  return requested - row.MediaSeconds > Math.min(TOLERATED_SHORT_SECONDS, requested * TOLERATED_SHORT_SHARE);
}

export function isReusableExport(
  row: RequestedMedia & { Status: number; ExpiresAt: Date | null },
  now: Date = new Date(),
): boolean {
  if (row.Status === EVIDENCE_EXPORT_STATUS.QUEUED) return true;
  if (row.Status === EVIDENCE_EXPORT_STATUS.PROCESSING) return true;
  return (
    row.Status === EVIDENCE_EXPORT_STATUS.READY &&
    row.ExpiresAt !== null &&
    row.ExpiresAt.getTime() > now.getTime() &&
    !isIncompleteMedia(row)
  );
}

export function exportFileName(input: { deviceCode: string; startAt: Date }): string {
  const code = input.deviceCode.replace(/[^A-Za-z0-9-]+/g, '-').replace(/(?:^-+)|(?:-+$)/g, '');
  const iso = new Date(input.startAt.getTime() + BANGKOK_OFFSET_MS).toISOString();
  const stamp = `${iso.slice(0, 10).replace(/-/g, '')}-${iso.slice(11, 19).replace(/:/g, '')}`;
  return `${['evidence', code, stamp].filter(Boolean).join('_')}.mp4`;
}

export function segmentProgress(done: number, total: number): number {
  if (total <= 0) return 0;
  return Math.min(95, Math.floor((done / total) * 95));
}
