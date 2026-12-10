# Export Excel ประวัติเส้นทาง (GPS) — design

วันที่ 2026-12-03 · สถานะ: ผู้ใช้อนุมัติแล้ว (2026-12-03) · DL106 / Q82 (บันทึกตอน implement)

## 1. เจตนา

ผู้ใช้ต้องการดึงพิกัด GPS ดิบของกล้องออกเป็นไฟล์ Excel เพื่อนำไป Mapping ในเครื่องมืออื่น (Excel, Google My Maps, โปรแกรม GIS) โดยดึงได้หลายกล้องพร้อมกันและย้อนหลังได้สูงสุด 3 เดือน

หน้า `/tracking/history` ตอนนี้ย้อนดูได้ถึง 3 เดือนอยู่แล้ว ข้อมูล GPS เก็บ 3 เดือนตาม retention (DL92) แต่ดูได้ครั้งละไม่เกิน 36 ชม. (DL77) และแสดงเป็นเส้นบนแผนที่เท่านั้น ยังเอาพิกัดออกไปใช้ต่อไม่ได้

## 2. สิ่งที่ผู้ใช้ตัดสินแล้ว

1. Export ได้เฉพาะ `SUPER_ADMIN`, `ADMIN`, `OPERATOR` · `VIEWER` และ `TEAM_LEADER` ทำไม่ได้
2. ไฟล์เดียวมีได้หลายกล้อง แยกกล้องละ tab (sheet) ด้านล่างของ Excel · **สูงสุด 30 กล้องต่อไฟล์**
3. รูปแบบไฟล์คือ Excel (`.xlsx`) ไม่ใช่ CSV
4. บันทึก audit
5. **แบบ A: สร้างไฟล์เบื้องหลัง** ใช้รูปแบบเดียวกับดาวน์โหลด MP4 (DL88): คิว → worker สร้างไฟล์ → หน้าเว็บ poll สถานะ → ดาวน์โหลดด้วย ticket → ไฟล์หมดอายุหลัง 24 ชม.
6. ข้อมูลคือละติจูด / ลองจิจูด / วันที่ / เวลา ย้อนหลังได้ไม่เกิน 3 เดือน

## 3. เป้าหมาย / ไม่ใช่เป้าหมาย / ห้ามเกิด

**เป้าหมาย**
- เลือกกล้อง 1–30 ตัวและช่วงวัน แล้วได้ไฟล์ `.xlsx` ที่มี tab สรุป + tab ของแต่ละกล้อง
- ไฟล์ใหญ่ (หลายแสนถึงหลายล้านแถว) ต้องสร้างเสร็จโดยไม่ทำให้ api หรือ GpsPoll ช้า
- ปิดหน้าต่างหรือออกจากหน้าไปแล้ว กลับมาดาวน์โหลดไฟล์ของตัวเองได้ภายใน 24 ชม.

**ไม่ใช่เป้าหมาย**
- CSV, KML, GPX, GeoJSON
- เส้นทางที่ผ่านการปรับแล้ว (จุดแวะ, ช่วงไม่มีสัญญาณ, ระยะทาง) แบบที่หน้าแผนที่แสดง
- export ตามใบงาน, export อัตโนมัติตามตารางเวลา, ส่งไฟล์ทางอีเมล
- export จากแอปมือถือ
- จุดที่ระบบตีว่าผิดปกติ (`IsValidFix = false` = กระโดดเร็วเกิน 200 กม./ชม. จากจุดดีล่าสุด, `gps-ingest.service.ts`) · ส่วนค่าที่ไม่มีสัญญาณ (ไม่มีพิกัด, 0/0, นอกช่วง) ถูกทิ้งตั้งแต่ `parseDssLocation` ไม่เคยลงตาราง

**ห้ามเกิด (ถือว่าล้มเหลวแม้ระบบทำงานได้)**
- `VIEWER` หรือ `TEAM_LEADER` export หรือดาวน์โหลดได้โดยไม่มีใครให้สิทธิ์ (ค่าเริ่มต้นต้องไม่มี · ถ้า `SUPER_ADMIN` ให้สิทธิ์ `tracking:export` แก่ `VIEWER` ในหน้า roles เอง ระบบยอม — ผู้ใช้ตัดสิน · `TEAM_LEADER` ยังถูกกันด้วย allowlist `@TeamScoped`)
- ผู้ใช้คนหนึ่งเห็นหรือดาวน์โหลดไฟล์ของอีกคนได้
- การสร้างไฟล์ทำให้ GpsPoll / SessionSweep (worker `tracking`) หรือ api ช้าลงจนผู้ใช้รู้สึกได้
- ไฟล์มีข้อมูลที่เก่ากว่าช่วงที่ขอ หรือเกิน 3 เดือน
- ticket ของวิดีโอใช้เปิดไฟล์ GPS ได้ หรือกลับกัน

## 4. ทางสร้างที่พิจารณา

| แบบ | วิธี | ข้อดี | ข้อเสีย | ผล |
|---|---|---|---|---|
| **A** | ตาราง + คิว BullMQ + worker สร้างไฟล์ลงดิสก์ + ticket ดาวน์โหลด (เหมือน MP4) | ทนไฟล์ใหญ่ / งานนาน · ปิดหน้าแล้วกลับมาได้ · แรงงานอยู่นอก api | โค้ดมากกว่า: ตาราง, คิว, cleanup | **ผู้ใช้เลือก** |
| B | api เขียน xlsx แบบ stream ลง HTTP response ตรง | โค้ดน้อย · ไม่เก็บไฟล์ | งานหลายนาทีเสี่ยงหลุดกลางทาง ต้องเริ่มใหม่ · กินแรง api ที่ให้บริการหน้าเว็บ | ไม่เลือก |

สิทธิ์ที่พิจารณา: ใช้ `tracking:history` ไม่ได้เพราะ `VIEWER` มีสิทธิ์นี้ · ยืม `evidence:export` ไม่ดีเพราะปิดการ export วิดีโอของ role ใดแล้วการ export GPS ของ role นั้นจะหายไปด้วย ⇒ **เพิ่ม permission ใหม่ `tracking:export`** (ผู้ใช้รับทราบในข้อเสนอ: catalog จาก 24 เป็น 25 แก้ DL53)

## 5. Design

### 5.1 สิทธิ์

- permission ใหม่ `tracking:export` (ชื่อไทยในหน้า roles: "Export ประวัติเส้นทาง") ใส่ใน `PERMISSION_CODES` และ `OPERATOR_PERMISSIONS` ⇒ `ADMIN` ได้ด้วยตามกฎเดิม · `SUPER_ADMIN` ได้ทั้ง catalog อยู่แล้ว · `VIEWER` / `TEAM_LEADER` ไม่ได้
- ไม่ใช่สิทธิ์สงวนของ `SUPER_ADMIN` ⇒ `SUPER_ADMIN` ปรับให้ role อื่นได้ในหน้า roles ตามปกติ รวม `VIEWER` (ผู้ใช้: "ยอม ตั้งได้") · ไม่มีด่านกัน role code เพิ่ม
- `TEAM_LEADER` ถูกกันซ้ำด้วย allowlist `@TeamScoped` (DL105): route ใหม่ทั้งหมด **ไม่ติด** `@TeamScoped`
- ทุก route ใช้ `tracking:export` ตัวเดียว ทั้งสั่ง ดูสถานะ และดาวน์โหลด (ไม่แยกสิทธิ์ดาวน์โหลดแบบวิดีโอ)
- ส่งผ่าน data migration แบบ idempotent (catalog + grant ของ `ADMIN` / `OPERATOR`) · `reference-data.int-test.ts` ต้องผ่าน

### 5.2 ขอบเขตข้อมูล

- input เป็น**วันที่ตามเวลาไทย** `fromDate` / `toDate` (`YYYY-MM-DD`) รวมทั้งสองวัน: ตั้งแต่ 00:00 ของ `fromDate` ถึง 24:00 ของ `toDate` (Asia/Bangkok) · ถ้า `toDate` เป็นวันนี้ ให้ตัดที่เวลาที่ worker เริ่มอ่าน
- กติกา (ผิด ⇒ 400 `INVALID_RANGE` ข้อความไทย):
  - `fromDate` ≤ `toDate`
  - `toDate` ≤ วันนี้ (Bangkok)
  - `fromDate` ≥ วันนี้ลบ 3 เดือนตามปฏิทิน (Bangkok) ⇒ ช่วงยาวสุดประมาณ 92 วัน · ขอบนี้อยู่ในช่วงที่ retention เก็บไว้เสมอ เพราะ retention ลบทั้ง partition เดือนก่อนต้นเดือนของ 3 เดือนที่แล้ว
- กล้อง: `deviceIds` 1–30 ตัว ไม่ซ้ำ (ผิด ⇒ 400 `VALIDATION_ERROR`) · ต้องเป็นกล้องที่ไม่ถูกลบ (`IsDeleted = false`) · รวมกล้องที่ปลดระวางแล้ว (Status 4) เหมือนวิดีโอย้อนหลัง · ไม่พบตัวใดตัวหนึ่ง ⇒ 404 `DEVICE_NOT_FOUND`
- จุดที่ใส่: `GpsLocations` ของกล้องนั้นในช่วงเวลา ที่ `IsValidFix = true` เรียงตาม `RecordedAt` ⇒ ตัดจุดที่กระโดดเร็วเกิน 200 กม./ชม. ออกแล้ว · lat / lng เป็นค่าตามที่บันทึก ไม่ผ่าน `route-builder` (ไม่ตัด stale start / ไม่ smooth / ไม่รวมจุดแวะ) · `markValid` อาจพลิก flag ระหว่างสร้างไฟล์: จำนวนใน tab สรุปต้องนับจากแถวที่เขียนจริง ไม่ใช่จากการนับล่วงหน้า

### 5.3 โครงไฟล์ Excel

ใช้ `exceljs` (dependency ใหม่ของ `server`) โหมด `stream.xlsx.WorkbookWriter` (`useSharedStrings: false`) เขียนทีละแถวแล้ว `commit()` ⇒ memory คงที่ไม่ขึ้นกับจำนวนแถว

**Tab แรก "สรุป"**
- หัว: "ประวัติเส้นทาง GPS" · ช่วงวันที่ (เช่น 01/09/2026 – 03/12/2026) · ผู้ export (ชื่อ-สกุล) · เวลาที่สร้างไฟล์ (Bangkok)
- หมายเหตุ: เวลาเป็นเวลาประเทศไทย (UTC+7) · มีเฉพาะช่วงที่กล้องจับสัญญาณ GPS ได้ · ตัดจุดที่กระโดดผิดปกติออกแล้ว · พิกัดเป็นค่าจากกล้อง ไม่ได้ปรับเส้นแบบหน้าแผนที่ · และ 7 ข้อเรื่องระยะทาง (DL110 · DL112): คิดด้วยกฎเดียวกับหน้าแผนที่ ต่อเส้นตรงระหว่างจุด ไม่นับ GPS ที่แกว่งตอนจอด ไม่ปรับตามถนน · แสดงเป็น กม. และ ม. ปัดเป็นเมตร · ค่าประมาณ "ใช่" = มี GPS ขาดหายนานกว่าช่องว่าง (นาที / วินาทีจาก settings ตอน export) ช่วงนั้นนับเป็นเส้นตรง ระยะจริงอาจมากกว่า · ค่าประมาณ "ไม่" = คิดจากจุดครบ ขาดสัญญาณขณะจอดที่เดิมไม่นับ · ค่าประมาณในตารางสรุปเป็น "ใช่" เมื่อมีวันใดวันหนึ่งเป็นค่าประมาณ · ตัดวันตามเวลาไทย เส้นที่วิ่งข้ามเที่ยงคืนนับในวันถัดไป ยอดรวมเท่ากับผลรวมรายวัน · เป็นระยะของกล้องที่ติดตัวคน ไม่ใช่ของรถ
- ตาราง: รหัสกล้อง · ชื่อกล้อง · จำนวนจุด · ระยะทางรวม (ข้อความชิดขวา เช่น "50 ม." · "12 กม. 345 ม." — DL112) · ค่าประมาณ (ใช่ / ไม่) · ชื่อ tab (กล้องที่แยกหลาย tab แสดงทุกชื่อ)
- ไม่ใช้คำว่า Booking / แหล่งข้อมูล (DL64)

**Tab ที่สอง "ระยะทางรายวัน"** (DL110)
- หนึ่งแถวต่อกล้องต่อวัน (เวลาไทย) ที่มีจุด เรียงตามลำดับกล้องแล้วตามวัน · วันที่ไม่มีจุดไม่มีแถว · วันที่ขอบช่วงนับเฉพาะส่วนที่อยู่ในช่วง export
- คอลัมน์: รหัสกล้อง · ชื่อกล้อง · วันที่ (`dd/mm/yyyy`) · ระยะทาง (ข้อความ กม. + ม. ชิดขวา — DL112) · ค่าประมาณ (ใช่ / ไม่) · จำนวนจุด · จุดแรก / จุดสุดท้าย (`hh:mm:ss`) · แถวหัวตรึงไว้ + auto filter
- ระยะของแต่ละวัน = `measureRoute` (ขั้นตอนเดียวกับ `buildRoute` ของหน้าแผนที่: ตัด stale start, ตัดจุดกระโดด, smooth ตอนนิ่ง, รวมจุดแวะในรัศมี `tracking.stop-radius-meters` แล้ววัดจาก centroid) บนจุดของวันนั้น · กฎอ่านจาก settings ตอนเริ่มงาน (`tracking.stop-radius-meters`, `tracking.stop-min-minutes`, ช่องว่าง = `fixMaxAgeSeconds(status.unknown-after-seconds, gps.poll-interval-seconds)`)
- เส้นข้ามเที่ยงคืน: ถ้าจุดสุดท้ายของวันก่อนกับจุดแรกของวันใหม่ห่างกันไม่เกินช่องว่าง ⇒ บวกระยะเส้นตรงนั้นในวันใหม่ · ห่างกว่านั้น (เช่นปิดกล้องข้ามคืน) ⇒ ไม่นับ
- ค่าประมาณ = วันนั้นมีช่วงขาดสัญญาณ (เหมือน `totalDistanceApprox` ของหน้าแผนที่) · ยอดรวมต่อกล้องใน tab สรุป = ผลรวมระยะรายวันที่ปัดเป็นเมตรแล้ว (DL112 · เดิม DL110 ปัดทศนิยม 2 ตำแหน่งของ กม.) · ค่าประมาณของกล้อง = มีวันใดวันหนึ่งเป็นค่าประมาณ
- คำนวณระหว่างเขียน tab กล้อง (ทีละจุด) โดยเก็บจุดของวันเดียวไว้ใน memory (≤ 5,760 จุดที่ 15 วินาที) ⇒ ไม่ต้องอ่าน DB ซ้ำ · tab "สรุป" และ "ระยะทางรายวัน" เขียนตอนท้ายลงช่อง 1 และ 2 ที่จองไว้ (`reserveLeadingSheetSlots` / `addWorksheetInSlot`)

**Tab ของแต่ละกล้อง** เรียงตาม `DeviceCode`
- ชื่อ tab = `DeviceCode` ที่ตัดอักขระที่ Excel ห้าม (`[ ] : * ? / \`) และยาวไม่เกิน 31 ตัว · ชื่อชนกัน (ไม่สนตัวพิมพ์เล็กใหญ่ รวมชื่อ "สรุป" และ "ระยะทางรายวัน") หรือว่าง ⇒ เติม ` (2)`, ` (3)` …
- คอลัมน์: วันที่ (`dd/mm/yyyy`) · เวลา (`hh:mm:ss`) · Latitude (`0.000000`) · Longitude (`0.000000`) · ไม่มีความเร็ว / ทิศทาง: DSS จริงส่ง `speedKph: null` และไม่ส่ง heading (`dss-http.client.ts`) คอลัมน์จะว่างทุกแถว
- วันที่และเวลาเป็น cell ชนิดวันที่ของ Excel ตามเวลาไทย (sort / filter ได้)
- แถวหัวตรึงไว้ (freeze) และเปิด auto filter
- Excel รับได้ 1,048,576 แถวต่อ sheet ⇒ ข้อมูลไม่เกิน 1,048,575 แถวต่อ tab · เกินแล้วต่อใน tab `<ชื่อ> (2)` ซึ่งมีหัวคอลัมน์ซ้ำ
- กล้องที่ไม่มีจุดในช่วงนั้นยังมี tab (มีแค่หัวคอลัมน์) และแสดง 0 ใน tab สรุป

**ชื่อไฟล์**
- ชื่อที่ผู้ใช้เห็น (ASCII): `gps-history_YYYYMMDD-YYYYMMDD.xlsx` · ถ้ามีกล้องเดียว `gps-history_<DeviceCode>_YYYYMMDD-YYYYMMDD.xlsx` (ตัดอักขระที่ใช้ในชื่อไฟล์ไม่ได้)
- ชื่อบนดิสก์ลงท้าย `_{exportId}.xlsx` เสมอ (แบบเดียวกับ MP4)

### 5.4 ข้อมูล: ตาราง `GpsExports` (migration ใหม่ ต่อท้าย — append-only หลัง go-live)

| คอลัมน์ | ชนิด | หมายเหตุ |
|---|---|---|
| `Id` | bigint identity | |
| `Status` | smallint | 1 Queued · 2 Processing · 3 Ready · 4 Failed · 5 Expired (เลขเดียวกับ `EvidenceExports`) |
| `Progress` | smallint 0–100 | |
| `DeviceIds` | bigint[] NOT NULL | 1–30 ตัว เรียงตาม `DeviceCode` ตอนสร้าง · ไม่มี FK (Devices ลบแบบ soft เท่านั้น) |
| `FromDate` / `ToDate` | date | วันตามเวลาไทยที่ผู้ใช้ขอ |
| `StartAt` / `EndAt` | timestamptz | ช่วงจริงที่อ่าน (`EndAt` ตั้งตอนเริ่มประมวลผลเมื่อ `ToDate` = วันนี้) |
| `RowCount` | bigint null | จำนวนจุดรวมเมื่อเสร็จ |
| `FilePath`, `FileName`, `FileSizeBytes`, `Checksum` (SHA-256), `ErrorMessage` (ไทยสั้น) | | เหมือน `EvidenceExports` |
| `RequestedBy` | FK `Users` NOT NULL | |
| `RequestedAt`, `StartedAt`, `CompletedAt`, `ExpiresAt`, `CreatedAt`, `UpdatedAt` | timestamptz | |

- index: `IX_GpsExport_User` (`RequestedBy`, `RequestedAt`) · `IX_GpsExport_Status` (`Status`, `ExpiresAt`)
- `CK_GpsExport_Range` (`FromDate` ≤ `ToDate`) · `CK_GpsExport_Devices` (`cardinality(DeviceIds)` 1–30)
- retention: แถว Failed / Expired ลบหลัง 12 เดือน (เหมือน `EvidenceExports`) · FK `RequestedBy` ต้องผ่าน test FK-index และ `dropTestUsers`

### 5.5 API (`/api/tracking/exports`)

| Method | Path | สิทธิ์ | หมายเหตุ |
|---|---|---|---|
| POST | `/tracking/exports` | `tracking:export` | body `{ deviceIds: string[], fromDate, toDate }` · audit `REQUEST_GPS_EXPORT` / `GpsExports` (เก็บ device id + ช่วงวัน) · rate limit `gps-export` ต่อผู้ใช้ (env `GPS_EXPORT_RATE_LIMIT_PER_HOUR`, ค่าเริ่มต้น 10) · มีงาน Queued / Processing ของตัวเองค้างอยู่ ⇒ 409 `GPS_EXPORT_IN_PROGRESS` · → view |
| GET | `/tracking/exports` | `tracking:export` | ไฟล์ของ**ตัวเอง**ที่ขอภายใน 24 ชม. ล่าสุดก่อน (ไม่ audit) · envelope `{ data, page, pageSize, total }` |
| GET | `/tracking/exports/:id` | `tracking:export` | ของตัวเองเท่านั้น · ของคนอื่นหรือไม่มี ⇒ 404 `EXPORT_NOT_FOUND` · client poll ทุก 2 วินาที (ไม่ audit) |
| POST | `/tracking/exports/:id/download-ticket` | `tracking:export` | audit `DOWNLOAD_GPS_EXPORT` · ticket 60 วินาที ผูก export + user · ใช้ซ้ำได้ใน 60 วินาที · ยังไม่พร้อม 404 `EXPORT_NOT_READY` · หมดอายุ 404 `EXPORT_EXPIRED` |
| GET | `/tracking/exports/download?ticket=` | `@Public` | rate limit `gps-download` ต่อ IP (env `GPS_DOWNLOAD_RATE_LIMIT_PER_MIN`, 60) · ตอนเปิดตรวจซ้ำว่าผู้ใช้ยัง active และ role ยังมี `tracking:export` · `Content-Type` = `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet` · `Cache-Control: no-store` |

- view: `{ id, status, progress, fromDate, toDate, deviceCount, rowCount, fileName, fileSizeBytes, expiresAt, errorMessage, requestedAt }`
- ticket ต้องมี "ชนิด" ในข้อมูลที่ seal **ทั้งสองฝั่ง**: `download-ticket.ts` ตอนนี้ไม่สนฟิลด์ที่ไม่รู้จัก ⇒ ต้องเพิ่มชนิด `evidence-export` ให้ ticket MP4 และตรวจตอนเปิดด้วย ไม่งั้น ticket GPS เปิดทาง MP4 ได้ (หา `EvidenceExports` ด้วย id ของ GPS export) · ticket MP4 ที่ออกก่อน deploy (อายุ 60 วินาที) ใช้ไม่ได้หลัง deploy ยอมรับได้ · test ทั้งสองทาง
- audit ของ POST ใช้ `@Audit` ตามปกติ (`route-guard-coverage.int-test.ts` บังคับทุก route ที่ไม่ใช่ GET): `Changes` = body `{ deviceIds, fromDate, toDate }` · `ResourceId` = id ของ export · บันทึกทั้งสำเร็จและไม่สำเร็จ · ใช้ device id แทนรหัสกล้องได้เพราะ `Devices` ลบแบบ soft เท่านั้น (id ย้อนหารหัสได้เสมอ) — ตัดสินตอนเขียนแผน แทนการเขียน audit ตรง
- ไม่ใช้ไฟล์ร่วมกันข้ามผู้ใช้ (ต่างจาก MP4): ขอใหม่ได้แถวใหม่เสมอ
- route `download` ประกาศก่อน `:id`

### 5.6 Worker

- worker role **`media`** (มี PVC ที่ api ใช้ร่วม และแยกจาก worker `tracking` ⇒ ไม่แย่งรอบ GpsPoll) · queue ใหม่ `gps-export` · job id `gps-export-{Id}` · concurrency 1 (env `GPS_EXPORT_CONCURRENCY`, สูงสุด 4)
- ขั้นตอน:
  1. claim แถว Queued → Processing (UPDATE แบบมีเงื่อนไข)
  2. นับจุดแต่ละกล้องก่อน เพื่อคำนวณ `Progress`
  3. อ่านทีละ batch แบบ keyset (`DeviceId` = x AND `RecordedAt` > last ORDER BY `RecordedAt` LIMIT 10,000) โดยใช้ PK `("DeviceId","RecordedAt")` · ห้ามใช้ OFFSET และห้ามโหลดทั้งกล้องเข้า memory
  4. เขียนลงไฟล์ temp `.part` ใต้ `STORAGE_LOCAL_DIR/gps-exports` → SHA-256 → rename แบบ atomic
  5. ตั้ง Ready, `RowCount`, `ExpiresAt` = `CompletedAt` + 24 ชม. · อัปเดต `Progress` ไม่ถี่เกินทุก 2 วินาที
- timeout env `GPS_EXPORT_TIMEOUT_MINUTES` (ค่าเริ่มต้น 60, สูงสุด 1440) ⇒ Failed
- กันดิสก์เต็ม (PVC เดียวกับ MP4 · ดิสก์เต็มทำให้ MP4 พังด้วย):
  - ก่อนเริ่มแต่ละงาน ตรวจพื้นที่ว่างของ `STORAGE_LOCAL_DIR` (`fs.statfs`) ต่ำกว่า `GPS_EXPORT_MIN_FREE_MB` (ค่าเริ่มต้น 2048) ⇒ Failed "พื้นที่เก็บไฟล์ไม่พอ ลองใหม่ภายหลัง" + log warn ภาษาอังกฤษ
  - ไฟล์ Ready ต่อผู้ใช้เก็บได้ 3 ไฟล์ล่าสุด: งานใหม่เสร็จแล้วไฟล์เก่ากว่านั้นถูกลบ + Expired ทันที
- ความล้มเหลวทุกแบบเก็บ `ErrorMessage` ไทยสั้น · รายละเอียดลง log ภาษาอังกฤษ
- recovery / cleanup แบบเดียวกับ `EvidenceCleanup` (ทุก 60 วินาที):
  - ไฟล์หมดอายุ ⇒ ลบไฟล์ + Expired
  - `.part` ค้าง ⇒ ลบ
  - Processing นานเกิน timeout + 5 นาที ⇒ Failed
  - Queued นานเกิน 2 นาที ⇒ ใส่คิวใหม่
  - worker start ⇒ Processing ที่เกิน timeout เป็น Failed · Queued ใส่คิวใหม่
  - graceful shutdown ⇒ ยกเลิกงานที่กำลังทำ + Failed
- แถว Ready ที่ไฟล์หาย ⇒ Expired (404 `EXPORT_EXPIRED`)
- ไม่ push socket event: client poll เอง

### 5.7 Client (`/tracking/history`)

- ปุ่ม "Export Excel" ในแผงตัวกรอง แสดงเฉพาะผู้มี `tracking:export`
- กดแล้วเปิด dialog:
  - **กล้อง:** เลือกหลายตัวแบบค้นหาได้ แสดง chip + ตัวนับ "x / 30" · ครบ 30 แล้วเลือกเพิ่มไม่ได้ · ค่าเริ่มต้น = กล้องที่เลือกอยู่บนหน้า (ถ้ามี)
  - **ช่วงวันที่:** วันเริ่ม – วันสิ้นสุด (เวลาไทย) · เลือกได้ตั้งแต่วันนี้ลบ 3 เดือนถึงวันนี้ · ค่าเริ่มต้น = วันของช่วงที่โหลดอยู่ หรือวันนี้
  - ข้อความใต้ฟอร์ม: "ไฟล์ใหญ่อาจใช้เวลาหลายนาที ปิดหน้าต่างได้ ไฟล์จะอยู่ในรายการด้านล่าง 24 ชั่วโมง"
  - ปุ่ม "สร้างไฟล์" ⇒ แถบความคืบหน้า (poll 2 วินาที) ⇒ ปุ่ม "ดาวน์โหลด"
  - ส่วน "ไฟล์ของฉัน (24 ชม.)": รายการสถานะ (รอคิว / กำลังสร้าง x% / พร้อม / ไม่สำเร็จ + เหตุผล / หมดอายุ) พร้อมปุ่มดาวน์โหลดของรายการที่พร้อม
- error ไทยจาก server แสดงเป็น toast / ข้อความในฟอร์ม · i18n th + en
- ใช้ component ที่มีอยู่ (`Dialog`, `SearchSelect` หรือ multi-select ตามระบบ design) · ไม่มีเมนูใหม่

## 6. เอกสารที่ต้องแก้ตอน implement

- **blueprint**
  - Part 2: worker `media` ทำ GPS export
  - Part 4: ตาราง `GpsExports` + enum + retention
  - Part 5: endpoint, error, permission matrix 25 ตัว
  - Part 6: dialog
  - Part 8: งานนี้อยู่ phase ไหน
  - Part 9: DL106 / Q82 แก้ DL53 เรื่อง catalog 24 → 25
  - README
- **CLAUDE.md** ทุกจุดที่เขียนว่า catalog มี 24 ตัว
- **runbook:** env ใหม่ (`GPS_EXPORT_*`, `GPS_DOWNLOAD_RATE_LIMIT_PER_MIN`) และ `.env.example`
- **spec retention:** เพิ่มแถว `GpsExports`
- เอกสารฝั่งลูกค้า (`docs/diagrams`, `docs/design`, SRS) ที่มีตารางสิทธิ์: ถามผู้ใช้ก่อนแก้

## 7. การทดสอบ

- **unit:**
  - กติกาช่วงวัน: ขอบ 3 เดือน, วันนี้, ข้ามเดือน, ปีอธิกสุรทิน
  - ตั้งชื่อ tab: อักขระต้องห้าม, ยาวเกิน, ชนกัน
  - แยก tab เมื่อเกินแถว: ใช้เพดานที่ inject ได้ใน test
  - ชื่อไฟล์
- **integration:**
  - สิทธิ์: `VIEWER` 403, `TEAM_LEADER` 403 (team-scope), `OPERATOR` / `ADMIN` ผ่าน
  - ไฟล์ของคนอื่น ⇒ 404
  - 409 เมื่อมีงานค้าง
  - กล้อง 31 ตัว ⇒ 400
  - ticket ข้ามชนิด ⇒ 404
  - processor สร้างไฟล์แล้วอ่านกลับด้วย exceljs ได้ tab / แถว / ค่าตรง รวมกล้องที่ไม่มีจุด
  - cleanup / recovery
  - `route-guard-coverage` รายการ `@TeamScoped` ไม่เปลี่ยน
  - reference-data sync
  - FK-index / retention FK test
- **client:**
  - ปุ่มซ่อนเมื่อไม่มีสิทธิ์
  - จำกัด 30 กล้อง
  - วันที่นอกช่วงเลือกไม่ได้
  - poll → ดาวน์โหลด
  - รายการ "ไฟล์ของฉัน"
- **วัดจริงก่อนส่ง:** สร้างไฟล์ 30 กล้อง × 92 วันจากข้อมูลจำลอง (prod poll 15 วินาที ≈ 530,000 จุด/กล้อง ⇒ สูงสุดราว 16 ล้านแถว) บันทึกเวลา ขนาดไฟล์ และ memory ของ worker ลงใน plan · ถ้าเกินขนาด PVC หรือ memory ของ pod `worker-media` ให้กลับมาถามผู้ใช้ก่อน (เช่น ลดเพดาน)

## 8. Call ของผู้ออกแบบ (ผู้ใช้ตรวจได้)

1. permission ใหม่ `tracking:export` ตัวเดียวใช้ทั้งสั่งและดาวน์โหลด
2. ขอเป็นวันตามเวลาไทย ไม่ระบุเวลาในวัน
3. ตัดจุดที่กระโดดเกิน 200 กม./ชม. (`IsValidFix = false`) ออก · พิกัดอื่นเป็นค่าที่บันทึก ไม่ปรับเส้น
4. ไม่มีคอลัมน์ความเร็ว / ทิศทาง (DSS จริงไม่ส่งค่า)
5. tab "สรุป" + tab กล้องเรียงตามรหัส + แยก tab เมื่อเกินแถว + กล้องไม่มีข้อมูลยังมี tab
6. ไฟล์เป็นของผู้ขอคนเดียว ไม่ใช้ร่วมข้ามผู้ใช้
7. ค้างได้ทีละ 1 งานต่อผู้ใช้ · rate limit 10 ครั้ง/ชม.
8. worker `media` · concurrency 1 · timeout 60 นาที
9. ไฟล์อยู่ 24 ชม. · ประวัติแถวเก็บ 12 เดือน
10. รายการ "ไฟล์ของฉัน (24 ชม.)" ใน dialog
11. กันดิสก์: ตรวจพื้นที่ว่าง ≥ 2 GB ก่อนเริ่ม · เก็บไฟล์ Ready 3 ไฟล์ล่าสุดต่อผู้ใช้
12. ticket MP4 เพิ่มชนิดด้วย · audit ของ POST ใช้ `@Audit` (เก็บ device id + ช่วงวัน)

## 9. ปล่อยให้ผู้ implement ตัดสิน

- รวม cleanup / ticket / storage กับ module MP4 หรือแยก module ใหม่ `gps-export`
- ชื่อไฟล์ migration
- component multi-select ฝั่ง client
- รูปแบบ `Progress` ระหว่างนับกับเขียน
