import { describe, expect, it } from 'vitest';
import { sealBindingTicket } from '../auth/device-binding/binding-ticket';
import { sealDownloadTicket } from '../evidence-export/download-ticket';
import { sealUrl } from '../streaming/url-seal';
import { guidePassOf, openGuidePass, sealGuidePass } from './guide-pass';

const KEY = Buffer.alloc(32, 7);
const NOW = new Date('2027-01-01T10:00:00Z');
const MINUTE = 60_000;
const web = { userId: 7n, device: null };
const phone = { userId: 7n, device: { id: 31n, sessionVersion: 2 } };
const at = (ms: number) => new Date(NOW.getTime() + ms);

describe('who a pass is made for', () => {
  it('a web session is the account alone', () => {
    expect(guidePassOf({ id: 7n, userDeviceId: null })).toEqual(web);
  });

  it('a phone session is the account on that phone, signed in as it is now', () => {
    expect(guidePassOf({ id: 7n, userDeviceId: 31n, userDeviceSessionVersion: 2 })).toEqual(phone);
    expect(guidePassOf({ id: 7n, userDeviceId: 31n })).toEqual({ userId: 7n, device: { id: 31n, sessionVersion: 0 } });
  });
});

describe('camera guide pass', () => {
  it.each([
    ['a web user', web],
    ['a phone', phone],
  ])('opens to who it was made for: %s', (_who, pass) => {
    expect(openGuidePass('cookie', sealGuidePass('cookie', pass, MINUTE, KEY, NOW), KEY, NOW)).toEqual(pass);
  });

  it('works until its time is up', () => {
    const sealed = sealGuidePass('ticket', phone, MINUTE, KEY, NOW);
    expect(openGuidePass('ticket', sealed, KEY, at(MINUTE))).toEqual(phone);
    expect(openGuidePass('ticket', sealed, KEY, at(MINUTE + 1))).toBeNull();
  });

  it('a ticket is not a cookie and a cookie is not a ticket', () => {
    expect(openGuidePass('cookie', sealGuidePass('ticket', phone, MINUTE, KEY, NOW), KEY, NOW)).toBeNull();
    expect(openGuidePass('ticket', sealGuidePass('cookie', phone, MINUTE, KEY, NOW), KEY, NOW)).toBeNull();
  });

  it.each([
    ['download ticket', sealDownloadTicket({ kind: 'evidence-export', exportId: 1n, userId: 7n, fileName: 'a.mp4' }, KEY, NOW)],
    ['binding ticket', sealBindingTicket({ userId: 7n, installationId: 'i', platform: 1, deviceName: null, purpose: 'login', stamp: 's' }, KEY, NOW)],
  ])('a %s opens nothing here', (_kind, foreign) => {
    expect(openGuidePass('ticket', foreign, KEY, NOW)).toBeNull();
    expect(openGuidePass('cookie', foreign, KEY, NOW)).toBeNull();
  });

  it('rejects a changed value, another key and garbage', () => {
    const sealed = sealGuidePass('cookie', web, MINUTE, KEY, NOW);
    const changed = sealed.slice(0, -2) + (sealed.endsWith('AA') ? 'BB' : 'AA');
    expect(openGuidePass('cookie', changed, KEY, NOW)).toBeNull();
    expect(openGuidePass('cookie', sealed, Buffer.alloc(32, 8), NOW)).toBeNull();
    expect(openGuidePass('cookie', 'garbage', KEY, NOW)).toBeNull();
  });

  const body = { u: '7', d: '31', v: 2, x: NOW.getTime() + MINUTE };
  it.each([
    ['null', null],
    ['text', 'fixture'],
    ['no user', { ...body, u: undefined }],
    ['a malformed user', { ...body, u: 'seven' }],
    ['no expiry', { ...body, x: undefined }],
    ['a malformed device', { ...body, d: 31 }],
    ['a device without its session version', { ...body, v: null }],
  ])('rejects a sealed body with %s', (_what, value) => {
    expect(openGuidePass('cookie', sealUrl(JSON.stringify(value), KEY, 'camera-guide-cookie'), KEY, NOW)).toBeNull();
  });

  it('accepts the same sealed body when it is complete', () => {
    expect(openGuidePass('cookie', sealUrl(JSON.stringify(body), KEY, 'camera-guide-cookie'), KEY, NOW)).toEqual(phone);
  });
});
