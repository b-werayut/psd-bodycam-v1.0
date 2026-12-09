# แดชบอร์ด `/` — สถานการณ์ตอนนี้ + สรุปการใช้งานย้อนหลัง

> สถานะ: ผู้ใช้สั่งให้เริ่มตาม blueprint (2026-12-01) · ต่อจาก P2 session engine ฝั่งกล้อง (DL89)
> อ้างอิง: Part 6 §แดชบอร์ด (MetricSummary, `/dashboard/overview`, อัปเดตจาก `session:*`) · Part 5 (`GET /dashboard/overview`, `dashboard:view`) · ต้นแบบ `C:\Git\Internal-BodyCam\client\src\features\dashboard` (อ่านอย่างเดียว — ดูรูปแบบแผงและ `DashboardFreshness`)

## 1. เป้าหมายและเหตุผล

ผู้ใช้ web (OPERATOR / ADMIN / VIEWER) เปิดหน้าแรกเพื่อรู้ **สถานการณ์ตอนนี้** ก่อน (กล้องกี่ตัวออนไลน์ ตัวไหนกำลังใช้งาน ใบงานวันนี้เป็นอย่างไร) และเห็น **สรุปการใช้งานย้อนหลัง** เป็นส่วนเสริม (ชั่วโมงใช้งานกล้อง 7 วัน กล้องที่ใช้มากสุด) — ผู้ใช้กำหนดลำดับนี้เอง
ตอนนี้หน้า `/` เป็นแค่รายการลิงก์ไปเมนู (`HomeRoute`) · ข้อมูลการใช้งานกล้องเพิ่งมีจริงจาก session engine (P2)

## 2. ขอบเขต

**ทำ**
- `GET /api/dashboard/overview` (`dashboard:view`) + หน้า `/` ใหม่แทนรายการลิงก์ (ผู้ไม่มี `dashboard:view` ยัง redirect ตามเดิม)
- แผง **สถานะกล้องตอนนี้** · **กล้องที่กำลังใช้งาน** · **ใบงานวันนี้** · **การใช้งาน 7 วัน** + **กล้องที่ใช้งานมากสุด**

**ตัดออก (ผู้ใช้: ตัดส่วนที่รอ matching)**
- session รอจับคู่, match rate, alert ฝั่งผู้ใช้ (`CAMERA_ACTIVE_NO_TEAM`, `RECORDING_OUTSIDE_WORK`) → P3b

**ไม่ทำรอบนี้ (ผู้ออกแบบ)**
- สถานะรับข้อมูลใบงาน (POST ล่าสุด + backlog) — เป็นเรื่องของ `SUPER_ADMIN` / ops และมากับ `integration:status` + แถบ stale ใน P3b
- แผง alert ล่าสุด — มากับหน้า แจ้งเตือน (ยังไม่มี API `/alerts`)
- กราฟด้วย echarts — ไม่เพิ่ม dependency (bundle เกิน 500 kB อยู่แล้ว) ใช้แท่ง SVG/CSS ตาม design system

## 3. แนวทาง (Approaches)

| แนวทาง | ผล |
|---|---|
| **A. endpoint เดียว `/dashboard/overview` คำนวณที่ server** | **เลือก** — ตาม blueprint · ตัวเลขชุดเดียวกันทุกคน · query เดียวต่อการรีเฟรช · ใช้ DSS status cache เดิม |
| B. client ประกอบเองจาก `/devices`, `/work-orders`, … | ไม่ใช้ — หลาย request, ไม่มี endpoint ให้ session / usage, ต้องโหลดข้อมูลทั้งหมดมานับ |
| C. materialized summary / ตารางสรุปรายวัน | ไม่ใช้ — ข้อมูลยังเล็ก (100 กล้อง, retention 3 เดือน) · query สดพอ · เพิ่มงาน job + consistency |

## 4. Server — `GET /api/dashboard/overview`

module ใหม่ `server/src/modules/dashboard` · `@RequirePermission('dashboard:view')` · **ไม่ `@Audit`** (ผู้ออกแบบ: เป็นภาพรวมอ่านอย่างเดียวที่รีเฟรชทุก 60 วินาที แบบเดียวกับ `GET /evidence-exports/:id` ที่ไม่ audit) · scope `all` (ทุก web role) · เวลาใช้ DB `now()` · วันใช้ Asia/Bangkok

```
{
  generatedAt: ISO,
  cameras: { total, online, offline, unknown },
  activeSessions: [{ sessionId, deviceId, deviceCode, deviceName, platformState, startedAt, idleOrCharging }],
  workOrders: { planned, open, closedToday, cancelledToday },
  usage: {
    days: [{ date: 'YYYY-MM-DD', usageSeconds, camerasUsed, sessions }],   // 7 วัน รวมวันนี้ เรียงเก่า → ใหม่
    topCameras: [{ deviceId, deviceCode, deviceName, usageSeconds, sessions }]  // 7 วัน · มากสุด 5 ตัว
  }
}
```

- **กล้อง**: `Devices` ที่ไม่ถูกลบและไม่ retire (`Status ≠ 4`) · สถานะจาก DSS status cache เดียวกับ `GET /devices` (`DeviceStatusDisplayService.statuses`, fail-open) · id เป็น string
- **กำลังใช้งาน**: `TrackingSessions` ที่ `EndedAt IS NULL` เรียง `StartedAt` เก่าสุดก่อน · `idleOrCharging` = `MatchState 4` + `Classification 1` · `platformState` จาก cache เดียวกัน
- **ใบงานวันนี้**: `planned` = Status 6 ที่ `PlannedStartAt` อยู่ในวันนี้ · `open` = Status 1 ทั้งหมด · `closedToday` / `cancelledToday` = Status 2 / 3 ที่ `ClosedAt` อยู่ในวันนี้
- **การใช้งาน**: ส่วนของ session ที่ทับแต่ละวัน (session ที่ยังเปิดนับถึง `now`) · **ไม่นับ** `IdleOrCharging` · `camerasUsed` = จำนวนกล้องที่มีการใช้งาน > 0 ในวันนั้น · `sessions` = จำนวน session ที่ทับวันนั้น · คำนวณด้วย pure function (`usageByDay`) แยกทดสอบ

## 5. Client — หน้า `/`

```
แดชบอร์ด                                        อัปเดตล่าสุด 10:42:05  [รีเฟรช]
┌ กล้องทั้งหมด 1 ┐┌ ออนไลน์ 1 ┐┌ ออฟไลน์ 0 ┐┌ ไม่ทราบสถานะ 0 ┐┌ กำลังใช้งาน 1 ┐
กำลังใช้งานตอนนี้                       │ ใบงานวันนี้
 1000027 · Bodytest  เริ่ม 00:01  2:14 ชม. [ดูสด] │ รอเริ่ม 2 · กำลังดำเนินการ 1 · ปิดวันนี้ 3 · ยกเลิก 0
การใช้งาน 7 วันที่ผ่านมา                    │ กล้องที่ใช้งานมากสุด (7 วัน)
 ▂ ▅ ▇ ▃ ▁ ▆ █                               │ 1000027 · Bodytest  14 ชม. 12 นาที · 9 ครั้ง
```

- `features/dashboard/`: `dashboard.api.ts`, `useDashboardOverview.ts`, `DashboardPage.tsx` + แผงย่อย · ใช้ `PageHeader`, `MetricSummary`, `DataPanel`, `AsyncState`, `DeviceStateBadge` ของ design system
- `HomeRoute`: ผู้มี `dashboard:view` เห็น `DashboardPage` (แทนรายการลิงก์) · ผู้ไม่มียัง redirect ไปเมนูแรกตามเดิม
- รีเฟรช: อัตโนมัติทุก 60 วินาที + ปุ่มรีเฟรช + เมื่อได้ `session:opened` / `session:closed` / `workorder:changed` (debounce 2 วินาที; ผู้ไม่มี `tracking:view` ไม่ได้ `session:*` ก็ยังได้รอบ 60 วินาที) · แสดง "อัปเดตล่าสุด"
- "กำลังใช้งาน": ระยะเวลานับเดินบนหน้าจอ · ป้าย "ชาร์จที่ฐาน" เมื่อ `idleOrCharging` · ปุ่ม **ดูสด** (เปิด `LiveStreamDialog` เดิม) เฉพาะกล้องออนไลน์ + ผู้มี `streaming:view-live` · ว่าง ⇒ "ยังไม่มีกล้องที่กำลังใช้งาน"
- การ์ดตัวเลขกล้องกดแล้วไป `/tracking` · ใบงานแต่ละสถานะกดแล้วไป `/work-orders` ที่แท็บนั้น (ผู้มีสิทธิ์)
- กราฟ 7 วัน: แท่ง SVG/CSS แสดงเวลาใช้งานรวมต่อวัน · tooltip / label มีวันที่ (พ.ศ. แบบหน้าอื่น), เวลาใช้งาน, จำนวนกล้อง · ทุกแท่งมี aria-label
- เวลาใช้งานในกราฟ 7 วันและกล้องที่ใช้งานมากสุดแสดงเป็น ชม. + นาที (ปัดเป็นนาทีใกล้สุด · ต่ำกว่า 1 ชม. แสดงแค่นาที เช่น `54 นาที` · นาทีเป็น 0 แสดงแค่ชั่วโมง เช่น `3 ชม.` · ที่เหลือ เช่น `14 ชม. 12 นาที`) — เปลี่ยนจากทศนิยมชั่วโมง 2026-12-09
- i18n `dashboard.*` th/en · ไม่เอ่ยถึงแหล่งข้อมูล (DL64) · ไม่มี comment ในโค้ด · มือถือ: แผงเรียงเป็นคอลัมน์เดียว

## 6. การทดสอบ / พิสูจน์

- unit: `usageByDay` (session ข้ามเที่ยงคืน Bangkok, session ที่ยังเปิด, ไม่นับ IdleOrCharging, วันไม่มีข้อมูล = 0, topCameras เรียง/ตัด 5)
- int: overview กับ DB จริง (กล้อง retire / ลบไม่นับ, ใบงานแต่ละสถานะ, session เปิด/ปิด, ไม่มี `dashboard:view` ⇒ 403, TEAM_LEADER ⇒ 403)
- client: แผงแต่ละสถานะ (โหลด / ว่าง / error / มีข้อมูล), ปุ่มดูสดตามสิทธิ์+ออนไลน์, รีเฟรชเมื่อได้ `session:*`
- **พิสูจน์ด้วยข้อมูลจริง**: เปิด `/` ใน browser กับ dev DB ⇒ ตัวเลขกล้อง / session / ชั่วโมง 7 วันตรงกับ `sessions:verify` และ timeline ของกล้อง 1000027

## 7. เอกสารที่ต้องอัปเดต

Part 9 §9.5 **DL90 (Q66)** · Part 5 (`/dashboard/overview` response จริง, ไม่ audit) · Part 6 (แผงที่ทำแล้ว / ที่ตัดไป P3b) · Part 8 · CLAUDE.md (สถานะ)
