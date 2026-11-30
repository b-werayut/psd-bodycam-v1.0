import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { bootHttpContext, resetDevices, type HttpContext } from '../../test/int-helpers';

let ctx: HttpContext;
let dev: bigint;
let other: bigint;

const at = (minutes: number) => new Date(Date.UTC(2026, 10, 30, 0, 0, 0) + minutes * 60_000);

const addDevice = async (code: string) => {
  const [row] = await ctx.sql`
    insert into "Devices" ("DeviceCode", "VendorDeviceId", "Kind") values (${code}, ${code}, 1) returning "Id"`;
  await ctx.sql`insert into "DeviceState" ("DeviceId") values (${row.Id})`;
  return row.Id as bigint;
};

const insertSession = (
  deviceId: bigint,
  startedAt: Date,
  endedAt: Date | null,
  matchState = 2,
  workOrderId: bigint | null = null,
) =>
  ctx.sql`
    insert into "TrackingSessions" ("DeviceId", "StartedAt", "EndedAt", "StartInferred", "MatchState", "WorkOrderId")
    values (${deviceId}, ${startedAt}, ${endedAt}, 1, ${matchState}, ${workOrderId})`;

beforeAll(async () => {
  ctx = await bootHttpContext();
});

afterAll(async () => {
  await resetDevices(ctx.sql);
  await ctx.close();
});

beforeEach(async () => {
  await resetDevices(ctx.sql);
  dev = await addDevice('TS-0001');
  other = await addDevice('TS-0002');
});

describe('TrackingSessions schema', () => {
  it('rejects EndedAt <= StartedAt (CK_TS_Window)', async () => {
    await expect(insertSession(dev, at(10), at(10))).rejects.toThrow(/CK_TS_Window/);
    await expect(insertSession(dev, at(10), at(5))).rejects.toThrow(/CK_TS_Window/);
  });

  it('rejects MatchState 1 without WorkOrderId and MatchState 2 with one (CK_TS_Attached)', async () => {
    await expect(insertSession(dev, at(0), at(10), 1, null)).rejects.toThrow(/CK_TS_Attached/);
    await expect(insertSession(dev, at(0), at(10), 2, 1n)).rejects.toThrow(/CK_TS_Attached|foreign key/);
  });

  it('rejects a second open session for the same device (UQ_TS_OpenPerDevice)', async () => {
    await insertSession(dev, at(0), null);
    await expect(insertSession(dev, at(20), null)).rejects.toThrow(/UQ_TS_OpenPerDevice/);
  });

  it('rejects overlapping ranges for the same device (EX_TS_NoOverlap) but accepts touching ranges [a,b) [b,c)', async () => {
    await insertSession(dev, at(0), at(10));
    await expect(insertSession(dev, at(5), at(15))).rejects.toThrow(/EX_TS_NoOverlap/);
    await insertSession(dev, at(10), at(20));
  });

  it('accepts overlapping ranges on different devices', async () => {
    await insertSession(dev, at(0), at(10));
    await insertSession(other, at(5), at(15));
  });

  it('seeds the 4 session settings rows with their defaults', async () => {
    const rows = await ctx.sql`
      select "SettingKey", "SettingValue", "ValueType", "Category" from "Settings"
      where "SettingKey" in ('camera.activation-debounce-minutes','session.merge-gap-minutes','session.unknown-max-minutes','session.max-segment-hours')
      order by "SettingKey"`;
    expect(rows.map((r) => [r.SettingKey, r.SettingValue, r.ValueType, r.Category])).toEqual([
      ['camera.activation-debounce-minutes', '15', 2, 'session'],
      ['session.max-segment-hours', '12', 2, 'session'],
      ['session.merge-gap-minutes', '15', 2, 'session'],
      ['session.unknown-max-minutes', '30', 2, 'session'],
    ]);
  });

  it('DeviceState has nullable ObservationGapFrom / ObservationGapUntil', async () => {
    const [row] = await ctx.sql`select "ObservationGapFrom", "ObservationGapUntil" from "DeviceState" where "DeviceId" = ${dev}`;
    expect(row.ObservationGapFrom).toBeNull();
    expect(row.ObservationGapUntil).toBeNull();
    await ctx.sql`update "DeviceState" set "ObservationGapFrom" = ${at(0)}, "ObservationGapUntil" = ${at(5)} where "DeviceId" = ${dev}`;
  });
});
