# หน้า แจ้งเตือน `/notifications` — alert อย่างเดียว

> สถานะ: ผู้ใช้เลือกแบบ ก. "Alert อย่างเดียว" (2026-12-02 · Q77 → DL101) · ต่อจาก P1 (ตาราง `Alerts` + alert 13 — DL66) และ DL57 (รับทราบ / ปิดเรื่อง)
> อ้างอิง: Part 5 §5.5 (`alert:new`) §5.6 (Alert Types + ผู้รับ) §5.7 (`alerts:view` / `alerts:manage`) · Part 6 (`/notifications`) · Part 4 §H (`Alerts`, `Notifications`) · ต้นแบบ `C:\Git\Internal-BodyCam\server\src\modules\notifications\alerts.*` และ `client\src\features\notifications\NotificationsPage.tsx` (อ่านอย่างเดียว)

## 1. เป้าหมายและเหตุผล

เมนู แจ้งเตือน มีใน sidebar แล้วแต่ไม่มี route (`nav.ts` ไม่มี `to`) · server เขียน alert 13 `DEVICE_VENDOR_MISSING` และ push `alert:new` ถึง `SUPER_ADMIN` ตั้งแต่ P1 แต่ไม่มี API ให้อ่าน / รับทราบ / ปิดเรื่อง และ client ไม่ฟัง event นี้ ⇒ alert ที่เกิดแล้วไม่มีใครเห็น

ผลที่ต้องการ: ผู้ใช้ web เห็น alert ที่ตัวเองมีสิทธิ์เห็น รู้ทันทีเมื่อเกิดใหม่ (toast + ตัวเลขบนระฆัง) และกด **รับทราบ** / **ปิดเรื่อง** ได้ตาม DL57 · เป็นฐานให้ alert ของ P3b (4, 9, 10, 11, 12, 17) มาเสียบได้โดยไม่ต้องแก้หน้า

## 2. ขอบเขต

**ทำ**
- `GET /api/alerts`, `GET /api/alerts/counts`, `POST /api/alerts/:id/ack`, `POST /api/alerts/:id/resolve`
- กลุ่มผู้รับต่อชนิด alert (`admin` / `operator`) ใช้ทั้งการกรองรายการและการ push
- event ใหม่ `alert:changed` เมื่อสถานะเปลี่ยน (ผู้ใช้กด หรือระบบปิดเอง)
- หน้า `/notifications` (แท็บสถานะ · รายการ · ปุ่ม) · ระฆังพร้อมตัวเลขบน header · toast เมื่อได้ `alert:new`

**ไม่ทำ (ผู้ใช้เลือกแบบ ก.)**
- ตาราง `Notifications`, กล่องส่วนตัว อ่านแล้ว / ยังไม่อ่าน, `/notifications/unread-count`, `/notifications/:id/read`, `/notifications/read-all` ⇒ เลื่อนไป P5 พร้อม push "ใบงานใหม่ของทีม" ของ `TEAM_LEADER` (แก้ DL66 ข้อ 3)

**ไม่ทำรอบนี้ (ผู้ออกแบบ)**
- ตัวเขียน alert 4, 9, 10, 11, 12, 17 และปุ่ม "ประมวลผลใหม่" ของ alert 11 ⇒ P3b
- แผง alert ล่าสุดบนแดชบอร์ด ⇒ งานต่อยอดเล็ก ๆ หลังหน้านี้
- หมายเหตุตอนปิดเรื่อง, สถานะ 4 `Dismissed`, กรองตามชนิด / ความรุนแรง, เสียงแจ้งเตือน — มี alert ชนิดเดียวตอนนี้ ไม่คุ้ม

## 3. แนวทาง (Approaches)

| แนวทาง | ผล |
|---|---|
| **ก. Alert อย่างเดียว** — หน้าแสดง `Alerts` ที่สถานะใช้ร่วมกันทุกคน · ตัวเลข = alert ใหม่ที่ยังไม่มีใครรับทราบ | **ผู้ใช้เลือก** — บน web ทุกเรื่องที่แจ้งคือ alert (ไม่มีแจ้งเตือนเฉพาะคนแบบระบบเดิม เช่น อนุมัติ / ส่งต่องาน) · ไม่มีสองสถานะซ้อนกัน ("ยังไม่อ่าน" กับ "ใหม่") · งานเล็กกว่า |
| ข. ตาม blueprint เต็ม — เพิ่ม `Notifications` fan-out ต่อผู้รับ + แท็บ "ของฉัน" อ่าน / ยังไม่อ่าน | ไม่ใช้ตอนนี้ — งานประมาณ 2 เท่า คุ้มเมื่อมีแจ้งเตือนเฉพาะคน (P5) |

## 4. กลุ่มผู้รับ (audience)

`server/src/modules/alerts/alert-types.ts` เพิ่ม `ALERT_AUDIENCE: Record<AlertType, 'admin' | 'operator'>` ตาม Part 5 §5.6 — ตอนนี้มีแค่ `13 → 'admin'` · ชนิดใหม่ของ P3b ต้องใส่ audience ตอนเพิ่ม (type บังคับให้ครบ)

| audience | ชนิด (ตาม §5.6) | เห็น / จัดการได้ | push `alert:new` / `alert:changed` |
|---|---|---|---|
| `admin` | 10, 11, 12, 13, 17 | `SUPER_ADMIN` เท่านั้น | `user:{id}` ของ `SUPER_ADMIN` ที่ active ทุกคน (เหมือนเดิม) |
| `operator` | 4, 9 | ผู้มี `alerts:view` (จัดการต้องมี `alerts:manage`) · `SUPER_ADMIN` เห็นทั้งหมด | room `alerts` |

- pure function `visibleAlertTypes(roleCode)` คืนชนิดที่ผู้ใช้เห็น: `SUPER_ADMIN` = ทุกชนิด · role อื่น = ชนิด `operator` เท่านั้น · ไม่มีชนิดเลย ⇒ service คืนรายการว่าง / ตัวเลข 0 โดยไม่ query
- alert ที่ผู้ใช้มองไม่เห็นถือว่าไม่มี ⇒ 404 (ตามกติกา "นอก scope = 404")
- ผลตอนนี้: `ADMIN` / `OPERATOR` / `VIEWER` เห็นหน้าว่างจนกว่า P3b จะเขียน alert 4 / 9 · `SUPER_ADMIN` เห็น alert 13

## 5. Server

ขยาย module `server/src/modules/alerts` (ไม่สร้าง module ใหม่): `AlertsController` + `AlertsService` (อ่าน / เปลี่ยนสถานะ) · `AlertWriterService` เดิมเพิ่มการ push ตาม audience · `AlertsModule` import ใน `AppModule` (มีอยู่แล้วหรือเพิ่ม — ตรวจตอนทำ)

### 5.1 `GET /api/alerts?status=&page=&pageSize=`
- `@RequirePermission('alerts:view')` · ไม่ `@Audit` (รายการอ่านอย่างเดียว แบบเดียวกับ `GET /work-orders`)
- `status` ไม่บังคับ: `1` ใหม่ · `2` รับทราบแล้ว · `3` ปิดแล้ว · ค่าอื่น ⇒ 400 `VALIDATION_FAILED` · `pageSize` 1–100 (ค่าเริ่มต้น 20)
- เรียง `OccurredAt DESC, Id DESC` · กรอง `AlertType IN visibleAlertTypes`
- envelope `{ data, page, pageSize, total }` · แต่ละแถว:
```
{
  id, alertType, severity, status, title, message,
  device: { id, code, name } | null,
  occurredAt,
  acknowledgedAt, acknowledgedBy: { name } | null,
  resolvedAt, resolvedBy: { name } | null,
  resolvedBySystem: boolean,        // Status 3 และ ResolvedBy null
  availableActions: ('acknowledge' | 'resolve')[]
}
```
- `availableActions`: ต้องมี `alerts:manage` (หรือเป็น `SUPER_ADMIN`) · `acknowledge` เมื่อ Status 1 · `resolve` เมื่อ Status 1 หรือ 2
- ชื่อผู้กด: ชื่อ-นามสกุลจาก `Users` · ถ้าผู้กดเป็น `SUPER_ADMIN` และผู้ดูไม่ใช่ `SUPER_ADMIN` ⇒ แสดง "ทีมผู้พัฒนาระบบ" (ไม่เปิดเผยบัญชี `SUPER_ADMIN` — DL55 · ไม่ใช้ "ผู้ดูแลระบบ" เพราะเป็นชื่อไทยของ role `ADMIN`) · บัญชีที่ถูกลบยังแสดงชื่อเดิม

### 5.2 `GET /api/alerts/counts`
- `alerts:view` · ไม่ audit (client ถามทุก 60 วินาที) · `{ new, acknowledged }` ของชนิดที่ผู้ใช้เห็น · query เดียว `count(*) FILTER (WHERE Status = …)` บน `IX_Alerts_Status`

### 5.3 `POST /api/alerts/:id/ack` และ `POST /api/alerts/:id/resolve`
- `@RequirePermission('alerts:manage')` · `@Audit('ACKNOWLEDGE_ALERT', 'Alerts')` / `@Audit('RESOLVE_ALERT', 'Alerts')` · ไม่มี body
- UPDATE แบบมีเงื่อนไขคำสั่งเดียว (ไม่ต้อง lock): ack = `Status 1 → 2` + `AcknowledgedAt = now()`, `AcknowledgedBy` · resolve = `Status IN (1, 2) → 3` + `ResolvedAt = now()`, `ResolvedBy` (ไม่เติม `AcknowledgedAt` ถ้าข้ามขั้น) · เงื่อนไขรวม `AlertType IN visibleAlertTypes`
- UPDATE ไม่โดนแถว ⇒ อ่านแถวซ้ำ: ไม่พบหรือมองไม่เห็น ⇒ 404 `ALERT_NOT_FOUND` "ไม่พบการแจ้งเตือน" · พบแต่สถานะไม่ตรง ⇒ 409 `ALERT_STATE_CONFLICT` "การแจ้งเตือนนี้ถูกเปลี่ยนสถานะแล้ว" + `details: { status }`
- คืนแถวในรูปเดียวกับ §5.1 · หลัง UPDATE สำเร็จ push `alert:changed`
- เรื่องที่ปิดแล้วเปิดใหม่ไม่ได้ · ปิดด้วยมือ = "รู้แล้ว ไม่ต้องแจ้งเรื่องนี้อีก" (ผู้ใช้เลือก — Q77): alert 13 ไม่เกิดซ้ำในรอบที่กล้องยังหายอยู่ เพราะ `DeviceSync` เช็ก `OccurredAt >= VendorMissingSince` ทุกสถานะ (ไม่แก้ `DeviceSync`) · เกิดใหม่เมื่อกล้องกลับมาแล้วหายอีกครั้ง · ใช้กับกล้องที่เลิกใช้ถาวรได้ (ไม่มีหน้าลบ / retire กล้อง — DL53) · ตัวเขียน alert ของ P3b ต้องใช้กติกาเดียวกัน: ไม่แจ้งซ้ำในเหตุการณ์เดิมหลังผู้ใช้ปิดเรื่อง (ไม่มี re-nag — §5.6)

### 5.4 Realtime
- `alert:new` (มีอยู่) — ส่งตาม audience (§4) · payload เดิม `{ alertId, alertType, severity, title, message, deviceId, occurredAt }`
- **`alert:changed` (ใหม่)** `{ alertId, alertType, status }` — ส่งตาม audience หลัง ack / resolve ด้วยมือ และหลัง `AlertWriterService.resolve()` ปิดเอง · ส่งหลัง UPDATE สำเร็จ (คำสั่งเดียว ไม่มี transaction ค้าง) · worker ส่งผ่าน Redis emitter เหมือนเดิม · push ล้มเหลวแค่ log warning ไม่ทำให้ request ล้ม
- การหา `SUPER_ADMIN` ที่ active ใช้ query เดิมของ `pushToAdmins` (ย้ายไปเป็น helper ที่ทั้ง writer และ service ใช้)

### 5.5 Error / i18n
- ข้อความที่ถึง client เป็นไทย · log เป็นอังกฤษ

## 6. Client

feature ใหม่ `client/src/features/alerts/` (ชื่อตามข้อมูล · route ยังเป็น `/notifications` ตาม Part 6)

### 6.1 Route + เมนู
- `ROUTE_ACCESS.notifications` เปลี่ยนเป็น `{ anyOf: ['alerts:view'] }` · nav item ได้ `to: '/notifications'` และ `permissions: ['alerts:view']` (`notifications:read` ยังอยู่ใน catalog สำหรับ P5 · `TEAM_LEADER` ไม่มีเมนู web อยู่แล้ว) · แก้ test ของ nav / routeAccess ตาม
- `guardedLazy('notifications', …)` → `AlertsPage`

### 6.2 หน้า `/notifications`

```
แจ้งเตือน
[ ใหม่ 1 ] [ รับทราบแล้ว 0 ] [ ปิดแล้ว ]
┌───────────────────────────────────────────────────────────────┐
│ ⚠ คำเตือน  กล้อง SIM-0007 หายจากรายการอุปกรณ์ของ DSS            │
│ ตรวจรอบล่าสุดไม่พบกล้องนี้ในรายการอุปกรณ์ ระบบไม่ลบกล้อง ให้ตรวจที่ DSS │
│ กล้อง SIM-0007 · Body Cam 7 · เกิดเมื่อ 2 ธ.ค. 10:42             │
│                                   [รับทราบ]  [ปิดเรื่อง]         │
└───────────────────────────────────────────────────────────────┘
                                   ‹ 1 2 3 ›
```

- แท็บสถานะ 3 แท็บ เก็บใน URL `?status=1|2|3` (ค่าเริ่มต้น 1) · ตัวเลขบนแท็บ ใหม่ / รับทราบแล้ว จาก `/alerts/counts` · แท็บ ปิดแล้ว ไม่มีตัวเลข (เก็บ 90 วัน)
- แต่ละรายการ: ไอคอน + `StatusBadge` ความรุนแรง (Critical = destructive · Warning = warning · Info = info ตาม DESIGN.md สีคู่ข้อความ) · หัวข้อ · ข้อความ · กล้อง (รหัส · ชื่อ ไม่เป็นลิงก์ — ไม่มีหน้ากล้อง DL53) · เวลาเกิด (Asia/Bangkok) · บรรทัดสถานะ: "รับทราบโดย X เมื่อ …" / "ปิดโดย X เมื่อ …" / "ระบบปิดเอง เมื่อ …"
- ปุ่มตาม `availableActions` เท่านั้น (`VIEWER` ไม่เห็นปุ่ม) · รับทราบ = ปุ่มรอง กดแล้วส่งทันที · ปิดเรื่อง = ปุ่มรอง กดแล้วเปิด **dialog ยืนยัน** (ผู้ใช้เลือก — Q77): หัวข้อ "ปิดเรื่องนี้?" · ข้อความ "ปิดแล้วเปิดคืนไม่ได้ ระบบจะไม่แจ้งเรื่องนี้ซ้ำจนกว่าต้นเหตุจะหายไปแล้วเกิดขึ้นใหม่" + หัวข้อของ alert · ปุ่ม "ปิดเรื่อง" / "ยกเลิก" · ยกเลิกแล้วคืน focus ที่ปุ่มเดิม · ระหว่างส่งปุ่มของแถวนั้น `aria-disabled` + spinner
- สำเร็จ ⇒ toast + refetch รายการ + counts · 409 ⇒ toast "การแจ้งเตือนนี้ถูกเปลี่ยนสถานะแล้ว" + refetch · 404 ⇒ toast + refetch · error อื่น ⇒ toast + Alert ค้าง (DESIGN.md)
- แบ่งหน้า 20 รายการ (`DataPagination`) · skeleton ตาม layout จริง · empty ต่อแท็บ: "ไม่มีการแจ้งเตือนใหม่" / "ไม่มีรายการที่รับทราบแล้ว" / "ไม่มีรายการที่ปิดแล้ว"
- จอแคบ (375 px): ปุ่มลงบรรทัดใหม่ ไม่มี scroll แนวนอน · target ≥ 44 px

### 6.3 ระฆังบน header
- `AppHeader` เพิ่มปุ่มระฆัง (ผู้มี `alerts:view`) กดแล้วเปิด dropdown รายการใหม่ (`AlertInbox` · 2026-12-22 เดิมเป็นลิงก์) ที่มีลิงก์ "ดูการแจ้งเตือนทั้งหมด" ไป `/notifications?status=1` · ตัวเลข = `counts.new` (แสดง `99+` เมื่อเกิน) · 0 ⇒ ไม่มีจุดตัวเลข · `aria-label` "แจ้งเตือน มี N รายการใหม่"
- sidebar ไม่มีตัวเลข (ผู้ออกแบบ: ระฆังเห็นทุกขนาดจออยู่แล้ว)

### 6.4 Realtime + การ refetch
- hook `useAlertCounts` (`/alerts/counts`, `refetchInterval` 60 วินาที เฉพาะแท็บที่มองเห็น — แบบเดียวกับหน้าใบงาน) ใช้ร่วมกันโดยระฆังและแท็บ
- `AlertRealtimeBridge` mount ครั้งเดียวใน layout ที่ login แล้ว (เฉพาะผู้มี `alerts:view`):
  - `alert:new` ⇒ toast (หัวข้อ + ข้อความ + ปุ่ม "ดู" ไป `/notifications?status=1`) + invalidate `['alerts']`
  - `alert:changed` ⇒ invalidate `['alerts']` (debounce 500 ms)
  - เชื่อมต่อกลับมา ⇒ invalidate `['alerts']`
- query key `['alerts', 'list', status, page]` และ `['alerts', 'counts']`

## 7. ทดสอบ

**Server unit**: `visibleAlertTypes` ต่อ role · `availableActions` ต่อสถานะ + สิทธิ์ · การปิดชื่อ `SUPER_ADMIN`
**Server integration** (`createTestUsers` + `recordingGateway()`):
- `SUPER_ADMIN` เห็น alert 13 · `ADMIN` / `OPERATOR` / `VIEWER` ได้รายการว่าง, counts 0, และ ack / resolve alert 13 ⇒ 404
- ack: 1 → 2 พร้อมผู้กด · ack ซ้ำ ⇒ 409 · resolve จาก 1 และจาก 2 ⇒ 3 · resolve ซ้ำ ⇒ 409 · id ไม่มี ⇒ 404 · `VIEWER` ack ⇒ 403
- กรอง `status`, แบ่งหน้า, เรียง, `resolvedBySystem` หลัง `AlertWriterService.resolve()`
- push: `alert:changed` ถึง `user:{id}` ของ `SUPER_ADMIN` หลัง ack / resolve / ระบบปิดเอง · มี audit `ACKNOWLEDGE_ALERT` / `RESOLVE_ALERT`
- ชนิด `operator` ทดสอบด้วยการ map ชนิดทดสอบผ่าน audience ที่ inject ได้ (ไม่เพิ่ม alert type ปลอมใน catalog) — ถ้าทำไม่ได้สะอาด ให้ทดสอบที่ระดับ unit ของ `visibleAlertTypes` + การเลือก room แทน
**Client**: แท็บ + URL · ปุ่มตาม `availableActions` · ปิดเรื่องต้องผ่าน dialog ยืนยัน (ยกเลิก ⇒ ไม่ส่ง request) · 409 แล้ว refetch · ระฆังแสดง / ซ่อนตัวเลข · toast เมื่อ `alert:new` · nav / routeAccess ใหม่

## 8. เอกสารที่ต้องแก้

- Part 5: ตาราง endpoint (`/alerts` list / counts / ack / resolve · ตัด `/notifications*` ออกจาก web เหลือของ P5) · §5.5 `alert:new` ส่งตาม audience + `alert:changed` · error codes `ALERT_NOT_FOUND` / `ALERT_STATE_CONFLICT`
- Part 6: หน้า แจ้งเตือน = alert อย่างเดียว · ระฆังบน header
- Part 4 §H: `Notifications` สร้างใน P5
- Part 8: สถานะ P2 (หน้า แจ้งเตือน ทำแล้ว) · P5 เพิ่ม `Notifications` + กล่องส่วนตัว
- Part 9 §9.5: DL101 (Q77) · แก้ DL66 ข้อ 3
- README (ถ้ากล่าวถึง Notifications ในขอบเขต P2) · CLAUDE.md (current state)

## 9. การตัดสินใจของผู้ออกแบบ (ตรวจได้)

1. route ยังเป็น `/notifications` ตาม Part 6 แต่ feature folder ชื่อ `alerts`
2. ไม่ audit `GET /alerts` และ `/alerts/counts`
3. เพิ่ม event `alert:changed` (blueprint มีแค่ `alert:new`) เพื่อให้ตัวเลขของทุกคนตรงกันเมื่อมีคนกด
4. ชื่อผู้กดที่เป็น `SUPER_ADMIN` แสดงเป็น "ทีมผู้พัฒนาระบบ" ต่อผู้ใช้ role อื่น
5. ปิดเรื่องไม่มีช่องหมายเหตุ (dialog ยืนยันเป็นการตัดสินของผู้ใช้ — Q77)
6. ระฆังอยู่บน header เท่านั้น ไม่ใส่ตัวเลขใน sidebar
7. route / เมนูใช้ `alerts:view` อย่างเดียว
