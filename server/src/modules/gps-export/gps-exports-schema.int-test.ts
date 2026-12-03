import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword } from '../../common/auth/password';
import { bootHttpContext, createTestUsers, dropTestUsers, type HttpContext } from '../../test/int-helpers';

const PREFIX = 't_gpsexportschema_';

let ctx: HttpContext;
let userId: bigint;

const insert = (deviceIds: string[], fromDate = '2026-01-01', toDate = '2026-01-01') =>
  ctx.sql`insert into "GpsExports" ("DeviceIds","FromDate","ToDate","StartAt","EndAt","RequestedBy")
    values (${deviceIds}::bigint[], ${fromDate}, ${toDate}, now() - interval '1 hour', now(), ${userId})
    returning *`;

const devices = (count: number) => Array.from({ length: count }, (_, i) => String(i + 1));

beforeAll(async () => {
  ctx = await bootHttpContext();
  const ids = await createTestUsers(ctx.sql, [{ username: `${PREFIX}u`, role: 'OPERATOR' }], await hashPassword('Test@12345'));
  userId = ids.get(`${PREFIX}u`) as bigint;
});

afterAll(async () => {
  if (!ctx) return;
  await dropTestUsers(ctx.sql, [`${PREFIX}%`]);
  await ctx.close();
});

describe('GpsExports schema', () => {
  it('defaults Status 1 and Progress 0', async () => {
    const [row] = await insert(devices(1));
    expect(row.Status).toBe(1);
    expect(row.Progress).toBe(0);
    expect(row.RowCount).toBeNull();
  });

  it('rejects an empty device list', async () => {
    await expect(insert([])).rejects.toThrow(/CK_GpsExport_Devices/);
  });

  it('rejects 31 devices', async () => {
    await expect(insert(devices(31))).rejects.toThrow(/CK_GpsExport_Devices/);
  });

  it('accepts 30 devices', async () => {
    const [row] = await insert(devices(30));
    expect(row.DeviceIds).toHaveLength(30);
  });

  it('rejects FromDate after ToDate', async () => {
    await expect(insert(devices(1), '2026-01-02', '2026-01-01')).rejects.toThrow(/CK_GpsExport_Range/);
  });

  it('has the two indexes', async () => {
    const rows = await ctx.sql`select indexname from pg_indexes where tablename = 'GpsExports'`;
    const names = rows.map((r) => r.indexname);
    expect(names).toEqual(expect.arrayContaining(['IX_GpsExport_User', 'IX_GpsExport_Status']));
  });
});
