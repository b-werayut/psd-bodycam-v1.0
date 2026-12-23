# หน้า กล้องในระบบ `/devices` — รายการกล้อง + ปุ่ม sync กับ DSS

> สถานะ: ผู้ใช้อนุมัติ 2026-12-10 (Q87 → DL111 · **แก้ DL53** ส่วน "ตัดหน้า Bodycam + sync ด้วยมือ" และเมนู web 11 → 12 รายการ)
> อ้างอิง: Part 5 §5.3 (`/devices`) · Part 6 (เมนู / route) · `DeviceSyncService` + `device-sync.plan.ts` (P1) · ต้นแบบ `C:\Git\Internal-BodyCam\client\src\features\devices` (อ่านอย่างเดียว)

## 1. เป้าหมายและเหตุผล

ผู้ใช้ต้องรู้ว่าในระบบมีกล้องตัวไหนบ้างที่ใช้งานได้ตอนนี้ และเมื่อเพิ่มกล้องใหม่ใน DSS ต้องกด sync ได้ทันทีโดยไม่ต้องรอรอบอัตโนมัติ (worker `tracking` sync ทุก 1 ชม.)

ตอนนี้ server มีทุกชิ้นแล้ว (`GET /api/devices` + สถานะจาก DSS `/api/v1/devices` ผ่าน cache, `DeviceSyncService.syncOnce()`) แต่ไม่มีหน้า และไม่มี endpoint ให้คนสั่ง sync

## 2. ขอบเขต

**ทำ**
- `GET /api/devices` เพิ่ม `vendorSeenAt` (เวลาที่ sync ล่าสุดเจอกล้องนี้ใน DSS)
- `POST /api/devices/sync` สั่ง sync ทันที
- หน้า `/devices` "กล้องในระบบ" กลุ่มเมนู ระบบ

**ไม่ทำ** (ผู้ออกแบบ)
- เพิ่ม / แก้ / ลบ / ปลดระวางกล้อง, toggle streaming รายกล้อง — กล้องมาจาก DSS อย่างเดียว (DL53 ข้อ 4 คงเดิม)
- ขั้น preview ก่อนยืนยันแบบ reference — sync ไม่ลบอะไร และรอบอัตโนมัติก็ทำแบบเดียวกันโดยไม่มี preview
- endpoint สรุปจำนวน — client ดึงทุกหน้าแล้วนับเอง (กล้องหลักสิบ–ร้อย)

## 3. แนวทาง (Approaches)

| แนวทาง | ผล |
|---|---|
| **ก. อ่าน `Devices` + สถานะสดจาก DSS · ปุ่มเรียก `DeviceSyncService` เดิม** | **เลือก** — ใช้โค้ดที่มีอยู่ หน้าแสดงกล้องชุดเดียวกับที่หน้าอื่นใช้ |
| ข. ดึง DSS `/api/v1/devices` ตรงทุกครั้ง ไม่ผ่าน DB | ไม่ใช้ — DSS มีอุปกรณ์ที่ไม่ใช่ body camera และกล้องที่ระบบไม่ได้ใช้ |
| ค. preview (dry-run) แล้วยืนยัน แบบ reference | ไม่ใช้ — เพิ่มขั้นโดยไม่ได้ป้องกันอะไร |

## 4. สิทธิ์

| การกระทำ | permission | role ค่าเริ่มต้น |
|---|---|---|
| เปิดหน้า / ดูรายการ | `devices:read` | ทุก role web (และ `TEAM_LEADER` แต่ web ของ `TEAM_LEADER` เป็นหน้า "ใช้งานผ่านแอปมือถือ") |
| กด sync | `org:manage` (ผู้ใช้เลือก) | `SUPER_ADMIN`, `ADMIN` |
| ปุ่ม ดูสด | `streaming:view-live` | `SUPER_ADMIN`, `ADMIN`, `OPERATOR` |

ไม่เพิ่ม permission · catalog คง 25

## 5. Server

### 5.1 `GET /api/devices`
เพิ่ม `vendorSeenAt: string | null` ใน `DeviceView` (จาก `Devices.VendorSeenAt`) · field อื่นคงเดิม

### 5.2 `POST /api/devices/sync`
- `@RequirePermission('org:manage')` · `@Audit('SYNC_DEVICES', 'Devices')` · body ว่าง
- เรียก `DeviceSyncService.syncOnce()` (lock `device:sync` ตัวเดียวกับรอบอัตโนมัติ)
- 200 `DeviceSyncResult`:

```json
{
  "vendorTotal": 25, "complete": true,
  "created": 2, "updated": 1, "missing": 1, "reappeared": 0, "skipped": 3,
  "createdCodes": ["BC-0012", "BC-0013"],
  "missingCodes": ["BC-0007"],
  "reappearedCodes": [],
  "skippedItems": [{ "vendorDeviceId": "NVR-01", "reason": "unsupportedType" }]
}
```

`reason` ∈ `duplicateInVendorList` · `unsupportedType` · `tooLong` · `localDeleted` · `deviceCodeTaken` (`SyncSkipReason` เดิม)

| กรณี | ตอบ |
|---|---|
| Redis ไม่พร้อม (lock ไม่ได้) | 503 `SERVICE_UNAVAILABLE` "ระบบยังไม่พร้อม sync กล้อง ลองอีกครั้งภายหลัง" |
| รอบอื่นถือ lock อยู่ | 409 `DEVICE_SYNC_BUSY` "ระบบกำลัง sync กล้องอยู่ ลองอีกครั้งในอีกสักครู่" |
| DSS ตอบผิด / ล่ม | 502 `DEVICE_SYNC_FAILED` "ดึงรายการกล้องจาก DSS ไม่สำเร็จ ลองอีกครั้ง" |

- ไม่มี rate limit: lock กันซ้อนอยู่แล้ว และกดได้เฉพาะ `ADMIN` ขึ้นไป
- log ของ worker เหลือจำนวนอย่างเดียว (ไม่ log รายชื่อ)

## 6. Client `features/devices/`

- route `/devices` (`ROUTE_ACCESS.devices = { anyOf: ['devices:read'] }`) · เมนู กลุ่ม ระบบ ลำดับแรก "กล้องในระบบ"
- ดึงทุกหน้า (`pageSize=100` วนจนครบ) ครั้งเดียว · ค้นหา / แท็บ / แบ่งหน้า (50) ฝั่ง client · แท็บและคำค้นอยู่ใน URL `?status=…&q=` (q debounce 300 ms, replace) แบบหน้า ใบงาน
- แท็บพร้อมตัวเลข: ทั้งหมด · ออนไลน์ · ออฟไลน์ · ไม่ทราบสถานะ · หายจาก DSS (แท็บนี้แสดงเฉพาะเมื่อมี) · ค้นหา รหัส / ชื่อ / serial / รหัส DSS
- คอลัมน์ (ผู้ใช้ขอแยกรหัสกับชื่อ 2026-12-10): รหัส (+ รหัส DSS เมื่อต่าง + ป้ายสถานะเครื่องที่ไม่ใช่ใช้งาน · ปลดระวางใช้สีกลาง) · ชื่อ (ไม่มีชื่อ หรือชื่อเท่ากับรหัส ⇒ `—`) · สถานะ (badge · อายุข้อมูลเฉพาะเมื่อเก่ากว่า 2 นาที · `platformStatusFetchedAt = null` ⇒ "DSS ไม่ตอบ แสดงสถานะล่าสุดในระบบ" · หายจาก DSS ตั้งแต่) · GPS ล่าสุด · รุ่น / Serial · ดูสด
- empty: แท็บสถานะว่าง ⇒ "ไม่มีกล้อง…ตอนนี้" · ค้นไม่เจอ ⇒ ข้อความพร้อมคำค้น + ปุ่ม ล้างคำค้นหา
- header: คำอธิบาย "รายชื่อกล้องในระบบ และสถานะว่าพร้อมใช้งานหรือไม่" (ผู้ใช้ขอไม่ให้บอกรอบ sync ทุก 1 ชม. และเวลาล่าสุด · 2026-12-10) · ปุ่ม "Sync รายการกล้อง" (ผู้ใช้ขอเปลี่ยนจาก "Sync กับ DSS" และเอาเวลาอัปเดตท้ายตารางออก · 2026-12-24 · เฉพาะ `org:manage` · ระหว่างทำงานใช้ `aria-disabled` ไม่ใช่ `disabled` เพื่อไม่ให้ focus หลุด)
- หลัง sync: ผลแสดงเป็น toast (`actionToast`, ไม่มีแถบในหน้า · ผู้ใช้ขอ 2026-12-10): หัวเรื่อง "Sync เสร็จ · DSS ส่งมา N ตัว" + สรุปจำนวน (เพิ่มใหม่ / อัปเดต / หายจาก DSS / กลับมา / ข้าม) หรือ "ข้อมูลตรงกับ DSS แล้ว ไม่มีกล้องเปลี่ยนแปลง" · มีกล้องหาย หรือ `complete: false` ⇒ toast สีเหลือง (`actionToast.warning`) ต่อท้าย "DSS ส่งรายการไม่ครบ …" · 409 `DEVICE_SYNC_BUSY` ⇒ toast สีเหลือง "มีรอบ sync ที่กำลังทำงานอยู่" · ผิดพลาดอื่น ⇒ toast แดงพร้อมข้อความจาก server · ไม่แสดงรายการรหัสกล้องทีละตัว · invalidate `['devices']`
- refetch ทุก 60 วิ, เมื่อได้ `tracking:camera-status-changed` / `workorder:camera-status-changed` (debounce) และหลัง sync
- ดูสด ใช้ `LiveStreamDialog` แบบเดียวกับหน้า ใบงาน (`locationPanel` = `WorkOrderLiveCameraLocation`: แผนที่ + ตำแหน่งล่าสุด · ปิดแล้ว focus กลับปุ่มเดิม): เปิดได้เมื่อ `platformState = 'online'` และ `status` ไม่ใช่ปลดระวาง · ปุ่มที่เปิดไม่ได้ใช้ `aria-disabled` + `title` บอกเหตุผล (ออฟไลน์ / ไม่ทราบสถานะ / ปลดระวาง)

## 7. ทดสอบ

- server unit: mapping ผล sync + error → 409 / 502 / 503
- server integration: `POST /api/devices/sync` (ADMIN 200 + ผล, OPERATOR 403, lock ถืออยู่ ⇒ 409) · `GET /api/devices` มี `vendorSeenAt`
- client: logic นับ / กรอง / ค้นหา · หน้า: ปุ่ม sync ตามสิทธิ์, toast ผล sync, แท็บ, empty / error · nav / routeAccess

## 8. เรื่องที่ผู้ออกแบบตัดสินเอง

- กลุ่มเมนู ระบบ (เป็นทะเบียนอุปกรณ์ ไม่ใช่งานปฏิบัติการ)
- 503 แยกจาก 409 เพื่อบอกสาเหตุให้ถูก
- ไม่มี endpoint สรุปจำนวน
