# ผู้ใช้เว็บเปลี่ยนรหัสผ่านเอง Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ผู้ใช้เว็บที่มีรหัสผ่านเปลี่ยนรหัสเองจากเมนูผู้ใช้ เปลี่ยนสำเร็จแล้วทุก session ของบัญชีหลุดทันที และปิดช่องโหว่ 3 จุดของ `POST /auth/change-password`

**Architecture:** แก้ `AuthService.changePassword` ให้ล็อกแถว `Users` ตรวจการล็อก นับรหัสผิดด้วย `registerFailure` เดิม และเมื่อสำเร็จล้างตัวนับกับรหัสตั้งค่า token เว็บ revoke ทุก refresh token แล้วส่ง `session:revoked` ผ่าน `RealtimeGateway.revokeUserSessions` ส่วน token เครื่องคงพฤติกรรมเดิม `AuthUserView` เพิ่ม `hasPassword` ฝั่งเว็บเพิ่มเมนูใน `AppHeader` กับ `ChangePasswordDialog` และให้ `session:revoked` เลือกข้อความตาม `code`

**Tech Stack:** NestJS + drizzle + PostgreSQL (server), Vite + React + zod + react-router (client), Vitest ทั้งสองฝั่ง

**Spec:** `docs/superpowers/specs/2026-12-16-web-change-password-design.md` (DL121 / Q97)

## Global Constraints

- ห้าม git commit / add / stash / reset (กติกาผู้ใช้): ทุกขั้น "Commit" ในแผนนี้คือ **ไม่ commit** ให้รายงานรายการไฟล์ที่แก้แทน
- working tree มีงานอื่นที่ยังไม่ commit ห้ามแตะหรือ revert ไฟล์นอกแผน ในไฟล์ที่ใช้ร่วมให้เพิ่มเท่านั้น
- ห้ามเขียน comment ในโค้ด `server/` และ `client/` (ยกเว้น tool directive)
- log / console ฝั่ง server เป็นภาษาอังกฤษ ข้อความที่ถึง client เป็นภาษาไทย
- UI ห้ามเอ่ยถึง Booking
- รหัสผ่านใหม่ยาว 10–200 ตัวอักษร (`ChangePasswordDto` เดิม)
- ล็อกใช้ค่าตั้งเดิม `auth.max-failed-logins` (3) / `auth.lockout-minutes` (15) ไม่มีค่าตั้งใหม่ ไม่ใช้ Redis
- error ล็อกของ change-password: HTTP 423 code `ACCOUNT_LOCKED_TEMPORARY` `details.retryAfterMinutes` ข้อความจาก `lockedMessage(minutes)`
- `REVOKE_REASON.CHANGE_PASSWORD` = `'เปลี่ยนรหัสผ่านแล้ว เข้าสู่ระบบด้วยรหัสผ่านใหม่'`
- payload `session:revoked` ของเว็บ: `{ scope: 'account', reason: REVOKE_REASON.CHANGE_PASSWORD, code: 'password-changed' }`
- token เครื่อง (`AuthUser.userDeviceId` มีค่า) คงพฤติกรรมเดิม: เก็บ refresh token ของเครื่องนี้ ไม่ส่ง `session:revoked` ไม่ยุ่ง cookie
- server test ใช้ DB `bwc_test` ถ้า host รัน swc / `btree_gist` ไม่ได้ ให้รันใน container `node:22-slim` + `postgres:16` ตามที่ทำในรอบก่อน ถ้า test DB ขาด migration ให้รัน `npm run db:prepare:test`

## Review Focus

1. แท็บที่เปลี่ยนรหัสได้ทั้ง 204 และ `session:revoked` ลำดับไม่แน่นอน: ต้องจบที่ `/login` ด้วย notice `auth.passwordChanged` อันเดียว ไม่ขึ้น "ผู้ดูแลระบบระงับ…" (Task 5 test "still lands on login when the revoke event arrived first")
2. บัญชี Microsoft อย่างเดียวเรียก change-password ⇒ 400 `PASSWORD_NOT_SET` และต้องไม่นับเข้าการล็อก (Task 1 test "PASSWORD_NOT_SET does not count toward the lockout")
3. ระหว่างล็อก ส่งรหัสเดิมที่ถูกก็ต้องได้ 423 ไม่ใช่ 204 (Task 1 test "locked account cannot change password even with the right one")
4. ฟอร์มต้องไม่ trim รหัสผ่าน: รหัส `'  abcdefgh  '` (12 ตัวรวมช่องว่าง) ผ่านกติกา 10 ตัว และถูกส่งตามที่พิมพ์ (Task 5 test ใน `changePasswordForm.test.ts`)
5. ปิด dialog ระหว่างกำลังส่งไม่ได้ ผู้ใช้จึงไม่ออกจาก dialog กลางทางแล้วถูกพาออกจากระบบโดยไม่รู้ตัว (Task 5 test "cannot close while submitting")

---

### Task 1: นับรหัสเดิมผิดเข้าการล็อก, ล้างตัวนับและรหัสตั้งค่าเมื่อสำเร็จ

**Files:**
- Modify: `server/src/modules/auth/auth.service.ts` (`changePassword`, ราว line 281–300)
- Modify: `server/src/modules/auth/auth.controller.ts` (`changePassword`, `@ApiErrorResponses`)
- Test: `server/src/modules/auth/auth.int-test.ts`, `server/src/modules/auth/azure/azure-sso.int-test.ts`

**Interfaces:**
- Consumes: `checkLoginGate`, `lockedMessage`, `decideFailure` จาก `modules/auth/lockout.ts`, `AuthService.registerFailure(userId)` เดิม
- Produces: `AuthService.changePassword(actor: Pick<AuthUser, 'id' | 'userDeviceId'>, oldPassword: string, newPassword: string, currentRaw?: string): Promise<void>` (เปลี่ยนพารามิเตอร์แรกจาก `userId` เป็น `actor`; Task 2 ใช้ `actor.userDeviceId`)

- [ ] **Step 1: เขียน test ที่ล้มใน `auth.int-test.ts` (describe ใหม่ `change-password lockout`)**

ทุก test คืนค่า `PasswordHash` เป็น `PASSWORD` และล้าง `"SetupCodeHash"`, `"SetupCodeExpiresAt"`, `"SetupCodeAttempts" = 0` ใน `finally` (`resetUsers()` เดิมล้างตัวนับให้แล้ว)

```ts
const changePassword = (accessToken: string, oldPassword: string, newPassword = 'New-Password-1') =>
  http.post('/api/auth/change-password').set('Authorization', `Bearer ${accessToken}`).send({ oldPassword, newPassword });

it('wrong current password counts toward the login lockout', async () => {
  const token = (await login('t4a_operator')).body.accessToken;
  expect((await changePassword(token, 'wrong-1')).body.code).toBe('INVALID_CURRENT_PASSWORD');
  expect((await changePassword(token, 'wrong-2')).body.code).toBe('INVALID_CURRENT_PASSWORD');
  const third = await changePassword(token, 'wrong-3');
  expect(third.status).toBe(423);
  expect(third.body.code).toBe('ACCOUNT_LOCKED_TEMPORARY');
  expect(third.body.details.retryAfterMinutes).toBe(15);
  const relogin = await login('t4a_operator');
  expect(relogin.status).toBe(401);
  expect(relogin.body.code).toBe('ACCOUNT_LOCKED_TEMPORARY');
});

it('locked account cannot change password even with the right one', async () => {
  const token = (await login('t4a_operator')).body.accessToken;
  await sql`update "Users" set "LockedUntil" = now() + interval '10 minutes' where "Username" = 't4a_operator'`;
  const r = await changePassword(token, PASSWORD);
  expect(r.status).toBe(423);
  expect(r.body.code).toBe('ACCOUNT_LOCKED_TEMPORARY');
  expect((await login('t4a_operator', 'New-Password-1')).status).toBe(401);
});

it('success clears the failure count', async () => {
  const token = (await login('t4a_operator')).body.accessToken;
  await changePassword(token, 'wrong-1');
  await changePassword(token, 'wrong-2');
  expect((await changePassword(token, PASSWORD)).status).toBe(204);
  const [row] = await sql`select "FailedLoginCount", "LockedUntil" from "Users" where "Username" = 't4a_operator'`;
  expect(row.FailedLoginCount).toBe(0);
  expect(row.LockedUntil).toBeNull();
});

it('success clears a pending setup code', async () => {
  await sql`update "Users" set "SetupCodeHash" = ${await hashPassword('ABCDEFGH')}, "SetupCodeExpiresAt" = now() + interval '1 hour' where "Username" = 't4a_operator'`;
  const token = (await login('t4a_operator')).body.accessToken;
  expect((await changePassword(token, PASSWORD)).status).toBe(204);
  const reuse = await http
    .post('/api/auth/setup-password')
    .send({ username: 't4a_operator', setupCode: 'ABCD-EFGH', newPassword: 'Other-Password-2' });
  expect(reuse.status).toBe(400);
  expect(reuse.body.code).toBe('SETUP_CODE_INVALID');
  const [row] = await sql`select "SetupCodeHash", "SetupCodeExpiresAt" from "Users" where "Username" = 't4a_operator'`;
  expect(row.SetupCodeHash).toBeNull();
  expect(row.SetupCodeExpiresAt).toBeNull();
});
```

ใน `azure-sso.int-test.ts` ขยาย test เดิม "an organization-only account cannot change a local password that was never set" ด้วยชื่อใหม่ "an organization-only account cannot change a local password that was never set, and PASSWORD_NOT_SET does not count toward the lockout": หลังได้ 400 `PASSWORD_NOT_SET` ให้ `select "FailedLoginCount"` ของบัญชีนั้นแล้ว `expect(...).toBe(0)`

- [ ] **Step 2: รัน test ให้ล้ม**

Run (ใน `server/`): `npx vitest run --config vitest.integration.config.ts src/modules/auth/auth.int-test.ts src/modules/auth/azure/azure-sso.int-test.ts -t "lockout|setup code|failure count|right one"`
Expected: FAIL: ครั้งที่ 3 ได้ 400 ไม่ใช่ 423, ระหว่างล็อกได้ 204, ตัวนับไม่เป็น 0, reuse รหัสตั้งค่าได้ 204 (test `PASSWORD_NOT_SET` ผ่านอยู่แล้ว เป็นตัวกันถอยหลัง)

- [ ] **Step 3: แก้ `AuthService.changePassword`**

- เพิ่มใน `auth.service.ts`: `const lockedSignedIn = (minutes: number) => new AppException(423, 'ACCOUNT_LOCKED_TEMPORARY', lockedMessage(minutes), { retryAfterMinutes: minutes });`
- ลำดับ:
  1. เปิด transaction อ่าน `PasswordHash`, `LockedUntil` ของ `actor.id` ที่ `IsDeleted = false` แบบ `.for('update')`
  2. ไม่เจอ ⇒ 401 `UNAUTHORIZED` (เดิม) · `PasswordHash` null ⇒ 400 `PASSWORD_NOT_SET` (เดิม)
  3. `checkLoginGate({ status: USER_STATUS.ACTIVE, lockedUntil }, now)` ได้ `reason === 'temporary'` ⇒ throw `lockedSignedIn(gate.retryAfterMinutes)` โดยไม่ verify
  4. `verifyPassword` ผิด ⇒ ออกจาก transaction โดยไม่แก้แถว (return ผลจาก callback ไม่ throw ข้างใน) แล้วเรียก `this.registerFailure(actor.id)` นอก transaction ได้นาที ⇒ throw `lockedSignedIn(minutes)` ไม่ได้ ⇒ throw 400 `INVALID_CURRENT_PASSWORD` (เดิม)
  5. ถูก ⇒ UPDATE เดียว: `PasswordHash`, `UpdatedAt`, `FailedLoginCount: 0`, `LockedUntil: null`, `SetupCodeHash: null`, `SetupCodeExpiresAt: null`, `SetupCodeAttempts: 0` แล้ว `revokeAllForUser(actor.id, tx, currentRaw)` (เดิม; Task 2 เปลี่ยนตรงนี้)
- controller ส่ง `user` แทน `user.id`: `this.auth.changePassword(user, dto.oldPassword, dto.newPassword, readRefreshToken(req)?.raw)`
- `@ApiErrorResponses({ 400: 'PASSWORD_NOT_SET · INVALID_CURRENT_PASSWORD', 401: 'UNAUTHORIZED', 423: 'ACCOUNT_LOCKED_TEMPORARY' })`

- [ ] **Step 4: รัน test ให้ผ่าน**

Run: คำสั่งเดียวกับ Step 2 แล้วรันทั้งสองไฟล์โดยไม่ใส่ `-t`
Expected: PASS ทั้งหมด รวม test change-password เดิมใน `auth.int-test.ts` และ `mobile-auth.int-test.ts`

- [ ] **Step 5: ไม่ commit** รายงานไฟล์ที่แก้

---

### Task 2: token เว็บออกจากระบบทุกที่ทันที

**Files:**
- Modify: `server/src/modules/users/session-revocation.notifier.ts` (`SessionRevocation`, `REVOKE_REASON`)
- Modify: `server/src/modules/auth/auth.service.ts` (constructor, `changePassword`)
- Modify: `server/src/modules/auth/auth.controller.ts` (`logout`, `changePassword`)
- Test: `server/src/modules/auth/auth.int-test.ts`, `server/src/modules/auth/mobile-auth.int-test.ts`

**Interfaces:**
- Consumes: `AuthService.changePassword(actor, …)` จาก Task 1, `RealtimeGateway.revokeUserSessions(userId: bigint, payload: SessionRevocation): void`
- Produces: `SessionRevocation` แบบ account = `{ scope: 'account'; reason: string; code?: 'password-changed' }` · `REVOKE_REASON.CHANGE_PASSWORD` · payload ที่ Task 4 อ่าน `code`

- [ ] **Step 1: เขียน test ที่ล้ม**

ใน `auth.int-test.ts` แทน test เดิม "change-password: wrong current password ⇒ 400; success revokes other sessions" ด้วย:

```ts
it('change-password on the web signs out every session, including the current one', async () => {
  const gateway = ctx.app.get(RealtimeGateway);
  const revoked = vi.spyOn(gateway, 'revokeUserSessions');
  const first = await login('t4a_operator');
  const currentCookie = refreshCookieOf(first);
  const otherCookie = refreshCookieOf(await login('t4a_operator'));
  const [{ Id }] = await sql`select "Id" from "Users" where "Username" = 't4a_operator'`;

  const short = await changePassword(first.body.accessToken, PASSWORD, 'short');
  expect(short.body.code).toBe('VALIDATION_FAILED');

  const ok = await http
    .post('/api/auth/change-password')
    .set('Authorization', `Bearer ${first.body.accessToken}`)
    .set('Cookie', currentCookie)
    .send({ oldPassword: PASSWORD, newPassword: 'New-Password-1' });
  expect(ok.status).toBe(204);
  const cleared = ([] as string[]).concat(ok.headers['set-cookie'] ?? []).find((c) => c.startsWith('refresh_token='));
  expect(cleared).toMatch(/Expires=Thu, 01 Jan 1970/);
  expect((await refreshWith(currentCookie)).status).toBe(401);
  expect((await refreshWith(otherCookie)).status).toBe(401);
  expect(revoked).toHaveBeenCalledWith(BigInt(Id), {
    scope: 'account',
    reason: 'เปลี่ยนรหัสผ่านแล้ว เข้าสู่ระบบด้วยรหัสผ่านใหม่',
    code: 'password-changed',
  });
  expect((await login('t4a_operator', 'New-Password-1')).status).toBe(200);
  expect((await login('t4a_operator')).status).toBe(401);
  revoked.mockRestore();
});
```

(คืนค่า `PasswordHash` ใน `finally` แบบ Task 1 · import `RealtimeGateway` จาก `../realtime/realtime.gateway`)

ใน `mobile-auth.int-test.ts` test "change-password in body mode keeps the current device session only": spy `revokeUserSessions` ก่อนเรียก แล้วเพิ่ม `expect(revoked).not.toHaveBeenCalled()` และ `revoked.mockRestore()`

- [ ] **Step 2: รัน test ให้ล้ม**

Run: `npx vitest run --config vitest.integration.config.ts src/modules/auth/auth.int-test.ts src/modules/auth/mobile-auth.int-test.ts -t "change-password"`
Expected: FAIL: ไม่มี `Set-Cookie` ล้าง cookie, `refreshWith(currentCookie)` ได้ 200, spy ไม่ถูกเรียก (test mobile ผ่าน)

- [ ] **Step 3: แก้โค้ด**

- `session-revocation.notifier.ts`: `| { scope: 'account'; reason: string; code?: 'password-changed' }` และ `CHANGE_PASSWORD: 'เปลี่ยนรหัสผ่านแล้ว เข้าสู่ระบบด้วยรหัสผ่านใหม่'` ใน `REVOKE_REASON`
- `AuthService` constructor เพิ่ม `private readonly realtime: RealtimeGateway` (`UserDevicesService` ใน module เดียวกัน inject ตัวนี้อยู่แล้ว ไม่ต้องแก้ module)
- `changePassword`: `const deviceSession = Boolean(actor.userDeviceId)` · ขั้นสำเร็จเรียก `revokeAllForUser(actor.id, tx, deviceSession ? currentRaw : undefined)` · หลัง transaction commit และเมื่อไม่ใช่ `deviceSession` เรียก `this.realtime.revokeUserSessions(actor.id, { scope: 'account', reason: REVOKE_REASON.CHANGE_PASSWORD, code: 'password-changed' })`
- `auth.controller.ts`: แยก `private clearRefreshCookie(res: Response): void` จาก `logout` (โค้ด `res.clearCookie(...)` เดิม) · `changePassword` รับ `@Res({ passthrough: true }) res: Response` และหลัง service สำเร็จ ถ้า `!user.userDeviceId` เรียก `this.clearRefreshCookie(res)`

- [ ] **Step 4: รัน test ให้ผ่าน**

Run: คำสั่งเดียวกับ Step 2 โดยไม่ใส่ `-t` แล้วตามด้วย `npx vitest run --config vitest.integration.config.ts src/modules/realtime src/modules/users`
Expected: PASS ทั้งหมด

- [ ] **Step 5: ไม่ commit** รายงานไฟล์ที่แก้

---

### Task 3: `hasPassword` ใน `AuthUserView`

**Files:**
- Modify: `server/src/modules/auth/auth.mapper.ts`
- Modify: `server/src/modules/auth/auth.service.ts` (`userColumns`)
- Modify: `server/src/modules/auth/dto/auth-response.dto.ts` (`AuthUserDto`)
- Test: `server/src/modules/auth/auth.int-test.ts`, `server/src/modules/auth/azure/azure-sso.int-test.ts`

**Interfaces:**
- Produces: `AuthUserView.hasPassword: boolean` ในทุก response ที่มี `user` (`/auth/me`, login, refresh, device binding, PIN login) · Task 4 อ่าน field นี้

- [ ] **Step 1: เขียน test ที่ล้ม**

`auth.int-test.ts`:

```ts
it('login and /auth/me report hasPassword for a password account', async () => {
  const signedIn = await login('t4a_operator');
  expect(signedIn.body.user.hasPassword).toBe(true);
  const me = await http.get('/api/auth/me').set('Authorization', `Bearer ${signedIn.body.accessToken}`);
  expect(me.body.hasPassword).toBe(true);
});
```

`azure-sso.int-test.ts`: test ใหม่ "an organization-only account reports hasPassword false": sign in ด้วย SSO ตาม helper ของไฟล์ แล้ว `expect(res.body.user.hasPassword).toBe(false)` และ `/auth/me` ได้ `false`

- [ ] **Step 2: รัน test ให้ล้ม**

Run: `npx vitest run --config vitest.integration.config.ts src/modules/auth/auth.int-test.ts src/modules/auth/azure/azure-sso.int-test.ts -t "hasPassword"`
Expected: FAIL: `hasPassword` เป็น `undefined`

- [ ] **Step 3: แก้โค้ด**

- `UserWithRole` เพิ่ม `HasPassword: boolean` · `AuthUserView` เพิ่ม `hasPassword: boolean` · `toAuthUserView` ใส่ `hasPassword: user.HasPassword`
- `userColumns` เพิ่ม `HasPassword: sql<boolean>\`${Users.PasswordHash} is not null\``
- `AuthUserDto` เพิ่ม `@ApiProperty() hasPassword!: boolean` (ตามรูปแบบ field อื่นในไฟล์)
- ถ้า typecheck เจอที่อื่นสร้าง `UserWithRole` เอง ให้ select `HasPassword` แบบเดียวกัน

- [ ] **Step 4: รัน test ให้ผ่าน**

Run: คำสั่งเดียวกับ Step 2 โดยไม่ใส่ `-t` แล้ว `npm run typecheck` และ `npx vitest run --config vitest.integration.config.ts src/modules/auth`
Expected: PASS · typecheck ไม่มี error

- [ ] **Step 5: ไม่ commit** รายงานไฟล์ที่แก้

---

### Task 4: client: สัญญา, API, ข้อความเมื่อ session ถูกตัด

**Files:**
- Modify: `client/src/features/auth/auth.contract.ts`, `client/src/features/auth/auth.api.ts`, `client/src/features/auth/sessionRevoked.ts`, `client/src/providers/RealtimeProvider.tsx`
- Create: `client/src/features/auth/signOutLocally.ts`
- Modify: `client/src/i18n/locales/th/auth.ts`, `client/src/i18n/locales/en/auth.ts`, `client/src/i18n/locales/th/navigation.ts`, `client/src/i18n/locales/en/navigation.ts`
- Test: `client/src/features/auth/sessionRevoked.test.ts`, `client/src/features/auth/auth.api.test.ts`

**Interfaces:**
- Consumes: payload `session:revoked` จาก Task 2, `hasPassword` จาก Task 3
- Produces:
  - `authUserSchema.hasPassword: z.boolean().optional()` (optional เพื่อไม่ต้องแก้ fixture ทุกไฟล์ server ส่งเสมอ เมนูแสดงเฉพาะ `=== true`)
  - `authApi.changePassword(body: { oldPassword: string; newPassword: string }): Promise<void>` เรียก `POST /auth/change-password`
  - `revokedNoticeKey(payload: unknown): 'auth.passwordChanged' | 'auth.sessionRevoked'` ใน `sessionRevoked.ts`
  - `signOutLocally(notice: AuthNotice): void` ทำ `resetQueryCache()`, `resetRefreshState()`, `useAuthStore.getState().clear(notice)` ตามลำดับเดิมของ `RealtimeProvider`
  - i18n keys (th / en):
    - `header.changePassword`: 'เปลี่ยนรหัสผ่าน' / 'Change password'
    - `auth.passwordChanged`: 'เปลี่ยนรหัสผ่านแล้ว เข้าสู่ระบบด้วยรหัสผ่านใหม่' / 'Password changed. Sign in with your new password.'
    - `auth.change.title`: 'เปลี่ยนรหัสผ่าน' / 'Change password'
    - `auth.change.description`: 'เปลี่ยนแล้วทุกเครื่องจะออกจากระบบ รวมหน้านี้ ต้องเข้าสู่ระบบใหม่' / 'Every device, including this one, will be signed out. You will need to sign in again.'
    - `auth.change.current`: 'รหัสผ่านปัจจุบัน' / 'Current password'
    - `auth.change.wrongCurrent`: 'รหัสผ่านปัจจุบันไม่ถูกต้อง' / 'Current password is incorrect'
    - `auth.change.sameAsCurrent`: 'รหัสผ่านใหม่ต้องไม่ซ้ำกับรหัสผ่านปัจจุบัน' / 'New password must differ from the current one'
    - `auth.change.submit`: 'เปลี่ยนรหัสผ่าน' / 'Change password'
    - `auth.change.submitting`: 'กำลังเปลี่ยนรหัสผ่าน…' / 'Changing password…'
    - ช่องรหัสใหม่ / ยืนยัน / hint / required / short / mismatch ใช้ key `auth.setup.*` เดิม

- [ ] **Step 1: เขียน test ที่ล้ม**

`sessionRevoked.test.ts`:

```ts
it('picks the password-changed notice from the code', () => {
  expect(revokedNoticeKey({ scope: 'account', reason: 'x', code: 'password-changed' })).toBe('auth.passwordChanged');
});
it('keeps the revoked notice for other reasons', () => {
  expect(revokedNoticeKey({ scope: 'account', reason: 'x' })).toBe('auth.sessionRevoked');
  expect(revokedNoticeKey(null)).toBe('auth.sessionRevoked');
});
```

`auth.api.test.ts` (ตามรูปแบบ test `setupPassword` ในไฟล์): `changePassword` POST ไป `/auth/change-password` ด้วย body `{ oldPassword, newPassword }` · `me` parse `hasPassword: true` ได้ และ parse response ที่ไม่มี `hasPassword` ได้

- [ ] **Step 2: รัน test ให้ล้ม**

Run (ใน `client/`): `npx vitest run src/features/auth/sessionRevoked.test.ts src/features/auth/auth.api.test.ts`
Expected: FAIL: `revokedNoticeKey` / `changePassword` ไม่มี

- [ ] **Step 3: เขียนโค้ดตาม Interfaces** แล้วให้ `RealtimeProvider` `onSessionRevoked` เรียก `signOutLocally({ key: revokedNoticeKey(payload) })` แทนสามบรรทัดเดิม (ยังกรองด้วย `shouldSignOutWeb` ก่อน)

- [ ] **Step 4: รัน test ให้ผ่าน**

Run: คำสั่งเดียวกับ Step 2 แล้ว `npx vitest run src/providers src/features/auth` และ `npm run typecheck`
Expected: PASS · typecheck ไม่มี error (i18n en ต้องมีครบทุก key ที่เพิ่มใน th)

- [ ] **Step 5: ไม่ commit** รายงานไฟล์ที่แก้

---

### Task 5: client: `ChangePasswordDialog` และเมนูใน `AppHeader`

**Files:**
- Create: `client/src/features/auth/passwordRules.ts` (`export const PASSWORD_MIN = 10`, ย้ายมาจาก `SetupPasswordPage.tsx` แล้ว import ในหน้านั้น)
- Create: `client/src/features/auth/changePasswordForm.ts`, `client/src/features/auth/ChangePasswordDialog.tsx`
- Modify: `client/src/features/auth/SetupPasswordPage.tsx` (import `PASSWORD_MIN` เท่านั้น), `client/src/components/layout/AppHeader.tsx`
- Test: `client/src/features/auth/changePasswordForm.test.ts`, `client/src/features/auth/ChangePasswordDialog.test.tsx`, `client/src/components/layout/AppHeader.test.tsx`

**Interfaces:**
- Consumes: `authApi.changePassword`, `signOutLocally`, i18n keys จาก Task 4, `apiErrorOf`, `useAppNavigate`, `Dialog` จาก `@/components/ui/dialog`, `PasswordInput`, `Field*`
- Produces:
  - `type ChangePasswordValues = { currentPassword: string; newPassword: string; confirmPassword: string }`
  - `validateChangePassword(values: ChangePasswordValues): Partial<Record<keyof ChangePasswordValues, TranslationKey>>`: ช่องว่าง ⇒ `auth.setup.required` · ใหม่สั้นกว่า `PASSWORD_MIN` ⇒ `auth.setup.short` · ใหม่เท่ากับปัจจุบัน (ทั้งคู่ไม่ว่าง) ⇒ `auth.change.sameAsCurrent` · ยืนยันไม่ตรง ⇒ `auth.setup.mismatch` · ไม่ trim ค่าใด
  - `ChangePasswordDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void })`

- [ ] **Step 1: เขียน test ที่ล้ม**

`changePasswordForm.test.ts`: ว่างทุกช่อง ⇒ required ทั้ง 3 · ใหม่ 9 ตัว ⇒ `auth.setup.short` · ใหม่ = ปัจจุบัน ⇒ `auth.change.sameAsCurrent` · ยืนยันไม่ตรง ⇒ `auth.setup.mismatch` · `'  abcdefgh  '` เป็นรหัสใหม่และยืนยันตรง ⇒ `{}`

`ChangePasswordDialog.test.tsx` (mock `./auth.api` และ navigate แบบ `SetupPasswordPage.test.tsx`, ตั้ง store ด้วย user `username: 'operator1'`):
- "does not call the api while the form is invalid": กดส่งตอนว่าง ⇒ `authApi.changePassword` ไม่ถูกเรียก
- "signs out and goes to login with the username on success": resolve ⇒ เรียกด้วย `{ oldPassword, newPassword }` ตามที่พิมพ์ · `useAuthStore.getState().accessToken` เป็น null · `notice` เป็น `{ key: 'auth.passwordChanged' }` · navigate ไป `/login` ด้วย `{ replace: true, state: { username: 'operator1' } }`
- "still lands on login when the revoke event arrived first": ก่อน resolve เรียก `signOutLocally({ key: 'auth.passwordChanged' })` แล้ว resolve ⇒ navigate เหมือนกรณีบน · notice ยังเป็น `auth.passwordChanged`
- "shows the wrong-current error under the field": reject 400 `INVALID_CURRENT_PASSWORD` ⇒ เห็น 'รหัสผ่านปัจจุบันไม่ถูกต้อง' · ช่องรหัสผ่านปัจจุบันว่าง · store ไม่ถูกล้าง
- "shows the server message when locked": reject 423 `{ code: 'ACCOUNT_LOCKED_TEMPORARY', message: 'บัญชีถูกล็อกชั่วคราวเพราะกรอกรหัสผ่านผิดหลายครั้ง ลองใหม่ในอีก 15 นาที' }` ⇒ เห็นข้อความนั้น
- "cannot close while submitting": ระหว่าง promise ค้าง กด Esc ⇒ `onOpenChange` ไม่ถูกเรียกด้วย `false`

`AppHeader.test.tsx`: "offers change password only to accounts with a password": เปิดเมนูผู้ใช้ตอน `hasPassword: true` ⇒ เห็น 'เปลี่ยนรหัสผ่าน' · `hasPassword: false` และไม่มี field ⇒ ไม่เห็น

- [ ] **Step 2: รัน test ให้ล้ม**

Run: `npx vitest run src/features/auth/changePasswordForm.test.ts src/features/auth/ChangePasswordDialog.test.tsx src/components/layout/AppHeader.test.tsx`
Expected: FAIL: module ไม่มี / ไม่มีเมนู

- [ ] **Step 3: เขียนโค้ด**

- `ChangePasswordDialog`: layout ตาม spec §3 (หัว `auth.change.title`, คำอธิบาย `auth.change.description`, 3 ช่อง `PasswordInput`, ปุ่ม `common.cancel` กับ `auth.change.submit`) · ตรวจแบบ `SetupPasswordPage` (แสดง error หลังกดส่ง, focus ช่องแรกที่ผิด) · เก็บ `username` จาก store ตอนกดส่ง · ระหว่างส่ง ปิดปุ่ม, `onEscapeKeyDown` / `onInteractOutside` `preventDefault()`, ไม่ส่ง `false` ไป `onOpenChange`
- ผลลัพธ์ตาม spec §5.2: 204 ⇒ `signOutLocally({ key: 'auth.passwordChanged' })` แล้ว `navigate('/login', { replace: true, state: { username } })` · `INVALID_CURRENT_PASSWORD` ⇒ field error `auth.change.wrongCurrent` และล้างช่องปัจจุบัน · error อื่น ⇒ `apiErrorOf(cause, t).message` ใน `Alert` หัว dialog · ปิด dialog แล้วเปิดใหม่ฟอร์มว่าง
- `AppHeader`: state `changePasswordOpen` · `DropdownMenuItem` ไอคอน `KeyRound` ข้อความ `header.changePassword` เหนือปุ่มออกจากระบบ (กลุ่มเดียวกัน, `min-h-11`) แสดงเมื่อ `user?.hasPassword === true` · render `ChangePasswordDialog` นอก `DropdownMenu`

- [ ] **Step 4: รัน test ให้ผ่าน**

Run: คำสั่งเดียวกับ Step 2 แล้ว `npm run lint`, `npm run typecheck`, `npm test`
Expected: PASS ทั้งหมด lint ไม่มี error

- [ ] **Step 5: ตรวจในเบราว์เซอร์** เปิด dev server (`preview_start`) login `operator1` แล้วเปิดเมนู ⇒ เห็น "เปลี่ยนรหัสผ่าน" · เปลี่ยนรหัส ⇒ กลับหน้า login มี username และข้อความ `auth.passwordChanged` · login ด้วยรหัสใหม่ได้ แล้วคืนรหัสด้วย `npm run db:seed` (ใน `server/`)

- [ ] **Step 6: ไม่ commit** รายงานไฟล์ที่แก้

---

### Task 6: เอกสารและ CI ทั้งหมด

**Files:**
- Modify: `docs/blueprint/05-api-design.md` (แถว `/auth/change-password` ราว line 52, `/auth/me`, payload `session:revoked`), `docs/blueprint/06-frontend-architecture.md` (เมนูผู้ใช้ + dialog), `docs/blueprint/09-risks-open-questions.md` (DL121 เปลี่ยน "ออกแบบแล้ว ยังไม่ทำ" เป็น "ทำแล้ว 2026-12-xx")
- Modify: `docs/mobile/mobile-api.md` §3.6 (423, นับรวมการล็อก, ล้างรหัสตั้งค่าไม่กระทบแอป), §3.7 (`hasPassword`), ตาราง error ราว line 727 (เพิ่ม 423 `ACCOUNT_LOCKED_TEMPORARY`)
- Modify: `docs/superpowers/specs/2026-12-15-web-setup-code-design.md` §2 บรรทัด "เปลี่ยนเองได้ที่ `POST /auth/change-password` เหมือนเดิม" ⇒ ต่อท้าย "(เมนูบนเว็บและกติกาการล็อก: DL121)"
- Modify: `docs/superpowers/specs/2026-12-16-web-change-password-design.md` (สถานะ ⇒ ทำแล้ว + ชี้ plan นี้)
- Modify: `docs/guides/web-user-login.md` (หัวข้อใหม่ "เปลี่ยนรหัสผ่านเอง" หลังหัวข้อ 2, แก้หัวข้อ 3 ว่าลืมรหัสเท่านั้นที่ต้องติดต่อผู้ดูแล, ตารางข้อความเพิ่ม "เปลี่ยนรหัสผ่านแล้ว เข้าสู่ระบบด้วยรหัสผ่านใหม่" และ "รหัสผ่านปัจจุบันไม่ถูกต้อง") · `docs/guides/admin-web-users.md` หัวข้อ 2 (ผู้ใช้ที่จำรหัสเดิมได้เปลี่ยนเองที่เมนูชื่อตัวเอง ผู้ดูแลออกรหัสให้เฉพาะคนที่ลืม)
- Modify: `CLAUDE.md` (bullet "Web setup code done" ต่อท้ายประโยคสั้นเรื่อง DL121: เมนูเปลี่ยนรหัสผ่าน, 423 นับรวมล็อก, ล้างรหัสตั้งค่า, เว็บออกทุก session + `code: 'password-changed'`, `hasPassword`)

คู่มือใน `docs/guides/` ห้ามมีชื่อ API, error code หรือเลข DL

- [ ] **Step 1: แก้เอกสารตามรายการ**

- [ ] **Step 2: รัน CI ทั้งหมด**

Run: `npm run ci` (ใน `server/`) และ `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` (ใน `client/`)
Expected: ผ่านทั้งหมด ถ้ามี test ที่ล้มเพราะงานอื่นที่ยังไม่ commit ให้รายงานชื่อ test ตรงๆ ไม่แก้งานนั้น

- [ ] **Step 3: ไม่ commit** เสนอ commit message ให้ผู้ใช้:

```
feat(auth): web users change their own password (DL121)

- change-password: wrong current password counts toward the login
  lockout (423 ACCOUNT_LOCKED_TEMPORARY), success clears the failure
  count and any pending setup code
- web tokens: revoke every session incl. the current one, clear the
  refresh cookie, push session:revoked with code password-changed;
  device tokens unchanged
- AuthUserView.hasPassword
- web: change password dialog in the user menu, sign-out notice by code
- docs: Part 5/6/9, mobile-api, guides, CLAUDE.md

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
```
