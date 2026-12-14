(globalThis as unknown as { process: { env: Record<string, string> } }).process.env.TZ = 'America/New_York';

import { describe, expect, it } from 'vitest';

import { bangkokLocalInput, dayRange, recordingDatesFromParams } from './evidenceRange';

describe('Bangkok range field under a non-Bangkok zone', () => {
  it('runs in another zone', () => {
    expect(new Date('2026-11-26T12:00:00Z').getHours()).not.toBe(19);
  });

  it('shows an instant as Bangkok wall time with seconds', () => {
    expect(bangkokLocalInput('2026-11-26T17:40:00Z')).toBe('2026-11-27T00:40:00');
    expect(bangkokLocalInput(new Date('2026-11-26T17:40:07Z'))).toBe('2026-11-27T00:40:07');
  });

  it('resolves the chosen Bangkok calendar day independently of the host zone', () => {
    const now = new Date('2026-11-26T17:40:00Z');
    expect(recordingDatesFromParams(new URLSearchParams('date=2026-11-27'), now)).toEqual({ fromDay: '2026-11-27', toDay: '2026-11-27' });
    expect(recordingDatesFromParams(new URLSearchParams(), now)).toBeNull();
    expect(recordingDatesFromParams(new URLSearchParams({ from: '2026-11-25T18:00:00Z' }), now)).toEqual({ fromDay: '2026-11-26', toDay: '2026-11-26' });
    expect(dayRange('2026-11-26', now)).toEqual({ from: '2026-11-25T17:00:00.000Z', to: '2026-11-26T17:00:00.000Z' });
    expect(dayRange('2026-11-27', now).to).toBe(now.toISOString());
  });
});
