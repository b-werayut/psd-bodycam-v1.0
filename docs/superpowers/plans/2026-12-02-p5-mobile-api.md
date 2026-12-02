# P5 Mobile API (หัวหน้าทีม) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** หัวหน้าทีม (`TEAM_LEADER`) ใช้แอปมือถือได้จริง — login แบบ body-mode + ทะเบียนเครื่อง, เห็นใบงาน / กล้องของทีมตัวเอง, ดูภาพสดกล้องของทีม, ได้ push "ใบงานใหม่ของทีม" + กล่องข้อความ — พร้อม Swagger และเอกสาร `docs/mobile/` ให้ทีม mobile

**Architecture:** allowlist ที่ `PermissionsGuard` (ผู้ใช้ scope `team` ผ่านเฉพาะ route `@TeamScoped`) + `TeamScopeService` (module ใหม่ `modules/mobile`) เป็นที่เดียวที่คำนวณ scope `team` · auth เดิมรับ `device` + refresh token ทาง header/body · module ใหม่ `modules/notifications` (ตาราง `Notifications`, inbox API, push tokens, ตัวส่ง push ใน worker `integration`) + `common/push` (FCM HTTP v1 port จาก reference) · client: หน้า "ใช้งานผ่านแอปมือถือ" + ช่องรหัสพนักงานในหน้า ผู้ใช้ระบบ

**Tech Stack:** NestJS 11 + Drizzle + class-validator + @nestjs/swagger + BullMQ + Socket.IO + Vitest (server) · React + TanStack Query + Vitest/Testing Library (client)

**Spec:** `docs/superpowers/specs/2026-12-02-p5-mobile-api-design.md`

## Global Constraints

- ห้าม comment ในโค้ด `server/` / `client/` (CLAUDE.md "Code comments: banned") — ยกเว้น SQL migration
- ห้าม `git add` / `commit` / `stash` / `reset` — ผู้ใช้ commit เอง ทุก task จบที่ "ไม่ commit"
- ข้อความถึง client ไทย · log / console อังกฤษ · UI ไม่บอกที่มาข้อมูล (DL64)
- JSON camelCase · id เป็น string · เวลา ISO UTC · list envelope `{ data, page, pageSize, total }` · error `AppException(status, code, message, details?)`
- ทุก handler มี `@Public` / `@LoginOnly` / `@RequirePermission` อย่างใดอย่างหนึ่ง · handler ที่ไม่ใช่ GET และไม่ public มี `@Audit` (route-guard test บังคับ)
- emit realtime / enqueue หลัง commit เท่านั้น · push / emit ล้มเหลว = log warn ไม่ทำให้ request ล้ม
- catalog permission คง 24 ตัว · enum smallint append-only · reference data ผ่าน data migration
- env push ใช้ชื่อเดิมของระบบเก่า: `PUSH_PROVIDER_DRIVER` (`mock` default | `fcm`), `FCM_SERVICE_ACCOUNT_FILE`, `FCM_SERVICE_ACCOUNT_JSON`, `FCM_PROJECT_ID`, `FCM_CLIENT_EMAIL`, `FCM_PRIVATE_KEY`, `FCM_TIMEOUT_MS` (10000) · ไม่เพิ่ม `firebase-admin`
- refresh token มือถือ: `REFRESH_TOKEN_TTL_HOURS_DEVICE` default **720** ชม. · เว็บ `REFRESH_TOKEN_TTL_HOURS` default 8
- ฟิลด์ที่มาจาก Booking ในเอกสาร mobile ติดป้าย **อาจเปลี่ยน**
- integration test ใช้ prefix เฉพาะของไฟล์ และล้างข้อมูลของตัวเองก่อน/หลัง · ผู้ใช้ทดสอบผ่าน `createTestUsers` / `dropTestUsers`

## Review Focus

1. **หัวหน้าทีมถูกย้ายทีมระหว่างเปิดแอปค้าง** — socket ย้าย room `team:{id}` ตาม และภาพสดที่เปิดค้างของกล้องที่ไม่อยู่ใน scope แล้วหยุดภายใน ~15 วินาที (Task 8 tests `leader move switches team room`, `media stops after scope loss`)
2. **refresh ที่ส่งทั้ง cookie และ `x-refresh-token`** — ใช้ header, ตอบ body, ไม่ set cookie, cookie เดิมยังใช้ได้ (Task 5 test `header wins over cookie`)
3. **inbox ข้อความเดิมถูกประมวลผลซ้ำ / retry** — แจ้งเตือนแถวเดียว push ครั้งเดียว (Task 9 test `reprocessing does not duplicate notifications`)
4. **เครื่องที่หลุดเพราะเปลี่ยนรหัสผ่านจากอีกเครื่อง / ใช้ refresh ซ้ำ** — ไม่ได้ push แม้ push token ยังไม่ถูก revoke (Task 10 test `device without live refresh token gets no push`)
5. **กล้องอยู่ใน Open ของทีมอื่นและ Planned ของเรา** — ไม่อยู่ใน `/mobile/me` cameras, live ⇒ 404, `availableActions` ว่าง (Task 4 test `other team open job wins`, Task 8 test `live outside scope is 404`)

---

## File Structure

Server (`server/src/`)
- `common/config/refresh-ttl.ts` (+ test) · `common/config/prod-readiness.ts` (+ test) — TTL มือถือ 720 · เช็ค push driver
- `db/schema.ts` · `drizzle/0018_p5_mobile.sql` (+ meta) — `Notifications`, `IX_WO_LeaderUser`, grants `TEAM_LEADER`
- `common/auth/team-scoped.decorator.ts` · `common/auth/permissions.guard.ts` · `common/auth/route-guard-coverage.int-test.ts` · `common/auth/permission-catalog.ts` · `common/auth/auth-user.ts` · `common/auth/access-token.ts` · `common/auth/jwt-auth.guard.ts`
- `modules/mobile/` — `team-scope.query.ts`, `scope-cameras.ts` (+ test), `team-scope.service.ts`, `mobile.service.ts`, `mobile.controller.ts`, `dto/*.dto.ts`, `mobile.module.ts`, `mobile.int-test.ts`, `team-scope.int-test.ts`
- `modules/auth/` — `dto/mobile-device.dto.ts`, `dto/login.dto.ts`, `dto/azure-login.dto.ts`, `dto/refresh.dto.ts`, `dto/auth-response.dto.ts`, `dto/user-device.dto.ts`, `refresh-token-source.ts` (+ test), `tokens.service.ts`, `auth.service.ts`, `auth.controller.ts`, `user-devices.service.ts`, `user-devices.controller.ts`, `auth.module.ts`, `mobile-auth.int-test.ts`, `user-devices.int-test.ts`
- `modules/users/` — `session-revocation.notifier.ts`, DTOs, `users.service.ts`, `users.mapper.ts`, `users.int-test.ts`
- `modules/booking-integration/projection/` — `booking-teams.ts`, `booking-projection.service.ts`, `leader-ref-reassign.ts` · `processing/booking-inbox.processor.ts` · `integration-worker.module.ts`
- `modules/work-orders/` — `work-order-writer.service.ts` (`leaderUserId` ใน change), `work-order-events.ts`
- `modules/realtime/` — `realtime-rooms.ts` (+ test), `realtime.gateway.ts`, `realtime.int-test.ts`
- `modules/streaming/` — `streaming.service.ts`, `streaming.controller.ts`, `start-live.dto.ts`, `live-session.dto.ts`, `streaming.module.ts`, `streaming.int-test.ts`
- `common/push/` — `push-provider.interface.ts`, `mock.push.provider.ts`, `fcm-credentials.ts` (+ test), `fcm.push.provider.ts` (+ test), `push.module.ts`
- `common/queue/queue.constants.ts` · `common/queue/queue.module.ts` — queue `notification-push`
- `modules/notifications/` — `notification-types.ts`, `team-job-message.ts` (+ test), `team-job-notifier.ts`, `notifications.service.ts`, `notifications.controller.ts`, `push-tokens.service.ts`, `push-tokens.controller.ts`, `notification-push.service.ts`, `notification-push.worker.ts`, `push-sweep.job.ts`, `notifications.module.ts`, `notifications-writer.module.ts`, `notification-push-worker.module.ts`, `dto/*.dto.ts`, `notifications.int-test.ts`, `notification-push.int-test.ts`
- `modules/retention/retention-rules.ts` · `retention.service.ts` · tests
- `common/http/error-response.dto.ts` · `bootstrap/swagger.ts` · `app.health.int-test.ts`
- `app.module.ts` · `worker.module.ts` · `test/int-helpers.ts` · `test/booking-fixtures.ts` (ใหม่)
- `.env.example` · `.env.production.example`

Client (`client/src/`)
- `features/auth/MobileOnlyPage.tsx` (+ test) · `app/router.tsx` (+ test) · `providers/RealtimeProvider.tsx` (+ test)
- `features/users/users.api.ts`, `userForm.ts` (+ test), `components/UserFormDialog.tsx` (+ test), `UsersPage.tsx` (+ test)
- `i18n/locales/th|en/auth.ts` (หรือไฟล์ auth เดิม), `users.ts`

Docs
- `docs/mobile/README.md`, `docs/mobile/mobile-api.md`, `docs/mobile/local-testing.md`
- `docs/blueprint/` Part 2, 4, 5, 6, 8, 9, README · `docs/runbooks/deploy-azure.md`, `local-dev.md` · `CLAUDE.md`

---

### Task 1: อายุ refresh token มือถือ 30 วัน

**Files:**
- Modify: `server/src/common/config/refresh-ttl.ts`, `server/src/common/config/refresh-ttl.test.ts` (สร้างถ้าไม่มี)
- Modify: `server/src/common/config/prod-readiness.ts:107-137`, `prod-readiness.test.ts`
- Modify: `server/.env.example`, `server/.env.production.example`

**Interfaces:**
- Produces: `DEFAULT_DEVICE_REFRESH_TTL_HOURS = 720` · `resolveRefreshTtl(env).deviceHours` = 720 เมื่อไม่ตั้ง · `refreshTtlMs(env, true)` = 720 ชม.

- [ ] **Step 1: เขียนเทส** `refresh-ttl.test.ts`:
  - `device TTL defaults to 720 hours`: `resolveRefreshTtl({}).deviceHours === 720`, `webHours === 8`
  - `device TTL follows env`: `{ REFRESH_TOKEN_TTL_HOURS_DEVICE: '48' }` ⇒ 48
  - `invalid device TTL falls back to 720 with a warning`: `'abc'` ⇒ 720 + warnings มี `REFRESH_TOKEN_TTL_HOURS_DEVICE`
  - `refreshTtlMs(env, true)` ของ `{}` = `720 * 3600 * 1000`
  - prod-readiness: ไม่ตั้ง ⇒ check `REFRESH_TOKEN_TTL_HOURS_DEVICE` level `pass` ข้อความมี `720` · ไม่มีคำว่า `/users page`
- [ ] **Step 2: รัน** `cd server; npx vitest run src/common/config/refresh-ttl.test.ts src/common/config/prod-readiness.test.ts` — Expected: FAIL (`deviceHours` = 8)
- [ ] **Step 3: แก้** `resolveRefreshTtl`: device ที่ `unset` / `invalid` ⇒ `DEFAULT_DEVICE_REFRESH_TTL_HOURS` · ข้อความ warn invalid ใช้ 720 · prod-readiness ข้อความ pass: `${deviceHours} h - mobile app sessions (registered device); a user revokes a device from the app, an admin suspends the account`
- [ ] **Step 4: รันเทสซ้ำ** — Expected: PASS
- [ ] **Step 5:** `.env.example` / `.env.production.example`: ใส่ `REFRESH_TOKEN_TTL_HOURS_DEVICE="720"` พร้อมคำอธิบายไทย (อายุ refresh token ของแอปมือถือ นับจากการต่ออายุครั้งล่าสุด)
- [ ] **Step 6:** ไม่ commit

---

### Task 2: Migration 0018 — `Notifications`, index, grants ของ `TEAM_LEADER`

**Files:**
- Modify: `server/src/db/schema.ts` (เพิ่ม `Notifications` + index `IX_WO_LeaderUser` ใน `WorkOrders`)
- Create: `server/drizzle/0018_p5_mobile.sql` (+ `meta/_journal.json`, `meta/0018_snapshot.json` จาก drizzle-kit)
- Modify: `server/src/common/auth/permission-catalog.ts` (`ROLE_PERMISSIONS.TEAM_LEADER`) + `permission-catalog.test.ts`
- Modify: `server/src/test/int-helpers.ts` (`dropTestUsers` ลบ `Notifications`)
- Test: `server/src/db/reference-data.int-test.ts` (มีอยู่ — ต้องผ่าน), เทส schema ที่มีอยู่

**Interfaces:**
- Produces: table `Notifications` = `Id`, `UserId` (FK Users NN), `NotificationType smallint NN`, `Title varchar(200) NN`, `Body varchar(500) NN`, `Data jsonb NN default '{}'`, `PushStatus smallint NN default 1`, `PushAttempts smallint NN default 0`, `SentAt tstz`, `ReadAt tstz`, `CreatedAt NN default now()` · indexes `IX_Notif_Unread (UserId) WHERE ReadAt IS NULL`, `IX_Notif_User_Created (UserId, CreatedAt DESC)`, `IX_Notif_PushPending (CreatedAt) WHERE PushStatus = 1`, unique `UQ_Notif_TeamJob ON (UserId, (Data->>'workOrderId')) WHERE NotificationType = 1`, `CK_Notif_PushStatus` (`PushStatus in (1,2,3,4)`) · `IX_WO_LeaderUser (LeaderUserId) WHERE LeaderUserId IS NOT NULL`
- Produces: `ROLE_PERMISSIONS.TEAM_LEADER = ['work-orders:read', 'booking:read', 'devices:read', 'streaming:view-live', 'notifications:read']`

- [ ] **Step 1: เขียนเทส** `permission-catalog.test.ts` `TEAM_LEADER grants the five mobile permissions` (เทียบ array ตามลำดับ catalog)
- [ ] **Step 2: รัน** `npx vitest run src/common/auth/permission-catalog.test.ts` — Expected: FAIL
- [ ] **Step 3:** แก้ `ROLE_PERMISSIONS` · เพิ่ม `Notifications` + `IX_WO_LeaderUser` ใน `schema.ts` (unique expression index ใส่ใน SQL ด้วยมือถ้า drizzle แสดงไม่ได้ — ให้ snapshot ตรงกับ SQL ที่ drift guard ตรวจ)
- [ ] **Step 4:** `npm run db:generate -- --name=p5_mobile` แล้วต่อท้ายไฟล์ SQL ด้วย data migration (idempotent):
  ```sql
  INSERT INTO "RolePermissions" ("RoleId", "PermissionId")
  SELECT r."Id", p."Id" FROM "Roles" r JOIN "Permissions" p
    ON p."Code" IN ('work-orders:read','booking:read','devices:read','streaming:view-live','notifications:read')
  WHERE r."Code" = 'TEAM_LEADER'
  ON CONFLICT DO NOTHING;
  ```
- [ ] **Step 5:** `dropTestUsers` เพิ่ม `delete from "Notifications" where "UserId" in ...` ก่อนลบ `Users`
- [ ] **Step 6: รัน** `npm run db:prepare:test` แล้ว `npx vitest run --config vitest.integration.config.ts src/db` — Expected: PASS (drift guard + reference data)
- [ ] **Step 7:** ไม่ commit

---

### Task 3: `@TeamScoped` + allowlist ที่ guard

**Files:**
- Create: `server/src/common/auth/team-scoped.decorator.ts`
- Modify: `server/src/common/auth/permissions.guard.ts`, `server/src/common/auth/route-guard-coverage.int-test.ts`
- Modify: `server/src/modules/auth/auth.controller.ts` (`me`, `changePassword`), `server/src/modules/streaming/streaming.controller.ts` (`start`, `sessions`, `stop`)
- Create test: `server/src/common/auth/team-scope-guard.int-test.ts`

**Interfaces:**
- Produces: `TEAM_SCOPED_KEY = 'teamScoped'` · `TeamScoped(): CustomDecorator` (ใช้ได้ทั้ง handler / class)
- Produces: deny ของ guard = audit `ACCESS_DENIED` `changes: { deniedReason: 'team-scope' }` + 403 `FORBIDDEN` "ไม่มีสิทธิ์ใช้งานส่วนนี้"

- [ ] **Step 1: เขียนเทส** `team-scope-guard.int-test.ts` (ผู้ใช้ `t5g_leader` role `TEAM_LEADER`, `t5g_viewer` role `VIEWER`):
  - `team leader is refused on web endpoints`: `GET /api/work-orders`, `/api/devices`, `/api/dashboard/overview`, `/api/alerts`, `/api/tracking/positions` ⇒ 403 `FORBIDDEN`
  - `team leader passes on team-scoped routes`: `GET /api/auth/me` ⇒ 200, `GET /api/streams/sessions` ⇒ 200
  - `extra grants do not open web endpoints`: insert grant `dashboard:view` ให้ role `TEAM_LEADER` แล้ว login ใหม่ ⇒ `/api/dashboard/overview` ยัง 403 (ลบ grant ใน `finally`)
  - `viewer is unaffected`: viewer `GET /api/work-orders` ⇒ 200
  - audit: แถว `AuditLogs` ล่าสุดของ leader มี `Action = 'ACCESS_DENIED'` และ `Changes->>'deniedReason' = 'team-scope'`
- [ ] **Step 2: เพิ่มเทสใน** `route-guard-coverage.int-test.ts` `team-scoped routes are exactly the allowlist`: เก็บ `Controller.method` ที่ `TEAM_SCOPED_KEY` เป็น true แล้ว `toEqual` รายการคงที่ (ตอนนี้ `AuthController.me`, `AuthController.changePassword`, `StreamingController.start`, `StreamingController.sessions`, `StreamingController.stop` — task หลังเพิ่มชื่อในรายการนี้)
- [ ] **Step 3: รัน** `npx vitest run --config vitest.integration.config.ts src/common/auth` — Expected: FAIL
- [ ] **Step 4:** สร้าง decorator · ใน `PermissionsGuard.canActivate` หลังได้ `user` และก่อนเช็ค `LOGIN_ONLY_KEY`: ถ้า `ROLE_SCOPE[user.roleCode] === 'team'` และ `!reflector.getAllAndOverride(TEAM_SCOPED_KEY, targets)` ⇒ `deny(user, req, 'team-scope')` (เปลี่ยน `deny` ให้เขียน `deniedReason` เมื่อได้ string `'team-scope'`, คง `deniedPermissions` แบบเดิมสำหรับกรณีอื่น) · ติด `@TeamScoped()` 5 handler ข้างบน
- [ ] **Step 5: รัน** เทสเดิมอีกครั้ง + `npx vitest run src/common/auth` — Expected: PASS
- [ ] **Step 6:** ไม่ commit

---

### Task 4: Scope `team` — `TeamScopeService`

**Files:**
- Create: `server/src/modules/mobile/team-scope.query.ts`, `scope-cameras.ts`, `scope-cameras.test.ts`, `team-scope.service.ts`, `mobile.module.ts`, `team-scope.int-test.ts`
- Create: `server/src/test/booking-fixtures.ts`
- Modify: `server/src/app.module.ts` (import `MobileModule`)

**Interfaces:**
- Produces (`team-scope.query.ts`): `type TeamRef = { id: bigint; code: string; name: string }` · `activeLeaderTeam(db: DrizzleExecutor, userId: bigint): Promise<TeamRef | null>` (TeamMembers `UserId`, `Role = 1`, `ValidTo is null`, `ValidFrom <= now()`, ทีมไม่ถูกลบ)
- Produces (`scope-cameras.ts`): `scopedCameraIds(input: { myOpen: bigint[]; myPlanned: bigint[]; othersOpen: bigint[] }): bigint[]` = `myOpen ∪ (myPlanned − othersOpen)` ไม่ซ้ำ เรียงจากน้อยไปมาก
- Produces (`TeamScopeService`, exported by `MobileModule`):
  - `teamOf(userId: bigint): Promise<TeamRef | null>`
  - `jobCondition(userId: bigint, team: TeamRef | null): SQL` — `WorkOrders.TeamId = team.id OR WorkOrders.LeaderUserId = userId` (ไม่มีทีม ⇒ เฉพาะ `LeaderUserId`)
  - `cameras(userId: bigint): Promise<ScopedCamera[]>` — `ScopedCamera = { id: bigint; deviceCode: string; name: string | null; kind: number; vendorDeviceId: string; streamingEnabled: boolean; status: number }` เรียงตาม `deviceCode`
  - `canViewDevice(userId: bigint, deviceId: bigint): Promise<boolean>`
- Produces (`booking-fixtures.ts`): `ingestJob(sql: TestSql, db: DrizzleDB, prefix: string, job: Partial<InboundJobV1> & { jobId: string }, now: Date, gateway?: RealtimeGateway): Promise<string>` (คืน workOrderId — ย้าย logic จาก `work-orders.int-test.ts`) · `cleanupBooking(sql: TestSql, prefix: string): Promise<void>` (WorkOrderEvents, Notifications ที่ `Data->>'workOrderId'` อยู่ในใบงานของ prefix, WorkOrders, BookingJobs, IntegrationInbox, TeamMembers, Teams ของ prefix)

- [ ] **Step 1: เขียนเทส** `scope-cameras.test.ts`: `open cameras always in scope`, `planned camera dropped when another team has it open` (myPlanned `[5n,6n]`, othersOpen `[6n]` ⇒ `[5n]`), `no duplicates` (myOpen `[3n]`, myPlanned `[3n]` ⇒ `[3n]`)
- [ ] **Step 2: รัน** `npx vitest run src/modules/mobile/scope-cameras.test.ts` — Expected: FAIL (module not found)
- [ ] **Step 3:** เขียน `scopedCameraIds`
- [ ] **Step 4: เขียนเทส** `team-scope.int-test.ts` (prefix `T5S-`, ผู้ใช้ `t5s_lead_a` ref `T5S-EMP-A`, `t5s_lead_b` ref `T5S-EMP-B`, กล้อง 3 ตัวสร้างตรงใน `Devices`):
  - `no team and no jobs gives empty scope`: `teamOf` null, `cameras` `[]`
  - `leader ref on a planned job puts its cameras in scope before check-in` (ใบงาน planned `leaderRef` A, camera C1 ⇒ `cameras(A)` = [C1], `teamOf(A)` null)
  - `check-in makes the user leader of the team` ⇒ `teamOf(A).code` = teamRef
  - `other team open job wins`: B มีใบงาน Open (check-in แล้ว) ที่ใช้ C2 · A มี Planned ที่ใช้ C2 ⇒ `canViewDevice(A, C2)` false, `canViewDevice(B, C2)` true
  - `closed jobs give no cameras`, `deleted devices are excluded`
- [ ] **Step 5: รัน** `npx vitest run --config vitest.integration.config.ts src/modules/mobile/team-scope.int-test.ts` — Expected: FAIL
- [ ] **Step 6:** เขียน `activeLeaderTeam`, `TeamScopeService` (ใบงานใน scope ที่ Status 6 / 1 → `BookingJobs.DeviceRefs` → `resolveDeviceRefs`; `othersOpen` = กล้องจาก Open ที่ไม่อยู่ใน `jobCondition` ที่ resolve ตรงกับกล้องใน myPlanned) · `MobileModule` providers/exports `TeamScopeService` · ย้าย `ingest` ของ `work-orders.int-test.ts` ไปใช้ `ingestJob`
- [ ] **Step 7: รัน** เทส Step 4 + `src/modules/work-orders` — Expected: PASS
- [ ] **Step 8:** ไม่ commit

---

### Task 5: Auth แบบมือถือ (device + body-mode refresh)

**Files:**
- Create: `server/src/modules/auth/dto/mobile-device.dto.ts`, `dto/refresh.dto.ts`, `refresh-token-source.ts`, `refresh-token-source.test.ts`, `user-devices.service.ts`, `mobile-auth.int-test.ts`
- Modify: `dto/login.dto.ts`, `dto/azure-login.dto.ts`, `tokens.service.ts`, `auth.service.ts`, `auth.controller.ts`, `auth.module.ts`
- Modify: `server/src/common/auth/auth-user.ts`, `access-token.ts` (+ `access-token.test.ts`), `jwt-auth.guard.ts`

**Interfaces:**
- Produces: `MobileDeviceDto { installationId: string (IsUUID 4); platform: 1 | 2 (IsIn([1,2])); deviceName?: string (trim, ≤ 100) }` · `LoginDto.device?` / `AzureLoginDto.device?` (`@ValidateNested` + `@Type`)
- Produces: `JwtPayload.did?: string` · `AuthUser.userDeviceId: bigint | null` (guard ตั้งจาก `did`)
- Produces: `readRefreshToken(req: { headers: IncomingHttpHeaders; body?: unknown }): { raw: string; mode: 'body' | 'cookie' } | null` — ลำดับ header `x-refresh-token` → body `refreshToken` → cookie
- Produces: `TokensService.issueRefreshToken(userId: bigint, executor?: DrizzleExecutor, userDeviceId?: bigint | null): Promise<string>` (มี device ⇒ `refreshTtlMs(env, true)`) · `rotate(raw): Promise<{ userId: bigint; newRaw: string; userDeviceId: bigint | null }>` (คง `UserDeviceId`; เครื่อง `IsRevoked` ⇒ revoke token นั้น + 401 `DEVICE_REVOKED`; สำเร็จ ⇒ `UserDevices.LastSeenAt = now()`) · `revoke(raw): Promise<{ userId: bigint; userDeviceId: bigint | null } | null>`
- Produces: `UserDevicesService.register(executor: DrizzleExecutor, userId: bigint, device: MobileDeviceDto): Promise<{ id: bigint; installationId: string }>` (upsert ตาม `UQ_UserDevices_User_Installation`: `Platform`, `DeviceName` ถ้าส่ง, `IsRevoked=false`, `LastSeenAt=now()`) · `revokePushTokensOfDevice(executor, userDeviceId: bigint): Promise<number>`
- Produces: `SignedIn = { accessToken; refreshToken; user; device: { id: string; installationId: string } | null }` · `AuthService.login(username, password, device?)`, `loginWithAzure(idToken, device?)`, `refresh(raw)`, `logout(raw)` (token ผูกเครื่อง ⇒ revoke push token ของเครื่องด้วย)
- Produces: response โหมดมือถือ `{ accessToken, refreshToken, user, device }` ไม่ set cookie · refresh body-mode `{ accessToken, refreshToken, user }`

- [ ] **Step 1: เขียนเทส** `refresh-token-source.test.ts`: `header wins over body and cookie`, `body when no header`, `cookie fallback returns mode cookie`, `blank header is ignored`, `none gives null`
- [ ] **Step 2: เขียนเทส** `mobile-auth.int-test.ts` (prefix `t5a_`, leader + operator, password `Test@12345`, installationId `randomUUID()`):
  - `password login with device returns tokens in body and registers the device`: 200, `refreshToken` string, `device.installationId`, ไม่มี header `set-cookie`, แถว `UserDevices` 1 แถว, `RefreshTokens.UserDeviceId` = device id, `ExpiresAt - CreatedAt` ≈ 720 ชม. (±1 นาที)
  - `access token carries did`: `verifyAccessToken(accessToken).did` = device id
  - `non team leader cannot log in from the app`: operator + device ⇒ 403 `MOBILE_ROLE_NOT_ALLOWED`, ไม่มีแถว `UserDevices`
  - `wrong password with device still counts toward lockout`: ผิด 3 ครั้ง ⇒ ครั้งที่ 3 ได้ 401 `ACCOUNT_LOCKED_TEMPORARY`
  - `refresh with x-refresh-token rotates in body`: 200, token ใหม่ ≠ เก่า, ไม่ set cookie, token เก่าใช้ซ้ำหลัง 10 วินาที ⇒ 401 (ใช้ `update "RefreshTokens" set "ReplacedAt" = now() - interval '11 seconds'` จำลอง)
  - `refresh with body refreshToken works`
  - `header wins over cookie`: login เว็บ (cookie) + login มือถือ, refresh ที่ส่งทั้ง cookie และ header ⇒ ใช้ header (`RefreshTokens` ของ cookie ยังไม่ revoked), ไม่ set cookie
  - `revoked device cannot refresh`: `update "UserDevices" set "IsRevoked" = true` ⇒ 401 `DEVICE_REVOKED`
  - `logout with header revokes the token and the device push tokens`: insert `PushTokens` ผูกเครื่อง ⇒ 204, token revoked, `PushTokens.IsRevoked` true, `UserDevices` ยังอยู่
  - `login again on a revoked device re-enables it`
  - `web cookie flow unchanged`: login ไม่ส่ง device ⇒ set-cookie มี `refresh_token`, body ไม่มี `refreshToken`
  - `change-password in body mode keeps the current device session`: ส่ง header ⇒ token ของ header ยังใช้ได้, token ของอีกเครื่อง revoked
- [ ] **Step 3: รัน** `npx vitest run src/modules/auth/refresh-token-source.test.ts` และ `npx vitest run --config vitest.integration.config.ts src/modules/auth/mobile-auth.int-test.ts` — Expected: FAIL
- [ ] **Step 4:** เขียนตาม Interfaces · `AuthService.signIn(user, device?)`: มี device ⇒ เช็ค role `TEAM_LEADER` ก่อน (ไม่ใช่ ⇒ audit `LOGIN_FAILED` reason `mobile-role` + 403 `MOBILE_ROLE_NOT_ALLOWED` "แอปนี้สำหรับหัวหน้าทีม ใช้งานบทบาทอื่นผ่านเว็บ") แล้ว `register` + `issueRefreshToken(user.Id, tx, device.id)` ใน transaction เดียว · access token ใส่ `did` (ตอน refresh ใส่จาก `userDeviceId` ของ rotate) · controller: `issue(res, signedIn, mode)` set cookie เฉพาะ `mode = 'cookie'` (login ไม่มี device = cookie) · `refresh` / `logout` / `changePassword` ใช้ `readRefreshToken` · `@ApiHeader({ name: 'x-refresh-token', required: false })` บน refresh / logout / change-password
- [ ] **Step 5: รัน** เทส Step 3 + `npx vitest run --config vitest.integration.config.ts src/modules/auth src/modules/users` + `npx vitest run src/common/auth` — Expected: PASS (เทส auth เดิมไม่พัง)
- [ ] **Step 6:** ไม่ commit

---

### Task 6: `/auth/devices` + เพิกถอนเครื่องตัด socket ของเครื่องนั้น

**Files:**
- Create: `server/src/modules/auth/user-devices.controller.ts`, `dto/update-user-device.dto.ts`, `dto/user-device.dto.ts`, `user-devices.int-test.ts`
- Modify: `user-devices.service.ts`, `auth.module.ts`
- Modify: `server/src/modules/users/session-revocation.notifier.ts`
- Modify: `server/src/modules/realtime/realtime-rooms.ts` (+ test), `realtime.gateway.ts`
- Modify: `server/src/common/auth/route-guard-coverage.int-test.ts` (รายการ allowlist)

**Interfaces:**
- Consumes: `UserDevicesService.register`, `revokePushTokensOfDevice` (Task 5) · `AuthUser.userDeviceId`
- Produces: `SessionRevocation = { scope: 'account'; reason: string } | { scope: 'device'; userDeviceId: string; reason: string }` · `REVOKE_REASON.DEVICE = 'เครื่องนี้ถูกเพิกถอนแล้ว'`
- Produces: `deviceRoom(id: bigint | string): string` = `device:{id}` · `roomsForClient` เพิ่ม `deviceRoom(userDeviceId)` เมื่อ identity มี `userDeviceId` · `RealtimeGateway.revokeDeviceSessions(userDeviceId: bigint, payload: SessionRevocation): void` (emit `session:revoked` + `disconnectSockets(true)` ของ room นั้น)
- Produces: `UserDeviceView = { id; installationId; platform; deviceName; pushEnabled; isRevoked; lastSeenAt; createdAt }` · `UserDevicesService.list(userId): Promise<{ data: UserDeviceView[] }>`, `update(userId, id: string, dto: UpdateUserDeviceDto): Promise<UserDeviceView>`, `revoke(userId, id: string): Promise<{ id: string; revoked: true; revokedSessions: number; revokedPushTokens: number }>`
- Routes (`@Controller('auth/devices')`, `@LoginOnly`, `@TeamScoped`): `GET /`, `PATCH /:id` `@Audit('UPDATE_USER_DEVICE','UserDevices')`, `DELETE /:id` `@Audit('REVOKE_USER_DEVICE','UserDevices')` · ไม่ใช่ของตัวเอง / id ผิดรูป ⇒ 404 `USER_DEVICE_NOT_FOUND` "ไม่พบเครื่องนี้"

- [ ] **Step 1: เขียนเทส** `realtime-rooms.test.ts` `device session joins its device room` (identity `userDeviceId: '9'` ⇒ rooms มี `device:9`) และ `web session has no device room`
- [ ] **Step 2: เขียนเทส** `user-devices.int-test.ts` (prefix `t5d_`, leader 2 คน, login มือถือ 2 เครื่องของคนแรก):
  - `lists only own devices` · `patch pushEnabled and deviceName` · `other user's device is 404` (`PATCH` / `DELETE`) · `bad id is 404`
  - `delete revokes the device sessions and push tokens`: ผลมี `revokedSessions` ≥ 1, `revokedPushTokens` 1 · refresh ของเครื่องนั้น ⇒ 401 `DEVICE_REVOKED` · อีกเครื่องยัง refresh ได้
  - `delete emits session:revoked to the device room only`: ใช้ `recordingGateway()` แทน `bus` (หรือ spy `revokeDeviceSessions`) ⇒ room `device:{id}` event `session:revoked` payload `{ scope: 'device', userDeviceId }`, ไม่มี emit ไป `user:{id}`
- [ ] **Step 3: รัน** `npx vitest run src/modules/realtime/realtime-rooms.test.ts` + `npx vitest run --config vitest.integration.config.ts src/modules/auth/user-devices.int-test.ts` — Expected: FAIL
- [ ] **Step 4:** เขียนตาม Interfaces · gateway `authenticate` เก็บ `payload.did` ลง `socket.data.access.userDeviceId` · emit หลัง transaction commit · route-guard allowlist เพิ่ม `UserDevicesController.list`, `.update`, `.revoke`
- [ ] **Step 5: รัน** เทส Step 3 + `src/common/auth/route-guard-coverage.int-test.ts` + `src/modules/realtime` — Expected: PASS
- [ ] **Step 6:** ไม่ commit

---

### Task 7: `/mobile/me`, `/mobile/jobs`, `/mobile/jobs/:workOrderId`

**Files:**
- Create: `server/src/modules/mobile/mobile.service.ts`, `mobile.controller.ts`, `dto/query-mobile-jobs.dto.ts`, `dto/mobile-me.dto.ts`, `dto/mobile-job.dto.ts`, `mobile.int-test.ts`
- Modify: `mobile.module.ts`, `route-guard-coverage.int-test.ts`

**Interfaces:**
- Consumes: `TeamScopeService` (Task 4) · `work-order.view.ts` (`bookingFullOf`, `bookingSummaryOf`, `WorkOrderRecord`) · `resolveDeviceRefs` · `SettingsService.getBool('streaming.enabled')`
- Produces: `QueryMobileJobsDto { status?: 'planned' | 'open' | 'recent'; page = 1; pageSize = 20 (≤ 100) }`
- Produces DTO classes (มี `@ApiProperty` ครบทุก field — plugin ไม่ทำงานใต้ vitest): `MobileMeDto { user: MobileUserDto; team: MobileTeamDto | null; cameras: MobileCameraDto[] }` (`MobileUserDto { id; username; firstName; lastName; employeeRef: string | null }`, `MobileTeamDto { id; code; name }`, `MobileCameraDto { deviceId; deviceCode; name: string | null; kind: number }`) · `MobileJobRowDto { workOrderId; workOrderNo; status; title; externalJobNo; doNo; shNo; plannedStartAt; plannedEndAt; checkInAt; checkOutAt; site: { name; address } | null; cameras: MobileJobCameraDto[] }` · `MobileJobPageDto { data: MobileJobRowDto[]; page; pageSize; total }` · `MobileJobDetailDto { workOrderId; workOrderNo; status; title; booking; team: MobileTeamRefDto | null; leader: { id; name } | null; cameras: MobileJobDetailCameraDto[] (+ availableActions: 'viewLive'[]); sessions: { deviceCode; startedAt; endedAt }[] }`
- Produces: `booking` ของรายละเอียด = `bookingFullOf` ตัด `raw` เมื่อผู้ใช้มี `booking:read` ไม่งั้น `bookingSummaryOf` (เหมือนเว็บ)
- Routes (`@Controller('mobile')`, class `@TeamScoped`, `@ApiTags('mobile')`, `@ApiBearerAuth()`): `GET me` `@LoginOnly` · `GET jobs` `@RequirePermission('work-orders:read')` · `GET jobs/:workOrderId` `@RequirePermission('work-orders:read')` `@Audit('VIEW_WORK_ORDER','WorkOrders')` · role ที่ `ROLE_SCOPE` ไม่ใช่ `team` ⇒ 403 `FORBIDDEN` (เช็คใน service รวม `SUPER_ADMIN`)
- `MobileService.me(user)`, `jobs(user, query)`, `job(user, id: string)` · `recent` = Status 2/3 และ `ClosedAt >= now() - 7 days` · ไม่ส่ง status = 6 + 1 เรียง open ก่อน · planned เรียง `BookingJobs.PlannedStartAt asc nulls last, WorkOrders.Id asc` · open `BookingJobs.BookingCheckInAt desc nulls last, Id desc` · recent `WorkOrders.ClosedAt desc, Id desc` · `site` = `SiteName` / `SiteAddress` (ทั้งคู่ null ⇒ `site: null`)

- [ ] **Step 1: เขียนเทส** `mobile.int-test.ts` (prefix `T5M-`, ผู้ใช้ `t5m_lead_a` ref `T5M-EMP-A`, `t5m_lead_b`, `t5m_operator`; ingest ผ่าน `ingestJob`):
  - `me without team or jobs`: `team` null, `cameras` `[]`, `user.employeeRef` = ref
  - `jobs default lists planned and open of my scope only`: ใบงานของ B ไม่ปรากฏ · open มาก่อน planned
  - `recent lists closed and cancelled within 7 days` (ปิดเมื่อ 8 วันก่อนไม่ปรากฏ — ปรับ `ClosedAt` ด้วย SQL)
  - `job detail of another team is 404 NOT_FOUND` · `bad id is 404`
  - `job detail shows booking without raw and cameras with viewLive` (`booking.raw` undefined · กล้อง online/offline ไม่มีฟิลด์ status)
  - `viewLive hidden when streaming disabled or camera retired or camera in other team open job`
  - `operator gets 403 on mobile routes` · `pageSize above 100 is 400`
  - `job detail writes VIEW_WORK_ORDER audit`
- [ ] **Step 2: รัน** `npx vitest run --config vitest.integration.config.ts src/modules/mobile/mobile.int-test.ts` — Expected: FAIL
- [ ] **Step 3:** เขียน service / controller / DTO ตาม Interfaces (select คอลัมน์แบบ `recordColumns` ของ work-orders — export `recordColumns` + `base()` เป็นฟังก์ชันจาก `work-orders.service.ts` ถ้าช่วยไม่ให้ copy) · allowlist เพิ่ม `MobileController.me`, `.jobs`, `.job`
- [ ] **Step 4: รัน** เทส Step 2 + route-guard — Expected: PASS
- [ ] **Step 5:** ไม่ commit

---

### Task 8: Live ของหัวหน้าทีม + realtime rooms + ย้ายหัวหน้า

**Files:**
- Modify: `server/src/modules/streaming/streaming.service.ts`, `streaming.module.ts`, `streaming.int-test.ts`
- Modify: `server/src/modules/realtime/realtime-rooms.ts` (+ test), `realtime.gateway.ts`, `realtime.int-test.ts`
- Modify: `server/src/modules/work-orders/work-order-writer.service.ts` (`WorkOrderChange.leaderUserId`), `work-order-events.ts`
- Modify: `server/src/modules/booking-integration/projection/booking-teams.ts`, `booking-projection.service.ts`, `processing/booking-inbox.processor.ts` (+ int tests ที่เกี่ยว)

**Interfaces:**
- Consumes: `TeamScopeService.canViewDevice`, `activeLeaderTeam` (Task 4)
- Produces: `teamRoom(id: bigint | string): string` = `team:{id}` · `roomsForClient(identity: { sub: string; roleCode: string; permissions: readonly string[]; teamId?: string | null; userDeviceId?: string | null }): string[]` — `TEAM_LEADER` ⇒ `['org', 'user:{sub}', 'team:{teamId}'?]` (+ device room) · role อื่นเหมือนเดิม
- Produces: `moveLeader(tx, teamId, userId): Promise<{ moved: boolean; fromUserIds: bigint[] }>` · projection result `applied` เพิ่ม `leaderMove: { teamId: bigint; fromUserIds: bigint[]; toUserId: bigint } | null`
- Produces: `RealtimeGateway.moveTeamRoom(move: { teamId: bigint; fromUserIds: bigint[]; toUserId: bigint }): void` (`bus.in(user:{from}).socketsLeave(team:{id})`, `bus.in(user:{to}).socketsJoin(team:{id})`; bus ไม่รองรับ ⇒ log warn)
- Produces: `WorkOrderChange.leaderUserId: bigint | null` · `emitWorkOrderChanged` ส่งเพิ่มไป `user:{leaderUserId}`
- Produces: `StreamingService.startLive` — role scope `team` ⇒ `canViewDevice` false ⇒ 404 `DEVICE_NOT_FOUND` "ไม่พบกล้อง" · media ของ session `SessionType 1` ที่ผู้ใช้ `TEAM_LEADER` ⇒ permission + scope ผ่าน cache `Map<sessionToken, { ok: boolean; checkedAt: number }>` TTL `15_000` ms (หลุด scope ⇒ ปิด session แบบเดียวกับกรณีสิทธิ์หาย) · playback / recordings / talk ยังปฏิเสธ `TEAM_LEADER`

- [ ] **Step 1: เขียนเทส** `realtime-rooms.test.ts`: `team leader joins org, user and team rooms`, `team leader without team has no team room`, `team leader never joins tracking/alerts/work-orders even with grants`
- [ ] **Step 2: เขียนเทส** `streaming.int-test.ts` (แก้เทสเดิมที่คาด 403 ของ `TEAM_LEADER`):
  - `team leader starts live on a team camera` (มี mock DSS ตามเทสเดิม) ⇒ 200
  - `live outside scope is 404`: กล้องของทีมอื่น ⇒ 404 `DEVICE_NOT_FOUND` · กล้องที่อยู่ใน Open ของทีมอื่น + Planned ของเรา ⇒ 404
  - `media stops after scope loss`: เปิด live แล้วปิดใบงาน (Status 2) + เลื่อน cache (`vi.setSystemTime` หรือ inject clock) ⇒ media ตอบ 404 `STREAM_NOT_FOUND` และ session ปิด
  - `team leader still cannot use playback or recordings` ⇒ 403
- [ ] **Step 3: เขียนเทส** `realtime.int-test.ts`:
  - `team leader socket receives workorder:changed of its team` (socket.io-client ต่อด้วย token หัวหน้าที่มีทีม แล้ว emit ผ่าน `emitWorkOrderChanged`)
  - `leader without team receives workorder:changed of jobs naming it` (ผ่าน `user:{id}`)
  - `leader move switches team room`: `moveTeamRoom({ teamId, fromUserIds: [A], toUserId: B })` ⇒ socket ของ B ได้ event ของทีม, A ไม่ได้
- [ ] **Step 4: รัน** `npx vitest run src/modules/realtime` + `npx vitest run --config vitest.integration.config.ts src/modules/streaming src/modules/realtime` — Expected: FAIL
- [ ] **Step 5:** เขียนตาม Interfaces · gateway `authenticate` ของ `TEAM_LEADER` เรียก `activeLeaderTeam` เก็บ `teamId` · processor `emitAfterCommit` เรียก `moveTeamRoom` เมื่อมี `leaderMove` · `StreamingModule` import `MobileModule` · writer ใส่ `leaderUserId` ทุก change (`currentAsUpdated` ด้วย)
- [ ] **Step 6: รัน** เทส Step 4 + `src/modules/booking-integration src/modules/work-orders src/modules/talk` (integration) — Expected: PASS
- [ ] **Step 7:** ไม่ commit

---

### Task 9: Notifications — บันทึกใน transaction, inbox API, push tokens

**Files:**
- Create: `server/src/modules/notifications/notification-types.ts`, `team-job-message.ts`, `team-job-message.test.ts`, `team-job-notifier.ts`, `notifications-writer.module.ts`, `notifications.service.ts`, `notifications.controller.ts`, `push-tokens.service.ts`, `push-tokens.controller.ts`, `dto/query-notifications.dto.ts`, `dto/register-push-token.dto.ts`, `dto/notification.dto.ts`, `notifications.module.ts`, `notifications.int-test.ts`
- Modify: `server/src/common/queue/queue.constants.ts`, `queue.module.ts` (+ `queue.constants.test.ts`)
- Modify: `server/src/modules/booking-integration/processing/booking-inbox.processor.ts`, `integration-worker.module.ts`, ทุกที่ที่ `new BookingInboxProcessor(` (grep แล้วแก้ — รวม `test/booking-fixtures.ts`)
- Modify: `server/src/app.module.ts`, `route-guard-coverage.int-test.ts`

**Interfaces:**
- Produces: `NOTIFICATION_TYPE = { TEAM_JOB_CREATED: 1 } as const` · `PUSH_STATUS = { PENDING: 1, SENT: 2, FAILED: 3, SKIPPED: 4 } as const` · `NOTIFICATION_TYPE_NAME: Record<number, 'team-job-created'>`
- Produces: `teamJobMessage(input: { workOrderNo: string; title: string; plannedStartAt: Date | null }): { title: string; body: string }` — title `'ใบงานใหม่ของทีม'` · body `'{workOrderNo} · {title}'` + `' · เริ่ม dd/MM/yyyy HH:mm'` (Asia/Bangkok) เมื่อมีเวลา · body ตัดที่ 500
- Produces: `TeamJobNotifier.record(tx: DrizzleTx, change: WorkOrderChange): Promise<RecordedNotification[]>` (`RecordedNotification = { id: bigint; userId: bigint; workOrderId: bigint }`) — ทำเมื่อ `change.change === 'created'` และ `status` ∈ {6, 1} · อ่าน `WorkOrders.WorkOrderNo` / `Title` + `BookingJobs.PlannedStartAt` ใน tx เดียวกัน · ผู้รับ = หัวหน้า active ของ `change.teamId` ∪ `change.leaderUserId` ที่ role `TEAM_LEADER`, `Status = 1`, ไม่ถูกลบ · `INSERT … ON CONFLICT DO NOTHING RETURNING`
- Produces: `NOTIFICATION_PUSH = 'notification-push'` · `NotificationPushJob = { notificationId: string }` · provider `NOTIFICATION_PUSH_QUEUE` (attempts 1, removeOnComplete/Fail) · job id `notification-push-{Id}`
- Produces: processor หลัง commit: enqueue ทุก notification + emit `notification:new { notificationId, type: 'team-job-created', workOrderId }` ไป `user:{userId}`
- Routes (`@ApiTags('notifications')`, `@TeamScoped` ทั้ง controller, `@RequirePermission('notifications:read')`):
  - `GET /notifications?unreadOnly&page&pageSize(≤100)` ⇒ `{ data: [{ id, type, title, body, data, readAt, createdAt }], page, pageSize, total }` ใหม่→เก่า
  - `GET /notifications/unread-count` ⇒ `{ count }`
  - `PATCH /notifications/:id/read` `@Audit('READ_NOTIFICATION','Notifications')` ⇒ `{ id, readAt }` · ของคนอื่น ⇒ 404 `NOTIFICATION_NOT_FOUND` "ไม่พบการแจ้งเตือน"
  - `POST /notifications/read-all` `@Audit('READ_ALL_NOTIFICATIONS','Notifications')` ⇒ `{ updated }`
  - `POST /notifications/push-tokens` `{ token (20–512), platform: 1|2, installationId: UUID }` `@Audit('REGISTER_PUSH_TOKEN','PushTokens')` ⇒ `{ id, platform, userDeviceId, createdAt }` · เครื่องไม่พบ / ถูกเพิกถอน ⇒ 404 `USER_DEVICE_NOT_FOUND` · token ซ้ำ ⇒ upsert ย้ายเจ้าของ (`UserId`, `UserDeviceId`, `Platform`, `IsRevoked=false`, `FailureCount=0`)
  - `GET /notifications/push-tokens` ⇒ `{ data: [{ id, tokenTail (12 ตัวท้าย), platform, userDeviceId, isRevoked, lastUsedAt, createdAt }] }`
  - `DELETE /notifications/push-tokens/:token` `@Audit('REVOKE_PUSH_TOKEN','PushTokens')` ⇒ 204 · ไม่ใช่ของตัวเอง ⇒ 404 `PUSH_TOKEN_NOT_FOUND` "ไม่พบ push token นี้"

- [ ] **Step 1: เขียนเทส** `team-job-message.test.ts`: `with planned start` (`2026-12-03T02:30:00Z` ⇒ body ลงท้าย `· เริ่ม 03/12/2026 09:30`), `without planned start`, `long title is cut to 500`
- [ ] **Step 2: เขียนเทส** `notifications.int-test.ts` (prefix `T5N-`, ผู้ใช้ `t5n_lead_a` ref `T5N-EMP-A`, `t5n_lead_b`, `t5n_viewer`):
  - `new team job records one notification for the named leader` (ingest ใบงาน `leaderRef` A, `status: 'NEW'`) ⇒ 1 แถว `PushStatus` 1, `Data.workOrderId`
  - `active team leader and named leader both get it` (A เป็นหัวหน้า active ของทีม X จากใบงานก่อนหน้าที่ check-in, ใบงานใหม่ทีม X ระบุ leader B) ⇒ 2 แถว
  - `reprocessing does not duplicate notifications`: ส่ง inbox ใหม่ด้วยใบงานเดิม + `version` ใหม่ ⇒ ยัง 1 แถว · และเรียก `TeamJobNotifier.record` ซ้ำด้วย change เดิม ⇒ คืน `[]`
  - `job first seen closed is not announced` (`status: 'COMPLETED'` + checkOut) ⇒ 0 แถว
  - `processor enqueues push and emits notification:new after commit` (queue spy + `recordingGateway`)
  - inbox API: list / unreadOnly / unread-count / read (ซ้ำไม่ error) / read-all / `other user's notification is 404` / viewer เห็นรายการว่าง
  - push tokens: `register needs an active own device` (installationId ของคนอื่น ⇒ 404) · `same token moves to the new owner` · `delete own token` · `delete other's token is 404` · `list shows tokenTail only`
- [ ] **Step 3: รัน** `npx vitest run src/modules/notifications` + `npx vitest run --config vitest.integration.config.ts src/modules/notifications/notifications.int-test.ts` — Expected: FAIL
- [ ] **Step 4:** เขียนตาม Interfaces · processor: inject `TeamJobNotifier` และ `@Inject(NOTIFICATION_PUSH_QUEUE) queue: Queue<NotificationPushJob> | null` · `processLocked` เรียก `notifier.record(tx, change)` หลัง `upsertFromBooking` และคืนรายการใน `Committed` · `IntegrationWorkerModule` import `NotificationsWriterModule` · allowlist เพิ่ม 7 handler ของ notifications
- [ ] **Step 5: รัน** เทส Step 3 + `src/modules/booking-integration src/modules/work-orders src/common/queue src/common/auth` — Expected: PASS
- [ ] **Step 6:** ไม่ commit

---

### Task 10: ส่ง push — provider, worker, sweep

**Files:**
- Create: `server/src/common/push/push-provider.interface.ts`, `mock.push.provider.ts`, `fcm-credentials.ts`, `fcm-credentials.test.ts`, `fcm.push.provider.ts`, `fcm.push.provider.test.ts`, `push.module.ts`
- Create: `server/src/modules/notifications/notification-push.service.ts`, `notification-push.worker.ts`, `push-sweep.job.ts`, `notification-push-worker.module.ts`, `notification-push.int-test.ts`
- Modify: `server/src/worker.module.ts` (+ `worker.module.test.ts`), `server/src/common/config/prod-readiness.ts` (+ test), `server/.env.example`, `.env.production.example`

**Interfaces:**
- Produces: `PUSH_PROVIDER` symbol · `PushMessage = { title: string; body: string; data: Record<string, string> }` · `PushResult = { sent: number; failed: number; invalidTokens: string[] }` · `PushProvider.send(tokens: string[], message: PushMessage): Promise<PushResult>` · `PushModule` (global) เลือก `FcmPushProvider` เมื่อ `PUSH_PROVIDER_DRIVER=fcm` ไม่งั้น `MockPushProvider` (log อังกฤษ: จำนวน token + title, ไม่ log token เต็ม)
- Produces: `resolveFcmCredentials(env)` — port จาก reference (`FILE` → `JSON` → triplet) ข้อความ error อังกฤษ · `FcmPushProvider` port จาก reference: OAuth JWT RS256 scope `https://www.googleapis.com/auth/firebase.messaging`, cache token จนเหลือ 5 นาที, ส่งทีละ 10, `android.priority=high`, `apns-priority=10`, `404` / `UNREGISTERED` / `INVALID_ARGUMENT` ⇒ invalid token, timeout `FCM_TIMEOUT_MS`
- Produces: `NotificationPushService.deliver(notificationId: bigint, now?: Date): Promise<'sent' | 'skipped' | 'failed' | 'retry' | 'gone'>`:
  - claim แถว `PushStatus = 1` ด้วย `FOR UPDATE SKIP LOCKED` (ไม่ได้ ⇒ `gone`)
  - `CreatedAt < now - 24h` ⇒ `Failed` (`failed`)
  - targets = `PushTokens` ของ `UserId` ที่ `IsRevoked=false` join `UserDevices` (`IsRevoked=false`, `PushEnabled=true`) และ `exists RefreshTokens (UserDeviceId = device, RevokedAt is null, ExpiresAt > now)` · ไม่มี ⇒ `Skipped`
  - message = `{ title: row.Title, body: row.Body, data }` (ใช้ข้อความที่บันทึกไว้ ไม่สร้างใหม่) · `data = { type: 'team-job-created', notificationId, workOrderId, link: 'bodycam://jobs/{workOrderId}' }`
  - `sent ≥ 1` ⇒ `Sent` + `SentAt` + `PushTokens.LastUsedAt`/`FailureCount=0` ของ token ที่สำเร็จ · invalid ⇒ revoke token · ล้มทั้งหมดแบบชั่วคราว ⇒ `PushAttempts + 1`, ครบ 5 ⇒ `Failed` ไม่งั้นคง Pending (`retry`)
- Produces: `NotificationPushWorker` (BullMQ worker ของ `notification-push`, concurrency 4, แบบ `BookingInboxWorker`) · `PushSweepJob` ทุก `60_000` ms หลังรอบก่อนจบ: แถว `PushStatus=1` ที่ `CreatedAt < now - 60s` เรียง `Id` ครั้งละ 200 → `deliver` · `NotificationPushWorkerModule` import โดย `WorkerModule` เมื่อ role `integration`
- Produces: prod-readiness `PUSH_PROVIDER_DRIVER`: production + ไม่ใช่ `fcm` ⇒ warn `push notifications are not delivered (driver mock)` · `fcm` + `resolveFcmCredentials` throw ⇒ error

- [ ] **Step 1: เขียนเทส** port `fcm-credentials.test.ts` / `fcm.push.provider.test.ts` จาก reference (ข้อความ error อังกฤษ, stub `fetch`, ไม่เรียก Google จริง): `reads service account file`, `inline json`, `triplet with escaped newlines`, `missing fields error`, `signs JWT with firebase scope`, `invalid token is reported`, `5xx is a failure not invalid`
- [ ] **Step 2: เขียนเทส** `notification-push.int-test.ts` (prefix `t5p_`, provider = fake ที่บันทึก call และกำหนดผลได้):
  - `sends to the leader's active device and marks Sent` · data มี `link`
  - `push disabled device gets nothing and row is Skipped`
  - `device without live refresh token gets no push` (revoke refresh tokens ของเครื่องด้วย `revokeAllForUser` จำลองเปลี่ยนรหัสผ่าน/ใช้ซ้ำ) ⇒ Skipped
  - `invalid token is revoked`
  - `temporary failure retries then fails after 5 attempts`
  - `older than 24 hours is Failed without sending`
  - `already handled row is gone` (deliver ซ้ำ ⇒ `gone`, provider ไม่ถูกเรียกครั้งที่สอง)
  - `sweep picks pending rows older than a minute`
- [ ] **Step 3: เขียนเทส** `worker.module.test.ts` `integration role loads the notification push worker` · `prod-readiness.test.ts` 2 เคสของ push driver
- [ ] **Step 4: รัน** `npx vitest run src/common/push src/worker.module.test.ts src/common/config` + `npx vitest run --config vitest.integration.config.ts src/modules/notifications/notification-push.int-test.ts` — Expected: FAIL
- [ ] **Step 5:** เขียนตาม Interfaces · `.env.example` / `.env.production.example`: หมวด push (ชื่อตาม Global Constraints, `PUSH_PROVIDER_DRIVER="mock"` ใน example, production example `fcm` + `FCM_SERVICE_ACCOUNT_FILE`)
- [ ] **Step 6: รัน** เทส Step 4 — Expected: PASS
- [ ] **Step 7:** ไม่ commit

---

### Task 11: Retention ของ `Notifications` 90 วัน

**Files:**
- Modify: `server/src/modules/retention/retention-rules.ts` (+ test), `retention.service.ts`, `retention.int-test.ts`

**Interfaces:**
- Produces: `RetentionCutoffs.notifications` = `daysAgo(now, 90)` · `RETENTION_TABLES` เพิ่ม `'Notifications'` · `BATCH_TABLES.Notifications.due` = `"CreatedAt" < cutoff`

- [ ] **Step 1: เขียนเทส** `retention-rules.test.ts` `notifications cutoff is 90 days` · `retention.int-test.ts` `deletes notifications older than 90 days and keeps newer` (+ `plan()` นับตรงกับ `apply()`)
- [ ] **Step 2: รัน** `npx vitest run src/modules/retention` + integration `src/modules/retention` — Expected: FAIL
- [ ] **Step 3:** เพิ่มกฎ
- [ ] **Step 4: รัน** ซ้ำ — Expected: PASS (รวมเทส FK pinning / FK index เดิม)
- [ ] **Step 5:** ไม่ commit

---

### Task 12: ผูกบัญชีหัวหน้าทีมกับรหัสพนักงาน

**Files:**
- Create: `server/src/modules/booking-integration/projection/leader-ref-reassign.ts`
- Modify: `server/src/modules/users/dto/create-user.dto.ts`, `dto/update-user.dto.ts`, `users.service.ts`, `users.mapper.ts`, `users.int-test.ts`
- Modify: `client/src/features/users/users.api.ts`, `userForm.ts` (+ `userForm.test.ts`), `components/UserFormDialog.tsx` (+ test), `UsersPage.tsx` (+ test), `client/src/i18n/locales/th/users.ts`, `en/users.ts`

**Interfaces:**
- Produces: `CreateUserDto.bookingEmployeeRef?: string` (trim, 1–64, ว่าง ⇒ undefined) · `UpdateUserDto.bookingEmployeeRef?: string | null` (ว่าง ⇒ null) · `UserRowView.bookingEmployeeRef: string | null` · `UNIQUE_CODES.UQ_Users_BookingEmployeeRef = ['EMPLOYEE_REF_TAKEN', 'รหัสพนักงานนี้ผูกกับบัญชีอื่นแล้ว']` (409 · เช็คใน `assertAvailable` ด้วย)
- Produces: `reassignLeaderRef(tx: DrizzleTx, userId: bigint, ref: string | null): Promise<void>` — ล็อก BookingJobs → WorkOrders → TeamMembers (`FOR NO KEY UPDATE`): ref ตรง `BookingLeaderRef` ⇒ `BookingJobs.LeaderUserId` + `WorkOrders.LeaderUserId` = userId · `LeaderUserId = userId` แต่ ref ไม่ตรงแล้ว ⇒ null · ref เปลี่ยน/ล้าง ⇒ `TeamMembers` active ของ userId `ValidTo = clock_timestamp()` · `UsersService.create` / `update` เรียกใน transaction เดียวกับ INSERT/UPDATE เมื่อ `bookingEmployeeRef` ถูกส่งมาและต่างจากเดิม
- Client: `UserRow.bookingEmployeeRef: string | null` · `CreateUserPayload.bookingEmployeeRef?` · `UpdateUserPayload.bookingEmployeeRef?: string | null` · `UserFormValues.employeeRef: string` (≤ 64) · ช่องแสดงเมื่อ `roleCode === 'TEAM_LEADER'` หรือมีค่าเดิม · ตาราง: role `TEAM_LEADER` ที่ไม่มีค่า แสดงป้าย tone warning `users.employeeRefMissing` "ยังไม่ผูกรหัสพนักงาน" · label ช่อง `users.form.employeeRef` "รหัสพนักงาน" (ไม่มีคำว่า Booking — DL64)

- [ ] **Step 1: เขียนเทส** `users.int-test.ts`:
  - `create team leader with employee ref` ⇒ 201, response มี `bookingEmployeeRef`
  - `duplicate employee ref is 409 EMPLOYEE_REF_TAKEN` (create และ update)
  - `setting the ref links existing jobs`: ingest ใบงาน `leaderRef` `T5U-EMP-1` ก่อน (LeaderUserId null) → PATCH ref ⇒ `WorkOrders.LeaderUserId` = user
  - `changing the ref unlinks old jobs and ends active leadership`
  - `admin cannot set ref on a SUPER_ADMIN account` (404 เดิม)
- [ ] **Step 2: เขียนเทส** client: `userForm.test.ts` (`toCreatePayload` ใส่ `bookingEmployeeRef` เมื่อมีค่า, `toUpdatePayload` ส่ง null เมื่อล้าง, validate ยาวเกิน 64) · `UserFormDialog.test.tsx` (`shows employee ref for team leader only`) · `UsersPage.test.tsx` (`team leader without employee ref shows warning badge`)
- [ ] **Step 3: รัน** integration `src/modules/users/users.int-test.ts` + `cd client; npx vitest run src/features/users` — Expected: FAIL
- [ ] **Step 4:** เขียนตาม Interfaces (i18n th/en ครบ — parity test)
- [ ] **Step 5: รัน** ซ้ำ + `cd client; npm run typecheck; npm run lint` — Expected: PASS
- [ ] **Step 6:** ไม่ commit

---

### Task 13: หน้าเว็บ "ใช้งานผ่านแอปมือถือ"

**Files:**
- Create: `client/src/features/auth/MobileOnlyPage.tsx`, `MobileOnlyPage.test.tsx`
- Modify: `client/src/app/router.tsx` (+ `router.test.tsx`), `client/src/providers/RealtimeProvider.tsx` (+ test), i18n `th|en` (ไฟล์ auth ที่มีอยู่)

**Interfaces:**
- Produces: `MobileOnlyPage` — เต็มจอ ไม่มี sidebar/header/ระฆัง · `h1` `auth.mobileOnly.title` "ใช้งานผ่านแอปมือถือ" · คำอธิบาย `auth.mobileOnly.description` "บัญชีหัวหน้าทีมใช้งานผ่านแอปมือถือ ดูภาพสดกล้องของทีมและรายละเอียดใบงานได้ในแอป" · ปุ่ม `auth.mobileOnly.logout` "ออกจากระบบ" (ใช้ logout flow เดิม)
- `AuthenticatedLayout`: `roleCode === 'TEAM_LEADER'` ⇒ render `<MobileOnlyPage />` แทน `AppLayout` ทุก path · `RealtimeProvider` ไม่ต่อ socket เมื่อ role `TEAM_LEADER`

- [ ] **Step 1: เขียนเทส** `router.test.tsx`: `team leader sees the mobile-only page on /`, `… on /work-orders`, ไม่มี `navigation` landmark · `MobileOnlyPage.test.tsx` `logout clears the session` · `RealtimeProvider.test.tsx` `team leader does not open a socket`
- [ ] **Step 2: รัน** `cd client; npx vitest run src/app/router.test.tsx src/features/auth src/providers` — Expected: FAIL
- [ ] **Step 3:** เขียนตาม Interfaces (DESIGN.md: ใช้ token สี/ระยะเดิม, จอ 375 px ไม่ scroll แนวนอน, ปุ่ม ≥ 44 px)
- [ ] **Step 4: รัน** ซ้ำ + `npm run typecheck; npm run lint` — Expected: PASS
- [ ] **Step 5:** ไม่ commit

---

### Task 14: Swagger ของ endpoint ที่แอปเรียก

**Files:**
- Create: `server/src/common/http/error-response.dto.ts`, `server/src/modules/auth/dto/auth-response.dto.ts`, `server/src/modules/streaming/live-session.dto.ts`
- Modify: `auth.controller.ts`, `user-devices.controller.ts`, `streaming.controller.ts`, `notifications.controller.ts`, `push-tokens.controller.ts`, `mobile.controller.ts`, `bootstrap/swagger.ts`, `app.health.int-test.ts`

**Interfaces:**
- Produces: `ErrorResponseDto { statusCode: number; code: string; message: string; details?: object; correlationId: string }` · `AuthTokensDto { accessToken; refreshToken?; user: AuthUserDto; device?: { id; installationId } }` · `LiveSessionDto` (shape ของ `activate()` ใน streaming)
- tags: `auth` (AuthController, UserDevicesController), `mobile`, `streams`, `notifications` · `@ApiBearerAuth()` บน controller ที่ไม่ public · `@ApiOkResponse({ type })` + `@ApiResponse({ status, type: ErrorResponseDto })` ของ 401/403/404/409/429 ที่ endpoint นั้นตอบจริง · enum ตัวเลขมี `description` (เช่น `platform: 1 Android · 2 iOS`, `status` ใบงาน) · swagger description อัปเดต: บอกให้ทีม mobile ดู tag `auth` / `mobile` / `streams` / `notifications`

- [ ] **Step 1: เขียนเทส** `app.health.int-test.ts` `mobile endpoints are documented with schemas`: paths `/api/mobile/me`, `/api/mobile/jobs`, `/api/mobile/jobs/{workOrderId}`, `/api/auth/devices`, `/api/auth/devices/{id}`, `/api/notifications`, `/api/notifications/unread-count`, `/api/notifications/push-tokens`, `/api/streams/live` มีอยู่ · `components.schemas.MobileJobDetailDto.properties.cameras` และ `AuthTokensDto.properties.refreshToken` มีอยู่ · `paths['/api/auth/refresh'].post.parameters` มี header `x-refresh-token` · `paths['/api/mobile/me'].get.tags` = `['mobile']`
- [ ] **Step 2: รัน** `npx vitest run --config vitest.integration.config.ts src/app.health.int-test.ts` — Expected: FAIL
- [ ] **Step 3:** ใส่ decorator ตาม Interfaces
- [ ] **Step 4: รัน** ซ้ำ — Expected: PASS
- [ ] **Step 5:** ไม่ commit

---

### Task 15: เอกสาร mobile + blueprint + CLAUDE.md

**Files:**
- Create: `docs/mobile/README.md`, `docs/mobile/mobile-api.md`, `docs/mobile/local-testing.md`
- Modify: `docs/blueprint/02-system-architecture.md`, `04-database-design.md`, `05-api-design.md`, `06-frontend-architecture.md`, `08-implementation-roadmap.md`, `09-risks-open-questions.md`, `README.md` · `docs/runbooks/deploy-azure.md`, `docs/runbooks/local-dev.md` · `CLAUDE.md`

**Interfaces:**
- Consumes: response จริงจาก dev — `npm run db:migrate` บน `bwc` (เพิ่ม `0018` ซึ่งเป็นการเพิ่มอย่างเดียว), api ที่รันด้วย `start:api:dev` (watch) โหลดโค้ดใหม่เอง, `npm run booking:simulate -- demo`, login `teamleader1` แบบมีเครื่อง (ใช้ `SEED_DEMO_PASSWORD` จาก `server/.env` — ไม่เขียนรหัสผ่านลงเอกสาร) แล้วเก็บ JSON ของทุก endpoint ใน `docs/mobile/mobile-api.md` (ตัด token จริงเป็น `eyJ…` / `9f2c…`)

- [ ] **Step 1:** `docs/mobile/mobile-api.md` ภาษาไทย ตาม spec §7.8 (พื้นฐาน · ลำดับเปิดแอปครั้งแรกแบบ password และ SSO พร้อม body จริง · refresh/logout + ตาราง 401 → แอปต้องทำอะไร · ทะเบียนเครื่อง · PIN ฝั่งแอป (DL61) · `/mobile/*` · live (ขอ → เล่น HLS → stop → error) · realtime (rooms, `workorder:changed`, `notification:new`, `session:revoked` account vs device) · push (ลงทะเบียน token, payload, deep link, เปิด/ปิดต่อเครื่อง) + กล่องข้อความ · ตาราง error code · endpoint ที่เรียกไม่ได้ (403) · ฟิลด์ Booking ติด **อาจเปลี่ยน** · Entra: app registration เดียวกับเว็บ + ขั้นตอนเพิ่ม redirect URI ของ Android/iOS)
- [ ] **Step 2:** `docs/mobile/local-testing.md` (ต่อ backend dev, `db:seed`, `teamleader1`, `booking:simulate demo` / `new --team --leader`, push driver `mock` ดู log worker, `fcm` ตั้ง `FCM_SERVICE_ACCOUNT_FILE`, Swagger `/api/docs` + Authorize) · `docs/mobile/README.md` (เริ่มอ่านที่ไหน)
- [ ] **Step 3:** รันขั้นตอนใน `local-testing.md` จริงบน dev แล้ววาง JSON ที่ได้ในเอกสาร — Expected: ทุก endpoint ในเอกสารตอบตามตัวอย่าง (เทียบ field ทีละตัว)
- [ ] **Step 4:** blueprint: Part 2 (module `mobile`, `notifications`, `common/push`, worker `integration` รับ `notification-push` + `PushSweep`, ข้อยกเว้น §2.4: inbox processor เรียก `TeamJobNotifier` ใน transaction, users เรียก `reassignLeaderRef`) · Part 4 (`Notifications` ตามจริง, `IX_WO_LeaderUser`, ER, retention 90 วัน) · Part 5 (§5.1 auth body mode + `device` + `x-refresh-token` + `/auth/devices` จริง, Users `bookingEmployeeRef`, §5.4 ตามจริง, error codes ใหม่, events `notification:new` + `session:revoked` scope device, rooms ของ `TEAM_LEADER` + `device:{id}`, §5.7) · Part 6 (หน้า "ใช้งานผ่านแอปมือถือ", ช่องรหัสพนักงาน) · Part 8 (สถานะ P5) · Part 9 (DL102 / Q78: ทำ P5 ครบรอบเดียว, allowlist A, refresh มือถือ 30 วัน, calls §10 ของ spec) · README (ตารางระบบ + P5) · runbook deploy (env push + `REFRESH_TOKEN_TTL_HOURS_DEVICE` + `WORKER_ROLES` ของ worker ที่มี `integration` ส่ง push) · local-dev (§ ทดสอบแอปมือถือ ชี้ไป `docs/mobile/local-testing.md`) · CLAUDE.md (current state + bullet P5 done, DB `0018`) · ตรวจ Mermaid ที่แก้ยัง parse ได้
- [ ] **Step 5:** ไม่ commit

---

### Task 16: CI ทั้งหมด

- [ ] **Step 1:** `cd server; npm run ci` — Expected: lint + typecheck + unit + integration ผ่าน (exit 0)
- [ ] **Step 2:** `cd client; npm run lint; npm run typecheck; npm test; npm run build` — Expected: ผ่านทั้งหมด
- [ ] **Step 3:** grep comment ใหม่ใน diff (`git diff -U0 -- server client | grep -E '^\+.*(//|/\*)'`) — Expected: ไม่มี (ยกเว้น URL ใน string)
- [ ] **Step 4:** ไม่ commit — เสนอ commit message ให้ผู้ใช้
