# Export Excel ประวัติเส้นทาง (GPS) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ผู้มีสิทธิ์ `tracking:export` (ค่าเริ่มต้น `SUPER_ADMIN` / `ADMIN` / `OPERATOR`) เลือกกล้อง 1–30 ตัว + ช่วงวัน (ย้อนหลังไม่เกิน 3 เดือน) บนหน้า `/tracking/history` แล้วได้ไฟล์ `.xlsx` มี tab "สรุป" + tab ของแต่ละกล้อง (วันที่ · เวลา · Latitude · Longitude) สร้างเบื้องหลัง ดาวน์โหลดได้ 24 ชม.

**Architecture:** module ใหม่ `server/src/modules/gps-export/` แบบเดียวกับ `evidence-export` (DL88): api รับคำขอ → ตาราง `GpsExports` + queue BullMQ `gps-export` → worker role `media` อ่าน `GpsLocations` แบบ keyset แล้วเขียน xlsx แบบ streaming ด้วย `exceljs` ลง `STORAGE_LOCAL_DIR/gps-exports` → client poll รายการของตัวเอง → ticket 60 วินาที → ดาวน์โหลด · ticket ดาวน์โหลดมี "ชนิด" ทั้ง MP4 และ GPS

**Tech Stack:** NestJS 11 + Drizzle + class-validator + BullMQ + exceljs 4.4.0 + Vitest (server) · React + TanStack Query + react-day-picker + Vitest/Testing Library (client)

**Spec:** `docs/superpowers/specs/2026-12-03-gps-history-export-design.md`

## Global Constraints

- ห้าม comment ในโค้ด `server/` / `client/` (CLAUDE.md "Code comments: banned") — ยกเว้น SQL migration
- ห้าม `git add` / `commit` / `stash` / `reset` — ผู้ใช้ commit เอง ทุก task จบที่ "ไม่ commit"
- ข้อความถึง client / ในไฟล์ Excel เป็นไทย · log / console อังกฤษ · UI และไฟล์ไม่บอกที่มาข้อมูล (DL64)
- JSON camelCase · id เป็น string · list envelope `{ data, page, pageSize, total }` · error `AppException(status, code, message)`
- ทุก handler มี `@Public` / `@LoginOnly` / `@RequirePermission` อย่างใดอย่างหนึ่ง · handler ที่ไม่ใช่ GET และไม่ public มี `@Audit` · route ใหม่ **ไม่ติด** `@TeamScoped`
- migration append-only (production go-live แล้ว DL93) · enum smallint append-only · permission ผ่าน data migration idempotent
- catalog permission = **25** ตัว (เพิ่ม `tracking:export`) · ไม่ใช่สิทธิ์สงวน · ไม่มีด่านกัน role code
- ค่าที่ spec ตรึง: กล้อง 1–30 ตัว · ช่วงวันเวลาไทย รวมสองวัน · `fromDate` ≥ วันนี้ลบ 3 เดือนตามปฏิทิน · `toDate` ≤ วันนี้ · เฉพาะ `IsValidFix = true` · 1,048,575 แถวข้อมูลต่อ tab · ไฟล์ Ready 24 ชม. · Ready เก็บ 3 ไฟล์ล่าสุดต่อผู้ใช้ · ค้าง Queued/Processing ได้ 1 งานต่อผู้ใช้ · พื้นที่ว่าง ≥ `GPS_EXPORT_MIN_FREE_MB` (2048) ก่อนเริ่ม · timeout `GPS_EXPORT_TIMEOUT_MINUTES` 60 (สูงสุด 1440) · concurrency `GPS_EXPORT_CONCURRENCY` 1 (สูงสุด 4) · rate limit `GPS_EXPORT_RATE_LIMIT_PER_HOUR` 10 ต่อผู้ใช้ · `GPS_DOWNLOAD_RATE_LIMIT_PER_MIN` 60 ต่อ IP · retention แถว Failed / Expired 12 เดือน
- integration test ใช้ prefix เฉพาะของไฟล์ ล้างข้อมูลของตัวเองก่อน/หลัง · ผู้ใช้ทดสอบผ่าน `createTestUsers` / `dropTestUsers`

## Review Focus

1. **ผู้ใช้ปิด dialog / รีเฟรชหน้า ระหว่างสร้างไฟล์** — เปิด dialog ใหม่ยังเห็นงานเดิมพร้อม % และดาวน์โหลดได้เมื่อเสร็จ (Task 7 test `reopening the dialog shows the running export`)
2. **กล้องไม่มีจุดเลยในช่วงที่ขอ / ทุกกล้องไม่มีจุด** — ไฟล์ยังสร้างได้ tab มีแค่หัวคอลัมน์ สรุปแสดง 0 ไม่ Failed (Task 4 test `device without points gets a header-only sheet`, Task 6 test `export with no points at all is Ready`)
3. **รหัสกล้องซ้ำกันเมื่อตัดอักขระ / ยาวเกิน 31 / ชนกับ "สรุป"** — ชื่อ tab ไม่ซ้ำ ไฟล์เปิดใน Excel ได้ (Task 2 test `sheet names stay unique case-insensitively`)
4. **ขอ export วันนี้ขณะ GpsPoll ยังเขียนจุดใหม่อยู่** — ไฟล์มีเฉพาะจุดก่อนเวลาเริ่มอ่าน จำนวนใน tab สรุป = แถวที่เขียนจริง (Task 6 test `points after the claim time are excluded`)
5. **ticket ของ MP4 ถูกส่งมาที่ปลายทาง GPS หรือกลับกัน** — 404 ทั้งสองทาง (Task 3 test `ticket of another kind does not open`, Task 5 test `evidence ticket cannot download a gps export`)

---

## File Structure

Server (`server/src/`)
- `db/schema.ts` · `drizzle/0019_gps_exports.sql` (+ meta) — ตาราง `GpsExports` + permission `tracking:export` + grants
- `common/auth/permission-catalog.ts` (+ test) · `modules/auth/auth.int-test.ts` (จำนวน 25)
- `common/queue/queue.constants.ts` · `common/queue/queue.module.ts` — queue `gps-export`
- `common/rate-limit/rate-limit-specs.ts` (+ test) — `gps-export`, `gps-download`
- `modules/evidence-export/download-ticket.ts` (+ test) — เพิ่มชนิด · `evidence-export.service.ts` ใช้ชนิด `evidence-export` · `evidence-storage.ts` (+ test) เพิ่ม `gpsExportDir()`
- `modules/gps-export/` — `gps-export-rules.ts` (+ test), `excel-cells.ts` (+ test), `gps-workbook.ts` (+ `gps-workbook.int-test.ts`), `gps-export-env.ts` (+ test), `dto/request-gps-export.dto.ts`, `dto/list-gps-exports.dto.ts`, `gps-export.service.ts`, `gps-export.controller.ts`, `gps-export.module.ts`, `gps-export-recovery.ts`, `gps-export.processor.ts`, `gps-export.worker.ts`, `gps-export-cleanup.job.ts`, `gps-export-worker.module.ts`, `gps-exports-schema.int-test.ts`, `gps-export-http.int-test.ts`, `gps-export.processor.int-test.ts`, `gps-export-cleanup.int-test.ts`
- `modules/retention/retention-rules.ts` · `retention.service.ts` · tests
- `app.module.ts` · `worker.module.ts` (+ test) · `test/int-helpers.ts`
- `package.json` (`exceljs` 4.4.0) · `.env.example` · `.env.production.example`

Client (`client/src/`)
- `features/users/permissionCatalog.ts` · `i18n/locales/th|en/users.ts`
- `components/ui/calendar-range-select.tsx` (+ test) — `minDate` / `maxDate`
- `features/tracking-history/gpsExports.api.ts` (+ test), `gpsExportRange.ts` (+ test), `components/GpsExportDialog.tsx` (+ test), `HistoryPage.tsx` (+ test)
- `i18n/locales/th|en/tracking.ts`

Docs
- `docs/blueprint/` Part 2, 4, 5, 6, 8, 9 (DL106 / Q82), README · `docs/runbooks/deploy-azure.md`, `local-dev.md` · `docs/superpowers/specs/2026-12-01-retention-design.md` · `CLAUDE.md`

---

### Task 1: Migration 0019 — `GpsExports` + permission `tracking:export`

**Files:**
- Modify: `server/src/db/schema.ts` (ตาราง `GpsExports` ถัดจาก `EvidenceExports`)
- Create: `server/drizzle/0019_gps_exports.sql` (+ `meta/_journal.json`, `meta/0019_snapshot.json`)
- Modify: `server/src/common/auth/permission-catalog.ts`, `permission-catalog.test.ts:14`, `server/src/modules/auth/auth.int-test.ts:98`
- Modify: `client/src/features/users/permissionCatalog.ts`, `client/src/i18n/locales/th/users.ts`, `en/users.ts`
- Modify: `server/src/modules/retention/retention-rules.ts`, `retention.service.ts`, `retention.int-test.ts`
- Modify: `server/src/test/int-helpers.ts` (`dropTestUsers`)
- Create: `server/src/modules/gps-export/gps-exports-schema.int-test.ts`

**Interfaces:**
- Produces: table `GpsExports` = `Id` (`pkId()`), `Status smallint NN default 1`, `Progress smallint NN default 0`, `DeviceIds bigint[] NN`, `FromDate date NN` (mode string), `ToDate date NN`, `StartAt tstz NN`, `EndAt tstz NN`, `RowCount bigint`, `FilePath varchar(500)`, `FileName varchar(200)`, `FileSizeBytes bigint`, `Checksum varchar(64)`, `ErrorMessage varchar(500)`, `RequestedBy userRef NN`, `RequestedAt tstz NN default now()`, `StartedAt`, `CompletedAt`, `ExpiresAt`, `CreatedAt`, `UpdatedAt` · `IX_GpsExport_User (RequestedBy, RequestedAt)` · `IX_GpsExport_Status (Status, ExpiresAt)` · `CK_GpsExport_Range` (`FromDate <= ToDate`) · `CK_GpsExport_Devices` (`cardinality(DeviceIds) between 1 and 30`) · `CK_GpsExport_Status` (`Status in (1,2,3,4,5)`)
- Produces: `PERMISSION_CODES` มี `'tracking:export'` ถัดจาก `'tracking:history'` · อยู่ใน `OPERATOR_PERMISSIONS` (⇒ `ADMIN` ด้วย) · ไม่อยู่ใน `VIEWER` / `TEAM_LEADER`
- Produces: `RETENTION_TABLES` มี `'GpsExports'` ถัดจาก `'EvidenceExports'` · `RetentionCutoffs.gpsExports = monthsAgo(now, 12)`

- [ ] **Step 1: เขียนเทส**
  - `permission-catalog.test.ts`: `toHaveLength(25)` · `tracking:export is granted to SUPER_ADMIN, ADMIN, OPERATOR only` (`ROLE_PERMISSIONS.VIEWER` / `TEAM_LEADER` ไม่มี)
  - `auth.int-test.ts:98` → `toHaveLength(25)`
  - `gps-exports-schema.int-test.ts`: `rejects an empty device list` (insert `DeviceIds = '{}'` ⇒ error มี `CK_GpsExport_Devices`) · `rejects 31 devices` · `rejects FromDate after ToDate` (`CK_GpsExport_Range`) · `accepts 30 devices`
  - `retention.int-test.ts`: `deletes Failed and Expired GpsExports older than 12 months, keeps Ready and recent rows`
- [ ] **Step 2: รัน** `cd server; npx vitest run src/common/auth/permission-catalog.test.ts` — Expected: FAIL (length 24)
- [ ] **Step 3:** แก้ catalog (server + client `PERMISSION_CATALOG` ตำแหน่งเดียวกัน) · label `users.permission.tracking:export` th `'Export ประวัติเส้นทาง (Excel)'` en `'Export route history (Excel)'` · เพิ่ม `GpsExports` ใน `schema.ts` (`bigint('DeviceIds', { mode: 'bigint' }).array().notNull()`, `date('FromDate', { mode: 'string' })`)
- [ ] **Step 4:** `npm run db:generate -- --name=gps_exports` แล้วต่อท้ายไฟล์ SQL:
  ```sql
  INSERT INTO "Permissions" ("Code", "Resource", "Action") VALUES ('tracking:export', 'tracking', 'export')
  ON CONFLICT ("Code") DO NOTHING;
  --> statement-breakpoint
  INSERT INTO "RolePermissions" ("RoleId", "PermissionId")
  SELECT r."Id", p."Id" FROM "Roles" r JOIN "Permissions" p ON p."Code" = 'tracking:export'
  WHERE r."Code" IN ('SUPER_ADMIN', 'ADMIN', 'OPERATOR')
  ON CONFLICT DO NOTHING;
  ```
- [ ] **Step 5:** retention: rule `GpsExports` เหมือน `EvidenceExports` (`RequestedAt < cutoff` และ `Status in (4, 5)`) · `dropTestUsers` ลบ `GpsExports where "RequestedBy" in ids` ก่อนลบ `Users`
- [ ] **Step 6: รัน** `npm run db:prepare:test` แล้ว `npx vitest run --config vitest.integration.config.ts src/db src/modules/retention src/modules/gps-export src/modules/auth/auth.int-test.ts` และ `npx vitest run src/common/auth` · client `cd client; npx vitest run src/features/users` — Expected: PASS (drift guard, reference-data sync, FK-index test, retention FK pin)
- [ ] **Step 7:** ไม่ commit

---

### Task 2: กติกาช่วงวัน ชื่อ tab ชื่อไฟล์ (pure)

**Files:**
- Create: `server/src/modules/gps-export/gps-export-rules.ts`, `gps-export-rules.test.ts`

**Interfaces:**
- Produces:
  - `GPS_EXPORT_STATUS = { QUEUED: 1, PROCESSING: 2, READY: 3, FAILED: 4, EXPIRED: 5 } as const`
  - `GPS_EXPORT_MAX_DEVICES = 30` · `GPS_EXPORT_TTL_MS = 24 * 3_600_000` · `GPS_EXPORT_KEEP_READY_PER_USER = 3` · `EXCEL_MAX_DATA_ROWS = 1_048_575` · `SUMMARY_SHEET_NAME = 'สรุป'`
  - `bangkokToday(now?: Date): string` (`YYYY-MM-DD`)
  - `earliestExportDay(now?: Date): string` — วันนี้ (Bangkok) ลบ 3 เดือนตามปฏิทิน · วันที่เกินสิ้นเดือนปัดเป็นวันสุดท้ายของเดือน
  - `parseExportDays(fromDate: string, toDate: string, now?: Date): { fromDate: string; toDate: string; startAt: Date; endAt: Date }` — `startAt` = 00:00 Bangkok ของ `fromDate` · `endAt` = 00:00 Bangkok ของวันถัดจาก `toDate` · ผิด ⇒ `AppException(400, 'INVALID_RANGE', …)`
  - `createSheetNamer(reserved: readonly string[]): (wanted: string) => string`
  - `gpsExportFileName(input: { fromDate: string; toDate: string; deviceCodes: readonly string[] }): string`
  - `writeProgress(done: number, total: number): number` — 0–99

- [ ] **Step 1: เขียนเทส** (`now` = `2026-12-03T05:00:00Z`)
  - `earliestExportDay`: `2026-09-03` · `now = 2026-05-31T05:00Z` ⇒ `2026-02-28` · `now = 2028-05-31T05:00Z` ⇒ `2028-02-29` · `now = 2026-12-02T18:00Z` (Bangkok 3 ธ.ค. 01:00) ⇒ `2026-09-03`
  - `parseExportDays('2026-09-03','2026-12-03')` ⇒ `startAt = 2026-09-02T17:00:00Z`, `endAt = 2026-12-03T17:00:00Z`
  - INVALID_RANGE + ข้อความ: `'2026-9-3'` ⇒ `'วันที่ไม่ถูกต้อง'` · `'2026-02-30'` ⇒ `'วันที่ไม่ถูกต้อง'` · from > to ⇒ `'วันเริ่มต้องไม่หลังวันสิ้นสุด'` · `toDate = '2026-12-04'` ⇒ `'เลือกวันในอนาคตไม่ได้'` · `fromDate = '2026-09-02'` ⇒ `'ย้อนหลังได้ไม่เกิน 3 เดือน (เริ่มได้ตั้งแต่ 03/09/2026)'`
  - `sheet names stay unique case-insensitively`: namer(`['สรุป']`) กับ `'CAM:01'`, `'CAM/01'`, `'cam?01'`, `'สรุป'`, `''`, `"'X'"`, ชื่อยาว 40 ตัว ⇒ `'CAM01'`, `'CAM01 (2)'`, `'cam01 (3)'`, `'สรุป (2)'`, `'กล้อง'`, `'X'`, 31 ตัวแรก · ทุกชื่อ ≤ 31 ตัว ไม่มี `[]:*?/\` · ชื่อยาว 31 ตัวที่ชนกัน ⇒ ตัดท้ายให้ `' (2)'` พอดี 31
  - `gpsExportFileName`: 2 กล้อง ⇒ `'gps-history_20260903-20261203.xlsx'` · 1 กล้อง `'SIM 0001/x'` ⇒ `'gps-history_SIM-0001-x_20260903-20261203.xlsx'`
  - `writeProgress(0, 0) === 0` · `writeProgress(50, 100) === 49` · `writeProgress(100, 100) === 99` · `writeProgress(150, 100) === 99`
- [ ] **Step 2: รัน** `npx vitest run src/modules/gps-export/gps-export-rules.test.ts` — Expected: FAIL (module not found)
- [ ] **Step 3:** เขียนตาม Interfaces · namer: ตัด `[]:*?/\`, trim, ตัด `'` หัวท้าย, ว่าง ⇒ `'กล้อง'`, ตัด 31 · ชนกัน (lowercase) ⇒ เติม ` (n)` โดยตัดชื่อฐานให้รวมไม่เกิน 31 · ใช้กับชื่อ tab ต่อ (`CAM01 (2)`) ด้วย
- [ ] **Step 4: รันเทสซ้ำ** — Expected: PASS
- [ ] **Step 5:** ไม่ commit

---

### Task 3: ticket ดาวน์โหลดมีชนิด + โฟลเดอร์ `gps-exports`

**Files:**
- Modify: `server/src/modules/evidence-export/download-ticket.ts`, `download-ticket.test.ts`
- Modify: `server/src/modules/evidence-export/evidence-export.service.ts` (`issueTicket`, `openDownload`)
- Modify: `server/src/modules/evidence-export/evidence-storage.ts`, `evidence-storage.test.ts`

**Interfaces:**
- Produces: `type DownloadKind = 'evidence-export' | 'gps-export'` · `sealDownloadTicket(payload: { kind: DownloadKind; exportId: bigint; userId: bigint; fileName: string }, key: Buffer, now?: Date): string` (seal field `k`) · `openDownloadTicket(ticket: string, kind: DownloadKind, key: Buffer, now?: Date): { exportId: bigint; userId: bigint; fileName: string } | null`
- Produces: `evidenceStorage().gpsExportDir(): string` = `join(root, 'gps-exports')`

- [ ] **Step 1: เขียนเทส** `download-ticket.test.ts`: `ticket of another kind does not open` (seal `gps-export` เปิดด้วย `evidence-export` ⇒ null และกลับกัน) · `ticket without a kind does not open` (seal body เก่าไม่มี `k` ด้วย `sealUrl` ⇒ null) · เทสเดิมส่ง kind · `evidence-storage.test.ts`: `gpsExportDir is under the root`
- [ ] **Step 2: รัน** `npx vitest run src/modules/evidence-export/download-ticket.test.ts src/modules/evidence-export/evidence-storage.test.ts` — Expected: FAIL
- [ ] **Step 3:** เขียนตาม Interfaces · `EvidenceExportService` ใช้ `'evidence-export'` ทั้งสองจุด
- [ ] **Step 4: รัน** unit ข้างบน + `npx vitest run --config vitest.integration.config.ts src/modules/evidence-export` — Expected: PASS
- [ ] **Step 5:** ไม่ commit

---

### Task 4: เขียน workbook แบบ streaming

**Files:**
- Modify: `server/package.json` (+ lock) — `"exceljs": "4.4.0"` (exact)
- Create: `server/src/modules/gps-export/excel-cells.ts`, `excel-cells.test.ts`
- Create: `server/src/modules/gps-export/gps-workbook.ts`, `gps-workbook.int-test.ts` (เขียนไฟล์จริงลง temp dir ไม่ต้องใช้ DB)

**Interfaces:**
- Consumes: `createSheetNamer`, `SUMMARY_SHEET_NAME`, `EXCEL_MAX_DATA_ROWS` (Task 2)
- Produces:
  - `excelDateTimeCells(at: Date): { date: Date; time: number }` — `date` = เที่ยงคืนของวันตามเวลาไทยในรูป UTC (exceljs เขียน serial จาก UTC) · `time` = วินาทีของวันตามเวลาไทย / 86400
  - `type GpsPoint = { at: Date; lat: number; lng: number }`
  - `type WorkbookDevice = { deviceId: bigint; code: string; name: string | null }`
  - `type WorkbookMeta = { fromDate: string; toDate: string; requestedByName: string; generatedAt: Date }`
  - `type WorkbookResult = { rowCount: number; devices: { deviceId: bigint; rows: number; sheets: string[] }[] }`
  - `writeGpsWorkbook(input: { filePath: string; meta: WorkbookMeta; devices: readonly WorkbookDevice[]; readBatches: (device: WorkbookDevice) => AsyncIterable<GpsPoint[]>; onRows?: (rowsWritten: number) => Promise<void>; signal?: AbortSignal; maxDataRowsPerSheet?: number }): Promise<WorkbookResult>`

- [ ] **Step 1: เขียนเทส**
  - `excel-cells.test.ts`: `2026-12-03T17:30:15Z` ⇒ `date` = `2026-12-04T00:00:00Z`, `time` = `(30*60+15)/86400` · `2026-12-03T16:59:59Z` ⇒ `date` = `2026-12-03T00:00:00Z`, `time` = `86399/86400`
  - `gps-workbook.int-test.ts` (อ่านกลับด้วย `new ExcelJS.Workbook().xlsx.readFile`):
    - `summary sheet comes first with counts of rows written`: 2 กล้อง (3 จุด, 0 จุด) ⇒ ชื่อ sheet `['สรุป', 'CAM-A', 'CAM-B']` · สรุปมีช่วง `03/09/2026 – 03/12/2026`, ชื่อผู้ export, แถวตาราง `CAM-A | ชื่อ | 3 | CAM-A` และ `CAM-B | … | 0 | CAM-B` · หมายเหตุ 4 ข้อตาม spec §5.3
    - `device sheet has the four columns`: หัว `['วันที่', 'เวลา', 'Latitude', 'Longitude']` · numFmt `dd/mm/yyyy`, `hh:mm:ss`, `0.000000`, `0.000000` · `views[0]` frozen `ySplit: 1` · autoFilter `A1:D1` · ค่า lat/lng ตรง
    - `device without points gets a header-only sheet`: CAM-B มี 1 แถว (หัว)
    - `rows beyond the cap continue on a numbered sheet`: `maxDataRowsPerSheet: 2` กับ 5 จุด ⇒ `CAM-A` (2), `CAM-A (2)` (2), `CAM-A (3)` (1) แต่ละ tab มีหัว · สรุปแสดงทั้ง 3 ชื่อ · `result.devices[0].sheets` ตรง
    - `aborting stops writing and rejects`: `signal` abort หลัง batch แรก ⇒ reject `AbortError`
    - `memory stays flat`: 300,000 จุด (batch 10,000) · `process.memoryUsage().heapUsed` หลังเขียนเพิ่มจากก่อนเขียนไม่เกิน 150 MB
- [ ] **Step 2: รัน** `npx vitest run src/modules/gps-export/excel-cells.test.ts` และ `npx vitest run --config vitest.integration.config.ts src/modules/gps-export/gps-workbook.int-test.ts` — Expected: FAIL
- [ ] **Step 3:** `npm install exceljs@4.4.0 --save-exact` · เขียน `writeGpsWorkbook` ด้วย `new ExcelJS.stream.xlsx.WorkbookWriter({ filename, useSharedStrings: false, useStyles: true })`:
  - เพิ่ม sheet "สรุป" **ก่อน** แต่ไม่ `commit()` แถวใดจนเขียนทุกกล้องเสร็จ ⇒ ลำดับ tab ใน workbook = สรุปก่อน · zip entry ของสรุปเปิดทีหลัง
  - sheet กล้อง: `addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] })` · ทุกแถว `row.commit()` · ครบ cap ⇒ `worksheet.commit()` แล้วเปิด sheet ต่อ
  - เรียก `onRows` ทุก ≥ 2 วินาที
  - ถ้าเทส `summary sheet comes first` หรือ `memory stays flat` ไม่ผ่านด้วยวิธีนี้ (exceljs เปิด stream ของสรุปตั้งแต่ addWorksheet) ⇒ **หยุดแล้วรายงาน** อย่าเปลี่ยนลำดับ tab เอง
- [ ] **Step 4: รันเทสซ้ำ** — Expected: PASS
- [ ] **Step 5:** ไม่ commit

---

### Task 5: API `/tracking/exports`

**Files:**
- Modify: `server/src/common/queue/queue.constants.ts`, `queue.module.ts`
- Modify: `server/src/common/rate-limit/rate-limit-specs.ts`, `rate-limit-specs.test.ts`
- Create: `server/src/modules/gps-export/dto/request-gps-export.dto.ts`, `dto/list-gps-exports.dto.ts`, `gps-export.service.ts`, `gps-export.controller.ts`, `gps-export.module.ts`, `gps-export-http.int-test.ts`
- Modify: `server/src/app.module.ts`

**Interfaces:**
- Consumes: `GPS_EXPORT_STATUS`, `parseExportDays`, `GPS_EXPORT_MAX_DEVICES` (Task 2) · `sealDownloadTicket` / `openDownloadTicket` kind `'gps-export'`, `evidenceStorage().absolute` (Task 3)
- Produces:
  - `GPS_EXPORT = 'gps-export'` · `type GpsExportJob = { exportId: string }` · `gpsExportJobId(id: bigint | string): string` = `gps-export-{id}` · `GPS_EXPORT_QUEUE` (symbol, export จาก `QueueModule`, null เมื่อไม่มี `REDIS_URL`)
  - `RateLimitName` เพิ่ม `'gps-export'` (`GPS_EXPORT_RATE_LIMIT_PER_HOUR`, 10, HOUR, `keyBy: 'user'`) และ `'gps-download'` (`GPS_DOWNLOAD_RATE_LIMIT_PER_MIN`, 60, MINUTE)
  - `type GpsExportView = { id: string; status: number; progress: number; fromDate: string; toDate: string; deviceCount: number; rowCount: string | null; fileName: string | null; fileSizeBytes: string | null; requestedAt: string; expiresAt: string | null; errorMessage: string | null }`
  - `GpsExportService`: `request(user: AuthUser, dto: RequestGpsExportDto): Promise<GpsExportView>` · `listMine(user: AuthUser, page: number, pageSize: number): Promise<Paged<GpsExportView>>` · `get(user: AuthUser, id: bigint): Promise<GpsExportView>` · `issueTicket(user: AuthUser, id: bigint): Promise<{ url: string; fileName: string }>` · `openDownload(ticket: string): Promise<{ absolutePath: string; fileName: string }>`
  - `RequestGpsExportDto { deviceIds: string[]; fromDate: string; toDate: string }` — `@IsArray @ArrayMinSize(1) @ArrayMaxSize(30) @ArrayUnique @Matches(/^\d{1,19}$/, { each: true })` · วันที่ `@Matches(/^\d{4}-\d{2}-\d{2}$/)`
  - `ListGpsExportsDto { page?: number (≥1, default 1); pageSize?: number (1–50, default 20) }`

- [ ] **Step 1: เขียนเทส** `gps-export-http.int-test.ts` (prefix `gpsx-http-` · กล้องทดสอบ 31 ตัว · queue ปิด หรือ stub `add`)
  - สิทธิ์: `VIEWER` POST ⇒ 403 · `TEAM_LEADER` POST ⇒ 403 · `OPERATOR` / `ADMIN` ⇒ 201 view `status 1`, `deviceCount`, `fromDate`/`toDate` ตามที่ส่ง · ถ้า grant `tracking:export` ให้ `VIEWER` ใน DB ⇒ 201
  - validation: 31 id ⇒ 400 `VALIDATION_FAILED` · id ซ้ำ ⇒ 400 · `[]` ⇒ 400 · `fromDate` ก่อน `earliestExportDay` ⇒ 400 `INVALID_RANGE` · id ไม่มี / ถูก soft-delete ⇒ 404 `DEVICE_NOT_FOUND` · กล้อง retired (Status 4) ⇒ 201
  - `second request while one is queued is 409`: `GPS_EXPORT_IN_PROGRESS` ข้อความ `'มีไฟล์ที่กำลังสร้างอยู่ รอให้เสร็จก่อน'` · พอแถวแรกเป็น Ready ⇒ ขอใหม่ได้
  - audit: POST สำเร็จมีแถว `REQUEST_GPS_EXPORT` `ResourceType 'GpsExports'` `ResourceId` = id, `Changes` มี `deviceIds`, `fromDate`, `toDate`
  - `GET /tracking/exports` คืนเฉพาะของตัวเองใน 24 ชม. ล่าสุดก่อน (แถวอายุ 25 ชม. ไม่อยู่) · envelope
  - `GET /:id` ของคนอื่น ⇒ 404 `EXPORT_NOT_FOUND`
  - ticket: แถว Queued ⇒ 404 `EXPORT_NOT_READY` · Ready หมดเวลา ⇒ 404 `EXPORT_EXPIRED` · Ready + ไฟล์จริงใต้ `gps-exports/` ⇒ 201 `{ url: '/api/tracking/exports/download?ticket=…', fileName }` + audit `DOWNLOAD_GPS_EXPORT`
  - download: ได้ไฟล์ `Content-Type` xlsx, `Cache-Control: no-store`, `Content-Disposition` มี fileName · ผู้ใช้ถูกระงับหลังออก ticket ⇒ 403 · role ถูกถอน `tracking:export` ⇒ 403 · `evidence ticket cannot download a gps export` (ticket ชนิด `evidence-export` id เดียวกัน ⇒ 404) และ ticket GPS ที่ `/api/evidence-exports/download` ⇒ 404
  - Ready ที่ไฟล์หาย ⇒ 404 `EXPORT_EXPIRED` และแถวเป็น Expired
- [ ] **Step 2: รัน** `npx vitest run --config vitest.integration.config.ts src/modules/gps-export/gps-export-http.int-test.ts` — Expected: FAIL (404 route)
- [ ] **Step 3:** queue + rate limit (+ เทส `rate-limit-specs.test.ts` ค่าเริ่มต้น 10/ชม. ต่อ user และ 60/นาที)
- [ ] **Step 4:** service:
  - `request`: `parseExportDays` → โหลด `Devices` (`IsDeleted = false`) ตาม id ครบไม่ครบ ⇒ 404 → เรียง `DeviceCode` → transaction `pg_advisory_xact_lock(hashtextextended('gps-export:user:{id}', 0))` → มี Queued/Processing ของ user ⇒ 409 → insert (`StartAt`/`EndAt` จาก parse) → หลัง commit `queue.add('export', …, { jobId })` ล้มเหลว = log warn
  - `openDownload`: เปิด ticket kind `'gps-export'` · user active + grants มี `tracking:export` (`PermissionCheckService.roleGrants`) · แถว `RequestedBy` = user ของ ticket · ตรวจไฟล์แบบ `EvidenceExportService.readyFile`
- [ ] **Step 5:** controller `@Controller('tracking/exports')` ลำดับ: `@Get('download')` (`@Public`, `@RateLimit('gps-download')`, sendFile แบบ MP4 แต่ `Content-Type` = `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`) → `@Get()` → `@Post()` (`@RequirePermission('tracking:export')`, `@Audit('REQUEST_GPS_EXPORT', 'GpsExports')`, `@RateLimit('gps-export')`) → `@Get(':id')` → `@Post(':id/download-ticket')` (`@Audit('DOWNLOAD_GPS_EXPORT', 'GpsExports')`) · `GpsExportModule` imports `AuthModule` · ลงใน `app.module.ts`
- [ ] **Step 6: รัน** เทส Task นี้ + `src/common/auth/route-guard-coverage.int-test.ts` — Expected: PASS (allowlist `@TeamScoped` ไม่เปลี่ยน)
- [ ] **Step 7:** ไม่ commit

---

### Task 6: Worker `media` — processor, recovery, cleanup

**Files:**
- Create: `server/src/modules/gps-export/gps-export-env.ts`, `gps-export-env.test.ts`, `gps-export-recovery.ts`, `gps-export.processor.ts`, `gps-export.worker.ts`, `gps-export-cleanup.job.ts`, `gps-export-worker.module.ts`, `gps-export.processor.int-test.ts`, `gps-export-cleanup.int-test.ts`
- Modify: `server/src/worker.module.ts`, `worker.module.test.ts`
- Modify: `server/.env.example`, `server/.env.production.example`

**Interfaces:**
- Consumes: `writeGpsWorkbook` (Task 4) · `gpsExportFileName`, `writeProgress`, `GPS_EXPORT_*` (Task 2) · `GPS_EXPORT_QUEUE`, `gpsExportJobId` (Task 5) · `evidenceStorage().gpsExportDir()` (Task 3)
- Produces:
  - `gpsExportEnv(env?): { concurrency: number; timeoutMinutes: number; timeoutMs: number; minFreeBytes: number }` — `GPS_EXPORT_CONCURRENCY` 1 (1–4) · `GPS_EXPORT_TIMEOUT_MINUTES` 60 (สูงสุด 1440) · `GPS_EXPORT_MIN_FREE_MB` 2048
  - `GPS_EXPORT_BATCH_ROWS = 10_000`
  - `failStuckGpsExports(db: DrizzleDB, cutoff: Date): Promise<bigint[]>`
  - `GpsExportProcessor.process(exportId: bigint): Promise<void>` · `abortActive(reason?: string): void`
  - `GpsExportCleanupJob.purgeExpired(now?: Date): Promise<number>` · `requeueStale(now?: Date): Promise<number>`
  - `GpsExportWorkerModule` — import โดย `WorkerModule.forRoles` เมื่อมี `media`

- [ ] **Step 1: เขียนเทส**
  - `gps-export-env.test.ts`: ค่าเริ่มต้น `{ concurrency: 1, timeoutMinutes: 60, minFreeBytes: 2048 * 1024 * 1024 }` · concurrency `'9'` ⇒ 4 · timeout `'5000'` ⇒ 1440 · ค่าเพี้ยน ⇒ ค่าเริ่มต้น
  - `worker.module.test.ts`: `media role imports GpsExportWorkerModule, other roles do not`
  - `gps-export.processor.int-test.ts` (prefix `gpsx-proc-` · `STORAGE_LOCAL_DIR` = temp dir):
    - `writes a Ready workbook`: 2 กล้อง จุด valid 3 + invalid 1 ⇒ Ready, `Progress 100`, `RowCount '3'`, `FilePath` `gps-exports/…_{id}.xlsx`, `FileName` จาก `gpsExportFileName`, `Checksum` = SHA-256 ของไฟล์, `ExpiresAt` = `CompletedAt` + 24 ชม. · อ่านไฟล์กลับได้ 3 แถว ไม่มีจุด invalid
    - `points after the claim time are excluded`: `toDate` = วันนี้ + จุดอนาคต 10 นาที ⇒ ไม่อยู่ในไฟล์ · `EndAt` = เวลา claim
    - `export with no points at all is Ready` (`RowCount '0'`)
    - `claims only Queued rows`: แถว Processing / Ready ⇒ ไม่แตะ
    - `low disk fails before reading`: `GPS_EXPORT_MIN_FREE_MB` = ค่าใหญ่มาก ⇒ Failed `'พื้นที่เก็บไฟล์ไม่พอ ลองใหม่ภายหลัง'`
    - `keeps only the three newest Ready files per user`: มี Ready 3 ไฟล์ก่อนหน้า ⇒ หลังเสร็จ ไฟล์เก่าสุดถูกลบและแถวเป็น Expired · ของผู้ใช้อื่นไม่แตะ
    - `abort marks the row Failed`: `abortActive()` ระหว่างเขียน ⇒ Failed `'ระบบปิดตัวระหว่างสร้างไฟล์ ให้สั่งใหม่'` ไม่มีไฟล์ `.part` ค้าง
    - `timeout marks the row Failed`: `GPS_EXPORT_TIMEOUT_MINUTES` สั้น (inject `timeoutMs`) ⇒ Failed `'ใช้เวลานานเกินกำหนด ให้ลดจำนวนกล้องหรือช่วงวัน'`
  - `gps-export-cleanup.int-test.ts`: Ready หมดอายุ ⇒ ลบไฟล์ + Expired · `.part` เก่ากว่า 1 ชม. ⇒ ลบ · Processing เก่ากว่า timeout + 5 นาที ⇒ Failed `'งานค้าง ให้สั่งใหม่'` · Queued เก่ากว่า 2 นาที ⇒ `queue.add` ด้วย `gps-export-{id}`
- [ ] **Step 2: รัน** `npx vitest run src/modules/gps-export/gps-export-env.test.ts src/worker.module.test.ts` และ integration ของ Task นี้ — Expected: FAIL
- [ ] **Step 3:** processor ตามลำดับ:
  1. claim: `UPDATE … SET Status 2, StartedAt now(), Progress 0, EndAt = least(EndAt, now()) WHERE Id = $1 AND Status = 1 RETURNING`
  2. `statfs(storage.root)` · `bavail * bsize < minFreeBytes` ⇒ Failed
  3. โหลด `Devices` ตาม `DeviceIds` (ไม่กรอง `IsDeleted`) เรียง `DeviceCode` · ชื่อผู้ขอจาก `Users`
  4. นับ `count(*)` ต่อกล้องเพื่อทำ progress เท่านั้น
  5. `readBatches` = keyset `DeviceId = x AND IsValidFix AND RecordedAt >= StartAt AND RecordedAt < EndAt AND RecordedAt > last ORDER BY RecordedAt LIMIT 10000`
  6. เขียนลง `gps-exports/{name}_{id}.xlsx.part` → SHA-256 → `rename` → Ready (UPDATE มีเงื่อนไข `Status = 2`) → ตัด Ready เกิน 3 ของผู้ใช้
  - error อื่น ⇒ Failed `'สร้างไฟล์ไม่สำเร็จ ลองใหม่อีกครั้ง'` + log อังกฤษ · ลบ `.part` ทุกกรณีที่ไม่สำเร็จ
- [ ] **Step 4:** worker / recovery / cleanup / module ตามแบบ `EvidenceExportWorker` / `EvidenceCleanupJob` (ไม่มี ffmpeg check) · `lockDuration` 120 s · `.env.example` / `.env.production.example`: `GPS_EXPORT_CONCURRENCY`, `GPS_EXPORT_TIMEOUT_MINUTES`, `GPS_EXPORT_MIN_FREE_MB`, `GPS_EXPORT_RATE_LIMIT_PER_HOUR`, `GPS_DOWNLOAD_RATE_LIMIT_PER_MIN` พร้อมคำอธิบายไทย
- [ ] **Step 5: รันเทสซ้ำ** — Expected: PASS
- [ ] **Step 6:** ไม่ commit

---

### Task 7: Client — ปุ่ม + dialog บนหน้าประวัติเส้นทาง

**Files:**
- Modify: `client/src/components/ui/calendar-range-select.tsx`, `calendar-range-select.test.tsx`
- Create: `client/src/features/tracking-history/gpsExports.api.ts`, `gpsExports.api.test.ts`, `gpsExportRange.ts`, `gpsExportRange.test.ts`, `components/GpsExportDialog.tsx`, `components/GpsExportDialog.test.tsx`
- Modify: `client/src/features/tracking-history/HistoryPage.tsx`, `HistoryPage.test.tsx`
- Modify: `client/src/i18n/locales/th/tracking.ts`, `en/tracking.ts`

**Interfaces:**
- Consumes: API Task 5 · `historyApi.devices` · `resolveDownloadUrl`, `triggerBrowserDownload`, `formatFileSize`, `stateOfStatus`, `isPending` จาก `features/evidence/evidenceDownload.ts` (สถานะเลขเดียวกัน)
- Produces:
  - `DateRangePicker` props ใหม่ `minDate?: Date; maxDate?: Date` — วันนอกช่วงกดไม่ได้ และเลื่อนเดือนออกนอกช่วงไม่ได้
  - `gpsExportsApi = { request(body: { deviceIds: string[]; fromDate: string; toDate: string }): Promise<GpsExportView>; list(): Promise<Paged<GpsExportView>>; ticket(id: string): Promise<{ url: string; fileName: string }> }` · `GPS_EXPORT_MAX_DEVICES = 30`
  - `earliestExportDay(now?: Date): string` · `bangkokToday(now?: Date): string` (กติกาเดียวกับ server Task 2)
  - `GpsExportDialog({ open, onOpenChange, initialDeviceId, initialFromDate, initialToDate }: { open: boolean; onOpenChange(open: boolean): void; initialDeviceId: string | null; initialFromDate: string | null; initialToDate: string | null })`

- [ ] **Step 1: เขียนเทส**
  - `calendar-range-select.test.tsx`: `days outside minDate and maxDate are disabled`
  - `gpsExportRange.test.ts`: ค่าเดียวกับ Task 2 (`2026-12-03` ⇒ `2026-09-03`, 31 พ.ค. ⇒ 28/29 ก.พ.)
  - `gpsExports.api.test.ts`: path `/tracking/exports`, `/tracking/exports/{id}/download-ticket`
  - `GpsExportDialog.test.tsx`:
    - เปิดมาพร้อมกล้อง `initialDeviceId` เป็น chip และช่วงวันเริ่มต้น · ไม่มี ⇒ วันนี้ถึงวันนี้
    - `limits the selection to 30 cameras`: ครบ 30 ⇒ ช่องเลือกกล้อง disabled และข้อความ `'เลือกได้สูงสุด 30 กล้อง'` · ตัวนับ `30 / 30`
    - ลบ chip ได้ · ไม่มีกล้อง ⇒ ปุ่ม "สร้างไฟล์" disabled
    - กด "สร้างไฟล์" ⇒ POST body `{ deviceIds, fromDate, toDate }` แล้วรายการแสดง "รอคิว"
    - `reopening the dialog shows the running export`: list คืนแถว Processing 40% ⇒ เห็น `'กำลังสร้าง 40%'` · poll ทุก 2 วินาทีขณะมีแถวค้าง · หยุด poll เมื่อไม่มี
    - แถว Ready ⇒ ปุ่ม "ดาวน์โหลด" เรียก ticket แล้ว `triggerBrowserDownload(url, fileName)` · แถว Failed แสดง `errorMessage` · Expired แสดง "หมดอายุ"
    - 409 `GPS_EXPORT_IN_PROGRESS` / 400 ⇒ แสดงข้อความไทยจาก server ในฟอร์ม
  - `HistoryPage.test.tsx`: ปุ่ม "Export Excel" มีเมื่อมี `tracking:export` · ไม่มีเมื่อไม่มีสิทธิ์
- [ ] **Step 2: รัน** `cd client; npx vitest run src/features/tracking-history src/components/ui/calendar-range-select.test.tsx` — Expected: FAIL
- [ ] **Step 3:** `DateRangePicker` ส่ง `disabled={[{ before: minDate }, { after: maxDate }]}` และ `startMonth` / `endMonth` ให้ `Calendar` เมื่อมีค่า
- [ ] **Step 4:** dialog: ช่องกล้องใช้ `SearchSelect` (ตัวเลือกที่เลือกแล้วไม่แสดงซ้ำ) + chip ปุ่มลบ · `DateRangePicker` `minDate = earliestExportDay`, `maxDate = วันนี้` · รายการ "ไฟล์ของฉัน (24 ชม.)" จาก `useQuery(['gps-exports', 'mine'])` `refetchInterval` 2000 เมื่อมีแถว Queued/Processing · POST สำเร็จ ⇒ invalidate · ปุ่ม "Export Excel" ใน `renderPanel` ใต้หัวข้อ แสดงด้วย `usePermission('tracking:export')` · ค่าเริ่มต้นช่วงวัน = วัน Bangkok ของ `query.from` / `query.to` ที่โหลดอยู่
- [ ] **Step 5:** i18n th / en (`tracking.export.*`): `button` "Export Excel" · `title` "Export ประวัติเส้นทาง (Excel)" · `cameras` "กล้อง" · `cameraCount` "{{count}} / 30" · `cameraLimit` "เลือกได้สูงสุด 30 กล้อง" · `range` "ช่วงวันที่" · `rangeHint` "ย้อนหลังได้ไม่เกิน 3 เดือน" · `note` "ไฟล์ใหญ่อาจใช้เวลาหลายนาที ปิดหน้าต่างได้ ไฟล์จะอยู่ในรายการด้านล่าง 24 ชั่วโมง" · `create` "สร้างไฟล์" · `mine` "ไฟล์ของฉัน (24 ชม.)" · `empty` "ยังไม่มีไฟล์" · `status.queued` "รอคิว" · `status.processing` "กำลังสร้าง {{progress}}%" · `status.ready` "พร้อมดาวน์โหลด" · `status.failed` "ไม่สำเร็จ" · `status.expired` "หมดอายุ" · `download` "ดาวน์โหลด"
- [ ] **Step 6: รันเทสซ้ำ** + `npm run typecheck` + `npm run lint` — Expected: PASS
- [ ] **Step 7:** ไม่ commit

---

### Task 8: เอกสาร + วัดเคสใหญ่สุด + CI

**Files:**
- Modify: `docs/blueprint/02-system-architecture.md`, `04-database-design.md`, `05-api-design.md`, `06-frontend-architecture.md`, `08-implementation-roadmap.md`, `09-risks-open-questions.md`, `README.md`
- Modify: `docs/runbooks/deploy-azure.md`, `docs/runbooks/local-dev.md`, `docs/superpowers/specs/2026-12-01-retention-design.md`, `CLAUDE.md`

- [ ] **Step 1:** blueprint (ภาษาไทย ชื่อจาก Part 4):
  - Part 4: ตาราง `GpsExports` + status enum + retention
  - Part 5: endpoint 5 ตัว + error `GPS_EXPORT_IN_PROGRESS` + permission matrix 25 ตัว (`tracking:export` ✓ SA / ADMIN / OPERATOR)
  - Part 2: worker `media` ทำ GPS export + queue `gps-export`
  - Part 6: ปุ่ม + dialog บน `/tracking/history`
  - Part 8: งานนี้อยู่ใต้ P1 เพิ่มเติม (หลัง DL77)
  - Part 9 §9.5: **DL106** (Q82 · 2026-12-03) สรุปการตัดสินใจ spec §2 + §8 + แก้ DL53 เรื่อง catalog 24 → 25
  - README summary
- [ ] **Step 2:** `CLAUDE.md`: ทุกจุด "24 codes" / "catalog ยัง 24" ⇒ 25 · bullet ใหม่ใต้ Current state สรุปงานนี้ (route, permission, worker `media`, env, ไม่มี @TeamScoped) · runbook: env 5 ตัวใหม่ใน §4 checklist + path `gps-exports/` บน PVC · spec retention เพิ่มแถว `GpsExports`
- [ ] **Step 3: ตรวจ Mermaid** ที่แก้ใน blueprint parse ได้ด้วย Mermaid 11
- [ ] **Step 4: วัดเคสใหญ่สุด** บน `bwc_test` (`$env:DATABASE_URL` ชี้ `bwc_test` ชัดเจน): สร้างกล้องทดสอบ 30 ตัว + `GpsLocations` ทุก 15 วินาที 92 วันด้วย `generate_series` (~16 ล้านแถว · ต้องมี partition ของเดือนเหล่านั้น: `ensureMonthlyPartitions`) แล้วเรียก `GpsExportProcessor.process` ผ่าน script ชั่วคราวใน scratchpad (ไม่เก็บใน repo) · บันทึก เวลา · ขนาดไฟล์ · RSS สูงสุดของ process ลงท้ายแผนนี้ · ลบข้อมูลทดสอบทิ้ง · **ถ้า** ไฟล์ > 1 GB หรือ RSS > 768 MB (pod `worker-media` limit 1Gi) หรือเวลา > 60 นาที ⇒ หยุดแล้วรายงานผู้ใช้ก่อนทำต่อ
- [ ] **Step 5: รัน** `cd server; npm run ci` และ `cd client; npm run lint; npm run typecheck; npm test; npm run build` — Expected: ผ่านทั้งหมด
- [ ] **Step 6:** สรุปไฟล์ที่เปลี่ยน + เสนอ commit message ให้ผู้ใช้ · ไม่ commit


## ผลวัดเคสใหญ่สุด

- วันที่วัด: 2026-12-08 · เครื่อง: local dev machine (Windows 11, 16 logical CPU) · PostgreSQL + Redis local · database `bwc_test` เท่านั้น
- ข้อมูล: กล้องทดสอบ 30 ตัว (`MEASURE-GPSX-01`…`30`) · `GpsLocations` ทุก 15 วินาที ย้อนหลัง 92 วัน ใส่ด้วย `generate_series` ทีละกล้อง รวม 15,897,600 แถว (529,920 ต่อกล้อง · `IsValidFix = true` ทั้งหมด) · ใส่ข้อมูลใช้เวลา ~5 นาที
- วิธีรัน: script ชั่วคราวใน scratchpad (ไม่อยู่ใน repo) สร้างแถว `GpsExports` สถานะ Queued ช่วง `now − 92 วัน` ถึงพรุ่งนี้ แล้วเรียก `GpsExportProcessor.process` ตรง ๆ ใน process เดียว · `STORAGE_LOCAL_DIR` ชี้โฟลเดอร์ชั่วคราว · สุ่มอ่าน `process.memoryUsage().rss` ทุก 500 ms
- ผล:

| ตัวชี้วัด | ค่า | เพดานที่ตั้งไว้ |
|---|---|---|
| จำนวนแถวที่เขียน (`RowCount`) | 15,896,910 | — |
| เวลา (ตั้งแต่ claim ถึง Ready) | 104.9 วินาที (~1.7 นาที) | 60 นาที |
| ขนาดไฟล์ `.xlsx` | 708,616,284 ไบต์ (~676 MiB) | 1 GB |
| RSS สูงสุดของ process | 354.7 MB (คงที่ ~349–354 MB ตลอดการเขียน) | 768 MB (pod `worker-media` limit 1Gi) |
| จำนวน tab | 31 (สรุป + 30 กล้อง · ไม่มีกล้องใดเกิน 1,048,575 แถว จึงไม่แยก tab) | — |

- ผ่านทุกเพดาน จึงไม่ปรับอะไร · ข้อสังเกต: ไฟล์ใหญ่สุดเข้าใกล้เพดาน 1 GB พอสมควร (~70%) ⇒ PVC ต้องมีที่ว่างอย่างน้อย `GPS_EXPORT_MIN_FREE_MB` ก่อนเริ่มงาน และผู้ใช้เก็บไฟล์ Ready ได้ 3 ไฟล์ล่าสุดต่อคน (ผู้ใช้ 3 คนที่แต่ละคนเก็บไฟล์เคสใหญ่สุดครบ 3 ไฟล์จะกินราว 6 GB)
- เวลาจริงบน pod จะนานกว่านี้ (disk / network ของ PVC และ CPU 1 core ของ `worker-media`) · ยังไม่ได้วัดบน pod
- ล้างข้อมูลทดสอบแล้ว: ลบแถว `GpsLocations`, กล้อง, ผู้ใช้, แถว `GpsExports` และไฟล์ออกจาก `bwc_test` · query นับหลังลบ: `GpsLocations` = 0, กล้อง `MEASURE-GPSX-%` = 0, ผู้ใช้ทดสอบ = 0, `GpsExports` = 0 · partition ว่างของเดือน 2026-08 ถึง 2026-10 ที่สร้างเพิ่มถูกลบด้วย เพราะ `retention.int-test.ts` สร้าง partition ชื่อปลอมที่ช่วงเวลาทับเดือนเหล่านั้น (ชน `would overlap`) · หลังลบข้อมูลต้อง `VACUUM FULL` partition เดือนปัจจุบัน + `ANALYZE "GpsLocations"` ไม่งั้น `history-plan.int-test.ts` เห็น Bitmap Heap Scan แทน Index Scan จากสถิติค้าง ⇒ ใครวัดซ้ำบน `bwc_test` ให้ทำสองข้อนี้


## ผลวัดเคสใหญ่สุดหลังเพิ่มระยะทาง (DL110)

- วันที่วัด: 2026-12-09 · เครื่องเดิม (Windows 11, i7-13620H) · database `bwc_test` เท่านั้น · Node 24 บน dev (image ใช้ Node 22)
- ข้อมูล: กล้องทดสอบ 30 ตัว × 92 วัน ทุก 15 วินาที = 15,897,600 จุด · ต่างจากรอบก่อนตรงที่จุดเคลื่อนที่จริง (วนเป็นวงกลมรัศมี ~5.5 กม. เคลื่อน 1 ชม. สลับจอดนิ่ง 1 ชม. พร้อม GPS แกว่ง ±4 ม.) เพื่อให้ `measureRoute` ทำงานเต็มที่ (มีทั้งเส้นทาง จุดแวะ และ smooth ตอนนิ่ง) · ใส่ข้อมูลใช้เวลา 227 วินาที
- วิธีรัน: script ชั่วคราวใน scratchpad เหมือนรอบก่อน เรียก `GpsExportProcessor.process` ตรง ๆ พร้อม `SettingsService` จริง (ค่าเริ่มต้นของ settings) · สุ่มอ่าน RSS ทุก 500 ms
- ผล:

| ตัวชี้วัด | ก่อนเพิ่มระยะทาง (2026-12-08) | หลังเพิ่ม · heap ปกติของ dev (limit ~4.3 GB) | หลังเพิ่ม · จำกัด heap `--max-old-space-size=384` | เพดาน |
|---|---|---|---|---|
| จำนวนแถว | 15,896,910 | 15,897,600 | 15,897,600 | — |
| เวลา claim ถึง Ready | 104.9 วินาที | 222.6 วินาที | 183.8 วินาที | 60 นาที |
| ขนาดไฟล์ | 708,616,284 ไบต์ | 705,229,885 ไบต์ | 705,277,503 ไบต์ | 1 GB |
| RSS สูงสุด | 354.7 MB | 612.9 MB | 348.0 MB | 768 MB |
| จำนวน tab | 31 | 32 (สรุป + ระยะทางรายวัน + 30 กล้อง) | 32 | — |

- ค่าในไฟล์ตรงกับที่คาด: ข้อมูลทดสอบวิ่งวันละ 12 ชม. ที่ ~13 กม./ชม. (≈ 160 กม./วัน) ได้ 158.2 กม./วัน · ยอดรวมต่อกล้อง ~14,553 กม. · tab ระยะทางรายวัน 2,790 แถว (30 กล้อง × 93 วัน · วันแรกและวันสุดท้ายนับเฉพาะส่วนในช่วง) · ไม่มีวันใดเป็นค่าประมาณ (ข้อมูลไม่มีช่วงขาดสัญญาณ)
- เวลาเพิ่ม ~118 วินาทีมาจาก `measureRoute` วันละครั้ง (2,790 วัน · ~40 ms ต่อวันที่มี 5,760 จุด) · ยังห่างเพดาน 60 นาทีมาก แม้บน pod CPU 1 core จะช้ากว่านี้
- RSS ที่ขึ้นเป็นขยะที่ GC ยังไม่เก็บ ไม่ใช่หน่วยความจำค้าง: ทดสอบ `writeGpsWorkbook` กับข้อมูลสังเคราะห์ชุดเดียวกัน (ไม่ผ่าน DB) heap ปกติ RSS 383 MB / heapUsed สูงสุด 172 MB · จำกัด heap (`--max-old-space-size=256` · limit 448 MB) RSS 262 MB / heapUsed 93 MB และเร็วกว่าเล็กน้อย (141 vs 148 วินาที) · รอบผ่าน DB ที่จำกัด heap 384 ได้ RSS 348.0 MB · บน pod limit 1Gi Node คำนวณเพดาน heap จาก memory ของ container จึงใกล้รอบที่จำกัด heap มากกว่ารอบ heap ปกติของ dev
- ล้างข้อมูลทดสอบแล้วทุกรอบ: `GpsLocations` = 0, กล้อง `MEASURE-GPSX-%` = 0, ผู้ใช้ทดสอบ = 0, `GpsExports` = 0 · partition `GpsLocations_202609` / `_202610` / `AuditLogs_202609` / `_202610` ที่สร้างเพิ่มถูก detach + drop · `VACUUM FULL` ทุก partition ของ `GpsLocations` + `ANALYZE` · ไฟล์ xlsx ใน temp ถูกลบ
