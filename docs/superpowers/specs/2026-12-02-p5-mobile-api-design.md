# P5 — Mobile API สำหรับหัวหน้าทีม (design)

วันที่ 2026-12-02 · ผู้ตัดสิน: ผู้ใช้ (ทำครบรอบเดียว · วิธี A allowlist ที่ guard) · DL102 / Q78 (บันทึกตอน implement)

## 1. เป้าหมายและเหตุผล

ทีม mobile (ทีมเดียวกับเรา ไม่ใช่ third party — DL49) จะเริ่มสร้างแอปหัวหน้าทีม ต้องการ backend ที่เรียกได้จริง + Swagger ที่ลองยิงได้ + เอกสารภาษาไทยที่อ่านแล้วต่อแอปได้โดยไม่ต้องถามซ้ำ

ตอนนี้ role `TEAM_LEADER` ใช้อะไรไม่ได้เลย:
- refresh token รับทาง cookie อย่างเดียว (`auth.controller.ts`) ⇒ แอป refresh ไม่ได้ · ตาราง `UserDevices` / `PushTokens` มีแต่ไม่มีโค้ดเขียน
- `POST /streams/live` ⇒ 403 เสมอ (`streaming.service.ts` `hasPermission`)
- realtime ให้แค่ `user:{id}` ไม่ join `team:{id}` (`realtime-rooms.ts`) ทั้งที่ `workorder:changed` ส่งเข้า `team:{id}` อยู่แล้ว
- ไม่มี scope `team` · grant มีแค่ `streaming:view-live`
- login เว็บแล้วเห็นการ์ด "ไม่มีสิทธิ์" ไม่ใช่หน้า "ใช้งานผ่านแอปมือถือ"
- ไม่มี push / ตาราง `Notifications`

รอบนี้ทำ P5 ครบตาม Part 8 (ยกเว้นที่ระบุใน §3)

## 2. Goals

1. หัวหน้าทีม login จากแอปได้ทั้ง username/password และ Entra SSO แบบ refresh token ใน body + ทะเบียนเครื่อง (`/auth/devices`)
2. Data scope `team` + allowlist ที่ guard: ผู้ใช้ scope `team` เรียกได้เฉพาะ route ที่ติด `@TeamScoped()` (หรือ `@Public()`) — route อื่นทั้งหมด 403
3. `GET /mobile/me` · `GET /mobile/jobs` · `GET /mobile/jobs/:workOrderId`
4. `POST /streams/live` เปิดให้หัวหน้าทีมเฉพาะกล้องใน scope `team` (นอก scope = 404)
5. Realtime: หัวหน้าทีม join `org`, `user:{id}`, `team:{teamId}` · `workorder:changed` ถึงหัวหน้าทีมด้วย
6. Push FCM "ใบงานใหม่ของทีม" + ตาราง `Notifications` + กล่องข้อความ `/notifications*` + push tokens + retention 90 วัน
7. หน้าเว็บ "ใช้งานผ่านแอปมือถือ" สำหรับ `TEAM_LEADER` (ไม่มีเมนู)
8. Swagger: endpoint ที่แอปเรียกมี tag + response schema + bearer + header ที่ต้องใช้
9. เอกสาร `docs/mobile/` (ภาษาไทย) สำหรับทีม mobile + อัปเดต blueprint ทุก Part ที่เกี่ยว
10. ผูกบัญชีหัวหน้าทีมกับรหัสพนักงานของ Booking (`Users.BookingEmployeeRef`) ได้จากหน้า ผู้ใช้ระบบ — ตอนนี้มีแค่ dev seed ที่เขียนค่านี้ ⇒ บน production หัวหน้าทีมทุกคนจะได้ list ว่างและไม่ได้ push (Part 8 P5 deliverable "ผูกพนักงาน บังคับใน service") · §7.9

## 3. Non-goals

- ตัวแอปมือถือ (ทีม mobile ทำ)
- หน้า web ให้ผู้ดูแลดู / เพิกถอนเครื่องของผู้ใช้ (ระงับบัญชียังตัด refresh + push token ทั้งหมดได้เหมือนเดิม)
- PIN ฝั่ง server (DL61 — แอปตรวจเอง)
- push alert เข้ามือถือ (DL47) · notification ชนิดอื่นนอกจาก "ใบงานใหม่ของทีม"
- ตาราง `DeviceAssignments` (P3c) · matching (P3b) ⇒ `sessions` ในรายละเอียดใบงานยังว่างจนกว่าจะมี matching
- talk / playback / export / GPS / สถานะกล้องบนมือถือ (DL47)

## 4. Anti-goals (ถ้าเกิดถือว่าพัง แม้ฟังก์ชันจะทำงาน)

- หัวหน้าทีมเห็นใบงานหรือกล้องของทีมอื่น หรือเรียก endpoint ของเมนูเว็บได้ (รวม endpoint ที่จะเพิ่มในอนาคต และกรณี `SUPER_ADMIN` ไป grant สิทธิ์เพิ่มให้ role `TEAM_LEADER` ในหน้า roles)
- push ยังวิ่งไปเครื่องที่ logout / ถูกเพิกถอน / บัญชีถูกระงับ / ผู้ใช้ปิดแจ้งเตือนของเครื่องนั้น
- web login แบบ cookie เปลี่ยนพฤติกรรม
- เอกสารบอก shape ที่ไม่ตรงกับ response จริง

## 5. Constraints

- กฎ CLAUDE.md: ไม่มี comment ในโค้ด · log อังกฤษ · ข้อความถึง client ไทย · ทุก endpoint `@RequirePermission`/`@LoginOnly` + `@Audit` ตามแบบ endpoint เว็บที่เทียบกันได้ (list ไม่ audit, detail audit) · emit หลัง commit · enum smallint append-only · reference data ผ่าน data migration
- catalog permission คงที่ 24 ตัว (DL53) — ไม่เพิ่ม permission ใหม่
- Booking data ยังเป็น v1 ของเรา (DL84) — ฟิลด์ที่มาจาก Booking ในเอกสารต้องติดป้าย **อาจเปลี่ยน** เมื่อได้ spec จริง (ผู้ใช้: "เทสไปก่อนได้")
- ใช้ชื่อ env push ชุดเดียวกับระบบเดิม เพื่อใช้ service account บน prod ได้ทันที: `PUSH_PROVIDER_DRIVER` (`mock` | `fcm`), `FCM_SERVICE_ACCOUNT_FILE` / `FCM_SERVICE_ACCOUNT_JSON` / (`FCM_PROJECT_ID` + `FCM_CLIENT_EMAIL` + `FCM_PRIVATE_KEY`), `FCM_TIMEOUT_MS`
- ไม่เพิ่ม dependency `firebase-admin` — port FCM HTTP v1 provider (JWT ของ service account → OAuth token → `messages:send`) จาก reference `server/src/common/push/*`
- Dev phase: migration ใหม่ต่อท้าย (`0018_…`) — ไม่แก้ migration เดิม

## 6. Approaches (ตัดสินแล้ว)

วิธีกันหัวหน้าทีมออกจาก endpoint เว็บ (ปัญหา: blueprint ให้ `TEAM_LEADER` ถือ `work-orders:read` / `devices:read` / `booking:read` ซึ่ง endpoint เว็บใช้ — ให้ตรง ๆ แล้ว `GET /work-orders` จะคืนทุกทีม):

| | วิธี | ข้อแลก |
|---|---|---|
| **A (เลือก)** | allowlist ที่ `PermissionsGuard`: role ที่ `ROLE_SCOPE` = `team` ผ่านได้เฉพาะ route ที่ติด `@TeamScoped()` · ให้ 5 permission ตาม blueprint · กรองข้อมูลใน `TeamScopeService` | ปลอดภัยโดยค่าเริ่มต้น (route ใหม่ = 403 อัตโนมัติ) · เพิ่มฟีเจอร์มือถือด้วย route `/mobile/*` + permission ผ่าน data migration ได้ (DL49) · ต้องติด decorator ทุก route ที่แอปใช้ |
| B | ให้สิทธิ์ แล้วใส่ check ทีละ endpoint เว็บ | ลืมจุดเดียว ข้อมูลหลุด |
| C | ไม่ให้สิทธิ์ร่วม ใช้ `@LoginOnly` + เช็ค role | ไม่ตรงตารางสิทธิ์ blueprint · เปิด/ปิดฟีเจอร์ด้วย permission ไม่ได้ |

ผู้ใช้เลือก A

## 7. Design

### 7.1 Scope `team` และ allowlist

- `@TeamScoped()` (decorator ใหม่ใน `common/auth/`) ติดได้ระดับ handler หรือ controller
- `PermissionsGuard` ลำดับใหม่: `@Public` ผ่าน → ต้องมี user → **ถ้า `ROLE_SCOPE[user.roleCode] === 'team'` และ route ไม่ติด `@TeamScoped` ⇒ deny** (403 `FORBIDDEN` + audit `ACCESS_DENIED` `changes.deniedReason = 'team-scope'`) → `@LoginOnly` → permission ตามเดิม
- route ที่ติด `@TeamScoped`: `GET /auth/me`, `POST /auth/change-password`, `/auth/devices*`, `/mobile/*`, `POST /streams/live`, `POST /streams/:token/stop`, `GET /streams/sessions`, `/notifications*` (inbox + push tokens)
- `route-guard-coverage.int-test` เพิ่ม assertion: รายการ route ที่ติด `@TeamScoped` ต้องเท่ากับรายการที่ประกาศในเทสพอดี (เพิ่ม route ใหม่ต้องจงใจ)
- Data migration `0018_p5_team_leader_grants`: grant `TEAM_LEADER` = `work-orders:read`, `booking:read`, `devices:read`, `streaming:view-live`, `notifications:read` (`ON CONFLICT DO NOTHING`) · อัปเดต `ROLE_PERMISSIONS` ให้ตรง · `reference-data.int-test.ts` ยังผ่าน
- `TeamScopeService` (module `mobile`, export ให้ streaming / realtime ใช้) อ่านสดทุกคำขอ (เปลี่ยนหัวหน้ามีผลทันที DL22):
  - `teamOf(userId)` = `TeamMembers` ที่ `UserId = me`, `Role = 1 Leader`, `ValidTo IS NULL` (และ `ValidFrom <= now()`) → `{ id, code, name } | null`
  - ใบงานใน scope = `WorkOrders.TeamId = teamOf(me).id` **หรือ** `WorkOrders.LeaderUserId = me` (ใช้คอลัมน์ของ `WorkOrders` ซึ่ง writer เขียนตรงกับ `BookingJobs`)
  - กล้องใน scope = กล้องที่ resolve ได้ (`resolveDeviceRefs`) จาก `BookingJobs.DeviceRefs` ของใบงานใน scope ที่ `WorkOrders.Status` ∈ {6 Planned, 1 Open} · ไม่รวมกล้องที่ถูกลบ · (ยังไม่มี `DeviceAssignments` — P3c)
  - **ใบงาน Open ของคนอื่นมาก่อน**: กล้องที่อยู่ใน Planned ของฉัน แต่ตอนนี้อยู่ใน Open ของใบงานที่ไม่อยู่ใน scope ของฉัน ⇒ ไม่อยู่ใน scope (กันหัวหน้าทีม B ดูภาพสดของทีม A ที่ใช้กล้องอยู่ เพียงเพราะสัปดาห์หน้าทีม B จองกล้องตัวเดียวกัน) · กล้องใน Open ของฉันอยู่ใน scope เสมอ
  - ไม่มีทีมและไม่มีใบงานที่ `LeaderUserId = me` ⇒ ทุก list ว่าง ไม่ error
- `streaming.service.ts`: เลิก hard-code ปฏิเสธ `TEAM_LEADER` สำหรับ live — `startLive` ของผู้ใช้ scope `team` ต้องผ่าน `TeamScopeService.canViewDevice(userId, deviceId)` ไม่ผ่าน ⇒ 404 `DEVICE_NOT_FOUND` (เหมือนไม่มีกล้อง) · playback / recordings / talk ยังปฏิเสธ `TEAM_LEADER` เหมือนเดิม · media proxy ของ session live ที่ผู้ใช้เป็น `TEAM_LEADER` ตรวจ scope ซ้ำด้วย cache ในหน่วยความจำต่อ session 15 วินาที (ย้ายหัวหน้าแล้วภาพตัดภายใน ~15 วินาที)

### 7.2 Auth แบบมือถือ

- `POST /auth/login` และ `POST /auth/azure` รับฟิลด์เสริม `device`:
  `{ installationId: UUID, platform: 1 Android | 2 iOS, deviceName?: string ≤ 100 }`
- มี `device` ⇒ โหมดมือถือ:
  - บัญชีที่ role ไม่ใช่ `TEAM_LEADER` ⇒ 403 `MOBILE_ROLE_NOT_ALLOWED` "แอปนี้สำหรับหัวหน้าทีม ใช้งานบทบาทอื่นผ่านเว็บ" (ตรวจหลังรหัสผ่าน/SSO ผ่าน · audit `LOGIN_FAILED` reason `mobile-role`) — *call ของผู้ออกแบบ*
  - upsert `UserDevices (UserId, InstallationId)`: ตั้ง `Platform`, `DeviceName` (ไม่ส่ง = คงเดิม), `IsRevoked = false` (login ใหม่บนเครื่องที่เคยถูกเพิกถอน = เปิดใช้อีกครั้ง), `LastSeenAt = now()`
  - access token มี claim `did` = `UserDevices.Id` (เฉพาะโหมดมือถือ · คงอยู่ทุกครั้งที่ refresh) · socket ที่ handshake ด้วย token ที่มี `did` join room `device:{did}` เพิ่ม
  - refresh token ผูก `UserDeviceId` · อายุ `REFRESH_TOKEN_TTL_HOURS_DEVICE` — **ค่าเริ่มต้น 720 ชม. (30 วัน)** เมื่อไม่ตั้ง (ผู้ใช้กำหนด · แก้ `resolveRefreshTtl` ที่ตอนนี้ใช้ค่าเว็บแทน) แบบ sliding ตาม rotation ที่มีอยู่ · ค่าผิดรูป ⇒ warn แล้วใช้ 720 · เว็บยัง `REFRESH_TOKEN_TTL_HOURS` (8 ชม.) · อัปเดต `.env.example` / `.env.production.example` / runbook
  - response `{ accessToken, refreshToken, user, device: { id, installationId } }` · **ไม่ set cookie**
- `POST /auth/refresh`: token จาก header `x-refresh-token` หรือ body `{ refreshToken }` ⇒ ตอบแบบ body `{ accessToken, refreshToken, user }` · ไม่มีทั้งสอง ⇒ cookie ตามเดิม (เว็บไม่เปลี่ยน) · ส่งทั้ง header/body และ cookie ⇒ ใช้ header/body
  - rotation คง `UserDeviceId` เดิม · เครื่องถูกเพิกถอน ⇒ 401 `DEVICE_REVOKED` "เครื่องนี้ถูกเพิกถอนแล้ว กรุณาเข้าสู่ระบบใหม่" · สำเร็จ ⇒ `UserDevices.LastSeenAt = now()`
- `POST /auth/logout`: รับ token ทาง header / body / cookie · token ที่ผูกเครื่อง ⇒ revoke refresh token นั้น **และ push token ทั้งหมดของเครื่องนั้น** (ไม่พึ่งให้แอปจำลบเอง) · คงแถวเครื่องไว้
- `POST /auth/change-password` (body mode): ยกเว้น token ปัจจุบันที่ส่งมาทาง header/body เหมือนที่ทำกับ cookie
- `/auth/devices` (`@LoginOnly` + `@TeamScoped`, ใช้ได้ทุก role แต่มีแถวเฉพาะคนที่ login จากแอป):
  - `GET /auth/devices` ⇒ `{ data: [{ id, installationId, platform, deviceName, pushEnabled, isRevoked, lastSeenAt, createdAt }] }` (แอปรู้เครื่องตัวเองจาก `installationId` ที่ตัวเองสร้าง)
  - `PATCH /auth/devices/:id` `{ deviceName?, pushEnabled? }` ⇒ แถวที่แก้แล้ว · `@Audit('UPDATE_USER_DEVICE', 'UserDevices')`
  - `DELETE /auth/devices/:id` ⇒ `IsRevoked = true` + revoke refresh token ทั้งหมดของเครื่อง + revoke push token ของเครื่อง ⇒ `{ id, revoked: true, revokedSessions, revokedPushTokens }` · หลัง commit: emit `session:revoked { scope: 'device', userDeviceId, reason }` ไป room `device:{id}` แล้ว disconnect socket ใน room นั้น (ไม่ใช้ `revokeUserSessions` ที่ตัดทุก socket ของผู้ใช้) · `@Audit('REVOKE_USER_DEVICE', 'UserDevices')`
  - หลังเพิกถอน / logout access token ที่ออกไปแล้วยังใช้ REST ได้จนหมดอายุ (`ACCESS_TOKEN_TTL` 15 นาที) — เท่ากับพฤติกรรมเว็บตอนระงับบัญชีในปัจจุบัน (JWT ตรวจแค่ลายเซ็น) · ไม่เพิ่มการตรวจ revoke ทุกคำขอในรอบนี้
  - `:id` ไม่ใช่ของตัวเอง / ไม่ใช่ตัวเลข ⇒ 404 `USER_DEVICE_NOT_FOUND` (ไม่ใช้ `DEVICE_NOT_FOUND` เพราะชนกับกล้อง)
- `SessionRevocation` เพิ่ม `{ scope: 'device'; userDeviceId: string; reason }` · web client (`RealtimeProvider`) ไม่ logout เมื่อ `scope = 'device'`
- Entra SSO บนแอปใช้ **app registration ตัวเดียวกับเว็บ** (เหมือนที่ระบบเดิมตัดสินไว้) ⇒ verifier ไม่ต้องรับ audience ที่สอง · เอกสารบอกขั้นตอนเพิ่ม redirect URI แบบ mobile (Android / iOS platform) ใน registration นั้น (งานฝั่ง Azure — ผู้ใช้ / DevOps ทำ)
- ระงับ / ลบบัญชี / admin รีเซ็ตรหัสผ่าน: `cutAllSessions` เดิม (refresh + push token) ยังพอ — ไม่ต้องแก้
- `prod-readiness.ts` ข้อความที่อ้าง "revocable per device on the /users page" แก้ให้ตรง (ผู้ใช้เพิกถอนเองจากแอป; ผู้ดูแลระงับบัญชี)

### 7.3 Mobile endpoints (module ใหม่ `modules/mobile`)

ทุกตัว `@TeamScoped` · ใช้ได้เฉพาะผู้ใช้ scope `team` — role อื่น (รวม `SUPER_ADMIN`) ⇒ 403 `FORBIDDEN` (ทีม dev ทดสอบด้วยบัญชี `teamleader1`)

**`GET /mobile/me`** — `@LoginOnly`
```json
{
  "user": { "id": "12", "username": "teamleader1", "firstName": "…", "lastName": "…", "employeeRef": "BK-EMP-0002" },
  "team": { "id": "7", "code": "TEAM-DEMO", "name": "…" },
  "cameras": [{ "deviceId": "31", "deviceCode": "1000027", "name": "…", "kind": 1 }]
}
```
`team` = null เมื่อยังไม่เป็นหัวหน้า active (หัวหน้าถูกย้ายเข้าทีมตอนใบงาน check-in — DL85) · `cameras` = กล้องใน scope

**`GET /mobile/jobs?status=planned|open|recent&page&pageSize`** — `work-orders:read` · ไม่ audit
- ไม่ส่ง `status` = `planned` + `open` · `recent` = `Closed` / `Cancelled` ที่ `ClosedAt` ภายใน 7 วัน
- เรียง: planned `PlannedStartAt` เก่า→ใหม่ · open `CheckInAt` ใหม่→เก่า · recent `ClosedAt` ใหม่→เก่า · รวม planned+open: open ก่อน (ตาม web `case when status in (6,1)` ใช้ได้) — builder จัดให้คงที่ด้วย `Id`
- แถว: `workOrderId, workOrderNo, status, title, externalJobNo, doNo, shNo, plannedStartAt, plannedEndAt, checkInAt, checkOutAt, site: { name, address } | null, cameras: [{ deviceId, deviceCode, name }]`
- envelope `{ data, page, pageSize, total }` · `pageSize` ≤ 100

**`GET /mobile/jobs/:workOrderId`** — `work-orders:read` · `@Audit('VIEW_WORK_ORDER', 'WorkOrders')`
- shape ตาม Part 5 §5.4 ตัวอย่าง (`booking` ไม่มี `raw` · `team` · `leader` · `cameras[].availableActions` · `sessions`) · ไม่มี `booking:read` ⇒ `booking` แบบสรุป (`bookingSummaryOf`) เหมือนเว็บ
- `availableActions: ['viewLive']` เมื่อ: กล้องอยู่ใน scope ตอนนี้ + `StreamingEnabled` + ไม่ retire + ผู้ใช้มี `streaming:view-live` + setting `streaming.enabled`
- ไม่แสดงสถานะ online/offline (requirement §4.3) · `sessions` = `TrackingSessions` ที่ `WorkOrderId` = ใบงานนี้ (`deviceCode, startedAt, endedAt`) — ยังว่างจนมี matching
- นอก scope / ไม่มี / id ผิดรูป ⇒ 404 `NOT_FOUND` "ไม่พบใบงาน"
- reuse `work-order.view.ts` (`bookingFullOf`, `bookingSummaryOf`, `camerasOf` ฯลฯ) และ `resolveDeviceRefs` — ไม่ copy logic

### 7.4 Realtime

- `roomsForClient` ของ `TEAM_LEADER` = `org`, `user:{id}`, และ `team:{teamId}` เมื่อมีทีม (gateway คำนวณจาก `TeamScopeService.teamOf` ตอน handshake) · ไม่ join `tracking` / `alerts` / `work-orders`
- `emitWorkOrderChanged` ส่งเพิ่มไป `user:{leaderUserId}` เมื่อ `WorkOrderChange` มี `leaderUserId` (หัวหน้าที่ยังไม่มีทีมก็ได้ event) — เพิ่มฟิลด์ `leaderUserId` ใน `WorkOrderChange`
- ย้ายหัวหน้าทีม (`moveLeader` ใน inbox processor): หลัง commit ใช้ `bus.in(user:{old}).socketsLeave(team:{id})` และ `bus.in(user:{new}).socketsJoin(team:{id})` (ทั้ง Socket.IO server และ Redis emitter รองรับ) · ทำไม่ได้ = log warn (แอป reconnect แล้วได้ room ใหม่)

### 7.5 Notifications + push

**ตาราง** (migration `0018`, ชื่อตาม Part 4 — Part 4 จะแก้ให้ตรง):
- `Notifications`: `Id bigint identity PK`, `UserId bigint NN FK → Users`, `NotificationType smallint NN` (1 = `TeamJobCreated`), `Title varchar(200) NN`, `Body varchar(500) NN`, `Data jsonb NN` (เช่น `{ "workOrderId": "1042" }` — ไม่มี FK ไปใบงานเพราะ retention ลบใบงานก่อน), `PushStatus smallint NN` (1 Pending · 2 Sent · 3 Failed · 4 Skipped), `PushAttempts smallint NN default 0`, `SentAt`, `ReadAt`, `CreatedAt NN default now()` · `IX_Notif_Unread (UserId) WHERE ReadAt IS NULL` · `IX_Notif_User_Created (UserId, CreatedAt DESC)` · `IX_Notif_PushPending (CreatedAt) WHERE PushStatus = 1` · `UQ_Notif_TeamJob (UserId, (Data->>'workOrderId')) WHERE NotificationType = 1` (กันแจ้งซ้ำเมื่อ inbox ประมวลผลซ้ำ)
- ตัด `AlertId` / `Channel` ของแบบ reference (ไม่มี alert เข้ามือถือ — DL47) · `PushTokens` / `UserDevices` ใช้ของเดิม

**เกิดเมื่อไร**: `BookingInboxProcessor` ได้ `change.change === 'created'` และสถานะใบงานที่สร้างเป็น Planned หรือ Open (ใบงานที่ข้อความแรกมาถึงตอนปิด / ยกเลิกแล้วไม่แจ้ง) ⇒ ใน transaction เดียวกัน เรียก `TeamJobNotifier.record(tx, change)` (module `notifications`) — ผู้รับ = หัวหน้า active ของ `WorkOrders.TeamId` ∪ `WorkOrders.LeaderUserId` ที่ role `TEAM_LEADER`, active, ไม่ถูกลบ · เขียน 1 แถวต่อคน (`INSERT … ON CONFLICT DO NOTHING`) · ข้อความ: title "ใบงานใหม่ของทีม" · body `{workOrderNo} · {title}` + " · เริ่ม dd/MM/yyyy HH:mm" (เวลา Bangkok, เมื่อมี `PlannedStartAt`) — ไม่เอ่ยชื่อ Booking (DL64)
- เป็นข้อยกเว้นของกฎ Part 2 §2.4 (booking-integration เรียก writer ของ module อื่นใน transaction เดียวกัน) — บันทึกใน Part 2
- หลัง commit: enqueue งาน queue ใหม่ `notification-push` `{ notificationId }` (job id `notification-push-{Id}`) · Redis ล่มก็ไม่เสีย เพราะมี sweep

**ส่ง** (worker role `integration`, `NotificationPushWorkerModule`):
- worker ของ queue + `PushSweep` ทุก 60 วินาที หยิบ `PushStatus = 1` ที่ `CreatedAt < now() - 1 นาที` (claim ด้วย `FOR UPDATE SKIP LOCKED`)
- token ที่ส่ง = `PushTokens` ของผู้ใช้ที่ `IsRevoked = false` + เครื่อง `IsRevoked = false` + `PushEnabled = true` + **เครื่องยังมี refresh token ที่ใช้ได้** (`RefreshTokens.UserDeviceId` = เครื่อง, `RevokedAt IS NULL`, `ExpiresAt > now()`) — ครอบทุกทางที่ session จบโดยไม่ได้แตะ push token (ใช้ refresh ซ้ำ ⇒ revoke ทั้งหมด, เปลี่ยนรหัสผ่าน ⇒ เครื่องอื่นหลุด, refresh หมดอายุ 30 วัน) · token ทุกตัวต้องผูกเครื่อง (`POST /notifications/push-tokens` บังคับ `installationId`)
- ไม่มี token ⇒ `Skipped` · สำเร็จ ≥ 1 ⇒ `Sent` + `SentAt` · token ที่ FCM ตอบ `UNREGISTERED` / `INVALID_ARGUMENT` (token) ⇒ revoke token · ล้มเหลวชั่วคราว ⇒ `PushAttempts++` คง Pending · ครบ 5 ครั้ง ⇒ `Failed` (log warn อังกฤษ) · แถวเก่ากว่า 24 ชม. ที่ยัง Pending ⇒ `Failed` ไม่ส่ง (ข่าวเก่า)
- payload FCM: `notification { title, body }` · `data { type: 'team-job-created', notificationId, workOrderId, link: 'bodycam://jobs/{workOrderId}' }` (ค่าเป็น string ทั้งหมด) · `android.priority = high` · `apns-priority = 10`
- `PushProvider` interface + `MockPushProvider` (log อังกฤษ token ที่ปิดบังแล้ว + จำนวน — dev/test) + `FcmPushProvider` (port reference) · เลือกตาม `PUSH_PROVIDER_DRIVER` (default `mock`)
- `prod:check`: production + `PUSH_PROVIDER_DRIVER` ไม่ใช่ `fcm` ⇒ warn · `fcm` แต่อ่าน credential ไม่ได้ ⇒ error · อัปเดต `.env.example` / `.env.production.example` + runbook deploy

**API** (`notifications:read` + `@TeamScoped` · ใช้ได้ทุก role ที่มีสิทธิ์ · เห็นเฉพาะแถวของตัวเอง):
- `GET /notifications?unreadOnly=&page=&pageSize=` (≤ 100, ใหม่→เก่า) ⇒ envelope · แถว `{ id, type, title, body, data, readAt, createdAt }` · ไม่ audit
- `GET /notifications/unread-count` ⇒ `{ count }` · ไม่ audit
- `PATCH /notifications/:id/read` ⇒ `{ id, readAt }` (อ่านซ้ำไม่ error) · ของคนอื่น ⇒ 404 `NOTIFICATION_NOT_FOUND` · `@Audit('READ_NOTIFICATION', 'Notifications')` (route-guard test บังคับ audit ของ endpoint ที่เขียนข้อมูล)
- `POST /notifications/read-all` ⇒ `{ updated }` · `@Audit('READ_ALL_NOTIFICATIONS', 'Notifications')`
- `POST /notifications/push-tokens` `{ token (20–512), platform: 1|2, installationId: UUID }` ⇒ `installationId` ต้องเป็นเครื่องที่ยังไม่ถูกเพิกถอนของผู้ใช้ (ไม่ใช่ ⇒ 404 `USER_DEVICE_NOT_FOUND`) · `Token` unique ทั้งระบบ ⇒ upsert ย้ายเจ้าของ/เครื่อง + `IsRevoked = false`, `FailureCount = 0` · `@Audit('REGISTER_PUSH_TOKEN', 'PushTokens')`
- `GET /notifications/push-tokens` ⇒ token ของตัวเอง (แสดง 12 ตัวท้ายพอ — builder เลือก)
- `DELETE /notifications/push-tokens/:token` ⇒ revoke (ของคนอื่น/ไม่มี ⇒ 404) · 204
- realtime: หลังสร้างแถว ส่ง `notification:new { notificationId, type, workOrderId }` ไป `user:{id}` หลัง commit (แอปที่เปิดอยู่อัปเดต badge โดยไม่ต้องรอ push)

**Retention**: `Notifications` 90 วันตาม `CreatedAt` (เพิ่มใน `retention-rules.ts` + `plan()`/`apply()` + Part 4 §4.5) · `UserDevices` / `PushTokens` ไม่มีกฎลบ (เหมือนเดิม) · `dropTestUsers` ลบ `Notifications` / `PushTokens` / `UserDevices` ของ test user

### 7.6 หน้าเว็บ "ใช้งานผ่านแอปมือถือ"

- ผู้ใช้ role `TEAM_LEADER` ที่ login เว็บ: ทุก route แสดง `MobileOnlyPage` เต็มจอ (ไม่มี sidebar / เมนู / ระฆัง) — ข้อความ "บัญชีหัวหน้าทีมใช้งานผ่านแอปมือถือ" + คำอธิบายสั้น + ปุ่มออกจากระบบ · i18n th/en
- ไม่เปิด socket realtime ของเว็บสำหรับ role นี้ (ไม่มีหน้าที่ใช้)
- เทส: router / AppLayout ของ `TEAM_LEADER` เห็นหน้านี้ทุก path

### 7.7 Swagger

- tag: `auth`, `mobile`, `streams`, `notifications` บน controller ที่เกี่ยว · `@ApiBearerAuth()` บน controller ที่ไม่ public
- response class (ไฟล์ `*.dto.ts`) + `@ApiOkResponse({ type })` สำหรับทุก endpoint ใน §7.2–7.5 และ `POST /streams/live` · ใส่ `@ApiProperty` ให้ครบเอง ไม่พึ่ง CLI plugin (plugin ไม่ทำงานใต้ vitest + SWC ⇒ เทส `docs-json` จะไม่เห็น schema)
- `@ApiHeader({ name: 'x-refresh-token', required: false })` บน refresh / logout / change-password
- schema error กลาง `ErrorResponseDto { statusCode, code, message, details?, correlationId }` + `@ApiResponse` ของ 401 / 403 / 404 / 409 ที่ endpoint นั้นตอบจริง
- คำอธิบายใช้ `description` ใน decorator ได้ (ไม่ใช่ comment) — ใส่เฉพาะที่ชื่อฟิลด์ไม่พอ (enum ตัวเลข เช่น `status`, `platform`)
- เทส: `GET /api/docs-json` มี path ของ mobile ครบ + schema ของ `/mobile/jobs/{workOrderId}` มี `cameras` (กันลืม decorator)

### 7.8 เอกสารสำหรับทีม mobile

- `docs/mobile/README.md` (ภาษาไทย) — แผนที่เอกสาร + เริ่มอ่านที่ไหน
- `docs/mobile/mobile-api.md` — contract ฉบับใช้งาน: พื้นฐาน (base path, header, id เป็น string, เวลา UTC, envelope, error shape, ข้อความไทยแสดงตรงได้) · ลำดับเปิดแอปครั้งแรก (password / SSO) พร้อม body จริง · refresh / logout / 401 แต่ละ code ต้องทำอะไร · ทะเบียนเครื่อง · PIN (ฝั่งแอป — DL61) · `/mobile/*` · live (ขอ → เล่น HLS → stop · error ที่ต้องรับมือ) · realtime (rooms, events, `session:revoked` scope account vs device) · push (ลงทะเบียน token, payload, deep link, ปิด/เปิดต่อเครื่อง) + กล่องข้อความ · ตาราง error code ทั้งหมด · endpoint ที่เรียกไม่ได้ (403) · ฟิลด์ที่มาจาก Booking ติดป้าย **อาจเปลี่ยน**
- `docs/mobile/local-testing.md` — ต่อ backend บนเครื่อง dev: `db:seed` (`teamleader1`), `booking:simulate demo` / `new --team --leader` ทำให้ได้ใบงาน + push (driver `mock` เห็นใน log · `fcm` ส่งจริงเมื่อตั้ง credential), Swagger ที่ `/api/docs` (กด Authorize ด้วย access token)
- เนื้อหาต้องตรงกับ response จริง — ตัวอย่าง JSON ในเอกสารต้องมาจากการเรียกจริงบน dev (หรือจาก integration test) ไม่ใช่เขียนเอง

### 7.9 ผูกบัญชีหัวหน้าทีมกับรหัสพนักงาน

- `POST /users` และ `PATCH /users/:id` รับ `bookingEmployeeRef` (string trim 1–64 หรือ null เพื่อล้าง) · `GET /users` / `/users/:id` คืนฟิลด์นี้ · สิทธิ์เดิม (`users:manage` · กฎ ADMIN / SUPER_ADMIN เดิม)
- ซ้ำกับบัญชีอื่นที่ยังไม่ถูกลบ ⇒ 409 `EMPLOYEE_REF_TAKEN` "รหัสพนักงานนี้ผูกกับบัญชีอื่นแล้ว"
- ไม่บังคับ (สร้างบัญชีหัวหน้าทีมก่อนรู้รหัสได้) · หน้า ผู้ใช้ระบบ: ช่อง "รหัสพนักงาน" ในฟอร์มสร้าง/แก้ไข (แสดงเมื่อเลือก role `TEAM_LEADER` หรือเมื่อมีค่าอยู่แล้ว) + ป้ายเตือน "ยังไม่ผูกรหัสพนักงาน" ในตารางสำหรับ `TEAM_LEADER` ที่ไม่มีค่า · หน้า ผู้ใช้จาก Entra ไม่ต้องเพิ่ม (ใส่ทีหลังที่หน้า ผู้ใช้ระบบ)
- ตั้ง / เปลี่ยน / ล้างค่า ⇒ ใน transaction เดียวกับ UPDATE ผู้ใช้ (ลำดับ lock BookingJobs → WorkOrders → TeamMembers):
  - ใบงานที่ `BookingJobs.BookingLeaderRef` = ค่าใหม่ ⇒ `BookingJobs.LeaderUserId` และ `WorkOrders.LeaderUserId` = ผู้ใช้นี้
  - ใบงานที่ `LeaderUserId` = ผู้ใช้นี้ แต่ ref ไม่ตรงค่าใหม่แล้ว ⇒ `LeaderUserId = null`
  - เปลี่ยน / ล้างค่า ⇒ ปิดการเป็นหัวหน้า active ของผู้ใช้นี้ใน `TeamMembers` (`ValidTo = now()`) — ใบงานถัดไปที่ check-in จะย้ายหัวหน้าให้คนที่ถูก (DL85)
  - หลัง commit: `workorder:changed` ไม่จำเป็น (แอปเห็นผลตอน refetch) — builder ส่งได้ถ้าง่าย
- เป็น re-resolve แบบเฉพาะจุดของ leader ref (ตัว `re-resolve` เต็มของ P3b ยังไม่ทำ)
- `dev-seed.ts` คงเดิม (`teamleader1` = `BK-EMP-0002`)

### 7.10 Blueprint / CLAUDE.md

- Part 5 §Users (`bookingEmployeeRef`, `EMPLOYEE_REF_TAKEN`) · Part 2 (module `mobile`, `notifications`, push provider, worker `integration` รับ queue `notification-push`, ข้อยกเว้น §2.4) · Part 4 (`Notifications` ตามจริง, retention, ER) · Part 5 (§5.1 auth body mode + device, §5.4 ตามจริง, error codes ใหม่, events `notification:new` / `session:revoked` scope device, room ของ `TEAM_LEADER`, §5.7 grants) · Part 6 (หน้า "ใช้งานผ่านแอปมือถือ") · Part 8 (สถานะ P5) · Part 9 (DL102 / Q78: ทำครบรอบเดียว, วิธี A, call ของผู้ออกแบบตาม §10) · README · CLAUDE.md (current state + bullet P5)

## 8. Error codes ใหม่ (ข้อความไทย)

| HTTP | code | เมื่อไร |
|---|---|---|
| 401 | `DEVICE_REVOKED` | refresh ด้วย token ของเครื่องที่ถูกเพิกถอน |
| 403 | `MOBILE_ROLE_NOT_ALLOWED` | login แบบมี `device` ด้วย role ที่ไม่ใช่ `TEAM_LEADER` |
| 403 | `FORBIDDEN` | ผู้ใช้ scope `team` เรียก route ที่ไม่ติด `@TeamScoped` |
| 404 | `USER_DEVICE_NOT_FOUND` | `/auth/devices/:id` ไม่ใช่ของตัวเอง · `installationId` ของ push token ไม่พบ/ถูกเพิกถอน |
| 404 | `NOTIFICATION_NOT_FOUND` | `/notifications/:id/read` ไม่ใช่ของตัวเอง |
| 404 | `PUSH_TOKEN_NOT_FOUND` | ลบ token ที่ไม่ใช่ของตัวเอง |
| 404 | `NOT_FOUND` / `DEVICE_NOT_FOUND` | ใบงาน / กล้องนอก scope `team` |
| 409 | `EMPLOYEE_REF_TAKEN` | `bookingEmployeeRef` ซ้ำกับบัญชีอื่น |

## 9. Acceptance (ตาม Part 8 P5 + ของรอบนี้)

- หัวหน้าทีมเห็นเฉพาะใบงาน / กล้องของทีมตัวเอง — ของทีมอื่น ⇒ 404 · live กล้องนอก scope ⇒ 404
- ผู้ใช้ scope `team` เรียก endpoint เมนูเว็บ (dashboard, tracking, work-orders, devices, playback, evidence, live wall, talk, alerts, users, settings, audit) ⇒ 403 แม้ `SUPER_ADMIN` grant permission นั้นให้ role `TEAM_LEADER`
- login เว็บด้วย `TEAM_LEADER` ⇒ หน้า "ใช้งานผ่านแอปมือถือ" ไม่มีเมนู
- ไม่มีทีม / ไม่ใช่หัวหน้า ⇒ list ว่าง ไม่ error · เปลี่ยนหัวหน้าทีม ⇒ สิทธิ์ย้ายทันที (REST) / ภายใน ~15 วินาที (ภาพสดที่เปิดค้าง)
- บัญชีไม่มี Entra login ด้วยรหัสผ่านจากแอปได้ + lockout ทำงาน · refresh แบบ body หมุน token ได้ · token เก่าใช้ซ้ำ ⇒ revoke ทั้งหมด (พฤติกรรมเดิม)
- logout / เพิกถอนเครื่อง / ระงับบัญชี / ปิดแจ้งเตือนเครื่อง ⇒ เครื่องนั้นไม่ได้ push
- simulator POST ใบงานใหม่ของทีม ⇒ แถว `Notifications` ของหัวหน้า + push (mock: log · fcm: ถึงเครื่องจริงเมื่อมี credential) + `notification:new` · ประมวลผล inbox ซ้ำไม่แจ้งซ้ำ
- ผู้ดูแลใส่รหัสพนักงานให้บัญชีหัวหน้าทีมในหน้า ผู้ใช้ระบบ ⇒ ใบงานเดิมที่มี leader ref นั้นโผล่ใน `/mobile/jobs` ของบัญชีนั้นทันที · รหัสซ้ำ ⇒ 409
- refresh token มือถืออายุ 30 วันเมื่อไม่ตั้ง env · ตั้ง `REFRESH_TOKEN_TTL_HOURS_DEVICE` แล้วเปลี่ยนตาม
- web cookie flow (login / refresh / logout / change-password) ไม่เปลี่ยน — เทสเดิมผ่าน
- Swagger แสดง endpoint มือถือครบพร้อม schema · เอกสาร `docs/mobile/` ตรงกับ response จริง
- `npm run ci` (server) + client lint / typecheck / test / build ผ่าน

## 10. Calls ของผู้ออกแบบ (ผู้ใช้ตรวจได้)

1. login แอปด้วย role อื่น ⇒ 403 `MOBILE_ROLE_NOT_ALLOWED` (แทนการปล่อย login แล้วให้แอปเห็นข้อมูลว่าง)
2. refresh/logout แบบมือถือใช้ endpoint เดิม (header `x-refresh-token` หรือ body) ไม่แยก `/mobile/auth/*`
3. logout ฝั่ง server revoke push token ของเครื่องนั้นเอง
4. login ซ้ำบนเครื่องที่เคยถูกเพิกถอน = เปิดใช้เครื่องนั้นอีกครั้ง
5. แจ้ง "ใบงานใหม่ของทีม" เฉพาะตอนสร้างใบงาน (`change = 'created'`) ไม่แจ้งตอนใบงานเดิมเพิ่งได้ทีมทีหลัง
6. ผู้รับ = หัวหน้า active ของทีม ∪ `LeaderUserId` ของใบงาน
7. แถว Pending เก่ากว่า 24 ชม. ไม่ส่ง push (ข่าวเก่า) แต่ยังอยู่ในกล่องข้อความ
8. ตาราง `Notifications` ตัด `AlertId` / `Channel` ของ reference · เพิ่ม `NotificationType`, `PushStatus`, `PushAttempts`
9. ภาพสดของหัวหน้าทีมตรวจ scope ซ้ำทุก ~15 วินาที (cache) ไม่ใช่ทุก segment
10. ~~อายุ refresh token มือถือเท่าเว็บ~~ — ผู้ใช้กำหนดแล้ว: 30 วัน ตั้งได้ด้วย `REFRESH_TOKEN_TTL_HOURS_DEVICE` (§7.2)
11. `/mobile/*` ปฏิเสธ role อื่นรวม `SUPER_ADMIN` (403)
12. กล้องที่อยู่ใน Open ของใบงานนอก scope ไม่ให้ดู แม้อยู่ใน Planned ของเรา (§7.1)
13. เพิกถอนเครื่อง / logout ตัด socket ของเครื่องนั้นทันที (room `device:{id}`) แต่ access token ใช้ REST ต่อได้จนหมดอายุ 15 นาที เท่าพฤติกรรมเว็บตอนระงับบัญชี
14. push ส่งเฉพาะเครื่องที่ยังมี refresh token ใช้ได้ (ครอบกรณีใช้ token ซ้ำ / เปลี่ยนรหัสผ่าน / หมดอายุ)
15. แจ้งใบงานใหม่เฉพาะใบที่สร้างขึ้นในสถานะ Planned / Open
16. Entra บนแอปใช้ app registration เดียวกับเว็บ (ตามที่ระบบเดิมตัดสิน) — ต้องเพิ่ม redirect URI ของแอปใน Azure
17. `bookingEmployeeRef` ไม่บังคับ · ตั้ง / เปลี่ยนแล้ว re-resolve `LeaderUserId` ของใบงานทันที + ปิดการเป็นหัวหน้าเดิม (§7.9)

## 11. ส่วนที่ปล่อยให้ builder ตัดสิน

- แบ่ง module / ไฟล์ (`mobile`, `notifications`, `common/push`) ตาม Part 2 · ชื่อ class
- รายละเอียด decorator Swagger ต่อ endpoint
- ลำดับ task / การแบ่ง migration (หนึ่งไฟล์หรือ schema + data แยก)
- การ cache scope ของ media (รูปแบบ cache)
