import { randomUUID } from 'node:crypto';
import { Module, type INestApplication, type Type } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import postgres, { type Sql } from 'postgres';
import supertest from 'supertest';
import { AppModule } from '../app.module';
import { configureApp } from '../bootstrap/configure-app';
import type { AuthUserLike } from '../common/auth/auth-user';
import type { PermissionCode, RoleCode } from '../common/auth/permission-catalog';
import type { TeamGpsPublisher } from '../modules/mobile/team-gps.publisher';
import { requestContext } from '../common/context/request-context';

export type TestSql = Sql<{ bigint: bigint }>;

export type HttpContext = {
  app: INestApplication;
  sql: TestSql;
  http: supertest.Agent;
  close(): Promise<void>;
};

export async function bootHttpContext(options: { controllers?: Type<unknown>[] } = {}): Promise<HttpContext> {
  const sql = postgres(process.env.DATABASE_URL as string, {
    max: 4,
    types: { bigint: postgres.BigInt },
  }) as unknown as TestSql;

  @Module({ imports: [AppModule], controllers: options.controllers ?? [] })
  class IntTestModule {}

  const app = await NestFactory.create<NestExpressApplication>(IntTestModule, { rawBody: true, logger: false });
  await configureApp(app);
  await app.init();

  return {
    app,
    sql,
    http: supertest.agent(app.getHttpServer()),
    close: async () => {
      await app.close();
      await sql.end();
    },
  };
}

export function asUser<T>(user: AuthUserLike, fn: () => Promise<T>): Promise<T> {
  return requestContext.run({ correlationId: randomUUID(), userId: user.id, user }, fn);
}

export async function eventually<T>(
  probe: () => Promise<T | undefined | null | false>,
  timeoutMs = 3000,
  intervalMs = 50,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await probe();
    if (value !== undefined && value !== null && value !== false) return value;
    if (Date.now() >= deadline) {
      throw new Error(`eventually(): no result within ${timeoutMs} ms`);
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
}

export type TestUserSpec = { username: string; role: string; status?: number; email?: string | null; azureObjectId?: string | null; ssoEnabled?: boolean };

export async function createTestUsers(
  sql: TestSql,
  users: TestUserSpec[],
  passwordHash: string,
): Promise<Map<string, bigint>> {
  await dropTestUsers(
    sql,
    users.map((u) => u.username),
  );
  const ids = new Map<string, bigint>();
  for (const u of users) {
    const [row] = await sql`
      insert into "Users" ("Username", "FirstName", "LastName", "RoleId", "PasswordHash", "Status", "Email", "AzureObjectId", "SsoEnabled")
      select ${u.username}, 'Test', ${u.username}, r."Id", ${passwordHash}, ${u.status ?? 1}, ${u.email ?? null}, ${u.azureObjectId ?? null}, ${u.ssoEnabled ?? Boolean(u.azureObjectId)}
      from "Roles" r where r."Code" = ${u.role}
      returning "Id"`;
    if (!row) throw new Error(`createTestUsers: unknown role ${u.role}`);
    ids.set(u.username, row.Id as bigint);
  }
  return ids;
}

export async function withGrants<T>(
  sql: TestSql,
  roleCode: RoleCode,
  permissions: readonly PermissionCode[],
  run: () => Promise<T>,
): Promise<T> {
  const set = async (codes: readonly string[]) => {
    await sql`delete from "RolePermissions" where "RoleId" = (select "Id" from "Roles" where "Code" = ${roleCode})`;
    await sql`
      insert into "RolePermissions" ("RoleId", "PermissionId")
      select r."Id", p."Id" from "Roles" r, "Permissions" p where r."Code" = ${roleCode} and p."Code" = any(${codes})`;
  };
  const before = await sql`
    select p."Code" from "RolePermissions" rp
    join "Permissions" p on p."Id" = rp."PermissionId"
    join "Roles" r on r."Id" = rp."RoleId"
    where r."Code" = ${roleCode}`;
  try {
    await set(permissions);
    return await run();
  } finally {
    await set(before.map((row) => row.Code as string));
  }
}

export async function dropTestUsers(sql: TestSql, patterns: string[]): Promise<void> {
  if (!patterns.length) return;
  const ids: bigint[] = [];
  for (const pattern of patterns) {
    for (const row of await sql`select "Id" from "Users" where "Username" like ${pattern}`) ids.push(row.Id as bigint);
  }
  if (!ids.length) return;
  await sql`update "Settings" set "UpdatedBy" = null where "UpdatedBy" in ${sql(ids)}`;
  await sql`update "Users" set "CreatedBy" = null, "UpdatedBy" = null, "DeletedBy" = null
            where "CreatedBy" in ${sql(ids)} or "UpdatedBy" in ${sql(ids)} or "DeletedBy" in ${sql(ids)}`;
  await sql`delete from "TeamMembers" where "UserId" in ${sql(ids)}`;
  await sql`update "TeamMembers" set "AssignedBy" = null where "AssignedBy" in ${sql(ids)}`;
  await sql`delete from "Notifications" where "UserId" in ${sql(ids)}`;
  await sql`update "AuthCodeRequests" set "DecidedBy" = null where "DecidedBy" in ${sql(ids)}`;
  await sql`delete from "AuthCodeRequests" where "UserId" in ${sql(ids)}`;
  await sql`update "WorkOrders" set "LeaderUserId" = null where "LeaderUserId" in ${sql(ids)}`;
  await sql`update "BookingJobs" set "LeaderUserId" = null where "LeaderUserId" in ${sql(ids)}`;
  await sql`delete from "PushTokens" where "UserId" in ${sql(ids)}`;
  await sql`delete from "RefreshTokens" where "UserId" in ${sql(ids)}`;
  await sql`delete from "UserDevices" where "UserId" in ${sql(ids)}`;
  await sql`delete from "EvidenceExports" where "RequestedBy" in ${sql(ids)}`;
  await sql`delete from "GpsExports" where "RequestedBy" in ${sql(ids)}`;
  await sql`delete from "TalkSessions" where "UserId" in ${sql(ids)}`;
  await sql`delete from "StreamingSessions" where "UserId" in ${sql(ids)}`;
  await sql`update "Alerts" set "AcknowledgedBy" = null where "AcknowledgedBy" in ${sql(ids)}`;
  await sql`update "Alerts" set "ResolvedBy" = null where "ResolvedBy" in ${sql(ids)}`;
  await sql`delete from "Users" where "Id" in ${sql(ids)}`;
}

export async function bearerFor(
  http: ReturnType<typeof supertest>,
  username: string,
  password: string,
): Promise<string> {
  const r = await http.post('/api/auth/login').send({ username, password });
  if (r.status !== 200) throw new Error(`login ${username} failed: ${r.status} ${JSON.stringify(r.body)}`);
  return `Bearer ${r.body.accessToken}`;
}

export async function resetDevices(sql: TestSql): Promise<void> {
  await sql`delete from "TrackingSessions"`;
  await sql`delete from "EvidenceExports"`;
  await sql`delete from "TalkSessions"`;
  await sql`delete from "StreamingSessions"`;
  await sql`delete from "Alerts" where "DeviceId" is not null or "DedupeKey" like '13:device:%'`;
  await sql`delete from "GpsLocations"`;
  await sql`delete from "DeviceStatusHistory"`;
  await sql`delete from "DeviceState"`;
  await sql`delete from "Devices"`;
}

export function noTeamGps(): TeamGpsPublisher {
  return { publish: () => Promise.resolve() } as unknown as TeamGpsPublisher;
}

export function recordingGateway(): {
  gateway: { bus: unknown; moveTeamRoom: (move: unknown) => void };
  emits: [string, string, unknown][];
  moves: unknown[];
} {
  const emits: [string, string, unknown][] = [];
  const moves: unknown[] = [];
  const target = (rooms: string[]) => ({
    emit: (event: string, payload: unknown) => {
      for (const room of rooms) emits.push([room, event, payload]);
    },
    to: (next: string) => target([...rooms, next]),
  });
  return { gateway: { bus: { to: (room: string) => target([room]) }, moveTeamRoom: (move) => moves.push(move) }, emits, moves };
}
