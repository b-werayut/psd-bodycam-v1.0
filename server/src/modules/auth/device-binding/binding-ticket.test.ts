import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { sealDownloadTicket } from '../../evidence-export/download-ticket';
import { sealUrl } from '../../streaming/url-seal';
import { BINDING_TICKET_TTL_MS, credentialStamp, openBindingTicket, sealBindingTicket } from './binding-ticket';

const key = randomBytes(32);
const now = new Date('2026-12-15T12:00:00.000Z');
const payload = { userId: 42n, installationId: 'abc-123', platform: 1 as const, deviceName: 'Galaxy A54', purpose: 'login' as const, stamp: 'st-1' };

describe('binding ticket', () => {
  it('opens to the sealed payload before it expires', () => {
    const ticket = sealBindingTicket(payload, key, now);
    expect(openBindingTicket(ticket, key, new Date(now.getTime() + BINDING_TICKET_TTL_MS - 1))).toEqual(payload);
  });

  it('keeps a null device name and the activation purpose', () => {
    const ticket = sealBindingTicket({ ...payload, deviceName: null, purpose: 'activation' }, key, now);
    expect(openBindingTicket(ticket, key, now)).toEqual({ ...payload, deviceName: null, purpose: 'activation' });
  });

  it('is null after ten minutes', () => {
    expect(BINDING_TICKET_TTL_MS).toBe(600_000);
    const ticket = sealBindingTicket(payload, key, now);
    expect(openBindingTicket(ticket, key, new Date(now.getTime() + BINDING_TICKET_TTL_MS + 1))).toBeNull();
  });

  it('is null for a ticket of another kind', () => {
    const download = sealDownloadTicket({ kind: 'gps-export', exportId: 1n, userId: 42n, fileName: 'a.xlsx' }, key, now);
    expect(openBindingTicket(download, key, now)).toBeNull();
  });

  it('is null for garbage or another key', () => {
    expect(openBindingTicket('garbage', key, now)).toBeNull();
    expect(openBindingTicket(sealBindingTicket(payload, randomBytes(32), now), key, now)).toBeNull();
  });

  it.each(['null', '42', '"text"'])('is null when the sealed body is %s', (body) => {
    expect(openBindingTicket(sealUrl(body, key, 'device-binding'), key, now)).toBeNull();
  });

  it('is null when the sealed stamp is missing', () => {
    const ticket = sealBindingTicket({ ...payload, stamp: undefined as unknown as string }, key, now);
    expect(openBindingTicket(ticket, key, now)).toBeNull();
  });
});

describe('credential stamp', () => {
  const credentials = { passwordHash: 'pw-hash', pinHash: 'pin-hash', azureObjectId: null };

  it('is the same for the same credentials', () => {
    expect(credentialStamp(credentials)).toBe(credentialStamp({ ...credentials }));
  });

  it('changes when the password, the PIN or the Microsoft link changes', () => {
    const stamp = credentialStamp(credentials);
    expect(credentialStamp({ ...credentials, passwordHash: null })).not.toBe(stamp);
    expect(credentialStamp({ ...credentials, pinHash: 'pin-hash-2' })).not.toBe(stamp);
    expect(credentialStamp({ ...credentials, azureObjectId: 'oid' })).not.toBe(stamp);
  });

  it('does not contain the hashes it is made from', () => {
    expect(credentialStamp(credentials)).not.toContain('pw-hash');
  });
});
