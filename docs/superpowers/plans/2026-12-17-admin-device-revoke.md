# ผู้ดูแลยกเลิกมือถือที่ผูก + เครื่องที่ถูกยกเลิกหลุดทันที Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ผู้ดูแลเห็นและยกเลิกมือถือที่ผูกของหัวหน้าทีมทีละเครื่องจากหน้าผู้ใช้ระบบ และเครื่องที่ถูกยกเลิก (ทุกทาง) ใช้ token เดิม ต่อ socket ใหม่ refresh หรือดูภาพสดต่อไม่ได้ทันที

**Architecture:** ฟังก์ชันเดียว `deviceSessionActive` (เงื่อนไข spec §4) ถูกเรียกจาก `JwtAuthGuard` (token ที่มี `did`), `RealtimeGateway.authenticate` และ `StreamingService.media` (จอที่มี `UserDeviceId`) ส่วน refresh เพิ่มเช็ค `BoundAt` ใน `TokensService` · `StreamingSessions` ได้คอลัมน์ `UserDeviceId` (migration `0024`) · ผู้ดูแลใช้ `GET` / `DELETE /users/:id/devices` ผ่าน `UserDevicesService` เดิม และ dialog ใหม่ในหน้าผู้ใช้ระบบ

**Tech Stack:** NestJS + drizzle + PostgreSQL (server), Vite + React + TanStack Query + zod (client), Vitest ทั้งสองฝั่ง

**Spec:** `docs/superpowers/specs/2026-12-17-admin-device-revoke-design.md` (DL126 / Q102)

## Global Constraints

- ห้าม git commit / add / stash / reset (กติกาผู้ใช้): ทุกขั้น "Commit" คือ **ไม่ commit** ให้รายงานไฟล์ที่แก้และเสนอข้อความ commit
- working tree มีงานอื่นที่ยังไม่ commit และมีอีกงานกำลังแก้ `client/src/features/users/UsersPage.tsx` / `UsersPage.test.tsx` (tab ในหน้าผู้ใช้, `usersTab.ts`, `renderUsersPage`) อ่านไฟล์ล่าสุดก่อนแก้ทุกครั้ง แก้เฉพาะส่วนของแผนนี้ ห้าม revert งานอื่น
- ห้ามเขียน comment ในโค้ด `server/` และ `client/` (ยกเว้น tool directive)
- log ฝั่ง server ภาษาอังกฤษ ข้อความถึง client ภาษาไทย · i18n th / en ทุก key · UI ห้ามเอ่ยถึง Booking (DL64)
- coverage 100% ทั้ง server (`npm run coverage`) และ client (`npm run coverage`)
- server test รันใน Docker (`node:22-slim` + `postgres:16-alpine`, ดู memory server-tests-in-docker) เพราะ App Control บล็อก swc / `btree_gist` บน host · client test รันบน host ได้
- migration หลัง go-live เป็น append-only: เพิ่มไฟล์ใหม่ ห้ามแก้ `0000`–`0023` ใช้เลขถัดจาก `_journal.json` ตอนลงมือ (ตอนเขียนแผนคือ `0024`)
- error เครื่องถูกยกเลิก: HTTP 401 code `DEVICE_REVOKED` ใช้ `deviceRevoked()` เดิมจาก `server/src/modules/auth/tokens.service.ts` (ข้อความ "เครื่องนี้ถูกเพิกถอนแล้ว กรุณาเข้าสู่ระบบใหม่")
- `REVOKE_REASON.DEVICE_BY_ADMIN` = `'ผู้ดูแลยกเลิกเครื่องนี้แล้ว'`
- audit ของ DELETE ผู้ดูแล: `@Audit('REVOKE_USER_DEVICE', 'UserDevices')`
- action ใหม่ของแถวผู้ใช้: `'manage-devices'`
- error เดิมที่ใช้: 404 `NOT_FOUND` (บัญชีมองไม่เห็น), 400 `MOBILE_ACCESS_NOT_APPLICABLE` (ไม่ใช่ `TEAM_LEADER`), 404 `USER_DEVICE_NOT_FOUND`, 400 `VALIDATION_FAILED` (`ParseBigIntPipe`)

## Review Focus

1. บัญชีเดียวมี 2 เครื่อง ยกเลิกเครื่อง A แล้วเครื่อง B ต้องใช้ API และดูภาพสดต่อได้ปกติ (Task 1 step 1, Task 2 step 1)
2. token เว็บของทุก role รวม `TEAM_LEADER` ที่ login ผ่านเว็บ (ไม่มี `did`) ต้องไม่ถูกเช็คเครื่องและไม่ได้ 401 (Task 1 step 1)
3. "รีเซ็ตการเข้าใช้" ล้าง `BoundAt` โดยไม่ตั้ง `IsRevoked` token และภาพสดของเครื่องต้องหลุดเหมือนกัน (Task 1 step 1, Task 2 step 1)
4. ผู้ดูแลกดยกเลิกซ้ำ หรือสองคนกดพร้อมกัน ครั้งที่สองต้องได้ 404 `USER_DEVICE_NOT_FOUND` ไม่ส่ง `session:revoked` ซ้ำ ไม่เขียนผลซ้ำ (Task 3 step 1)
5. refresh token ของเครื่องที่ `IsRevoked = false` แต่ `BoundAt` null (login ก่อน DL116) ต้องได้ 401 `DEVICE_REVOKED` และ refresh token นั้นถูกตัด ไม่ใช่ refresh ผ่านแล้ววน 401 (Task 1 step 1)

---

### Task 1: เช็คเครื่องทุก request / socket ใหม่ / refresh ของ token มือถือ

**Files:**
- Create: `server/src/common/auth/device-session.ts`
- Modify: `server/src/common/auth/jwt-auth.guard.ts`
- Modify: `server/src/common/auth/jwt-auth.guard.test.ts` (constructor ใหม่)
- Modify: `server/src/modules/realtime/realtime.gateway.ts` (`authenticate`)
- Modify: `server/src/modules/auth/tokens.service.ts` (`deviceRevoked` ส่วนตัว)
- Test: `server/src/common/auth/device-session.int-test.ts` (ใหม่)
- Test: `server/src/modules/realtime/realtime.int-test.ts` (เพิ่ม 1 case)
- Docs: `docs/mobile/mobile-api.md`, `docs/mobile/device-binding-pin.md`

**Interfaces:**
- Produces: `deviceSessionActive(executor: DrizzleExecutor, userId: bigint, userDeviceId: bigint): Promise<boolean>` ใน `server/src/common/auth/device-session.ts` · true เมื่อมีแถว `UserDevices` ที่ `Id = userDeviceId`, `UserId = userId`, `IsRevoked = false`, `BoundAt IS NOT NULL` join `Users` ที่ `Status = USER_STATUS.ACTIVE` (`modules/auth/lockout.ts`) และ `IsDeleted = false` · query เดียว ไม่ cache
- Produces: `JwtAuthGuard` constructor `(reflector: Reflector, @Inject(DRIZZLE) db: DrizzleDB)`

- [ ] **Step 1: เขียน integration test ที่ fail** ใน `device-session.int-test.ts` (setup แบบ `user-devices.int-test.ts`: `bootHttpContext`, `createTestUsers` หัวหน้าทีม 1 คน + `ADMIN` 1 คน, `mobileSignIn` 2 เครื่อง A / B)

```ts
it('a bound device token passes, a web token of the same leader is not checked', async () => {
  expect((await get('/api/auth/me', tokenA)).status).toBe(200);
  await ctx.sql`update "UserDevices" set "IsRevoked" = true where "Id" = ${deviceA}`;
  expect((await get('/api/auth/me', webLeaderToken)).status).toBe(200);
});
it('a revoked device gets 401 DEVICE_REVOKED on any route while the other device keeps working', async () => {
  await http.delete(`/api/auth/devices/${deviceA}`).set('Authorization', tokenB);
  const r = await get('/api/auth/me', tokenA);
  expect([r.status, r.body.code]).toEqual([401, 'DEVICE_REVOKED']);
  expect((await get('/api/mobile/me', tokenA)).status).toBe(401);
  expect((await get('/api/auth/me', tokenB)).status).toBe(200);
});
it('reset-access unbinds without revoking and still blocks the old token', async () => {
  await http.post(`/api/users/${leaderId}/reset-access`).set('Authorization', adminToken);
  expect((await get('/api/auth/me', tokenA)).body.code).toBe('DEVICE_REVOKED');
});
it('a suspended account blocks its device token', async () => {
  await ctx.sql`update "Users" set "Status" = 2 where "Id" = ${leaderId}`;
  expect((await get('/api/auth/me', tokenA)).body.code).toBe('DEVICE_REVOKED');
});
it('refresh of a device that is not revoked but has no binding is refused and the token is cut', async () => {
  await ctx.sql`update "UserDevices" set "BoundAt" = null where "Id" = ${deviceA}`;
  const r = await http.post('/api/auth/refresh').send({ refreshToken: refreshA });
  expect([r.status, r.body.code]).toEqual([401, 'DEVICE_REVOKED']);
  const [row] = await ctx.sql`select "RevokedAt" from "RefreshTokens" where "UserDeviceId" = ${deviceA} order by "Id" desc limit 1`;
  expect(row.RevokedAt).not.toBeNull();
});
```

  `webLeaderToken` = `bearerFor` ของหัวหน้าทีมคนเดียวกัน (login ไม่ส่ง `device`) · `get(path, token)` = `http.get(path).set('Authorization', token)` · ทุก case เริ่มจากเครื่องที่ผูกใหม่ (`beforeEach`) และ `beforeEach` ต้องคืนสถานะบัญชีก่อนผูก: `PasswordHash` = `hashPassword(PASSWORD)`, `Status` = 1, `PinHash` / `PinSetAt` = null, ยกเลิกทุก `UserDevices` ของบัญชี (รีเซ็ตการเข้าใช้ล้างรหัสผ่าน ถ้าไม่คืน `mobileSignIn` ของ case ถัดไปจะ fail)

  ใน `realtime.int-test.ts` เพิ่ม:

```ts
it('a still-valid token of a revoked device is refused at connect', async () => {
  await ctx.sql`update "UserDevices" set "IsRevoked" = true where "Id" = ${deviceId}`;
  expect(await outcome(connect(deviceToken))).toBe('unauthorized');
});
```

- [ ] **Step 2: รัน test ให้เห็นว่า fail**

  Run (ใน container): `npx vitest run --config vitest.integration.config.ts src/common/auth/device-session.int-test.ts src/modules/realtime/realtime.int-test.ts`
  Expected: FAIL (ได้ 200 แทน 401 / socket `connected`)

- [ ] **Step 3: ทำ `deviceSessionActive` และเรียกใช้**
  - `JwtAuthGuard`: หลัง verify token ถ้า `payload.did` มีค่าและ `!(await deviceSessionActive(this.db, BigInt(payload.sub), BigInt(payload.did)))` ⇒ `throw deviceRevoked()` · ไม่มี `did` ⇒ ไม่ query
  - `RealtimeGateway.authenticate`: หลังเช็คบัญชี ถ้า `payload.did` มีค่าและไม่ผ่าน ⇒ `throw new Error('device revoked')`
  - `TokensService.deviceRevoked` (private): select `IsRevoked` + `BoundAt` คืน `!device || device.isRevoked || device.boundAt === null` (บัญชีถูกระงับ `AuthService.refresh` จัดการอยู่แล้ว)
  - `jwt-auth.guard.test.ts`: สร้าง guard ด้วย `new JwtAuthGuard(new Reflector(), {} as DrizzleDB)`

- [ ] **Step 4: รัน test ให้ผ่าน** คำสั่งเดียวกับ step 2 + `npx vitest run src/common/auth/jwt-auth.guard.test.ts` · Expected: PASS ทั้งหมด และ `src/modules/auth/*.int-test.ts`, `src/modules/auth/device-binding/*.int-test.ts`, `src/modules/mobile/*.int-test.ts` ยังผ่าน

- [ ] **Step 5: แก้เอกสาร mobile**
  - `mobile-api.md`: ตาราง error 401 เพิ่ม `DEVICE_REVOKED` จากทุก endpoint ที่ใช้ token เครื่อง (เครื่องถูกยกเลิก ไม่ผูกแล้ว หรือบัญชีถูกระงับ / ลบ) แอปให้ล้าง token แล้วไปหน้า login · socket ต่อไม่ได้ (`connect_error` `unauthorized`) ด้วยเหตุเดียวกัน หลัง refresh ได้ `DEVICE_REVOKED` ให้ไปหน้า login ไม่ต้อง reconnect · แอปที่จัดการ `DEVICE_REVOKED` ตอน refresh อยู่แล้วทำงานถูกโดยไม่ต้องแก้
  - `device-binding-pin.md` และ `device-binding-flows.md` (ตรงที่บอกผลของการยกเลิกเครื่อง / รีเซ็ตการเข้าใช้): token เดิมใช้ไม่ได้ทันทีทุก endpoint และภาพสดของเครื่องนั้นหยุด

- [ ] **Step 6: ไม่ commit** รายงานไฟล์ + เสนอข้อความ `feat(auth): refuse device tokens of revoked or unbound devices on every request`

---

### Task 2: ภาพสดผูกกับเครื่อง และหยุดเมื่อเครื่องไม่ผูกแล้ว

**Files:**
- Modify: `server/src/db/schema.ts` (`StreamingSessions`)
- Create: `server/drizzle/0024_stream_user_device.sql` + `drizzle/meta/0024_snapshot.json` + `_journal.json` (จาก `npm run db:generate -- --name=stream_user_device`)
- Modify: `server/src/modules/streaming/streaming.service.ts` (`reserve`, `media`)
- Test: `server/src/modules/streaming/streaming.int-test.ts` (describe `team leader live`)
- Docs: `docs/blueprint/04-database-design.md`

**Interfaces:**
- Consumes: `deviceSessionActive` (Task 1)
- Produces: `StreamingSessions.UserDeviceId: bigint | null` (FK `UserDevices.Id`) + index `IX_Stream_UserDevice ("UserDeviceId") WHERE "UserDeviceId" IS NOT NULL`

- [ ] **Step 1: เขียน integration test ที่ fail** ใน describe `team leader live` (หัวหน้าทีมคนเดิม `${PREFIX}leader` ที่มี `LEADER_REF`, `mobileSignIn` 2 เครื่อง A / B, `openTeamJob(..., [CODE])`)

```ts
it('revoking one device ends its live view at the next media request and leaves the other device playing', async () => {
  const a = await startWith(tokenA);
  const b = await startWith(tokenB);
  const [rowA] = await ctx.sql`select "UserDeviceId" from "StreamingSessions" where "SessionToken" = ${a.body.sessionToken}`;
  expect(String(rowA.UserDeviceId)).toBe(deviceA);
  await ctx.http.delete(`/api/auth/devices/${deviceA}`).set('Authorization', tokenB);
  const r = await ctx.http.get(a.body.playbackUrl);
  expect([r.status, r.body.code]).toEqual([404, 'STREAM_NOT_FOUND']);
  const [ended] = await ctx.sql`select "Status", "EndReason" from "StreamingSessions" where "SessionToken" = ${a.body.sessionToken}`;
  expect(ended).toEqual({ Status: 3, EndReason: 4 });
  expect((await ctx.http.get(b.body.playbackUrl)).status).toBe(200);
});
it('reset-access ends the live views of every device of the account', async () => {
  const a = await startWith(tokenA);
  await ctx.http.post(`/api/users/${leaderId}/reset-access`).set('Authorization', admin);
  expect((await ctx.http.get(a.body.playbackUrl)).status).toBe(404);
});
it('a web live view has no device and is not checked', async () => {
  const web = await start(leader);
  const [row] = await ctx.sql`select "UserDeviceId" from "StreamingSessions" where "SessionToken" = ${web.body.sessionToken}`;
  expect(row.UserDeviceId).toBeNull();
});
```

  `startWith(token)` = `ctx.http.post('/api/streams/live').set('Authorization', token).send({ deviceCode: CODE })` (ตรวจ `status` 200) · โควตาจอต่อผู้ใช้ (`streaming.max-concurrent-per-user`) ต้องพอ 2 จอ ถ้าไม่พอให้ปิดจอใน `afterEach` · ผู้กด reset-access ต้องมี `users:manage` (ถ้า `admin` ของไฟล์นี้ไม่มี ให้เพิ่มผู้ใช้ role `ADMIN`) · หลัง case reset-access ให้คืน `PasswordHash` ของหัวหน้าทีมด้วย `hashPassword(PASSWORD)` ก่อน case ถัดไปผูกเครื่อง

- [ ] **Step 2: รัน test ให้เห็นว่า fail** · Run: `npx vitest run --config vitest.integration.config.ts src/modules/streaming/streaming.int-test.ts -t "team leader live"` · Expected: FAIL (คอลัมน์ไม่มี / ได้ 200)

- [ ] **Step 3: schema + migration**
  - `StreamingSessions`: `UserDeviceId: ref('UserDeviceId', () => UserDevices.Id)` + `index('IX_Stream_UserDevice').on(t.UserDeviceId).where(sql\`${t.UserDeviceId} is not null\`)`
  - `npm run db:generate -- --name=stream_user_device` แล้วตรวจ SQL: `ALTER TABLE ... ADD COLUMN "UserDeviceId" bigint` + FK + index partial เท่านั้น ไม่มีคำสั่งอื่น (ถ้า drizzle-kit เสนอ drop schema `dss` หรือแตะตารางอื่น หยุดแล้วแก้ ห้าม apply)
  - `npm run db:prepare:test` ใน container

- [ ] **Step 4: ทำโค้ด**
  - `reserve`: insert `UserDeviceId: user.userDeviceId ?? null`
  - `media`: ต่อจากเงื่อนไขเดิมที่ `end(row, 4)` เพิ่มกรณี `row.UserDeviceId !== null && !(await deviceSessionActive(this.db, row.UserId, row.UserDeviceId))` ⇒ `end(row, 4)` + `throw gone()` · เช็คทุก request ไม่ใช้ `teamScopeChecks`

- [ ] **Step 5: รัน test ให้ผ่าน** · `src/modules/streaming/*.int-test.ts`, `src/modules/retention/*.int-test.ts` (FK ใหม่ต้องผ่าน test ที่ตรวจ FK / index), `src/db/*.int-test.ts` · Expected: PASS

- [ ] **Step 6: แก้ Part 4** บรรทัด **StreamingSessions** เพิ่ม `UserDeviceId` (FK `UserDevices`, null = เปิดจากเว็บ) + `IX_Stream_UserDevice` partial และรายชื่อ migration `0024_stream_user_device`

- [ ] **Step 7: ไม่ commit** เสนอข้อความ `feat(streaming): end live views of a device once it is no longer bound`

---

### Task 3: API ผู้ดูแล `GET` / `DELETE /users/:id/devices`

**Files:**
- Modify: `server/src/modules/auth/user-devices.service.ts`
- Modify: `server/src/modules/users/session-revocation.notifier.ts` (`REVOKE_REASON`)
- Modify: `server/src/modules/users/admin-protection.ts` (+ test เดิมของไฟล์นี้)
- Modify: `server/src/modules/users/users.service.ts`, `users.controller.ts`, `users.module.ts` (ถ้าต้อง inject `UserDevicesService`; `AuthModule` export ไว้แล้ว)
- Test: `server/src/modules/users/user-devices-admin.int-test.ts` (ใหม่)
- Docs: `docs/blueprint/05-api-design.md`

**Interfaces:**
- Consumes: `UserDevicesService.revokeInTx`, `disconnect`, `UserDeviceView`, `RevokedDevice`, `userDeviceNotFound` (มีอยู่แล้ว)
- Produces:
  - `UserDevicesService.listBound(userId: bigint): Promise<{ data: UserDeviceView[] }>` เฉพาะ `IsRevoked = false` และ `BoundAt IS NOT NULL` เรียง `BoundAt` desc
  - `UserDevicesService.revokeBound(userId: bigint, deviceId: bigint, reason: string): Promise<RevokedDevice>` · transaction: lock แถวที่ยังผูก (`FOR UPDATE`, `Id` + `UserId` + ไม่ revoked + `BoundAt` not null) ไม่เจอ ⇒ `throw userDeviceNotFound()` · เจอ ⇒ `revokeInTx` · หลัง commit `disconnect(deviceId, reason)`
  - `UsersService.listDevices(actor: AuthUser, id: bigint)` / `revokeDevice(actor: AuthUser, id: bigint, deviceId: bigint)` · `visible(actor, id)` แล้วไม่ใช่ `TEAM_LEADER` ⇒ `mobileAccessNotApplicable()`
  - Routes: `GET /api/users/:id/devices` (`@RequirePermission('users:manage')`, `@ApiOkResponse({ type: UserDeviceListDto })`, ไม่ audit) · `DELETE /api/users/:id/devices/:deviceId` (`@RequirePermission('users:manage')`, `@Audit('REVOKE_USER_DEVICE', 'UserDevices')`, `@ApiOkResponse({ type: RevokedDeviceDto })`, ทั้งสอง id ผ่าน `ParseBigIntPipe`)
  - `UserAction` เพิ่ม `'manage-devices'` push คู่กับ `'reset-access'`

- [ ] **Step 1: เขียน integration test ที่ fail** (หัวหน้าทีม 2 เครื่อง + หัวหน้าทีมอีกคน + `ADMIN` + `OPERATOR` + `SUPER_ADMIN`; ดักการส่ง `session:revoked` ด้วย spy บน `RealtimeGateway.revokeDeviceSessions` แบบ `user-devices.int-test.ts`)

```ts
it('lists only bound devices, newest binding first', async () => {
  await ctx.sql`update "UserDevices" set "IsRevoked" = true where "Id" = ${revokedId}`;
  const r = await http.get(`/api/users/${leaderId}/devices`).set('Authorization', admin);
  expect(r.status).toBe(200);
  expect(r.body.data.map((d: { id: string }) => d.id)).toEqual([deviceB, deviceA]);
});
it('revokes one device, audits it and disconnects only that device', async () => {
  const r = await http.delete(`/api/users/${leaderId}/devices/${deviceA}`).set('Authorization', admin);
  expect(r.status).toBe(200);
  expect(r.body).toMatchObject({ id: deviceA, revoked: true, revokedSessions: 1 });
  expect(revokeSpy).toHaveBeenCalledWith(BigInt(deviceA), expect.objectContaining({ scope: 'device', reason: 'ผู้ดูแลยกเลิกเครื่องนี้แล้ว' }));
  expect((await http.get('/api/auth/me').set('Authorization', tokenB)).status).toBe(200);
  const [audit] = await ctx.sql`select "Action", "EntityType", "EntityId" from "AuditLogs" where "Action" = 'REVOKE_USER_DEVICE' order by "Id" desc limit 1`;
  expect(audit).toEqual({ Action: 'REVOKE_USER_DEVICE', EntityType: 'UserDevices', EntityId: deviceA });
});
it('a second revoke of the same device is 404 and sends nothing', async () => {
  await http.delete(`/api/users/${leaderId}/devices/${deviceA}`).set('Authorization', admin);
  revokeSpy.mockClear();
  const again = await http.delete(`/api/users/${leaderId}/devices/${deviceA}`).set('Authorization', admin);
  expect([again.status, again.body.code]).toEqual([404, 'USER_DEVICE_NOT_FOUND']);
  expect(revokeSpy).not.toHaveBeenCalled();
});
it('refuses a device of another account, a non TEAM_LEADER account, a hidden account and callers without users:manage', async () => {
  expect((await http.delete(`/api/users/${otherLeaderId}/devices/${deviceA}`).set('Authorization', admin)).body.code).toBe('USER_DEVICE_NOT_FOUND');
  expect((await http.get(`/api/users/${operatorId}/devices`).set('Authorization', admin)).body.code).toBe('MOBILE_ACCESS_NOT_APPLICABLE');
  expect((await http.get(`/api/users/${superAdminId}/devices`).set('Authorization', admin)).status).toBe(404);
  expect((await http.get(`/api/users/${leaderId}/devices`).set('Authorization', operator)).status).toBe(403);
  expect((await http.delete(`/api/users/${leaderId}/devices/abc`).set('Authorization', admin)).body.code).toBe('VALIDATION_FAILED');
});
it('offers manage-devices only on TEAM_LEADER rows to users:manage holders', async () => {
  const r = await http.get(`/api/users/${leaderId}`).set('Authorization', admin);
  expect(r.body.availableActions).toContain('manage-devices');
});
```

  ใน test ของ `admin-protection` เพิ่ม: `TEAM_LEADER` ⇒ มี `'manage-devices'`, role อื่น ⇒ ไม่มี, ผู้กระทำไม่มี `users:manage` ⇒ `[]`

- [ ] **Step 2: รัน test ให้เห็นว่า fail** · `npx vitest run --config vitest.integration.config.ts src/modules/users/user-devices-admin.int-test.ts` · Expected: FAIL (404 route)

- [ ] **Step 3: ทำโค้ดตาม Interfaces** · `REVOKE_REASON.DEVICE_BY_ADMIN` · Swagger tag `users` + `@ApiErrorResponses({ 400: 'MOBILE_ACCESS_NOT_APPLICABLE · VALIDATION_FAILED', 404: 'NOT_FOUND · USER_DEVICE_NOT_FOUND' })`

- [ ] **Step 4: รัน test ให้ผ่าน** + `src/modules/users/*.int-test.ts`, `src/common/auth/route-guard-coverage.int-test.ts`, unit `admin-protection` · Expected: PASS

- [ ] **Step 5: แก้ Part 5** ส่วน `/users`: 2 endpoint, action `manage-devices`, reason ของ `session:revoked` และว่า token เครื่องได้ 401 `DEVICE_REVOKED` จาก guard ทุก route (DL126)

- [ ] **Step 6: ไม่ commit** เสนอข้อความ `feat(users): let admins list and revoke a team leader's bound devices`

---

### Task 4: Dialog "มือถือที่ผูก" ในหน้าผู้ใช้ระบบ + เอกสารปิดงาน

**Files:**
- Create: `client/src/features/users/userDevices.api.ts`, `client/src/features/users/userDevices.ts`, `client/src/features/users/components/UserDevicesDialog.tsx`
- Test: `client/src/features/users/userDevices.test.ts`, `client/src/features/users/components/UserDevicesDialog.test.tsx`
- Modify: `client/src/features/users/users.api.ts` (`actionSchema` + `'manage-devices'`)
- Modify: `client/src/features/users/UsersPage.tsx` + `UsersPage.test.tsx` (เมนูแถว)
- Modify: `client/src/i18n/locales/th/users.ts`, `client/src/i18n/locales/en/users.ts`
- Docs: `docs/blueprint/06-frontend-architecture.md`, `docs/blueprint/09-risks-open-questions.md` (DL126), `docs/blueprint/README.md` (ถ้ามีสรุปหน้าผู้ใช้ / device binding), `docs/guides/admin-mobile-team-leader.md`, `CLAUDE.md`, spec (สถานะ "ทำแล้ว")

**Interfaces:**
- Consumes: routes ของ Task 3 · response `{ data: UserDeviceView[] }` (`id`, `installationId`, `platform` 1 Android / 2 iOS, `deviceName`, `pushEnabled`, `isRevoked`, `lastSeenAt`, `createdAt`, `boundAt`, `pinLocked`) และ `RevokedDevice`
- Produces:
  - `userDevicesApi.listForUser(userId: string): Promise<{ data: UserDeviceRow[] }>` / `revokeForUser(userId: string, deviceId: string): Promise<RevokeDeviceResult>` (zod parse ทั้งคู่)
  - `deviceDisplayName(device: UserDeviceRow, t: Translate): string` (ชื่อ trim แล้วว่าง ⇒ ชื่อแพลตฟอร์ม) · `platformKey(platform: number): TranslationKey` (1 ⇒ Android, 2 ⇒ iOS, อื่น ⇒ ไม่ทราบ)
  - `UserDevicesDialog({ user: UserRow, onClose: () => void })` query key `['user-devices', user.id]`

- [ ] **Step 1: เขียน test ที่ fail**
  - `userDevices.test.ts`: `platformKey(1|2|9)`, `deviceDisplayName` มีชื่อ / ชื่อเป็นช่องว่าง / null
  - `UserDevicesDialog.test.tsx`:
    - โหลดแล้วแสดงแถวละเครื่อง: ชื่อ, แพลตฟอร์ม, ผูกเมื่อ, ใช้งานล่าสุด, ป้าย PIN ถูกล็อก เมื่อ `pinLocked`, ป้าย ปิดแจ้งเตือน เมื่อ `!pushEnabled`
    - ว่าง ⇒ ข้อความ "ยังไม่มีมือถือที่ผูก" · error ⇒ ปุ่มลองใหม่เรียก refetch
    - กด "ยกเลิกเครื่องนี้" ⇒ confirm (destructive) ⇒ ยืนยัน ⇒ `api.delete('/users/21/devices/7')` ⇒ toast สำเร็จ ⇒ refetch รายการ และ invalidate `['users']`
    - ยกเลิกล้มเหลว ⇒ toast ข้อความจาก server ⇒ refetch รายการ
  - `UsersPage.test.tsx` (ใช้ `renderUsersPage()` ที่มีอยู่): แถวที่มี `'manage-devices'` มีเมนู "มือถือที่ผูก" กดแล้วเปิด dialog · แถวที่ไม่มี action นี้ไม่มีเมนู

- [ ] **Step 2: รันให้เห็นว่า fail** · `npx vitest run src/features/users/` · Expected: FAIL

- [ ] **Step 3: ทำโค้ด**
  - ยึดรูปแบบ `UserDevicesDialog.tsx` ของระบบเก่า (`C:\Git\Internal-BodyCam\client\src\features\users\components\UserDevicesDialog.tsx`, อ่านอย่างเดียว) แต่ตัด web platform, biometric, แถวที่ยกเลิกแล้ว, `deviceId` / `appVersion`, `revokedReason` และ Alert เรื่อง PIN
  - เมนูแถว: `RowActionItem` ไอคอน `Smartphone` tone `neutral` ป้าย `users.devices.menu` วางก่อน "รีเซ็ตการเข้าใช้"
  - ข้อความ (th / en): เมนู "มือถือที่ผูก" / "Linked phones" · หัว dialog "มือถือที่ผูกของ {name}" · คำอธิบาย "ยกเลิกเครื่องที่หายหรือไม่ใช้แล้ว เครื่องอื่นของบัญชีใช้ต่อได้" · ว่าง "ยังไม่มีมือถือที่ผูก" · ปุ่ม "ยกเลิกเครื่องนี้" · confirm "{device} จะออกจากแอปทันที และภาพสดที่เปิดอยู่จะหยุด ถ้าจะใช้เครื่องนี้อีก หัวหน้าทีมต้องเข้าสู่ระบบและผูกเครื่องใหม่" · toast สำเร็จ "ยกเลิกเครื่องแล้ว" · toast ล้มเหลว "ยกเลิกเครื่องไม่สำเร็จ" · ป้าย "PIN ถูกล็อก" / "ปิดแจ้งเตือน" · คอลัมน์ "เครื่อง", "ระบบ", "ผูกเมื่อ", "ใช้งานล่าสุด"
  - ห้ามเอ่ยถึงแหล่งข้อมูล (DL64)

- [ ] **Step 4: รันให้ผ่าน** · `npx vitest run src/features/users/ src/i18n` แล้ว `npm run typecheck`, `npm run lint`, `npm run coverage` · Expected: PASS, coverage 100%

- [ ] **Step 5: ตรวจในเบราว์เซอร์** ถ้า api รันได้ (port 3000 บน host เคยถูกจองไว้ ถ้ารันไม่ได้ให้รายงานว่าไม่ได้ตรวจ ห้ามอ้างว่าตรวจแล้ว): login `companyadmin1` ด้วยรหัสจาก seed, เปิด `/users`, แถว `teamleader1` เมนู "มือถือที่ผูก"

- [ ] **Step 6: เอกสารปิดงาน**
  - Part 6 ช่อง **ผู้ใช้ระบบ**: เมนูแถว "มือถือที่ผูก" + dialog (DL126)
  - Part 9 §9.5: แถว DL126 / Q102 (รูปแบบแถวเดียวกับ DL125: decision | เหตุผล | ผู้ใช้) สรุปตาม spec รวม 2 การตัดสินของผู้ใช้ (ปิดช่องว่างแบบที่ 1, ยอมรับช่อง socket ค้างตอน Redis ล่ม) และการตัดสินของผู้ออกแบบใน spec §4 · ถ้างานอื่นใช้เลข DL126 / Q102 ไปแล้วให้ใช้เลขถัดไปและแก้ spec ตาม
  - `admin-mobile-team-leader.md`: หัวข้อมือถือหาย / เปลี่ยนเครื่อง ให้ใช้ "มือถือที่ผูก" ยกเลิกเครื่องเดียวก่อน "รีเซ็ตการเข้าใช้"
  - `CLAUDE.md`: บรรทัด device binding เพิ่มสรุปสั้น (admin `GET` / `DELETE /users/:id/devices`, `manage-devices`, guard / socket / refresh / media เช็ค `deviceSessionActive`), รายชื่อ migration เพิ่ม `0024_stream_user_device`, ช่วง DL เป็น DL1–DL126
  - spec: สถานะ "ทำแล้ว 2026-12-17 (plan นี้)"

- [ ] **Step 7: ไม่ commit** เสนอข้อความ `feat(users): linked phones dialog with per-device revoke`

---

### Task 5: ตรวจรวม

- [ ] **Step 1:** server `npm run lint`, `npm run typecheck`, `npm run coverage` (ใน container) · Expected: ผ่าน, coverage 100%
- [ ] **Step 2:** client `npm run lint`, `npm run typecheck`, `npm run coverage` · Expected: ผ่าน, coverage 100%
- [ ] **Step 3:** `grep` หา comment ใหม่ในไฟล์ที่แก้ (`//`, `/*`) นอกจาก tool directive · Expected: ไม่มี
- [ ] **Step 4:** รายงานสิ่งที่ตรวจไม่ได้ (เช่นตรวจเบราว์เซอร์ / แอปจริง) และรายการไฟล์ทั้งหมดพร้อมข้อความ commit ที่เสนอ
