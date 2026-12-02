# หน้า แจ้งเตือน (alert อย่างเดียว) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ผู้ใช้ web เห็น alert ที่ตัวเองมีสิทธิ์ รู้ทันทีเมื่อเกิดใหม่ (toast + ระฆัง) และกด รับทราบ / ปิดเรื่อง ได้ที่ `/notifications`

**Architecture:** ขยาย module `server/src/modules/alerts` ด้วย audience ต่อชนิด alert (`admin` / `operator`), `AlertPublisher` (push ตาม audience), `AlertsService` + `AlertsController` (list / counts / ack / resolve) · client feature ใหม่ `client/src/features/alerts` (หน้า, hooks, realtime bridge) + ระฆังใน `AppHeader`

**Tech Stack:** NestJS 11 + Drizzle + class-validator + Vitest (server) · React + TanStack Query + react-router + sonner + Vitest/Testing Library (client)

**Spec:** `docs/superpowers/specs/2026-12-02-alerts-page-design.md`

## Global Constraints

- ห้ามเขียน comment ในโค้ด (`server/`, `client/` ทุกไฟล์ `.ts` / `.tsx` / `.css`) — CLAUDE.md "Code comments: banned"
- ห้าม `git add` / `commit` / `stash` / `reset` — ผู้ใช้ commit เอง (ทุก task จบที่ "ไม่ commit")
- ข้อความที่ถึง client เป็นไทย · log / console เป็นอังกฤษ
- JSON camelCase · id เป็น string · เวลาเป็น ISO · list ใช้ envelope `{ data, page, pageSize, total }`
- error body `{ statusCode, code, message, details?, correlationId }` ผ่าน `AppException(status, code, message, details?)`
- endpoint ทุกตัวมี `@RequirePermission` · ตัวที่เปลี่ยนข้อมูลมี `@Audit`
- push realtime หลัง UPDATE สำเร็จเท่านั้น · push ล้มเหลว = log warning ไม่ทำให้ request ล้ม
- ผู้ใช้ที่ไม่ใช่ `SUPER_ADMIN` ไม่เห็น alert ชนิด `admin` และไม่เห็นชื่อบัญชี `SUPER_ADMIN` (แสดง "ทีมผู้พัฒนาระบบ")
- UI ไม่บอกที่มาของข้อมูล (DL64) · target ≥ 44 px บนจอสัมผัส · จอ 375 px ไม่มี scroll แนวนอน

## Review Focus

1. **สองคนกด รับทราบ ใบเดียวกันพร้อมกัน** — คนหนึ่งได้ 200 อีกคนได้ 409 `ALERT_STATE_CONFLICT` ไม่ใช่ 500 และแถวมีผู้กดคนเดียว (Task 3 test `concurrent acks`)
2. **`ADMIN` / `OPERATOR` เดา id ของ alert ชนิด `admin`** — ได้ 404 `ALERT_NOT_FOUND` ทั้ง ack และ resolve ไม่ใช่ 409 หรือ 403 ที่บอกว่ามีอยู่ (Task 3 test `hidden alert is 404`)
3. **ชื่อผู้กดที่เป็น `SUPER_ADMIN` ถึงผู้ใช้ role อื่น** — ได้ "ทีมผู้พัฒนาระบบ" ไม่ใช่ชื่อจริง (Task 1 test `actorName hides super admin`)
4. **Socket หลุดแล้วต่อกลับ / ระบบปิด alert เองตอนผู้ใช้เปิดหน้า** — ตัวเลขระฆังและรายการ refetch เองหลังต่อกลับ และหลังได้ `alert:changed` (Task 4 test `reconnect invalidates alerts`)
5. **ปิดเรื่องรายการสุดท้ายของหน้าสุดท้าย / URL `?status=abc`** — หน้าเลื่อนกลับไปหน้าที่มีข้อมูล และ status ที่ไม่รู้จักใช้แท็บ ใหม่ (Task 5 tests `clamps page`, `unknown status falls back`)

---

## File Structure

Server (`server/src/`)
- Modify `modules/alerts/alert-types.ts` — `AlertAudience`, `ALERT_AUDIENCE`, `visibleAlertTypes`
- Create `modules/alerts/alert.view.ts` (+ `alert.view.test.ts`) — pure mapping แถว → JSON, ชื่อผู้กด, `availableActions`
- Create `modules/alerts/alert-publisher.service.ts` (+ `alert-publisher.test.ts`) — เลือก room ตาม audience แล้ว emit
- Modify `modules/alerts/alert-writer.service.ts` + `alert-writer.int-test.ts` — ใช้ publisher · `resolve()` ส่ง `alert:changed`
- Create `modules/alerts/dto/query-alerts.dto.ts`, `modules/alerts/alerts.service.ts`, `modules/alerts/alerts.controller.ts`, `modules/alerts/alerts.int-test.ts`
- Modify `modules/alerts/alerts.module.ts`
- Modify `test/int-helpers.ts` — `dropTestUsers` ล้าง `Alerts.AcknowledgedBy` / `ResolvedBy`

Client (`client/src/`)
- Create `features/alerts/alerts.api.ts`, `features/alerts/alertQueries.ts`, `features/alerts/alertView.ts` (+ test), `features/alerts/AlertRealtimeBridge.tsx` (+ test), `features/alerts/AlertsPage.tsx` (+ test), `features/alerts/AlertListItem.tsx`
- Create `components/layout/AlertBell.tsx` (+ test) · Modify `components/layout/AppHeader.tsx`, `components/AppLayout.tsx`
- Modify `components/ui/action-toast.tsx` (+ test) — tone `alert` + ปุ่ม action
- Modify `app/nav.ts`, `app/routeAccess.ts`, `app/router.tsx` + tests (`nav.test.ts`, `routeAccess.test.ts`, `router.test.tsx`)
- Create `i18n/locales/th/alerts.ts`, `i18n/locales/en/alerts.ts` · Modify both `index.ts`

Docs
- `docs/blueprint/` Part 4, 5, 6, 8, 9, README · `CLAUDE.md`

---

### Task 1: Audience และ view ของ alert (pure)

**Files:**
- Modify: `server/src/modules/alerts/alert-types.ts`
- Create: `server/src/modules/alerts/alert.view.ts`
- Test: `server/src/modules/alerts/alert.view.test.ts`

**Interfaces:**
- Produces:
  - `type AlertAudience = 'admin' | 'operator'`
  - `const ALERT_AUDIENCE: Record<AlertType, AlertAudience>` = `{ 13: 'admin' }`
  - `function audienceOf(alertType: number, audience?: Readonly<Record<number, AlertAudience>>): AlertAudience` — ชนิดที่ไม่อยู่ใน map ⇒ `'admin'`
  - `function visibleAlertTypes(roleCode: string, audience?: Readonly<Record<number, AlertAudience>>): number[]` — `SUPER_ADMIN` ⇒ ทุกชนิดใน map · อื่น ⇒ เฉพาะ `'operator'` · เรียงจากน้อยไปมาก
  - `const SUPER_ADMIN_ACTOR_LABEL = 'ทีมผู้พัฒนาระบบ'`
  - `type AlertActor = { firstName: string | null; lastName: string | null; username: string; roleCode: string } | null`
  - `type AlertViewer = { roleCode: string; permissions: readonly string[] }`
  - `type AlertAction = 'acknowledge' | 'resolve'`
  - `type AlertRecord = { id: bigint; alertType: number; severity: number; status: number; title: string | null; message: string | null; deviceId: bigint | null; deviceCode: string | null; deviceName: string | null; occurredAt: Date; acknowledgedAt: Date | null; acknowledgedBy: AlertActor; resolvedAt: Date | null; resolvedBy: AlertActor }`
  - `type AlertRow = { id: string; alertType: number; severity: number; status: number; title: string; message: string; device: { id: string; code: string | null; name: string | null } | null; occurredAt: string; acknowledgedAt: string | null; acknowledgedBy: { name: string } | null; resolvedAt: string | null; resolvedBy: { name: string } | null; resolvedBySystem: boolean; availableActions: AlertAction[] }`
  - `function actorName(actor: AlertActor, viewer: AlertViewer): { name: string } | null`
  - `function alertActions(status: number, viewer: AlertViewer): AlertAction[]`
  - `function toAlertRow(record: AlertRecord, viewer: AlertViewer): AlertRow`

- [ ] **Step 1: Write failing tests in `alert.view.test.ts`**

```ts
const operatorOnly = { 13: 'admin', 4: 'operator', 9: 'operator' } as const;

it('visibleAlertTypes gives super admin every type', () =>
  expect(visibleAlertTypes('SUPER_ADMIN', operatorOnly)).toEqual([4, 9, 13]));
it('visibleAlertTypes gives other roles operator types only', () => {
  expect(visibleAlertTypes('ADMIN', operatorOnly)).toEqual([4, 9]);
  expect(visibleAlertTypes('VIEWER', operatorOnly)).toEqual([4, 9]);
});
it('visibleAlertTypes with the real map hides alert 13 from ADMIN', () =>
  expect(visibleAlertTypes('ADMIN')).toEqual([]));
it('audienceOf treats an unknown type as admin', () => expect(audienceOf(99, operatorOnly)).toBe('admin'));

const superViewer = { roleCode: 'SUPER_ADMIN', permissions: [] };
const operator = { roleCode: 'OPERATOR', permissions: ['alerts:view', 'alerts:manage'] };
const viewer = { roleCode: 'VIEWER', permissions: ['alerts:view'] };
const superActor = { firstName: 'Dev', lastName: 'Ops', username: 'admin', roleCode: 'SUPER_ADMIN' };

it('actorName hides super admin', () => {
  expect(actorName(superActor, operator)).toEqual({ name: 'ทีมผู้พัฒนาระบบ' });
  expect(actorName(superActor, superViewer)).toEqual({ name: 'Dev Ops' });
});
it('actorName falls back to username and null', () => {
  expect(actorName({ firstName: null, lastName: null, username: 'op1', roleCode: 'OPERATOR' }, viewer)).toEqual({ name: 'op1' });
  expect(actorName(null, viewer)).toBeNull();
});
it('alertActions follow status and alerts:manage', () => {
  expect(alertActions(1, operator)).toEqual(['acknowledge', 'resolve']);
  expect(alertActions(2, operator)).toEqual(['resolve']);
  expect(alertActions(3, operator)).toEqual([]);
  expect(alertActions(1, viewer)).toEqual([]);
  expect(alertActions(1, superViewer)).toEqual(['acknowledge', 'resolve']);
});
it('toAlertRow maps ids, dates, device and resolvedBySystem', () => {
  const row = toAlertRow({ id: 7n, alertType: 13, severity: 2, status: 3, title: null, message: 'm',
    deviceId: 5n, deviceCode: 'SIM-0005', deviceName: 'กล้อง 5', occurredAt: new Date('2026-12-02T03:00:00Z'),
    acknowledgedAt: null, acknowledgedBy: null, resolvedAt: new Date('2026-12-02T04:00:00Z'), resolvedBy: null }, superViewer);
  expect(row).toMatchObject({ id: '7', title: '', device: { id: '5', code: 'SIM-0005', name: 'กล้อง 5' },
    occurredAt: '2026-12-02T03:00:00.000Z', resolvedBySystem: true, availableActions: [] });
});
```

- [ ] **Step 2: Run** `cd server; npx vitest run src/modules/alerts/alert.view.test.ts` — Expected: FAIL (module / exports missing)

- [ ] **Step 3: Implement** the exports above in `alert-types.ts` (audience + `audienceOf` + `visibleAlertTypes`) and `alert.view.ts` (the rest). `resolvedBySystem` = `status === 3 && resolvedBy === null`. `device` = null when `deviceId` is null. Name = `[firstName, lastName]` joined with a space and trimmed, else `username`.

- [ ] **Step 4: Run** same command — Expected: PASS · then `npm run lint` and `npm run typecheck` pass

- [ ] **Step 5: ไม่ commit** (ผู้ใช้ commit เอง)

---

### Task 2: `AlertPublisher` + writer ส่ง `alert:changed` เมื่อระบบปิดเอง

**Files:**
- Create: `server/src/modules/alerts/alert-publisher.service.ts`
- Test: `server/src/modules/alerts/alert-publisher.test.ts`
- Modify: `server/src/modules/alerts/alert-writer.service.ts`, `server/src/modules/alerts/alert-writer.int-test.ts`, `server/src/modules/alerts/alerts.module.ts`, `server/src/test/int-helpers.ts`

**Interfaces:**
- Consumes: `audienceOf` (Task 1), `ALERTS_ROOM` / `userRoom` (`modules/realtime/realtime-rooms.ts`), `RealtimeGateway.bus`
- Produces:
  - `type AlertChangedEvent = { alertId: string; alertType: number; status: 2 | 3 }` · ย้าย `type AlertNewEvent` จาก `alert-writer.service.ts` มาไว้ไฟล์นี้ (writer import จาก publisher — ไม่มี import วน)
  - `function alertRooms(audience: AlertAudience, superAdminIds: readonly (bigint | string)[]): string[]` — `'admin'` ⇒ `user:{id}` ของแต่ละคน · `'operator'` ⇒ `['alerts']`
  - `class AlertPublisher { constructor(@Inject(DRIZZLE) db: DrizzleDB, realtime: RealtimeGateway); publish(alertType: number, event: 'alert:new' | 'alert:changed', payload: AlertNewEvent | AlertChangedEvent): Promise<void> }` — query SUPER_ADMIN ที่ active (query เดิมจาก `pushToAdmins`) เฉพาะเมื่อ audience เป็น `'admin'` · bus null ⇒ return · error ⇒ `Logger.warn` (อังกฤษ) ไม่ throw
  - `AlertWriterService` constructor เปลี่ยนเป็น `(db: DrizzleDB, publisher: AlertPublisher)` · `raise()` ใช้ `publisher.publish(type, 'alert:new', …)` · `resolve(dedupeKey)` `RETURNING Id, AlertType` แล้ว publish `'alert:changed'` `{ alertId, alertType, status: 3 }` ต่อแถว · คืนจำนวนแถวเหมือนเดิม
  - `AlertsModule` providers: `AlertPublisher`, `AlertWriterService` · exports: ทั้งสอง

- [ ] **Step 1: Write failing tests**
  - `alert-publisher.test.ts`: `alertRooms('admin', [1n, '2'])` ⇒ `['user:1', 'user:2']` · `alertRooms('operator', [1n])` ⇒ `['alerts']` · `alertRooms('admin', [])` ⇒ `[]`
  - `alert-writer.int-test.ts`: เปลี่ยน `writer()` ให้สร้าง `new AlertWriterService(db, new AlertPublisher(db, recorder.gateway as unknown as RealtimeGateway))` · test ใหม่ `resolve pushes alert:changed to each active SUPER_ADMIN`: raise → ล้าง `emits` → `resolve(dedupeKey)` ⇒ มี emit `[ 'user:<admin>', 'alert:changed', { alertId, alertType: 13, status: 3 } ]` และไม่มีถึง `admin_off` / `viewer`

- [ ] **Step 2: Run** `npx vitest run src/modules/alerts/alert-publisher.test.ts` (FAIL) และ `npx vitest run --config vitest.integration.config.ts src/modules/alerts/alert-writer.int-test.ts` (FAIL)

- [ ] **Step 3: Implement** publisher, writer change, module providers/exports · `dropTestUsers` เพิ่มก่อนลบ `Users`: `update "Alerts" set "AcknowledgedBy" = null where "AcknowledgedBy" in ids` และแบบเดียวกันกับ `"ResolvedBy"`

- [ ] **Step 4: Run** ทั้งสองคำสั่ง + `npx vitest run --config vitest.integration.config.ts src/modules/devices` (DeviceSync ยังเขียน / ปิด alert 13 ได้) — Expected: PASS

- [ ] **Step 5: ไม่ commit**

---

### Task 3: `GET /alerts`, `GET /alerts/counts`, `POST /alerts/:id/ack`, `POST /alerts/:id/resolve`

**Files:**
- Create: `server/src/modules/alerts/dto/query-alerts.dto.ts`, `server/src/modules/alerts/alerts.service.ts`, `server/src/modules/alerts/alerts.controller.ts`
- Modify: `server/src/modules/alerts/alerts.module.ts` (controllers + `AlertsService`)
- Test: `server/src/modules/alerts/alerts.int-test.ts`

**Interfaces:**
- Consumes: Task 1 (`visibleAlertTypes`, `toAlertRow`, `AlertRecord`, `AlertRow`), Task 2 (`AlertPublisher.publish`), `paged()` (`common/http/paged.ts`), `PageQueryDto`, `AuthUser`, `AppException`
- Produces:
  - `class QueryAlertsDto extends PageQueryDto { status?: 1 | 2 | 3 }` (`@IsOptional() @Type(() => Number) @IsIn([1, 2, 3])`)
  - `class AlertsService { list(query: QueryAlertsDto, viewer: AuthUser): Promise<Paged<AlertRow>>; counts(viewer: AuthUser): Promise<{ new: number; acknowledged: number }>; acknowledge(id: string, viewer: AuthUser): Promise<AlertRow>; resolve(id: string, viewer: AuthUser): Promise<AlertRow> }` — constructor `(db: DrizzleDB, publisher: AlertPublisher)`
  - Controller `@Controller('alerts')`: `GET ''` + `GET 'counts'` (`@RequirePermission('alerts:view')`, ไม่ audit) · `POST ':id/ack'` (`@RequirePermission('alerts:manage')`, `@Audit('ACKNOWLEDGE_ALERT', 'Alerts')`, `@HttpCode(200)`) · `POST ':id/resolve'` (`alerts:manage`, `@Audit('RESOLVE_ALERT', 'Alerts')`, `@HttpCode(200)`)
  - Errors: `new AppException(404, 'ALERT_NOT_FOUND', 'ไม่พบการแจ้งเตือน')` · `new AppException(409, 'ALERT_STATE_CONFLICT', 'การแจ้งเตือนนี้ถูกเปลี่ยนสถานะแล้ว', { status })`

**กติกา service**
- visible types ว่าง ⇒ list `{ data: [], page, pageSize, total: 0 }` / counts `{ new: 0, acknowledged: 0 }` / ack, resolve ⇒ 404 โดยไม่ query
- id ไม่ตรง `/^[1-9]\d{0,17}$/` ⇒ 404 `ALERT_NOT_FOUND`
- list: กรอง `AlertType IN visible` (+ `Status = status` ถ้ามี) · เรียง `OccurredAt DESC, Id DESC` · join `Devices` (left) และ `Users` + `Roles` สองชุดด้วย `alias()` ของ `drizzle-orm/pg-core` สำหรับผู้รับทราบ / ผู้ปิด · map ผ่าน `toAlertRow`
- counts: query เดียว `count(*) filter (where Status = 1)`, `… = 2`
- ack: `UPDATE … SET Status = 2, AcknowledgedAt = now(), AcknowledgedBy = viewer.id WHERE Id = id AND Status = 1 AND AlertType IN visible RETURNING Id, AlertType` · resolve: `SET Status = 3, ResolvedAt = now(), ResolvedBy = viewer.id WHERE … Status IN (1, 2) …` · ไม่โดนแถว ⇒ select แถว (เงื่อนไข visible): ไม่พบ ⇒ 404 · พบ ⇒ 409 พร้อม `{ status }` · สำเร็จ ⇒ `publisher.publish(type, 'alert:changed', { alertId, alertType, status })` แล้วคืนแถวที่อ่านใหม่ผ่าน `toAlertRow`

- [ ] **Step 1: Write failing tests in `alerts.int-test.ts`** (prefix ผู้ใช้ `t9a_`, ผู้ใช้ `SUPER_ADMIN` / `ADMIN` / `OPERATOR` / `VIEWER` ผ่าน `createTestUsers` + `bearerFor` · `beforeEach` `resetDevices` แล้ว insert กล้อง `T9A-1` และ alert 13 ผ่าน SQL (`Status` 1, `DeviceId` กล้องนั้น, `DedupeKey` `13:device:{id}`) · `afterAll` `resetDevices` ก่อน `dropTestUsers`)
  - `super admin lists alert 13 with device and actions` — `GET /api/alerts?status=1` ⇒ 200, `total` 1, แถวมี `device.code` `T9A-1`, `availableActions` `['acknowledge','resolve']`
  - `other roles see nothing` — ADMIN / OPERATOR / VIEWER ⇒ `total` 0 และ `GET /api/alerts/counts` ⇒ `{ new: 0, acknowledged: 0 }`
  - `hidden alert is 404` — ADMIN และ OPERATOR `POST /ack` และ `/resolve` ⇒ 404 `ALERT_NOT_FOUND`
  - `viewer cannot act` — VIEWER `POST /ack` ⇒ 403
  - `ack then resolve` — super ack ⇒ 200 `status` 2, `acknowledgedBy.name` · ack ซ้ำ ⇒ 409 `ALERT_STATE_CONFLICT` `details.status` 2 · resolve ⇒ 200 `status` 3, `resolvedBySystem` false · resolve ซ้ำ ⇒ 409
  - `resolve straight from new keeps acknowledgedAt null`
  - `concurrent acks` — `Promise.all` ack สองครั้ง ⇒ status codes เรียงแล้วเป็น `[200, 409]`
  - `bad id is 404` — `POST /api/alerts/abc/ack` ⇒ 404 `ALERT_NOT_FOUND`
  - `status filter, order and paging` — alert 3 แถว `OccurredAt` ต่างกัน (dedupe key ต่างกัน, กล้องต่างกัน) · `pageSize=2` ⇒ 2 แถวใหม่สุดก่อน, `total` 3 · `status=4` ⇒ 400
  - `counts` — 2 แถวใหม่ + 1 รับทราบ ⇒ `{ new: 2, acknowledged: 1 }`
  - `audited` — หลัง ack / resolve มีแถว `AuditLogs` `Action` `ACKNOWLEDGE_ALERT` / `RESOLVE_ALERT` (ใช้ `eventually`)
  - `pushes alert:changed` — สร้าง `new AlertsService(db, new AlertPublisher(db, recorder.gateway))` เรียก `acknowledge(id, superUser)` ⇒ emit `alert:changed` `{ alertId, alertType: 13, status: 2 }` ถึง `user:<super>`
  - `system-resolved shows resolvedBySystem` — `AlertWriterService.resolve(dedupeKey)` แล้ว `GET ?status=3` ⇒ `resolvedBySystem` true, `resolvedBy` null

- [ ] **Step 2: Run** `npx vitest run --config vitest.integration.config.ts src/modules/alerts/alerts.int-test.ts` — Expected: FAIL (404 route)

- [ ] **Step 3: Implement** DTO, service, controller, module wiring

- [ ] **Step 4: Run** test file — PASS · `npx vitest run --config vitest.integration.config.ts src/common/auth/route-guard-coverage.int-test.ts` — PASS · `npm run lint`, `npm run typecheck` — PASS

- [ ] **Step 5: ไม่ commit**

---

### Task 4: Client data layer, toast และ realtime bridge

**Files:**
- Create: `client/src/features/alerts/alerts.api.ts`, `client/src/features/alerts/alertQueries.ts`, `client/src/features/alerts/AlertRealtimeBridge.tsx`
- Test: `client/src/features/alerts/AlertRealtimeBridge.test.tsx`, `client/src/components/ui/action-toast.test.tsx`
- Modify: `client/src/components/ui/action-toast.tsx`, `client/src/components/AppLayout.tsx`
- Create: `client/src/i18n/locales/th/alerts.ts`, `client/src/i18n/locales/en/alerts.ts` · Modify both `index.ts`

**Interfaces:**
- Produces:
  - `alerts.api.ts`: `type AlertStatus = 1 | 2 | 3` · `type AlertAction = 'acknowledge' | 'resolve'` · `type AlertRow` (รูปเดียวกับ server Task 1) · `type AlertCounts = { new: number; acknowledged: number }` · `alertsApi.list({ status, page, pageSize }): Promise<Paged<AlertRow>>`, `alertsApi.counts(): Promise<AlertCounts>`, `alertsApi.acknowledge(id): Promise<AlertRow>` (`POST /alerts/:id/ack`), `alertsApi.resolve(id): Promise<AlertRow>`
  - `alertQueries.ts`: `const ALERTS_KEY = ['alerts'] as const` · `alertListKey(status, page)` = `['alerts', 'list', status, page]` · `function useAlertCounts(): UseQueryResult<AlertCounts>` — key `['alerts', 'counts']`, `refetchInterval` 60_000, `enabled` = `usePermission('alerts:view')`
  - `actionToast.alert(title: string, description: string | undefined, action: { label: string; onClick: () => void })` — tone ใหม่ `alert` (ไอคอน `TriangleAlert`, สี warning, duration 10_000) · `ActionToastCard` รับ `action?` แล้ววาดปุ่ม `Button` `variant="outline"` `size="sm"`
  - `function AlertRealtimeBridge(): null` — subscribe `alert:new` ⇒ `actionToast.alert(payload.title, payload.message, { label: t('alerts.toast.view'), onClick: () => navigate('/notifications?status=1') })` + `invalidateQueries({ queryKey: ALERTS_KEY })` · `alert:changed` ⇒ invalidate (debounce 500 ms) · `connected` เปลี่ยน false → true ⇒ invalidate · mount ใน `AppLayoutContent` เฉพาะเมื่อ `usePermission('alerts:view')`
  - i18n (ไทย — copy ตาม spec, อังกฤษเลือกเองให้ตรงความหมาย · ต้องผ่าน `parity.test.ts`): `alerts.title` แจ้งเตือน · `alerts.tabs` สถานะการแจ้งเตือน · `alerts.tab.new` ใหม่ · `alerts.tab.acknowledged` รับทราบแล้ว · `alerts.tab.resolved` ปิดแล้ว · `alerts.empty.new` ไม่มีการแจ้งเตือนใหม่ · `alerts.empty.acknowledged` ไม่มีรายการที่รับทราบแล้ว · `alerts.empty.resolved` ไม่มีรายการที่ปิดแล้ว · `alerts.action.acknowledge` รับทราบ · `alerts.action.resolve` ปิดเรื่อง · `alerts.confirm.title` ปิดเรื่องนี้? · `alerts.confirm.description` ปิดแล้วเปิดคืนไม่ได้ ระบบจะไม่แจ้งเรื่องนี้ซ้ำจนกว่าต้นเหตุจะหายไปแล้วเกิดขึ้นใหม่ · `alerts.confirm.cancel` ยกเลิก · `alerts.meta.occurred` เกิดเมื่อ {time} · `alerts.meta.acknowledged` รับทราบโดย {name} เมื่อ {time} · `alerts.meta.resolved` ปิดโดย {name} เมื่อ {time} · `alerts.meta.resolvedBySystem` ระบบปิดเอง เมื่อ {time} · `alerts.meta.camera` กล้อง {code} · {name} · `alerts.severity.1` ข้อมูล · `alerts.severity.2` คำเตือน · `alerts.severity.3` วิกฤต · `alerts.toast.acknowledged` รับทราบแล้ว · `alerts.toast.resolved` ปิดเรื่องแล้ว · `alerts.toast.failed` ทำรายการไม่สำเร็จ · `alerts.toast.view` ดู · `alerts.bell` แจ้งเตือน · `alerts.bellWithCount` แจ้งเตือน มี {count} รายการใหม่ · `alerts.loadFailed` โหลดการแจ้งเตือนไม่สำเร็จ

- [ ] **Step 1: Write failing tests**
  - `action-toast.test.tsx`: `alert tone renders action button` — เรียก `actionToast.alert('t', 'd', { label: 'ดู', onClick })` แล้วคลิกปุ่ม `ดู` ⇒ `onClick` ถูกเรียก
  - `AlertRealtimeBridge.test.tsx` (mock `useRealtime` ให้เก็บ listener และคุม `connected` · spy `queryClient.invalidateQueries`): `alert:new shows a toast and invalidates alerts` · `alert:changed invalidates once after 500 ms for a burst of 3 events` (fake timers) · `reconnect invalidates alerts` (render `connected` false แล้ว rerender true ⇒ invalidate `['alerts']` หนึ่งครั้ง · การ render ครั้งแรกที่ `connected` true ไม่ invalidate)

- [ ] **Step 2: Run** `cd client; npx vitest run src/features/alerts src/components/ui/action-toast.test.tsx` — Expected: FAIL

- [ ] **Step 3: Implement** ตาม Interfaces

- [ ] **Step 4: Run** same + `npx vitest run src/i18n` + `npm run typecheck` — Expected: PASS

- [ ] **Step 5: ไม่ commit**

---

### Task 5: หน้า `/notifications`, route และเมนู

**Files:**
- Create: `client/src/features/alerts/alertView.ts` (+ `alertView.test.ts`), `client/src/features/alerts/AlertListItem.tsx`, `client/src/features/alerts/AlertsPage.tsx`
- Test: `client/src/features/alerts/AlertsPage.test.tsx`
- Modify: `client/src/app/nav.ts`, `client/src/app/routeAccess.ts`, `client/src/app/router.tsx`, `client/src/app/nav.test.ts`, `client/src/app/routeAccess.test.ts`, `client/src/app/router.test.tsx`

**Interfaces:**
- Consumes: Task 4 (`alertsApi`, `useAlertCounts`, `alertListKey`, `ALERTS_KEY`, i18n keys), `useConfirm` (`components/ui/confirm-dialog.tsx`), `PageHeader`, `AsyncState`, `DataPagination`, `StatusBadge`, `Tabs`, `actionToast`, `apiErrorOf`, `formatDateTime` (`lib/time.ts`)
- Produces:
  - `alertView.ts`: `function parseAlertStatus(raw: string | null): AlertStatus` (ไม่ใช่ `'1'|'2'|'3'` ⇒ 1) · `function severityTone(severity: number): StatusTone` (3 ⇒ `destructive`, 2 ⇒ `warning`, อื่น ⇒ `info`)
  - `AlertsPage` — `PageHeader` title `alerts.title` · `Tabs` 3 แท็บค่า `'1' | '2' | '3'` จาก `?status` (`useSearchParams`, เปลี่ยนแท็บ ⇒ ล้าง `page`) · ตัวเลขบนแท็บ 1 / 2 จาก `useAlertCounts` · รายการ `useQuery(alertListKey(status, page))` pageSize 20 · `DataPagination` เมื่อ `pageCount > 1` · หน้าเกิน `pageCount` หลัง refetch (และ `total > 0`) ⇒ ตั้ง `page` = `pageCount` · กำลังโหลด ⇒ skeleton รูปเดียวกับแถว (3 แถว) · empty ต่อแท็บ · โหลดไม่ได้ ⇒ `AsyncState` แบบ error
  - `AlertListItem({ alert, busy, onAcknowledge, onResolve })` — ไอคอน + `StatusBadge` `severityTone` + `alerts.severity.N` · หัวข้อ · ข้อความ · `alerts.meta.camera` (เมื่อมี device) · `alerts.meta.occurred` · บรรทัดสถานะ (`acknowledged` / `resolved` / `resolvedBySystem`) · ปุ่มเฉพาะที่อยู่ใน `availableActions` (`variant="outline"`, ระหว่าง `busy` ใช้ `aria-disabled` + spinner) · จอแคบปุ่มขึ้นบรรทัดใหม่
  - การกด: รับทราบ ⇒ mutation ทันที · ปิดเรื่อง ⇒ `confirm.ask({ title: t('alerts.confirm.title'), description: <หัวข้อ alert ตัวหนา + alerts.confirm.description>, confirmLabel: t('alerts.action.resolve'), cancelLabel: t('alerts.confirm.cancel'), tone: 'destructive', onConfirm })` · สำเร็จ ⇒ `actionToast.success` + invalidate `ALERTS_KEY` · error ⇒ `actionToast.error(t('alerts.toast.failed'), apiErrorOf(e, t).message)` + invalidate
  - `nav.ts` รายการแจ้งเตือน: `to: '/notifications'`, `permissions: ['alerts:view']` · `routeAccess.ts`: `notifications: { anyOf: ['alerts:view'] }` · `router.tsx`: `guardedLazy('notifications', …AlertsPage)`

- [ ] **Step 1: Write failing tests**
  - `alertView.test.ts`: `parseAlertStatus` (`'2'` ⇒ 2, `'abc'` ⇒ 1, null ⇒ 1) · `severityTone` (3, 2, 1)
  - `AlertsPage.test.tsx` (mock `alertsApi`, ผู้ใช้ OPERATOR ที่มี `alerts:manage` เว้นแต่ระบุ): `shows new alerts with counts on tabs` · `unknown status falls back` (`/notifications?status=abc` ⇒ แท็บ ใหม่ ถูกเลือก, เรียก list ด้วย status 1) · `switching tab updates the URL and resets page` · `viewer sees no action buttons` (แถวที่ `availableActions: []`) · `acknowledge calls the API and shows success` · `resolve needs confirmation` (คลิก ปิดเรื่อง ⇒ dialog แสดง `alerts.confirm.description` + หัวข้อ · กด ยกเลิก ⇒ `resolve` ไม่ถูกเรียก · กดยืนยัน ⇒ ถูกเรียกครั้งเดียว) · `409 shows the server message and refetches` · `clamps page` (`?page=3` แต่ response `total` 21 pageSize 20 ⇒ เรียก list ซ้ำด้วย page 2) · `empty state per tab` · `resolved by system line`
  - `nav.test.ts` / `routeAccess.test.ts`: เปลี่ยน expectation เป็น `alerts:view` อย่างเดียว · `notifications:read` อย่างเดียวมองไม่เห็นเมนู · `router.test.tsx`: `/notifications` render หน้า แจ้งเตือน สำหรับผู้มี `alerts:view` และหน้าไม่มีสิทธิ์สำหรับผู้ไม่มี

- [ ] **Step 2: Run** `npx vitest run src/features/alerts src/app` — Expected: FAIL

- [ ] **Step 3: Implement** ตาม Interfaces (layout ตาม sketch ใน spec §6.2 · ใช้ components ใน `components/command-center` · ไม่มี scroll แนวนอนที่ 375 px)

- [ ] **Step 4: Run** same + `npm run lint` + `npm run typecheck` — Expected: PASS

- [ ] **Step 5: ไม่ commit**

---

### Task 6: ระฆังบน header

**Files:**
- Create: `client/src/components/layout/AlertBell.tsx`
- Test: `client/src/components/layout/AlertBell.test.tsx`
- Modify: `client/src/components/layout/AppHeader.tsx` (วางก่อน `<HeaderClock />` ในกลุ่มปุ่มขวา)

**Interfaces:**
- Consumes: `useAlertCounts` (Task 4), `usePermission`, i18n `alerts.bell` / `alerts.bellWithCount`
- Produces: `function AlertBell(): JSX.Element | null` — ไม่มี `alerts:view` ⇒ null · `Button` `variant="ghost"` `size="icon"` `asChild` ห่อ `Link` ไป `/notifications?status=1` · ไอคอน `Bell` · `counts.new > 0` ⇒ จุดตัวเลข (`99+` เมื่อเกิน 99, สีคู่ข้อความตาม DESIGN.md) · `aria-label` = `alerts.bellWithCount` เมื่อ > 0 ไม่งั้น `alerts.bell` · ขนาด `size-10`, `[@media(pointer:coarse)]:size-11`

- [ ] **Step 1: Write failing tests** `hidden without alerts:view` · `shows count and label` (new 3 ⇒ ข้อความ `3`, label `แจ้งเตือน มี 3 รายการใหม่`) · `caps at 99+` (new 120) · `no badge at zero` · `links to /notifications?status=1`
- [ ] **Step 2: Run** `npx vitest run src/components/layout/AlertBell.test.tsx src/components/AppLayout.test.tsx` — Expected: FAIL
- [ ] **Step 3: Implement** `AlertBell` และวางใน `AppHeader`
- [ ] **Step 4: Run** same + `npm test` (ทั้งชุด รวม design guard tests) + `npm run build` — Expected: PASS
- [ ] **Step 5: ไม่ commit**

---

### Task 7: เอกสาร + ตรวจทั้งระบบ

**Files:**
- Modify: `docs/blueprint/05-api-design.md`, `06-frontend-architecture.md`, `04-database-design.md`, `08-implementation-roadmap.md`, `09-risks-open-questions.md`, `README.md`, `CLAUDE.md`

- [ ] **Step 1: แก้ blueprint** (ไทย · ใช้ชื่อตาม Part 4)
  - Part 5 §Notifications: แถว `/alerts` = `GET /alerts?status&page&pageSize`, `GET /alerts/counts`, `POST /alerts/:id/ack`, `POST /alerts/:id/resolve` (**ทำแล้ว — DL101**) + รูป response + ชื่อผู้กด "ทีมผู้พัฒนาระบบ" · แถว `/notifications*` ระบุว่าเป็นของ P5 · §5.5 `alert:new` ส่งตาม audience (admin ⇒ `user:{id}` ของ `SUPER_ADMIN`, operator ⇒ room `alerts`) + แถวใหม่ `alert:changed` `{ alertId, alertType, status }` · error codes `ALERT_NOT_FOUND` (404) / `ALERT_STATE_CONFLICT` (409) · §5.6 เพิ่มย่อหน้า: ปิดเรื่องด้วยมือแล้วไม่แจ้งซ้ำในเหตุการณ์เดิม (ตัวเขียน alert ของ P3b ต้องทำตาม)
  - Part 6: แถว `/notifications` = alert อย่างเดียว ต้องมี `alerts:view` · รายละเอียดหน้า (แท็บ 3 สถานะ, ปุ่มตาม `availableActions`, dialog ยืนยันปิดเรื่อง, ระฆังบน header, toast)
  - Part 4 §H: `Notifications` สร้างใน P5 (DL101 แก้ DL66 ข้อ 3)
  - Part 8: P2 สถานะ — หน้า แจ้งเตือน (alert) ทำแล้ว · P5 deliverables เพิ่ม `Notifications` + กล่องส่วนตัว
  - Part 9 §9.5: DL101 (Q77, 2026-12-02) — แบบ ก. alert อย่างเดียว · audience · `alert:changed` · ปิดเรื่องมี dialog ยืนยันและไม่แจ้งซ้ำในเหตุการณ์เดิม · ชื่อ "ทีมผู้พัฒนาระบบ" · แก้ DL66 ข้อ 3 · ใส่หมายเหตุ "แก้โดย DL101" ที่ท้าย DL66
  - README: ถ้ากล่าวถึง `Notifications` / หน้า แจ้งเตือน ในขอบเขต P2 ให้ตรงกับ DL101
  - CLAUDE.md "Current state": เพิ่มบรรทัดสรุปหน้า แจ้งเตือน (DL101) และแก้ข้อความ "alerts panel (waits for P3b…)" ที่อ้างว่าไม่มีหน้า แจ้งเตือน
- [ ] **Step 2: ตรวจ Mermaid** ถ้าแก้ diagram ใด ต้อง parse ได้กับ Mermaid 11 (ถ้าไม่แตะ diagram ข้าม)
- [ ] **Step 3: Run** `cd server; npm run ci` — Expected: lint + typecheck + unit + integration ผ่านทั้งหมด
- [ ] **Step 4: Run** `cd client; npm run lint; npm run typecheck; npm test; npm run build` — Expected: ผ่านทั้งหมด
- [ ] **Step 5: ตรวจในเบราว์เซอร์** (api + worker + client dev ตาม `docs/runbooks/local-dev.md`) login `admin` (SUPER_ADMIN) · ทำให้มี alert 13 (เช่น `update "Devices" set "VendorMissingSince" = now() - interval '1 minute'` บนกล้อง SIM ตัวหนึ่ง แล้วรอ / สั่งรอบ `DeviceSync` หรือ insert แถว alert ตรง) · ตรวจ: ระฆังขึ้นตัวเลข · toast เมื่อเกิดใหม่ · รับทราบ ⇒ ย้ายแท็บ · ปิดเรื่อง ⇒ dialog ⇒ ย้ายไป ปิดแล้ว · login `operator1` ⇒ หน้าว่าง ไม่มีตัวเลข · จอ 375 px · dark mode · คืนข้อมูลทดสอบใน dev DB หลังตรวจ
- [ ] **Step 6: ไม่ commit** — เสนอ commit message ให้ผู้ใช้
