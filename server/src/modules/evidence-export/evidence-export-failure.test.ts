import { describe, expect, it } from 'vitest';
import { ExportFailure, failureLogReason, failureUserMessage } from './evidence-export-failure';

describe('failureLogReason', () => {
  it.each([
    ['an export failure with detail', new ExportFailure('แปลงไฟล์ไม่สำเร็จ', 'ffmpeg exit 1 at http://dss.local/a?token=x'), ': ffmpeg exit 1 at <url>'],
    ['an export failure without detail', new ExportFailure('แปลงไฟล์ไม่สำเร็จ'), ''],
    ['a plain error', new Error('socket   hang\nup'), ': socket hang up'],
    ['a thrown string', 'socket hang up', ''],
  ])('%s', (_case, error, expected) => {
    expect(failureLogReason(error)).toBe(expected);
  });
});

describe('failureUserMessage', () => {
  it('keeps a Thai export failure message and falls back for anything else', () => {
    expect(failureUserMessage(new ExportFailure('ไม่พบไฟล์บันทึก', 'no recordings'), 'fallback')).toBe('ไม่พบไฟล์บันทึก');
    expect(failureUserMessage(new ExportFailure('vendor said no'), 'fallback')).toBe('fallback');
    expect(failureUserMessage(new Error('ไม่พบไฟล์บันทึก'), 'fallback')).toBe('fallback');
  });
});
