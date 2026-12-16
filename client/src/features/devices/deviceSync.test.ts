import { describe, expect, it } from 'vitest';

import type { DeviceSyncResult } from './devices.api';
import { shouldToastAutoSync, syncChanges, syncSummary, syncTone } from './deviceSync';

const base: DeviceSyncResult = {
  vendorTotal: 3, complete: true, created: 0, updated: 0, missing: 0, reappeared: 0, skipped: 0,
  createdCodes: [], missingCodes: [], reappearedCodes: [], skippedItems: [],
};

describe('syncChanges', () => {
  it('lists only the counts that changed, in a fixed order', () => {
    expect(syncChanges({ ...base, created: 2, missing: 1, skipped: 3 })).toEqual([
      { key: 'devices.sync.created', n: 2 },
      { key: 'devices.sync.missing', n: 1 },
      { key: 'devices.sync.skipped', n: 3 },
    ]);
  });

  it('is empty when nothing changed', () => {
    expect(syncChanges(base)).toEqual([]);
  });
});

describe('syncTone', () => {
  it('warns when a camera went missing or the list was partial', () => {
    expect(syncTone(base)).toBe('success');
    expect(syncTone({ ...base, missing: 1 })).toBe('warning');
    expect(syncTone({ ...base, complete: false })).toBe('warning');
  });
});

describe('syncSummary', () => {
  it('lists the changes, or says nothing changed', () => {
    expect(syncSummary({ ...base, created: 1 })).toEqual([{ key: 'devices.sync.created', n: 1 }]);
    expect(syncSummary(base)).toEqual([{ key: 'devices.sync.noChanges', n: 0 }]);
  });

  it('adds the partial-list warning when DSS sent an incomplete list', () => {
    expect(syncSummary({ ...base, complete: false })).toEqual([
      { key: 'devices.sync.noChanges', n: 0 },
      { key: 'devices.sync.incomplete', n: 0 },
    ]);
  });
});

describe('shouldToastAutoSync', () => {
  it('stays quiet when only details were updated or unsupported items were skipped', () => {
    expect(shouldToastAutoSync(base)).toBe(false);
    expect(shouldToastAutoSync({ ...base, updated: 2, skipped: 1 })).toBe(false);
  });

  it('speaks up when cameras were added, went missing or came back', () => {
    expect(shouldToastAutoSync({ ...base, created: 1 })).toBe(true);
    expect(shouldToastAutoSync({ ...base, missing: 1 })).toBe(true);
    expect(shouldToastAutoSync({ ...base, reappeared: 1 })).toBe(true);
  });

  it('speaks up when DSS sent a partial list', () => {
    expect(shouldToastAutoSync({ ...base, complete: false })).toBe(true);
  });
});
