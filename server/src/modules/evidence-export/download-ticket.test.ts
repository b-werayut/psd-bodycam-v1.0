import { describe, expect, it } from 'vitest';
import { sealUrl } from '../streaming/url-seal';
import { openDownloadTicket, sealDownloadTicket } from './download-ticket';

const KEY = Buffer.alloc(32, 7);
const NOW = new Date('2026-11-26T10:00:00Z');
const FILE_NAME = 'ตรวจพื้นที่_2026-11-26.mp4';

describe('download ticket', () => {
  it('round trips', () => {
    const t = sealDownloadTicket({ kind: 'evidence-export', exportId: 42n, userId: 7n, fileName: FILE_NAME }, KEY, NOW);
    expect(openDownloadTicket(t, 'evidence-export', KEY, new Date(NOW.getTime() + 30_000))).toEqual({ exportId: 42n, userId: 7n, fileName: FILE_NAME });
  });
  it('is reusable inside 60 s and dead after', () => {
    const t = sealDownloadTicket({ kind: 'evidence-export', exportId: 42n, userId: 7n, fileName: FILE_NAME }, KEY, NOW);
    expect(openDownloadTicket(t, 'evidence-export', KEY, new Date(NOW.getTime() + 60_000))).not.toBeNull();
    expect(openDownloadTicket(t, 'evidence-export', KEY, new Date(NOW.getTime() + 61_000))).toBeNull();
  });
  it('rejects tampered, wrong key and garbage', () => {
    const t = sealDownloadTicket({ kind: 'evidence-export', exportId: 42n, userId: 7n, fileName: FILE_NAME }, KEY, NOW);
    const bad = t.slice(0, -2) + (t.endsWith('AA') ? 'BB' : 'AA');
    expect(openDownloadTicket(bad, 'evidence-export', KEY, NOW)).toBeNull();
    expect(openDownloadTicket(t, 'evidence-export', Buffer.alloc(32, 8), NOW)).toBeNull();
    expect(openDownloadTicket('xyz', 'evidence-export', KEY, NOW)).toBeNull();
  });
  it('ticket of another kind does not open', () => {
    const g = sealDownloadTicket({ kind: 'gps-export', exportId: 42n, userId: 7n, fileName: FILE_NAME }, KEY, NOW);
    const e = sealDownloadTicket({ kind: 'evidence-export', exportId: 42n, userId: 7n, fileName: FILE_NAME }, KEY, NOW);
    expect(openDownloadTicket(g, 'evidence-export', KEY, NOW)).toBeNull();
    expect(openDownloadTicket(e, 'gps-export', KEY, NOW)).toBeNull();
    expect(openDownloadTicket(g, 'gps-export', KEY, NOW)).not.toBeNull();
  });
  it('ticket without a kind does not open', () => {
    const body = { e: '42', u: '7', f: FILE_NAME, x: NOW.getTime() + 60_000 };
    const t = sealUrl(JSON.stringify(body), KEY);
    expect(openDownloadTicket(t, 'evidence-export', KEY, NOW)).toBeNull();
  });
});

describe('download ticket payload validation', () => {
  const valid = { k: 'evidence-export', e: '42', u: '7', f: FILE_NAME, x: NOW.getTime() + 30_000 };

  it.each([
    ['null payload', null],
    ['non-object payload', 'fixture'],
    ['missing expiry', { ...valid, x: undefined }],
    ['non-numeric expiry', { ...valid, x: 'tomorrow' }],
    ['missing export identifier', { ...valid, e: undefined }],
    ['numeric export identifier', { ...valid, e: 42 }],
    ['malformed export identifier', { ...valid, e: 'invalid' }],
    ['missing user identifier', { ...valid, u: undefined }],
    ['numeric user identifier', { ...valid, u: 7 }],
    ['malformed user identifier', { ...valid, u: 'invalid' }],
    ['missing filename', { ...valid, f: undefined }],
    ['numeric filename', { ...valid, f: 9 }],
  ])('rejects a signed ticket with %s', (_label, payload) => {
    expect(openDownloadTicket(sealUrl(JSON.stringify(payload), KEY), 'evidence-export', KEY, NOW)).toBeNull();
  });
});
