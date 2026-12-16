# กล้องที่หายจาก DSS ซ่อนจาก role อื่น · คอลัมน์ "ใน DSS" · sync อัตโนมัติเมื่อเปิดหน้า กล้องในระบบ

> สถานะ: ทำแล้ว 2026-12-15 · ผู้ใช้อนุมัติ 2026-12-15 (Q90 → DL114 · **แก้ DL111** ข้อ "ไม่มี sync อัตโนมัติตอนเปิดหน้า / ไม่ซ่อนกล้อง" และ **แก้ DL71 / DL53** ส่วน "กล้องที่หายจาก DSS ยังแสดงทุกที่")
> อ้างอิง: spec `2026-12-10-devices-page-design.md` (DL111) · `DeviceSyncService` + `device-sync.plan.ts` · Part 4 `Devices` · Part 5 §5.3

## 1. เป้าหมายและเหตุผล

ผู้ใช้ต้องการให้รายการกล้องในระบบตรงกับ DSS: กล้องที่ DSS ไม่มีแล้วไม่ควรโผล่ให้ผู้ใช้ทั่วไปเห็น (เดิมผู้ใช้ขอ "ลบไปเลย" แต่ลบจริงไม่ได้เพราะกล้องผูกกับประวัติ GPS / session / ไลฟ์ / MP4 / แจ้งเตือน) และผู้ดูแล (SUPER_ADMIN / ADMIN) ต้องเห็นได้ชัดหลัง sync ว่ากล้องตัวไหนพบหรือไม่พบใน DSS โดยไม่ต้องกดปุ่ม sync เองทุกครั้งที่เข้าหน้า

ตอนนี้: `DeviceSync` (ทุก 1 ชม. + ปุ่ม sync) ตั้ง `Devices.VendorMissingSince` เมื่อรอบที่ DSS ส่งรายการครบแล้วไม่มีกล้อง และล้างเมื่อกล้องกลับมา · ไม่ลบกล้อง · ทุกหน้ายังแสดงกล้องนั้นให้ทุก role · หน้า `/devices` แสดง "หายจาก DSS ตั้งแต่ …" ใต้ป้ายสถานะ + แท็บ "หายจาก DSS"

## 2. ขอบเขต

**ทำ**
1. กติกาการมองเห็น: กล้องที่ `VendorMissingSince IS NOT NULL` มองไม่เห็นสำหรับผู้ใช้ที่ไม่มี `org:manage` ทุกจุดที่ผู้ใช้อ่าน / ใช้กล้อง (§4)
2. หน้า `/devices`: คอลัมน์ "ใน DSS" เฉพาะผู้มี `org:manage` (§6)
3. หน้า `/devices`: sync อัตโนมัติ 1 ครั้งเมื่อเปิดหน้า เฉพาะผู้มี `org:manage` (§5)

**ไม่ทำ**
- ลบกล้อง (hard / soft delete) · `IsDeleted` ไม่แตะ · ประวัติทั้งหมดคงอยู่ตาม retention เดิม
- ปุ่มเปิด / ปิดใช้งานกล้องรายตัว (`Status` 2) — ผู้ใช้พักไว้ก่อน ("ยังไม่ต้องทำ")
- เปลี่ยนงานเบื้องหลัง: `SessionSweep`, `GpsPoll`, `CameraStatusRefreshJob`, `DeviceSync`, `Retention`, inbox projection (`booking-projection.service`), processor ของ MP4 / GPS export — ระบบยังเห็นกล้องทุกตัว
- permission ใหม่ · catalog คง 25 · migration ไม่มี (ใช้คอลัมน์ `VendorMissingSince` ที่มีแล้ว)

## 3. แนวทาง (Approaches)

| แนวทาง | ผล |
|---|---|
| **1. เงื่อนไขกลางตัวเดียวใส่ใน SQL ของทุก query ที่ผู้ใช้อ่านกล้อง** | **ผู้ใช้เลือก** — ตรงกับแบบที่ทุก query กรอง `IsDeleted` เองอยู่แล้ว และกติกา "data scope ที่ชั้น query" · กันลืมด้วย integration test ไล่ทุก endpoint |
| 2. service กลางคืนชุด id ที่มองเห็นต่อ request (แบบ `TeamScopeService`) | ไม่ใช้ — query เพิ่มทุก request และยังต้องแก้ทุก module เท่าเดิม |
| 3. ซ่อนที่ client อย่างเดียว | ตัดทิ้ง — API ยังส่งกล้องออกไป ผิดกติกา data scope |

## 4. กติกาการมองเห็น (server)

### 4.1 นิยาม
- **ผู้เห็นกล้องที่หาย** = `roleCode === 'SUPER_ADMIN'` หรือ (`ROLE_SCOPE` ของ role เป็น `all` **และ** มี `org:manage`) (ค่าเริ่มต้น: SUPER_ADMIN, ADMIN) — ใช้ permission ไม่ผูกชื่อ role เพื่อให้ปรับได้จากหน้า roles · scope `team` (`TEAM_LEADER`) **ซ่อนเสมอ** แม้มีคนให้ `org:manage` ในหน้า roles (ผู้ใช้กำหนดว่า role อื่นที่ไม่ใช่ SUPER_ADMIN / ADMIN ต้องไม่เห็น)
- endpoint ที่เป็น `@Public` (media proxy ของ streaming) ไม่มี `AuthUser` ⇒ ใช้สิทธิ์ของเจ้าของ session จาก DB (`accessOf` / `roleGrants` ที่มีอยู่) ด้วยกติกาเดียวกัน
- **กล้องที่หาย** = `Devices.VendorMissingSince IS NOT NULL` (ค่านี้ตั้งเฉพาะรอบที่ DSS ส่งรายการครบ `complete` และไม่ว่าง — กันไว้แล้วใน `DeviceSyncService.run`)
- helper เดียวใน `modules/devices/` (ชื่อให้ผู้สร้างเลือก เช่น `seesMissingDevices(user)` + `visibleDeviceCondition(user)` คืน `SQL | undefined`) — ทุกจุดใน §4.2 ใช้ตัวนี้ ห้ามเขียนเงื่อนไขซ้ำเอง
- กล้องที่ซ่อน = **เหมือนไม่มีอยู่**: endpoint ที่อ้างกล้องด้วย id / code ตอบ error เดียวกับกล้องที่ไม่มีหรือถูกลบในวันนี้ (เช่น 404 `DEVICE_NOT_FOUND`) · รายการตัดแถวทิ้ง · ไม่มี error ใหม่

### 4.2 จุดที่ต้องกรอง (ผู้ใช้ไม่มี `org:manage`)

| จุด | ไฟล์ (ปัจจุบัน) | พฤติกรรม |
|---|---|---|
| `GET /api/devices` (ใช้โดย `/devices`, ภาพสดหลายจอ, วิดีโอย้อนหลัง, ประวัติเส้นทาง, Export GPS) | `devices.service.ts` `list` | ตัดแถว · `total` นับหลังตัด |
| `GET /api/tracking/positions` | `tracking-read.service.ts` (~l.55) | ตัดกล้อง |
| `GET /api/tracking/devices/:id/history` · `/last-fix` | `tracking-read.service.ts` (~l.82) | 404 `NOT_FOUND` (code เดิมของกล้องที่ไม่มี) |
| `GET /api/streams/recordings` · `POST /streams/playback` · `POST /streams/live` | `streaming.service.ts` (~l.103, 123, 175) | error แบบกล้องไม่มี |
| media proxy (`@Public`, ตรวจทุก playlist / segment request) | `streaming.service.ts` (~l.240) | ไลฟ์ / playback ของเจ้าของ session ที่มองไม่เห็นกล้องถูกตัดเมื่อกล้องเพิ่งหาย (เหมือนกล้องถูกลบ) · ใช้สิทธิ์จาก DB ตาม §4.1 · `hasPermission` (~l.93) ที่ทิ้งรายการสิทธิ์ต้อง refactor เล็กน้อย |
| `POST /api/talk/sessions` + revalidate | `talk.service.ts` (~l.203, 331) | error / ตัดสายแบบกล้องไม่มี |
| `POST /api/evidence-exports` | `evidence-export.service.ts` (~l.75) | error แบบกล้องไม่มี |
| `POST /api/tracking/exports` | `gps-export.service.ts` (~l.86) | id ของกล้องที่ซ่อนตอบแบบ id ที่ไม่มี (พฤติกรรมเดิมของกล้องที่ถูกลบ) |
| รายการกล้องในใบงาน (`GET /work-orders`, `/:id`, `/:id/cameras`) และตัวกรอง `?cameraStatus=` | `work-orders.service.ts` `camerasFor` (~l.37) · `cameraStatusMatches` (~l.103) · `work-orders.controller.ts` (~l.40) | **ตัดกล้องที่ซ่อนออกจาก `cameras[]` ทั้งแถว** (ไม่แสดงเป็น ref ที่หาไม่เจอ) · ตัวกรองสถานะกล้องนับเฉพาะกล้องที่มองเห็น · controller `list` / `cameras` ต้องส่ง user ลงไป |
| `GET /api/work-orders?deviceId=` | `work-orders.service.ts` `cameraCondition` (~l.126) | กล้องที่ซ่อน ⇒ `false` (รายการว่าง) |
| แอป TEAM_LEADER: `/mobile/me`, `/mobile/jobs*` (`cameras[]` และ `sessions[]`), scope ของไลฟ์ | `mobile.service.ts` (~l.150, 173, 211 `sessionsOf`) · `team-scope.service.ts` (~l.52, 103 `activeJobs`) | กล้องที่ซ่อนไม่อยู่ใน scope, `cameras[]` และ `sessions[]` (วันนี้ `sessions` ยังว่างจนถึง P3b แต่ตั้งกติกาไว้) · กรองที่ `activeJobs` / `camerasInScope` จึงมีผลกับ `TeamGpsPublisher` และ `TeamCameraStatusPublisher` ด้วย (ตั้งใจ: ไม่ส่ง GPS / hint ของกล้องที่ซ่อนให้หัวหน้าทีม) |

`resolveDeviceRefs` (`device-refs.ts`) ใช้ทั้ง inbox projection (ระบบ ต้องเห็นทุกกล้อง) และการแสดงผล ⇒ **ห้ามเปลี่ยนพฤติกรรมเดิม** ให้เพิ่ม `vendorMissingSince` ใน `ResolvedDevice` หรือ option แยก แล้วให้ฝั่งแสดงผลกรองเอง

### 4.3 แดชบอร์ด
`GET /api/dashboard/overview` เป็นค่าเดียวสำหรับทุกผู้ใช้ (memo 5 วิ, DL90) ⇒ **ตัดกล้องที่หายออกสำหรับทุกคน รวม admin**: จำนวนกล้องตามสถานะ, `activeSessions`, และ **session ของกล้องที่หายถูกตัดก่อนเข้า `usageByDay`** ⇒ `usage.days` (`usageSeconds`, `camerasUsed`, `sessions`) กับ `usage.topCameras` ตรงกัน · admin ดูกล้องที่หายได้ที่ `/devices` (ผู้ออกแบบเลือก — คง response ไม่ขึ้นกับผู้ใช้) · กล้องที่ถูกลบ (`IsDeleted`) คงพฤติกรรมเดิม (ยังนับ) ไม่อยู่ในขอบเขต

### 4.4 ไม่กรอง (ผู้ออกแบบเลือก)
- `gps:batch` ห้อง `tracking` — `GpsPoll` ยังเรียก `fetchReading` ของทุกกล้องที่ไม่ถูกลบ / ไม่ปลดระวาง รวมกล้องที่หาย · **[Assumption]** DSS ไม่ส่งตำแหน่งของกล้องที่ไม่อยู่ในรายการอุปกรณ์ · ถึงส่ง แผนที่ web ก็ไม่แสดง เพราะ `mergeGpsPoints` (`client/src/features/tracking/liveMerge.ts`) อัปเดตเฉพาะกล้องที่อยู่ใน snapshot `/tracking/positions` ซึ่งกรองแล้ว · ช่องโหว่ที่เหลือคือ payload ดิบของ socket ⇒ ตรวจกับ DSS จริงตอนทดสอบ ถ้าส่งตำแหน่งมา ให้เพิ่มการกรองเป็นงานต่อ · ฝั่งหัวหน้าทีมกรองผ่าน scope แล้ว (§4.2)
- `session:opened` / `session:closed` / `workorder:camera-status-changed` / `tracking:camera-status-changed` — payload ไม่มีข้อมูลกล้องให้เห็น หรือเป็น hint ไม่มี payload
- `/api/alerts` — แจ้งเตือนเป็นบันทึกเหตุการณ์ คงเดิม (`DEVICE_VENDOR_MISSING` เป็น type ของ SUPER_ADMIN อยู่แล้ว)
- MP4 ที่ export เสร็จก่อนกล้องหาย ยังดาวน์โหลดได้จนหมดอายุ 24 ชม. (ticket ผูก export + user ไม่ผูกกล้อง)

## 5. Sync อัตโนมัติเมื่อเปิดหน้า `/devices` (client)

- เงื่อนไข: ผู้ใช้มี `org:manage` · เรียก `POST /api/devices/sync` **1 ครั้งต่อการเปิดหน้า** (mount ของ `DevicesPage`) · ไม่ยิงซ้ำเมื่อเปลี่ยนแท็บ / ค้นหา / refetch ตามรอบ (`REFRESH_MS` 60 วิ) / StrictMode mount ซ้ำ
- ใช้ mutation เดียวกับปุ่ม ⇒ ปุ่มแสดง "กำลัง sync…" ระหว่างรอบอัตโนมัติ และกดซ้ำไม่ได้
- หลังเสร็จ invalidate รายการ (เหมือนปุ่ม)
- toast ของรอบอัตโนมัติ (ผู้ออกแบบเลือก — กันเด้งทุกครั้งที่เปิดหน้า):
  - สำเร็จ: แสดงเฉพาะเมื่อ `created`, `missing` หรือ `reappeared` > 0 หรือ `complete === false` (ใช้ข้อความ / โทนเดิมของ `syncSummary` / `syncTone`) · `updated` / `skipped` อย่างเดียวไม่แสดง (DSS มีอุปกรณ์ที่ไม่ใช่ bodycam ทำให้ `skipped` > 0 แทบทุกรอบ)
  - 409 `DEVICE_SYNC_BUSY`: เงียบ (รอบอื่นกำลังทำอยู่ รายการจะ refetch เอง)
  - error อื่น (502 `DEVICE_SYNC_FAILED`, 503 `SERVICE_UNAVAILABLE`, …): toast error แบบปุ่ม
- กดปุ่มเอง: พฤติกรรมเดิมทุกอย่าง
- server ไม่เปลี่ยน · ทุกรอบเขียน audit `SYNC_DEVICES` (ยอมรับได้)

## 6. คอลัมน์ "ใน DSS" (client)

- แสดงเฉพาะผู้มี `org:manage` · วางหลังคอลัมน์ สถานะ
- ค่า: `vendorMissingSince === null` ⇒ "พบ" (สีปกติ / muted) · มีค่า ⇒ "ไม่พบ" (โทน warning) + บรรทัดรอง "ตั้งแต่ {เวลา}" (`formatDateTime`)
- ข้อความ "หายจาก DSS ตั้งแต่ …" ใต้ป้ายสถานะ **ย้ายมาอยู่ในคอลัมน์นี้** (ลบออกจากช่องสถานะ)
- แท็บ "หายจาก DSS" คงเดิม (ขึ้นเมื่อมีอย่างน้อย 1 แถว ซึ่งผู้ไม่มี `org:manage` จะไม่มีวันมี)
- i18n th / en: หัวคอลัมน์ + "พบ" / "ไม่พบ" + "ตั้งแต่ {time}" (ข้อความเก่า `devices.missingSince` ลบถ้าไม่มีที่ใช้แล้ว)

```
รหัส     ชื่อ      สถานะ     ใน DSS                 GPS ล่าสุด
1000027  Bodytest  ออฟไลน์   พบ                     …
1000031  Cam-B     ไม่ทราบ   ไม่พบ                  …
                             ตั้งแต่ 12 ธ.ค. 09:10
```

## 7. ทดสอบ

- server unit: helper ของ §4.1 (SUPER_ADMIN / มี `org:manage` / ไม่มี)
- server integration (ตาราง, ผู้ออกแบบเลือก — ไม่ทำ CI guard แบบสแกน query): สร้างกล้อง 2 ตัว ตัวหนึ่งตั้ง `VendorMissingSince` แล้วไล่ทุกจุดใน §4.2 ด้วย OPERATOR (มองไม่เห็น / 404 / error แบบกล้องไม่มี) และ ADMIN (เห็นตามเดิม) · TEAM_LEADER กับ mobile รวมกรณีที่ role ได้ `org:manage` (ยังซ่อน) · media proxy ตัด session ที่เปิดอยู่ · dashboard ตัดสำหรับทุกคน (รวม `usage.days`) · inbox projection ยัง resolve กล้องที่หายได้
- client: คอลัมน์ขึ้นเฉพาะ `org:manage` · sync อัตโนมัติยิง 1 ครั้งเฉพาะ `org:manage` · ไม่ยิงสำหรับ VIEWER · 409 เงียบ · กฎ toast §5

## 8. เอกสาร

- Part 9 §9.5: DL114 (Q90) — แก้ DL111 / DL71 ตามหัวเอกสารนี้
- Part 4 `Devices`: `VendorMissingSince` ซ่อนกล้องจากผู้ไม่มี `org:manage`
- Part 5 §5.3 `/devices` (sync อัตโนมัติฝั่ง client, คอลัมน์) และ endpoint ใน §4.2 (กล้องที่หาย = ไม่มี สำหรับผู้ไม่มี `org:manage`)
- Part 6 หน้า `/devices`
- `CLAUDE.md` ย่อหน้า กล้องในระบบ

## 9. ทิ้งให้ผู้สร้าง
- ชื่อ helper / รูปแบบ option ของ `resolveDeviceRefs`
- จะส่ง `AuthUser` ลงไปถึง service ไหนอย่างไร (บาง service เช่น `streaming.service` อ่าน permission จาก DB ด้วย `userId`)
- ค่า error code ที่แต่ละ endpoint ใช้กับกล้องที่ไม่มีอยู่แล้วในวันนี้ — ใช้ตัวเดิม
