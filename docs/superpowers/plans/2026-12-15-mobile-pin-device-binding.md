# แอปหัวหน้าทีม: ผูกเครื่อง + PIN และกู้บัญชีเอง Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** หัวหน้าทีมเปิดแอปด้วย PIN 6 หลักบนเครื่องที่ผูกไว้ และกู้รหัสผ่าน / PIN / เปิดใช้งานบัญชีได้เองผ่าน push โดยไม่ต้องมี admin ตอนกลางคืน

**Architecture:** โค้ดใหม่ฝั่ง server อยู่ใน `server/src/modules/auth/device-binding/` (helper แบบ pure + service + controller) · login แบบ device คืน binding ticket แล้ว `POST /auth/device-binding` ออก token · รหัส 4 หลักเก็บใน `AuthCodeRequests` (hash + ค่าที่ผนึกไว้ให้ worker ส่ง) และส่งผ่าน queue `notification-push` เดิม · แจ้งเตือนความปลอดภัยเป็นแถว `Notifications` ชนิดใหม่ · หน้า ผู้ใช้ระบบ ได้ช่องรหัสพนักงาน, badge และปุ่มอนุมัติ / รีเซ็ต

**Tech Stack:** NestJS + drizzle + BullMQ + Vitest (server) · node `crypto` (ECDSA P-256) · React + TanStack Query + zod (client)

**Spec:** `docs/superpowers/specs/2026-12-15-mobile-pin-device-binding-design.md` (DL116 / Q92)

## Global Constraints

- ไม่มี comment ในโค้ด (CLAUDE.md) · log / console ภาษาอังกฤษ · ข้อความถึง client ภาษาไทย · UI ไม่เอ่ยชื่อ Booking (DL64)
- ใช้กับ `TEAM_LEADER` (login ที่ส่ง `device`) เท่านั้น · เว็บและ role อื่นไม่เปลี่ยน ยกเว้นการตั้งรหัสผ่านให้ `TEAM_LEADER`
- PIN = เลข 6 หลักพอดี · ผิด 5 ครั้งล็อกเครื่อง · ผูกได้ 2 เครื่องต่อบัญชี
- รหัส 4 หลัก: กู้รหัสผ่านหมดอายุ 5 นาที · เปิดใช้งานหมดอายุ 30 นาที · คำขอเปิดใช้งานที่ไม่อนุมัติหมดอายุ 24 ชม. · กรอกผิด 5 ครั้งต่อรหัส · ขอได้ 3 ครั้ง / ชม. ต่อบัญชี · ใช้ได้ทีละชุด
- ข้อมูลยืนยันตัวตนผิด 5 ครั้ง ⇒ ล็อกช่องทางกู้บัญชีเองจน admin ปลด · ไม่กระทบ `pin/login` / `login` / `device-binding`
- ข้อมูลไม่ตรงทุกกรณี ⇒ 400 `SELF_SERVICE_INVALID` "ข้อมูลไม่ถูกต้อง"
- error code และ HTTP status ตาม spec §7.9 (`PASSWORD_SELF_SERVICE` แทน `TEAM_LEADER_PASSWORD_SELF_SERVICE`)
- ทุก FK ใหม่มี index นำด้วยคอลัมน์นั้น (`0017_fk_indexes`) · retention ใหม่ต้องผ่าน FK test ของ retention
- ทุก endpoint ใหม่มี Swagger tag (`auth` / `users`) + response DTO แบบ P5 (`auth-response.dto.ts`)
- ไม่ commit (ผู้ใช้ commit เอง) · ขั้น "commit" ของ skill ให้แทนด้วยรัน `npm run lint && npm run typecheck`

## Review Focus

- แอปส่ง challenge เดิมซ้ำ (replay) หรือส่ง challenge ของเครื่องอื่น ⇒ 401 ไม่ออก token (Task 6 int `rejects a replayed challenge` / `rejects a challenge sealed for another device`)
- สองคำขอกู้รหัสผ่านพร้อมกันของบัญชีเดียว ⇒ เหลือรหัสที่ใช้ได้ชุดเดียว ไม่ชน unique แล้ว 500 (Task 7 int `concurrent requests leave one open code`)
- เบอร์ใน `Users.Phone` มีขีด / ช่องว่าง / `+66` ⇒ ยังตรง (Task 2 unit `normalizePhone`)
- push ไม่ถึงเลย (Redis ล่มตอนสร้างรหัส) ⇒ sweep ส่งทีหลังภายในอายุรหัส และไม่ส่งรหัสที่หมดอายุแล้ว (Task 3 int `sweep delivers a pending code and skips an expired one`)
- ผู้ใช้กดยกเลิกเครื่องที่ 2 จาก push "ไม่ใช่ฉัน" ขณะเครื่องนั้นเปิดแอปอยู่ ⇒ socket ถูกตัดและ `pin/login` ครั้งถัดไปได้ 401 (Task 5 int `unbinding a device cuts its socket and pin login`)

---

### Task 1: Schema + migration + retention

**Files:**
- Modify `server/src/db/schema.ts` (`Users`, `UserDevices`, ตารางใหม่ `AuthCodeRequests`)
- Create migration ผ่าน `npm run db:generate` (ชื่อ `mobile_pin_binding`, ไฟล์ถัดจาก `0020`)
- Modify `server/src/modules/retention/retention-rules.ts` (`RetentionCutoffs.authCodeRequests`: 30 วัน) + `retention.service.ts` (ลบตาม `CreatedAt`)
- Test `retention-rules.test.ts`, `retention.int-test.ts`, FK index int test เดิม

**Interfaces:**
- Produces คอลัมน์ตาม spec §6.1 / §6.2 และ `AuthCodeRequests` ตาม §6.3 **เพิ่ม** `CodeSealed text` (null เมื่อส่งเสร็จ / ใช้แล้ว / หมดอายุ), `PushStatus smallint NOT NULL default 1` (ค่าเดียวกับ `PUSH_STATUS`), `PushAttempts smallint NOT NULL default 0`
- index: `UQ_Users_EmployeeCode` (`lower("EmployeeCode")` WHERE `"IsDeleted" = false`), `UX_AuthCode_OpenPerUser`, `IX_AuthCode_Pending`, `IX_AuthCode_DecidedBy`, `IX_AuthCode_User` (`UserId`), `IX_AuthCode_PushPending` (`CreatedAt` WHERE `PushStatus = 1`)
- CHECK: `CK_AuthCode_Purpose` (1, 2) · `CK_AuthCode_Status` (1–6) · `CK_AuthCode_PushStatus` (1–4) · `CK_UserDevices_Keys` (`BoundAt` null ⇔ `PublicKey` null)

- [ ] retention unit: `retentionCutoffs(now).authCodeRequests` = now − 30 วัน
- [ ] retention int: แถว `AuthCodeRequests` อายุ 31 วันถูกลบ อายุ 29 วันอยู่
- [ ] แก้ schema → `npm run db:generate -- --name=mobile_pin_binding` → `npm run db:migrate` → `npm run db:prepare:test`
- [ ] `npm run test:int -- src/modules/retention` และ FK index test ผ่าน

### Task 2: helper แบบ pure

**Files:** Create ใน `server/src/modules/auth/device-binding/`: `phone.ts`, `pin-policy.ts`, `device-signature.ts`, `binding-ticket.ts`, `pin-challenge.ts`, `mobile-access-state.ts`, `auth-code.ts`, `limits.ts` + `*.test.ts` คู่กัน

**Interfaces (Produces):**
- `normalizePhone(raw: string | null): string | null` — เหลือแต่ตัวเลข · ขึ้นต้น `66` แล้วยาว 11 ⇒ `0` + 9 หลักท้าย · ว่าง ⇒ null
- `phonesMatch(stored: string | null, given: string): boolean`
- `isPinFormat(pin: string): boolean` (`/^\d{6}$/`) · `isWeakPin(pin: string): boolean` (เลขเดียวทั้งชุด หรือเรียงขึ้น / ลงต่อเนื่อง 6 ตัว)
- `isDevicePublicKey(spkiBase64: string): boolean` (ECDSA P-256 เท่านั้น) · `verifyDeviceSignature(spkiBase64: string, message: string, derSignatureBase64: string): boolean` (SHA-256, คืน false แทนการโยน error)
- `BINDING_TICKET_TTL_MS = 600_000` · `sealBindingTicket(p: { userId: bigint; installationId: string; platform: number; deviceName: string | null; purpose: 'login' | 'activation' }, key: Buffer, now?: Date): string` · `openBindingTicket(ticket: string, key: Buffer, now?: Date): (typeof p) | null` — ผนึกด้วย `sealUrl` แบบ `download-ticket.ts`, field `k: 'device-binding'`
- `PIN_CHALLENGE_TTL_MS = 60_000` · `sealPinChallenge(deviceId: bigint, key: Buffer, now?: Date): string` · `openPinChallenge(challenge: string, key: Buffer, now?: Date): { deviceId: bigint; nonceHash: string } | null` (nonce 32 byte, `nonceHash` = sha256 hex)
- `mobileAccessState(i: { hasPassword: boolean; hasAzure: boolean; boundDeviceCount: number }): 'pending' | 'active' | 'unbound'`
- `generateAuthCode(): string` (`crypto.randomInt(0, 10000)` เติม 0 ให้ครบ 4 หลัก) · `AUTH_CODE_PURPOSE = { ACTIVATION: 1, PASSWORD_RESET: 2 }` · `AUTH_CODE_STATUS = { PENDING_APPROVAL: 1, CODE_SENT: 2, USED: 3, EXPIRED: 4, REJECTED: 5, SUPERSEDED: 6 }`
- `limits.ts`: `PIN_MAX_FAILURES = 5` · `SELF_SERVICE_MAX_FAILURES = 5` · `MAX_BOUND_DEVICES = 2` · `AUTH_CODE_MAX_ATTEMPTS = 5` · `AUTH_CODE_REQUESTS_PER_HOUR = 3` · `PASSWORD_RESET_CODE_TTL_MS = 300_000` · `ACTIVATION_CODE_TTL_MS = 1_800_000` · `ACTIVATION_REQUEST_TTL_MS = 86_400_000`

- [ ] unit `normalizePhone`: `'081-234-5678'`, `'081 234 5678'`, `'+66812345678'`, `'66812345678'` ⇒ `'0812345678'` · `''` ⇒ null
- [ ] unit `isWeakPin`: `'111111'`, `'123456'`, `'654321'`, `'890123'` ⇒ true · `'258147'` ⇒ false · `isPinFormat('12345')` / `('12345a')` ⇒ false
- [ ] unit signature: key คู่จาก `generateKeyPairSync('ec', { namedCurve: 'P-256' })` เซ็น DER ⇒ true · ข้อความเปลี่ยน 1 ตัว ⇒ false · key RSA ⇒ `isDevicePublicKey` false · base64 เสีย ⇒ false
- [ ] unit tickets: เปิดได้ก่อนหมดอายุ · หลัง TTL ⇒ null · ticket kind อื่น (download ticket) ⇒ null · challenge ของ device 7 คืน `deviceId: 7n`
- [ ] unit `mobileAccessState`: `{false,false,0}` pending · `{true,false,0}` unbound · `{false,true,0}` unbound · `{x,x,1}` active
- [ ] unit `generateAuthCode` 1,000 รอบ: ยาว 4 เป็นตัวเลขทุกครั้ง
- [ ] `npm test -- src/modules/auth/device-binding`

### Task 3: ส่งรหัส 4 หลัก + แจ้งเตือนความปลอดภัยทาง push

**Files:**
- Modify `server/src/common/queue/queue.constants.ts` (`NotificationPushJob = { notificationId: string } | { authCodeRequestId: string }`, `authCodePushJobId(id)` = `auth-code-push-{id}`)
- Create `server/src/modules/notifications/auth-code-push.service.ts` (+ int test) · Modify `notification-push.worker.ts` (แยกตาม key ของ job), `push-sweep.job.ts` (รวมแถว `AuthCodeRequests` ที่ `PushStatus = 1` และ `CodeExpiresAt > now`)
- Modify `notification-types.ts` (`SECURITY_NOTICE: 2`, ชื่อ `'security-notice'`, `NotificationData` เพิ่ม `event?`, `deviceId?`) · `notification-push.service.ts` (targets + `messageOf` ตามชนิด)
- Create `server/src/modules/notifications/security-notifier.ts` (+ test)

**Interfaces:**
- Produces `AuthCodePushService.deliver(requestId: bigint, now?: Date): Promise<PushOutcome>` — `FOR UPDATE SKIP LOCKED` แถวที่ `PushStatus = 1` · หมดอายุ ⇒ `PushStatus = 3`, ล้าง `CodeSealed` · เปิด `CodeSealed` ด้วย `openUrl` · targets: `Purpose = 1` ⇒ `PushToken` ของคำขอ, `Purpose = 2` ⇒ push token ของทุกเครื่องที่ผูกอยู่ของ `UserId` (ไม่สน `PushEnabled` / refresh) · ส่งสำเร็จ ⇒ `PushStatus = 2`, ล้าง `CodeSealed` · ล้มเหลว 5 ครั้ง ⇒ 3
- ข้อความ: title "รหัสยืนยัน" · body "รหัสยืนยัน {code} ใช้ได้ {5|30} นาที อย่าบอกรหัสนี้กับผู้อื่น" · data `{ type: 'auth-code', purpose: 'activation' | 'password-reset', requestId }`
- Produces `SecurityNotifier.record(tx: DrizzleTx, userId: bigint, event: SecurityEvent, actingDeviceId: bigint | null): Promise<bigint>` และ `SecurityNotifier.publish(notificationIds: bigint[]): void` (enqueue + `notification:new` หลัง commit แบบ `TeamJobNotifier`) · `SecurityEvent = 'device-bound' | 'pin-changed' | 'pin-reset' | 'password-reset'`
- ข้อความแจ้งเตือน: "มีการผูกเครื่องใหม่กับบัญชีของคุณ" / "มีการเปลี่ยน PIN" / "มีการตั้ง PIN ใหม่" / "มีการตั้งรหัสผ่านใหม่" + " ถ้าไม่ใช่คุณ กดยกเลิกเครื่องนั้นทันที" · data `{ type: 'security-notice', event, deviceId, link: 'bodycam://security' }`
- targets ของ `SECURITY_NOTICE`: เครื่องที่ผูกอยู่ของบัญชี ยกเว้น `Data.deviceId` ไม่สน `PushEnabled` / refresh · targets ของ `TEAM_JOB_CREATED`: `PushEnabled` และ (ผูกอยู่ หรือมี refresh ที่ยังไม่หมดอายุ)

- [ ] int `delivers an activation code to the request token`: mock provider ได้ token ของคำขอ และ body มีรหัสที่ผนึกไว้ · `CodeSealed` เป็น null หลังส่ง
- [ ] int `delivers a reset code to every bound device ignoring PushEnabled and expired refresh`
- [ ] int `sweep delivers a pending code and skips an expired one`
- [ ] int `security notice skips the acting device`
- [ ] int `team job push reaches a bound device without a live refresh token`
- [ ] int `team job push still skips an unbound device without a live refresh token`
- [ ] implement · `npm run test:int -- src/modules/notifications` · lint + typecheck

### Task 4: ตรวจข้อมูลยืนยันตัวตน + ล็อกช่องทางกู้บัญชีเอง

**Files:** Create `server/src/modules/auth/device-binding/self-service-identity.service.ts` (+ int test)

**Interfaces:**
- Produces `SelfServiceIdentityService.verify(tx: DrizzleTx, input: { employeeCode: string; phone: string }, secret: (user: SelfServiceUser) => Promise<boolean>): Promise<SelfServiceUser>`
  - `SelfServiceUser = { id: bigint; username: string; phone: string | null; pinHash: string | null; passwordHash: string | null; azureObjectId: string | null }`
  - หา `Users` ด้วย `lower(EmployeeCode)` ที่ไม่ถูกลบ, active, role `TEAM_LEADER` แบบ `FOR UPDATE`
  - ไม่พบ ⇒ argon2 verify กับ hash หลอก แล้วโยน `SELF_SERVICE_INVALID`
  - `SelfServiceLockedAt` ไม่ null: เบอร์ตรง ⇒ 423 `SELF_SERVICE_LOCKED` "ติดต่อผู้ดูแลเพื่อปลดล็อก" · ไม่ตรง ⇒ `SELF_SERVICE_INVALID`
  - เบอร์ไม่ตรง หรือ `secret()` false ⇒ `SelfServiceFailedCount + 1` · ครบ 5 ⇒ `SelfServiceLockedAt = now()` และ audit `SELF_SERVICE_LOCKED` · โยน `SELF_SERVICE_INVALID`
  - ผ่าน ⇒ ล้างตัวนับ คืน user
- Modify `server/src/modules/auth/auth.service.ts` `AuthAuditEvent.action` เพิ่ม `'BIND_DEVICE' | 'PIN_LOGIN_FAILED' | 'PIN_LOCKED' | 'CHANGE_PIN' | 'RESET_PIN_SELF' | 'REQUEST_PASSWORD_RESET' | 'RESET_PASSWORD_SELF' | 'REQUEST_ACTIVATION' | 'ACTIVATE_ACCOUNT' | 'SELF_SERVICE_FAILED' | 'SELF_SERVICE_LOCKED'`

- [ ] int `unknown code, wrong phone, wrong secret, non-leader and suspended all answer SELF_SERVICE_INVALID`
- [ ] int `fifth failure locks and the next call with the right phone answers 423`
- [ ] int `success resets the failure counter`
- [ ] lint + typecheck

### Task 5: ผูกเครื่อง (login แบบ device → ticket → `device-binding`)

**Files:**
- Create `server/src/modules/auth/device-binding/device-binding.service.ts`, `device-binding.controller.ts`, `dto/device-binding.dto.ts`, `dto/binding-required.dto.ts` (+ int test `device-binding.int-test.ts`)
- Modify `auth.service.ts` (`login` / `loginWithAzure` ที่มี `device` คืน `BindingRequired`, public `signInBoundDevice`, `logout` ของเครื่องที่ผูก), `auth.controller.ts` (response type), `user-devices.service.ts` (`revoke` ล้าง key + `BoundAt`, `UserDeviceView` เพิ่ม `boundAt`, `pinLocked`), `users.service.ts` `cutAllSessions` (ยกเลิกการผูกทุกเครื่อง), `common/rate-limit/rate-limit-specs.ts` (`auth-self-service` 10 / ชม., `auth-pin` 30 / นาที ต่อ IP, env `AUTH_SELF_SERVICE_RATE_LIMIT_PER_HOUR` / `AUTH_PIN_RATE_LIMIT_PER_MIN`)
- Modify `mobile-auth.int-test.ts` ให้ตรงพฤติกรรมใหม่

**Interfaces:**
- Consumes Task 2 tickets / signature / pin policy / limits · Task 3 `SecurityNotifier` · `UserDevicesService.register`, `TokensService.issueRefreshToken`
- Produces `BindingRequired = { bindingTicket: string; expiresIn: 600; boundDevices: { id: string; deviceName: string | null; platform: number; boundAt: string }[]; pinSet: boolean }`
- Produces `AuthService.signInBoundDevice(userId: bigint, userDeviceId: bigint): Promise<SignedIn>` (user active + `TEAM_LEADER` ไม่งั้น `deviceRevoked()`)
- Produces `DeviceBindingService.bind(dto: DeviceBindingDto): Promise<SignedIn>` — ticket ⇒ ตรวจ key ทั้งสอง (`isDevicePublicKey`), PIN (`isPinFormat` ⇒ 400 `VALIDATION_FAILED`, `isWeakPin` ⇒ 400 `PIN_TOO_WEAK`), `newPassword` บังคับเมื่อ `purpose = 'activation'` และไม่มี `AzureObjectId` (10–200 ตัว) · transaction: `register` → นับเครื่องที่ผูกอยู่อื่น ≥ 2 และไม่มี `replaceDeviceId` ⇒ 409 `DEVICE_LIMIT_REACHED` `details.devices` · `replaceDeviceId` ต้องเป็นเครื่องที่ผูกอยู่ของบัญชีเดียวกัน (ไม่ใช่ ⇒ 404 `USER_DEVICE_NOT_FOUND`) แล้วเพิกถอน · ตั้ง key / `BoundAt` / ล้าง PIN counter / ตั้ง `PinHash`, `PinSetAt` (และ `PasswordHash` ถ้ามี) · บันทึก `pushToken` แบบ `PushTokensService` · `SecurityNotifier.record('device-bound')` · หลัง commit publish + `disconnect` เครื่องที่ถูกแทน · ticket ผิด / หมดอายุ ⇒ 401 `BINDING_TICKET_INVALID`
- `POST /auth/device-binding`: `@Public`, `@RateLimit('auth-self-service')`
- `POST /auth/logout` ของ refresh ที่ `UserDeviceId` ผูกอยู่ ⇒ เพิกถอน refresh อย่างเดียว ไม่แตะ push token

- [ ] int `password login with device returns a binding ticket and no tokens`
- [ ] int `sso login with device returns a binding ticket` (stub verifier แบบ test เดิม)
- [ ] int `binding issues tokens with did and stores both keys`
- [ ] int `third device answers 409 DEVICE_LIMIT_REACHED, then replaceDeviceId revokes the chosen one`
- [ ] int `weak pin answers PIN_TOO_WEAK` · `expired ticket answers BINDING_TICKET_INVALID`
- [ ] int `activation ticket without newPassword answers VALIDATION_FAILED`
- [ ] int `logout of a bound device keeps the binding and push token`
- [ ] int `unbinding a device cuts its socket and pin login` (ใช้ `recordingGateway()`)
- [ ] int `suspending the user unbinds every device`
- [ ] lint + typecheck + `npm run test:int -- src/modules/auth`

### Task 6: เปิดแอปด้วย PIN · เปลี่ยน PIN · ลืม PIN ด้วย recovery key

**Files:** Create `server/src/modules/auth/device-binding/pin-auth.service.ts`, DTO `pin-challenge.dto.ts`, `pin-login.dto.ts`, `pin-change.dto.ts`, `pin-reset.dto.ts` · Modify `device-binding.controller.ts` · int test `pin-auth.int-test.ts` · Modify `src/common/auth/route-guard-coverage.int-test.ts` (`POST /auth/pin/change` อยู่ใน `@TeamScoped` list)

**Interfaces:**
- Consumes Task 2, Task 4 `SelfServiceIdentityService`, Task 5 `signInBoundDevice`, Task 3 `SecurityNotifier`
- `POST /auth/pin/challenge` `{ deviceId }` ⇒ `{ challenge, expiresIn: 60 }` (`@Public`, `auth-pin`) · deviceId ไม่มีจริงก็ตอบรูปแบบเดียวกัน
- `POST /auth/pin/login` `{ deviceId, challenge, signature, pin }` ⇒ `SignedIn` (`@Public`, `auth-pin`) ลำดับตาม spec §7.3 · ลายเซ็นบน string challenge ตรงตัว · กัน replay ด้วย `UPDATE "UserDevices" SET "LastNonce" = $hash WHERE "Id" = $id AND "LastNonce" IS DISTINCT FROM $hash` (ไม่ได้แถว ⇒ 401 `PIN_CHALLENGE_INVALID`) · PIN ผิด ⇒ 401 `PIN_INVALID` `details.remainingAttempts` · ครั้งที่ 5 ⇒ 423 `DEVICE_PIN_LOCKED` + audit `PIN_LOCKED` · ถูก ⇒ ล้างตัวนับ, `LastSeenAt`
- `POST /auth/pin/change` `{ currentPin, newPin }` (`@LoginOnly`, `@TeamScoped`, ต้องมี `did`) · `currentPin` ผิดนับรวม `PinFailedCount` ของเครื่องนั้น · สำเร็จ ⇒ `SecurityNotifier.record('pin-changed')` · 204
- `POST /auth/pin/reset` `{ deviceId, employeeCode, phone, challenge, signature, newPin }` (`@Public`, `auth-self-service`) · ลายเซ็นต้องผ่าน `RecoveryPublicKey` (ส่งเป็น `secret` ของ Task 4 · `PublicKey` ไม่นับ) · เครื่องต้องเป็นของบัญชีนั้นและผูกอยู่ · สำเร็จ ⇒ ตั้ง PIN, ปลดล็อกเครื่อง, `record('pin-reset')`, audit `RESET_PIN_SELF` · คืน `SignedIn`

- [ ] int `pin login issues tokens` · `wrong pin counts down remainingAttempts` · `fifth wrong pin locks and correct pin then answers 423`
- [ ] int `rejects a replayed challenge` · `rejects a challenge sealed for another device` · `rejects a signature from another key`
- [ ] int `rebinding with password unlocks a pin-locked device`
- [ ] int `pin change with wrong current pin counts toward the device lock`
- [ ] int `pin reset accepts the recovery key and rejects the daily key` · `pin reset with wrong phone counts toward the self-service lock`
- [ ] int `route-guard-coverage` ผ่านพร้อม route ใหม่
- [ ] lint + typecheck

### Task 7: ลืมรหัสผ่าน

**Files:** Create `server/src/modules/auth/device-binding/auth-code-requests.service.ts`, `self-service.controller.ts`, DTO `password-reset-request.dto.ts`, `password-reset-verify.dto.ts` · int test `password-reset.int-test.ts`

**Interfaces:**
- Consumes Task 2 `generateAuthCode` / constants · Task 3 enqueue (`authCodePushJobId`) · Task 4 · Task 3 `SecurityNotifier`
- Produces `AuthCodeRequestsService.open(tx: DrizzleTx, i: { userId: bigint; purpose: 1 | 2; installationId: string; platform?: number; deviceName?: string | null; pushToken?: string | null; status: 1 | 2; codeTtlMs?: number; requestTtlMs?: number }): Promise<{ id: bigint }>` — นับคำขอของบัญชีใน 1 ชม. ≥ 3 ⇒ 429 `CODE_RATE_LIMITED` · แถวเปิดเดิมของ (`UserId`, `Purpose`) ⇒ `Superseded` ก่อน insert ในแถวที่ล็อก `Users FOR UPDATE` · `status = 2` ⇒ สร้างรหัส เก็บ `CodeHash` (argon2) + `CodeSealed` (`sealUrl`) + `CodeExpiresAt`
- Produces `AuthCodeRequestsService.issueCode(tx, requestId: bigint, ttlMs: number): Promise<void>` (ใช้ตอน admin อนุมัติ / resend ใน Task 8) · `enqueueAfterCommit(requestId: bigint): void`
- Produces `AuthCodeRequestsService.verify(tx, i: { requestId: bigint; installationId: string; code: string; purpose: 1 | 2 }): Promise<{ userId: bigint; platform: number | null; deviceName: string | null }>` — ไม่พบ / คนละเครื่อง / สถานะไม่ใช่ `CodeSent` ⇒ 400 `CODE_INVALID` · หมดอายุ ⇒ `Expired` + 410 `CODE_EXPIRED` · ผิด ⇒ `CodeAttempts + 1`, ครบ 5 ⇒ `Expired` · ถูก ⇒ `Used`, `UsedAt`, ล้าง `CodeSealed`
- `POST /auth/password-reset/request` `{ employeeCode, phone, pin, installationId }` ⇒ `{ requestId, expiresIn: 300 }` · `secret` = verify `PinHash` · ไม่มีเครื่องที่ผูกอยู่ที่มี push token ⇒ 409 `NO_BOUND_DEVICE` · audit `REQUEST_PASSWORD_RESET`
- `POST /auth/password-reset/verify` `{ requestId, installationId, code, newPassword }` ⇒ 204 · ตั้ง `PasswordHash`, `LastSelfResetAt`, ล้าง `FailedLoginCount` / `LockedUntil` · ไม่ยกเลิกการผูก · `record('password-reset', null)` · audit `RESET_PASSWORD_SELF`
- ทั้งสอง `@Public`, `@RateLimit('auth-self-service')`

- [ ] int `request then verify sets the new password and login works`
- [ ] int `wrong pin answers SELF_SERVICE_INVALID and counts`
- [ ] int `code from another installation answers CODE_INVALID` · `fifth wrong code expires the request` · `code after 5 minutes answers CODE_EXPIRED`
- [ ] int `fourth request within an hour answers CODE_RATE_LIMITED`
- [ ] int `concurrent requests leave one open code` (`Promise.all` 2 คำขอ ⇒ แถว `CodeSent` 1 แถว, อีกแถว `Superseded` หรือ 429)
- [ ] int `no bound device with a push token answers NO_BOUND_DEVICE`
- [ ] int `bindings survive a self reset`
- [ ] lint + typecheck

### Task 8: เปิดใช้งานครั้งแรก + ฝั่ง admin อนุมัติ

**Files:**
- Modify `self-service.controller.ts` (activation endpoints) · DTO `activation-request.dto.ts`, `activation-verify.dto.ts`, `activation-resend.dto.ts`
- Create `server/src/modules/users/activation-requests.controller.ts`, `activation-requests.service.ts`, `activation-request.publisher.ts` · int test `activation.int-test.ts`

**Interfaces:**
- Consumes Task 7 `AuthCodeRequestsService` · Task 4 · Task 2 `mobileAccessState`
- `POST /auth/activation/request` `{ employeeCode, phone, installationId, platform, deviceName, pushToken }` ⇒ `{ requestId }` · `secret` = บัญชีอยู่ในสถานะ `pending` · สร้างแถว `PendingApproval` (`RequestExpiresAt` + 24 ชม.) · หลัง commit `ActivationRequestPublisher.publish()` emit `users:activation-requested` (ไม่มี payload) ไป `user:{id}` ของผู้ใช้ active ที่ role มี `users:manage` (อ่าน grant จาก DB) และ `SUPER_ADMIN` · audit `REQUEST_ACTIVATION`
- `GET /auth/activation/:requestId?installationId=` ⇒ `{ status: 'pending-approval' | 'code-sent' | 'rejected' | 'expired' | 'used' }` · คนละ installation ⇒ 404 `NOT_FOUND`
- `POST /auth/activation/verify` `{ requestId, installationId, code }` ⇒ `{ bindingTicket, expiresIn: 600 }` (`purpose: 'activation'`, platform / deviceName จากคำขอ) · audit `ACTIVATE_ACCOUNT`
- `POST /auth/activation/:requestId/resend` `{ installationId }` ⇒ 204 · ภายใน 24 ชม. หลัง `DecidedAt` และสถานะ `CodeSent` / `Expired` ⇒ ออกรหัสใหม่ (`ACTIVATION_CODE_TTL_MS`) · นับโควตา 3 / ชม.
- admin (`users:manage`): `GET /users/activation-requests` ⇒ `{ data: { id, userId, displayName, employeeCode, phoneMasked, deviceName, platform, createdAt }[] }` (เบอร์แสดง 3 ตัวหน้า + `xxxx` + 3 ตัวท้าย) · `POST /users/activation-requests/:id/approve` (`@Audit('APPROVE_ACTIVATION', 'Users')`) ⇒ `issueCode(ACTIVATION_CODE_TTL_MS)` + enqueue · `POST .../:id/reject` (`@Audit('REJECT_ACTIVATION', 'Users')`) · คำขอที่ไม่ `PendingApproval` / หมดอายุ ⇒ 409 `ACTIVATION_REQUEST_STATE_CONFLICT` · คำขอของบัญชีที่ผู้เรียกมองไม่เห็น (DL55) ⇒ 404
- ทุก `/auth/activation/*` `@Public`, `@RateLimit('auth-self-service')`

- [ ] int `request, approve, verify, bind with newPassword, then pin login works`
- [ ] int `request for an account that already has a password answers SELF_SERVICE_INVALID`
- [ ] int `operator cannot list or approve` (403) · `approving twice answers 409`
- [ ] int `rejected request reports rejected status` · `unapproved request expires after 24 hours`
- [ ] int `resend issues a new code and the old one answers CODE_INVALID`
- [ ] int `admins receive users:activation-requested` (ใช้ `recordingGateway()`)
- [ ] lint + typecheck

### Task 9: ฝั่ง admin ในหน้าผู้ใช้ (server)

**Files:** Modify `server/src/modules/users/dto/create-user.dto.ts`, `update-user.dto.ts`, `users.service.ts`, `users.controller.ts`, mapper ของ `UserRowView`, `common/db/unique-violation` (หรือ `rethrowUnique`) · int test `users.int-test.ts` + `mobile-access.int-test.ts`

**Interfaces:**
- `employeeCode?: string | null` (trim, 1–32) ใน create / update · ซ้ำ ⇒ 409 `EMPLOYEE_CODE_TAKEN` "รหัสพนักงานนี้ถูกใช้แล้ว"
- `password` กับบัญชีที่ role (ใหม่หรือเดิม) เป็น `TEAM_LEADER` ⇒ 400 `PASSWORD_SELF_SERVICE` "ผู้ใช้ต้องตั้งรหัสผ่านเองในแอป ใช้ปุ่มรีเซ็ตการเข้าใช้"
- `UserRowView` เพิ่ม `employeeCode: string | null` และ `mobileAccess: { state: 'pending' | 'active' | 'unbound'; boundDeviceCount: number; lastBoundAt: string | null; lastSelfResetAt: string | null; selfServiceLocked: boolean; pendingActivationRequestId: string | null } | null` (`null` เมื่อไม่ใช่ `TEAM_LEADER`) · list คำนวณด้วย subquery ครั้งเดียว ไม่ N+1
- `POST /users/:id/reset-access` (`@Audit('RESET_MOBILE_ACCESS', 'Users')`) — เฉพาะ `TEAM_LEADER` (อื่น ⇒ 400 `MOBILE_ACCESS_NOT_APPLICABLE`) · ล้าง `PasswordHash`, `PinHash`, `PinSetAt`, ตัวนับ / ล็อกกู้บัญชีเอง · คำขอค้าง ⇒ `Superseded` · `cutAllSessions` (ซึ่งยกเลิกการผูกแล้วจาก Task 5) · คืน `UserRowView`
- `POST /users/:id/unlock-self-service` (`@Audit('UNLOCK_SELF_SERVICE', 'Users')`) · คืน `UserRowView`

- [ ] int `employeeCode is saved, unique case-insensitively, and cleared with null`
- [ ] int `admin setting a password for TEAM_LEADER answers PASSWORD_SELF_SERVICE` · `changing role to TEAM_LEADER with a password answers PASSWORD_SELF_SERVICE`
- [ ] int `mobileAccess reports pending, active after binding, unbound after unbind, locked after five failures`
- [ ] int `reset-access returns the account to pending and pin login fails`
- [ ] int `unlock-self-service clears the lock`
- [ ] lint + typecheck + `npm run ci` ส่วน server

### Task 10: หน้า ผู้ใช้ระบบ (client)

**Files:** Modify `client/src/features/users/users.api.ts`, `userForm.ts`, `components/UserFormDialog.tsx`, `UsersPage.tsx`, i18n `client/src/i18n/locales/{th,en}/users.ts` · Create `client/src/features/users/components/ActivationRequestsPanel.tsx`, `MobileAccessBadge.tsx`, `mobileAccess.ts` (+ tests)

**Interfaces:**
- Consumes Task 8 / 9 endpoint และ shape
- `mobileAccessBadges(view: MobileAccessView | null, now: Date): { tone: 'warning' | 'info' | 'danger'; label: string }[]` ใน `mobileAccess.ts`: "รอเปิดใช้งาน" · "มีคำขอเปิดใช้งาน" · "ผูกเครื่องใหม่เมื่อ {เวลา}" และ "กู้รหัสผ่านเองเมื่อ {เวลา}" (ภายใน 7 วัน) · "การกู้บัญชีเองถูกล็อก"
- ฟอร์ม: ช่อง "รหัสพนักงาน" ทุก role · ซ่อนช่องรหัสผ่านเมื่อ role = `TEAM_LEADER`
- `ActivationRequestsPanel` เหนือตาราง (เฉพาะผู้มี `users:manage` และมีคำขอ): ชื่อ, รหัสพนักงาน, เบอร์ที่ปิดบางส่วน, ชื่อรุ่นเครื่อง, เวลา, ปุ่ม อนุมัติ / ปฏิเสธ (ปฏิเสธมี dialog ยืนยัน) · toast + refetch
- เมนูแถว `TEAM_LEADER`: "รีเซ็ตการเข้าใช้" (dialog: "ล้างรหัสผ่าน PIN และเครื่องที่ผูกทั้งหมด หัวหน้าทีมต้องขอเปิดใช้งานใหม่") · "ปลดล็อกการกู้บัญชีเอง" (เมื่อ `selfServiceLocked`)
- realtime: `users:activation-requested` ⇒ invalidate `['users']` และ `['activation-requests']` debounce 500 ms

- [ ] test `mobileAccessBadges` ทุก state + ตัดที่ 7 วัน
- [ ] test `UserFormDialog hides the password field for TEAM_LEADER and shows employee code`
- [ ] test `ActivationRequestsPanel approves and refetches` · `rejects after confirm` · `hidden without users:manage`
- [ ] test `UsersPage shows reset access only for TEAM_LEADER rows`
- [ ] `npm run lint && npm run typecheck && npm test` ใน `client/`

### Task 11: seed + เอกสาร

**Files:** Modify `server/src/db/dev-seed.ts` (`teamleader1`: `EmployeeCode` `EMP-0002`, `Phone` `0812345678`), `server/.env.example` (env rate limit ใหม่), `docs/mobile/mobile-api.md` + `local-testing.md` (flow ใหม่ทั้งหมด, breaking change ของ login แบบ device, ตัวอย่าง request / response จริง, วิธีสร้าง key P-256 + DER signature, `PUSH_PROVIDER_DRIVER=mock` log รหัส), blueprint Part 4 / 5 / 6 / README, `CLAUDE.md` (สถานะ + migration ใหม่), spec ถ้าชื่อหรือพฤติกรรมเปลี่ยนระหว่าง implement

**Interfaces:** ไม่มี

- [ ] mock push provider log รหัสเฉพาะ `NODE_ENV !== 'production'` (test `mock provider never logs the code in production`)
- [ ] `npm run db:seed` แล้วลอง flow ด้วย curl ตาม `local-testing.md` บนเครื่อง dev
- [ ] Mermaid ที่แก้ใน blueprint parse ได้ (ถ้าแตะ)
- [ ] `npm run ci` (server) + `npm run build` (client)
