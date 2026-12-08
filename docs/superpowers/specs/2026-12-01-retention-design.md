# Retention — ลบข้อมูลที่เก่าเกินกำหนด (job `Retention`)

> สถานะ: อนุมัติแล้ว (2026-12-01) · ผู้ใช้: "ตกลง เขียน spec เลย" · Phase P6 ส่วนแรก
> อ้างอิง: Part 4 §4.5 (ตารางระยะเวลาเก็บ — **[Confirmed — Q12]**, DL72) · Part 2 (job `Retention` ใน worker `tracking`) · โค้ด `server/src/modules/tracking/partition-maintenance.job.ts` (รูปแบบ job รายวัน + lock) และ `server/src/db/partitions.ts` (ชื่อ partition `<Table>_YYYYMM` เดือน UTC)

## 1. เป้าหมายและเหตุผล

ตอนนี้ระบบยังไม่ลบข้อมูลใดเลย ข้อมูล GPS, ประวัติสถานะ, session, ใบงาน, audit ฯลฯ โตไม่หยุด · ต้องลบตามระยะเวลาที่ผู้ใช้ยืนยันไว้ (Q12: GPS 3 เดือน · ใบงาน 3 เดือน · audit 12 เดือน · ไม่มี archive) ก่อน go-live ทั้งเพื่อ PDPA และเพื่อให้ query (เช่น แดชบอร์ด — DL90) ไม่ช้าลงเรื่อย ๆ

**สำเร็จ** = job รายวันลบเฉพาะแถวที่เก่าเกินกำหนดของแต่ละตาราง ไม่ลบแถวที่ยังใช้อยู่ ไม่ละเมิด FK · ดูล่วงหน้าได้ว่าจะลบอะไร (`retention:report`)

## 2. ขอบเขต

**ทำ** — ตารางที่มีอยู่แล้วทั้งหมดใน §4.5:

| ข้อมูล | เก็บ | เงื่อนไขลบ (เวลา = DB `now()`) | วิธีลบ |
|---|---|---|---|
| `GpsLocations` | 3 เดือน | partition ของเดือนที่เริ่มก่อน `date_trunc('month', now) − 3 months` (เก็บเดือนปัจจุบัน + 3 เดือนก่อน) · แถวใน `GpsLocations_default` ที่ `RecordedAt` < ขอบเดียวกัน | DETACH + DROP partition · DELETE ชุด (default) |
| `AuditLogs` | 12 เดือน | partition ของเดือนที่เริ่มก่อน `date_trunc('month', now) − 12 months` · แถวใน `AuditLogs_default` ที่ `OccurredAt` < ขอบเดียวกัน | DETACH + DROP partition · DELETE ชุด (default) |
| `DeviceStatusHistory` | 3 เดือน (DL72) | `ObservedAt` < `now − 3 months` | DELETE ชุด |
| `WorkOrders` + `WorkOrderEvents` + `BookingJobs` | 3 เดือนหลังปิด | `WorkOrders.ClosedAt` < `now − 3 months` (Status 2 / 3 · ใบ Open / Planned ไม่มี `ClosedAt` ⇒ ไม่ลบ) · `BookingJobs` ของใบที่ลบ (1:1) | DELETE ชุดตามลำดับ FK (§4) |
| `TrackingSessions` | 3 เดือนหลังจบ | `EndedAt` < `now − 3 months` (ที่ผูกใบงานถูกลบพร้อมใบงาน · ตอนนี้ทุกแถว `WorkOrderId` null) · session ที่ยังเปิดไม่ลบ · session ที่ปิดล่าสุดของกล้องแต่ละตัวไม่ลบ (จุดเริ่มต่ำสุด `lastEndedAt` ของ SessionSweep) และใบงานที่ผูกมันรอจนกล้องปิด session ที่ใหม่กว่า — final review M5 | DELETE ชุด |
| `StreamingSessions` + `TalkSessions` | 12 เดือน | `RequestedAt` < `now − 12 months` และจบแล้ว (`EndedAt` ไม่ null) | DELETE ชุด (talk ก่อน) |
| `EvidenceExports` (แถว) | 12 เดือน | `RequestedAt` < `now − 12 months` และ Status 4 Failed / 5 Expired | DELETE ชุด (ไฟล์ MP4 ลบหลัง 24 ชม. โดย `EvidenceCleanup` อยู่แล้ว) |
| `GpsExports` (แถว · เพิ่มโดย DL106) | 12 เดือน | `RequestedAt` < `now − 12 months` และ Status 4 Failed / 5 Expired | DELETE ชุด (ไฟล์ Excel ลบหลัง 24 ชม. โดย `GpsExportCleanup` อยู่แล้ว · FK `RequestedBy` → `Users`) |
| `Alerts` | 90 วัน | `OccurredAt` < `now − 90 days` (ทุกสถานะ — ถ้าเงื่อนไขยังอยู่ ระบบสร้าง alert ใหม่เอง) | DELETE ชุด |
| `IntegrationInbox` | 30 วัน | `ReceivedAt` < `now − 30 days` และ Status 2 Processed / 4 Ignored เท่านั้น (Pending / Failed / Dead ไม่ลบ — Dead เก็บจนกว่าจะประมวลผลใหม่ DL54 · Pending / Failed ค้างนานได้เมื่อ worker `integration` หยุด — final review I1) | DELETE ชุด |
| `IntegrationCallLogs` | 30 วัน | `OccurredAt` < `now − 30 days` | DELETE ชุด |

**ไม่ทำ**
- ตารางที่ยังไม่มี: `RecordingSegments` (DL91), `MatchAttempts`, `Notifications` — เพิ่มกฎตอนสร้างตาราง
- `dss."RequestLogs"` — DSS middleware ลบเอง (Part 4 §4.4 I)
- archive / export ก่อนลบ (Q12: ไม่มี archive)
- ปรับระยะเวลาผ่านหน้า ตั้งค่าระบบ — เป็นนโยบายที่ยืนยันแล้ว (Q12) จึงเป็นค่าคงที่ในโค้ด

**ห้าม (anti-goals)**
- ลบแถวที่ยังใช้งาน: session เปิด, session ที่ปิดล่าสุดของกล้อง, ใบงาน Open / Planned, inbox Pending / Failed / Dead, export ที่ยังไม่จบ, สตรีมที่ยังไม่จบ
- ละเมิด FK หรือทิ้ง reference ที่ชี้ไปแถวที่ลบแล้ว
- ลบตอน worker start (deploy บ่อย) — รันตามเวลาเท่านั้น
- comment ในโค้ด (CLAUDE.md)

## 3. แนวทาง (Approaches)

| แนวทาง | ผล |
|---|---|
| **A. job รายวันใน worker `tracking` ลบเป็นชุด + DROP partition** | **เลือก** — ตาม blueprint · ควบคุมลำดับ FK และ null-out reference ได้ · ใช้รูปแบบเดียวกับ `PartitionMaintenance` |
| B. ให้ Postgres ลบเอง (`pg_cron` / TTL extension) | ไม่ใช้ — เครื่อง dev และ K8s ไม่มี extension · คุมลำดับ FK ไม่ได้ |
| C. ลบตอนเขียนข้อมูลใหม่ (lazy delete) | ไม่ใช้ — กระจาย cost ไปทุก request · ตารางที่ไม่มีการเขียนใหม่จะไม่ถูกลบเลย |

## 4. ลำดับการลบ (FK) และการจัดการ reference

FK ที่เกี่ยวข้อง (จาก `schema.ts`): `TrackingSessions.WorkOrderId` / `PrevSessionId` (self) · `WorkOrderEvents.WorkOrderId` (NN) / `BookingJobId` · `Alerts.WorkOrderId` / `BookingJobId` · `EvidenceExports.WorkOrderId` · `WorkOrders.BookingJobId` (NN) · `TalkSessions.StreamingSessionId` (NN)

ลำดับต่อรอบ:
1. `IntegrationCallLogs` · `IntegrationInbox` · `Alerts` · `DeviceStatusHistory`
2. `TalkSessions` แล้ว `StreamingSessions`
3. `EvidenceExports` · `GpsExports`
4. ใบงาน (ต่อชุดของ `WorkOrders.Id` ที่ถึงกำหนด, ใน transaction เดียวต่อชุด):
   - `TrackingSessions` ที่ `WorkOrderId` อยู่ในชุด (ตัดลิงก์ `PrevSessionId` ของ session อื่นที่ชี้มาก่อน — ข้อ 5)
   - `WorkOrderEvents` ที่ `WorkOrderId` อยู่ในชุด
   - ตั้ง `Alerts.WorkOrderId` / `BookingJobId` และ `EvidenceExports.WorkOrderId` = null ที่ชี้มาชุดนี้ (ข้อมูลที่เก็บนานกว่ายังอยู่ได้)
   - `WorkOrders` ในชุด แล้ว `BookingJobs` ของใบเหล่านั้น (ตั้ง `WorkOrderEvents.BookingJobId` = null ที่ยังชี้อยู่ก่อน ถ้ามี)
5. `TrackingSessions` ที่ไม่มีใบงานและ `EndedAt` เกินกำหนด: ใน transaction เดียวต่อชุด ตั้ง `PrevSessionId = null` ให้แถวที่ **ไม่อยู่ในชุด** แต่ชี้ไปแถวในชุด แล้วลบชุด
6. partition (`GpsLocations`, `AuditLogs`): DELETE ชุดใน `_default` ที่เก่ากว่าขอบ · DETACH + DROP partition เดือนที่เก่ากว่าขอบ (ทีละ partition)

ชุดละ 5,000 แถว (`DELETE … WHERE "Id" IN (SELECT "Id" … ORDER BY "Id" LIMIT 5000)`) แต่ละชุดเป็น transaction ของตัวเอง · ต่อรอบต่อตารางไม่เกิน 200 ชุด (1M แถว) ที่เหลือรอบถัดไป (กัน job ยาวเกิน)

## 5. Job และ CLI

- `RetentionJob` ใน worker `tracking` (`TrackingWorkerModule`): ตั้งเวลาไปรอบถัดไป **03:30 Asia/Bangkok** ทุกวัน (คำนวณใหม่ทุกครั้ง ไม่รันตอน start) · lock Redis `retention:daily` TTL 1800 วินาที (Redis ล่ม ⇒ ข้ามรอบนั้น) · ปิดด้วย env `RETENTION_ENABLED=false` (default เปิด)
- log ภาษาอังกฤษหนึ่งบรรทัดต่อตาราง: จำนวนแถว / partition ที่ลบ, เวลาที่ใช้ · error ของตารางหนึ่งไม่หยุดตารางอื่น
- `RetentionService.plan(now)` คืนรายการ "จะลบอะไร" (จำนวนแถวต่อตาราง, partition ที่จะ drop, ขอบเวลา) โดยไม่ลบ · `RetentionService.apply(now)` ลบจริงและคืนจำนวนที่ลบ
- CLI `npm run retention:report` (ไม่ลบ · พิมพ์ตารางภาษาอังกฤษ) และ `npm run retention:report -- --apply` (ลบจริงหนึ่งรอบ ใช้ตอนดูแลระบบ) · exit 0 สำเร็จ, 1 มี error, 2 argument ผิด

## 6. การทดสอบ — พิสูจน์ว่าใช้งานได้จริง

- unit: คำนวณขอบเวลา (3 เดือน / 12 เดือน / 90 วัน / 30 วัน จาก `now`) · เลือก partition ที่จะ drop จากชื่อ `<Table>_YYYYMM` (ขอบเดือน, ปีข้าม, ชื่อที่ไม่ตรงรูปแบบไม่แตะ, `_default` ไม่ drop) · เวลา 03:30 Bangkok รอบถัดไป
- integration (DB จริง, ข้อมูลเก่า / ใหม่ปนกัน): แต่ละตารางลบเฉพาะแถวที่ถึงกำหนด · แถวที่ยังใช้อยู่ไม่ถูกลบ (session เปิด, ใบงาน Open/Planned, inbox Dead, export Ready, สตรีมไม่จบ) · ใบงานเก่าลบพร้อม events / sessions / BookingJobs และ null-out alerts / exports · สาย `PrevSessionId` ข้ามขอบไม่ทำให้ FK พัง · partition เดือนเก่าถูก drop และแถวเก่าใน `_default` ถูกลบ · ชุดละ 5,000 ทำงานเมื่อมีมากกว่าหนึ่งชุด · `plan()` นับตรงกับที่ `apply()` ลบ · รอบที่สองไม่ลบอะไรเพิ่ม
- พิสูจน์บน dev DB: `npm run retention:report` แสดงขอบเวลาและจำนวน (คาดว่า 0 เพราะข้อมูลยังไม่เก่าถึง) · ไม่ใช้ `--apply` บน dev DB ที่มีข้อมูลทดสอบกล้องจริง

## 7. เอกสารที่ต้องอัปเดต

Part 9 §9.5 **DL92 (Q68)** · Part 4 §4.5 (ทำแล้ว + ลำดับ FK + null-out + ไม่ลบตอน start) · Part 2 (job `Retention` 03:30 Bangkok, env) · Part 8 (P6 สถานะ) · runbook (`retention:report`) · `.env.example` (`RETENTION_ENABLED`) · CLAUDE.md
