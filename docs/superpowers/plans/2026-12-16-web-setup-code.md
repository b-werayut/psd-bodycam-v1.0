# Web setup code (DL117) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (ผู้ใช้เลือกทำเองใน session เดียว). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ผู้ใช้เว็บ (`ADMIN` / `OPERATOR` / `VIEWER`) ตั้งรหัสผ่านเองด้วยรหัสตั้งค่า 8 ตัวที่ admin ออกให้ admin จึงไม่เคยรู้รหัสผ่านที่ใช้ login

**Architecture:** เก็บ hash ของรหัสตั้งค่าบน `Users` (3 คอลัมน์ใหม่, migration `0022`) · logic ล้วน (สุ่ม, normalize, state, ขอบเขต role) อยู่ใน `modules/users/setup-code/setup-code.ts` · `SetupCodeService` ออกรหัส (ฝั่ง admin) และตั้งรหัสผ่าน (ฝั่งผู้ใช้, `@Public`) · client เพิ่ม dialog แสดงรหัสครั้งเดียวในหน้า ผู้ใช้ระบบ และหน้า `/setup-password`

**Tech Stack:** NestJS + drizzle + argon2 (`common/auth/password`) · Vite + React + TanStack Query + zod · vitest

**Spec:** `docs/superpowers/specs/2026-12-15-web-setup-code-design.md`

## Global Constraints

- ขอบเขต = role ที่ `ROLE_SCOPE[role] === 'all'` และไม่ใช่ `SUPER_ADMIN` · `TEAM_LEADER` / `SUPER_ADMIN` นอกขอบเขต
- รหัส: 8 ตัวจาก `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`, `crypto.randomInt`, แสดง `XXXX-XXXX`, ตรวจโดยตัดช่องว่าง + `-` แล้ว upper-case
- อายุ 72 ชม. · ผิด 5 ครั้ง ⇒ ล้าง 3 คอลัมน์ · ชุดเดียวต่อบัญชี · ใช้ครั้งเดียว · ออกรหัสไม่ล้าง `PasswordHash`
- เก็บแค่ argon2 hash · ไม่ log ไม่ใส่ใน audit (ทั้ง request body และ changes)
- รหัสผ่านใหม่ 10–200 ตัวอักษร (เหมือน `ChangePasswordDto`)
- Error: `PASSWORD_SELF_SERVICE` (400), `SETUP_CODE_NOT_APPLICABLE` (400), `SETUP_CODE_INVALID` (400) · ข้อความ `PASSWORD_SELF_SERVICE`: role เว็บ "ผู้ใช้ต้องตั้งรหัสผ่านเอง ใช้ปุ่มออกรหัสตั้งค่า", `TEAM_LEADER` "ผู้ใช้ต้องตั้งรหัสผ่านเองในแอป ใช้ปุ่มรีเซ็ตการเข้าใช้" · `SETUP_CODE_INVALID` "ชื่อผู้ใช้หรือรหัสตั้งค่าไม่ถูกต้อง หรือรหัสหมดอายุแล้ว"
- Rate limit `auth-setup` ต่อ IP 10 ครั้ง / ชม. (`AUTH_SETUP_RATE_LIMIT_PER_HOUR`)
- ห้าม comment ในโค้ด (CLAUDE.md) · log ภาษาอังกฤษ · ข้อความถึง client ภาษาไทย · UI i18n th / en
- ห้าม git add / commit (memory `no-git-commits`): จบแต่ละ task ด้วยการรันเทสต์ ไม่ commit
- เทสต์ server รันใน Docker (memory `server-tests-in-docker`)

## Review Focus

1. **รหัสตั้งค่ารั่วลง audit** — `redactBody` จับแค่ `pass|token|hash|secret|otp|pin` ไม่จับ `setupCode` ⇒ เพิ่ม `setup_?code` ใน `SENSITIVE_KEY` (Task 1) และ `POST /auth/setup-password` ไม่ใช้ `@Audit` interceptor แต่เขียน audit เอง (Task 4) · เทสต์: audit row ของ `SETUP_PASSWORD` และ `ISSUE_SETUP_CODE` ไม่มีค่ารหัส
2. **กดตั้งรหัสพร้อมกันสองครั้ง (race)** — ใช้รหัสเดียวกันสองครั้งพร้อมกันต้องสำเร็จครั้งเดียว ⇒ verify ทำใน transaction ที่ `SELECT … FOR UPDATE` แล้วอ่าน hash ใหม่ · เทสต์ใน Task 4: `Promise.all` สองคำขอ ⇒ 204 หนึ่ง, 400 หนึ่ง
3. **เปลี่ยน role ไป / มาจากขอบเขต** — แก้บัญชี `OPERATOR` ที่มีรหัสค้างเป็น `TEAM_LEADER` ⇒ รหัสค้างต้องใช้ไม่ได้ · `update()` ล้าง 3 คอลัมน์เมื่อ role ใหม่อยู่นอกขอบเขต · เทสต์ใน Task 3
4. **บัญชีถูกลบ (soft delete) แต่ยังมีรหัสค้าง** — `setup-password` ต้องตอบ `SETUP_CODE_INVALID` (ค้นด้วย `IsDeleted = false`) · เทสต์ใน Task 4
5. **ผู้ใช้พิมพ์รหัสตัวเล็ก / มีขีด / ช่องว่าง / วางมาพร้อม newline** — normalize ตัด `\s` ทั้งหมดและ `-` · unit test ใน Task 1 + int test ใช้ `' abcd-efgh\n'` รูปแบบตัวเล็กใน Task 4

---

### Task 1: Pure setup-code logic + audit redaction

**Files:**
- Create: `server/src/modules/users/setup-code/setup-code.ts`
- Test: `server/src/modules/users/setup-code/setup-code.test.ts`
- Modify: `server/src/common/audit/audit-redact.ts` (regex), `audit-redact.test.ts`

**Interfaces — Produces:**
- `SETUP_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'`, `SETUP_CODE_LENGTH = 8`, `SETUP_CODE_TTL_MS = 72 * 3_600_000`, `SETUP_CODE_MAX_ATTEMPTS = 5`
- `generateSetupCode(): string` — 8 ตัว ไม่มีขีด
- `formatSetupCode(raw: string): string` — `'ABCDEFGH'` ⇒ `'ABCD-EFGH'`
- `normalizeSetupCode(input: string): string` — ตัด `/[\s-]/g`, `toUpperCase()`
- `setupCodeApplies(roleCode: string): boolean` — `ROLE_SCOPE[roleCode] === 'all' && roleCode !== 'SUPER_ADMIN'` (role ที่ไม่รู้จัก ⇒ false)
- `type PasswordSetupState = 'set' | 'pending' | 'expired' | 'none'`
- `passwordSetupState(input: { hasPassword: boolean; codeExpiresAt: Date | null; now: Date }): PasswordSetupState` — code ยังไม่หมด ⇒ `pending` · มี code หมดแล้วและไม่มีรหัสผ่าน ⇒ `expired` · มีรหัสผ่าน ⇒ `set` · อื่น ๆ ⇒ `none`

- [x] **Step 1: เขียน unit test ที่ fail**

```ts
describe('setup code', () => {
  it('generates 8 chars from the unambiguous alphabet', () => {
    for (let i = 0; i < 200; i++) expect(generateSetupCode()).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/);
  });
  it('formats as XXXX-XXXX', () => expect(formatSetupCode('ABCDEFGH')).toBe('ABCD-EFGH'));
  it.each([['abcd-efgh', 'ABCDEFGH'], [' ABCD EFGH\n', 'ABCDEFGH'], ['ab-cd-ef-gh', 'ABCDEFGH']])('normalizes %j', (input, out) =>
    expect(normalizeSetupCode(input)).toBe(out));
  it('applies to web roles except SUPER_ADMIN', () => {
    expect(['ADMIN', 'OPERATOR', 'VIEWER'].map(setupCodeApplies)).toEqual([true, true, true]);
    expect(['SUPER_ADMIN', 'TEAM_LEADER', 'UNKNOWN'].map(setupCodeApplies)).toEqual([false, false, false]);
  });
  const now = new Date('2026-12-16T00:00:00Z');
  const later = new Date('2026-12-17T00:00:00Z');
  const earlier = new Date('2026-12-15T00:00:00Z');
  it.each([
    [{ hasPassword: true, codeExpiresAt: null }, 'set'],
    [{ hasPassword: true, codeExpiresAt: later }, 'pending'],
    [{ hasPassword: false, codeExpiresAt: later }, 'pending'],
    [{ hasPassword: false, codeExpiresAt: earlier }, 'expired'],
    [{ hasPassword: true, codeExpiresAt: earlier }, 'set'],
    [{ hasPassword: false, codeExpiresAt: null }, 'none'],
  ] as const)('state of %j is %s', (input, state) => expect(passwordSetupState({ ...input, now })).toBe(state));
});
```

ใน `audit-redact.test.ts` เพิ่ม: `redactBody({ username: 'a', setupCode: 'ABCD-EFGH' })` ⇒ `{ username: 'a', setupCode: '[REDACTED]' }` และ `roleCode` / `employeeCode` ไม่ถูก redact

- [x] **Step 2: รัน ⇒ FAIL** — `npx vitest run src/modules/users/setup-code/setup-code.test.ts src/common/audit/audit-redact.test.ts` (ใน Docker)
- [x] **Step 3: Implement** `setup-code.ts` ตาม Interfaces · `SENSITIVE_KEY = /pass(word)?|token|hash|secret|otp|pin|setup_?code/i`
- [x] **Step 4: รัน ⇒ PASS**

### Task 2: Migration 0022 + schema

**Files:**
- Modify: `server/src/db/schema.ts` (`Users`)
- Create: `server/drizzle/0022_web_setup_code.sql` + snapshot ผ่าน `npm run db:generate -- --name=web_setup_code`
- Modify: `server/drizzle/meta/_journal.json` (generate ทำให้)

**Interfaces — Produces:** `Users.SetupCodeHash` varchar(255) null · `Users.SetupCodeExpiresAt` timestamptz null · `Users.SetupCodeAttempts` smallint NOT NULL default 0 · `CK_Users_SetupCode`: `("SetupCodeHash" is null) = ("SetupCodeExpiresAt" is null)`

- [x] **Step 1:** เพิ่ม 3 คอลัมน์ต่อจาก `LastSelfResetAt` + `check('CK_Users_SetupCode', sql\`(${t.SetupCodeHash} is null) = (${t.SetupCodeExpiresAt} is null)\`)`
- [x] **Step 2:** `npm run db:generate -- --name=web_setup_code` ⇒ ได้ `0022_web_setup_code.sql` ที่มี `ALTER TABLE "Users" ADD COLUMN …` ×3 + `ADD CONSTRAINT "CK_Users_SetupCode"` เท่านั้น (ถ้ามีอย่างอื่นปน = schema drift ให้หยุดดู)
- [x] **Step 3:** `npm run db:migrate` บน `bwc` และ `npm run db:prepare:test` ⇒ สำเร็จ · drift guard int test ผ่าน

### Task 3: ฝั่ง admin — create / update / ออกรหัส / `passwordSetup`

**Files:**
- Create: `server/src/modules/users/setup-code/setup-code.service.ts`
- Modify: `users.service.ts`, `users.mapper.ts`, `users.controller.ts`, `admin-protection.ts` (+ test), `users.module.ts`
- Test: `server/src/modules/users/setup-code/setup-code-admin.int-test.ts` · แก้ `users.int-test.ts`, `company-admin.int-test.ts` (เคสที่ POST role เว็บพร้อม `password` ต้องเปลี่ยนเป็นไม่ส่ง หรือคาด 400)

**Interfaces:**
- Consumes: Task 1, Task 2
- Produces:
  - `SetupCodeService.issue(executor: DrizzleExecutor, userId: bigint): Promise<{ setupCode: string; setupCodeExpiresAt: string }>` — สุ่ม, hash ด้วย `hashPassword(raw)`, set 3 คอลัมน์ (`Attempts = 0`), คืนรหัสแบบ `formatSetupCode`
  - `UsersService.create()` คืน `CreatedUserView = UserRowView & { setupCode: string | null; setupCodeExpiresAt: string | null }`
  - `UsersService.issueSetupCode(actor: AuthUser, id: bigint): Promise<{ setupCode: string; setupCodeExpiresAt: string }>`
  - `UserRowView.passwordSetup: { state: PasswordSetupState; expiresAt: string | null }` (ทุกแถว · `expiresAt` = `SetupCodeExpiresAt` เมื่อ state เป็น `pending` / `expired` ไม่งั้น null)
  - `UserAction` เพิ่ม `'issue-setup-code'` (เมื่อมีสิทธิ์จัดการ + `setupCodeApplies(target.roleCode)`)
  - `POST /api/users/:id/setup-code` `@RequirePermission('users:manage')` `@Audit('ISSUE_SETUP_CODE', 'Users')` `@HttpCode(200)`

กฎใน service:
- `create`: `setupCodeApplies(dto.roleCode) && dto.password` ⇒ `passwordSelfService('web')` · `TEAM_LEADER && dto.password` ⇒ `passwordSelfService('mobile')` · ขอบเขต + ไม่มี `azureObjectId` ⇒ `issue(tx, inserted.Id)` ใน transaction เดียวกับ insert
- `update`: role ผลลัพธ์ (`dto.roleCode ?? target.RoleCode`) อยู่ในขอบเขต + `dto.password` ⇒ 400 web · ไม่ออกรหัสอัตโนมัติ · role ผลลัพธ์อยู่นอกขอบเขต ⇒ ล้าง 3 คอลัมน์ใน `changes`
- `issueSetupCode`: `visible()` (DL55 ⇒ 404) ⇒ นอกขอบเขต ⇒ 400 `SETUP_CODE_NOT_APPLICABLE` "ใช้ได้เฉพาะบัญชีผู้ใช้เว็บ" · บัญชีระงับออกได้ · ไม่แตะ `PasswordHash` / session

- [x] **Step 1: เขียน int test ที่ fail** (`setup-code-admin.int-test.ts`, prefix `t17a_`, SUPER_ADMIN + ADMIN actor)
  - `creates OPERATOR without azureObjectId with a one-time setup code`: 201, `setupCode` ตรง `/^[A-Z2-9]{4}-[A-Z2-9]{4}$/`, `setupCodeExpiresAt` ≈ now + 72 ชม. (±1 นาที) · `GET /users/:id` ไม่มี key `setupCode`, `passwordSetup.state === 'pending'`
  - `creates with azureObjectId without a code`: `setupCode === null`, state `none`
  - `password on create / patch of a web role answers PASSWORD_SELF_SERVICE` (ทั้ง OPERATOR และเปลี่ยน role จาก SUPER_ADMIN เป็น ADMIN พร้อม password) · ข้อความ = ของ role เว็บ
  - `SUPER_ADMIN can still set a SUPER_ADMIN password`: POST role `SUPER_ADMIN` + password ⇒ 201 แล้ว login ได้
  - `issue keeps the old password`: `POST /:id/setup-code` ⇒ 200 + รหัส · login ด้วยรหัสเดิมยังได้ · `availableActions` มี `issue-setup-code`
  - `issue on TEAM_LEADER / SUPER_ADMIN answers SETUP_CODE_NOT_APPLICABLE` (actor SUPER_ADMIN) · `ADMIN issuing for a SUPER_ADMIN answers 404`
  - `changing role to TEAM_LEADER drops a pending code`: หลัง patch ⇒ `SetupCodeHash` null ใน DB
  - `audit rows hold no code`: `AuditLogs` ของ `CREATE_USER` / `ISSUE_SETUP_CODE` ของ user นี้ ⇒ `"Changes"::text` ไม่มีค่ารหัส (ไม่ว่าจะมีหรือไม่มีขีด)
  - `expired code shows expired`: `update "Users" set "SetupCodeExpiresAt" = now() - interval '1 minute'`, `PasswordHash` null ⇒ state `expired`
- [x] **Step 2: รัน ⇒ FAIL** (`npx vitest run --config vitest.integration.config.ts src/modules/users/setup-code`)
- [x] **Step 3: Implement** ตาม Interfaces · `passwordSelfService(kind: 'web' | 'mobile')` แทนตัวเดิม · `columns` เพิ่ม `SetupCodeExpiresAt` · `availableUserActions` รับ `roleCode` เดิม · แก้ `admin-protection.test.ts` ให้ครอบ `issue-setup-code`
- [x] **Step 4:** แก้ int test เดิมที่ POST / PATCH role เว็บพร้อม `password` (users.int-test.ts บรรทัด ~77, 103, 131, 279, 330, 340, 393, 498 · company-admin.int-test.ts ~129) ให้ไม่ส่ง password (หรือคาด 400 ในเคส reset password ~279 ที่เปลี่ยนเป็นเคส `PASSWORD_SELF_SERVICE`) · เคสที่ต้อง login ต่อให้ตั้ง hash ด้วย SQL ตรงแบบที่ไฟล์ทำอยู่แล้ว
- [x] **Step 5: รัน ⇒ PASS** ทั้งโฟลเดอร์ `src/modules/users`

### Task 4: ฝั่งผู้ใช้ — `POST /auth/setup-password`

**Files:**
- Create: `server/src/modules/users/setup-code/setup-password.controller.ts`, `setup-code/dto/setup-password.dto.ts`
- Modify: `setup-code.service.ts`, `users.module.ts`, `session-revocation.notifier.ts`, `common/rate-limit/rate-limit-specs.ts` (+ test), `server/.env.example`, `common/auth/route-guard-coverage.int-test.ts` ถ้า pin รายการ `@Public`
- Test: `server/src/modules/users/setup-code/setup-password.int-test.ts`

**Interfaces:**
- Consumes: Task 1–3
- Produces:
  - `SetupPasswordDto { username: string (trim, 1–50); setupCode: string (1–40); newPassword: string (Length 10–200, ข้อความ 'รหัสผ่านใหม่ต้องยาว 10–200 ตัวอักษร') }`
  - `SetupCodeService.setPassword(dto: SetupPasswordDto): Promise<void>`
  - `RateLimitName` เพิ่ม `'auth-setup'` ⇒ `{ limit: positiveInt(env.AUTH_SETUP_RATE_LIMIT_PER_HOUR, 10), windowSeconds: HOUR }`
  - `@Controller('auth')` `@Public()` `@RateLimit('auth-setup')` `@Post('setup-password')` `@HttpCode(204)` (ไม่มี `@Audit`) · Swagger `ApiErrorResponses({ 400: 'VALIDATION_FAILED · SETUP_CODE_INVALID', 429: 'TOO_MANY_REQUESTS' })`

ลำดับใน `setPassword` (transaction เดียว):
1. `normalizeUsername` ⇒ select แถว `IsDeleted = false` join `Roles` `FOR UPDATE` ของ `Users`
2. ไม่พบ / `!setupCodeApplies` / hash null / หมดอายุ ⇒ verify กับ dummy hash (เก็บ promise ไว้แบบ `AuthService.dummyHash`) แล้ว throw `SETUP_CODE_INVALID`
3. `verifyPassword(hash, normalizeSetupCode(code))` ผิด ⇒ `Attempts + 1`; ถึง 5 ⇒ ล้าง 3 คอลัมน์ · commit การนับ แล้ว throw (ทำ update ใน transaction แล้ว throw หลัง commit — ห้าม throw ใน transaction เพราะจะ rollback การนับ)
4. ถูก ⇒ set `PasswordHash`, ล้าง 3 คอลัมน์, `FailedLoginCount = 0`, `LockedUntil = null`, `UpdatedAt` · `tokens.revokeAllForUser(id, tx)`
5. หลัง commit ⇒ `notifier.notify(id, { scope: 'account', reason: REVOKE_REASON.SETUP_PASSWORD })` · เพิ่ม key ใหม่ใน `REVOKE_REASON` (`modules/users/session-revocation.notifier.ts`): `SETUP_PASSWORD: 'ตั้งรหัสผ่านใหม่ด้วยรหัสตั้งค่าแล้ว เข้าสู่ระบบด้วยรหัสผ่านใหม่'` (ผู้ใช้ตัดสิน 2026-12-16 แทน `PASSWORD_RESET` ใน spec §6.2 ข้อ 4 ที่เขียนว่าผู้ดูแลเป็นคนตั้ง)
6. audit ผ่าน `AuditWriterService.write({ action: 'SETUP_PASSWORD', resourceType: 'Users', resourceId, userId, actorUsername: username, actorRole, result, changes: { reason } })` · `reason` ∈ `unknown-user` · `not-applicable` · `no-code` · `expired` · `wrong-code` · `wrong-code-cleared` · สำเร็จไม่มี changes

- [x] **Step 1: เขียน int test ที่ fail** (prefix `t17p_`)
  - `sets the password: new login works, old refresh dies, code is single use` — login ได้ refresh cookie ก่อน · ตั้งรหัส ⇒ 204 · gateway ที่บันทึก push (`recordingGateway()`) ได้ `session:revoked` ที่ `reason` = `REVOKE_REASON.SETUP_PASSWORD` · `/auth/login` ด้วยรหัสใหม่ 200 · `/auth/refresh` ด้วย cookie เดิม 401 · ใช้รหัสเดิมซ้ำ ⇒ 400 `SETUP_CODE_INVALID`
  - `accepts lower case, dashes and whitespace` — ส่ง `' ' + code.toLowerCase() + '\n'` ⇒ 204
  - `answers the same SETUP_CODE_INVALID` สำหรับ: username ไม่มีจริง · รหัสผิด · หมดอายุ (แก้ `SetupCodeExpiresAt` ด้วย SQL) · บัญชี `SUPER_ADMIN` / `TEAM_LEADER` ที่ใส่ hash ด้วย SQL · บัญชีที่ soft delete · ทุกเคส `{ status, code, message }` เท่ากัน
  - `5 wrong codes clear it` — ผิด 5 ครั้งแล้วรหัสถูก ⇒ 400 · `SetupCodeHash` null
  - `re-issue voids the old code`
  - `suspended account can set it but login still says ACCOUNT_DISABLED`
  - `concurrent use succeeds once` — `Promise.all` สองคำขอรหัสเดียวกัน ⇒ status เรียงได้ `[204, 400]`
  - `audit SETUP_PASSWORD holds no code or password`
  - rate limit: ใน `rate-limit-specs.test.ts` ⇒ `rateLimitSpec('auth-setup', {})` = `{ limit: 10, windowSeconds: 3600 }` และ env override
- [x] **Step 2: รัน ⇒ FAIL**
- [x] **Step 3: Implement** + `.env.example` เพิ่ม `# AUTH_SETUP_RATE_LIMIT_PER_HOUR=10` พร้อมคำอธิบายแบบบรรทัด `AUTH_BINDING`
- [x] **Step 4: รัน ⇒ PASS** ทั้ง `src/modules/users`, `src/common/rate-limit`, `route-guard-coverage.int-test.ts`

### Task 5: Client หน้า ผู้ใช้ระบบ

**Files:**
- Create: `client/src/features/users/components/SetupCodeDialog.tsx` (+ test), `client/src/features/users/passwordSetup.ts` (+ test)
- Modify: `users.api.ts` (+ test), `userForm.ts` (+ test), `components/UserFormDialog.tsx` (+ test), `UsersPage.tsx` (+ test), `i18n/locales/{th,en}/users.ts`

**Interfaces:**
- Consumes: API ของ Task 3
- Produces:
  - zod: `passwordSetupSchema = z.object({ state: z.enum(['set','pending','expired','none']), expiresAt: z.string().nullable() })`, ใน `userSchema` เป็น `.nullable().default(null)` · `actionSchema` เพิ่ม `'issue-setup-code'` · `createdUserSchema = userSchema.extend({ setupCode: z.string().nullable().default(null), setupCodeExpiresAt: z.string().nullable().default(null) })`
  - `usersApi.create(...)` คืน `CreatedUser` · `usersApi.issueSetupCode(id: string): Promise<{ setupCode: string; setupCodeExpiresAt: string }>`
  - `passwordApplies(values)` ⇒ `values.roleCode === 'SUPER_ADMIN'`
  - `passwordSetupBadge(view: PasswordSetupView | null): { tone: 'warning' | 'destructive'; key: TranslationKey; at: string | null } | null` — `pending` ⇒ warning `users.setup.pending` · `expired` ⇒ destructive `users.setup.expired` · อื่น null
  - `<SetupCodeDialog code={string} expiresAt={string} username={string} onClose={() => void} />` — ไม่ปิดเมื่อคลิกนอก / กด Esc (`onInteractOutside` / `onEscapeKeyDown` preventDefault) · ปุ่มเดียวปิด "บันทึกรหัสแล้ว"

ข้อความ th (en แปลตาม):
- `users.setup.dialogTitle` "รหัสตั้งค่ารหัสผ่าน" · `users.setup.dialogBody` "ส่งรหัสนี้ให้ {name} ใช้ตั้งรหัสผ่านที่หน้าเข้าสู่ระบบ" · `users.setup.expires` "หมดอายุ {time}" · `users.setup.onceWarning` "รหัสนี้แสดงครั้งเดียว ปิดแล้วดูอีกไม่ได้" · `users.setup.copy` "คัดลอก" · `users.setup.copied` "คัดลอกแล้ว" · `users.setup.done` "บันทึกรหัสแล้ว"
- `users.setup.issue` "ออกรหัสตั้งค่ารหัสผ่าน" · `users.setup.issueConfirmTitle` "ออกรหัสตั้งค่ารหัสผ่าน" · `users.setup.issueConfirmBody` "ออกรหัสใหม่ให้ {name} รหัสเดิมของผู้ใช้ยังใช้ได้จนกว่าจะตั้งรหัสใหม่ รหัสตั้งค่าที่เคยออกจะใช้ไม่ได้" · `users.setup.issueFailed` "ออกรหัสตั้งค่าไม่สำเร็จ"
- `users.setup.pending` "รอตั้งรหัสผ่าน" (tooltip `users.setup.pendingUntil` "หมดอายุ {time}") · `users.setup.expired` "รหัสตั้งค่าหมดอายุ"

- [x] **Step 1: เขียน test ที่ fail**
  - `userForm.test.ts`: `passwordApplies` true เฉพาะ `SUPER_ADMIN` · `validateUserForm({...roleCode:'OPERATOR', password:''}, { requirePassword: true })` ไม่มี error password · `toCreatePayload` ของ OPERATOR ไม่มี key `password` แม้ค่ามี
  - `passwordSetup.test.ts`: 4 state ⇒ badge ตามตาราง
  - `users.api.test.ts`: parse response ที่ไม่มี `passwordSetup` ได้ (default null) · `issueSetupCode` POST `/users/1/setup-code`
  - `SetupCodeDialog.test.tsx`: แสดง `ABCD-EFGH` + วันหมดอายุ · คลิกคัดลอกเรียก `navigator.clipboard.writeText('ABCD-EFGH')` · กด Escape แล้ว dialog ยังอยู่ · กด "บันทึกรหัสแล้ว" เรียก `onClose`
  - `UserFormDialog.test.tsx`: สร้าง OPERATOR ไม่มีช่องรหัสผ่าน · response มี `setupCode` ⇒ แสดง `SetupCodeDialog` (ฟอร์มไม่ปิดทันที แต่เปลี่ยนเป็น dialog รหัส) · response `setupCode: null` ⇒ ปิดตามเดิม · SUPER_ADMIN เลือก role SUPER_ADMIN ยังเห็นช่องรหัสผ่าน
  - `UsersPage.test.tsx`: แถวที่มี `issue-setup-code` มีเมนู "ออกรหัสตั้งค่ารหัสผ่าน" ⇒ confirm ⇒ เรียก API ⇒ เห็นรหัส · badge "รอตั้งรหัสผ่าน" ขึ้นในแถว `pending`
- [x] **Step 2: รัน ⇒ FAIL** (`cd client; npx vitest run src/features/users`)
- [x] **Step 3: Implement** — badge วางข้าง `MobileAccessBadges` ใช้ `StatusBadge` + `title` เป็น tooltip · เมนูแถวทำแบบ `reset-access` (confirm dialog เดิม) · หลังออกรหัส invalidate `['users']`
- [x] **Step 4: รัน ⇒ PASS** + `npm run typecheck`

### Task 6: Client หน้า `/setup-password` + ลิงก์จากหน้า login

**Files:**
- Create: `client/src/features/auth/SetupPasswordPage.tsx` (+ test)
- Modify: `auth.api.ts` (+ test), `LoginPage.tsx` (+ test), `app/router.tsx` (+ `router.test.tsx`), `i18n/locales/{th,en}/auth.ts` (หรือไฟล์ locale ของ auth ที่มีอยู่)

**Interfaces:**
- Produces:
  - `authApi.setupPassword(body: { username: string; setupCode: string; newPassword: string }): Promise<void>`
  - route สาธารณะ `/setup-password` (lazy แบบ `/login`, `HydrateFallback: LoginPageLoading`)
  - หน้า login อ่าน `location.state?.username` (string) เป็นค่าเริ่มต้นของช่องชื่อผู้ใช้
  - หลังสำเร็จ `navigate('/login', { replace: true, state: { username } })`

ข้อความ th: `auth.setupLink` "ตั้งรหัสผ่านด้วยรหัสตั้งค่า" · `auth.setup.title` "ตั้งรหัสผ่าน" · `auth.setup.description` "กรอกรหัสตั้งค่าที่ได้จากผู้ดูแลระบบ" · `auth.setup.code` "รหัสตั้งค่า" · `auth.setup.newPassword` "รหัสผ่านใหม่" · `auth.setup.confirmPassword` "ยืนยันรหัสผ่านใหม่" · `auth.setup.mismatch` "รหัสผ่านทั้งสองช่องไม่ตรงกัน" · `auth.setup.short` "รหัสผ่านต้องยาวอย่างน้อย 10 ตัวอักษร" · `auth.setup.submit` "ตั้งรหัสผ่าน" · `auth.setup.done` "ตั้งรหัสผ่านแล้ว เข้าสู่ระบบด้วยรหัสผ่านใหม่" · `auth.setup.tooMany` "ลองหลายครั้งเกินไป รอสักครู่แล้วลองใหม่" · `auth.setup.back` "กลับไปหน้าเข้าสู่ระบบ"

- [x] **Step 1: เขียน test ที่ fail**
  - `SetupPasswordPage.test.tsx`: รหัสผ่านสองช่องไม่ตรง ⇒ แสดง mismatch และไม่เรียก API · ส่งสำเร็จ ⇒ เรียก `setupPassword` ด้วย `setupCode` ตามที่พิมพ์ (normalize ทำที่ server) แล้วไป `/login` พร้อม state username · server ตอบ 400 `SETUP_CODE_INVALID` ⇒ แสดง message ของ server · 429 ⇒ แสดง `auth.setup.tooMany`
  - `LoginPage.test.tsx`: มีลิงก์ "ตั้งรหัสผ่านด้วยรหัสตั้งค่า" ไป `/setup-password` เมื่อ password login เปิด · ไม่มีเมื่อ `passwordLogin.enabled === false` · state `{ username: 'bob' }` ⇒ ช่องชื่อผู้ใช้เป็น `bob`
  - `router.test.tsx`: `/setup-password` เปิดได้โดยไม่ login
- [x] **Step 2: รัน ⇒ FAIL**
- [x] **Step 3: Implement** ด้วย `LoginPageLayout`, `Field` / `Input` / `PasswordInput` เดิม · toast ด้วย `actionToast.success`
- [x] **Step 4: รัน ⇒ PASS** + `npm run typecheck` + `npm run lint`

### Task 7: เอกสาร

**Files:** `docs/blueprint/04-database-design.md` (Users 3 คอลัมน์ + CK) · `05-api-design.md` (2 endpoint, 3 error, `auth-setup`, `passwordSetup`, action `issue-setup-code`, audit `ISSUE_SETUP_CODE` / `SETUP_PASSWORD`) · `06-frontend-architecture.md` (หน้า ผู้ใช้ระบบ, route `/setup-password`) · `09-risks-open-questions.md` (DL117 ⇒ "ทำแล้ว 2026-12-16 — plan นี้, migration `0022_web_setup_code`") · `README.md` · `docs/runbooks/local-dev.md` (seed ยังตั้งรหัสผ่านได้, วิธีทดสอบ flow) · `CLAUDE.md` (migration list + bullet DL117)

- [x] **Step 1:** แก้ทุกไฟล์ข้างบนด้วยชื่อเดียวกับโค้ด
- [x] **Step 2:** `grep -rn "SetupCode\|setup-password\|auth-setup" docs CLAUDE.md` ⇒ ทุก Part ที่อ้างใช้ชื่อตรงกัน

### Task 8: ตรวจทั้งหมด

- [x] **Step 1:** server `npm run ci` ใน Docker (lint + typecheck + unit + integration) ⇒ ผ่านทั้งหมด
- [x] **Step 2:** client `npm run build`, `npm test`, `npm run lint` ⇒ ผ่าน
- [x] **Step 3:** เบราว์เซอร์ (api + client dev บน `bwc` ที่ migrate แล้ว): login `admin` ⇒ สร้าง OPERATOR ⇒ เห็น dialog รหัส + คัดลอก ⇒ badge "รอตั้งรหัสผ่าน" ⇒ logout ⇒ `/setup-password` ตั้งรหัส ⇒ กลับ `/login` พร้อม username ⇒ login ด้วยรหัสใหม่ได้ · ลองรหัสผิดเห็นข้อความ server · screenshot เป็นหลักฐาน
- [x] **Step 4:** ลบบัญชีทดสอบที่สร้างใน `bwc` ผ่านหน้าเว็บ (soft delete)
