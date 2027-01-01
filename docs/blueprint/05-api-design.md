# Part 5 — API Design

---

## 5.1 Conventions

| หัวข้อ | กติกา | ต่างจาก reference |
|---|---|---|
| Prefix | `/api/*` (ไม่มี version ใน path · breaking change ใช้ header `X-API-Version` เมื่อจำเป็น) | เหมือนเดิม |
| Docs | Swagger `/api/docs`, `/api/docs-json` (ห้าม `addServer('/api')`) | เหมือนเดิม |
| JSON key | **camelCase ทุก response** (map จาก PascalCase ของ DB ที่ repository/DTO) | reference ปน PascalCase (CRUD) กับ camelCase (view model) |
| ID | bigint ส่งเป็น **string** | เหมือนเดิม |
| เวลา | ISO 8601 UTC (`2026-11-03T01:15:00.000Z`) · client แสดงผล Asia/Bangkok | เหมือนเดิม |
| List envelope | `{ data, page, pageSize, total }` · `pageSize` สูงสุด 100 · lookup ไม่แบ่งหน้า `{ data, total }` | เหมือนเดิม |
| Filter | query string · ช่วงเวลา `from` / `to` · ค้นหา `q` · หลายค่า `status=1,2` | |
| Concurrency | action ที่แก้ WO ต้องส่ง `If-Match: <rowVersion>` · ไม่ตรง ⇒ **412** | ใหม่ |
| Idempotency | POST ที่เปลี่ยนสถานะรับ `Idempotency-Key` (optional) — ส่งซ้ำได้ผลเดิม 24 ชม. | ใหม่ |
| Correlation | รับ/คืน `X-Correlation-Id` ทุก request | ใหม่ |
| Error | `{ statusCode, code, message, details?, correlationId }` · `message` ภาษาไทย · `code` คงที่สำหรับโปรแกรม | reference ใช้ default ของ Nest |
| Inbound จาก Smart Booking | `POST /integration/booking/jobs` ไม่ใช้ JWT — `@Public()` + `BookingInboundAuthGuard` (HMAC / api-key) · กันซ้ำด้วย `ExternalEventId` ของ `IntegrationInbox` (ไม่ใช้ `Idempotency-Key`) · ใช้ error format เดียวกัน (DL46 · §5.3) | ใหม่ |

### ความหมายของ status code

| Code | ใช้เมื่อ |
|---|---|
| 400 | validation / ค่าไม่ถูกต้องตามกติกาธุรกิจ (เช่น ขอ playback ช่วงเกิน 36 ชม.) · **`INVALID_RANGE`** = ช่วง `from` / `to` ของประวัติเส้นทางใช้ไม่ได้ (§5.2 Tracking) · **`SETTING_OUT_OF_RANGE`** = ค่า setting นอกช่วง หรือผิดเงื่อนไขระหว่าง key (เช่น `status.unknown-after-seconds` < 2 × `gps.poll-interval-seconds` หรือ `session.unknown-max-minutes` × 60 < `status.unknown-after-seconds`) · `VALIDATION_FAILED` เมื่อ body ที่ Smart Booking POST มาขาด field บังคับ (DL46) · **`PERMISSION_RESERVED_FOR_SUPER_ADMIN`** = ให้ permission สงวนของ `SUPER_ADMIN` กับ role อื่น (DL51 · §5.7) · **`PASSWORD_SELF_SERVICE`** = admin ส่ง `password` ให้บัญชี `TEAM_LEADER` (DL116) · **`SELF_SERVICE_INVALID`** = ข้อมูลยืนยันตัวตนตอนกู้บัญชีเองไม่ตรง ข้อความเดียวทุกกรณี (DL116 · §5.4) · **`PHONE_REQUIRED`** = บัญชี `TEAM_LEADER` ไม่มีเบอร์โทร · **`EMPLOYEE_REF_NOT_APPLICABLE`** = ตั้ง `bookingEmployeeRef` ให้บทบาทอื่นที่ไม่ใช่ `TEAM_LEADER` · **`CANNOT_CHANGE_OWN_ROLE`** = เปลี่ยนบทบาทของบัญชีตัวเอง (DL132) |
| 401 / 403 | ไม่ได้ login / ไม่มี permission · **`INBOUND_AUTH_FAILED` (401)** = ลายเซ็น HMAC / api-key / IP ของ Smart Booking ไม่ผ่านที่ `POST /integration/booking/jobs` (DL46) · **`SUPER_ADMIN_ACCOUNT_PROTECTED` (403)** = ผู้ใช้ที่ไม่ใช่ `SUPER_ADMIN` กำหนด role `SUPER_ADMIN` (สร้าง / แก้ผู้ใช้ / สร้างจาก Entra — DL51) · บัญชี `SUPER_ADMIN` เองถูกซ่อนจากผู้ใช้ที่ไม่ใช่ `SUPER_ADMIN` ⇒ 404 (DL55) · **`FORBIDDEN` (403)** ยังใช้เมื่อผู้ใช้ scope `team` เรียก route ที่ไม่ติด `@TeamScoped()` (DL105) หรือเรียก route ของแอปด้วย token ที่ไม่ได้มาจากเครื่องที่ผูกไว้ (audit `deniedReason: 'phone-required'` · ยกเว้น `/auth/me` และ `/auth/change-password` — DL132) · **`MOBILE_ROLE_NOT_ALLOWED` (403)** / **`DEVICE_REVOKED` (401)** = auth แบบมือถือ (§5.4) · **`CAMERA_GUIDE_TICKET_INVALID` (401)** = ticket คู่มือกล้องปลอมหรือหมดอายุ (DL135) |
| **404** | ไม่พบ **หรืออยู่นอก data scope** (ไม่ยืนยันว่ามี record — กติกาเดิม) |
| 409 | สถานะหรือข้อมูลขัดกัน · ใบงานไม่มี action เปลี่ยนสถานะ เพราะสถานะตาม Booking เท่านั้น (DL33) · **`INTEGRATION_READ_API_DISABLED`** = เรียก refresh รายใบ / full reconcile ขณะไม่มี read API (`BOOKING_PROVIDER_DRIVER=none` — DL46) · **`EMPLOYEE_REF_TAKEN`** = `bookingEmployeeRef` ซ้ำกับบัญชีอื่น (DL105) · **`DEVICE_SYNC_BUSY`** = กด sync กล้องขณะรอบอื่นยังทำอยู่ (DL111) · **`EMPLOYEE_CODE_TAKEN`** = `employeeCode` ซ้ำ (DL116) · **`ACTIVATION_REQUEST_STATE_CONFLICT`** = อนุมัติ / ปฏิเสธ / ส่งรหัสใหม่ ผิดสถานะ (DL116) · **`LAST_SUPER_ADMIN`** = ลดบทบาท ระงับ หรือลบ `SUPER_ADMIN` ที่ใช้งานได้คนสุดท้าย (DL132) |
| 412 | `If-Match` ไม่ตรง `RowVersion` |
| 502 | DSS ตอบผิด / ล่มระหว่างคำสั่งที่ต้องใช้ผลทันที (`RECORDING_SEARCH_FAILED`, `STREAM_START_FAILED`, `PLAYBACK_START_FAILED`, `TALK_START_FAILED`, `DEVICE_SYNC_FAILED` — DL111) · Microsoft Graph ไม่พร้อม (`GRAPH_UNAVAILABLE`) |
| 413 / 415 | body ใหญ่เกิน (inbound จาก Smart Booking ≤ 256 KB) / `Content-Type` ไม่ใช่ `application/json` (DL46) |
| 429 | rate limit / เกินโควตาสตรีม (มี `Retry-After`) |
| 503 | ระบบภายนอกไม่พร้อม (`BOOKING_UNAVAILABLE` — read API ของ Smart Booking, `VENDOR_UNAVAILABLE`) · `SERVICE_UNAVAILABLE` = ฐานข้อมูลของเราไม่พร้อมตอนรับ POST จาก Smart Booking (ให้ Booking retry — DL46) หรืออ่านไฟล์ export จากดิสก์ไม่ได้ชั่วคราว (แถวยัง Ready ลองใหม่ได้ — DL132) |

---

## 5.2 Endpoint Catalog

> คอลัมน์ Permission = ต้องมีทุกตัวที่ระบุ · ทุก endpoint ใช้ data scope ตาม role — `all` (ทุก role web: `SUPER_ADMIN`, `ADMIN`, `OPERATOR`, `VIEWER` — ไม่มีแผนก DL53) / `team` (`TEAM_LEADER` — DL47) (Part 2 §2.8) · ผู้ใช้ scope `team` เรียกได้เฉพาะ endpoint ที่ติด `@TeamScoped()` (คอลัมน์ Permission เขียน "+ `@TeamScoped`") — endpoint อื่น 403 `FORBIDDEN` แม้ role มี permission นั้น (DL105) · ✱ = port จาก reference · endpoint ที่ไม่มีหน้าจอเรียกแล้วตัดออกตาม DL53 (แผนก, ทีม, ฐาน, แก้ไข / sync กล้อง, tracking sessions, หน้า integration, `/booking-jobs`)

### Auth & Account ✱

| Method | Path | Permission | หมายเหตุ |
|---|---|---|---|
| GET | `/auth/config` | Public | flags SSO/password |
| POST | `/auth/login` | Public | `{ username, password, device? }` · rate limit · มี `device` = โหมดมือถือ (§5.4 · DL105) ตอบ binding ticket แทน token (DL116) |
| POST | `/auth/azure` | Public | `{ idToken, device? }` · rate limit |
| POST | `/auth/refresh` | Public | refresh token จาก header `x-refresh-token` หรือ body `refreshToken` (mobile ⇒ ตอบใน body) · ไม่มีทั้งสอง ⇒ cookie (web ไม่เปลี่ยน) · rate limit |
| POST | `/auth/logout` | Public | ใช้ refresh token (header / body / cookie) · token ของเครื่อง ⇒ revoke push token ของเครื่อง + ตัด socket ของเครื่อง (DL105) · ส่ง access token มาด้วยและ refresh token เป็นของบัญชีอื่น (มีคนเข้าในแท็บอื่นแล้ว) ⇒ 204 โดยไม่ยกเลิกและไม่ล้าง cookie · token ที่เพิ่งถูกหมุน ⇒ ยกเลิกตัวที่มาแทนด้วย · audit `LOGOUT` มีชื่อและบทบาท (DL132) |
| GET | `/auth/me` | login + `@TeamScoped` | user + role + permissions + `hasPassword` (`PasswordHash` ไม่ว่าง · ทุก object `user` ของ login / refresh / me / device binding มีฟิลด์นี้ — DL121) · web เห็น role `TEAM_LEADER` ⇒ แสดงหน้า "ใช้งานผ่านแอปมือถือ" (DL47) |
| POST | `/auth/change-password` | login + `@TeamScoped` | audit `CHANGE_PASSWORD` · ล็อกแถว `Users` (`FOR UPDATE`) · ไม่มีรหัสผ่าน ⇒ 400 `PASSWORD_NOT_SET` (ไม่นับ) · `LockedUntil` ยังไม่หมด ⇒ 423 `ACCOUNT_LOCKED_TEMPORARY` + `details.retryAfterMinutes` โดยไม่ตรวจรหัส · รหัสเดิมผิดนับรวมกับการล็อก login (`auth.max-failed-logins` / `auth.lockout-minutes`) ⇒ 400 `INVALID_CURRENT_PASSWORD` หรือ 423 ในครั้งที่ล็อก · สำเร็จ ⇒ ตั้ง hash ใหม่ + ล้าง `FailedLoginCount` / `LockedUntil` / `SetupCodeHash` / `SetupCodeExpiresAt` / `SetupCodeAttempts` ใน UPDATE เดียว · token เว็บ (ไม่มี `did`) ⇒ เพิกถอน refresh token ทุกตัวของบัญชีรวมตัวปัจจุบัน + ล้าง cookie + หลัง commit ส่ง `session:revoked { scope: 'account', reason, code: 'password-changed' }` ไป `user:{id}` · token เครื่อง (มือถือ) ⇒ เครื่องอื่นหลุด เครื่องนี้ใช้ต่อ ไม่ push (DL121) |
| GET / PATCH / DELETE | `/auth/devices[/:id]` | login + `@TeamScoped` | ทะเบียนเครื่องของตัวเอง (`deviceName`, `pushEnabled`, `boundAt`, `pinLocked`) · รายละเอียด §5.4 |
| POST | `/auth/device-binding` · `/auth/pin/challenge` · `/auth/pin/login` · `/auth/pin/reset` · `/auth/device-binding/revoke` | Public · rate limit | ผูกเครื่อง + เปิดแอปด้วย PIN + กู้ PIN + ยกเลิกเครื่องด้วยลายเซ็น key กู้ PIN (DL116 · DL118 · §5.4) |
| POST | `/auth/pin/change` | login + `@TeamScoped` | เปลี่ยน PIN · ต้องเป็น token ของเครื่องที่ผูก (DL116) |
| POST / GET | `/auth/password-reset/*` · `/auth/activation/*` | Public · rate limit | กู้รหัสผ่าน / เปิดใช้งานบัญชีครั้งแรกด้วยรหัส 4 หลักทาง push (DL116 · §5.4) |
| POST | `/auth/setup-password` | Public · rate limit `auth-setup` | ผู้ใช้เว็บตั้งรหัสผ่านเองด้วยรหัสตั้งค่า (DL117) · `{ username, setupCode, newPassword }` (`setupCode` รับ `-` / ช่องว่าง / ตัวพิมพ์เล็ก · `newPassword` ยาว 10–200) ⇒ 204 · รายละเอียดด้านล่าง |

### Users, Roles

`PATCH /users/:id` รับ `username` สำหรับบัญชีที่ยังไม่เชื่อม Microsoft (`AzureObjectId` ว่าง) แม้มีอีเมลแล้ว · trim + lowercase, ยาว 3–50 ตัวอักษรและใช้เฉพาะ a–z, 0–9, `. _ @ -` เช่นเดียวกับตอนสร้าง · ชื่อซ้ำคืน `409 USERNAME_TAKEN` · บัญชีที่เชื่อม Microsoft เปลี่ยนชื่อผู้ใช้ไม่ได้ (`409 MICROSOFT_USERNAME_READ_ONLY`) รวมการส่งคำขอยกเลิกการเชื่อมพร้อมเปลี่ยนชื่อ · ID และการอ้างอิงผู้ใช้คงเดิม · response ผู้ใช้มี `phone` สำหรับแสดงคอลัมน์เบอร์โทร (DL83)

`POST /users` / `PATCH /users/:id` รับ `employeeCode` (รหัสพนักงานบริษัท → `Users.EmployeeCode` · trim ยาว 1–32 · `null` = ล้าง · ซ้ำ (ไม่สนตัวพิมพ์) ⇒ `409 EMPLOYEE_CODE_TAKEN` "รหัสพนักงานนี้ถูกใช้แล้ว") · บัญชี `TEAM_LEADER` ห้ามส่ง `password` ⇒ `400 PASSWORD_SELF_SERVICE` (หัวหน้าทีมตั้งเองในแอป — DL116) · บัญชี `TEAM_LEADER` ต้องมี `phone` ตอนสร้าง ตอนเปลี่ยนบทบาทมาเป็นหัวหน้าทีม และตอนแก้เบอร์ ⇒ ไม่มีได้ `400 PHONE_REQUIRED` · บัญชีเดิมที่ยังไม่มีเบอร์แก้ช่องอื่นได้ (DL132) · `GET /users` / `/users/:id` คืน `employeeCode` และ `mobileAccess` (เฉพาะ `TEAM_LEADER` อื่น ๆ เป็น `null`): `{ state: 'pending' (ไม่มีรหัสผ่านและไม่มี Microsoft) | 'active' (ผูกเครื่องอยู่ ≥ 1) | 'unbound', boundDeviceCount, lastBoundAt, lastSelfResetAt, selfServiceLocked, pendingActivationRequestId }` · `availableActions` เพิ่ม `reset-access` (บัญชี `TEAM_LEADER`) และ `unlock-self-service` (เมื่อ `selfServiceLocked`):
- `POST /users/:id/reset-access` (`users:manage` · audit `RESET_MOBILE_ACCESS`) ล้างรหัสผ่าน + PIN + ตัวนับ / lockout ทั้งหมด · คำขอรหัสที่ค้าง ⇒ Superseded · ยกเลิกการผูกทุกเครื่อง + `cutAllSessions` ⇒ บัญชีกลับเป็น "รอเปิดใช้งาน" · ไม่ใช่ `TEAM_LEADER` ⇒ `400 MOBILE_ACCESS_NOT_APPLICABLE` · ตอบแถวผู้ใช้
- **รหัสตั้งค่ารหัสผ่านของผู้ใช้เว็บ (DL117)** — ใช้กับ role `ADMIN` / `OPERATOR` / `VIEWER` เท่านั้น (`SUPER_ADMIN` ยังให้ admin ตั้งรหัสผ่านได้ · `TEAM_LEADER` ใช้ DL116):
  - ส่ง `password` ให้บัญชีในขอบเขตตอน `POST` / `PATCH /users` ⇒ 400 `PASSWORD_SELF_SERVICE` "ผู้ใช้ต้องตั้งรหัสผ่านเอง ใช้ปุ่มออกรหัสตั้งค่า"
  - `POST /users` ของบัญชีในขอบเขตที่ไม่มี `azureObjectId` ออกรหัสใน transaction เดียวกับ insert แล้วตอบแถวผู้ใช้ + `setupCode` (`XXXX-XXXX`) + `setupCodeExpiresAt` (ISO · +72 ชม.) · บัญชีอื่นได้ `setupCode: null` · audit เก็บเฉพาะค่าที่ส่งมา (ไม่มีรหัส)
  - `POST /users/:id/setup-code` (`users:manage` · audit `ISSUE_SETUP_CODE`) ⇒ 200 `{ setupCode, setupCodeExpiresAt }` · ออกใหม่แทนรหัสเดิม (เริ่มนับผิด 0) · ไม่ล้างรหัสผ่านเดิม ไม่ตัด session · role นอกขอบเขต ⇒ 400 `SETUP_CODE_NOT_APPLICABLE` · บัญชีที่มองไม่เห็น ⇒ 404 · แถวผู้ใช้มี action `issue-setup-code` เมื่อ role อยู่ในขอบเขต · ออกให้บัญชีที่ผูก Microsoft ได้ เป็นทางสำรองเมื่อ Entra ใช้ไม่ได้ (DL120)
  - `PATCH /users/:id` เปลี่ยน role ออกนอกขอบเขต ⇒ ล้างรหัสตั้งค่า
  - แถวผู้ใช้ (`GET /users`, `/users/:id`, คำตอบของ `POST` / `PATCH`) มี `passwordSetup: { state: 'set' | 'pending' | 'expired' | 'none', expiresAt }` · `pending` = มีรหัสที่ยังไม่หมดอายุ · `expired` = ไม่มีรหัสผ่านและรหัสหมดอายุแล้ว · `none` = ไม่มีทั้งสอง · `expiresAt` มีเฉพาะ `pending` / `expired`
  - `POST /auth/setup-password` ล็อกแถว `Users` (`FOR UPDATE`) · ไม่มีชื่อผู้ใช้, ถูกลบ, role นอกขอบเขต, ไม่มีรหัส, หมดอายุ หรือรหัสผิด ⇒ 400 `SETUP_CODE_INVALID` "ชื่อผู้ใช้หรือรหัสตั้งค่าไม่ถูกต้อง หรือรหัสหมดอายุแล้ว" เหมือนกันทุกกรณี (verify argon2 หลอกให้เวลาเท่ากัน) · ผิดครบ 5 ครั้งล้างรหัส · สำเร็จ ⇒ ตั้ง `PasswordHash`, ล้างรหัสตั้งค่า, `FailedLoginCount` 0, ปลด `LockedUntil`, เพิกถอน refresh token ทั้งหมดใน transaction เดียวกัน แล้วส่ง `session:revoked` (`REVOKE_REASON.SETUP_PASSWORD` "ตั้งรหัสผ่านใหม่ด้วยรหัสตั้งค่าแล้ว เข้าสู่ระบบด้วยรหัสผ่านใหม่") · บัญชีที่ถูกระงับตั้งรหัสได้แต่ยัง login ไม่ได้ · audit `SETUP_PASSWORD` (ไม่ติด `@Audit` เพราะไม่มีผู้ login · ผลไม่สำเร็จเก็บเหตุผลใน `Changes.reason`)
  - rate limit `auth-setup` ต่อ IP (`AUTH_SETUP_RATE_LIMIT_PER_HOUR`, 10 / ชม.) ⇒ 429
- คำขอรหัสตั้งค่าจากหน้า login (DL124):
  - `POST /auth/setup-code-request` `{ username }` (Public · rate limit `auth-setup-request` ต่อ IP, `AUTH_SETUP_REQUEST_RATE_LIMIT_PER_HOUR` 5 / ชม.) ⇒ 204 ทุกกรณี (ไม่บอกว่ามีบัญชีหรือไม่) · ล็อกแถว `Users` (`FOR UPDATE`) · บันทึก `SetupCodeRequestedAt = now()` และ push `users:setup-code-requested` หลัง commit เฉพาะบัญชีที่ไม่ถูกลบ, `Status` active และ role อยู่ในขอบเขต (`ADMIN` / `OPERATOR` / `VIEWER`) · ขอซ้ำภายใน 1 ชม. ไม่บันทึกและไม่แจ้ง · audit `REQUEST_SETUP_CODE` โดย service (ไม่สำเร็จเก็บ `Changes.reason`: `unknown-user` / `not-applicable` / `inactive` / `already-requested`) · ไม่ส่งรหัสให้ผู้ใช้เอง ผู้ดูแลต้องยืนยันตัวตนแล้วกดออกรหัส
  - `GET /users/setup-code-requests` (`users:manage` · ไม่ audit) ⇒ `[{ userId, username, displayName, roleName, requestedAt }]` คำขอใน 7 วันล่าสุด ใหม่สุดก่อน · แถวผู้ใช้มี `passwordSetup.requestedAt` (null เมื่อไม่มีหรือเกิน 7 วัน)
  - `POST /users/setup-code-requests/:userId/dismiss` (`users:manage` · audit `DISMISS_SETUP_CODE_REQUEST`) ⇒ 204 · ไม่มีคำขอที่ยังแสดง ⇒ 404 `NOT_FOUND`
  - `POST /users/:id/setup-code` และตั้งรหัสสำเร็จล้างคำขอด้วย
- `POST /users/:id/unlock-self-service` (`users:manage` · audit `UNLOCK_SELF_SERVICE`) ล้าง `SelfServiceFailedCount` / `SelfServiceLockedAt` · ตอบแถวผู้ใช้
- **DL127** `GET /users/:id/devices` (`users:manage` · ไม่ audit) ⇒ `{ data: UserDeviceView[] }` (รูปเดียวกับ `GET /auth/devices`) เฉพาะเครื่องที่ยังผูก (`IsRevoked = false` + `BoundAt` not null) เรียง `BoundAt` ใหม่ก่อน · `DELETE /users/:id/devices/:deviceId` (`users:manage` · audit `REVOKE_USER_DEVICE` / `UserDevices`, `ResourceId` = id เครื่อง) ⇒ `{ id, revoked: true, revokedSessions, revokedPushTokens }` · ล็อกแถวที่ยังผูก `FOR UPDATE` แล้วทำเหมือน `DELETE /auth/devices/:id` (ถอดการผูก + ตัด refresh / push token ของเครื่องนั้น) หลัง commit ส่ง `session:revoked` `{ scope: "device", userDeviceId, reason: "ผู้ดูแลยกเลิกเครื่องนี้แล้ว" }` ไป room `device:{id}` แล้วตัด socket · เครื่องที่ไม่ผูกแล้ว ของบัญชีอื่น หรือกดซ้ำ / พร้อมกัน ⇒ 404 `USER_DEVICE_NOT_FOUND` (ไม่ส่ง event ซ้ำ) · บัญชีที่มองไม่เห็น ⇒ 404 `NOT_FOUND` · ไม่ใช่ `TEAM_LEADER` ⇒ 400 `MOBILE_ACCESS_NOT_APPLICABLE` · id ผิดรูป ⇒ 400 `VALIDATION_FAILED` · `availableActions` ของแถว `TEAM_LEADER` มี `manage-devices` คู่กับ `reset-access`
- `GET /users/activation-requests` (`users:manage` · ไม่ audit) ⇒ `{ data, awaitingCode }`: `data` = คำขอเปิดใช้งานที่รออนุมัติ · `awaitingCode` = รหัสที่ออกจากการกด ส่งรหัสใหม่ ที่ยังไม่ถูกใช้และยังไม่หมดอายุ (แถว `CodeSent` ที่ `CreatedAt` > `DecidedAt` · ไม่รวมรหัสที่ออกตอนอนุมัติ · DL123) · ทั้งสองเป็น `[{ id, userId, displayName, employeeCode, phoneMasked ("081xxxx678"), deviceName, platform, createdAt }]` · `POST /users/activation-requests/:id/approve` (audit `APPROVE_ACTIVATION`) ⇒ 204 ออกรหัส 4 หลัก อายุ 30 นาที ส่ง push ไปเครื่องที่ขอ · `.../reject` (audit `REJECT_ACTIVATION`) ⇒ 204 · ไม่พบ ⇒ 404 `NOT_FOUND` · ไม่อยู่ในสถานะรออนุมัติ ⇒ 409 `ACTIVATION_REQUEST_STATE_CONFLICT` · บัญชี `SUPER_ADMIN` ซ่อนตามกติกาเดิม

Role IDs และ code (DL81): `1 SUPER_ADMIN`, `2 ADMIN`, `3 OPERATOR`, `4 VIEWER`, `5 TEAM_LEADER` · `SUPER_ADMIN` เท่านั้นที่ bypass permission และถือสิทธิ์ audit/settings/roles · `ADMIN` จัดการบัญชีทั่วไปแต่ไม่เห็นหรือแก้บัญชี `SUPER_ADMIN` · `TEAM_LEADER` scope `team` (permission 6 ตัวตาม §5.7 · ใช้ได้เฉพาะ endpoint ที่ติด `@TeamScoped` — DL105 · DL107)

`POST /users` / `PATCH /users/:id` รับ `bookingEmployeeRef` (รหัสพนักงานของ Booking → `Users.BookingEmployeeRef` · trim ยาว 1–64 · `null` = ล้างค่า · ไม่บังคับ · ตั้งหรือเปลี่ยนได้เฉพาะบัญชี `TEAM_LEADER` ไม่งั้น `400 EMPLOYEE_REF_NOT_APPLICABLE` (DL132) · เปลี่ยนเป็นบทบาทที่ไม่ใช่หัวหน้าทีม ⇒ ล้างค่าให้อัตโนมัติ (DL133)) · `GET /users` / `/users/:id` คืนฟิลด์นี้ · ซ้ำกับบัญชีอื่นที่ยังไม่ถูกลบ ⇒ `409 EMPLOYEE_REF_TAKEN` "รหัสอ้างอิง Booking นี้ผูกกับบัญชีอื่นแล้ว" · ตั้ง / เปลี่ยน / ล้างค่า (ตอนสร้าง แก้ หรือเปลี่ยนบทบาท) ⇒ ใน transaction เดียวกัน `reassignLeaderRef` ผูก `BookingJobs.LeaderUserId` / `WorkOrders.LeaderUserId` ของใบงานที่ `BookingLeaderRef` = ค่าใหม่ ปลดใบที่ ref ไม่ตรงแล้ว และปิดการเป็นหัวหน้า active ของบัญชีนั้นใน `TeamMembers` (หัวหน้าทีมย้ายอีกครั้งตอนใบงานถัดไป check-in — DL85) **[Assumption: Booking มีรหัสอ้างอิงบุคคล]** (DL105)

ชื่อของผู้ใช้ระบบใน auth response และ Users CRUD ใช้ `firstName` / `lastName` แยกกัน (สูงสุดช่องละ 200 ตัวอักษร · `lastName` เป็นค่าว่างได้) · PATCH เปลี่ยนแต่ละช่องแยกกันได้ · ค้นชื่อ นามสกุล หรือชื่อ-นามสกุลรวมได้ · Entra ใช้ `givenName` / `surname` (DL78) · บัญชีที่เชื่อม Microsoft แล้ว (`AzureObjectId` มีค่า หรือส่ง `azureObjectId` มาในคำขอเดียวกัน) ล็อกชื่อ นามสกุล และอีเมลในฟอร์มและ Users PATCH (`409 MICROSOFT_PROFILE_READ_ONLY` เมื่อพยายามเปลี่ยน) · การซิงก์อัปเดตข้อมูลเหล่านี้จาก Microsoft รวมค่าที่มีอยู่แล้ว · บัญชีที่ยังไม่เชื่อม Microsoft แก้ได้แม้มีอีเมล (DL122) และการเปลี่ยนบทบาทยังทำได้ (DL79)

| Method | Path | Permission |
|---|---|---|
| GET / POST | `/users` | `users:read` / `users:manage` · GET ของผู้ที่ไม่ใช่ `SUPER_ADMIN` ไม่คืนบัญชี role `SUPER_ADMIN` (DL55) · POST `roleCode = SUPER_ADMIN` โดยผู้ที่ไม่ใช่ `SUPER_ADMIN` ⇒ 403 `SUPER_ADMIN_ACCOUNT_PROTECTED` (DL51) · หน้า ผู้ใช้จาก Entra สร้างบัญชีจากแถว Entra ผ่าน POST นี้ (ทีละรายการ หรือหลายรายการ ≤ 50 ด้วยบทบาทเดียวกัน — DL53) |
| GET / PATCH / DELETE | `/users/:id` | `users:read` / `users:manage` · ผู้ที่ไม่ใช่ `SUPER_ADMIN`: เป้าหมายเป็นบัญชี `SUPER_ADMIN` ⇒ 404 (ซ่อน — DL55) · เปลี่ยน role เป็น `SUPER_ADMIN` ⇒ 403 `SUPER_ADMIN_ACCOUNT_PROTECTED` · list / detail คืน `availableActions` ต่อแถว (`edit`, `suspend`, `restore`, `delete`) ให้ UI ซ่อนปุ่มระงับ / ลบของบัญชีตัวเอง · แถวมี `hasPassword` (DL132) · เปลี่ยนบทบาทตัวเอง ⇒ `400 CANNOT_CHANGE_OWN_ROLE` · เปลี่ยนบทบาทจาก `TEAM_LEADER` ⇒ ตัด session ยกเลิกเครื่องที่ผูก และล้าง `bookingEmployeeRef` (DL133) · เปลี่ยนบัญชี Microsoft ที่เชื่อม ⇒ ตัด session SSO (`code: 'sso-disabled'`) · admin ตั้งรหัสผ่านใหม่ให้ `SUPER_ADMIN` ⇒ ล้างการล็อกจากรหัสผิด (DL132) |
| PATCH | `/users/:id/access` | `users:manage` ✱ ระงับ/คืนสิทธิ์ (ตัด session ทันที) · กติกาบัญชี `SUPER_ADMIN` เดียวกับแถวบน |
| GET | `/roles`, `/roles/:id/permissions` | `users:read` · ผู้ที่ไม่ใช่ `SUPER_ADMIN` ไม่เห็น role `SUPER_ADMIN` ใน `/roles` (DL55) · `/roles` คืน `reservedPermissions` (permission สงวนของ `SUPER_ADMIN` — ช่องที่ matrix ต้องล็อก · DL51) · `ADMIN` ใช้ดู matrix แบบอ่านอย่างเดียว |
| PUT | `/roles/:id/permissions` | `roles:manage` (`SUPER_ADMIN` เท่านั้น) · ใส่ permission สงวนให้ role ที่ไม่ใช่ `SUPER_ADMIN` ⇒ 400 `PERMISSION_RESERVED_FOR_SUPER_ADMIN` (DL51) |
| GET | `/users/entra-directory` | `users:manage` ✱ · รายชื่อผู้ใช้จาก Microsoft Graph เทียบกับบัญชีในระบบ (= `sync-entra` แบบ dry run) · สถานะต่อแถว `update` / `keptLocal` / `linked` / `missing` (ยังไม่มีบัญชี — สร้างได้) / `conflict` (DL53) |
| POST | `/users/sync-entra` | `users:manage` ✱ · `{ dryRun, matchByUsername? }` · จับคู่บัญชีด้วย `AzureObjectId` → email = UPN (→ username = ส่วนหน้า `@` ของ UPN สำหรับบัญชีที่ไม่มี email เมื่อ `matchByUsername`) แล้วผูก `AzureObjectId` + อัปเดต email / ชื่อ / นามสกุลให้ตรง Microsoft (DL79) · `dryRun` (default true) = คืนแผนอย่างเดียว · ไม่สร้างบัญชีเอง (DL53) |

ไม่มี endpoint แผนก (ไม่มีแผนก) และทีม (ทีม / หัวหน้าทีมสร้างจากใบงาน Booking — Part 7 §7.5.2) ตาม DL53 · `entra-directory` / `sync-entra` เรียก Microsoft Graph ด้วย app registration แยกจากแอป SSO (env `GRAPH_TENANT_ID`, `GRAPH_CLIENT_ID`, `GRAPH_CLIENT_SECRET` · application permission `User.Read.All` + admin consent · กรองโดเมนด้วย `GRAPH_ALLOWED_DOMAINS` — แบบ reference) · ไม่ได้ตั้ง ⇒ 400 พร้อมข้อความบอก env ที่ขาด

### Devices

| Method | Path | Permission | หมายเหตุ |
|---|---|---|---|
| GET | `/devices` | `devices:read` | query `page`, `pageSize` (≤ 100), `q` (ค้น `DeviceCode` / `VendorDeviceId` / ชื่อ), `status` (1–4), `kind` (1–2), `online` (`online` \| `offline` \| `unknown`) · filter `teamId` มากับ `DeviceAssignments` (P3a) · envelope `{ data, page, pageSize, total }` เรียงตาม `DeviceCode` · แถว = `{ id, deviceCode, vendorDeviceId, name, model, serialNo, kind, status, streamingEnabled, vendorSeenAt, vendorMissingSince, platformState, platformStatusFetchedAt, lastFixAt, lastLat, lastLng, currentTeam }` — `currentTeam` เป็น `null` จนกว่า P3a จะมี `DeviceAssignments` (DL73) · ใช้โดย กล้องในระบบ, ภาพสดหลายจอ, วิดีโอย้อนหลัง / ประวัติเส้นทาง (เลือกกล้อง), แอปหัวหน้าทีม · `vendorSeenAt` = เวลาที่ sync ล่าสุดเจอกล้องนี้ใน DSS (DL111) · กล้องที่หายจาก DSS (`vendorMissingSince` มีค่า) ส่งเฉพาะผู้เห็นกล้องที่หาย (`SUPER_ADMIN` / role scope `all` ที่มี `org:manage` — DL114) · ผู้อื่นไม่ได้แถวนั้น และ `total` นับหลังตัด |
| POST | `/devices/sync` | `org:manage` | **sync กับ DSS ทันที (DL111)** — เรียก `DeviceSyncService.syncOnce()` ตัวเดียวกับ job `DeviceSync` (lock `device:sync`) · audit `SYNC_DEVICES` / `Devices` · body ว่าง · 200 `{ vendorTotal, complete, created, updated, missing, reappeared, skipped, createdCodes[], missingCodes[], reappearedCodes[], skippedItems: [{ vendorDeviceId, reason }] }` (`reason` ∈ `duplicateInVendorList` · `unsupportedType` · `tooLong` · `localDeleted` · `deviceCodeTaken`) · 409 `DEVICE_SYNC_BUSY` (รอบอื่นถือ lock) · 502 `DEVICE_SYNC_FAILED` (DSS ส่งรายการไม่ได้) · 503 `SERVICE_UNAVAILABLE` (Redis ไม่พร้อม ⇒ ไม่มี lock) · ไม่มี rate limit (lock กันซ้อน) |

อุปกรณ์มาจาก DSS อัตโนมัติ (job `DeviceSync` ใน worker ทุก 1 ชม. — DL53) และ sync ทันทีของ `ADMIN` ขึ้นไป (`POST /devices/sync` — DL111 แก้ DL53 ส่วน sync ด้วยมือ · หน้า กล้องในระบบ เรียกเองครั้งเดียวเมื่อเปิด — DL114) · ไม่มี endpoint แก้ไข / ปลดระวาง / ตั้งสิทธิ์ดูภาพต่อเครื่อง / ฐาน (`/depots`) / ประวัติสถานะ / ประวัติผูกทีม

**กล้องที่หายจาก DSS (DL114):** กล้องที่ `VendorMissingSince` มีค่า **เหมือนไม่มีอยู่** สำหรับผู้ที่ไม่ใช่ผู้ดูแล (ผู้ดูแล = `SUPER_ADMIN` หรือ role scope `all` ที่มี `org:manage` · scope `team` ไม่เห็นเสมอ) — ไม่มี error code ใหม่: `GET /devices` และ `GET /tracking/positions` ตัดกล้อง · `/tracking/devices/:id/history` และ `/last-fix` ⇒ 404 `NOT_FOUND` · `/streams/recordings`, `POST /streams/playback`, `POST /streams/live`, `POST /evidence-exports`, `POST /tracking/exports` ⇒ 404 `DEVICE_NOT_FOUND` · `POST /talk/sessions` ⇒ 404 `TALK_LIVE_NOT_FOUND` · ไลฟ์ / playback / talk ที่เปิดอยู่ถูกตัดในรอบตรวจถัดไป · `GET /work-orders*` ตัดกล้องออกจาก `cameras[]` และ `booking.deviceRefs` ของ `GET /work-orders/:id` (ตัวกรอง `cameraStatus` นับเฉพาะกล้องที่เห็น · `?deviceId=` ของกล้องที่ซ่อนได้รายการว่าง) · `/mobile/*` ตัดออกจาก scope, `cameras[]`, `booking.deviceRefs`, `sessions[]` และ `gps:batch` / `mobile:camera-status-changed` ของหัวหน้าทีม · `GET /dashboard/overview` ตัดกล้องที่หายสำหรับทุกคน รวมผู้ดูแล · ไม่กรอง: `gps:batch` ห้อง `tracking`, `session:*`, hint สถานะกล้อง, `/alerts`, ไฟล์ MP4 ที่พร้อมแล้ว

**สถานะกล้องบนหน้าจอ (DL35):** สถานะ platform (online / offline) ใน `GET /devices`, `GET /tracking/positions` และคอลัมน์กล้องของ `GET /work-orders` มาจาก DSS device list ผ่าน cache ของ API · หน้าใบงานอ่านสถานะอีกครั้งเมื่อได้รับ `workorder:camera-status-changed` · รายละเอียดใช้ `GET /work-orders/:id/cameras` (ต้องมี `work-orders:read`) เพื่ออ่านเฉพาะกล้องของใบงาน · `DeviceState` ยังอัปเดตโดย GpsPoll จาก `/location` (DL32)
- **cache (DL45, DL69)**: เรียก DSS device list (`GET /api/v1/devices`) ครั้งเดียวได้ทุกกล้อง แล้วเก็บผลรายกล้องใน Redis key `cache:{database}:device-status:{deviceId}` อายุ `status.display-cache-seconds` (10s) ใช้ร่วมทุก api pod (prefix ชื่อ database แยก dev `bwc` กับ test `bwc_test` บน Redis ตัวเดียวกัน) · เรียก DSS เฉพาะเมื่อมีกล้องที่ไม่อยู่ใน cache · Redis ล่ม ⇒ ถาม DSS ตรง (fail-open) · DSS ล่ม ⇒ คำนวณจาก `DeviceState` แทน (`platformStatusFetchedAt: null`) · กล้องที่ DSS ไม่ส่งมาใน list ⇒ `unknown`
- ทุกอุปกรณ์ใน response มี `platformStatusFetchedAt` = เวลาที่ได้สถานะจาก DSS (ค่าจาก cache เก่าได้ ≤ 10s · `null` = DSS ตอบไม่ได้ ใช้สถานะล่าสุดในระบบ) ให้หน้าจอแสดงว่าอัปเดตเมื่อไร
- `platformState` ใน view model = `"online" | "offline" | "unknown"` (ตอน fallback ไป `DeviceState` — unknown คำนวณที่ server จาก `LastObservedAt`)

### Camera guide (คู่มือกล้อง MPT230 — DL135)

หน้าคู่มือเป็นเว็บ static ที่ `/nwl-mpt230/` (ไฟล์ใน `client/public/nwl-mpt230/` ส่งโดย nginx ของ `web` ไม่ผ่าน API) · nginx ถาม `GET /camera-guide/access` ก่อนส่งทุกไฟล์ จึงเปิดได้เฉพาะเบราว์เซอร์ที่มี cookie คู่มือ

| Method | Path | Permission | หมายเหตุ |
|---|---|---|---|
| POST | `/camera-guide/session` | `devices:read` | เว็บเรียกก่อนใส่ iframe · ตอบ 204 + `Set-Cookie: camera_guide` (httpOnly · `Path=/nwl-mpt230/` · Secure / SameSite ชุดเดียวกับ refresh cookie · อายุ `REFRESH_TOKEN_TTL_HOURS` = 8 ชม.) · audit `OPEN_CAMERA_GUIDE` / `CameraGuide` |
| GET | `/camera-guide/access` | `@Public` (ตรวจ cookie) | สำหรับ `auth_request` ของ nginx เท่านั้น · 204 = เปิดได้ · 401 = ไม่มี / ปลอม / หมดอายุ / บัญชีถูกระงับหรือลบ / ไม่มี `devices:read` แล้ว / เครื่องที่ผูกถูกเพิกถอน · อ่าน DB ทุกครั้ง · ไม่ audit และไม่ติด rate limit (หน้าเดียวโหลดหลายสิบไฟล์) |
| GET | `/camera-guide/open?ticket=` | `@Public` (ตัว ticket คือสิทธิ์) | แอปเปิดใน WebView · ticket ถูกต้อง ⇒ ตั้ง cookie แล้ว 302 ไป `/nwl-mpt230/` (relative) · ไม่ถูกต้องหรือหมดอายุ ⇒ 401 `CAMERA_GUIDE_TICKET_INVALID` ไม่ตั้ง cookie · `Cache-Control: no-store` · `Referrer-Policy: no-referrer` · ไม่ audit เพราะ audit เก็บ query string |

- ค่าใน cookie และ ticket = AES-256-GCM (`STREAM_URL_SECRET`) ของรหัสผู้ใช้ + เครื่องที่ผูก + เวลาหมดอายุ ไม่มี access / refresh token · AAD คนละค่า (`camera-guide-cookie` / `camera-guide-ticket`) จึงใช้แทนกันหรือแทน ticket ดาวน์โหลดไม่ได้
- ล้าง cookie เมื่อ logout และเมื่อเปลี่ยนรหัสผ่านบนเว็บ · ticket ของแอปออกที่ `POST /mobile/camera-guide/ticket` (§5.4)
- ไม่มีสิทธิ์: `/nwl-mpt230/` และ `index.html` ⇒ 302 ไป `/camera-guide` · ไฟล์อื่น และคำขอจาก iframe (`Sec-Fetch-Dest: iframe`) ⇒ 401 · ไฟล์ที่ไม่มีจริง ⇒ 404 ไม่ fallback ไป React app

### Tracking

| Method | Path | Permission | หมายเหตุ |
|---|---|---|---|
| GET | `/tracking/positions` | `tracking:view` ✱ | snapshot ทุกกล้องที่ไม่ถูกลบและไม่ Retired → `{ data: [{ deviceId, deviceCode, name, lat, lng, speedKph, heading, lastFixAt, fixValid, platformState, platformStatusFetchedAt }], total, fixActiveSeconds }` · `fixActiveSeconds` = `status.unknown-after-seconds` + 2 × `gps.poll-interval-seconds` (150 ตามค่าเริ่มต้น) ให้ client ใช้ทำ marker จาง |
| GET | `/tracking/devices/:id/history?from&to` | `tracking:history` ✱ | audit `VIEW_GPS_HISTORY` / `Devices` ทุกครั้ง · → `{ device: { id, code, name }, from, to, rules: { stopRadiusM, stopMinMinutes, gapSeconds }, pointCount, suspectCount, staleStartCount, spikeCount, smoothedCount, truncated, start, end, totalDistanceM, totalDistanceApprox, segments, gaps, timeline }` · ระยะทาง (เมตร จำนวนเต็ม · DL76): `totalDistanceM` = ระยะตามเส้นทางทั้งช่วงจากจุดที่กรองแล้ว (จุดในจุดแวะวัดจากจุดกึ่งกลางของจุดแวะ ⇒ GPS แกว่งระหว่างจอดไม่นับ) · ช่วงไม่มีสัญญาณนับเป็นเส้นตรง และทำให้ `totalDistanceApprox: true` · จุดแวะใน `timeline` มี `distanceFromPrevM` / `distanceFromPrevApprox` (จากจุดแวะก่อนหน้า · จุดแวะแรกนับจาก `start`) · gap มี `distanceM` (เส้นตรง) · ใช้เฉพาะจุด valid · อ่านสูงสุด 110,000 จุด (DL113 · เกิน ⇒ `truncated: true`) · เส้นที่วาดย่อเหลือไม่เกิน 10,000 จุด · ไม่มี road matching (ไม่มี OSRM) · `rules` มาจาก `tracking.stop-radius-meters`, `tracking.stop-min-minutes` และ `gapSeconds` = `fixActiveSeconds` · 400 `INVALID_RANGE` เมื่ออ่านวันที่ไม่ได้, `to` ≤ `from`, ช่วงเกิน 35 วัน (DL113 · เดิม 7 วัน DL109 และ 36 ชม. DL77 · ข้อความแนะนำให้ใช้ Export Excel) หรือ `from` เลยอนาคตเกิน 5 นาที · กล้องไม่มี ⇒ 404 |
| GET | `/tracking/devices/:id/last-fix?from&to` | `tracking:history` ✱ | → `{ lastFixAt: string \| null }` = เวลาของจุด valid ล่าสุดของกล้องในช่วง (`null` = ไม่มีจุด) · ช่วงยาวเท่าไรก็ได้ ไม่จำกัด 35 วัน (อ่านด้วย PK `DeviceId, RecordedAt` ถอยหลังหาแถวแรก) · ไม่ audit: ตอบแค่เวลา ไม่มีพิกัด และคำขอดูเส้นทางที่ตามมาถูก audit `VIEW_GPS_HISTORY` เอง · ใช้กับปุ่ม ดูประวัติเส้นทาง ของใบงาน: ใบงานยาวเกิน 35 วันและ 35 วันล่าสุดไม่มีจุด ⇒ เปิด 35 วันที่จบที่จุดล่าสุดในช่วงใบงาน · 400 `INVALID_RANGE` เมื่ออ่านวันที่ไม่ได้หรือ `to` ≤ `from` · กล้องไม่มี ⇒ 404 |
| POST | `/tracking/exports` `{ deviceIds: string[], startAt, endAt }` หรือ `{ deviceIds, fromDate, toDate }` | `tracking:export` (**ไม่ติด `@TeamScoped`** — `TEAM_LEADER` ถูก guard ปฏิเสธ 403) | audit `REQUEST_GPS_EXPORT` / `GpsExports` (`Changes` = body · `ResourceId` = id ของ export · บันทึกทั้งสำเร็จและไม่สำเร็จ) · rate limit `gps-export` ต่อผู้ใช้ (env `GPS_EXPORT_RATE_LIMIT_PER_HOUR`, ค่าเริ่มต้น 10) · `fromDate` / `toDate` = วันตามเวลาไทย (รวมทั้งสองวัน) ย้อนได้ไม่เกิน 3 เดือนตามปฏิทิน · หรือ `startAt` / `endAt` = instant UTC `YYYY-MM-DDTHH:mm:ss.sssZ` ช่วง `[startAt, endAt)` (สิ้นสุดต้องหลังเริ่มและไม่เกินตอนนี้ · เริ่มไม่ก่อน 00:00 Bangkok ของวันแรกที่ย้อนได้และไม่ก่อนจุดตัด partition GPS) · ส่งได้แบบเดียว (ส่งทั้งสองแบบ ⇒ 400 `INVALID_RANGE` · รูปแบบผิดหรือไม่ครบคู่ ⇒ 400 `VALIDATION_FAILED`) · หน้า ประวัติเส้นทาง ส่ง `startAt` / `endAt` เสมอ (DL109) · `deviceIds` 1–30 ตัว ไม่ซ้ำ (ผิด ⇒ 400 `VALIDATION_FAILED`; แต่ละ id ต้องผ่าน `IsCanonicalBigIntId`: เลขฐานสิบ 1–19 หลักไม่เกิน bigint สูงสุด ไม่ขึ้นต้นด้วย 0 และไม่ใช่ "0" ⇒ ไม่ผ่านตอบ 400 `VALIDATION_FAILED`) · ต้องเป็นกล้องที่ไม่ถูกลบ (กล้อง retire export ได้) · สร้างแถว Queued + เข้าคิว `gps-export` · ตอบ view (DL106) |
| GET | `/tracking/exports?page&pageSize` | `tracking:export` | ไฟล์ของ**ตัวเอง**ที่ `RequestedAt` อยู่ใน 24 ชม. ล่าสุด **หรือ** `ExpiresAt` ยังไม่ถึง **หรือ**ยัง Queued / Processing (ไฟล์ที่สร้างช้ายังอยู่ในรายการจนหมดอายุ · แถวที่ค้างคิวนานซึ่งทำให้ POST ตอบ 409 ไม่ถูกซ่อน) เรียงใหม่ก่อน (`RequestedAt` แล้ว `Id`) · ไม่ audit (client poll รายการนี้ทุก 2 วินาทีระหว่างที่มีแถว Queued / Processing) · envelope `{ data, page, pageSize, total }` (DL106) |
| GET | `/tracking/exports/:id` | `tracking:export` | ของตัวเองเท่านั้น (ของคนอื่นหรือไม่มีแถว ⇒ 404 `EXPORT_NOT_FOUND` · `:id` ผิดรูปไม่ผ่าน `ParseBigIntPipe` ⇒ 400 `VALIDATION_FAILED` 'รหัสอ้างอิงไม่ถูกต้อง' · `ParseBigIntPipe` รับเลข 1–19 หลักไม่เกิน bigint สูงสุด และยังรับเลขขึ้นต้นด้วย 0 / "0" ตามเดิม) · ไม่ audit (หน้าเว็บไม่ poll route นี้ — poll รายการ `GET /tracking/exports` แทน) · view `{ id, status, progress, fromDate, toDate, deviceCount, rowCount, fileName, fileSizeBytes, expiresAt, errorMessage, requestedAt }` (`rowCount` / `fileSizeBytes` เป็น string · ที่เหลือ `null` ได้) |
| POST | `/tracking/exports/:id/download-ticket` | `tracking:export` | audit `DOWNLOAD_GPS_EXPORT` / `GpsExports` · `:id` ผิดรูป ⇒ 400 `VALIDATION_FAILED` (`ParseBigIntPipe` เหมือน `GET /:id`) · เฉพาะแถว Ready ไม่หมดอายุ · ticket อายุ 60 วินาที ผูก export + user และ**ชนิด** `gps-export` · ตอบ `{ url, fileName }` · แถว Ready ที่ไฟล์หาย ⇒ ตั้ง Expired แล้ว 404 `EXPORT_EXPIRED` (DL106) |
| GET | `/tracking/exports/download?ticket=` | Public (ticket) | rate limit `gps-download` ต่อ IP (env `GPS_DOWNLOAD_RATE_LIMIT_PER_MIN`, ค่าเริ่มต้น 60) · ตอนเปิดตรวจซ้ำว่าผู้ใช้ยัง active และ role ยังมี `tracking:export` · stream `.xlsx` (`application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`) แบบ attachment รองรับ Range · `Cache-Control: no-store` · ticket ผิด / หมดอายุ / คนละชนิด ⇒ 404 `EXPORT_NOT_FOUND` · route นี้ประกาศก่อน `:id` (DL106) |

Session อ่านอย่างเดียว — ผูกกับใบงานโดย matching อัตโนมัติเท่านั้น · ไม่มี endpoint รายการ session (ไม่มีหน้า Tracking sessions — DL53) · session ของใบงานดูผ่าน `/work-orders/:id/sessions` · session ที่ยังไม่มีใบงาน (`AwaitingMatch` / `NoTeam`) รอข้อมูล Booking — วิดีโอของ session เหล่านี้ดูได้ที่หน้า วิดีโอย้อนหลัง รายกล้อง (DL59) · ไม่มี attach / classify ด้วยมือ (DL33)

### Work Orders

| Method | Path | Permission | หมายเหตุ |
|---|---|---|---|
| GET | `/work-orders` | `work-orders:read` | ตารางของหน้า ใบงาน · filter `status`, `teamId`, `needsReview`, `from`, `to`, `q` (เลข WO / เลข Booking / เลข DO / เลข SH / ชื่อทีม — DL46) · แต่ละแถวมี `workWindow` + `booking.siteName` + `cameras[]` (กล้องจาก sessions + `DeviceRefs` พร้อม `platformState` จาก cache สถานะกล้อง DL45 — ใช้แสดงปุ่ม ดูสด) · ปุ่ม ดูย้อนหลัง มีเมื่อ `workWindow` ไม่เป็น null (DL59) |
| GET | `/work-orders/by-booking/:externalJobId` | `work-orders:read` | deep link จาก Booking app (Part 7 §7.9 — ผู้ใช้ web เท่านั้น) → `{ id }` · ไม่พบ / นอก scope = 404 |
| GET | `/work-orders/:id` | `work-orders:read` | detail + booking + team + summary |
| GET | `/work-orders/:id/sessions` | `work-orders:read` | ใช้เลือกกล้อง + ช่วงเวลาใน dialog ดูวิดีโอ (หน้า ใบงาน / รายละเอียดใบงาน — DL36, DL59) |
| GET | `/work-orders/:id/events` | `work-orders:read` | timeline |
| GET | `/work-orders/:id/match-attempts` | `work-orders:read` | |
| PATCH | `/work-orders/:id` | `work-orders:edit-note` | `{ note }` + `If-Match` (แก้ได้แค่หมายเหตุ) |

ใบงานสร้างและอัปเดตจากข้อมูลที่ Smart Booking POST เข้ามาเท่านั้น (ผ่าน inbox processor · 1:1 กับ `BookingJobs` · DL46) — ไม่มี endpoint link / unlink / void / review queue (DL33) · `needsReview` + `reviewReasons` เป็นป้ายข้อมูลเท่านั้น

### Booking & Integration

| Method | Path | Permission | หมายเหตุ |
|---|---|---|---|
| POST | `/integration/booking/jobs` | Booking (HMAC) — `@Public()` + `BookingInboundAuthGuard` (ไม่ใช้ JWT / user permission) | **รับใบงานที่ Smart Booking POST เข้ามา** (DL46) · upsert ทั้ง snapshot ผ่าน `IntegrationInbox` (`Channel = 1 Push`) · 202 accepted / 200 duplicate · rate-limit group `booking-inbound` (600 req/min) · body ≤ 256 KB · `@Audit` ลง `IntegrationCallLogs` (`Direction = 2 Inbound`) · contract ดู §5.3 |
| POST | `/booking-jobs/:id/refresh` | `booking:refresh` | `fetchJob` สดจาก read API (timeout 5s · 503 `BOOKING_UNAVAILABLE` ถ้าไม่ได้) · **ใช้ได้เฉพาะเมื่อมี read API** (`BOOKING_PROVIDER_DRIVER ≠ none`) ไม่งั้น 409 `INTEGRATION_READ_API_DISABLED` และไม่อยู่ใน `availableActions` (DL46) |

- ข้อมูล Booking ของใบงาน (รวม `doNo` / `shNo`) มากับ `GET /work-orders/:id` · ไม่มี `GET /booking-jobs` (list / detail) และไม่มีปุ่ม "ดูข้อมูลดิบ" (`raw`) — ไม่มีหน้า `/booking-jobs` และไม่มี permission `integration:view` แล้ว (DL52, DL53)
- **ไม่มีหน้า / endpoint ดูแล integration ในระยะแรก** (ตัด `/integration/status`, `/integration/inbox`, `/integration/call-logs`, `/integration/booking/sync`, `/integration/mapping-issues` พร้อม `integration:view` / `integration:manage` — DL53): สถานะการเชื่อมต่อแจ้งด้วย alert ถึง `SUPER_ADMIN` (10, 11, 12, 17 — §5.6) + แถบ stale จาก Socket.IO `integration:status` · inbox retry อัตโนมัติด้วย retry sweep · แถว `Dead` ประมวลผลใหม่อัตโนมัติ (`re-resolve` / รายวัน) หรือจากปุ่มบนการแจ้งเตือน → `POST /integration/inbox/:id/retry` (`settings:manage` — `SUPER_ADMIN` · DL54) · full reconcile รันตามรอบเองเมื่อมี read API (Part 7 §7.5.4)

read API ของ Smart Booking (`fetchJob` / `fetchWindow`) มีหรือไม่ = **[Assumption]** — ถ้าไม่มี ใบงานที่ POST หายจะกลับมาได้เมื่อ Smart Booking ส่งซ้ำเท่านั้น (Part 7)

### Media ✱

| Method | Path | Permission |
|---|---|---|
| POST | `/streams/live` `{ deviceCode }` | `streaming:view-live` + `@TeamScoped` (อย่างเดียว — ไม่ต้องมี `streaming:live-wall` · หน้า `/live-wall` ฝั่ง client ยังต้องมี `streaming:live-wall` · DL86) · ผู้ใช้ scope `team`: กล้องต้องอยู่ใน scope (`TeamScopeService.canViewDevice`) ไม่งั้น 404 `DEVICE_NOT_FOUND` · media ของ session นั้นตรวจ scope ซ้ำ (cache ต่อ session 15 วินาที) — DL105 |
| POST | `/streams/playback` `{ deviceCode, startAt, endAt, channel: 1 }` (≤ 36 ชม.) | `playback:view` (audit `START_PLAYBACK` · สร้าง `StreamingSessions` `SessionType = 2` + `PlaybackStartAt/EndAt` · ตอบเหมือน `/streams/live` · HLS proxy, lock ต่อผู้ใช้, โควตา `streaming.max-concurrent-per-user` (นับ live + playback) และ idle expiry (`streaming.url-ttl-seconds`) ร่วมกับ live · กล้อง retire เล่นย้อนหลังได้ · DL87) |
| GET | `/streams/:token/playlist.m3u8`, `/streams/:token/segment` | Public (sealed token) |
| POST | `/streams/:token/stop` · GET `/streams/sessions` | `@LoginOnly` + `@TeamScoped` (เจ้าของแถวเท่านั้น — session ของคนอื่น ⇒ 404 · แถวมี `sessionType` · DL87) |
| GET | `/streams/recordings?deviceId&from&to` · `?workOrderId=` | `playback:view` (audit `SEARCH_RECORDINGS` / `Devices`) · `?deviceId&from&to` (เลือกช่วงข้ามวันได้ภายใน 30 วันล่าสุด) = หน้า วิดีโอย้อนหลัง รายกล้อง: ค้น DSS middleware `/api/v1/recording/search` สดทุกครั้ง (`daysBack = min(30, ceil((now − from)/1 วัน) + 1)` แล้วกรองไฟล์ที่ทับ [from, to)) → `{ data: [{ startAt, endAt, durationSeconds, workOrder }], from, to }` · `workOrder` เป็น `null` ทุกแถวจนกว่า P2 จะมี `RecordingSegments` + recording index ที่ติดป้ายใบงาน (รูปแบบ `{ id, workOrderNo }` ของ session กล้องเดียวกันที่ทับช่วงไฟล์และผูกแล้ว — DL59, DL87) · `from` ย้อนได้ถึง 00:00 Bangkok ของวันที่ 29 วันก่อนวันนี้ (DL87) · `?workOrderId=` = dialog ดูวิดีโอของใบงาน: เฉพาะไฟล์ที่ทับ `workWindow` ของกล้องในใบงาน (sessions + `DeviceRefs`) · ใบที่ยังไม่ check-in ⇒ รายการว่าง |
| GET / PATCH | `/streams/role-access` | `roles:manage` |
| GET | `/evidence-exports/policy` | `evidence:export` · ตอบ `{ maxMinutes }` จาก `streaming.download-max-minutes` (DL88) |
| POST | `/evidence-exports` `{ deviceCode, startAt, endAt, channel? }` | `evidence:export` · audit `REQUEST_EVIDENCE_EXPORT` / `EvidenceExports` · rate limit `evidence-export` (ต่อผู้ใช้) · ช่วง ≤ `streaming.download-max-minutes`, ไม่อยู่ในอนาคตเกิน 5 นาที, ไม่เก่ากว่า 30 วัน · กล้อง retire ได้ · ใช้แถวเดิมข้ามผู้ใช้เมื่อ device + channel + start/end ตรงกันพอดีและ Queued / Processing / Ready ไม่หมดอายุ ไม่งั้นสร้างแถว Queued + เข้าคิว `evidence-export` · ตอบ view ของแถว (DL88) |
| GET | `/evidence-exports/:id` | `evidence:export` · ไม่ audit (client poll ทุก 2 วินาที) · `{ id, status, progress, fileName, fileSizeBytes, startAt, endAt, expiresAt, errorMessage }` (`fileName` / `fileSizeBytes` / `expiresAt` / `errorMessage` เป็น `null` ได้) · `mediaSeconds` = ความยาวจริงของไฟล์ (null จนกว่า Ready) · `incomplete` = true เมื่อสั้นกว่าที่ขอเกิน 10 วินาทีหรือเกิน 10% แล้วแต่ค่าไหนน้อยกว่า (DL132) |
| POST | `/evidence-exports/:id/download-ticket` `{ fileName }` | `evidence:download` · audit `DOWNLOAD_EVIDENCE_EXPORT` · เฉพาะแถว Ready ไม่หมดอายุ · `fileName` ตรงกับชื่อบนปุ่ม: `รหัสใบงาน_YYYY-MM-DD.mp4` หรือ `YYYY-MM-DD.mp4` เมื่อไม่มีใบงาน ใช้วันที่เริ่มช่วงวิดีโอที่ดาวน์โหลดตามเวลาไทย · ไม่เกิน 255 ไบต์ UTF-8 และไม่มีอักขระต้องห้ามในชื่อไฟล์ · ticket อายุ 60 วินาที ผูก `exportId` + `userId` + `fileName` ใช้ซ้ำได้ภายใน 60 วินาที · ตอบ `{ url, fileName }` · แถว Ready ที่ไฟล์หายจากดิสก์ ⇒ ตั้งแถวเป็น Expired (UPDATE เฉพาะที่ยัง Ready) แล้วตอบ 404 `EXPORT_EXPIRED` เพื่อไม่ให้ช่วงเดิมถูกบล็อกด้วยแถวเสีย |
| GET | `/evidence-exports/download?ticket=` | Public (ticket) · rate limit `evidence-download` (ต่อ IP) · ตอนเปิดไฟล์ตรวจผู้ใช้ยัง active + มี `evidence:download` · stream `video/mp4` แบบ attachment รองรับ Range · ชื่อ attachment ใช้ `fileName` ที่ผูกใน ticket และรองรับภาษาไทยผ่าน `filename*` · ticket ผิด / หมดอายุ ⇒ 404 `EXPORT_NOT_FOUND` · ไฟล์หาย ⇒ 404 (แถวถูกตั้ง Expired) · ข้อผิดพลาดตอบเป็น JSON มาตรฐาน (มี `correlationId`) ไม่ใช่ header ของไฟล์ (DL88) |
| POST | `/talk/sessions` `{ streamSessionToken }` · WS `/api/talk/ws?ticket=` | `streaming:talk` (audit `START_TALK`) · ตอบ `{ talkSessionId, wsUrl, uplinkSampleRate, downlinkSampleRate, frameMs, maxSeconds }` · ใช้ได้กับทุก live session บน web: ภาพสดหลายจอ และ dialog ดูสดทุกจุด (DL62) |
| POST | `/talk/sessions/:id/stop` | `@LoginOnly` (เจ้าของสายวางสายได้เสมอ แม้ถูกถอน `streaming:talk` แล้ว · audit `STOP_TALK` · สายของคนอื่น ⇒ 404) |

`POST /evidence-exports` ใช้ job เดิมเมื่อ device + channel + start/end ตรงกันพอดีและ job ยัง `Queued` / `Processing` / `Ready` ที่ยังไม่หมดอายุและได้ภาพครบช่วง (`incomplete: false` — DL132) — ไม่งั้นสร้าง job ใหม่ (port `evidence-export-rules.ts` · ใช้จากหน้า `/evidence` เท่านั้น — ยังไม่มีปุ่มดาวน์โหลดใน dialog ของใบงาน — DL36, DL53)

**Alert error codes (DL101)**: 404 `ALERT_NOT_FOUND` (ไม่มี id · id ผิดรูป · หรือเป็นชนิดที่ผู้ใช้มองไม่เห็น — นอก scope = 404) · 409 `ALERT_STATE_CONFLICT` (สถานะเปลี่ยนไปแล้ว เช่น รับทราบซ้ำ / ปิดซ้ำ · `details.status` = สถานะปัจจุบัน) · ข้อความไทย "การแจ้งเตือนนี้ถูกเปลี่ยนสถานะแล้ว"

**Talk error codes (DL86)**: 403 `FORBIDDEN` · 403 `STREAMING_DISABLED` · 403 `DEVICE_STREAM_DISABLED` · 404 `TALK_LIVE_NOT_FOUND` (live session ไม่พบ / จบแล้ว) · 404 `TALK_NOT_FOUND` · 409 `TALK_DEVICE_BUSY` (ข้อความระบุชื่อผู้ใช้ที่กำลังพูด) · 409 `TALK_ALREADY_STARTING` (สายของตัวเองบนกล้องนี้ยังเชื่อมต่ออยู่) · 409 `TALK_USER_BUSY` (กำลังคุยกับกล้องอื่นอยู่) · 502 `TALK_START_FAILED` (ข้อความไทยเท่านั้น ไม่ส่งข้อความของ middleware) · ตรวจซ้ำทุก 15 วินาทีและวางสายเมื่อ: ผู้ใช้ถูกระงับ/ลบ, role ไม่มี `streaming:talk` หรือเป็น `TEAM_LEADER`, กล้องปิดสตรีม/retire/ลบ, `streaming.enabled` = false, หรือ live ที่ผูกอยู่จบแล้ว (close 4006) · อ่าน DB ไม่ได้ = คุยต่อ รอบหน้าตรวจใหม่ · ปิดสายตามเวลา `streaming.talk-max-seconds`

**Evidence export error codes (DL88)**: 400 `INVALID_RANGE` (เกิน `streaming.download-max-minutes` · เวลาสิ้นสุดอยู่ในอนาคตเกิน 5 นาที · เก่ากว่า 30 วัน · end ไม่มากกว่า start) · 403 `STREAMING_DISABLED` · 403 `DEVICE_STREAM_DISABLED` · 403 `FORBIDDEN` (ผู้ใช้ไม่มี `evidence:download` ตอนขอหรือเปิด ticket) · 404 `DEVICE_NOT_FOUND` (กล้องถูกลบ · retire ดาวน์โหลดได้) · 404 `EXPORT_NOT_FOUND` (ไม่พบรายการ / ticket ผิดหรือหมดอายุ) · 404 `EXPORT_NOT_READY` (ขอ ticket ตอนยังไม่ Ready) · 404 `EXPORT_EXPIRED` (ไฟล์หมดอายุแล้ว หรือแถว Ready ที่ไฟล์หาย — ขอใหม่) · 416 `RANGE_NOT_SATISFIABLE` (Range ไม่ถูกต้อง) · 429 จาก rate limit (`evidence-export` ต่อผู้ใช้ · `evidence-download` ต่อ IP) · ข้อความไทยเท่านั้น · `TEAM_LEADER` ไม่มีสิทธิ์ทั้งสอง

**GPS export error codes (DL106)**: 400 `INVALID_RANGE` (`fromDate` > `toDate` · `toDate` เป็นอนาคต · `fromDate` ก่อนวันนี้ลบ 3 เดือนตามปฏิทิน Bangkok · วันที่ผิดรูป · แบบ `startAt` / `endAt`: อ่านเวลาไม่ได้ · สิ้นสุดไม่หลังเริ่ม · สิ้นสุดเป็นอนาคต · เริ่มนอกช่วงเก็บ 3 เดือน · ส่งทั้งสองแบบพร้อมกัน) · 400 `VALIDATION_FAILED` (`deviceIds` ว่าง · เกิน 30 · ซ้ำ · id ไม่ผ่าน `IsCanonicalBigIntId` เช่น "01", "0", เกินค่าสูงสุดของ bigint) · 400 `VALIDATION_FAILED` เดียวกันนี้ใช้กับ `:id` ผิดรูปใน path ด้วย · 403 `FORBIDDEN` (ไม่มี `tracking:export` ตอนขอหรือตอนเปิด ticket) · 404 `DEVICE_NOT_FOUND` (มีกล้องอย่างน้อยหนึ่งตัวไม่พบหรือถูกลบ) · 404 `EXPORT_NOT_FOUND` (ไม่พบแถว / ของคนอื่น / ticket ผิดหรือหมดอายุหรือเป็น ticket ของ MP4) · 404 `EXPORT_NOT_READY` · 404 `EXPORT_EXPIRED` · 409 `GPS_EXPORT_IN_PROGRESS` (ผู้ใช้มีงาน Queued / Processing ค้างอยู่ — ค้างได้ทีละ 1 งานต่อผู้ใช้) · 416 `RANGE_NOT_SATISFIABLE` · 429 จาก rate limit · ข้อความไทยเท่านั้น · ticket ของ MP4 กับ GPS มี `kind` ในข้อมูลที่ seal และตรวจตอนเปิดทั้งสองฝั่ง จึงใช้ข้ามกันไม่ได้ (ticket MP4 ที่ออกก่อน deploy ใช้ไม่ได้หลัง deploy · ผู้ใช้กดดาวน์โหลดใหม่)

**Playback / recordings error codes (DL87)**: 400 `INVALID_RANGE` (ช่วง playback เกิน 36 ชม. · `from` ก่อน 00:00 Bangkok ของวันที่ 29 วันก่อนวันนี้ · อนาคตเกิน 5 นาที) · 403 `STREAMING_DISABLED` · 403 `DEVICE_STREAM_DISABLED` · 404 `DEVICE_NOT_FOUND` (กล้องถูกลบ · retire ยังค้น/เล่นได้) · 404 `RECORDING_NOT_FOUND` (ไม่พบไฟล์บันทึกในช่วงเวลานี้) · 429 `STREAM_QUOTA_EXCEEDED` · 502 `RECORDING_SEARCH_FAILED` · 502 `PLAYBACK_START_FAILED` (ข้อความไทยเท่านั้น ไม่ส่งข้อความของ middleware) · media ของ session `SessionType` 2 ต้องมี `playback:view` อย่างเดียว ส่วน `SessionType` 1 ยังต้องมี `streaming:view-live` · `TEAM_LEADER` ถูกปฏิเสธทั้งสอง endpoint

`TEAM_LEADER` ใช้ได้เฉพาะ `POST /streams/live` (+ `/streams/:token/stop`, `GET /streams/sessions` ของตัวเอง) กับกล้องใน scope `team` — ไม่มี playback / recordings / export / talk / live wall (DL47 · §5.4) · endpoint เหล่านั้นไม่ติด `@TeamScoped` จึงถูก guard ปฏิเสธ 403 `FORBIDDEN` ก่อนถึง service (DL105)

### Notifications, Dashboard, System

| Method | Path | Permission |
|---|---|---|
| GET | `/notifications`, `/notifications/unread-count` · PATCH `/notifications/:id/read` · POST `/notifications/read-all` | `notifications:read` + `@TeamScoped` ✱ — **ทำแล้ว P5 (DL105)**: กล่องข้อความของแอปมือถือ (ตาราง `Notifications`) · เห็นเฉพาะแถวของตัวเอง · รายละเอียด §5.4 · หน้า web แจ้งเตือน `/notifications` ใช้ `/alerts` ด้านล่าง (DL101) |
| POST / GET / DELETE | `/notifications/push-tokens[/:id]` | `notifications:read` + `@TeamScoped` ✱ — **ทำแล้ว P5 (DL105)** · §5.4 |
| GET | `/alerts?status=&page=&pageSize=` | `alerts:view` — **ทำแล้ว (DL101)** · **ไม่ `@Audit`** · `status` 1 New / 2 Acknowledged / 3 Resolved (อื่น ⇒ 400) · เรียง `OccurredAt` ใหม่ → เก่า แล้ว `Id` · เห็นเฉพาะชนิดตามกลุ่มผู้รับ (§5.6: ชนิด Admin เฉพาะ `SUPER_ADMIN` · ชนิด Operator ทุกคนที่มี `alerts:view` · ชนิดที่ไม่รู้จักนับเป็น Admin) · แถว `{ id, alertType, severity, status, title, message, device: { id, code, name } \| null, occurredAt, acknowledgedAt, acknowledgedBy: { name } \| null, resolvedAt, resolvedBy: { name } \| null, resolvedBySystem, availableActions: ('acknowledge' \| 'resolve')[] }` · ผู้กดที่เป็น `SUPER_ADMIN` แสดงชื่อ "ทีมผู้พัฒนาระบบ" ต่อผู้ใช้ role อื่น · `resolvedBySystem` = ระบบปิดเองเมื่อต้นเหตุหายไป |
| GET | `/alerts/counts` | `alerts:view` — **ทำแล้ว (DL101)** · ไม่ `@Audit` · `{ new, acknowledged }` ตามชนิดที่ผู้ใช้เห็น (ระฆังบน header + ตัวเลขบนแท็บ) |
| POST | `/alerts/:id/ack` · `/alerts/:id/resolve` | `alerts:manage` — **ทำแล้ว (DL101)** · audit `ACKNOWLEDGE_ALERT` / `RESOLVE_ALERT` · ตอบแถวเดียวกับ list · ack: New → Acknowledged · resolve: New / Acknowledged → Resolved (DL57) · UPDATE แบบมีเงื่อนไขสถานะ (กดพร้อมกัน ⇒ คนแรกได้ อีกคน 409) · ส่ง `alert:changed` หลังเขียน |
| GET | `/dashboard/overview` | `dashboard:view` — **ทำแล้ว (DL90)** · **ไม่ `@Audit`** (อ่านอย่างเดียว poll ทุก 60 วินาที) · scope `all` · response `{ generatedAt, cameras: { total, online, offline, unknown }, activeSessions: [{ sessionId, deviceId, deviceCode, deviceName, platformState, startedAt }], workOrders: { planned, open, closedToday, cancelledToday }, usage: { days: [{ date, usageSeconds, camerasUsed, sessions }], topCameras: [{ deviceId, deviceCode, deviceName, usageSeconds, sessions }] } }` · กล้องนับเฉพาะที่ไม่ถูกลบและไม่ retire สถานะจาก DSS display-status cache (fail-open: ถ้าเรียก DSS ไม่ได้ ใช้ข้อมูลสถานะที่มีอยู่เดิม · ทุกตัวเป็น unknown เฉพาะเมื่อ Redis / settings / DB ล้มเหลว) · คำขอที่มาภายใน 2 วินาทีหลังเริ่มคำนวณใช้ผลเดียวกัน (ไม่ขึ้นกับผู้ใช้) · เว็บโหลดใหม่หลัง event อย่างน้อย 2 วินาที จึงไม่ได้ตัวเลขก่อน event (DL132) · `usage.days` 7 วัน Asia/Bangkok เรียงเก่า → ใหม่ · `topCameras` มากสุด 5 (`sessions` ต่อกล้องนับ session ที่ต่างกัน ข้ามเที่ยงคืนนับ 1) · ยังไม่มี session รอจับคู่ / match rate / alert (รอ P3b (alert กล้อง + หน้า แจ้งเตือน)) |
| GET | `/audit-logs` | `audit:view` ✱ |
| GET / PATCH | `/settings`, `/settings/:key` | `settings:manage` ✱ |
| GET | `/health`, `/health/db`, `/health/redis`, `/health/integrations` | Public (ข้อมูลน้อย) / internal |
| GET | `/metrics` | internal network only |

---

## 5.3 Request / Response Examples

### GET `/api/work-orders?status=1&teamId=7&page=1&pageSize=20`

```json
{
  "data": [
    {
      "id": "1042",
      "workOrderNo": "WO-202611-00042",
      "title": "ติดตั้งกล้องวงจรปิด อาคาร B",
      "status": 1,
      "needsReview": false,
      "team": { "id": "7", "code": "TEAM-07", "name": "ทีมติดตั้ง 7" },
      "leader": { "id": "315", "name": "สมชาย ใจดี" },
      "booking": { "id": "8801", "externalJobNo": "BK-2611-0193", "doNo": "DO-6911-0042", "shNo": "SH-6911-0107", "plannedStartAt": "2026-11-03T02:00:00.000Z", "plannedEndAt": "2026-11-03T06:00:00.000Z", "siteName": "อาคาร B", "detail": false },
      "workWindow": { "from": "2026-11-03T01:58:40.000Z", "to": null },
      "openedAt": "2026-11-03T01:58:40.000Z",
      "lastActivityAt": null,
      "openSessionCount": 1,
      "cameras": [
        { "deviceId": "31", "deviceCode": "BWC-0031", "platformState": "online", "fromSession": true },
        { "deviceId": "90", "deviceCode": "BWC-0090", "platformState": "offline", "fromSession": false }
      ],
      "rowVersion": 3
    }
  ],
  "page": 1,
  "pageSize": 20,
  "total": 1
}
```

`cameras` = กล้องจาก sessions ของใบงาน (`fromSession: true`) + กล้องใน `DeviceRefs` ที่ยังไม่มี session · `platformState` อ่านจาก cache สถานะกล้อง (DL45) — หน้า ใบงาน แสดงปุ่ม ดูสด เมื่อ `online` และผู้ใช้มี `streaming:view-live` (DL53)

### GET `/api/work-orders/1042`

```json
{
  "id": "1042",
  "workOrderNo": "WO-202611-00042",
  "title": "ติดตั้งกล้องวงจรปิด อาคาร B",
  "status": 1,
  "closeReason": null,
  "booking": {
    "id": "8801",
    "sourceSystem": "BOOKING",
    "externalJobId": "c1f0a9e2",
    "externalJobNo": "BK-2611-0193",
    "doNo": "DO-6911-0042",
    "shNo": "SH-6911-0107",
    "status": 3,
    "rawStatus": "IN_PROGRESS",
    "plannedStartAt": "2026-11-03T02:00:00.000Z",
    "plannedEndAt": "2026-11-03T06:00:00.000Z",
    "checkInAt": "2026-11-03T01:58:40.000Z",
    "checkOutAt": null,
    "deviceRefs": ["BWC-0031", "BWC-0090"],
    "site": { "name": "อาคาร B", "address": "…", "lat": 13.7563, "lng": 100.5018 },
    "lastSyncedAt": "2026-11-03T03:08:00.000Z",
    "detail": true
  },
  "team": { "id": "7", "code": "TEAM-07", "name": "ทีมติดตั้ง 7" },
  "leader": { "id": "315", "name": "สมชาย ใจดี" },
  "workWindow": { "from": "2026-11-03T01:58:40.000Z", "to": null },
  "openedAt": "2026-11-03T01:58:40.000Z",
  "lastActivityAt": null,
  "closedAt": null,
  "needsReview": false,
  "reviewReasons": [],
  "note": null,
  "summary": { "sessionCount": 2, "activeSeconds": 8340, "recordedSeconds": 7210, "devices": ["BWC-0031", "BWC-0090"] },
  "availableActions": [],
  "rowVersion": 4
}
```

**P3a (โค้ดจริง)**: `openedAt` = เวลา check-in (`BookingCheckInAt` — ใบ Planned เป็น null) · `lastActivityAt` เป็น `null` เสมอจนกว่า P2 (session engine) จะเขียน · `availableActions` เป็น `[]` ไปก่อน (ยังไม่มี `editNote` / `exportEvidence` / `refreshBooking` — มาตามเฟสของแต่ละ action) · `booking.isStale` ยังไม่ส่ง (stale = แถบรวม ไม่ใช่ราย job) · `cameras[]` ในตัวอย่างข้างบนคือรูปปลายทาง — P3a ส่งเฉพาะกล้องจาก `DeviceRefs` (`fromSession: false` ทุกตัว · มี `deviceRef`, `deviceId` (null ถ้าไม่ตรงกล้องใด → `platformState: 'unknown'`), `deviceCode`, `name`, `platformStatusFetchedAt`) · `openSessionCount` และ `summary` (sessions) ยังไม่ส่งจนกว่า P2 · มี `closedAt` ในแถว list ด้วย

`booking` มี 2 ระดับ: **แถวใน list ส่งแบบสรุปเสมอ** (`detail: false` — `id`, `externalJobNo`, `doNo`, `shNo`, `plannedStartAt`, `plannedEndAt`, `siteName`) · **`GET /work-orders/:id` ส่งแบบเต็ม** (`detail: true` ตามตัวอย่าง) **เฉพาะผู้ที่มี `booking:read`** — ไม่มี ⇒ ส่งแบบสรุป (`detail: false`) · `GET /work-orders/:id/events` ตอบ `{ "data": [WorkOrderEvent…] }` (เรียงตามเวลา ไม่มี envelope แบ่งหน้า) · audit: `GET /work-orders/:id` บันทึก `VIEW_WORK_ORDER` (`WorkOrders`) · list และ events ไม่บันทึก (เหมือน `GET /devices`)

`availableActions` คำนวณที่ server (pattern จาก `/my-jobs` ของ reference) — client ไม่เดากติกาเอง · **ไม่มีปุ่มปิด/reopen/link/void** เพราะใบงานและสถานะมาจาก Booking เท่านั้น (DL33 · `closedAt` = เวลา check-out) · `refreshBooking` อยู่ในรายการเฉพาะเมื่อมี read API (`BOOKING_PROVIDER_DRIVER ≠ none`) และผู้ใช้มี `booking:refresh` (DL46)

`workWindow` = ช่วงปฏิบัติงานจริงตาม Booking คำนวณที่ server (DL52): `from` = `BookingJobs.BookingCheckInAt` (null ⇒ ยังไม่ check-in ⇒ `workWindow = null`) · `to` = `BookingCheckOutAt` ?? `WorkOrders.ClosedAt` (ยกเลิก / `SafetyTimeout`) ?? `null` (ยังดำเนินการ — client ใช้เวลาปัจจุบัน) · ใช้แสดง "ปฏิบัติงานจริง" ในตารางหน้า ใบงาน และจำกัดไฟล์ / ช่วงเล่นของ dialog ดูวิดีโอของใบงาน (ไฟล์ที่ `segment.startAt < to && segment.endAt > from` · ตัดช่วงให้อยู่ใน `workWindow` — DL59) · check-in ใหม่หลังปิด (reopen) ใช้คู่ check-in / check-out ล่าสุด

`doNo` / `shNo` = เลข DO / SH จาก Smart Booking — มีในข้อมูลใบงาน **[Confirmed]** · ความหมาย (น่าจะเป็น Delivery Order / Shipment) **[Assumption]** · ใช้แสดงและค้นหาเท่านั้น ไม่ใช้จับคู่ session (DL46) · `lastSyncedAt` = เวลาที่ได้รับข้อมูลใบงานนี้ล่าสุด

### POST `/api/integration/booking/jobs` — Smart Booking ส่งใบงานเข้ามา (DL46)

contract ร่าง v1 ที่ **ระบบเรากำหนด** · Smart Booking POST เมื่อสร้างใบงาน **[Confirmed]** · POST ซ้ำทั้งใบทุกครั้งที่เปลี่ยน (check-in, check-out, ยกเลิก, แก้ไข) **[Assumption]** — endpoint เดียวกัน = upsert · field ทุกตัวใน body **[Assumption]** จนกว่าทีม Booking ยืนยัน (ถ้า Smart Booking ใช้ body ของตัวเอง ⇒ เขียน `BookingInboundMapper` `smart-booking` ใน P3c — core เห็นแค่ `BookingJobSnapshot`)

```http
POST /api/integration/booking/jobs HTTP/1.1
Content-Type: application/json
X-Booking-Timestamp: 1794423480
X-Booking-Signature: sha256=5d1f…c09a
X-Correlation-Id: 0f6c2b7e-…
```

(`X-Correlation-Id` optional — ไม่ส่งมา ระบบสร้างให้และคืนใน response)

```json
{
  "eventId": "evt_01HZX…",
  "eventType": "job.created",
  "occurredAt": "2026-11-12T01:58:00+07:00",
  "job": {
    "jobId": "c1f0a9e2",
    "jobNo": "BK-2026-001234",
    "doNo": "DO-6911-0042",
    "shNo": "SH-6911-0107",
    "status": "SCHEDULED",
    "version": 3,
    "updatedAt": "2026-11-12T01:58:00+07:00",
    "title": "ติดตั้งระบบ ลูกค้า A",
    "teamRef": "T-07",
    "leaderRef": "EMP-1182",
    "scheduledDate": "2026-11-12",
    "plannedStartAt": "2026-11-12T08:00:00+07:00",
    "plannedEndAt": "2026-11-12T17:00:00+07:00",
    "checkInAt": null,
    "checkOutAt": null,
    "deviceRefs": ["BWC-0031"],
    "site": { "name": "คลังสินค้า บางนา", "address": "…", "lat": 13.66, "lng": 100.63 }
  }
}
```

- `eventType` = `job.created` · `job.updated` · `job.checked-in` · `job.checked-out` · `job.cancelled` — ใช้เป็นข้อมูลเท่านั้น การประมวลผล upsert snapshot ทั้งใบเสมอ (version guard เดิม) · เวลาเป็น ISO 8601 พร้อม offset
- บังคับ: `job.jobId`, `job.status` และ `job.version` หรือ `job.updatedAt` อย่างน้อยหนึ่งตัว · field ที่ไม่รู้จัก **เก็บไว้ใน raw แล้วข้าม** (ไม่ reject — Smart Booking เพิ่ม field ได้)
- `ExternalEventId` = `eventId` ถ้ามี ไม่งั้น `{jobId}:{version ?? updatedAt}`
- `teamRef` / `leaderRef` = ที่มาของทีมและหัวหน้าทีม — inbox processor สร้าง/อัปเดต `Teams` / `TeamMembers` จากค่านี้ (ไม่มีหน้าจัดการทีม — DL53) **[Assumption — Booking ส่งมากับทุกใบ]** · ไม่มี `departmentRef` (ไม่มีแผนก — DL53)

**Auth** (env `BOOKING_INBOUND_AUTH=hmac|api-key`, default `hmac` · วิธีที่ใช้จริงตกลงกับ Booking **[Assumption]**)

| โหมด | Header | ตรวจ |
|---|---|---|
| `hmac` | `X-Booking-Timestamp` (unix seconds) + `X-Booking-Signature: sha256=<hex>` | HMAC-SHA256(secret, `{timestamp}.{rawBody}`) · เวลาคลาดได้ ±300 s · เทียบแบบ constant-time |
| `api-key` | `X-Api-Key` | เทียบแบบ constant-time |

secret อยู่ใน env `BOOKING_INBOUND_SECRETS` (คั่นด้วย comma ใช้งานพร้อมกันได้ 2 ตัว — หมุน secret โดยไม่ดับ) จาก Kubernetes Secret · `BOOKING_INBOUND_ALLOWED_CIDRS` (optional — IP allowlist, ต้องตั้ง `TRUST_PROXY` ให้ถูก) · ไม่ log secret / signature / body เต็ม (CallLogs เก็บ excerpt ที่ redact แล้ว ≤ 4 KB) · เครือข่าย: `/api/integration/booking/*` ต้องเข้าถึงได้จาก Smart Booking ผ่าน ingress → nginx `web` → `api` (เส้นทางเดิม DL29) และเปิด firewall ขาเข้าจาก egress IP ของ Booking

**ลำดับใน `api`**: ตรวจ auth → validate DTO → `INSERT IntegrationInbox (Source='BOOKING', ExternalEventId, EventType, Payload=raw, Channel=1 Push) ON CONFLICT DO NOTHING` → หลัง commit enqueue BullMQ `booking-inbox` → ตอบ · `api` ไม่ map และไม่แตะ `BookingJobs` / `WorkOrders` — inbox processor ใน worker `integration` ทำ (`BookingInboundMapper` → upsert projection + ใบงาน 1:1 ใน transaction เดียว → `matching.rematch`) · enqueue Redis ไม่ได้หลัง insert ⇒ ยังตอบ 202 (retry sweep เก็บแถว `Pending` ที่เก่ากว่า 1 นาที)

**Response**

`202 Accepted` — เก็บ event ใหม่แล้ว

```json
{ "status": "accepted", "externalJobId": "c1f0a9e2", "correlationId": "0f6c2b7e-…" }
```

`200 OK` — `ExternalEventId` นี้เคยเก็บแล้ว (Smart Booking ต้องถือว่าสำเร็จเหมือน 202)

```json
{ "status": "duplicate", "externalJobId": "c1f0a9e2", "correlationId": "0f6c2b7e-…" }
```

`400 Bad Request`

```json
{
  "statusCode": 400,
  "code": "VALIDATION_FAILED",
  "message": "ข้อมูลใบงานไม่ครบ",
  "details": [{ "field": "job.status", "issue": "required" }],
  "correlationId": "0f6c2b7e-…"
}
```

`401 Unauthorized`

```json
{
  "statusCode": 401,
  "code": "INBOUND_AUTH_FAILED",
  "message": "ตรวจสอบลายเซ็นไม่ผ่าน",
  "correlationId": "0f6c2b7e-…"
}
```

| Status | เมื่อ | Smart Booking ควรทำ |
|---|---|---|
| 202 / 200 | เก็บแล้ว / ซ้ำ | จบ |
| 400 `VALIDATION_FAILED` | ขาด `job.jobId`, `job.status` หรือขาดทั้ง `job.version` และ `job.updatedAt` · วันที่ผิดรูปแบบ · **`plannedEndAt` ก่อน `plannedStartAt`** (ตรงกับ `CK_BookingJobs_Window` — ปฏิเสธตั้งแต่รับ ไม่ปล่อยให้ไป `Dead` ทีหลัง) · **JSON พัง / parse ไม่ได้** | แก้ข้อมูลแล้วส่งใหม่ (ไม่ retry อัตโนมัติ) |
| 401 `INBOUND_AUTH_FAILED` | ลายเซ็น / key / timestamp / IP ไม่ผ่าน | ตรวจ secret / นาฬิกา |
| 413 `PAYLOAD_TOO_LARGE` | body > 256 KB (raw parser เฉพาะ route นี้ — ไม่กระทบ route อื่น) | แก้ฝั่งผู้ส่ง |
| 415 `UNSUPPORTED_MEDIA_TYPE` | `Content-Type` ไม่ใช่ `application/json` | แก้ฝั่งผู้ส่ง |
| 429 | เกิน `booking-inbound` 600 req/min (มี `Retry-After`) | retry ตาม `Retry-After` |
| 503 `SERVICE_UNAVAILABLE` | ฐานข้อมูลของเราไม่พร้อม | retry แบบ exponential backoff |

ทุกกรณีข้างบน (รวม 413, 415 และ JSON พัง) ยังเขียน `IntegrationCallLogs` 1 แถวเสมอ (Part 7 §7.4)

**ขอจาก Smart Booking [Assumption]**: retry เมื่อ timeout / non-2xx แบบ exponential backoff อย่างน้อย 24 ชม. · ส่งตามลำดับต่อใบงานเท่าที่ทำได้ (เรายังกันด้วย version / `updatedAt`) · ส่งใบงานซ้ำตามคำขอได้ (manual resend) ถ้ามี · ทดสอบใน dev ด้วย `booking-simulator` (`npm run booking:simulate -- <scenario>`) ที่ POST payload v1 ที่เซ็นแล้วเข้า endpoint จริง

### GET `/api/work-orders/by-booking/c1f0a9e2` — deep link จาก Booking app (Part 7 §7.9)

Booking app ลิงก์มาที่ `https://{host}/work-orders/by-booking/{externalJobId}` · SPA เรียก endpoint นี้แล้ว redirect ไป `/work-orders/:id`

```json
{ "id": "1042" }
```

ต้อง login + data scope ตามปกติ · ไม่พบใบงานหรือนอก scope = 404 · ใช้กับผู้ใช้ web (`SUPER_ADMIN` / `ADMIN` / `OPERATOR` / `VIEWER`) เท่านั้น — `TEAM_LEADER` ไม่มี web UI (เปิดแล้วเห็นหน้า "ใช้งานผ่านแอปมือถือ" — DL47) · ข้อมูลใบงานเข้ามาทาง `POST /integration/booking/jobs` (DL46)

---

## 5.4 Mobile API (หัวหน้าทีม — live กล้องของตัวเอง + รายละเอียดใบงาน)

ผู้ใช้แอป = **หัวหน้าทีมภาคสนาม role `TEAM_LEADER` เท่านั้น** (requirement ฉบับ 2026-11-12 §4 · DL47 แทน DL4 / DL16) · ขอบเขต = **live กล้องของตัวเอง + รายละเอียดใบงานจาก Smart Booking + สถานะเปิด / ปิดและจุด GPS สดของกล้องตัวเอง (DL107)** · ไม่มี playback, ประวัติเส้นทาง, แผนที่ทุกกล้อง, talk, alert, user management — ทั้งหมดอยู่บน web (requirement §4.3 · GPS history และ talk ยังเป็น Must บน web — DL48) · check-in / check-out ยังทำใน Booking app

> **ทำแล้ว (P5 · DL105)** · contract ฉบับใช้งานของทีม mobile (ตัวอย่าง JSON จาก response จริง, error ที่แอปต้องรับมือ, ลำดับเปิดแอป) อยู่ที่ [`docs/mobile/mobile-api.md`](../mobile/mobile-api.md) — หัวข้อนี้สรุปกติกาฝั่ง server · Swagger tag `auth`, `mobile`, `streams`, `notifications`

- port จาก `docs/MOBILE-API-CONTRACT.md` ของ reference เฉพาะ login/SSO/refresh body-mode, ทะเบียนเครื่อง, push token — **ตัด PIN ฝั่ง server แบบ reference (`/auth/devices/:id/pin`, ธง PIN ใน `UserDevices`) — DL116 ใช้ PIN ที่ server ตรวจแบบใหม่คู่กับ key ของเครื่อง**, my-jobs (approval/delegation), attachments, sites** · `/mobile/jobs` เขียนใหม่ อ่านอย่างเดียว
- **Allowlist (DL105)**: ผู้ใช้ที่ role scope = `team` เรียกได้เฉพาะ route ที่ติด `@TeamScoped()` (หรือ `@Public()`) — `PermissionsGuard` ปฏิเสธ route อื่นทั้งหมด ⇒ 403 `FORBIDDEN` "ไม่มีสิทธิ์ใช้งานส่วนนี้" + audit `ACCESS_DENIED` (`changes.deniedReason = 'team-scope'`) แม้ role มี permission (รวมกรณี `SUPER_ADMIN` grant สิทธิ์เพิ่มให้ `TEAM_LEADER`) · route ที่ติด: `GET /auth/me`, `POST /auth/change-password`, `POST /auth/pin/change` (DL116), `/auth/devices*`, `/mobile/*`, `POST /streams/live`, `POST /streams/:token/stop`, `GET /streams/sessions`, `/notifications*` · `route-guard-coverage.int-test.ts` ตรึงรายการ handler ที่ติด ⇒ เพิ่ม route ให้แอปต้องจงใจแก้เทส
- **PIN (DL61)**: แอปมีหน้า "ใส่รหัส PIN" (ตั้งหลัง login ครั้งแรก, 6 หลัก หรือ biometric) — แอปเก็บและตรวจเอง (Keystore / Keychain) เพื่อปลดล็อก refresh token ที่เก็บไว้ · server ไม่เก็บค่า / ธง PIN และไม่มี endpoint · ลืม PIN / ผิดเกินที่แอปกำหนด ⇒ ล้าง token กลับหน้า login · ปลด PIN แล้ว `/auth/refresh` ได้ 401 ⇒ ล้าง token ไปหน้า login ทันที ไม่วนหน้า PIN
- **Login**: Entra SSO (`/auth/azure`) หรือ username/password (`/auth/login`) — ใช้ได้ทั้งสองแบบ: มีบัญชี Entra ⇒ SSO · ไม่มี ⇒ username/password แบบ reference (lockout ตาม Settings `auth.*`, refresh token แบบ body) **[Confirmed — DL49]** · `SUPER_ADMIN` หรือ `ADMIN` (DL51) สร้างบัญชีในหน้า ผู้ใช้ระบบ และใส่รหัสพนักงาน `bookingEmployeeRef` (ไม่บังคับ · ไม่มีรหัส ⇒ ใบงานที่ Booking ระบุหัวหน้าไม่มาถึงบัญชีนี้ — §5.2 Users) · Entra บนแอปใช้ **app registration เดียวกับเว็บ** (ต้องเพิ่ม redirect URI แบบ Android / iOS ใน Azure)
- **Auth แบบมือถือ (DL105)**: `POST /auth/login` / `/auth/azure` รับ `device { installationId: UUID, platform: 1 Android \| 2 iOS, deviceName?: ≤ 100 }` ⇒ โหมดมือถือ:
  - เฉพาะ role scope `team` (`TEAM_LEADER`) · role อื่น ⇒ 403 `MOBILE_ROLE_NOT_ALLOWED` "แอปนี้สำหรับหัวหน้าทีม ใช้งานบทบาทอื่นผ่านเว็บ" (ตรวจหลังรหัสผ่าน / SSO ผ่าน · audit `LOGIN_FAILED` หรือ `LOGIN_SSO_DENIED` `reason: 'mobile-role'`)
  - upsert `UserDevices (UserId, InstallationId)` (`Platform`, `DeviceName` — ไม่ส่ง = คงเดิม, `IsRevoked = false` ⇒ login ใหม่บนเครื่องที่เคยถูกเพิกถอน = เปิดใช้อีกครั้ง, `LastSeenAt`)
  - access token มี claim `did` = `UserDevices.Id` (คงอยู่ทุกครั้งที่ refresh) · refresh token ผูก `RefreshTokens.UserDeviceId` อายุ `REFRESH_TOKEN_TTL_HOURS_DEVICE` (ค่าเริ่มต้น 720 ชม. = 30 วัน · sliding ตาม rotation) · เว็บยัง `REFRESH_TOKEN_TTL_HOURS` (8 ชม.)
  - ~~ตอบ `{ accessToken, refreshToken, user, device }`~~ **แก้โดย DL116**: ตอบ `{ bindingTicket (sealed, 10 นาที, ผนึก credential stamp = sha256 ของ `PasswordHash` / `PinHash` / `AzureObjectId` ตอนออก ⇒ ผูกสำเร็จหรือรหัสผ่าน / PIN / reset-access เปลี่ยนแล้ว ticket ใช้ไม่ได้), expiresIn: 600, boundDevices: [{ id, deviceName, platform, boundAt }], pinSet }` · token ได้จาก `POST /auth/device-binding` หรือ `POST /auth/pin/login` ในรูป `{ accessToken, refreshToken, user, device: { id, installationId } }` · **ไม่ set cookie**
  - `/auth/refresh`, `/auth/logout`, `/auth/change-password` อ่าน refresh token จาก header `x-refresh-token` หรือ body `refreshToken` ก่อน (ไม่มีทั้งสอง ⇒ cookie เหมือนเว็บ) · refresh แบบนี้ตอบ `{ accessToken, refreshToken, user }` · เครื่องถูกเพิกถอน ⇒ 401 `DEVICE_REVOKED` "เครื่องนี้ถูกเพิกถอนแล้ว กรุณาเข้าสู่ระบบใหม่" · ใช้ token เก่าซ้ำ ⇒ `REFRESH_RACE` (≤ 10 วินาที) / revoke ทั้งหมด (กติกาเดิม)
  - logout ด้วย token ของเครื่อง ⇒ revoke refresh token นั้น + push token ทั้งหมดของเครื่อง (เครื่องที่ผูกแล้วเก็บ push token ไว้ — DL116) + `session:revoked { scope: 'device', userDeviceId, reason }` ไป room `device:{id}` แล้วตัด socket ของเครื่องนั้น (คงแถวเครื่องไว้)
  - ~~หลังเพิกถอน / logout access token ที่ออกไปแล้วยังใช้ REST ได้จนหมดอายุ (15 นาที)~~ **แก้โดย DL127**: `JwtAuthGuard` เช็คทุกคำขอที่ token มี `did` ว่าเครื่องยังใช้งานได้ (`deviceSessionActive`: `UserDevices.Id` = `did`, `UserId` = `sub`, ไม่ revoked, `BoundAt` not null, บัญชี active ไม่ถูกลบ) ไม่ผ่าน ⇒ 401 `DEVICE_REVOKED` ทุก route · handshake socket ใหม่ใช้กฎเดียวกัน · `/auth/refresh` ใช้กฎเดียวกัน (เครื่องที่ไม่ได้ผูกแล้วก็ 401 `DEVICE_REVOKED` และตัด refresh token) · media proxy ปิดภาพสดที่เปิดจากเครื่องนั้น (`StreamingSessions.UserDeviceId`) ที่คำขอ playlist / segment ถัดไป (`EndReason` 4) · logout ของเครื่องที่ผูกอยู่ไม่ถอดการผูก access token จึงยังใช้ได้จนหมดอายุ (15 นาที) · token เว็บ (ไม่มี `did`) ไม่ถูกเช็คเพิ่ม · ระงับ / ลบบัญชี / admin รีเซ็ตรหัสผ่าน ใช้ `cutAllSessions` เดิม (refresh + push token ทุกเครื่อง + `session:revoked` scope `account`)
- **Data scope `team`** (DL47 · ตามโค้ด `TeamScopeService` ใน module `mobile` — อ่านสดทุกคำขอ): ทีม = แถว `TeamMembers` ของผู้ใช้ที่ `Role = 1 Leader`, `ValidTo IS NULL`, `ValidFrom ≤ now()` และทีมไม่ถูกลบ (เปลี่ยนหัวหน้ามีผลทันที DL22 · หัวหน้าถูกย้ายเข้าทีมตอนใบงาน check-in — DL85) · ใบงานใน scope = `WorkOrders.TeamId = ทีมของฉัน` หรือ `WorkOrders.LeaderUserId = ฉัน` · กล้องใน scope = กล้องที่ resolve ได้จาก `BookingJobs.DeviceRefs` ของใบงานใน scope ที่สถานะ `Planned` (6) / `Open` (1) และไม่ถูกลบ · **กล้องที่อยู่ในใบงาน `Open` นอก scope ไม่นับ** แม้อยู่ในใบงาน `Planned` ของเรา (กล้องในใบงาน `Open` ของเรานับเสมอ) · `DeviceAssignments` ยังไม่มี (P3c) · นอก scope = 404 · ไม่มีทีมและไม่มีใบงานที่ `LeaderUserId = ฉัน` ⇒ list ว่าง ไม่ใช่ error
- แอปเรียก endpoint เหล่านี้เท่านั้น (permission ตาม §5.7 คอลัมน์ `TEAM_LEADER` · ทุกตัวติด `@TeamScoped`):

| Method | Path | Permission | Response หลัก |
|---|---|---|---|
| GET | `/mobile/me` | `@LoginOnly` · เฉพาะผู้ใช้ scope `team` (role อื่นรวม `SUPER_ADMIN` ⇒ 403) | `{ user: { id, username, firstName, lastName, employeeRef }, team: { id, code, name } \| null, cameras: [{ deviceId, deviceCode, name, kind, platformState, platformStatusFetchedAt, lastPosition: { lat, lng, speedKph, heading, recordedAt } \| null }] }` — หน้าแรก + ปุ่มลัด "กล้องของฉัน" · `cameras` = กล้องใน scope · `platformState` (`online` / `offline` / `unknown`) + `platformStatusFetchedAt` อ่านจาก `DeviceStatusDisplayService` ตัวเดียวกับ `GET /devices` (DSS device list ผ่าน cache `status.display-cache-seconds` · DSS ล่ม ⇒ `DeviceState` และ `platformStatusFetchedAt = null`) · ไม่มี `devices:read` ⇒ ทั้งสองฟิลด์เป็น `null` และไม่ถาม DSS (DL107) · สถานะเปลี่ยน ⇒ `mobile:camera-status-changed` (§5.5 · DL108) · `lastPosition` = snapshot ใน `DeviceState` (`LastLat` / `LastLng` / `LastSpeedKph` / `LastHeading` / `LastFixAt`, เฉพาะ `LastFixValid = true`) ชื่อฟิลด์เดียวกับจุดของ `gps:batch` · ไม่เคยมีพิกัด หรือไม่มี `tracking:view` ⇒ `null` · ไม่กรองอายุ แอปดูจาก `recordedAt` (DL128) |
| GET | `/mobile/jobs?status=planned\|open\|recent&page&pageSize` | `work-orders:read` · ไม่ audit | ใบงานใน scope (list envelope · `pageSize` ≤ 100): `workOrderId, workOrderNo, status, title, externalJobNo, doNo, shNo, plannedStartAt, plannedEndAt, checkInAt, checkOutAt, site: { name, address } \| null, cameras: [{ deviceId, deviceCode, name }]` · ไม่ส่ง `status` = planned + open (open ก่อน) · `recent` = `Closed` / `Cancelled` ที่ `ClosedAt` ภายใน 7 วัน · เรียง planned ตาม `PlannedStartAt` เก่า → ใหม่ · open ตาม check-in ใหม่ → เก่า · recent ตาม `ClosedAt` ใหม่ → เก่า (แล้ว `Id`) · `cameras` เฉพาะ ref ที่ resolve เป็นกล้องที่ไม่ถูกลบ กล้องละ 1 แถว · role อื่น ⇒ 403 |
| GET | `/mobile/jobs/:id` (= `workOrderId`) | `work-orders:read` · audit `VIEW_WORK_ORDER` / `WorkOrders` · role อื่น ⇒ 403 | `booking` เต็ม (ไม่มี `raw`) เมื่อมี `booking:read` ไม่งั้นแบบสรุป (`detail: false` เหมือนเว็บ) · `team { id, code, name }`, `leader`, กล้อง + `platformState` / `platformStatusFetchedAt` (กติกาเดียวกับ `/mobile/me` · ทุกกล้องของใบงาน — DL107) + `availableActions` (ไม่ดูสถานะกล้อง), `sessions` · นอก scope / ไม่มี / id ผิดรูป ⇒ 404 `NOT_FOUND` "ไม่พบใบงาน" |
| POST | `/mobile/camera-guide/ticket` | `devices:read` · audit `OPEN_CAMERA_GUIDE` / `CameraGuide` | 201 `{ url, expiresIn: 60 }` — `url` = `/api/camera-guide/open?ticket=…` ให้แอปต่อกับ host แล้วเปิดใน WebView ทันที · ขอใหม่ทุกครั้งที่เปิดเมนู (DL135) |
| POST | `/streams/live` `{ deviceCode }` (ตัวเดิม) · `/streams/:token/stop` · GET `/streams/sessions` | `streaming:view-live` / `@LoginOnly` | live HLS ของกล้องใน scope `team` (นอก scope ⇒ 404 `DEVICE_NOT_FOUND`) · media ตรวจ scope ซ้ำทุก ~15 วินาที ⇒ ย้ายหัวหน้า / ใบงานปิดแล้วภาพตัดภายใน ~15 วินาที (`STREAM_NOT_FOUND`) |
| GET / PATCH / DELETE | `/auth/devices[/:id]` | `@LoginOnly` | GET `{ data: [{ id, installationId, platform, deviceName, pushEnabled, isRevoked, boundAt, pinLocked, lastSeenAt, createdAt }] }` · PATCH `{ deviceName?, pushEnabled? }` ⇒ แถวที่แก้ (audit `UPDATE_USER_DEVICE`) · DELETE ⇒ `IsRevoked = true` + revoke refresh / push token ของเครื่อง ⇒ `{ id, revoked: true, revokedSessions, revokedPushTokens }` + `session:revoked` scope `device` แล้วตัด socket ของเครื่อง (audit `REVOKE_USER_DEVICE`) · ไม่ใช่เครื่องของตัวเอง / id ผิดรูป ⇒ 404 `USER_DEVICE_NOT_FOUND` · DELETE ล้างการผูก (key + `BoundAt`) ด้วย (DL116) |
| GET | `/notifications?unreadOnly=&page=&pageSize=` · `/notifications/unread-count` | `notifications:read` · ไม่ audit | กล่องข้อความ (ใหม่ → เก่า · `pageSize` ≤ 100): `{ id, type, title, body, data, readAt, createdAt }` (`type` = `team-job-created`, `data` = `{ workOrderId }` · `security-notice`, `data` = `{ event, deviceId? }` — DL116) · `{ count }` |
| PATCH / POST | `/notifications/:id/read` · `/notifications/read-all` | `notifications:read` · audit `READ_NOTIFICATION` / `READ_ALL_NOTIFICATIONS` | `{ id, readAt }` (อ่านซ้ำคืน `readAt` ครั้งแรก · ของคนอื่น ⇒ 404 `NOTIFICATION_NOT_FOUND`) · `{ updated }` (ตอบ 200) |
| POST / GET / DELETE | `/notifications/push-tokens[/:id]` | `notifications:read` · audit `REGISTER_PUSH_TOKEN` / `REVOKE_PUSH_TOKEN` | POST `{ token (20–512), platform: 1 \| 2, installationId }` — `installationId` ต้องเป็นเครื่องของตัวเองที่ไม่ถูกเพิกถอน (ไม่ใช่ ⇒ 404 `USER_DEVICE_NOT_FOUND`) · `Token` unique ทั้งระบบ ⇒ upsert ย้ายเจ้าของ / เครื่อง + `IsRevoked = false` ⇒ 201 `{ id, platform, userDeviceId, createdAt }` · GET ⇒ token ของตัวเอง (`tokenTail` 12 ตัวท้าย) · DELETE `/:id` (`Id` ของแถว ไม่ใช่ตัว token — token จึงไม่ลง URL / `AuditLogs.RequestPath`) ⇒ 204 (ไม่ใช่ของตัวเอง / ไม่พบ ⇒ 404 `PUSH_TOKEN_NOT_FOUND`) |

`GET /api/mobile/jobs/1042` ตัวอย่าง (เมื่อมี `booking:read` · response จริงจาก dev อยู่ใน `docs/mobile/mobile-api.md` §5.3):

```json
{
  "workOrderId": "1042",
  "workOrderNo": "WO-202611-00042",
  "status": 1,
  "title": "ติดตั้งระบบ ลูกค้า A",
  "booking": {
    "id": "88",
    "sourceSystem": "BOOKING",
    "externalJobId": "c1f0a9e2",
    "externalJobNo": "BK-2026-001234",
    "doNo": "DO-6911-0042",
    "shNo": "SH-6911-0107",
    "status": 3,
    "rawStatus": "IN_PROGRESS",
    "scheduledDate": "2026-11-12",
    "plannedStartAt": "2026-11-12T01:00:00.000Z",
    "plannedEndAt": "2026-11-12T10:00:00.000Z",
    "checkInAt": "2026-11-12T01:05:12.000Z",
    "checkOutAt": null,
    "deviceRefs": ["BWC-0031"],
    "site": { "name": "คลังสินค้า บางนา", "address": "…", "lat": 13.66, "lng": 100.63 },
    "lastSyncedAt": "2026-11-12T01:05:20.000Z",
    "detail": true
  },
  "team": { "id": "7", "code": "TEAM-07", "name": "ทีมติดตั้ง 7" },
  "leader": { "id": "315", "name": "สมชาย ใจดี" },
  "cameras": [
    { "deviceId": "31", "deviceCode": "BWC-0031", "name": "กล้องทีม 7", "kind": 1, "availableActions": ["viewLive"] }
  ],
  "sessions": [
    { "deviceCode": "BWC-0031", "startedAt": "2026-11-12T01:06:40.000Z", "endedAt": null }
  ]
}
```

- `availableActions` อยู่ระดับกล้อง · `viewLive` = กล้องอยู่ใน scope `team` ตอนนี้ + `Devices.StreamingEnabled` + ไม่ retire + ผู้ใช้มี `streaming:view-live` + setting `streaming.enabled` · ไม่แสดงสถานะ online/offline ในแอป (monitoring สถานะกล้องอยู่บน web — requirement §4.3) · กล้อง offline ⇒ `/streams/live` ตอบ error ตามปกติและแอปแสดงข้อความ
- `sessions` = `TrackingSessions` ที่ `WorkOrderId` = ใบงานนี้ (`deviceCode, startedAt, endedAt`) — **ว่างเสมอจนกว่าจะมี matching (P3b)** · ฟิลด์ที่มาจาก Booking (`title`, `externalJobNo`, `doNo`, `shNo`, `site`, เวลาแผน, ก้อน `booking`) ตามสัญญา v1 ของเรา **[Assumption — อาจเปลี่ยนเมื่อได้ spec ของ Smart Booking]**
- **Push (FCM) "ใบงานใหม่ของทีม"** (DL105): inbox processor ได้ใบงานที่ **ถูกสร้าง** (`change = 'created'`) ในสถานะ Planned / Open ⇒ ใน transaction เดียวกัน `TeamJobNotifier.record` เขียน `Notifications` 1 แถวต่อผู้รับ (`ON CONFLICT DO NOTHING` บน `UQ_Notif_TeamJob` กันแจ้งซ้ำเมื่อประมวลผลซ้ำ) · ผู้รับ = หัวหน้า active ของ `WorkOrders.TeamId` ∪ `WorkOrders.LeaderUserId` ที่ role `TEAM_LEADER`, active, ไม่ถูกลบ · บทบาท `TEAM_LEADER` ไม่มีสิทธิ์ `notifications:read` ตอนใบงานเข้ามา ⇒ ไม่มีผู้รับ (ไม่เขียนแถว ไม่ push และไม่ส่งย้อนหลังเมื่อคืนสิทธิ์) · title "ใบงานใหม่ของทีม" · body `{workOrderNo} · {title}` + " · เริ่ม dd/MM/yyyy HH:mm" (Bangkok — เมื่อมีเวลาเริ่มตามแผน · ไม่เอ่ยชื่อ Booking — DL64) · หลัง commit: งาน queue `notification-push` (job id `notification-push-{Id}`) + `notification:new` ไป `user:{id}`
  - ส่งใน worker `integration` (`NotificationPushWorkerModule`: BullMQ concurrency 4 + `PushSweep` ทุก 60 วินาที หยิบแถว Pending ที่เก่ากว่า 1 นาที · claim `FOR UPDATE SKIP LOCKED` ถือ lock ข้ามการเรียก provider ⇒ ไม่ส่งซ้ำ) · token ที่ส่ง = `PushTokens` ไม่ถูก revoke ของเครื่องที่ไม่ถูกเพิกถอน + `PushEnabled` + ยังมี refresh token ที่ใช้ได้ · ไม่มี token ⇒ `Skipped` · ส่งได้ ≥ 1 ⇒ `Sent` · token ที่ FCM บอกว่าใช้ไม่ได้ ⇒ revoke (ไม่เหลือ token ⇒ `Failed`) · ล้มเหลวชั่วคราว ⇒ ลองใหม่ ครบ 5 ครั้ง ⇒ `Failed` · Pending เก่ากว่า 24 ชม. ⇒ `Failed` ไม่ส่ง (ยังอยู่ในกล่อง)
  - payload: `notification { title, body }` · `data { type: 'team-job-created', notificationId, workOrderId, link: 'bodycam://jobs/{workOrderId}' }` (string ทั้งหมด) · `android.priority = high` · `apns-priority = 10` · `PushProvider` (`common/push`) เลือกด้วย `PUSH_PROVIDER_DRIVER` (`mock` ค่าเริ่มต้น — log อย่างเดียว · `fcm` = FCM HTTP v1 ด้วย service account จาก `FCM_SERVICE_ACCOUNT_FILE` / `FCM_SERVICE_ACCOUNT_JSON` / `FCM_PROJECT_ID` + `FCM_CLIENT_EMAIL` + `FCM_PRIVATE_KEY`) · `prod:check` warn เมื่อ production ไม่ใช่ `fcm` และ fail เมื่อ `fcm` แต่อ่าน credential ไม่ได้
  - **ไม่ push alert เข้ามือถือ** (ผู้ใช้ web เห็น alert ที่ระฆังบน web) · `session:revoked` ⇒ logout
- **ผูกเครื่อง + PIN + กู้บัญชีเอง (DL116 · spec `docs/superpowers/specs/2026-12-15-mobile-pin-device-binding-design.md` · module `auth/device-binding`)** — ทุกตัวเป็น `@Public` ยกเว้น `pin/change` (`@LoginOnly` + `@TeamScoped`) · สัญญากับทีมแอปอยู่ใน `docs/mobile/device-binding-pin.md` และ flow การใช้งานใน `docs/mobile/device-binding-flows.md` §2.5–2.7, 3.4, 3.8:
  - `POST /auth/device-binding` `{ bindingTicket, publicKey, recoveryPublicKey, pin, newPassword?, replaceDeviceId?, pushToken? }` · key = ECDSA P-256 SPKI DER base64 · PIN 6 หลัก ห้ามเรียง / ซ้ำทั้งชุด (400 `PIN_TOO_WEAK`) · ticket จากการเปิดใช้งานบังคับ `newPassword` · ผูกครบ 2 เครื่อง ⇒ 409 `DEVICE_LIMIT_REACHED` (`details.devices`) เว้นแต่ส่ง `replaceDeviceId` · ตั้ง PIN ของบัญชี ปลดล็อก PIN ของเครื่อง ⇒ token · audit `BIND_DEVICE` · แจ้งเตือนความปลอดภัย `device-bound` ไปเครื่องอื่น
  - `POST /auth/pin/challenge` `{ deviceId }` ⇒ `{ challenge, expiresIn: 60 }` (ตอบเหมือนกันแม้เครื่องไม่มีจริง) · `POST /auth/pin/login` `{ deviceId, challenge, signature, pin }` ⇒ token · ลายเซ็น / challenge ผิด ⇒ 401 `PIN_CHALLENGE_INVALID` · PIN ผิด ⇒ 401 `PIN_INVALID` (`details.remainingAttempts`) · ครบ 5 ⇒ 423 `DEVICE_PIN_LOCKED` (audit `PIN_LOGIN_FAILED` / `PIN_LOCKED`) · เครื่องเพิกถอน / ไม่ผูก / บัญชีไม่ active ⇒ 401 `DEVICE_REVOKED`
  - `POST /auth/pin/change` `{ currentPin, newPin }` ⇒ 204 (audit `CHANGE_PIN`) · token ที่ไม่มี `did` ⇒ 403 `FORBIDDEN` · `POST /auth/pin/reset` `{ deviceId, employeeCode, phone, challenge, signature (key กู้ PIN), newPin }` ⇒ token (audit `RESET_PIN_SELF`)
  - **DL118** `POST /auth/device-binding/revoke` `{ deviceId, challenge (จาก `pin/challenge` ของ deviceId), signature (key กู้ PIN), targetDeviceId }` ⇒ 204: เครื่องที่ผูกอยู่ยกเลิกเครื่องของบัญชีเดียวกันได้โดยไม่ใช้ token / PIN (ทาง "ไม่ใช่คุณ กดยกเลิก" หลังคนอื่นผูกเครื่องแล้ว PIN ของบัญชีเปลี่ยน) · ทำเหมือน `DELETE /auth/devices/:id` (ยกเลิกการผูก, ตัด refresh / push token, `session:revoked`) · lock สองแถว `UserDevices` ตาม `Id` · challenge ใช้ครั้งเดียว · key ประจำเครื่อง / ลายเซ็นผิด / challenge หมดอายุ ⇒ 401 `PIN_CHALLENGE_INVALID` · เครื่องที่เซ็นถูกยกเลิก / บัญชีไม่ active ⇒ 401 `DEVICE_REVOKED` · เครื่องเป้าหมายไม่ใช่ของบัญชี ⇒ 404 `USER_DEVICE_NOT_FOUND` · audit `REVOKE_DEVICE_SIGNED` (`changes { deviceId, signerDeviceId }`) · rate limit `auth-pin`
  - `POST /auth/password-reset/request` `{ employeeCode, phone, pin, installationId }` ⇒ `{ requestId, expiresIn: 300 }` ส่งรหัสไปทุกเครื่องที่ผูก (ไม่มี ⇒ 409 `NO_BOUND_DEVICE`) · `.../verify` `{ requestId, installationId, code, newPassword }` ⇒ 204 (audit `REQUEST_PASSWORD_RESET` / `RESET_PASSWORD_SELF`)
  - `POST /auth/activation/request` `{ employeeCode, phone, installationId, platform, deviceName?, pushToken }` ⇒ `{ requestId }` (เฉพาะบัญชี `TEAM_LEADER` ที่ยังไม่มีรหัสผ่านและไม่มี Microsoft · audit `REQUEST_ACTIVATION` · `users:activation-requested` ไปหน้า ผู้ใช้ระบบ) · `GET /auth/activation/:id?installationId=` ⇒ `{ status: pending-approval | code-sent | rejected | expired | used }` · `.../verify` `{ requestId, installationId, code }` ⇒ `{ bindingTicket, expiresIn }` (audit `ACTIVATE_ACCOUNT`) · `POST /auth/activation/:id/resend` `{ installationId }` ⇒ 200 `{ requestId }` ใหม่ ภายใน 24 ชม. หลังอนุมัติ (ไม่ต้องอนุมัติซ้ำ · สถานะอื่น ⇒ 409 `ACTIVATION_REQUEST_STATE_CONFLICT`)
  - กติการ่วม: ยืนยันตัวตนด้วย รหัสพนักงาน + เบอร์ เสมอคู่กับความลับ (PIN / ลายเซ็น key กู้ PIN) หรือ admin อนุมัติ · ไม่ตรง ⇒ 400 `SELF_SERVICE_INVALID` "ข้อมูลไม่ถูกต้อง" ทุกกรณี · ผิด 5 ครั้ง ⇒ 423 `SELF_SERVICE_LOCKED` (audit `SELF_SERVICE_FAILED` / `SELF_SERVICE_LOCKED`) จน admin ปลด · รหัส 4 หลัก: argon2 ใน `AuthCodeRequests`, ผิด 5 ครั้งหรือหมดอายุ ⇒ 410 `CODE_EXPIRED`, ผิด ⇒ 400 `CODE_INVALID`, ขอได้ 3 ครั้ง / ชม. ต่อบัญชี (รวมสองวัตถุประสงค์) ⇒ 429 `CODE_RATE_LIMITED`, ไม่ log รหัส (ยกเว้น `PUSH_PROVIDER_DRIVER=mock` นอก production) · `installationId` / `requestId` ไม่ตรง ⇒ 404 `NOT_FOUND` · ticket ผิด / หมดอายุ ⇒ 401 `BINDING_TICKET_INVALID`
  - rate limit ต่อ IP: `auth-binding` (`AUTH_BINDING_RATE_LIMIT_PER_MIN`, 60 / นาที — DL119) ที่ device-binding · `auth-self-service` (`AUTH_SELF_SERVICE_RATE_LIMIT_PER_HOUR`, 10 / ชม.) ที่ pin/reset, password-reset/*, activation request / verify / resend · `auth-pin` (`AUTH_PIN_RATE_LIMIT_PER_MIN`, 30 / นาที) ที่ pin/challenge, pin/login, device-binding/revoke, `GET /auth/activation/:id` (แอป poll)
  - push รหัส: `data { type: 'auth-code', purpose: activation | password-reset, requestId }` ส่งใน worker `integration` (`AuthCodePushService`) ไม่สน `PushEnabled` · แจ้งเตือนความปลอดภัย (`Notifications` type 2 `security-notice`, `event` = `device-bound` / `pin-changed` / `pin-reset` / `password-reset`) เข้ากล่องข้อความ + push ไปเครื่องที่ผูกทุกเครื่องยกเว้นเครื่องที่ทำรายการ + `notification:new`
- **Mobile error codes (DL105)**: 401 `DEVICE_REVOKED` · 403 `MOBILE_ROLE_NOT_ALLOWED` · 403 `FORBIDDEN` (route ไม่ติด `@TeamScoped` · `/mobile/*` ของ role อื่น) · 404 `NOT_FOUND` "ไม่พบใบงาน" (ใบงานนอก scope) · 404 `DEVICE_NOT_FOUND` (live กล้องนอก scope) · 404 `USER_DEVICE_NOT_FOUND` (ไม่ใช้ `DEVICE_NOT_FOUND` เพราะชนกับกล้อง) · 404 `NOTIFICATION_NOT_FOUND` · 404 `PUSH_TOKEN_NOT_FOUND` · 401 `CAMERA_GUIDE_TICKET_INVALID` (เปิด `url` คู่มือกล้องใน WebView — DL135) · 409 `EMPLOYEE_REF_TAKEN` (หน้า ผู้ใช้ระบบ) · DL116: 400 `PIN_TOO_WEAK` / `SELF_SERVICE_INVALID` / `CODE_INVALID` · 401 `BINDING_TICKET_INVALID` / `PIN_INVALID` / `PIN_CHALLENGE_INVALID` · 409 `DEVICE_LIMIT_REACHED` / `NO_BOUND_DEVICE` / `ACTIVATION_REQUEST_STATE_CONFLICT` · 410 `CODE_EXPIRED` · 423 `ACCOUNT_LOCKED_TEMPORARY` (`/auth/change-password` พร้อม `details.retryAfterMinutes`) / `DEVICE_PIN_LOCKED` / `SELF_SERVICE_LOCKED` · 429 `CODE_RATE_LIMITED` · ข้อความไทยทั้งหมด
- แอปมือถือพัฒนาโดยทีมเราเอง (DL49) — endpoint ข้างบนเป็นขอบเขตเริ่มต้น ทีมเพิ่ม / ลดฟังก์ชันได้ โดยเพิ่ม endpoint ใต้ `/api/mobile/*` + permission ของ `TEAM_LEADER` ผ่าน data migration · ทุก endpoint ใหม่ยังต้องมี `@RequirePermission` (หรือ `@LoginOnly`) + `@Audit` (ตามแบบ endpoint เว็บ: list ไม่ audit, detail / เขียน audit) + scope `team` + **`@TeamScoped()`** (ไม่ติด = 403)

---

## 5.5 WebSocket (Socket.IO namespace `/realtime`)

- Auth: `handshake.auth.token` = access token (ตรวจใน `server.use` middleware — port) · หมดอายุ ⇒ client reconnect ด้วย token ใหม่
- Rooms (ตัด company · ไม่มีแผนก — DL53): `org` (ทุกคนที่ login) · `user:{id}` · `tracking` (ผู้ใช้ web ที่มี `tracking:view`) · `alerts` (ผู้ใช้ web ที่มี `alerts:view`) · **`team:{id}`** (DL47 — `TEAM_LEADER` ของทีมนั้น join · gateway คำนวณทีมจาก `TeamMembers` ตอน handshake) · **`device:{id}`** (DL105 — socket ที่ handshake ด้วย access token ที่มี claim `did` · ใช้ตัด socket ของเครื่องเดียว) · `work-orders` (ผู้มี `work-orders:read` ยกเว้น `TEAM_LEADER`) · ไม่มี room `dept:*`
  - Booking ย้ายหัวหน้าทีม (inbox processor) ⇒ หลัง commit socket ของหัวหน้าเดิมออกจาก `team:{id}` และของหัวหน้าใหม่เข้า `team:{id}` (ออกจาก room ทีมเดิมของตัวเองด้วย) ผ่าน `socketsLeave` / `socketsJoin` · ทำไม่ได้ ⇒ log warn (แอป reconnect แล้วได้ room ใหม่) · ผู้ดูแลเปลี่ยนหรือล้างรหัสอ้างอิง Booking ของหัวหน้า ⇒ หลัง commit socket ของบัญชีนั้นออกจาก `team:{id}` ของทีมที่พ้นหัวหน้า (`leaveTeamRooms`) โดยไม่ตัดการเชื่อมต่อ และเข้า room ทีมใหม่ตอนใบงานถัดไป check-in (DL85)
  - **`role:{code}`** (DL132): socket ของเว็บ join room ของบทบาทตัวเอง (`TEAM_LEADER` ไม่ join เพราะ server ตรวจสิทธิ์ของบทบาทใน DB ทุกครั้งก่อนส่ง event ไปแอป: `workorder:changed` = `work-orders:read` · แจ้งใบงานใหม่ = `notifications:read` · `gps:batch` = `tracking:view` · `mobile:camera-status-changed` = `devices:read` — ถอนสิทธิ์แล้ว event หยุดเองโดยไม่ต้องตัด socket ของแอป) · บันทึกสิทธิ์ของบทบาท ⇒ ตัด socket ใน room นั้น · แก้บทบาทของบัญชี ⇒ ตัด socket ของบัญชีนั้น · เว็บขอ session ใหม่แล้วต่อกลับเองภายใน 5 วินาที (สุ่มเวลาเพื่อไม่ให้ต่อพร้อมกัน) จึงได้ room ตามสิทธิ์ปัจจุบัน · gateway ตรวจสิทธิ์ซ้ำหลัง join เผื่อสิทธิ์เปลี่ยนระหว่างต่อ · `TEAM_LEADER` ที่ไม่ได้ต่อจากเครื่องที่ผูกไว้ถูกปฏิเสธ
  - สิทธิ์ของ `tracking` / `alerts` อ่านจาก grants ของ role ใน DB ตอน handshake (ไม่ใช่จาก token) · role `SUPER_ADMIN` join ทั้งสอง room เสมอ (bypass) · `server/src/modules/realtime/realtime-rooms.ts`
- `TEAM_LEADER` join เฉพาะ `org`, `user:{id}`, `team:{id}` (เมื่อเป็นหัวหน้า active) และ `device:{did}` — ไม่ join `tracking` / `alerts` / `work-orders` แม้ role มี `tracking:view` จึงไม่ได้ `session:*` / `alert:new` และไม่ได้ `gps:batch` ของทุกกล้อง (DL47 · `realtime-rooms.ts`) · ได้ `gps:batch` เฉพาะกล้องใน scope ทาง `user:{id}` แทน (DL107 · ตารางข้างล่าง) · เว็บไม่เปิด socket ให้ `TEAM_LEADER` (Part 6 §6.3)
- Worker emit ผ่าน `@socket.io/redis-emitter` (key `socket.io`, namespace `/realtime` ต้องตรงกันทั้งสองฝั่ง — กับดักเดิม)
- **emit หลัง commit เท่านั้น**

| Event | Room | Payload | ใช้ที่ |
|---|---|---|---|
| `gps:batch` ✱ | `tracking` · และ `user:{id}` ของ `TEAM_LEADER` (DL107) | `{ points: [{ deviceId, lat, lng, speedKph, heading, recordedAt, isValidFix: true }] }` — เฉพาะจุด valid · ส่งหลังเขียน `GpsLocations` + `DeviceState` เสร็จ · ฝั่ง `user:{id}`: `TeamGpsPublisher` (module `mobile`) ส่งให้ `TEAM_LEADER` ที่ active, ไม่ถูกลบ และ role มี `tracking:view` (อ่าน grants จาก DB ทุกรอบ) เฉพาะจุดของกล้องใน scope `team` ของคนนั้น (`TeamScopeService.cameraIdsByOwner` — กติกาเดียวกับ `/mobile/me`) · ไม่มีจุดของกล้องเรา ⇒ ไม่ส่ง · ส่งไม่ได้ ⇒ log warn ไม่กระทบการบันทึกพิกัด | แผนที่ (throttle flush 1s ที่ client) · แอปหัวหน้าทีม |
| `session:opened` | `tracking` | `{ sessionId, deviceId, teamId, workOrderId, startedAt }` · **ส่งจริงแล้ว (DL89)** หลัง commit ของ `SessionSweep` · id เป็น string · เวลาเป็น ISO · `teamId` / `workOrderId` เป็น null จนกว่า P3b จะมี matching | dashboard, แผนที่ (halo), หน้า ใบงาน |
| `session:closed` | `tracking` | `{ sessionId, deviceId, workOrderId, endedAt, endReason }` · **ส่งจริงแล้ว (DL89)** · `workOrderId` เป็น null จนกว่า P3b · segment ว่างที่ถูกลบทิ้ง (discard) ก็ยังส่ง โดย `endedAt` = `StartedAt` ของมัน | |
| `workorder:changed` | `tracking` + `team:{teamId}` + `user:{leaderUserId}` ของใบงาน (DL47 · DL105 — emit ครั้งเดียวต่อ room รวม ผู้ที่อยู่หลาย room ได้ครั้งเดียว · หัวหน้าที่ยังไม่มีทีมก็ได้ · สอง room หลังส่งเมื่อบทบาท `TEAM_LEADER` มี `work-orders:read`) | `{ workOrderId, status, needsReview, rowVersion, change: 'created'\|'statusChanged'\|'sessionAttached'\|... }` | หน้า ใบงาน / วิดีโอย้อนหลัง / รายละเอียด (invalidate query) · แอปหัวหน้าทีม (งานของฉัน / รายละเอียดใบงาน) |
| `notification:new` | `user:{id}` ของผู้รับ (DL105) | `{ notificationId, type: 'team-job-created', workOrderId }` หรือ `{ notificationId, type: 'security-notice', event }` (DL116) · ส่งหลัง commit ของ inbox processor ทุกแถวที่สร้าง (แม้ queue `notification-push` ล่ม) · `team-job-created` มีเมื่อบทบาท `TEAM_LEADER` มี `notifications:read` · `security-notice` เป็นเรื่องบัญชีของผู้รับเอง ส่งโดยไม่ดูสิทธิ์นี้ | แอปหัวหน้าทีม: อัปเดตตัวเลขกล่องข้อความโดยไม่ต้องรอ push |
| `workorder:camera-status-changed` | `work-orders` (`work-orders:read`) | ไม่มี payload · worker ตรวจสถานะจาก DSS device list ผ่าน cache ทุก 15 วินาที | รายการและรายละเอียดใบงานอ่านสถานะกล้องใหม่ |
| `tracking:camera-status-changed` | `tracking` (`tracking:view`) | ไม่มี payload · ใช้ผลจากรอบตรวจ DSS เดียวกับหน้าใบงาน | แผนที่ติดตามและแผนที่ในหน้าต่างดูสดอ่าน `GET /tracking/positions` ใหม่ |
| `mobile:camera-status-changed` | `user:{id}` ของ `TEAM_LEADER` (DL108) | ไม่มี payload · รอบตรวจ DSS เดียวกันส่งรายการกล้องที่ `platformState` เปลี่ยน (หรือ `platformStatusFetchedAt` สลับระหว่างมีค่ากับ `null`) ให้ `TeamCameraStatusPublisher` (module `mobile`) ซึ่งส่งให้ `TEAM_LEADER` ที่ active, ไม่ถูกลบ และ role มี `devices:read` เฉพาะคนที่มีกล้องตัวที่เปลี่ยนอยู่ใน scope `team` · ครั้งเดียวต่อคนต่อรอบ · ส่งไม่ได้ ⇒ log warn ไม่กระทบ event ของเว็บ · รอบแรกหลัง worker เริ่มนับทุกกล้องว่าเปลี่ยน | แอปหัวหน้าทีมดึง `/mobile/me` (และ `/mobile/jobs/:id` ที่เปิดอยู่) ใหม่ |
| `users:setup-code-requested` | `user:{id}` ของผู้ใช้ active ที่ role มี `users:manage` + `SUPER_ADMIN` (DL124) | `{ userId, username, displayName }` · หลัง commit ของคำขอที่บันทึก (ไม่ส่งเมื่อขอซ้ำใน 1 ชม.) | ทุกหน้าของเว็บขึ้น toast "มีผู้ใช้ขอรหัสตั้งค่ารหัสผ่าน" พร้อมชื่อ · username ปุ่ม ดูคำขอ ไป `/users` · refetch รายการคำขอ (แผงในหน้าผู้ใช้ กระดิ่ง และแผงในหน้าแจ้งเตือน) + แถวผู้ใช้ (debounce 500 ms) |
| `users:activation-requested` | `user:{id}` ของผู้ใช้ active ที่ role มี `users:manage` + `SUPER_ADMIN` (DL116) | `{ kind: request \| resend, displayName, employeeCode, deviceName }` ของผู้ขอ (DL123) · หลัง commit ของคำขอเปิดใช้งานใหม่ (`request`) และของการกด ส่งรหัสใหม่ (`resend`) | ทุกหน้าของเว็บขึ้น toast พร้อมชื่อ · รหัสพนักงาน · เครื่อง: `request` = "มีคำขอเปิดใช้งานแอปมือถือ" ปุ่ม ดูคำขอ ไป `/users` · `resend` = "หัวหน้าทีมขอรหัสเปิดใช้งานใหม่" ปุ่ม ดูรายการ ไป `/notifications` (ไม่มี `alerts:view` ⇒ `/users`) · refetch รายการคำขอ + แถวผู้ใช้ (debounce 500 ms) |
| `alert:new` ✱ | ตามกลุ่มผู้รับของชนิด (§5.6): Admin ⇒ `user:{id}` ของ `SUPER_ADMIN` ที่ active ทุกคน · Operator ⇒ room `alerts` (DL101) | `{ alertId, alertType, severity, title, message, workOrderId?, deviceId? }` · ตอนนี้มีแค่ alert 13 (Admin) | toast (ปุ่ม "ดู" ไปแท็บ ใหม่) + ระฆัง + หน้า แจ้งเตือน (invalidate) |
| `alert:changed` | ห้องเดียวกับ `alert:new` ของชนิดนั้น | `{ alertId, alertType, status }` (`status` 2 / 3) · ส่งหลังรับทราบ / ปิดเรื่อง และเมื่อระบบปิดเอง (DL101) | ระฆัง + หน้า แจ้งเตือน (invalidate debounce 500 ms) |
| `stream:status` ✱ | `user:{id}` | `{ sessionToken, status, endReason }` | player |
| `integration:status` | `org` (ทุกคน — payload ไม่มีข้อมูลอ่อนไหว) | `{ source: 'BOOKING', isStale, lastReceivedAt }` (DL46) · ไม่มีหน้ารายละเอียด integration (DL53) — ปัญหาการเชื่อมต่อแจ้ง `SUPER_ADMIN` ด้วย alert (§5.6) | banner "Booking data stale" ทุกหน้าที่แสดงข้อมูล Booking |
| `session:revoked` ✱ | `user:{id}` (scope `account`) · `device:{userDeviceId}` (scope `device` — DL105) | `{ scope: 'account', reason, code? }` (ระงับ / ลบบัญชี / admin ตั้งรหัสผ่านใหม่ / ตั้งหรือเปลี่ยนรหัสผ่าน / เปลี่ยนบทบาทจากหัวหน้าทีม (DL132) · `code: 'password-changed'` เฉพาะเปลี่ยนรหัสเองบนเว็บ — DL121 · `code: 'password-setup'` เมื่อตั้งรหัสผ่านด้วยรหัสตั้งค่า (`POST /auth/setup-password`) · ให้ client เลือกข้อความแจ้ง) · `{ scope: 'device', userDeviceId, reason }` (เพิกถอนเครื่อง / logout ของเครื่องนั้น) · ส่งแล้วตัด socket ใน room นั้น | logout ทันที · web client ไม่สนใจ scope `device` |

Client: queue + flush, REST snapshot เมื่อ reconnect (pattern `useLivePositions` / `liveMerge` ของ reference) · `workorder:changed` → `queryClient.invalidateQueries(['work-orders'])` (debounce 800ms)

`workorder:changed` ส่งเข้า room `tracking` เพราะไม่มี room รวมของผู้ใช้ web แล้ว (`org` มี `TEAM_LEADER` ด้วย) — ผู้ใช้ web ทุก role ได้ `tracking:view` ตามค่าเริ่มต้น (§5.7) · role ที่ไม่มี `tracking:view` ได้ข้อมูลใหม่เมื่อ refetch

หน้าใบงานและแผนที่ติดตามดึงสถานะกล้องใหม่เมื่อ Socket.IO เชื่อมต่อกลับมา และตรวจซ้ำทุก 60 วินาทีขณะหน้าเปิดอยู่เพื่อรองรับเหตุการณ์ที่ตกหล่น

---

## 5.6 Alert Types

ตั้งเลขใหม่ (ฐานข้อมูลใหม่ ไม่ต้องสืบทอดเลขที่ retired ของ reference) · เลขเป็น enum append-only — เลขที่เลิกใช้เป็น "สงวน" ห้ามใช้ซ้ำและห้ามเลื่อนเลข

| # | Code | Severity | ผู้รับ | เงื่อนไข |
|---|---|---|---|---|
| 1 | *(สงวน — เลิกใช้ DL33)* | | | เดิม `CAMERA_ACTIVE_UNLINKED` (ใบงานไม่ผูก Booking) |
| 2 | *(สงวน — เลิกใช้ DL33)* | | | เดิม `BOOKING_MATCH_SUGGESTED` (LinkStatus) |
| 3 | *(สงวน — เลิกใช้ DL33)* | | | เดิม `BOOKING_MATCH_AMBIGUOUS` (LinkStatus) |
| 4 | `CAMERA_ACTIVE_NO_TEAM` | Warning | Admin + Operator | กล้องเปิดใช้แต่ Booking ยังไม่ผูกกล้องนี้กับทีม/งาน (session `NoTeam` — ไม่สร้างใบงาน รอ Booking) |
| 5 | *(สงวน — เลิกใช้ DL58)* | | | เดิม `DEVICE_OFFLINE_DURING_JOB` (กล้อง offline ระหว่างใบงาน — หัวหน้าทีมอาจปิดกล้องประหยัดแบต) |
| 6 | *(สงวน — เลิกใช้ DL58)* | | | เดิม `WORK_ORDER_AUTO_CLOSED` (ปิดด้วย SafetyTimeout — ยังปิดเหมือนเดิม แค่ไม่มี alert) |
| 7 | *(สงวน — เลิกใช้ DL58)* | | | เดิม `WORK_ORDER_CANCELLED_WITH_EVIDENCE` (Booking ยกเลิกแต่มี recording — เหลือ badge `NeedsReview`) |
| 8 | *(สงวน — เลิกใช้ DL58)* | | | เดิม `BOOKING_JOB_CHANGED_AFTER_CLOSE` (เหลือ badge `NeedsReview`) |
| 9 | `RECORDING_OUTSIDE_WORK` | Warning | Operator | session ที่ไม่มี WO (`AwaitingMatch` / `NoTeam`) มี recording ≥ 30 นาที (DL58) |
| 10 | `BOOKING_SYNC_STALE` | Warning / Critical | Admin | inbox backlog: แถว `IntegrationInbox` ที่ยัง `Pending` / `Failed` ที่เก่าที่สุดเก่ากว่า `booking.stale-after-minutes` (15) / > 60 นาที (ความหมายใหม่ — DL46 · code เดิม) |
| 11 | `INTEGRATION_DEAD_LETTER` | Warning | Admin | inbox `Dead` · การแจ้งเตือนมีปุ่ม "ประมวลผลใหม่" (`POST /integration/inbox/:id/retry`) · ประมวลผลผ่านแล้ว resolve เอง (DL54) |
| 12 | `BOOKING_MAPPING_ISSUES` | Info | Admin | รายวัน — สรุป ref ที่ map ไม่ได้ (leader / กล้อง / สถานะ) ใน `Data` ของ alert (ไม่มีหน้า integration — DL53) |
| 13 | `DEVICE_VENDOR_MISSING` | Warning | Admin | job `DeviceSync` (worker — DL53) ไม่พบเครื่องใน DSS device list ที่ครบทั้งรายการ (`VendorMissingSince`) · `DedupeKey` `13:device:{deviceId}` · กล้องกลับมาใน list ⇒ resolve เอง (`Status` 3) · เขียนได้ตั้งแต่ P1 (DL66) |
| 14 | *(สงวน — เลิกใช้ DL58)* | | | เดิม `WORK_ORDER_NO_CHECKOUT` (ไม่มี check-out เกิน 36 ชม. — เหลือ badge `NeedsReview` NoCheckout) |
| 15 | *(สงวน — เลิกใช้ DL33)* | | | เดิม `WORK_ORDER_AUTO_VOIDED` (auto-void ใบที่ไม่มี recording) |
| 16 | *(สงวน — เลิกใช้ DL33)* | | | เดิม `REVIEW_QUEUE_OVERDUE` (SLA คิวตรวจสอบ) |
| 17 | `BOOKING_INBOUND_SILENT` | Warning | Admin | ไม่ได้รับ POST จาก Smart Booking (ที่ผ่าน auth) นาน `booking.inbound-silence-alert-hours` (24 ชม. · 0 = ปิด) — อาจเป็นปัญหาฝั่งผู้ส่งที่เรามองไม่เห็น (DL46) |

ผู้รับ **Operator** = ผู้ใช้ web ที่มี `alerts:view` (room `alerts` — ทุก role web เห็นทั้งบริษัท ไม่มีแผนก DL53) · ผู้รับ **Admin** = role `SUPER_ADMIN` เท่านั้น (`user:{id}`) — `ADMIN` ไม่ได้รับ alert ระบบ / การเชื่อมต่อ (DL51) · ไม่มีหน้า integration แล้ว alert 10 / 11 / 12 / 17 จึงเป็นช่องทางเดียวที่ `SUPER_ADMIN` รู้ปัญหาการเชื่อมต่อ Booking (DL53)

alert ส่งให้ผู้ใช้ web เท่านั้น (กระดิ่ง + toast) — ไม่ push เข้าแอปหัวหน้าทีม (DL47)

ทุก alert มี `DedupeKey` รูปแบบ `{alertType}:{ชนิด}:{id}` (เช่น `13:device:57`) กันซ้ำขณะยัง New/Acknowledged · ไม่มีการ "re-nag"

**ปิดเรื่องด้วยมือ = จบเหตุการณ์นั้น (DL101)**: ผู้ใช้กด "ปิดเรื่อง" (มี dialog ยืนยัน) แล้ว ระบบจะไม่ยก alert ซ้ำตราบที่ต้นเหตุเดิมยังอยู่ — ยก alert ใหม่เฉพาะเมื่อต้นเหตุหายไปแล้วเกิดขึ้นใหม่ (เช่น alert 13 ยกเมื่อไม่มีแถวของกล้องนั้นที่ `OccurredAt` ≥ `VendorMissingSince` ไม่ว่าสถานะใด · กล้องกลับมา ⇒ ระบบปิดเอง (`resolvedBySystem`) · หายอีกรอบ = `VendorMissingSince` ใหม่ ⇒ alert ใหม่) · ตัวเขียน alert ทุกชนิดที่จะเพิ่มใน P3b (4, 9, 10, 11, 12, 17) ต้องทำตามกติกานี้ · กลุ่มผู้รับของแต่ละชนิดอยู่ใน `ALERT_AUDIENCE` (`server/src/modules/alerts/alert-types.ts`) — ใช้ทั้งการส่ง event และการกรองหน้า แจ้งเตือน

---

## 5.7 Permission Catalog

Catalog มี **25 permission** (DL53 แล้วเพิ่ม `tracking:export` — DL106) · ทุก role web ใช้ scope `all`

| Permission | SUPER_ADMIN | ADMIN (DL51) | OPERATOR | VIEWER | TEAM_LEADER (scope `team` · มือถือ) | ใช้ที่ (เมนู / หน้า) |
|---|:-:|:-:|:-:|:-:|:-:|---|
| `dashboard:view` | ✓ | ✓ | ✓ | ✓ | | แดชบอร์ด |
| `tracking:view` | ✓ | ✓ | ✓ | ✓ | ✓ | แผนที่ติดตาม · room `tracking` · `TEAM_LEADER` (DL107 · `0020_team_leader_gps`): ได้ `gps:batch` เฉพาะกล้องใน scope ทาง `user:{id}` ไม่เข้า room `tracking` และ `/tracking/*` ยังไม่ติด `@TeamScoped` (403) |
| `tracking:history` | ✓ | ✓ | ✓ | ✓ | | ประวัติเส้นทาง |
| `tracking:export` | ✓ | ✓ | ✓ | | | ปุ่ม Export Excel ในประวัติเส้นทาง · `/tracking/exports*` (สั่ง ดูสถานะ ดาวน์โหลด ใช้สิทธิ์ตัวเดียว · `ADMIN` / `SUPER_ADMIN` ให้ `VIEWER` ได้ในหน้า roles — ไม่มีด่านกัน · `TEAM_LEADER` ถูกกันด้วย allowlist `@TeamScoped`) — DL106 |
| `work-orders:read` | ✓ | ✓ | ✓ | ✓ | ✓ | ใบงาน · รายละเอียดใบงาน · วิดีโอย้อนหลัง · `/mobile/jobs` |
| `work-orders:edit-note` | ✓ | ✓ | ✓ | | | หมายเหตุใบงาน |
| `booking:read` | ✓ | ✓ | ✓ | ✓ | ✓ | panel Booking ของใบงาน · ก้อน `booking` เต็มใน `/mobile/jobs/:id` (ไม่มี ⇒ แบบสรุป) |
| `booking:refresh` | ✓ | ✓ | ✓ | | | ปุ่ม refresh (เฉพาะมี read API) |
| `devices:read` | ✓ | ✓ | ✓ | ✓ | ✓ | `GET /devices` (กล้องในระบบ, ภาพสดหลายจอ, ประวัติเส้นทาง) · `TEAM_LEADER` ถือไว้ตาม DL47 แต่ `GET /devices` ไม่ติด `@TeamScoped` (403) — กล้องของแอปมาจาก `/mobile/me` (DL105) · ใช้เปิด `platformState` ของกล้องใน `/mobile/me` และ `/mobile/jobs/:id` (ไม่มี ⇒ `null` — DL107) · เปิดคู่มือกล้องทั้งเว็บและแอป (DL135) |
| `org:read` | ✓ | ✓ | ✓ | ✓ | | พนักงาน |
| `org:manage` | ✓ | ✓ | | | | แก้ไขพนักงาน · ปุ่ม Sync รายการกล้อง ในหน้า กล้องในระบบ (`POST /devices/sync` — DL111) และ sync อัตโนมัติเมื่อเปิดหน้า · role scope `all` ที่มีสิทธิ์นี้เห็นกล้องที่หายจาก DSS (ผู้อื่นไม่เห็น — DL114) |
| `users:read` | ✓ | ✓ | | | | ผู้ใช้ระบบ (+ matrix สิทธิ์แบบอ่านอย่างเดียว) |
| `users:manage` | ✓ | ✓ (ไม่เห็นบัญชี `SUPER_ADMIN` — DL55) | | | | จัดการผู้ใช้ · ผู้ใช้จาก Entra |
| `roles:manage` | ✓ | ✕ | | | | แก้ matrix สิทธิ์ · `/streams/role-access` |
| `streaming:view-live` | ✓ | ✓ | ✓ | | ✓ | ปุ่ม ดูสด · `/streams/live` · live ในแอป (`/streams/sessions` กับ `/streams/:token/stop` เป็น `@LoginOnly` — DL87) |
| `streaming:live-wall` | ✓ | ✓ | ✓ | | | เมนู / หน้า ภาพสดหลายจอ (ฝั่ง client เท่านั้น — API ไม่ตรวจ) |
| `streaming:talk` | ✓ | ✓ | ✓ | | | talk ในภาพสดหลายจอ และทุก dialog ดูสดบน web (DL62) |
| `playback:view` | ✓ | ✓ | ✓ | | | ปุ่ม ดูย้อนหลัง ของใบงาน · วิดีโอย้อนหลัง (รายกล้อง) · `/streams/recordings` · `/streams/playback` (DL87) |
| `evidence:export` | ✓ | ✓ | ✓ | | | สร้างไฟล์ MP4 |
| `evidence:download` | ✓ | ✓ | ✓ | | | ดาวน์โหลด MP4 |
| `notifications:read` | ✓ | ✓ | ✓ | ✓ | ✓ | กล่องข้อความ `/notifications*` + push token (ใช้จริงในแอปหัวหน้าทีม · หน้า แจ้งเตือน บนเว็บใช้ `alerts:view` — DL101, DL105) |
| `alerts:view` | ✓ | ✓ | ✓ | ✓ | | แจ้งเตือน · room `alerts` |
| `alerts:manage` | ✓ | ✓ | ✓ | | | รับทราบ / ปิด alert |
| `audit:view` | ✓ | ✕ | | | | ประวัติการใช้งาน |
| `settings:manage` | ✓ | ✕ | | | | ตั้งค่าระบบ |

- ✕ = **permission สงวนของ `SUPER_ADMIN`** (DL51 · เหลือ 3 ตัวตาม DL53): `audit:view`, `settings:manage`, `roles:manage`
- **ตัดตาม DL53** (ยังไม่มีโค้ด — ไม่ต้องสงวน code): `sessions:read`, `teams:read`, `teams:manage`, `devices:manage`, `devices:sync`, `integration:view`, `integration:manage`
- **ไม่มี permission ปิด/reopen ใบงาน** — สถานะใบงานตาม check-in/check-out ของ Booking **[Confirmed — Q1, Q2, Q9]**
- **ไม่มี permission link / void ใบงาน หรือ classify session** — ใบงานมาจาก Booking เท่านั้น และ session ผูกกับใบงานโดย matching อัตโนมัติ (DL33) · OPERATOR = monitor (แผนที่, ภาพสดหลายจอ, dialog ดูสด + talk — DL62), ดูย้อนหลัง/export หลักฐาน, รับทราบ alert · ไม่มีงานจัดการทีม (ทีมมาจาก Booking — DL53)
- **role `TEAM_LEADER` (DL47)** — หัวหน้าทีมภาคสนาม ใช้ **แอปมือถือเท่านั้น** (live กล้องของตัวเอง + รายละเอียดใบงาน + สถานะและจุด GPS สดของกล้องตัวเอง — §5.4 · DL107) · ทุก permission ประเมินด้วย data scope **`team`** · **ไม่มี web UI** — login web แล้วเห็นหน้า "ใช้งานผ่านแอปมือถือ" (ไม่มีเมนู) · check-in/check-out ยังทำใน Booking app · role ใส่ผ่าน data migration · grant ในคอลัมน์ `TEAM_LEADER` ใส่ใน `0018_p5_mobile` 5 ตัว (DL105) + `tracking:view` ใน `0020_team_leader_gps` (DL107) · **ใช้ได้เฉพาะ endpoint ที่ติด `@TeamScoped()`** — permission ที่ถืออยู่ (หรือที่ `SUPER_ADMIN` grant เพิ่มภายหลัง) ไม่เปิด endpoint ของเว็บ (`/work-orders`, `/devices` ฯลฯ ⇒ 403) · ข้อมูลกรองด้วย `TeamScopeService` · รหัสพนักงาน (`bookingEmployeeRef`) ไม่บังคับ แต่ไม่มีแล้วใบงานที่ Booking ระบุหัวหน้าจะไม่มาถึงบัญชีนั้น
- ชื่อ role ไม่เปลี่ยน (DL48): "แอดมินฝ่ายความปลอดภัย" ใน requirement = `ADMIN` (DL55 — `SUPER_ADMIN` เป็นบัญชี super admin ของฝั่ง dev ไม่ใช่บทบาทของลูกค้า) · "ผู้จัดการแผนก/ฝ่าย" = `OPERATOR` (scope `all` — ไม่มีแผนก DL53) · `VIEWER` คงไว้
- **role `ADMIN` (DL51)** — ผู้ดูแลบริษัท (web, scope `all`) = ชุดของ `OPERATOR` + `org:manage` + `users:read` / `users:manage` · **ไม่ bypass** permission · ต่างจาก `SUPER_ADMIN` แค่ audit, settings, แก้ matrix สิทธิ์ และบัญชี `SUPER_ADMIN` (DL53) · ✕ = **permission สงวนของ `SUPER_ADMIN`** (`audit:view`, `settings:manage`, `roles:manage`) — ให้ role ที่ไม่ใช่ `SUPER_ADMIN` ไม่ได้ (`PUT /roles/:id/permissions` ⇒ 400 `PERMISSION_RESERVED_FOR_SUPER_ADMIN` · matrix ล็อกช่องตาม `reservedPermissions` จาก `GET /roles`) · จัดการบัญชีทุก role ยกเว้น `SUPER_ADMIN` — บัญชี `SUPER_ADMIN` ถูกซ่อน (⇒ 404) และกำหนด role `SUPER_ADMIN` ไม่ได้ (⇒ 403 `SUPER_ADMIN_ACCOUNT_PROTECTED` · §5.2 · DL55) · ดู matrix ได้อย่างเดียวผ่าน `users:read`
- `POST /integration/booking/jobs` **ไม่ใช้ permission ของผู้ใช้** — ตรวจด้วย `BookingInboundAuthGuard` (HMAC / api-key ของ Smart Booking) แทน (DL46)
- การผูกกล้องกับทีม/งาน (รวมกล้องสำรอง) **มาจาก Booking เท่านั้น** (`DeviceRefs` ในใบงานที่ Smart Booking POST มา) **[Confirmed — Q4, Q20]** — ไม่มี permission ผูกกล้องในระบบนี้
- `audit:view` = `SUPER_ADMIN` เท่านั้น **[Confirmed — Q19 · ยืนยันอีกครั้งโดย DL51: `ADMIN` ดู log ไม่ได้]**
- SUPER_ADMIN bypass permission/scope (กติกาเดิม) แต่ยังผ่าน audit · role อื่นทุกตัว (รวม `ADMIN`) ใช้ permission ตามตาราง
- Permission/role ใหม่ใส่ผ่าน **data migration** เท่านั้น (ไม่พึ่ง seed)
- Toggle สิทธิ์สตรีมต่อ role ผ่าน `/streams/role-access` (port `RoleStreamAccessPanel`)
