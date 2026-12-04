import { expect, it, vi } from 'vitest';
import type { SettingsService } from '../../common/settings/settings.service';
import type { DrizzleDB } from '../../db/db.types';
import { SettingsAdminService } from './settings-admin.service';

it('lists a legacy uncategorized setting with no value, description or numeric bounds', async () => {
  const row = { Category: null, SettingKey: 'legacy.note', SettingValue: null, ValueType: 1, Description: null };
  const db = {
    select: () => ({ from: () => ({ orderBy: async () => [row] }) }),
  } as unknown as DrizzleDB;
  const service = new SettingsAdminService(db, {} as SettingsService);

  await expect(service.findAll()).resolves.toEqual({
    groups: [{ category: 'other', items: [{ key: 'legacy.note', value: '', valueType: 1, description: '', min: null, max: null }] }],
    total: 1,
  });
});

it.each([
  { rows: [] },
  { rows: [{ key: 'gps.poll-interval-seconds', value: null }] },
])(
  'uses default paired settings when a legacy value is missing ($rows)',
  async ({ rows }) => {
    const key = 'status.unknown-after-seconds';
    const row = { SettingKey: key, SettingValue: '120', ValueType: 2, Description: null };
    const select = vi.fn()
      .mockReturnValueOnce({ from: () => ({ where: () => ({ limit: async () => [row] }) }) })
      .mockReturnValueOnce({ from: () => ({ where: async () => rows }) });
    const set = vi.fn().mockReturnValue({
      where: () => ({ returning: async () => [{ ...row, SettingValue: '30' }] }),
    });
    const db = { select, update: () => ({ set }) } as unknown as DrizzleDB;
    const invalidate = vi.fn();
    const service = new SettingsAdminService(db, { invalidate } as unknown as SettingsService);

    await expect(service.update(key, '30')).resolves.toMatchObject({ key, value: '30', min: 30, max: 3600 });
    expect(set).toHaveBeenCalledWith(expect.objectContaining({ SettingValue: '30', UpdatedBy: null }));
    expect(invalidate).toHaveBeenCalledWith(key);
  },
);
