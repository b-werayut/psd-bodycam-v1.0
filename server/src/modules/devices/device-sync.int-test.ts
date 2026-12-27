import { Logger } from '@nestjs/common';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DssClient, VendorInventory } from '../../common/dss/dss-client';
import { DssMockClient } from '../../common/dss/dss-mock.client';
import { RedisLockService } from '../../common/lock/redis-lock.service';
import { DRIZZLE } from '../../db/db.constants';
import type { DrizzleDB } from '../../db/db.types';
import {
  bootHttpContext,
  createTestUsers,
  dropTestUsers,
  recordingGateway,
  resetDevices,
  type HttpContext,
} from '../../test/int-helpers';
import { AlertPublisher } from '../alerts/alert-publisher.service';
import { AlertWriterService } from '../alerts/alert-writer.service';
import type { RealtimeGateway } from '../realtime/realtime.gateway';
import { DeviceSyncService } from './device-sync.service';

const PREFIX = 't3s_';

let ctx: HttpContext;
let adminId: bigint;

class ScriptedDss implements DssClient {
  inventory: VendorInventory | Error;
  constructor(base: VendorInventory) {
    this.inventory = base;
  }
  fetchReading(): never {
    throw new Error('not used');
  }
  listDevices(): Promise<VendorInventory> {
    return this.inventory instanceof Error ? Promise.reject(this.inventory) : Promise.resolve(this.inventory);
  }
}

let full: VendorInventory;

const build = (dss: DssClient) => {
  const recorder = recordingGateway();
  const db = ctx.app.get<DrizzleDB>(DRIZZLE);
  const alerts = new AlertWriterService(db, new AlertPublisher(db, recorder.gateway as unknown as RealtimeGateway));
  const service = new DeviceSyncService(db, dss, ctx.app.get(RedisLockService), alerts);
  return { service, alerts, emits: recorder.emits };
};

const deviceRow = async (vendorId: string) =>
  (await ctx.sql`select * from "Devices" where "VendorDeviceId" = ${vendorId}`)[0];

beforeAll(async () => {
  ctx = await bootHttpContext();
  const ids = await createTestUsers(ctx.sql, [{ username: `${PREFIX}admin`, role: 'SUPER_ADMIN' }], 'x');
  adminId = ids.get(`${PREFIX}admin`)!;
  full = await new DssMockClient(100).listDevices();
});

beforeEach(async () => {
  await resetDevices(ctx.sql);
});

afterAll(async () => {
  await resetDevices(ctx.sql);
  await dropTestUsers(ctx.sql, [`${PREFIX}%`]);
  await ctx.close();
});

describe('DeviceSyncService.syncOnce', () => {
  it('simulator: 100 cameras ⇒ 100 Devices rows with a DeviceState row each; a re-run creates nothing', async () => {
    const { service } = build(new DssMockClient(100));
    const first = await service.syncOnce();
    expect(first).toMatchObject({ created: 100, updated: 0, missing: 0, reappeared: 0, vendorTotal: 100, complete: true });

    const [{ devices, states }] = await ctx.sql`
      select (select count(*)::int from "Devices") as devices, (select count(*)::int from "DeviceState") as states`;
    expect({ devices, states }).toEqual({ devices: 100, states: 100 });
    const sim1 = await deviceRow('SIM-0001');
    expect(sim1).toMatchObject({ DeviceCode: 'SIM-0001', Kind: 1, Status: 1, Model: 'DH-MPT230', VendorMissingSince: null });
    expect(sim1.VendorSeenAt).toBeInstanceOf(Date);

    const second = await service.syncOnce();
    expect(second).toMatchObject({ created: 0, updated: 0, missing: 0 });
  });

  it('restores the DeviceState row of a camera that lost it, leaving other cameras and deleted ones alone', async () => {
    const { service } = build(new ScriptedDss({ ...full, devices: full.devices.slice(0, 3) }));
    await service.syncOnce();
    const [lost, deleted, kept] = await Promise.all(['SIM-0001', 'SIM-0002', 'SIM-0003'].map(deviceRow));
    await ctx.sql`delete from "DeviceState" where "DeviceId" in (${lost.Id}, ${deleted.Id})`;
    await ctx.sql`update "Devices" set "IsDeleted" = true, "DeletedAt" = now() where "Id" = ${deleted.Id}`;
    await ctx.sql`update "DeviceState" set "LastLat" = 13.75, "LastLng" = 100.5 where "DeviceId" = ${kept.Id}`;
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    try {
      expect(await service.syncOnce()).toMatchObject({ created: 0, missing: 0 });
      const states = await ctx.sql`select "DeviceId", "LastLat" from "DeviceState" order by "DeviceId"`;
      expect(states.map((s) => [s.DeviceId, s.LastLat])).toEqual([[lost.Id, null], [kept.Id, 13.75]]);
      expect(warn).toHaveBeenCalledWith('DeviceSync restored the missing DeviceState row of 1 camera(s): SIM-0001');

      warn.mockClear();
      await service.syncOnce();
      expect(warn).not.toHaveBeenCalledWith(expect.stringContaining('restored the missing DeviceState'));
    } finally {
      warn.mockRestore();
    }
  });

  it('fills absent vendor metadata while keeping the local name and skipping unsupported cameras', async () => {
    const first = full.devices[0];
    const dss = new ScriptedDss({ ...full, devices: [first] });
    const { service } = build(dss);
    await service.syncOnce();
    await ctx.sql`update "Devices" set "Name" = 'Local camera name', "Model" = null, "SerialNo" = null
      where "VendorDeviceId" = ${first.vendorDeviceId}`;
    dss.inventory = { ...full, devices: [
      { ...first, deviceName: 'Updated DSS name', model: 'MPT-42', serialNo: 'fixture-serial' },
      { ...first, vendorDeviceId: 'FIXED-1', vendorType: 'IPC', model: 'IPC-HFW', deviceName: 'Fixed camera' },
    ] };

    expect(await service.syncOnce()).toMatchObject({ created: 0, updated: 1, skipped: 1, vendorTotal: 2 });
    expect(await deviceRow(first.vendorDeviceId)).toMatchObject({ Name: 'Local camera name', Model: 'MPT-42', SerialNo: 'fixture-serial' });
    expect(await deviceRow('FIXED-1')).toBeUndefined();
  });

  it('a camera gone from a complete list gets VendorMissingSince + one alert 13; it is never deleted', async () => {
    const dss = new ScriptedDss(full);
    const { service, emits } = build(dss);
    await service.syncOnce();

    dss.inventory = { ...full, devices: full.devices.filter((d) => d.vendorDeviceId !== 'SIM-0005') };
    expect(await service.syncOnce()).toMatchObject({ missing: 1, reappeared: 0 });
    const gone = await deviceRow('SIM-0005');
    expect(gone.VendorMissingSince).toBeInstanceOf(Date);
    expect(gone.IsDeleted).toBe(false);

    const alerts = await ctx.sql`select * from "Alerts" where "AlertType" = 13`;
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({ DeviceId: gone.Id, Status: 1, Severity: 2, DedupeKey: `13:device:${gone.Id}` });
    expect(alerts[0].Title).toContain('SIM-0005');
    expect(emits.filter(([room, event]) => room === `user:${adminId}` && event === 'alert:new')).toHaveLength(1);

    emits.length = 0;
    expect(await service.syncOnce()).toMatchObject({ missing: 0 });
    expect((await deviceRow('SIM-0005')).VendorMissingSince).toEqual(gone.VendorMissingSince);
    expect(await ctx.sql`select 1 from "Alerts" where "AlertType" = 13`).toHaveLength(1);
    expect(emits).toEqual([]);

    dss.inventory = full;
    expect(await service.syncOnce()).toMatchObject({ missing: 0, reappeared: 1 });
    expect((await deviceRow('SIM-0005')).VendorMissingSince).toBeNull();
    const [resolved] = await ctx.sql`select "Status" from "Alerts" where "AlertType" = 13`;
    expect(resolved.Status).toBe(3);
  });

  it('an incomplete (paged) list marks nobody missing and raises no alert', async () => {
    const dss = new ScriptedDss(full);
    const { service, emits } = build(dss);
    await service.syncOnce();

    dss.inventory = { ...full, devices: full.devices.slice(0, 50), complete: false };
    expect(await service.syncOnce()).toMatchObject({ missing: 0, complete: false });
    const [{ n }] = await ctx.sql`select count(*)::int as n from "Devices" where "VendorMissingSince" is not null`;
    expect(n).toBe(0);
    expect(await ctx.sql`select 1 from "Alerts"`).toHaveLength(0);
    expect(emits).toEqual([]);
  });

  it('an empty list said to be complete while cameras exist marks nobody missing (review #4)', async () => {
    const dss = new ScriptedDss(full);
    const { service, emits } = build(dss);
    await service.syncOnce();
    dss.inventory = { devices: [], complete: true, fetchedAt: new Date() };
    expect(await service.syncOnce()).toMatchObject({ missing: 0, complete: false });
    const [{ n }] = await ctx.sql`select count(*)::int as n from "Devices" where "VendorMissingSince" is not null`;
    expect(n).toBe(0);
    expect(emits).toEqual([]);
  });

  it('an alert lost between commit and raise is raised on the next run (review #3)', async () => {
    const dss = new ScriptedDss(full);
    const { service, emits } = build(dss);
    await service.syncOnce();
    dss.inventory = { ...full, devices: full.devices.filter((d) => d.vendorDeviceId !== 'SIM-0005') };
    await service.syncOnce();
    await ctx.sql`delete from "Alerts"`;
    emits.length = 0;

    await service.syncOnce();
    const alerts = await ctx.sql`select "Status" from "Alerts" where "AlertType" = 13`;
    expect(alerts.map((a) => a.Status)).toEqual([1]);
    expect(emits.filter(([, event]) => event === 'alert:new')).toHaveLength(1);

    await ctx.sql`update "Alerts" set "Status" = 4 where "AlertType" = 13`;
    await service.syncOnce();
    expect(await ctx.sql`select 1 from "Alerts" where "AlertType" = 13`).toHaveLength(1);
  });

  it('keeps the missing status when writing its alert fails and retries the alert in the next run', async () => {
    const dss = new ScriptedDss(full);
    const { service, alerts } = build(dss);
    await service.syncOnce();
    dss.inventory = { ...full, devices: full.devices.filter((d) => d.vendorDeviceId !== 'SIM-0005') };
    const raise = vi.spyOn(alerts, 'raise').mockRejectedValueOnce(new Error('database temporarily unavailable'));
    try {
      expect(await service.syncOnce()).toMatchObject({ missing: 1 });
      expect((await deviceRow('SIM-0005')).VendorMissingSince).toBeInstanceOf(Date);
      expect(await ctx.sql`select 1 from "Alerts" where "AlertType" = 13`).toHaveLength(0);

      expect(await service.syncOnce()).toMatchObject({ missing: 0 });
      const [alert] = await ctx.sql`select "Title" from "Alerts" where "AlertType" = 13`;
      expect(alert?.Title).toContain('SIM-0005');
      expect(raise).toHaveBeenCalledTimes(2);
    } finally {
      raise.mockRestore();
    }
  });

  it('an open alert of a camera that is no longer missing is resolved on the next run (review #3)', async () => {
    const dss = new ScriptedDss(full);
    const { service } = build(dss);
    await service.syncOnce();
    const [dev] = await ctx.sql`select "Id" from "Devices" where "DeviceCode" = 'SIM-0006'`;
    await ctx.sql`
      insert into "Alerts" ("AlertType", "Severity", "Status", "DeviceId", "Title", "DedupeKey")
      values (13, 2, 1, ${dev.Id}, 'ค้าง', ${`13:device:${dev.Id}`})`;
    await service.syncOnce();
    const [alert] = await ctx.sql`select "Status" from "Alerts" where "AlertType" = 13`;
    expect(alert.Status).toBe(3);
  });

  it('DSS failing ⇒ the run rejects and nothing changes', async () => {
    const dss = new ScriptedDss(full);
    const { service } = build(dss);
    await service.syncOnce();
    dss.inventory = new Error('DSS down');
    await expect(service.syncOnce()).rejects.toThrow('DSS down');
    const [{ n }] = await ctx.sql`select count(*)::int as n from "Devices" where "VendorMissingSince" is not null`;
    expect(n).toBe(0);
  });

  it('two runs at once: the second gets no lock and returns null', async () => {
    const { service } = build(new DssMockClient(100));
    const [a, b] = await Promise.all([service.syncOnce(), service.syncOnce()]);
    expect([a, b].filter((r) => r === null)).toHaveLength(1);
  });
});
