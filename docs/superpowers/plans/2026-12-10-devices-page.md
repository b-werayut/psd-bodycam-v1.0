# หน้า กล้องในระบบ Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** หน้า `/devices` แสดงกล้องทุกตัวที่ระบบรู้จักจาก DSS พร้อมสถานะ และปุ่ม sync กับ DSS ทันที

**Architecture:** server เพิ่ม `vendorSeenAt` ใน `GET /api/devices` และ `POST /api/devices/sync` ที่เรียก `DeviceSyncService.syncOnce()` เดิม (lock `device:sync`) · client ดึงทุกหน้าแล้วนับ / กรอง / ค้นหาเอง

**Tech Stack:** NestJS + drizzle + Vitest (server) · React + TanStack Query + zod + Tailwind OKLCH tokens (client)

**Spec:** `docs/superpowers/specs/2026-12-10-devices-page-design.md`

## Global Constraints

- ไม่มี comment ในโค้ด (CLAUDE.md) · log / console ภาษาอังกฤษ · ข้อความถึง client ภาษาไทย
- sync ใช้ `org:manage` · ดูรายการ `devices:read` · ไม่เพิ่ม permission (catalog 25)
- error: 503 `SERVICE_UNAVAILABLE` "ระบบยังไม่พร้อม sync กล้อง ลองอีกครั้งภายหลัง" · 409 `DEVICE_SYNC_BUSY` "ระบบกำลัง sync กล้องอยู่ ลองอีกครั้งในอีกสักครู่" · 502 `DEVICE_SYNC_FAILED` "ดึงรายการกล้องจาก DSS ไม่สำเร็จ ลองอีกครั้ง"
- UI ไม่เอ่ยชื่อ Booking (DL64) · ใช้ component เดิม (`PageHeader`, `DataTableFrame`, `DataToolbar`, `StatusStrip`, `DeviceStateBadge`, `ToolButton`, `Tabs`)
- ไม่ commit (ผู้ใช้ commit เอง)

## Review Focus

- DSS ล่มตอนกด sync ⇒ แถบ error ไม่ค้างหน้า และปุ่มกดใหม่ได้ (Task 4 test `shows the server message when sync fails`)
- รอบอัตโนมัติถือ lock อยู่ ⇒ 409 ไม่ใช่ 500 (Task 2 int test `409 while another sync holds the lock`)
- DSS ส่งรายการไม่ครบ (`complete: false`) ⇒ เตือนว่าไม่ได้ระบุกล้องที่หาย (Task 4 test `warns when DSS sent a partial list`)
- ผู้ใช้ไม่มี `org:manage` ไม่เห็นปุ่ม (Task 4 test `hides sync without org:manage`) และ server ตอบ 403 (Task 2)
- ค้นหาด้วยตัวพิมพ์ใหญ่เล็ก / ช่องว่าง ⇒ เจอ (Task 3 test `matches code, name, serial and DSS id case-insensitively`)

---

### Task 1: `vendorSeenAt` ใน `GET /api/devices`

**Files:** Modify `server/src/modules/devices/devices.service.ts`, `devices.mapper.ts`, `devices.mapper.test.ts`, `devices.int-test.ts`

**Interfaces:** Produces `DeviceView.vendorSeenAt: string | null`

- [ ] mapper test: `toDeviceView` ใส่ `vendorSeenAt` เป็น ISO หรือ null
- [ ] select `vendorSeenAt: Devices.VendorSeenAt` + map
- [ ] int test: แถวแรกหลัง `syncOnce()` มี `vendorSeenAt` เป็น string

### Task 2: `POST /api/devices/sync`

**Files:**
- Modify `server/src/common/lock/redis-lock.service.ts` (เพิ่ม `isAvailable(): boolean`)
- Modify `server/src/modules/devices/device-sync.service.ts` (`DeviceSyncResult` เพิ่ม `createdCodes`, `missingCodes`, `reappearedCodes`, `skippedItems`; ห่อ error ของ `dss.listDevices()` เป็น `DssInventoryError`; log จำนวนอย่างเดียว)
- Create `server/src/modules/devices/device-sync-request.ts` (`requestDeviceSync(sync, lock): Promise<DeviceSyncResult>` แปลง null / error เป็น `AppException`)
- Modify `devices.controller.ts` (`@Post('sync')`, `@RequirePermission('org:manage')`, `@Audit('SYNC_DEVICES', 'Devices')`, `@HttpCode(200)`)
- Test: `device-sync-request.test.ts`, `devices.int-test.ts`

**Interfaces:**
- Produces `DeviceSyncResult = { created, updated, missing, reappeared, skipped, vendorTotal: number; complete: boolean; createdCodes: string[]; missingCodes: string[]; reappearedCodes: string[]; skippedItems: { vendorDeviceId: string; reason: SyncSkipReason }[] }`

- [ ] unit: lock ไม่พร้อม ⇒ 503 · `syncOnce` คืน null ⇒ 409 `DEVICE_SYNC_BUSY` · `DssInventoryError` ⇒ 502 `DEVICE_SYNC_FAILED` · error อื่นโยนต่อ
- [ ] int: ADMIN 200 พร้อม `vendorTotal` / `createdCodes` · OPERATOR 403 · ถือ lock `device:sync` ไว้ก่อน ⇒ 409 · DSS `listDevices` reject ⇒ 502
- [ ] implement จนผ่าน · `npm run lint && npm run typecheck`

### Task 3: client API + logic รายการ

**Files:** Create `client/src/features/devices/devices.api.ts`, `deviceList.ts`, `deviceList.test.ts`, `devices.api.test.ts`

**Interfaces:**
- `devicesApi.all(): Promise<DeviceRow[]>` (วน `pageSize=100`) · `devicesApi.sync(): Promise<DeviceSyncResult>` (zod parse)
- `DeviceRow = { id, deviceCode, name, vendorDeviceId, model, serialNo, status, platformState, platformStatusFetchedAt, vendorSeenAt, vendorMissingSince, lastFixAt }`
- `type DeviceTab = 'all' | 'online' | 'offline' | 'unknown' | 'missing'`
- `tabCounts(rows): Record<DeviceTab, number>` · `filterDevices(rows, tab, search): DeviceRow[]` · `lastVendorSeenAt(rows): string | null` · `canWatchLive(row): boolean` (online และ status ≠ 4)

- [ ] tests: นับ 5 แท็บ (missing = มี `vendorMissingSince`) · กรอง + ค้นหา case-insensitive ข้าม code / name / serial / vendorDeviceId · `lastVendorSeenAt` = ค่ามากสุด · api วนหน้าจนครบ total
- [ ] implement

### Task 4: หน้า + route + เมนู + i18n

**Files:**
- Create `client/src/features/devices/DevicesPage.tsx`, `components/DeviceSyncSummary.tsx`, `DevicesPage.test.tsx`
- Modify `client/src/app/router.tsx`, `routeAccess.ts`, `nav.ts` (+ tests), `i18n/locales/{th,en}/devices.ts` + `index.ts`, `navigation.ts`

**Interfaces:** Consumes Task 3

- [ ] tests: แสดงแถว + แท็บมีตัวเลข · ซ่อนปุ่ม sync เมื่อไม่มี `org:manage` · กด sync ⇒ แถบผล + invalidate · ล้มเหลว ⇒ ข้อความ server · `complete: false` ⇒ เตือน · ดูสด เฉพาะ online + `streaming:view-live`
- [ ] implement · nav 12 รายการ (กลุ่ม `system` ลำดับแรก) · `npm run typecheck && npm run lint && npm test`

### Task 5: เอกสาร

- [ ] Part 9 DL111 (Q87) · Part 5 (`POST /devices/sync`, `vendorSeenAt`, error codes) · Part 6 (เมนู 12, route `/devices`) · README · CLAUDE.md
