# กล้องที่หายจาก DSS ซ่อนจาก role อื่น · คอลัมน์ "ใน DSS" · sync อัตโนมัติ Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** กล้องที่ `VendorMissingSince IS NOT NULL` มองไม่เห็นสำหรับทุกคนที่ไม่ใช่ผู้ดูแล (SUPER_ADMIN / ADMIN) ทุกจุดที่ผู้ใช้อ่านหรือใช้กล้อง · หน้า `/devices` มีคอลัมน์ "ใน DSS" และ sync กับ DSS อัตโนมัติ 1 ครั้งเมื่อเปิดหน้า (เฉพาะ `org:manage`)

**Architecture:** helper เดียว `server/src/modules/devices/device-visibility.ts` ตัดสินว่าใครเห็นกล้องที่หาย และให้เงื่อนไข SQL / ตัวกรองในหน่วยความจำ · ทุก service ใน spec §4.2 รับ `viewer` (ตัวแรกของ method) แล้วใส่เงื่อนไขนี้ใน query ของตัวเอง · งานเบื้องหลังไม่แตะ · client ใช้ mutation เดิมของปุ่ม sync กับ flag `auto`

**Tech Stack:** NestJS + drizzle + Vitest (server) · React + TanStack Query + Tailwind OKLCH tokens (client)

**Spec:** `docs/superpowers/specs/2026-12-12-devices-dss-presence-design.md` (DL114 / Q90)

## Global Constraints

- ไม่มี comment ในโค้ด (CLAUDE.md) · log / console ภาษาอังกฤษ · ข้อความถึง client ภาษาไทย
- ไม่มี permission ใหม่ (catalog คง 25) · ไม่มี migration · ไม่มี error code ใหม่: กล้องที่ซ่อนตอบ error เดิมของกล้องที่ไม่มีในแต่ละ endpoint
- ผู้เห็นกล้องที่หาย = `roleCode === 'SUPER_ADMIN'` หรือ (`ROLE_SCOPE[roleCode] === 'all'` และมี `org:manage`) · scope `team` ซ่อนเสมอ
- ห้ามเปลี่ยนพฤติกรรมของ `SessionSweep`, `GpsPoll`, `CameraStatusRefreshJob`, `DeviceSync`, `Retention`, inbox projection, processor ของ MP4 / GPS export
- `resolveDeviceRefs` ยัง resolve กล้องที่หายได้ (inbox projection ต้องเห็นทุกกล้อง)
- ทุกเงื่อนไขกล้องที่หายมาจาก helper ใน `device-visibility.ts` ห้ามเขียน `VendorMissingSince` เองใน service อื่น
- ไม่ commit (ผู้ใช้ commit เอง) · ขั้น "Commit" = เสนอข้อความ commit ให้ผู้ใช้

## Review Focus

- ADMIN ที่ถูกถอด `org:manage` ในหน้า roles ⇒ ต้องมองไม่เห็นกล้องที่หายทันทีหลัง token ใหม่ (Task 1 unit `hides missing cameras from an all-scope role without org:manage`)
- TEAM_LEADER ที่มีคนให้ `org:manage` ⇒ ยังซ่อน (Task 1 unit `hides missing cameras from team scope even with org:manage` + Task 6 int test)
- OPERATOR กำลังดูไลฟ์อยู่แล้วกล้องเพิ่งหาย ⇒ request ถัดไปของ playlist / segment ได้ 404 `STREAM_NOT_FOUND` และ session ปิด (Task 2 int test `ends an open live session when its camera goes missing`)
- ใบงานที่มีกล้องที่หายเป็นตัวเดียว + ตัวกรอง `?cameraStatus=online` ⇒ OPERATOR ไม่เห็นใบงานนั้นในผลกรอง แต่ ADMIN เห็น (Task 4 int test `counts only visible cameras in the camera-status filter`)
- เปิดหน้า `/devices` ระหว่างที่ job รายชั่วโมงถือ lock ⇒ 409 ไม่มี toast (Task 7 test `stays quiet when the automatic sync finds another sync running`)

---

### Task 1: helper การมองเห็น + `GET /api/devices` + ประวัติ / ตำแหน่ง

**Files:**
- Create: `server/src/modules/devices/device-visibility.ts`, `device-visibility.test.ts`
- Modify: `server/src/modules/devices/device-refs.ts`, `devices.service.ts`, `devices.controller.ts`, `server/src/modules/tracking/tracking-read.service.ts`, `tracking.controller.ts`
- Test: `device-refs.int-test.ts`, `devices.int-test.ts`, `server/src/modules/tracking/tracking-read.int-test.ts`, `tracking-read.service.test.ts` (ปรับ call site)

**Interfaces:**
- Produces (`device-visibility.ts`):
  - `type DeviceViewer = { roleCode: string; permissions: readonly string[] }` (`AuthUser` ใช้ได้ตรง ๆ · จาก DB ส่ง `{ roleCode, permissions: grants }`)
  - `seesMissingDevices(viewer: DeviceViewer): boolean`
  - `notMissingDevice(): SQL` = `isNull(Devices.VendorMissingSince)` (สำหรับจุดที่ซ่อนเสมอ: team scope, dashboard)
  - `visibleDeviceCondition(viewer: DeviceViewer): SQL | undefined` (`undefined` เมื่อเห็นได้ทั้งหมด)
  - `hiddenFrom(viewer: DeviceViewer, device: { vendorMissingSince: Date | null }): boolean`
- Produces: `ResolvedDevice.vendorMissingSince: Date | null`
- Produces: `DevicesService.list(viewer, query)` · `TrackingReadService.positions(viewer)` · `lastFix(viewer, deviceId, from, to)` · `deviceHistory(viewer, deviceId, from, to, readCap = ROUTE_READ_CAP)`

- [ ] **Step 1: unit test `device-visibility.test.ts`**
  - `sees missing cameras as SUPER_ADMIN without any permission` ⇒ `seesMissingDevices({ roleCode: 'SUPER_ADMIN', permissions: [] })` = `true`
  - `sees missing cameras with org:manage in an all-scope role` ⇒ ADMIN + `['org:manage']` = `true`, OPERATOR + `['org:manage']` = `true`
  - `hides missing cameras from an all-scope role without org:manage` ⇒ ADMIN + `['devices:read']` = `false`
  - `hides missing cameras from team scope even with org:manage` ⇒ TEAM_LEADER + `['org:manage']` = `false`
  - `hides missing cameras from an unknown role` ⇒ `'GHOST'` + `['org:manage']` = `false`
  - `visibleDeviceCondition` คืน `undefined` ให้ผู้เห็น และ SQL ไม่ undefined ให้คนอื่น
  - `hiddenFrom` = `true` เฉพาะเมื่อ `vendorMissingSince !== null` และ viewer ไม่เห็น
- [ ] **Step 2:** `npx vitest run src/modules/devices/device-visibility.test.ts` ⇒ FAIL (ไม่มีไฟล์)
- [ ] **Step 3:** เขียน `device-visibility.ts` · เพิ่ม `vendorMissingSince: Devices.VendorMissingSince` ใน select ของ `resolveDeviceRefs` และใน `ResolvedDevice`
- [ ] **Step 4:** unit PASS
- [ ] **Step 5: int test**
  - `device-refs.int-test.ts` — `still resolves a camera that is missing from DSS` ⇒ ตั้ง `VendorMissingSince = now()` แล้ว `resolveDeviceRefs` ยังคืนกล้องนั้น พร้อม `vendorMissingSince` เป็น Date
  - `devices.int-test.ts` — `hides cameras missing from DSS from users without org:manage` ⇒ ตั้งกล้อง 1 ตัวให้หาย · `operator` / `viewer` ไม่เห็นแถวนั้นและ `total` ลดลง 1 · `admin` เห็นและแถวมี `vendorMissingSince` เป็น string
  - `tracking-read.int-test.ts` — `treats a missing camera as unknown for users without org:manage` ⇒ OPERATOR: `/tracking/positions` ไม่มีกล้องนั้น · `/tracking/devices/:id/history` และ `/last-fix` ได้ 404 `NOT_FOUND` · ADMIN ได้ 200 ทั้งสาม (สร้าง OPERATOR / ADMIN ด้วย `createTestUsers` ถ้าไฟล์ยังไม่มี)
- [ ] **Step 6:** ใส่ `viewer` ตามลายเซ็นข้างบน · controller ส่ง `@CurrentUser() user: AuthUser` · `list` / `positions` ใส่ `visibleDeviceCondition(viewer)` ใน `and(...)` · `requireDevice(viewer, deviceId)` ใส่เงื่อนไขเดียวกัน · ปรับ call site ใน `tracking-read.service.test.ts` และ `tracking-read.int-test.ts` (ส่ง viewer ที่เห็นทุกกล้อง เช่น `{ roleCode: 'SUPER_ADMIN', permissions: [] }`)
- [ ] **Step 7:** `npm run typecheck` + `npx vitest run src/modules/devices src/modules/tracking` + int tests ของสามไฟล์ด้วย `--config vitest.integration.config.ts` ⇒ PASS
- [ ] **Step 8: Commit** (เสนอ) `feat(devices): hide cameras missing from DSS in device list and tracking`

### Task 2: streaming (ค้นวิดีโอ / playback / ไลฟ์ / media) + talk

**Files:**
- Modify: `server/src/modules/streaming/streaming.service.ts`, `server/src/modules/talk/talk.service.ts`
- Test: `streaming.int-test.ts`, `recordings.int-test.ts`, `playback.int-test.ts`, `server/src/modules/talk/talk.int-test.ts`

**Interfaces:**
- Consumes: Task 1 `DeviceViewer`, `visibleDeviceCondition`, `hiddenFrom`
- Produces: ไม่มี method สาธารณะเปลี่ยนลายเซ็น

- [ ] **Step 1: int test** (กล้องที่หายตั้งด้วย `update "Devices" set "VendorMissingSince" = now()`)
  - `recordings.int-test.ts` — `answers DEVICE_NOT_FOUND for a missing camera without org:manage` ⇒ OPERATOR 404 `DEVICE_NOT_FOUND` · ADMIN 200
  - `playback.int-test.ts` — เหมือนกันกับ `POST /streams/playback`
  - `streaming.int-test.ts` — `refuses live of a missing camera without org:manage` ⇒ OPERATOR 404 `DEVICE_NOT_FOUND` · ADMIN 200
  - `streaming.int-test.ts` — `ends an open live session when its camera goes missing` ⇒ OPERATOR เปิดไลฟ์ได้ · ตั้งกล้องหาย · GET playlist ⇒ 404 `STREAM_NOT_FOUND` · แถว `StreamingSessions` เป็น `Status` 3 `EndReason` 4 · ของ ADMIN ยังได้ 200
  - `talk.int-test.ts` — `refuses a call on a camera that went missing during live` ⇒ OPERATOR เปิดไลฟ์ · ตั้งกล้องหาย · `POST /talk/sessions` ⇒ 404 `TALK_LIVE_NOT_FOUND`
  - `talk.int-test.ts` — `ends a call when its camera goes missing` ⇒ OPERATOR คุยอยู่ · ตั้งกล้องหาย · `revalidate` คืน `{ ok: false, closeCode: TALK_CLOSE_CODE.POLICY }`
- [ ] **Step 2:** รัน int tests ⇒ FAIL
- [ ] **Step 3:** streaming
  - แทน `hasPermission(userId, permission): Promise<boolean>` ด้วย `accessWith(userId: bigint, permission: PermissionCode): Promise<Access | null>` (คืน access เมื่อผู้ใช้ active, ไม่ใช่ team scope และมีสิทธิ์นั้น)
  - `viewerOf(access: Access): DeviceViewer` = `{ roleCode: access.roleCode, permissions: access.grants }`
  - `searchRecordings` / `startPlayback` / `startLive` ใส่ `visibleDeviceCondition(viewerOf(access))` ใน select กล้อง
  - `media`: select `missingSince: Devices.VendorMissingSince` เพิ่ม · `currentAccess(row: SessionRow, vendorMissingSince: Date | null): Promise<boolean>` ดึง access ครั้งเดียว และคืน `false` เมื่อ `hiddenFrom(viewerOf(access), { vendorMissingSince })` (ทั้ง live และ playback) · ผลคือ `end(row, 4)` เหมือนกล้องถูกลบ
- [ ] **Step 4:** talk
  - แทน `canTalk(userId): Promise<boolean>` ด้วย `talkViewer(userId): Promise<DeviceViewer | null>` (null เมื่อไม่มีสิทธิ์คุย / TEAM_LEADER)
  - `findOwnActiveLive(userId, token, viewer)` ใส่ `visibleDeviceCondition(viewer)` ⇒ 404 `TALK_LIVE_NOT_FOUND` เดิม
  - `revalidate`: select `deviceMissingSince` · `permitted` ต้อง `!hiddenFrom({ roleCode, permissions: grants }, …)` ด้วย
- [ ] **Step 5:** int tests + `npx vitest run src/modules/streaming src/modules/talk` ⇒ PASS · typecheck PASS
- [ ] **Step 6: Commit** (เสนอ) `feat(streaming): treat cameras missing from DSS as absent for playback, live and talk`

### Task 3: คำขอ export MP4 และ GPS

**Files:**
- Modify: `server/src/modules/evidence-export/evidence-export.service.ts`, `server/src/modules/gps-export/gps-export.service.ts`
- Test: `evidence-export-http.int-test.ts`, `gps-export-http.int-test.ts`

**Interfaces:** Consumes Task 1 `visibleDeviceCondition` · `AuthUser` เป็น `DeviceViewer` ได้ตรง ๆ

- [ ] **Step 1: int test**
  - `evidence-export-http.int-test.ts` — `refuses an export of a missing camera without org:manage` ⇒ OPERATOR 404 `DEVICE_NOT_FOUND` · ADMIN 201/200 ตามที่ไฟล์ใช้อยู่
  - `gps-export-http.int-test.ts` — `refuses a GPS export that includes a missing camera without org:manage` ⇒ OPERATOR ส่ง 2 id (ตัวหนึ่งหาย) ⇒ 404 `DEVICE_NOT_FOUND` · ADMIN ผ่าน
- [ ] **Step 2:** FAIL
- [ ] **Step 3:** ใส่ `visibleDeviceCondition(user)` ใน select กล้องของ `request` ทั้งสอง service
- [ ] **Step 4:** PASS + typecheck
- [ ] **Step 5: Commit** (เสนอ) `feat(exports): refuse exports of cameras missing from DSS for non-admins`

### Task 4: ใบงาน

**Files:**
- Modify: `server/src/modules/work-orders/work-orders.service.ts`, `work-orders.controller.ts`
- Test: `server/src/modules/work-orders/work-orders.int-test.ts`

**Interfaces:**
- Consumes: Task 1 `ResolvedDevice.vendorMissingSince`, `hiddenFrom`, `visibleDeviceCondition`
- Produces: `WorkOrdersService.list(viewer, query)` · `detail(viewer, id, fullBooking)` · `cameras(viewer, id)` · private `camerasFor(viewer, records)` · `cameraStatusMatches(viewer, condition, status)` · `cameraCondition(viewer, deviceId)`

- [ ] **Step 1: int test** (ใบงานหนึ่งมี `DeviceRefs` = กล้องปกติ A + กล้องที่หาย B)
  - `drops a missing camera from work-order cameras for users without org:manage` ⇒ OPERATOR: `cameras[]` ของ list, detail และ `/:id/cameras` มีแต่ A (ไม่มีแถว ref ของ B) · ADMIN เห็น A และ B
  - `finds no work orders by a missing camera without org:manage` ⇒ OPERATOR `?deviceId=<B>` ได้ `total` 0 · ADMIN ได้ใบงานนั้น
  - `counts only visible cameras in the camera-status filter` ⇒ ใบงานที่มีแต่ B, ใส่สถานะ B เป็น online ใน cache (`deviceStatusCacheKey`) · OPERATOR `?cameraStatus=online` ไม่ได้ใบงานนี้ · ADMIN ได้
- [ ] **Step 2:** FAIL
- [ ] **Step 3:** controller ส่ง `@CurrentUser() user` ให้ `list` / `detail` / `cameras` · `camerasFor` ตัด ref ที่ resolve ได้เป็นกล้องที่ `hiddenFrom(viewer, device)` ออกจาก `deviceRefs` ก่อนเรียก `camerasOf` · `cameraCondition` ใส่ `visibleDeviceCondition(viewer)` ใน select กล้อง
- [ ] **Step 4:** PASS + `npx vitest run src/modules/work-orders` + typecheck
- [ ] **Step 5: Commit** (เสนอ) `feat(work-orders): hide cameras missing from DSS from non-admins`

### Task 5: แดชบอร์ด

**Files:**
- Modify: `server/src/modules/dashboard/dashboard.service.ts`
- Test: `server/src/modules/dashboard/dashboard.int-test.ts`

**Interfaces:** Consumes Task 1 `notMissingDevice()`

- [ ] **Step 1: int test** `leaves cameras missing from DSS out of every count` ⇒ กล้องที่หายมี session เปิดอยู่ + session ปิดวันนี้ · ADMIN เรียก overview: `cameras.total` ไม่นับ, `activeSessions` ไม่มี, `usage.days[วันนี้].sessions` / `camerasUsed` / `usageSeconds` ไม่นับ, `usage.topCameras` ไม่มี
- [ ] **Step 2:** FAIL
- [ ] **Step 3:** `devicesWithStates` ใส่ `notMissingDevice()` · query session `innerJoin(Devices, eq(Devices.Id, TrackingSessions.DeviceId))` + `notMissingDevice()` (กล้องที่ถูกลบยังนับเหมือนเดิม)
- [ ] **Step 4:** PASS + `npx vitest run src/modules/dashboard`
- [ ] **Step 5: Commit** (เสนอ) `feat(dashboard): leave cameras missing from DSS out of the overview`

### Task 6: แอปหัวหน้าทีม (team scope + mobile)

**Files:**
- Modify: `server/src/modules/mobile/team-scope.service.ts`, `mobile.service.ts`
- Test: `team-scope.int-test.ts`, `mobile.int-test.ts`, `team-publishers.int-test.ts`

**Interfaces:** Consumes Task 1 `notMissingDevice()`, `hiddenFrom` · ไม่เปลี่ยนลายเซ็นสาธารณะ

- [ ] **Step 1: int test**
  - `team-scope.int-test.ts` — `leaves a missing camera out of the leader's scope` ⇒ `cameras(userId)` และ `cameraIdsByOwner` ไม่มีกล้องที่หาย
  - `mobile.int-test.ts` — `hides a missing camera from /mobile/me and job cameras` ⇒ `/mobile/me` `cameras[]` และ `/mobile/jobs/:id` `cameras[]` ไม่มีกล้องที่หาย · `sessions[]` ไม่มี `TrackingSessions` ของกล้องนั้น (insert แถวที่ผูก `WorkOrderId` ของใบงานเองใน test) · `POST /streams/live` ของกล้องนั้นได้ 404 `DEVICE_NOT_FOUND`
  - `mobile.int-test.ts` — `still hides a missing camera when TEAM_LEADER is granted org:manage` ⇒ ให้ role ได้ `org:manage` ใน `RolePermissions` (ลบคืนใน `afterEach`) แล้ว `/mobile/me` ยังไม่มีกล้องนั้น
  - `team-publishers.int-test.ts` — `sends no GPS of a missing camera to the leader` ⇒ `TeamGpsPublisher` ไม่ส่งจุดของกล้องที่หาย
- [ ] **Step 2:** FAIL
- [ ] **Step 3:** `activeJobs` ตัดกล้องที่ resolve ได้แต่ `vendorMissingSince !== null` · `cameras()` ใส่ `notMissingDevice()` · `mobile.service` `jobCameras(user, records)` ตัดด้วย `hiddenFrom(user, device)` · `sessionsOf` ใส่ `notMissingDevice()`
- [ ] **Step 4:** PASS + `npx vitest run src/modules/mobile` + typecheck
- [ ] **Step 5: Commit** (เสนอ) `feat(mobile): keep cameras missing from DSS out of team-leader scope`

### Task 7: หน้า `/devices` — sync อัตโนมัติ + คอลัมน์ "ใน DSS"

**Files:**
- Modify: `client/src/features/devices/DevicesPage.tsx`, `deviceSync.ts`, `client/src/i18n/locales/th/devices.ts`, `en/devices.ts`
- Test: `deviceSync.test.ts`, `DevicesPage.test.tsx`

**Interfaces:**
- Produces: `shouldToastAutoSync(result: DeviceSyncResult): boolean` = `created + missing + reappeared > 0 || !complete`
- i18n ใหม่: `devices.column.dss` th "ใน DSS" / en "In DSS" · `devices.dss.found` "พบ" / "Found" · `devices.dss.missing` "ไม่พบ" / "Not found" · `devices.dss.since` "ตั้งแต่ {time}" / "Since {time}" · ลบ `devices.missingSince`

- [ ] **Step 1: unit test `deviceSync.test.ts`** `shouldToastAutoSync`: `updated` / `skipped` อย่างเดียว ⇒ `false` · `created` / `missing` / `reappeared` > 0 ⇒ `true` · `complete: false` ⇒ `true`
- [ ] **Step 2: page test `DevicesPage.test.tsx`** (`beforeEach` ตั้ง `devicesApi.sync` ให้ resolve ผลไม่มีการเปลี่ยนแปลง · test เดิมที่กดปุ่มด้วย `org:manage` ต้องรอรอบอัตโนมัติจบก่อน แล้วนับการเรียกจากการกด)
  - `syncs once on open for org:manage and stays quiet when nothing changed` ⇒ `devicesApi.sync` ถูกเรียก 1 ครั้ง (render ใน `<StrictMode>`) · ไม่มี toast · รายการถูกโหลดใหม่
  - `does not sync on open without org:manage` ⇒ VIEWER: `devicesApi.sync` ไม่ถูกเรียก
  - `toasts an automatic sync that found changes` ⇒ ผล `missing: 1` ⇒ toast warning ข้อความเดิมของ `syncSummary`
  - `stays quiet when the automatic sync finds another sync running` ⇒ reject 409 `DEVICE_SYNC_BUSY` ⇒ ไม่มี toast
  - `toasts an automatic sync that failed` ⇒ reject 502 `DEVICE_SYNC_FAILED` ⇒ toast error "Sync กับ DSS ไม่สำเร็จ"
  - `shows the DSS column only with org:manage` ⇒ VIEWER ไม่มีหัวคอลัมน์ "ใน DSS" · `org:manage` มีหัวคอลัมน์ต่อจาก "สถานะ", แถวปกติ "พบ", แถวที่หาย "ไม่พบ" + "ตั้งแต่ …" และช่องสถานะไม่มีข้อความหายจาก DSS
- [ ] **Step 3:** FAIL
- [ ] **Step 4:** mutation รับ `{ auto: boolean }` (`mutationFn: () => devicesApi.sync()`) · `onSuccess(result, { auto })` ข้าม toast เมื่อ `auto && !shouldToastAutoSync(result)` · `onError(error, { auto })` ข้ามเมื่อ `auto && code === 'DEVICE_SYNC_BUSY'` · ปุ่มเรียก `{ auto: false }` · `useEffect` + `useRef(false)` เรียก `{ auto: true }` ครั้งเดียวเมื่อ `canSync` · คอลัมน์ใหม่ใช้ `canSync` และโทน `text-warning-foreground` สำหรับ "ไม่พบ" · ย้ายข้อความออกจากช่องสถานะ
- [ ] **Step 5:** `npm run typecheck` + `npm run lint` + `npx vitest run src/features/devices src/i18n` ⇒ PASS
- [ ] **Step 6: Commit** (เสนอ) `feat(devices): sync with DSS on open and show DSS presence column`

### Task 8: เอกสาร

**Files:** `docs/blueprint/09-risks-open-questions.md`, `04-database-design.md`, `05-api-design.md`, `06-frontend-architecture.md`, `README.md` (ถ้าย่อหน้าสรุปพูดถึงกล้องที่หาย), `CLAUDE.md`, spec (สถานะ "ทำแล้ว")

- [ ] Part 9 §9.5: แถว DL114 (Q90 · 2026-12-15) ระหว่าง DL113 กับ DL115 — แก้ DL111 (sync อัตโนมัติ + คอลัมน์) และ DL71 / DL53 (กล้องที่หายซ่อนจากผู้ไม่ใช่ผู้ดูแล, กติกา §4.1, จุดที่ไม่กรอง §4.4, แดชบอร์ดตัดสำหรับทุกคน)
- [ ] Part 4 `Devices.VendorMissingSince`: ซ่อนกล้องจากผู้ไม่ใช่ผู้ดูแลตามกติกา DL114
- [ ] Part 5 §5.3 `/devices` + endpoint ใน spec §4.2: "กล้องที่หาย = ไม่มี สำหรับผู้ไม่ใช่ผู้ดูแล" พร้อม error code เดิม · dashboard ตัดสำหรับทุกคน
- [ ] Part 6 หน้า `/devices`: sync อัตโนมัติ 1 ครั้งเมื่อเปิด (กฎ toast) + คอลัมน์ "ใน DSS"
- [ ] `CLAUDE.md` ย่อหน้า กล้องในระบบ: helper `device-visibility.ts`, ผู้เห็นกล้องที่หาย, sync อัตโนมัติ, คอลัมน์
- [ ] รัน `npm run ci` ใน `server` และ `npm run build` + `npm test` ใน `client` ⇒ PASS ทั้งหมด
- [ ] **Commit** (เสนอ) `docs: record DL114 hidden missing cameras and devices auto-sync`
