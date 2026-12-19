import type { AddressInfo } from 'node:net';
import { Module, type INestApplication, type INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import postgres from 'postgres';
import { io, type Socket } from 'socket.io-client';
import supertest from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../../app.module';
import { configureApp } from '../../bootstrap/configure-app';
import { hashPassword } from '../../common/auth/password';
import { signAccessToken, verifyAccessToken } from '../../common/auth/access-token';
import { RealtimeEmitterService } from '../../common/realtime-bus/realtime-emitter.service';
import { RedisIoAdapter } from '../../common/realtime-bus/redis-io.adapter';
import { DRIZZLE } from '../../db/db.constants';
import type { DrizzleDB } from '../../db/db.types';
import { cleanupBooking, ingestJob } from '../../test/booking-fixtures';
import { bearerFor, createTestUsers, dropTestUsers, type TestSql } from '../../test/int-helpers';
import { mobileSignIn, TEST_PIN, testDevice } from '../../test/mobile-session';
import { RealtimeGateway } from './realtime.gateway';
import { deviceRoom, ssoSessionRoom } from './realtime-rooms';

const PASSWORD = 'Test@12345';
const PREFIX = 't10_';
const BOOKING = 'T10-';
const CHECK_IN = '2097-06-10T02:00:00Z';
const NOW = new Date('2097-06-10T03:00:00Z');

let app: INestApplication;
let worker: INestApplicationContext;
let sql: TestSql;
let http: ReturnType<typeof supertest>;
let baseUrl: string;
let ids: Map<string, bigint>;
const sockets: Socket[] = [];

@Module({ providers: [RealtimeEmitterService] })
class WorkerEmitterModule {}

const connect = (token: string | undefined): Socket => {
  const socket = io(`${baseUrl}/realtime`, {
    auth: token === undefined ? {} : { token },
    transports: ['websocket'],
    reconnection: false,
    forceNew: true,
  });
  sockets.push(socket);
  return socket;
};

const outcome = (socket: Socket) =>
  new Promise<'connected' | string>((resolve) => {
    socket.once('connect', () => resolve('connected'));
    socket.once('connect_error', (err) => resolve(err.message));
  });

const next = <T = unknown>(socket: Socket, event: string, timeoutMs = 3000) =>
  new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`no ${event} within ${timeoutMs} ms`)), timeoutMs);
    socket.once(event, (payload: T) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });

const accessTokenOf = async (username: string) => (await bearerFor(http, username, PASSWORD)).slice('Bearer '.length);

beforeAll(async () => {
  sql = postgres(process.env.DATABASE_URL as string, {
    max: 2,
    types: { bigint: postgres.BigInt },
    onnotice: () => undefined,
  }) as unknown as TestSql;

  app = await NestFactory.create(AppModule, { logger: false });
  await configureApp(app);
  const adapter = new RedisIoAdapter(app);
  await adapter.connect();
  app.useWebSocketAdapter(adapter);
  await app.listen(0, '127.0.0.1');
  baseUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  http = supertest(app.getHttpServer());

  worker = await NestFactory.createApplicationContext(WorkerEmitterModule, { logger: false });

  await sql`insert into "Roles" ("Code", "Name") values ('T10_NOPERM', 'ไม่มีสิทธิ์') on conflict ("Code") do nothing`;
  ids = await createTestUsers(
    sql,
    [
      { username: `${PREFIX}admin`, role: 'SUPER_ADMIN' },
      { username: `${PREFIX}viewer`, role: 'VIEWER' },
      { username: `${PREFIX}victim`, role: 'OPERATOR' },
      { username: `${PREFIX}sso_victim`, role: 'OPERATOR', azureObjectId: 'f0100000-0000-4000-8000-000000000001' },
      { username: `${PREFIX}mobile_sso`, role: 'TEAM_LEADER', azureObjectId: 'f0100000-0000-4000-8000-000000000002' },
      { username: `${PREFIX}noperm`, role: 'T10_NOPERM' },
      { username: `${PREFIX}lead_a`, role: 'TEAM_LEADER' },
      { username: `${PREFIX}lead_b`, role: 'TEAM_LEADER' },
    ],
    await hashPassword(PASSWORD),
  );
  await sql`update "Users" set "BookingEmployeeRef" = 'T10-EMP-A' where "Id" = ${ids.get(`${PREFIX}lead_a`)!}`;
  await sql`update "Users" set "BookingEmployeeRef" = 'T10-EMP-B' where "Id" = ${ids.get(`${PREFIX}lead_b`)!}`;
  await cleanupBooking(sql, BOOKING);
});

afterEach(() => {
  while (sockets.length) sockets.pop()?.disconnect();
});

afterAll(async () => {
  await cleanupBooking(sql, BOOKING);
  await dropTestUsers(sql, [`${PREFIX}%`]);
  await sql`delete from "RolePermissions" where "RoleId" = (select "Id" from "Roles" where "Code" = 'T10_NOPERM')`;
  await sql`delete from "Roles" where "Code" = 'T10_NOPERM'`;
  await worker.close();
  await app.close();
  await sql.end();
});

describe('handshake auth', () => {
  it('no token ⇒ connect_error "unauthorized"', async () => {
    expect(await outcome(connect(undefined))).toBe('unauthorized');
  });

  it('garbage token ⇒ connect_error "unauthorized"', async () => {
    expect(await outcome(connect('not-a-jwt'))).toBe('unauthorized');
  });

  it('a valid access token connects', async () => {
    expect(await outcome(connect(await accessTokenOf(`${PREFIX}viewer`)))).toBe('connected');
  });

  it('a still-valid token of a suspended account is refused', async () => {
    const token = await accessTokenOf(`${PREFIX}viewer`);
    await sql`update "Users" set "Status" = 2 where "Username" = ${`${PREFIX}viewer`}`;
    try {
      expect(await outcome(connect(token))).toBe('unauthorized');
    } finally {
      await sql`update "Users" set "Status" = 1 where "Username" = ${`${PREFIX}viewer`}`;
    }
  });

  it('a device token connects while its device is bound and is refused once the device is revoked', async () => {
    const signedIn = await mobileSignIn(http, `${PREFIX}lead_b`, PASSWORD, testDevice());
    expect(signedIn.status).toBe(200);
    const token = signedIn.body.accessToken as string;
    expect(await outcome(connect(token))).toBe('connected');

    await sql`update "UserDevices" set "IsRevoked" = true where "Id" = ${signedIn.body.device.id}`;
    expect(await outcome(connect(token))).toBe('unauthorized');
  });
});

describe('rooms and the worker bus', () => {
  it('the client is in org and user:{id}', async () => {
    const socket = connect(await accessTokenOf(`${PREFIX}viewer`));
    await outcome(socket);
    const gateway = app.get(RealtimeGateway);
    const own = next(socket, 'test:own');
    gateway.server.to(`user:${ids.get(`${PREFIX}viewer`)}`).emit('test:own', { ok: 1 });
    expect(await own).toEqual({ ok: 1 });
    const org = next(socket, 'test:org');
    gateway.server.to('org').emit('test:org', { ok: 2 });
    expect(await org).toEqual({ ok: 2 });
  });

  it('an event emitted by a worker process (Redis emitter) reaches the socket', async () => {
    const socket = connect(await accessTokenOf(`${PREFIX}viewer`));
    await outcome(socket);
    const bus = worker.get(RealtimeEmitterService).bus;
    expect(bus).not.toBeNull();
    const received = next(socket, 'test:from-worker');
    bus?.to(`user:${ids.get(`${PREFIX}viewer`)}`).emit('test:from-worker', { hello: 'api' });
    expect(await received).toEqual({ hello: 'api' });
  });

  it.each([
    ['work-orders', 'workorder:camera-status-changed'],
    ['tracking', 'tracking:camera-status-changed'],
  ])('camera refresh events in %s reach only sockets with access to the room', async (room, event) => {
    const viewer = connect(await accessTokenOf(`${PREFIX}viewer`));
    expect(await outcome(viewer)).toBe('connected');
    const outsider = connect(await accessTokenOf(`${PREFIX}noperm`));
    expect(await outcome(outsider)).toBe('connected');

    const leaked: unknown[] = [];
    outsider.on(event, (payload) => leaked.push(payload));
    const received = next(viewer, event);
    worker.get(RealtimeEmitterService).bus?.to(room).emit(event);

    expect(await received).toBeUndefined();
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(leaked).toEqual([]);
  });
});

describe('P1 rooms: tracking', () => {
  it('gps:batch from the worker reaches a VIEWER (tracking:view) but not a user without it', async () => {
    const viewer = connect(await accessTokenOf(`${PREFIX}viewer`));
    expect(await outcome(viewer)).toBe('connected');
    const outsider = connect(await accessTokenOf(`${PREFIX}noperm`));
    expect(await outcome(outsider)).toBe('connected');

    const leaked: unknown[] = [];
    outsider.on('gps:batch', (payload) => leaked.push(payload));
    const received = next(viewer, 'gps:batch');
    const payload = { points: [{ deviceId: '1', lat: 13.75, lng: 100.5 }] };
    worker.get(RealtimeEmitterService).bus?.to('tracking').emit('gps:batch', payload);

    expect(await received).toEqual(payload);
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(leaked).toEqual([]);
  });

  it('rooms follow the role grants in the DB at connect, not the ones in the token', async () => {
    await sql`
      insert into "RolePermissions" ("RoleId", "PermissionId")
      select r."Id", p."Id" from "Roles" r, "Permissions" p where r."Code" = 'T10_NOPERM' and p."Code" = 'tracking:view'`;
    const token = await accessTokenOf(`${PREFIX}noperm`);
    await sql`delete from "RolePermissions" where "RoleId" = (select "Id" from "Roles" where "Code" = 'T10_NOPERM')`;

    const socket = connect(token);
    expect(await outcome(socket)).toBe('connected');
    const leaked: unknown[] = [];
    socket.on('gps:batch', (payload) => leaked.push(payload));
    worker.get(RealtimeEmitterService).bus?.to('tracking').emit('gps:batch', { points: [] });
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(leaked).toEqual([]);
  });
});

describe('Review Focus 4: suspending a user with an open socket', () => {
  it('the socket gets session:revoked (scope account) and is disconnected by the server', async () => {
    const victim = connect(await accessTokenOf(`${PREFIX}victim`));
    expect(await outcome(victim)).toBe('connected');
    const revoked = next<{ scope: string; reason: string }>(victim, 'session:revoked');
    const disconnected = next<string>(victim, 'disconnect');

    const admin = await bearerFor(http, `${PREFIX}admin`, PASSWORD);
    const r = await http
      .patch(`/api/users/${ids.get(`${PREFIX}victim`)}/access`)
      .set('Authorization', admin)
      .send({ enabled: false });
    expect(r.status).toBe(200);

    const payload = await revoked;
    expect(payload.scope).toBe('account');
    expect(payload.reason).toMatch(/[ก-๙]/);
    expect(await disconnected).toBe('io server disconnect');

    await http.patch(`/api/users/${ids.get(`${PREFIX}victim`)}/access`).set('Authorization', admin).send({ enabled: true });
  });

  it('disabling SSO disconnects the SSO socket but keeps the password socket connected', async () => {
    const id = ids.get(`${PREFIX}sso_victim`)!;
    const localToken = await accessTokenOf(`${PREFIX}sso_victim`);
    const payload = (await verifyAccessToken(localToken))!;
    const ssoToken = await signAccessToken({ ...payload, ssoVersion: 1 });
    const sso = connect(ssoToken);
    const local = connect(localToken);
    expect(await Promise.all([outcome(sso), outcome(local)])).toEqual(['connected', 'connected']);
    const gateway = app.get(RealtimeGateway);
    await expect.poll(async () => (await gateway.server.in(ssoSessionRoom(id, 1)).fetchSockets()).length).toBe(1);
    const revoked = next<{ scope: string }>(sso, 'session:revoked');
    const disconnected = next<string>(sso, 'disconnect');
    const localEvents: unknown[] = [];
    local.on('session:revoked', (event) => localEvents.push(event));

    const admin = await bearerFor(http, `${PREFIX}admin`, PASSWORD);
    expect((await http.patch(`/api/users/${id}`).set('Authorization', admin).send({ ssoEnabled: false })).status).toBe(200);
    expect(await revoked).toMatchObject({ scope: 'account', code: 'sso-disabled' });
    expect(await disconnected).toBe('io server disconnect');
    expect(await outcome(connect(ssoToken))).toBe('unauthorized');
    expect(local.connected).toBe(true);
    expect(localEvents).toEqual([]);

    expect((await http.patch(`/api/users/${id}`).set('Authorization', admin).send({ ssoEnabled: true })).status).toBe(200);
    expect(await outcome(connect(ssoToken))).toBe('unauthorized');
    const newSsoToken = await signAccessToken({ ...payload, ssoVersion: 2 });
    expect(await outcome(connect(newSsoToken))).toBe('connected');
    expect(local.connected).toBe(true);
  });

  it('keeps mobile password and PIN sockets connected even when the SSO socket belongs to the same bound device', async () => {
    const id = ids.get(`${PREFIX}mobile_sso`)!;
    const device = testDevice();
    const password = await mobileSignIn(http, `${PREFIX}mobile_sso`, PASSWORD, device);
    expect(password.status).toBe(200);
    const deviceId = password.body.device.id as string;
    const challenge = await http.post('/api/auth/pin/challenge').send({ deviceId });
    const pin = await http.post('/api/auth/pin/login').send({ deviceId, challenge: challenge.body.challenge, signature: device.key.sign(challenge.body.challenge), pin: TEST_PIN });
    expect(pin.status).toBe(200);

    const payload = (await verifyAccessToken(password.body.accessToken))!;
    const sso = connect(await signAccessToken({ ...payload, ssoVersion: 1 }));
    const local = connect(password.body.accessToken);
    const pinSocket = connect(pin.body.accessToken);
    expect(await Promise.all([outcome(sso), outcome(local), outcome(pinSocket)])).toEqual(['connected', 'connected', 'connected']);
    const gateway = app.get(RealtimeGateway);
    await expect.poll(async () => (await gateway.server.in(deviceRoom(deviceId)).fetchSockets()).length).toBe(3);
    const revoked = next<{ scope: string; code: string }>(sso, 'session:revoked');
    const disconnected = next<string>(sso, 'disconnect');
    const localEvents: unknown[] = [];
    local.on('session:revoked', (event) => localEvents.push(event));
    pinSocket.on('session:revoked', (event) => localEvents.push(event));

    const admin = await bearerFor(http, `${PREFIX}admin`, PASSWORD);
    expect((await http.patch(`/api/users/${id}`).set('Authorization', admin).send({ ssoEnabled: false })).status).toBe(200);
    expect(await revoked).toMatchObject({ scope: 'account', code: 'sso-disabled' });
    expect(await disconnected).toBe('io server disconnect');
    await expect.poll(async () => (await gateway.server.in(deviceRoom(deviceId)).fetchSockets()).length).toBe(2);
    expect(local.connected).toBe(true);
    expect(pinSocket.connected).toBe(true);
    expect(localEvents).toEqual([]);
  });
});

describe('P5 rooms: team leaders', () => {
  const ingest = (job: Parameters<typeof ingestJob>[3]) =>
    ingestJob(sql, app.get<DrizzleDB>(DRIZZLE), BOOKING, job, NOW, app.get(RealtimeGateway));
  const checkIn = (jobId: string, leaderRef: string) =>
    ingest({ jobId, status: 'IN_PROGRESS', teamRef: 'T10-TEAM-A', leaderRef, checkInAt: CHECK_IN });
  const leaderSocket = async (name: 'lead_a' | 'lead_b') => {
    const socket = connect(await accessTokenOf(`${PREFIX}${name}`));
    expect(await outcome(socket)).toBe('connected');
    return socket;
  };
  const quiet = (socket: Socket, event: string) => {
    const seen: unknown[] = [];
    socket.on(event, (payload) => seen.push(payload));
    return seen;
  };

  afterEach(async () => {
    await cleanupBooking(sql, BOOKING);
  });

  it('team leader socket receives workorder:changed of its team', async () => {
    await checkIn('T10-J1', 'T10-EMP-A');
    const a = await leaderSocket('lead_a');
    const b = await leaderSocket('lead_b');
    const leaked = quiet(b, 'workorder:changed');

    const received = next<{ workOrderId: string }>(a, 'workorder:changed');
    const id = await ingest({ jobId: 'T10-J2', teamRef: 'T10-TEAM-A' });

    expect((await received).workOrderId).toBe(id);
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(leaked).toEqual([]);
  });

  it('leader without team receives workorder:changed of jobs naming it', async () => {
    const b = await leaderSocket('lead_b');
    const received = next<{ workOrderId: string }>(b, 'workorder:changed');
    const id = await ingest({ jobId: 'T10-J3', leaderRef: 'T10-EMP-B' });
    expect((await received).workOrderId).toBe(id);
  });

  it('leader move switches team room', async () => {
    await checkIn('T10-J4', 'T10-EMP-A');
    const [team] = await sql`select "Id" from "Teams" where "Code" = 'T10-TEAM-A'`;
    const a = await leaderSocket('lead_a');
    const b = await leaderSocket('lead_b');

    await checkIn('T10-J5', 'T10-EMP-B');
    await new Promise((resolve) => setTimeout(resolve, 200));

    const leaked = quiet(a, 'test:team');
    const received = next<{ ok: number }>(b, 'test:team');
    app.get(RealtimeGateway).server.to(`team:${team.Id}`).emit('test:team', { ok: 1 });
    expect(await received).toEqual({ ok: 1 });
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(leaked).toEqual([]);
  });
});

describe('user account and device status updates', () => {
  it('sends committed account changes to user readers without exposing account data in the event', async () => {
    await sql`
      insert into "RolePermissions" ("RoleId", "PermissionId")
      select r."Id", p."Id" from "Roles" r, "Permissions" p where r."Code" = 'T10_NOPERM' and p."Code" = 'users:read'`;
    try {
      const reader = connect(await accessTokenOf(`${PREFIX}noperm`));
      expect(await outcome(reader)).toBe('connected');
      const admin = await bearerFor(http, `${PREFIX}admin`, PASSWORD);
      const userId = ids.get(`${PREFIX}victim`)!;
      const changed = next(reader, 'users:changed');
      const oid = '0a100000-0000-4000-8000-000000000001';

      const updated = await http.patch(`/api/users/${userId}`).set('Authorization', admin).send({ azureObjectId: oid });
      expect(updated.status).toBe(200);
      expect(await changed).toEqual({});
      const [saved] = await sql`select "AzureObjectId" from "Users" where "Id" = ${userId}`;
      expect(saved.AzureObjectId).toBe(oid);

      const unlinked = next(reader, 'users:changed');
      expect((await http.patch(`/api/users/${userId}`).set('Authorization', admin).send({ azureObjectId: null })).status).toBe(200);
      expect(await unlinked).toEqual({});
    } finally {
      await sql`delete from "RolePermissions" where "RoleId" = (select "Id" from "Roles" where "Code" = 'T10_NOPERM')`;
    }
  });

  it('notifies an open admin socket after mobile binding and after revoking the device', async () => {
    const admin = await bearerFor(http, `${PREFIX}admin`, PASSWORD);
    const socket = connect(admin.slice('Bearer '.length));
    expect(await outcome(socket)).toBe('connected');
    const bound = next(socket, 'users:changed');
    const signedIn = await mobileSignIn(http, `${PREFIX}lead_a`, PASSWORD, testDevice());
    expect(signedIn.status).toBe(200);
    expect(await bound).toEqual({});
    const userId = ids.get(`${PREFIX}lead_a`)!;
    const list = () => http.get(`/api/users/${userId}/devices`).set('Authorization', admin);
    expect((await list()).body.data.some((device: { id: string }) => device.id === signedIn.body.device.id)).toBe(true);

    const revoked = next(socket, 'users:changed');
    expect((await http.delete(`/api/users/${userId}/devices/${signedIn.body.device.id}`).set('Authorization', admin)).status).toBe(200);
    expect(await revoked).toEqual({});
    expect((await list()).body.data.some((device: { id: string }) => device.id === signedIn.body.device.id)).toBe(false);
  });
});
