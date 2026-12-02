# Part 5 — API Design

---

## 5.1 Conventions

| หัวข้อ | กติกา | ต่างจาก reference |
|---|---|---|
| Prefix | `/api/*` (ไม่มี version ใน path · breaking change ใช้ header `X-API-Version` เมื่อจำเป็น) | เหมือนเดิม |
| Docs | Swagger `/api/docs`, `/api/docs-json` (ห้าม `addServer('/api')`) | เหมือนเดิม |
| JSON key | **camelCase ทุก response** (map จาก PascalCase ของ DB ที่ repository/DTO) | reference ปน PascalCase (CRUD) กับ camelCase (view model) |
| ID | bigint ส่งเป็น **string** | เหมือนเดิม |
| เวลา | ISO 8601 UTC (`2026-11-03T01:15:00.000Z`) · client แสดงผล Asia/Bangkok | เหมือนเดิม |
| List envelope | `{ data, page, pageSize, total }` · `pageSize` สูงสุด 100 · lookup ไม่แบ่งหน้า `{ data, total }` | เหมือนเดิม |
| Filter | query string · ช่วงเวลา `from` / `to` · ค้นหา `q` · หลายค่า `status=1,2` | |
| Concurrency | action ที่แก้ WO ต้องส่ง `If-Match: <rowVersion>` · ไม่ตรง ⇒ **412** | ใหม่ |
| Idempotency | POST ที่เปลี่ยนสถานะรับ `Idempotency-Key` (optional) — ส่งซ้ำได้ผลเดิม 24 ชม. | ใหม่ |
| Correlation | รับ/คืน `X-Correlation-Id` ทุก request | ใหม่ |
| Error | `{ statusCode, code, message, details?, correlationId }` · `message` ภาษาไทย · `code` คงที่สำหรับโปรแกรม | reference ใช้ default ของ Nest |
| Inbound จาก Smart Booking | `POST /integration/booking/jobs` ไม่ใช้ JWT — `@Public()` + `BookingInboundAuthGuard` (HMAC / api-key) · กันซ้ำด้วย `ExternalEventId` ของ `IntegrationInbox` (ไม่ใช้ `Idempotency-Key`) · ใช้ error format เดียวกัน (DL46 · §5.3) | ใหม่ |

### ความหมายของ status code

| Code | ใช้เมื่อ |
|---|---|
| 400 | validation / ค่าไม่ถูกต้องตามกติกาธุรกิจ (เช่น ขอ playback ช่วงเกิน 36 ชม.) · **`INVALID_RANGE`** = ช่วง `from` / `to` ของประวัติเส้นทางใช้ไม่ได้ (§5.2 Tracking) · **`SETTING_OUT_OF_RANGE`** = ค่า setting นอกช่วง หรือผิดเงื่อนไขระหว่าง key (เช่น `status.unknown-after-seconds` < 2 × `gps.poll-interval-seconds` หรือ `session.unknown-max-minutes` × 60 < `status.unknown-after-seconds`) · `VALIDATION_FAILED` เมื่อ body ที่ Smart Booking POST มาขาด field บังคับ (DL46) · **`PERMISSION_RESERVED_FOR_SUPER_ADMIN`** = ให้ permission สงวนของ `SUPER_ADMIN` กับ role อื่น (DL51 · §5.7) |
| 401 / 403 | ไม่ได้ login / ไม่มี permission · **`INBOUND_AUTH_FAILED` (401)** = ลายเซ็น HMAC / api-key / IP ของ Smart Booking ไม่ผ่านที่ `POST /integration/booking/jobs` (DL46) · **`SUPER_ADMIN_ACCOUNT_PROTECTED` (403)** = ผู้ใช้ที่ไม่ใช่ `SUPER_ADMIN` กำหนด role `SUPER_ADMIN` (สร้าง / แก้ผู้ใช้ / สร้างจาก Entra — DL51) · บัญชี `SUPER_ADMIN` เองถูกซ่อนจากผู้ใช้ที่ไม่ใช่ `SUPER_ADMIN` ⇒ 404 (DL55) |
| **404** | ไม่พบ **หรืออยู่นอก data scope** (ไม่ยืนยันว่ามี record — กติกาเดิม) |
| 409 | สถานะหรือข้อมูลขัดกัน · ใบงานไม่มี action เปลี่ยนสถานะ เพราะสถานะตาม Booking เท่านั้น (DL33) · **`INTEGRATION_READ_API_DISABLED`** = เรียก refresh รายใบ / full reconcile ขณะไม่มี read API (`BOOKING_PROVIDER_DRIVER=none` — DL46) |
| 412 | `If-Match` ไม่ตรง `RowVersion` |
| 413 / 415 | body ใหญ่เกิน (inbound จาก Smart Booking ≤ 256 KB) / `Content-Type` ไม่ใช่ `application/json` (DL46) |
| 429 | rate limit / เกินโควตาสตรีม (มี `Retry-After`) |
| 503 | ระบบภายนอกไม่พร้อม (`BOOKING_UNAVAILABLE` — read API ของ Smart Booking, `VENDOR_UNAVAILABLE`) · `SERVICE_UNAVAILABLE` = ฐานข้อมูลของเราไม่พร้อมตอนรับ POST จาก Smart Booking (ให้ Booking retry — DL46) |

---

## 5.2 Endpoint Catalog

> คอลัมน์ Permission = ต้องมีทุกตัวที่ระบุ · ทุก endpoint ใช้ data scope ตาม role — `all` (ทุก role web: `SUPER_ADMIN`, `ADMIN`, `OPERATOR`, `VIEWER` — ไม่มีแผนก DL53) / `team` (`TEAM_LEADER` — DL47) (Part 2 §2.8) · ✱ = port จาก reference · endpoint ที่ไม่มีหน้าจอเรียกแล้วตัดออกตาม DL53 (แผนก, ทีม, ฐาน, แก้ไข / sync กล้อง, tracking sessions, หน้า integration, `/booking-jobs`)

### Auth & Account ✱

| Method | Path | Permission | หมายเหตุ |
|---|---|---|---|
| GET | `/auth/config` | Public | flags SSO/password |
| POST | `/auth/login` | Public | `{ username, password }` · rate limit |
| POST | `/auth/azure` | Public | `{ idToken }` |
| POST | `/auth/refresh` | Public | cookie (web) หรือ body (mobile) |
| POST | `/auth/logout` | Public | ใช้ refresh token |
| GET | `/auth/me` | login | user + role + permissions · web เห็น role `TEAM_LEADER` ⇒ เปิดหน้า "ใช้งานผ่านแอปมือถือ" (DL47) |
| POST | `/auth/change-password` | login | |
| GET / PATCH / DELETE | `/auth/devices[/:id]` | login | ทะเบียนเครื่องของตัวเอง (`deviceName`, `pushEnabled`) — **ไม่มี PIN ฝั่ง server** (PIN อยู่บนเครื่อง — DL61) |

### Users, Roles

`PATCH /users/:id` รับ `username` สำหรับบัญชีที่ยังไม่เชื่อม Microsoft (`AzureObjectId` ว่าง) แม้มีอีเมลแล้ว · trim + lowercase, ยาว 3–50 ตัวอักษรและใช้เฉพาะ a–z, 0–9, `. _ @ -` เช่นเดียวกับตอนสร้าง · ชื่อซ้ำคืน `409 USERNAME_TAKEN` · บัญชีที่เชื่อม Microsoft เปลี่ยนชื่อผู้ใช้ไม่ได้ (`409 MICROSOFT_USERNAME_READ_ONLY`) รวมการส่งคำขอยกเลิกการเชื่อมพร้อมเปลี่ยนชื่อ · ID และการอ้างอิงผู้ใช้คงเดิม · response ผู้ใช้มี `phone` สำหรับแสดงคอลัมน์เบอร์โทร (DL83)

Role IDs และ code (DL81): `1 SUPER_ADMIN`, `2 ADMIN`, `3 OPERATOR`, `4 VIEWER`, `5 TEAM_LEADER` · `SUPER_ADMIN` เท่านั้นที่ bypass permission และถือสิทธิ์ audit/settings/roles · `ADMIN` จัดการบัญชีทั่วไปแต่ไม่เห็นหรือแก้บัญชี `SUPER_ADMIN` · `TEAM_LEADER` scope `team` (เริ่มด้วย `streaming:view-live`; mobile API ตาม P5)

ชื่อของผู้ใช้ระบบใน auth response และ Users CRUD ใช้ `firstName` / `lastName` แยกกัน (สูงสุดช่องละ 200 ตัวอักษร · `lastName` เป็นค่าว่างได้) · PATCH เปลี่ยนแต่ละช่องแยกกันได้ · ค้นชื่อ นามสกุล หรือชื่อ-นามสกุลรวมได้ · Entra ใช้ `givenName` / `surname` (DL78) · บัญชีที่มีอีเมลหรือเชื่อม Microsoft แล้วล็อกชื่อ นามสกุล และอีเมลในฟอร์มและ Users PATCH (`409 MICROSOFT_PROFILE_READ_ONLY` เมื่อพยายามเปลี่ยน) · การซิงก์อัปเดตข้อมูลเหล่านี้จาก Microsoft รวมค่าที่มีอยู่แล้ว · บัญชี local ที่ไม่มีอีเมลยังแก้ได้ และการเปลี่ยนบทบาทยังทำได้ (DL79)

| Method | Path | Permission |
|---|---|---|
| GET / POST | `/users` | `users:read` / `users:manage` · GET ของผู้ที่ไม่ใช่ `SUPER_ADMIN` ไม่คืนบัญชี role `SUPER_ADMIN` (DL55) · POST `roleCode = SUPER_ADMIN` โดยผู้ที่ไม่ใช่ `SUPER_ADMIN` ⇒ 403 `SUPER_ADMIN_ACCOUNT_PROTECTED` (DL51) · หน้า ผู้ใช้จาก Entra สร้างบัญชีจากแถว Entra ผ่าน POST นี้ (ทีละรายการ หรือหลายรายการ ≤ 50 ด้วยบทบาทเดียวกัน — DL53) |
| GET / PATCH / DELETE | `/users/:id` | `users:read` / `users:manage` · ผู้ที่ไม่ใช่ `SUPER_ADMIN`: เป้าหมายเป็นบัญชี `SUPER_ADMIN` ⇒ 404 (ซ่อน — DL55) · เปลี่ยน role เป็น `SUPER_ADMIN` ⇒ 403 `SUPER_ADMIN_ACCOUNT_PROTECTED` · list / detail คืน `availableActions` ต่อแถว (`edit`, `suspend`, `restore`, `delete`) ให้ UI ซ่อนปุ่มระงับ / ลบของบัญชีตัวเอง |
| PATCH | `/users/:id/access` | `users:manage` ✱ ระงับ/คืนสิทธิ์ (ตัด session ทันที) · กติกาบัญชี `SUPER_ADMIN` เดียวกับแถวบน |
| GET | `/roles`, `/roles/:id/permissions` | `users:read` · ผู้ที่ไม่ใช่ `SUPER_ADMIN` ไม่เห็น role `SUPER_ADMIN` ใน `/roles` (DL55) · `/roles` คืน `reservedPermissions` (permission สงวนของ `SUPER_ADMIN` — ช่องที่ matrix ต้องล็อก · DL51) · `ADMIN` ใช้ดู matrix แบบอ่านอย่างเดียว |
| PUT | `/roles/:id/permissions` | `roles:manage` (`SUPER_ADMIN` เท่านั้น) · ใส่ permission สงวนให้ role ที่ไม่ใช่ `SUPER_ADMIN` ⇒ 400 `PERMISSION_RESERVED_FOR_SUPER_ADMIN` (DL51) |
| GET | `/users/entra-directory` | `users:manage` ✱ · รายชื่อผู้ใช้จาก Microsoft Graph เทียบกับบัญชีในระบบ (= `sync-entra` แบบ dry run) · สถานะต่อแถว `update` / `keptLocal` / `linked` / `missing` (ยังไม่มีบัญชี — สร้างได้) / `conflict` (DL53) |
| POST | `/users/sync-entra` | `users:manage` ✱ · `{ dryRun, matchByUsername? }` · จับคู่บัญชีด้วย `AzureObjectId` → email = UPN (→ username = ส่วนหน้า `@` ของ UPN สำหรับบัญชีที่ไม่มี email เมื่อ `matchByUsername`) แล้วผูก `AzureObjectId` + อัปเดต email / ชื่อ / นามสกุลให้ตรง Microsoft (DL79) · `dryRun` (default true) = คืนแผนอย่างเดียว · ไม่สร้างบัญชีเอง (DL53) |

ไม่มี endpoint แผนก (ไม่มีแผนก) และทีม (ทีม / หัวหน้าทีมสร้างจากใบงาน Booking — Part 7 §7.5.2) ตาม DL53 · `entra-directory` / `sync-entra` เรียก Microsoft Graph ด้วย app registration แยกจากแอป SSO (env `GRAPH_TENANT_ID`, `GRAPH_CLIENT_ID`, `GRAPH_CLIENT_SECRET` · application permission `User.Read.All` + admin consent · กรองโดเมนด้วย `GRAPH_ALLOWED_DOMAINS` — แบบ reference) · ไม่ได้ตั้ง ⇒ 400 พร้อมข้อความบอก env ที่ขาด

### Devices

| Method | Path | Permission | หมายเหตุ |
|---|---|---|---|
| GET | `/devices` | `devices:read` | query `page`, `pageSize` (≤ 100), `q` (ค้น `DeviceCode` / `VendorDeviceId` / ชื่อ), `status` (1–4), `kind` (1–2), `online` (`online` \| `offline` \| `unknown`) · filter `teamId` มากับ `DeviceAssignments` (P3a) · envelope `{ data, page, pageSize, total }` เรียงตาม `DeviceCode` · แถว = `{ id, deviceCode, vendorDeviceId, name, model, serialNo, kind, status, streamingEnabled, vendorMissingSince, platformState, platformStatusFetchedAt, lastFixAt, lastLat, lastLng, currentTeam }` — `currentTeam` เป็น `null` จนกว่า P3a จะมี `DeviceAssignments` (DL73) · ใช้โดย ภาพสดหลายจอ, วิดีโอย้อนหลัง / ประวัติเส้นทาง (เลือกกล้อง), แอปหัวหน้าทีม |

อุปกรณ์มาจาก DSS อัตโนมัติ (job `DeviceSync` ใน worker — DL53) · ไม่มี endpoint แก้ไข / sync ด้วยมือ / ปลดระวาง / ตั้งสิทธิ์ดูภาพต่อเครื่อง / ฐาน (`/depots`) / ประวัติสถานะ / ประวัติผูกทีม

**สถานะกล้องบนหน้าจอ (DL35):** สถานะ platform (online / offline) ใน `GET /devices`, `GET /tracking/positions` และคอลัมน์กล้องของ `GET /work-orders` มาจาก DSS device list ผ่าน cache ของ API · หน้าใบงานอ่านสถานะอีกครั้งเมื่อได้รับ `workorder:camera-status-changed` · รายละเอียดใช้ `GET /work-orders/:id/cameras` (ต้องมี `work-orders:read`) เพื่ออ่านเฉพาะกล้องของใบงาน · `DeviceState` ยังอัปเดตโดย GpsPoll จาก `/location` (DL32)
- **cache (DL45, DL69)**: เรียก DSS device list (`GET /api/v1/devices`) ครั้งเดียวได้ทุกกล้อง แล้วเก็บผลรายกล้องใน Redis key `cache:{database}:device-status:{deviceId}` อายุ `status.display-cache-seconds` (10s) ใช้ร่วมทุก api pod (prefix ชื่อ database แยก dev `bwc` กับ test `bwc_test` บน Redis ตัวเดียวกัน) · เรียก DSS เฉพาะเมื่อมีกล้องที่ไม่อยู่ใน cache · Redis ล่ม ⇒ ถาม DSS ตรง (fail-open) · DSS ล่ม ⇒ คำนวณจาก `DeviceState` แทน (`platformStatusFetchedAt: null`) · กล้องที่ DSS ไม่ส่งมาใน list ⇒ `unknown`
- ทุกอุปกรณ์ใน response มี `platformStatusFetchedAt` = เวลาที่ได้สถานะจาก DSS (ค่าจาก cache เก่าได้ ≤ 10s · `null` = DSS ตอบไม่ได้ ใช้สถานะล่าสุดในระบบ) ให้หน้าจอแสดงว่าอัปเดตเมื่อไร
- `platformState` ใน view model = `"online" | "offline" | "unknown"` (ตอน fallback ไป `DeviceState` — unknown คำนวณที่ server จาก `LastObservedAt`)

### Tracking

| Method | Path | Permission | หมายเหตุ |
|---|---|---|---|
| GET | `/tracking/positions` | `tracking:view` ✱ | snapshot ทุกกล้องที่ไม่ถูกลบและไม่ Retired → `{ data: [{ deviceId, deviceCode, name, lat, lng, speedKph, heading, lastFixAt, fixValid, platformState, platformStatusFetchedAt }], total, fixActiveSeconds }` · `fixActiveSeconds` = `status.unknown-after-seconds` + 2 × `gps.poll-interval-seconds` (150 ตามค่าเริ่มต้น) ให้ client ใช้ทำ marker จาง |
| GET | `/tracking/devices/:id/history?from&to` | `tracking:history` ✱ | audit `VIEW_GPS_HISTORY` / `Devices` ทุกครั้ง · → `{ device: { id, code, name }, from, to, rules: { stopRadiusM, stopMinMinutes, gapSeconds }, pointCount, suspectCount, staleStartCount, spikeCount, smoothedCount, truncated, start, end, totalDistanceM, totalDistanceApprox, segments, gaps, timeline }` · ระยะทาง (เมตร จำนวนเต็ม · DL76): `totalDistanceM` = ระยะตามเส้นทางทั้งช่วงจากจุดที่กรองแล้ว (จุดในจุดแวะวัดจากจุดกึ่งกลางของจุดแวะ ⇒ GPS แกว่งระหว่างจอดไม่นับ) · ช่วงไม่มีสัญญาณนับเป็นเส้นตรง และทำให้ `totalDistanceApprox: true` · จุดแวะใน `timeline` มี `distanceFromPrevM` / `distanceFromPrevApprox` (จากจุดแวะก่อนหน้า · จุดแวะแรกนับจาก `start`) · gap มี `distanceM` (เส้นตรง) · ใช้เฉพาะจุด valid · อ่านสูงสุด 50,000 จุด (เกิน ⇒ `truncated: true`) · ไม่มี road matching (ไม่มี OSRM) · `rules` มาจาก `tracking.stop-radius-meters`, `tracking.stop-min-minutes` และ `gapSeconds` = `fixActiveSeconds` · 400 `INVALID_RANGE` เมื่ออ่านวันที่ไม่ได้, `to` ≤ `from`, ช่วงเกิน 36 ชม. (DL77) หรือ `from` เลยอนาคตเกิน 5 นาที · กล้องไม่มี ⇒ 404 |

Session อ่านอย่างเดียว — ผูกกับใบงานโดย matching อัตโนมัติเท่านั้น · ไม่มี endpoint รายการ session (ไม่มีหน้า Tracking sessions — DL53) · session ของใบงานดูผ่าน `/work-orders/:id/sessions` · session ที่ยังไม่มีใบงาน (`AwaitingMatch` / `NoTeam`) รอข้อมูล Booking — วิดีโอของ session เหล่านี้ดูได้ที่หน้า วิดีโอย้อนหลัง รายกล้อง (DL59) · ไม่มี attach / classify ด้วยมือ (DL33)

### Work Orders

| Method | Path | Permission | หมายเหตุ |
|---|---|---|---|
| GET | `/work-orders` | `work-orders:read` | ตารางของหน้า ใบงาน · filter `status`, `teamId`, `needsReview`, `from`, `to`, `q` (เลข WO / เลข Booking / เลข DO / เลข SH / ชื่อทีม — DL46) · แต่ละแถวมี `workWindow` + `booking.siteName` + `cameras[]` (กล้องจาก sessions + `DeviceRefs` พร้อม `platformState` จาก cache สถานะกล้อง DL45 — ใช้แสดงปุ่ม ดูสด) · ปุ่ม ดูย้อนหลัง มีเมื่อ `workWindow` ไม่เป็น null (DL59) |
| GET | `/work-orders/by-booking/:externalJobId` | `work-orders:read` | deep link จาก Booking app (Part 7 §7.9 — ผู้ใช้ web เท่านั้น) → `{ id }` · ไม่พบ / นอก scope = 404 |
| GET | `/work-orders/:id` | `work-orders:read` | detail + booking + team + summary |
| GET | `/work-orders/:id/sessions` | `work-orders:read` | ใช้เลือกกล้อง + ช่วงเวลาใน dialog ดูวิดีโอ (หน้า ใบงาน / รายละเอียดใบงาน — DL36, DL59) |
| GET | `/work-orders/:id/events` | `work-orders:read` | timeline |
| GET | `/work-orders/:id/match-attempts` | `work-orders:read` | |
| PATCH | `/work-orders/:id` | `work-orders:edit-note` | `{ note }` + `If-Match` (แก้ได้แค่หมายเหตุ) |

ใบงานสร้างและอัปเดตจากข้อมูลที่ Smart Booking POST เข้ามาเท่านั้น (ผ่าน inbox processor · 1:1 กับ `BookingJobs` · DL46) — ไม่มี endpoint link / unlink / void / review queue (DL33) · `needsReview` + `reviewReasons` เป็นป้ายข้อมูลเท่านั้น

### Booking & Integration

| Method | Path | Permission | หมายเหตุ |
|---|---|---|---|
| POST | `/integration/booking/jobs` | Booking (HMAC) — `@Public()` + `BookingInboundAuthGuard` (ไม่ใช้ JWT / user permission) | **รับใบงานที่ Smart Booking POST เข้ามา** (DL46) · upsert ทั้ง snapshot ผ่าน `IntegrationInbox` (`Channel = 1 Push`) · 202 accepted / 200 duplicate · rate-limit group `booking-inbound` (600 req/min) · body ≤ 256 KB · `@Audit` ลง `IntegrationCallLogs` (`Direction = 2 Inbound`) · contract ดู §5.3 |
| POST | `/booking-jobs/:id/refresh` | `booking:refresh` | `fetchJob` สดจาก read API (timeout 5s · 503 `BOOKING_UNAVAILABLE` ถ้าไม่ได้) · **ใช้ได้เฉพาะเมื่อมี read API** (`BOOKING_PROVIDER_DRIVER ≠ none`) ไม่งั้น 409 `INTEGRATION_READ_API_DISABLED` และไม่อยู่ใน `availableActions` (DL46) |

- ข้อมูล Booking ของใบงาน (รวม `doNo` / `shNo`) มากับ `GET /work-orders/:id` · ไม่มี `GET /booking-jobs` (list / detail) และไม่มีปุ่ม "ดูข้อมูลดิบ" (`raw`) — ไม่มีหน้า `/booking-jobs` และไม่มี permission `integration:view` แล้ว (DL52, DL53)
- **ไม่มีหน้า / endpoint ดูแล integration ในระยะแรก** (ตัด `/integration/status`, `/integration/inbox`, `/integration/call-logs`, `/integration/booking/sync`, `/integration/mapping-issues` พร้อม `integration:view` / `integration:manage` — DL53): สถานะการเชื่อมต่อแจ้งด้วย alert ถึง `SUPER_ADMIN` (10, 11, 12, 17 — §5.6) + แถบ stale จาก Socket.IO `integration:status` · inbox retry อัตโนมัติด้วย retry sweep · แถว `Dead` ประมวลผลใหม่อัตโนมัติ (`re-resolve` / รายวัน) หรือจากปุ่มบนการแจ้งเตือน → `POST /integration/inbox/:id/retry` (`settings:manage` — `SUPER_ADMIN` · DL54) · full reconcile รันตามรอบเองเมื่อมี read API (Part 7 §7.5.4)

read API ของ Smart Booking (`fetchJob` / `fetchWindow`) มีหรือไม่ = **[Assumption]** — ถ้าไม่มี ใบงานที่ POST หายจะกลับมาได้เมื่อ Smart Booking ส่งซ้ำเท่านั้น (Part 7)

### Media ✱

| Method | Path | Permission |
|---|---|---|
| POST | `/streams/live` `{ deviceCode }` | `streaming:view-live` (อย่างเดียว — ไม่ต้องมี `streaming:live-wall` · หน้า `/live-wall` ฝั่ง client ยังต้องมี `streaming:live-wall` · DL86) |
| POST | `/streams/playback` `{ deviceCode, startAt, endAt, channel: 1 }` (≤ 36 ชม.) | `playback:view` (audit `START_PLAYBACK` · สร้าง `StreamingSessions` `SessionType = 2` + `PlaybackStartAt/EndAt` · ตอบเหมือน `/streams/live` · HLS proxy, lock ต่อผู้ใช้, โควตา `streaming.max-concurrent-per-user` (นับ live + playback) และ idle expiry (`streaming.url-ttl-seconds`) ร่วมกับ live · กล้อง retire เล่นย้อนหลังได้ · DL87) |
| GET | `/streams/:token/playlist.m3u8`, `/streams/:token/segment` | Public (sealed token) |
| POST | `/streams/:token/stop` · GET `/streams/sessions` | `@LoginOnly` (เจ้าของแถวเท่านั้น — session ของคนอื่น ⇒ 404 · แถวมี `sessionType` · DL87) |
| GET | `/streams/recordings?deviceId&from&to` · `?workOrderId=` | `playback:view` (audit `SEARCH_RECORDINGS` / `Devices`) · `?deviceId&from&to` (เลือกช่วงข้ามวันได้ภายใน 30 วันล่าสุด) = หน้า วิดีโอย้อนหลัง รายกล้อง: ค้น DSS middleware `/api/v1/recording/search` สดทุกครั้ง (`daysBack = min(30, ceil((now − from)/1 วัน) + 1)` แล้วกรองไฟล์ที่ทับ [from, to)) → `{ data: [{ startAt, endAt, durationSeconds, workOrder }], from, to }` · `workOrder` เป็น `null` ทุกแถวจนกว่า P2 จะมี `RecordingSegments` + recording index ที่ติดป้ายใบงาน (รูปแบบ `{ id, workOrderNo }` ของ session กล้องเดียวกันที่ทับช่วงไฟล์และผูกแล้ว — DL59, DL87) · `from` ย้อนได้ถึง 00:00 Bangkok ของวันที่ 29 วันก่อนวันนี้ (DL87) · `?workOrderId=` = dialog ดูวิดีโอของใบงาน: เฉพาะไฟล์ที่ทับ `workWindow` ของกล้องในใบงาน (sessions + `DeviceRefs`) · ใบที่ยังไม่ check-in ⇒ รายการว่าง |
| GET / PATCH | `/streams/role-access` | `roles:manage` |
| GET | `/evidence-exports/policy` | `evidence:export` · ตอบ `{ maxMinutes }` จาก `streaming.download-max-minutes` (DL88) |
| POST | `/evidence-exports` `{ deviceCode, startAt, endAt, channel? }` | `evidence:export` · audit `REQUEST_EVIDENCE_EXPORT` / `EvidenceExports` · rate limit `evidence-export` (ต่อผู้ใช้) · ช่วง ≤ `streaming.download-max-minutes`, ไม่อยู่ในอนาคตเกิน 5 นาที, ไม่เก่ากว่า 30 วัน · กล้อง retire ได้ · ใช้แถวเดิมข้ามผู้ใช้เมื่อ device + channel + start/end ตรงกันพอดีและ Queued / Processing / Ready ไม่หมดอายุ ไม่งั้นสร้างแถว Queued + เข้าคิว `evidence-export` · ตอบ view ของแถว (DL88) |
| GET | `/evidence-exports/:id` | `evidence:export` · ไม่ audit (client poll ทุก 2 วินาที) · `{ id, status, progress, fileName, fileSizeBytes, startAt, endAt, expiresAt, errorMessage }` (`fileName` / `fileSizeBytes` / `expiresAt` / `errorMessage` เป็น `null` ได้) |
| POST | `/evidence-exports/:id/download-ticket` `{ fileName }` | `evidence:download` · audit `DOWNLOAD_EVIDENCE_EXPORT` · เฉพาะแถว Ready ไม่หมดอายุ · `fileName` ตรงกับชื่อบนปุ่ม: `รหัสใบงาน_YYYY-MM-DD.mp4` หรือ `YYYY-MM-DD.mp4` เมื่อไม่มีใบงาน ใช้วันที่เริ่มช่วงวิดีโอที่ดาวน์โหลดตามเวลาไทย · ไม่เกิน 255 ไบต์ UTF-8 และไม่มีอักขระต้องห้ามในชื่อไฟล์ · ticket อายุ 60 วินาที ผูก `exportId` + `userId` + `fileName` ใช้ซ้ำได้ภายใน 60 วินาที · ตอบ `{ url, fileName }` · แถว Ready ที่ไฟล์หายจากดิสก์ ⇒ ตั้งแถวเป็น Expired (UPDATE เฉพาะที่ยัง Ready) แล้วตอบ 404 `EXPORT_EXPIRED` เพื่อไม่ให้ช่วงเดิมถูกบล็อกด้วยแถวเสีย |
| GET | `/evidence-exports/download?ticket=` | Public (ticket) · rate limit `evidence-download` (ต่อ IP) · ตอนเปิดไฟล์ตรวจผู้ใช้ยัง active + มี `evidence:download` · stream `video/mp4` แบบ attachment รองรับ Range · ชื่อ attachment ใช้ `fileName` ที่ผูกใน ticket และรองรับภาษาไทยผ่าน `filename*` · ticket ผิด / หมดอายุ ⇒ 404 `EXPORT_NOT_FOUND` · ไฟล์หาย ⇒ 404 (แถวถูกตั้ง Expired) · ข้อผิดพลาดตอบเป็น JSON มาตรฐาน (มี `correlationId`) ไม่ใช่ header ของไฟล์ (DL88) |
| POST | `/talk/sessions` `{ streamSessionToken }` · WS `/api/talk/ws?ticket=` | `streaming:talk` (audit `START_TALK`) · ตอบ `{ talkSessionId, wsUrl, uplinkSampleRate, downlinkSampleRate, frameMs, maxSeconds }` · ใช้ได้กับทุก live session บน web: ภาพสดหลายจอ และ dialog ดูสดทุกจุด (DL62) |
| POST | `/talk/sessions/:id/stop` | `@LoginOnly` (เจ้าของสายวางสายได้เสมอ แม้ถูกถอน `streaming:talk` แล้ว · audit `STOP_TALK` · สายของคนอื่น ⇒ 404) |

`POST /evidence-exports` ใช้ job เดิมเมื่อ device + channel + start/end ตรงกันพอดีและ job ยัง `Queued` / `Processing` / `Ready` ที่ยังไม่หมดอายุ — ไม่งั้นสร้าง job ใหม่ (port `evidence-export-rules.ts` · ใช้จากหน้า `/evidence` เท่านั้น — ยังไม่มีปุ่มดาวน์โหลดใน dialog ของใบงาน — DL36, DL53)

**Alert error codes (DL101)**: 404 `ALERT_NOT_FOUND` (ไม่มี id · id ผิดรูป · หรือเป็นชนิดที่ผู้ใช้มองไม่เห็น — นอก scope = 404) · 409 `ALERT_STATE_CONFLICT` (สถานะเปลี่ยนไปแล้ว เช่น รับทราบซ้ำ / ปิดซ้ำ · `details.status` = สถานะปัจจุบัน) · ข้อความไทย "การแจ้งเตือนนี้ถูกเปลี่ยนสถานะแล้ว"

**Talk error codes (DL86)**: 403 `FORBIDDEN` · 403 `STREAMING_DISABLED` · 403 `DEVICE_STREAM_DISABLED` · 404 `TALK_LIVE_NOT_FOUND` (live session ไม่พบ / จบแล้ว) · 404 `TALK_NOT_FOUND` · 409 `TALK_DEVICE_BUSY` (ข้อความระบุชื่อผู้ใช้ที่กำลังพูด) · 409 `TALK_ALREADY_STARTING` (สายของตัวเองบนกล้องนี้ยังเชื่อมต่ออยู่) · 409 `TALK_USER_BUSY` (กำลังคุยกับกล้องอื่นอยู่) · 502 `TALK_START_FAILED` (ข้อความไทยเท่านั้น ไม่ส่งข้อความของ middleware) · ตรวจซ้ำทุก 15 วินาทีและวางสายเมื่อ: ผู้ใช้ถูกระงับ/ลบ, role ไม่มี `streaming:talk` หรือเป็น `TEAM_LEADER`, กล้องปิดสตรีม/retire/ลบ, `streaming.enabled` = false, หรือ live ที่ผูกอยู่จบแล้ว (close 4006) · อ่าน DB ไม่ได้ = คุยต่อ รอบหน้าตรวจใหม่ · ปิดสายตามเวลา `streaming.talk-max-seconds`

**Evidence export error codes (DL88)**: 400 `INVALID_RANGE` (เกิน `streaming.download-max-minutes` · เวลาสิ้นสุดอยู่ในอนาคตเกิน 5 นาที · เก่ากว่า 30 วัน · end ไม่มากกว่า start) · 403 `STREAMING_DISABLED` · 403 `DEVICE_STREAM_DISABLED` · 403 `FORBIDDEN` (ผู้ใช้ไม่มี `evidence:download` ตอนขอหรือเปิด ticket) · 404 `DEVICE_NOT_FOUND` (กล้องถูกลบ · retire ดาวน์โหลดได้) · 404 `EXPORT_NOT_FOUND` (ไม่พบรายการ / ticket ผิดหรือหมดอายุ) · 404 `EXPORT_NOT_READY` (ขอ ticket ตอนยังไม่ Ready) · 404 `EXPORT_EXPIRED` (ไฟล์หมดอายุแล้ว หรือแถว Ready ที่ไฟล์หาย — ขอใหม่) · 416 `RANGE_NOT_SATISFIABLE` (Range ไม่ถูกต้อง) · 429 จาก rate limit (`evidence-export` ต่อผู้ใช้ · `evidence-download` ต่อ IP) · ข้อความไทยเท่านั้น · `TEAM_LEADER` ไม่มีสิทธิ์ทั้งสอง

**Playback / recordings error codes (DL87)**: 400 `INVALID_RANGE` (ช่วง playback เกิน 36 ชม. · `from` ก่อน 00:00 Bangkok ของวันที่ 29 วันก่อนวันนี้ · อนาคตเกิน 5 นาที) · 403 `STREAMING_DISABLED` · 403 `DEVICE_STREAM_DISABLED` · 404 `DEVICE_NOT_FOUND` (กล้องถูกลบ · retire ยังค้น/เล่นได้) · 404 `RECORDING_NOT_FOUND` (ไม่พบไฟล์บันทึกในช่วงเวลานี้) · 429 `STREAM_QUOTA_EXCEEDED` · 502 `RECORDING_SEARCH_FAILED` · 502 `PLAYBACK_START_FAILED` (ข้อความไทยเท่านั้น ไม่ส่งข้อความของ middleware) · media ของ session `SessionType` 2 ต้องมี `playback:view` อย่างเดียว ส่วน `SessionType` 1 ยังต้องมี `streaming:view-live` · `TEAM_LEADER` ถูกปฏิเสธทั้งสอง endpoint

`TEAM_LEADER` ใช้ได้เฉพาะ `POST /streams/live` (+ `/streams/:token/stop` ของตัวเอง) กับกล้องใน scope `team` — ไม่มี playback / export / talk / live wall (DL47 · §5.4)

### Notifications, Dashboard, System

| Method | Path | Permission |
|---|---|---|
| GET | `/notifications`, `/notifications/unread-count` · PATCH `/notifications/:id/read` · POST `/notifications/read-all` | `notifications:read` ✱ — **P5** (กล่องส่วนตัว ยังไม่สร้างตาราง `Notifications` — DL101) · หน้า web แจ้งเตือน `/notifications` ใช้ `/alerts` ด้านล่าง |
| POST / GET / DELETE | `/notifications/push-tokens[/:token]` | `notifications:read` ✱ — **P5** |
| GET | `/alerts?status=&page=&pageSize=` | `alerts:view` — **ทำแล้ว (DL101)** · **ไม่ `@Audit`** · `status` 1 New / 2 Acknowledged / 3 Resolved (อื่น ⇒ 400) · เรียง `OccurredAt` ใหม่ → เก่า แล้ว `Id` · เห็นเฉพาะชนิดตามกลุ่มผู้รับ (§5.6: ชนิด Admin เฉพาะ `SUPER_ADMIN` · ชนิด Operator ทุกคนที่มี `alerts:view` · ชนิดที่ไม่รู้จักนับเป็น Admin) · แถว `{ id, alertType, severity, status, title, message, device: { id, code, name } \| null, occurredAt, acknowledgedAt, acknowledgedBy: { name } \| null, resolvedAt, resolvedBy: { name } \| null, resolvedBySystem, availableActions: ('acknowledge' \| 'resolve')[] }` · ผู้กดที่เป็น `SUPER_ADMIN` แสดงชื่อ "ทีมผู้พัฒนาระบบ" ต่อผู้ใช้ role อื่น · `resolvedBySystem` = ระบบปิดเองเมื่อต้นเหตุหายไป |
| GET | `/alerts/counts` | `alerts:view` — **ทำแล้ว (DL101)** · ไม่ `@Audit` · `{ new, acknowledged }` ตามชนิดที่ผู้ใช้เห็น (ระฆังบน header + ตัวเลขบนแท็บ) |
| POST | `/alerts/:id/ack` · `/alerts/:id/resolve` | `alerts:manage` — **ทำแล้ว (DL101)** · audit `ACKNOWLEDGE_ALERT` / `RESOLVE_ALERT` · ตอบแถวเดียวกับ list · ack: New → Acknowledged · resolve: New / Acknowledged → Resolved (DL57) · UPDATE แบบมีเงื่อนไขสถานะ (กดพร้อมกัน ⇒ คนแรกได้ อีกคน 409) · ส่ง `alert:changed` หลังเขียน |
| GET | `/dashboard/overview` | `dashboard:view` — **ทำแล้ว (DL90)** · **ไม่ `@Audit`** (อ่านอย่างเดียว poll ทุก 60 วินาที) · scope `all` · response `{ generatedAt, cameras: { total, online, offline, unknown }, activeSessions: [{ sessionId, deviceId, deviceCode, deviceName, platformState, startedAt, idleOrCharging }], workOrders: { planned, open, closedToday, cancelledToday }, usage: { days: [{ date, usageSeconds, camerasUsed, sessions }], topCameras: [{ deviceId, deviceCode, deviceName, usageSeconds, sessions }] } }` · กล้องนับเฉพาะที่ไม่ถูกลบและไม่ retire สถานะจาก DSS display-status cache (fail-open: ถ้าเรียก DSS ไม่ได้ ใช้ข้อมูลสถานะที่มีอยู่เดิม · ทุกตัวเป็น unknown เฉพาะเมื่อ Redis / settings / DB ล้มเหลว) · server แคชผล 5 วินาที + single-flight (ไม่ขึ้นกับผู้ใช้) · `usage.days` 7 วัน Asia/Bangkok เรียงเก่า → ใหม่ ไม่นับ `IdleOrCharging` · `topCameras` มากสุด 5 (`sessions` ต่อกล้องนับ session ที่ต่างกัน ข้ามเที่ยงคืนนับ 1) · ยังไม่มี session รอจับคู่ / match rate / alert (รอ P3b (alert กล้อง + หน้า แจ้งเตือน)) |
| GET | `/audit-logs` | `audit:view` ✱ |
| GET / PATCH | `/settings`, `/settings/:key` | `settings:manage` ✱ |
| GET | `/health`, `/health/db`, `/health/redis`, `/health/integrations` | Public (ข้อมูลน้อย) / internal |
| GET | `/metrics` | internal network only |

---

## 5.3 Request / Response Examples

### GET `/api/work-orders?status=1&teamId=7&page=1&pageSize=20`

```json
{
  "data": [
    {
      "id": "1042",
      "workOrderNo": "WO-202611-00042",
      "title": "ติดตั้งกล้องวงจรปิด อาคาร B",
      "status": 1,
      "needsReview": false,
      "team": { "id": "7", "code": "TEAM-07", "name": "ทีมติดตั้ง 7" },
      "leader": { "id": "315", "name": "สมชาย ใจดี" },
      "booking": { "id": "8801", "externalJobNo": "BK-2611-0193", "doNo": "DO-6911-0042", "shNo": "SH-6911-0107", "plannedStartAt": "2026-11-03T02:00:00.000Z", "plannedEndAt": "2026-11-03T06:00:00.000Z", "siteName": "อาคาร B", "detail": false },
      "workWindow": { "from": "2026-11-03T01:58:40.000Z", "to": null },
      "openedAt": "2026-11-03T01:58:40.000Z",
      "lastActivityAt": null,
      "openSessionCount": 1,
      "cameras": [
        { "deviceId": "31", "deviceCode": "BWC-0031", "platformState": "online", "fromSession": true },
        { "deviceId": "90", "deviceCode": "BWC-0090", "platformState": "offline", "fromSession": false }
      ],
      "rowVersion": 3
    }
  ],
  "page": 1,
  "pageSize": 20,
  "total": 1
}
```

`cameras` = กล้องจาก sessions ของใบงาน (`fromSession: true`) + กล้องใน `DeviceRefs` ที่ยังไม่มี session · `platformState` อ่านจาก cache สถานะกล้อง (DL45) — หน้า ใบงาน แสดงปุ่ม ดูสด เมื่อ `online` และผู้ใช้มี `streaming:view-live` (DL53)

### GET `/api/work-orders/1042`

```json
{
  "id": "1042",
  "workOrderNo": "WO-202611-00042",
  "title": "ติดตั้งกล้องวงจรปิด อาคาร B",
  "status": 1,
  "closeReason": null,
  "booking": {
    "id": "8801",
    "sourceSystem": "BOOKING",
    "externalJobId": "c1f0a9e2",
    "externalJobNo": "BK-2611-0193",
    "doNo": "DO-6911-0042",
    "shNo": "SH-6911-0107",
    "status": 3,
    "rawStatus": "IN_PROGRESS",
    "plannedStartAt": "2026-11-03T02:00:00.000Z",
    "plannedEndAt": "2026-11-03T06:00:00.000Z",
    "checkInAt": "2026-11-03T01:58:40.000Z",
    "checkOutAt": null,
    "deviceRefs": ["BWC-0031", "BWC-0090"],
    "site": { "name": "อาคาร B", "address": "…", "lat": 13.7563, "lng": 100.5018 },
    "lastSyncedAt": "2026-11-03T03:08:00.000Z",
    "detail": true
  },
  "team": { "id": "7", "code": "TEAM-07", "name": "ทีมติดตั้ง 7" },
  "leader": { "id": "315", "name": "สมชาย ใจดี" },
  "workWindow": { "from": "2026-11-03T01:58:40.000Z", "to": null },
  "openedAt": "2026-11-03T01:58:40.000Z",
  "lastActivityAt": null,
  "closedAt": null,
  "needsReview": false,
  "reviewReasons": [],
  "note": null,
  "summary": { "sessionCount": 2, "activeSeconds": 8340, "recordedSeconds": 7210, "devices": ["BWC-0031", "BWC-0090"] },
  "availableActions": [],
  "rowVersion": 4
}
```

**P3a (โค้ดจริง)**: `openedAt` = เวลา check-in (`BookingCheckInAt` — ใบ Planned เป็น null) · `lastActivityAt` เป็น `null` เสมอจนกว่า P2 (session engine) จะเขียน · `availableActions` เป็น `[]` ไปก่อน (ยังไม่มี `editNote` / `exportEvidence` / `refreshBooking` — มาตามเฟสของแต่ละ action) · `booking.isStale` ยังไม่ส่ง (stale = แถบรวม ไม่ใช่ราย job) · `cameras[]` ในตัวอย่างข้างบนคือรูปปลายทาง — P3a ส่งเฉพาะกล้องจาก `DeviceRefs` (`fromSession: false` ทุกตัว · มี `deviceRef`, `deviceId` (null ถ้าไม่ตรงกล้องใด → `platformState: 'unknown'`), `deviceCode`, `name`, `platformStatusFetchedAt`) · `openSessionCount` และ `summary` (sessions) ยังไม่ส่งจนกว่า P2 · มี `closedAt` ในแถว list ด้วย

`booking` มี 2 ระดับ: **แถวใน list ส่งแบบสรุปเสมอ** (`detail: false` — `id`, `externalJobNo`, `doNo`, `shNo`, `plannedStartAt`, `plannedEndAt`, `siteName`) · **`GET /work-orders/:id` ส่งแบบเต็ม** (`detail: true` ตามตัวอย่าง) **เฉพาะผู้ที่มี `booking:read`** — ไม่มี ⇒ ส่งแบบสรุป (`detail: false`) · `GET /work-orders/:id/events` ตอบ `{ "data": [WorkOrderEvent…] }` (เรียงตามเวลา ไม่มี envelope แบ่งหน้า) · audit: `GET /work-orders/:id` บันทึก `VIEW_WORK_ORDER` (`WorkOrders`) · list และ events ไม่บันทึก (เหมือน `GET /devices`)

`availableActions` คำนวณที่ server (pattern จาก `/my-jobs` ของ reference) — client ไม่เดากติกาเอง · **ไม่มีปุ่มปิด/reopen/link/void** เพราะใบงานและสถานะมาจาก Booking เท่านั้น (DL33 · `closedAt` = เวลา check-out) · `refreshBooking` อยู่ในรายการเฉพาะเมื่อมี read API (`BOOKING_PROVIDER_DRIVER ≠ none`) และผู้ใช้มี `booking:refresh` (DL46)

`workWindow` = ช่วงปฏิบัติงานจริงตาม Booking คำนวณที่ server (DL52): `from` = `BookingJobs.BookingCheckInAt` (null ⇒ ยังไม่ check-in ⇒ `workWindow = null`) · `to` = `BookingCheckOutAt` ?? `WorkOrders.ClosedAt` (ยกเลิก / `SafetyTimeout`) ?? `null` (ยังดำเนินการ — client ใช้เวลาปัจจุบัน) · ใช้แสดง "ปฏิบัติงานจริง" ในตารางหน้า ใบงาน และจำกัดไฟล์ / ช่วงเล่นของ dialog ดูวิดีโอของใบงาน (ไฟล์ที่ `segment.startAt < to && segment.endAt > from` · ตัดช่วงให้อยู่ใน `workWindow` — DL59) · check-in ใหม่หลังปิด (reopen) ใช้คู่ check-in / check-out ล่าสุด

`doNo` / `shNo` = เลข DO / SH จาก Smart Booking — มีในข้อมูลใบงาน **[Confirmed]** · ความหมาย (น่าจะเป็น Delivery Order / Shipment) **[Assumption]** · ใช้แสดงและค้นหาเท่านั้น ไม่ใช้จับคู่ session (DL46) · `lastSyncedAt` = เวลาที่ได้รับข้อมูลใบงานนี้ล่าสุด

### POST `/api/integration/booking/jobs` — Smart Booking ส่งใบงานเข้ามา (DL46)

contract ร่าง v1 ที่ **ระบบเรากำหนด** · Smart Booking POST เมื่อสร้างใบงาน **[Confirmed]** · POST ซ้ำทั้งใบทุกครั้งที่เปลี่ยน (check-in, check-out, ยกเลิก, แก้ไข) **[Assumption]** — endpoint เดียวกัน = upsert · field ทุกตัวใน body **[Assumption]** จนกว่าทีม Booking ยืนยัน (ถ้า Smart Booking ใช้ body ของตัวเอง ⇒ เขียน `BookingInboundMapper` `smart-booking` ใน P3c — core เห็นแค่ `BookingJobSnapshot`)

```http
POST /api/integration/booking/jobs HTTP/1.1
Content-Type: application/json
X-Booking-Timestamp: 1794423480
X-Booking-Signature: sha256=5d1f…c09a
X-Correlation-Id: 0f6c2b7e-…
```

(`X-Correlation-Id` optional — ไม่ส่งมา ระบบสร้างให้และคืนใน response)

```json
{
  "eventId": "evt_01HZX…",
  "eventType": "job.created",
  "occurredAt": "2026-11-12T01:58:00+07:00",
  "job": {
    "jobId": "c1f0a9e2",
    "jobNo": "BK-2026-001234",
    "doNo": "DO-6911-0042",
    "shNo": "SH-6911-0107",
    "status": "SCHEDULED",
    "version": 3,
    "updatedAt": "2026-11-12T01:58:00+07:00",
    "title": "ติดตั้งระบบ ลูกค้า A",
    "teamRef": "T-07",
    "leaderRef": "EMP-1182",
    "scheduledDate": "2026-11-12",
    "plannedStartAt": "2026-11-12T08:00:00+07:00",
    "plannedEndAt": "2026-11-12T17:00:00+07:00",
    "checkInAt": null,
    "checkOutAt": null,
    "deviceRefs": ["BWC-0031"],
    "site": { "name": "คลังสินค้า บางนา", "address": "…", "lat": 13.66, "lng": 100.63 }
  }
}
```

- `eventType` = `job.created` · `job.updated` · `job.checked-in` · `job.checked-out` · `job.cancelled` — ใช้เป็นข้อมูลเท่านั้น การประมวลผล upsert snapshot ทั้งใบเสมอ (version guard เดิม) · เวลาเป็น ISO 8601 พร้อม offset
- บังคับ: `job.jobId`, `job.status` และ `job.version` หรือ `job.updatedAt` อย่างน้อยหนึ่งตัว · field ที่ไม่รู้จัก **เก็บไว้ใน raw แล้วข้าม** (ไม่ reject — Smart Booking เพิ่ม field ได้)
- `ExternalEventId` = `eventId` ถ้ามี ไม่งั้น `{jobId}:{version ?? updatedAt}`
- `teamRef` / `leaderRef` = ที่มาของทีมและหัวหน้าทีม — inbox processor สร้าง/อัปเดต `Teams` / `TeamMembers` จากค่านี้ (ไม่มีหน้าจัดการทีม — DL53) **[Assumption — Booking ส่งมากับทุกใบ]** · ไม่มี `departmentRef` (ไม่มีแผนก — DL53)

**Auth** (env `BOOKING_INBOUND_AUTH=hmac|api-key`, default `hmac` · วิธีที่ใช้จริงตกลงกับ Booking **[Assumption]**)

| โหมด | Header | ตรวจ |
|---|---|---|
| `hmac` | `X-Booking-Timestamp` (unix seconds) + `X-Booking-Signature: sha256=<hex>` | HMAC-SHA256(secret, `{timestamp}.{rawBody}`) · เวลาคลาดได้ ±300 s · เทียบแบบ constant-time |
| `api-key` | `X-Api-Key` | เทียบแบบ constant-time |

secret อยู่ใน env `BOOKING_INBOUND_SECRETS` (คั่นด้วย comma ใช้งานพร้อมกันได้ 2 ตัว — หมุน secret โดยไม่ดับ) จาก Kubernetes Secret · `BOOKING_INBOUND_ALLOWED_CIDRS` (optional — IP allowlist, ต้องตั้ง `TRUST_PROXY` ให้ถูก) · ไม่ log secret / signature / body เต็ม (CallLogs เก็บ excerpt ที่ redact แล้ว ≤ 4 KB) · เครือข่าย: `/api/integration/booking/*` ต้องเข้าถึงได้จาก Smart Booking ผ่าน ingress → nginx `web` → `api` (เส้นทางเดิม DL29) และเปิด firewall ขาเข้าจาก egress IP ของ Booking

**ลำดับใน `api`**: ตรวจ auth → validate DTO → `INSERT IntegrationInbox (Source='BOOKING', ExternalEventId, EventType, Payload=raw, Channel=1 Push) ON CONFLICT DO NOTHING` → หลัง commit enqueue BullMQ `booking-inbox` → ตอบ · `api` ไม่ map และไม่แตะ `BookingJobs` / `WorkOrders` — inbox processor ใน worker `integration` ทำ (`BookingInboundMapper` → upsert projection + ใบงาน 1:1 ใน transaction เดียว → `matching.rematch`) · enqueue Redis ไม่ได้หลัง insert ⇒ ยังตอบ 202 (retry sweep เก็บแถว `Pending` ที่เก่ากว่า 1 นาที)

**Response**

`202 Accepted` — เก็บ event ใหม่แล้ว

```json
{ "status": "accepted", "externalJobId": "c1f0a9e2", "correlationId": "0f6c2b7e-…" }
```

`200 OK` — `ExternalEventId` นี้เคยเก็บแล้ว (Smart Booking ต้องถือว่าสำเร็จเหมือน 202)

```json
{ "status": "duplicate", "externalJobId": "c1f0a9e2", "correlationId": "0f6c2b7e-…" }
```

`400 Bad Request`

```json
{
  "statusCode": 400,
  "code": "VALIDATION_FAILED",
  "message": "ข้อมูลใบงานไม่ครบ",
  "details": [{ "field": "job.status", "issue": "required" }],
  "correlationId": "0f6c2b7e-…"
}
```

`401 Unauthorized`

```json
{
  "statusCode": 401,
  "code": "INBOUND_AUTH_FAILED",
  "message": "ตรวจสอบลายเซ็นไม่ผ่าน",
  "correlationId": "0f6c2b7e-…"
}
```

| Status | เมื่อ | Smart Booking ควรทำ |
|---|---|---|
| 202 / 200 | เก็บแล้ว / ซ้ำ | จบ |
| 400 `VALIDATION_FAILED` | ขาด `job.jobId`, `job.status` หรือขาดทั้ง `job.version` และ `job.updatedAt` · วันที่ผิดรูปแบบ · **`plannedEndAt` ก่อน `plannedStartAt`** (ตรงกับ `CK_BookingJobs_Window` — ปฏิเสธตั้งแต่รับ ไม่ปล่อยให้ไป `Dead` ทีหลัง) · **JSON พัง / parse ไม่ได้** | แก้ข้อมูลแล้วส่งใหม่ (ไม่ retry อัตโนมัติ) |
| 401 `INBOUND_AUTH_FAILED` | ลายเซ็น / key / timestamp / IP ไม่ผ่าน | ตรวจ secret / นาฬิกา |
| 413 `PAYLOAD_TOO_LARGE` | body > 256 KB (raw parser เฉพาะ route นี้ — ไม่กระทบ route อื่น) | แก้ฝั่งผู้ส่ง |
| 415 `UNSUPPORTED_MEDIA_TYPE` | `Content-Type` ไม่ใช่ `application/json` | แก้ฝั่งผู้ส่ง |
| 429 | เกิน `booking-inbound` 600 req/min (มี `Retry-After`) | retry ตาม `Retry-After` |
| 503 `SERVICE_UNAVAILABLE` | ฐานข้อมูลของเราไม่พร้อม | retry แบบ exponential backoff |

ทุกกรณีข้างบน (รวม 413, 415 และ JSON พัง) ยังเขียน `IntegrationCallLogs` 1 แถวเสมอ (Part 7 §7.4)

**ขอจาก Smart Booking [Assumption]**: retry เมื่อ timeout / non-2xx แบบ exponential backoff อย่างน้อย 24 ชม. · ส่งตามลำดับต่อใบงานเท่าที่ทำได้ (เรายังกันด้วย version / `updatedAt`) · ส่งใบงานซ้ำตามคำขอได้ (manual resend) ถ้ามี · ทดสอบใน dev ด้วย `booking-simulator` (`npm run booking:simulate -- <scenario>`) ที่ POST payload v1 ที่เซ็นแล้วเข้า endpoint จริง

### GET `/api/work-orders/by-booking/c1f0a9e2` — deep link จาก Booking app (Part 7 §7.9)

Booking app ลิงก์มาที่ `https://{host}/work-orders/by-booking/{externalJobId}` · SPA เรียก endpoint นี้แล้ว redirect ไป `/work-orders/:id`

```json
{ "id": "1042" }
```

ต้อง login + data scope ตามปกติ · ไม่พบใบงานหรือนอก scope = 404 · ใช้กับผู้ใช้ web (`SUPER_ADMIN` / `ADMIN` / `OPERATOR` / `VIEWER`) เท่านั้น — `TEAM_LEADER` ไม่มี web UI (เปิดแล้วเห็นหน้า "ใช้งานผ่านแอปมือถือ" — DL47) · ข้อมูลใบงานเข้ามาทาง `POST /integration/booking/jobs` (DL46)

---

## 5.4 Mobile API (หัวหน้าทีม — live กล้องของตัวเอง + รายละเอียดใบงาน)

ผู้ใช้แอป = **หัวหน้าทีมภาคสนาม role `TEAM_LEADER` เท่านั้น** (requirement ฉบับ 2026-11-12 §4 · DL47 แทน DL4 / DL16) · ขอบเขต = **live กล้องของตัวเอง + รายละเอียดใบงานจาก Smart Booking** · ไม่มี playback, GPS (แผนที่ / ประวัติ), monitoring สถานะกล้อง, talk, alert, user management — ทั้งหมดอยู่บน web (requirement §4.3 · GPS history และ talk ยังเป็น Must บน web — DL48) · check-in / check-out ยังทำใน Booking app

- port จาก `docs/MOBILE-API-CONTRACT.md` ของ reference เฉพาะ login/SSO/refresh body-mode, ทะเบียนเครื่อง, push token — **ตัด PIN ฝั่ง server (`/auth/devices/:id/pin`, ธง PIN ใน `UserDevices`), my-jobs (approval/delegation), attachments, sites** · `/mobile/jobs` เขียนใหม่ อ่านอย่างเดียว
- **PIN (DL61)**: แอปมีหน้า "ใส่รหัส PIN" (ตั้งหลัง login ครั้งแรก, 6 หลัก หรือ biometric) — แอปเก็บและตรวจเอง (Keystore / Keychain) เพื่อปลดล็อก refresh token ที่เก็บไว้ · server ไม่เก็บค่า / ธง PIN และไม่มี endpoint · ลืม PIN / ผิดเกินที่แอปกำหนด ⇒ ล้าง token กลับหน้า login · ปลด PIN แล้ว `/auth/refresh` ได้ 401 ⇒ ล้าง token ไปหน้า login ทันที ไม่วนหน้า PIN
- **Login**: Entra SSO (`/auth/azure`) หรือ username/password (`/auth/login`) — ใช้ได้ทั้งสองแบบ: มีบัญชี Entra ⇒ SSO · ไม่มี ⇒ username/password แบบ reference (lockout ตาม Settings `auth.*`, refresh token แบบ body) **[Confirmed — DL49]** · `SUPER_ADMIN` หรือ `ADMIN` (DL51) สร้างบัญชีใน User Management และผูกกับพนักงาน (`TeamMembers.UserId`)
- **Data scope `team`** (DL47): พนักงานของผู้ใช้ = `TeamMembers.UserId = me` · ทีม = ทีมที่พนักงานนั้นเป็นหัวหน้าอยู่ (`TeamMembers.Role = 1 Leader` ที่ active — เปลี่ยนหัวหน้ามีผลทันที DL22) · ใบงานใน scope = `BookingJobs.TeamId = ทีมของฉัน` หรือ `BookingJobs.LeaderUserId = พนักงานของฉัน` · กล้องใน scope = `DeviceAssignments` ที่ active ของทีม + กล้องใน `DeviceRefs` ของใบงานที่ `Planned` / `Open` · นอก scope = 404 · ไม่มีทีม / ไม่ได้เป็นหัวหน้า ⇒ list ว่าง ไม่ใช่ error
- แอปเรียก endpoint เหล่านี้เท่านั้น (permission ตาม §5.7 คอลัมน์ `TEAM_LEADER`):

| Method | Path | Permission | Response หลัก |
|---|---|---|---|
| GET | `/mobile/me` | login (`TEAM_LEADER`) | `{ user, employee, team: { id, name } \| null, cameras: [{ deviceId, deviceCode, name, kind }] }` — หน้าแรก + ปุ่มลัด "กล้องของฉัน" |
| GET | `/mobile/jobs?status=planned\|open\|recent` | `work-orders:read` | ใบงานของทีม (list envelope): `workOrderId, workOrderNo, status, externalJobNo, doNo, shNo, title, plannedStartAt, plannedEndAt, checkInAt, checkOutAt, site{name,address}, cameras[]` · `recent` = `Closed` / `Cancelled` ภายใน 7 วัน |
| GET | `/mobile/jobs/:workOrderId` | `work-orders:read` + `booking:read` | Booking reference เต็ม (ไม่มี `raw`), กล้องที่ผูก, สรุป session (เริ่ม/จบเท่านั้น), ปุ่ม live ผ่าน `availableActions` |
| POST | `/streams/live` `{ deviceCode }` (ตัวเดิม) | `streaming:view-live` | live HLS ของกล้องใน scope `team` · หยุดด้วย `/streams/:token/stop` |
| GET / PATCH / DELETE | `/auth/devices[/:id]` | login | ทะเบียนเครื่อง (`deviceName`, `pushEnabled`) — ไม่มี PIN ฝั่ง server (DL61) |
| POST / GET / DELETE | `/notifications/push-tokens[/:token]` | `notifications:read` | FCM token (เหมือนเดิม) |

`GET /api/mobile/jobs/1042` ตัวอย่าง:

```json
{
  "workOrderId": "1042",
  "workOrderNo": "WO-202611-00042",
  "status": 1,
  "title": "ติดตั้งระบบ ลูกค้า A",
  "booking": {
    "externalJobId": "c1f0a9e2",
    "externalJobNo": "BK-2026-001234",
    "doNo": "DO-6911-0042",
    "shNo": "SH-6911-0107",
    "status": 3,
    "rawStatus": "IN_PROGRESS",
    "scheduledDate": "2026-11-12",
    "plannedStartAt": "2026-11-12T01:00:00.000Z",
    "plannedEndAt": "2026-11-12T10:00:00.000Z",
    "checkInAt": "2026-11-12T01:05:12.000Z",
    "checkOutAt": null,
    "site": { "name": "คลังสินค้า บางนา", "address": "…", "lat": 13.66, "lng": 100.63 },
    "lastSyncedAt": "2026-11-12T01:05:20.000Z"
  },
  "team": { "id": "7", "name": "ทีมติดตั้ง 7" },
  "leader": { "id": "315", "name": "สมชาย ใจดี" },
  "cameras": [
    { "deviceId": "31", "deviceCode": "BWC-0031", "name": "กล้องทีม 7", "kind": 1, "availableActions": ["viewLive"] }
  ],
  "sessions": [
    { "deviceCode": "BWC-0031", "startedAt": "2026-11-12T01:06:40.000Z", "endedAt": null }
  ]
}
```

- `availableActions` อยู่ระดับกล้อง · `viewLive` = กล้องอยู่ใน scope `team` + `Devices.StreamingEnabled` + ผู้ใช้มี `streaming:view-live` · ไม่แสดงสถานะ online/offline ในแอป (monitoring สถานะกล้องอยู่บน web — requirement §4.3) · กล้อง offline ⇒ `/streams/live` ตอบ error ตามปกติและแอปแสดงข้อความ
- **Push (FCM)**: "ใบงานใหม่ของทีม" เมื่อมีใบงานของทีมถูกสร้าง (หลัง commit ของ inbox processor) · deep link `bodycam://jobs/{workOrderId}` → หน้ารายละเอียดใบงาน · **ไม่ push alert เข้ามือถือแล้ว** (ผู้ใช้ web เห็น alert ที่กระดิ่งบน web) · `session:revoked` ⇒ logout
- แอปมือถือพัฒนาโดยทีมเราเอง (DL49) — endpoint ข้างบนเป็นขอบเขตเริ่มต้น ทีมเพิ่ม / ลดฟังก์ชันได้ โดยเพิ่ม endpoint ใต้ `/api/mobile/*` + permission ของ `TEAM_LEADER` ผ่าน data migration · ทุก endpoint ใหม่ยังต้องมี `@RequirePermission` + `@Audit` + scope `team`

---

## 5.5 WebSocket (Socket.IO namespace `/realtime`)

- Auth: `handshake.auth.token` = access token (ตรวจใน `server.use` middleware — port) · หมดอายุ ⇒ client reconnect ด้วย token ใหม่
- Rooms (ตัด company · ไม่มีแผนก — DL53): `org` (ทุกคนที่ login) · `user:{id}` · `tracking` (ผู้ใช้ web ที่มี `tracking:view`) · `alerts` (ผู้ใช้ web ที่มี `alerts:view`) · **`team:{id}`** (DL47 — `TEAM_LEADER` ของทีมนั้น join · คำนวณทีมตอน connect) · ไม่มี room `dept:*`
  - สิทธิ์ของ `tracking` / `alerts` อ่านจาก grants ของ role ใน DB ตอน handshake (ไม่ใช่จาก token) · role `SUPER_ADMIN` join ทั้งสอง room เสมอ (bypass) · `server/src/modules/realtime/realtime-rooms.ts`
- `TEAM_LEADER` join เฉพาะ `org`, `user:{id}`, `team:{id}` — ไม่ join `tracking` / `alerts` จึงไม่ได้ `gps:batch` / `session:*` / `alert:new` (DL47)
- Worker emit ผ่าน `@socket.io/redis-emitter` (key `socket.io`, namespace `/realtime` ต้องตรงกันทั้งสองฝั่ง — กับดักเดิม)
- **emit หลัง commit เท่านั้น**

| Event | Room | Payload | ใช้ที่ |
|---|---|---|---|
| `gps:batch` ✱ | `tracking` | `{ points: [{ deviceId, lat, lng, speedKph, heading, recordedAt, isValidFix: true }] }` — เฉพาะจุด valid · ส่งหลังเขียน `GpsLocations` + `DeviceState` เสร็จ | แผนที่ (throttle flush 1s ที่ client) |
| `session:opened` | `tracking` | `{ sessionId, deviceId, teamId, workOrderId, startedAt }` · **ส่งจริงแล้ว (DL89)** หลัง commit ของ `SessionSweep` · id เป็น string · เวลาเป็น ISO · `teamId` / `workOrderId` เป็น null จนกว่า P3b จะมี matching | dashboard, แผนที่ (halo), หน้า ใบงาน |
| `session:closed` | `tracking` | `{ sessionId, deviceId, workOrderId, endedAt, endReason }` · **ส่งจริงแล้ว (DL89)** · `workOrderId` เป็น null จนกว่า P3b · segment ว่างที่ถูกลบทิ้ง (discard) ก็ยังส่ง โดย `endedAt` = `StartedAt` ของมัน | |
| `workorder:changed` | `tracking` + `team:{teamId}` ของใบงาน (DL47) | `{ workOrderId, status, needsReview, rowVersion, change: 'created'\|'statusChanged'\|'sessionAttached'\|... }` | หน้า ใบงาน / วิดีโอย้อนหลัง / รายละเอียด (invalidate query) · แอปหัวหน้าทีม (งานของฉัน / รายละเอียดใบงาน) |
| `workorder:camera-status-changed` | `work-orders` (`work-orders:read`) | ไม่มี payload · worker ตรวจสถานะจาก DSS device list ผ่าน cache ทุก 15 วินาที | รายการและรายละเอียดใบงานอ่านสถานะกล้องใหม่ |
| `tracking:camera-status-changed` | `tracking` (`tracking:view`) | ไม่มี payload · ใช้ผลจากรอบตรวจ DSS เดียวกับหน้าใบงาน | แผนที่ติดตามและแผนที่ในหน้าต่างดูสดอ่าน `GET /tracking/positions` ใหม่ |
| `alert:new` ✱ | ตามกลุ่มผู้รับของชนิด (§5.6): Admin ⇒ `user:{id}` ของ `SUPER_ADMIN` ที่ active ทุกคน · Operator ⇒ room `alerts` (DL101) | `{ alertId, alertType, severity, title, message, workOrderId?, deviceId? }` · ตอนนี้มีแค่ alert 13 (Admin) | toast (ปุ่ม "ดู" ไปแท็บ ใหม่) + ระฆัง + หน้า แจ้งเตือน (invalidate) |
| `alert:changed` | ห้องเดียวกับ `alert:new` ของชนิดนั้น | `{ alertId, alertType, status }` (`status` 2 / 3) · ส่งหลังรับทราบ / ปิดเรื่อง และเมื่อระบบปิดเอง (DL101) | ระฆัง + หน้า แจ้งเตือน (invalidate debounce 500 ms) |
| `stream:status` ✱ | `user:{id}` | `{ sessionToken, status, endReason }` | player |
| `integration:status` | `org` (ทุกคน — payload ไม่มีข้อมูลอ่อนไหว) | `{ source: 'BOOKING', isStale, lastReceivedAt }` (DL46) · ไม่มีหน้ารายละเอียด integration (DL53) — ปัญหาการเชื่อมต่อแจ้ง `SUPER_ADMIN` ด้วย alert (§5.6) | banner "Booking data stale" ทุกหน้าที่แสดงข้อมูล Booking |
| `session:revoked` ✱ | `user:{id}` | `{ scope: 'account' \| 'device', reason }` | logout ทันที |

Client: queue + flush, REST snapshot เมื่อ reconnect (pattern `useLivePositions` / `liveMerge` ของ reference) · `workorder:changed` → `queryClient.invalidateQueries(['work-orders'])` (debounce 800ms)

`workorder:changed` ส่งเข้า room `tracking` เพราะไม่มี room รวมของผู้ใช้ web แล้ว (`org` มี `TEAM_LEADER` ด้วย) — ผู้ใช้ web ทุก role ได้ `tracking:view` ตามค่าเริ่มต้น (§5.7) · role ที่ไม่มี `tracking:view` ได้ข้อมูลใหม่เมื่อ refetch

หน้าใบงานและแผนที่ติดตามดึงสถานะกล้องใหม่เมื่อ Socket.IO เชื่อมต่อกลับมา และตรวจซ้ำทุก 60 วินาทีขณะหน้าเปิดอยู่เพื่อรองรับเหตุการณ์ที่ตกหล่น

---

## 5.6 Alert Types

ตั้งเลขใหม่ (ฐานข้อมูลใหม่ ไม่ต้องสืบทอดเลขที่ retired ของ reference) · เลขเป็น enum append-only — เลขที่เลิกใช้เป็น "สงวน" ห้ามใช้ซ้ำและห้ามเลื่อนเลข

| # | Code | Severity | ผู้รับ | เงื่อนไข |
|---|---|---|---|---|
| 1 | *(สงวน — เลิกใช้ DL33)* | | | เดิม `CAMERA_ACTIVE_UNLINKED` (ใบงานไม่ผูก Booking) |
| 2 | *(สงวน — เลิกใช้ DL33)* | | | เดิม `BOOKING_MATCH_SUGGESTED` (LinkStatus) |
| 3 | *(สงวน — เลิกใช้ DL33)* | | | เดิม `BOOKING_MATCH_AMBIGUOUS` (LinkStatus) |
| 4 | `CAMERA_ACTIVE_NO_TEAM` | Warning | Admin + Operator | กล้องเปิดใช้แต่ Booking ยังไม่ผูกกล้องนี้กับทีม/งาน (session `NoTeam` — ไม่สร้างใบงาน รอ Booking) |
| 5 | *(สงวน — เลิกใช้ DL58)* | | | เดิม `DEVICE_OFFLINE_DURING_JOB` (กล้อง offline ระหว่างใบงาน — หัวหน้าทีมอาจปิดกล้องประหยัดแบต) |
| 6 | *(สงวน — เลิกใช้ DL58)* | | | เดิม `WORK_ORDER_AUTO_CLOSED` (ปิดด้วย SafetyTimeout — ยังปิดเหมือนเดิม แค่ไม่มี alert) |
| 7 | *(สงวน — เลิกใช้ DL58)* | | | เดิม `WORK_ORDER_CANCELLED_WITH_EVIDENCE` (Booking ยกเลิกแต่มี recording — เหลือ badge `NeedsReview`) |
| 8 | *(สงวน — เลิกใช้ DL58)* | | | เดิม `BOOKING_JOB_CHANGED_AFTER_CLOSE` (เหลือ badge `NeedsReview`) |
| 9 | `RECORDING_OUTSIDE_WORK` | Warning | Operator | session ที่ไม่มี WO (`AwaitingMatch` / `NoTeam`) มี recording ≥ 30 นาที (DL58) |
| 10 | `BOOKING_SYNC_STALE` | Warning / Critical | Admin | inbox backlog: แถว `IntegrationInbox` ที่ยัง `Pending` / `Failed` ที่เก่าที่สุดเก่ากว่า `booking.stale-after-minutes` (15) / > 60 นาที (ความหมายใหม่ — DL46 · code เดิม) |
| 11 | `INTEGRATION_DEAD_LETTER` | Warning | Admin | inbox `Dead` · การแจ้งเตือนมีปุ่ม "ประมวลผลใหม่" (`POST /integration/inbox/:id/retry`) · ประมวลผลผ่านแล้ว resolve เอง (DL54) |
| 12 | `BOOKING_MAPPING_ISSUES` | Info | Admin | รายวัน — สรุป ref ที่ map ไม่ได้ (leader / กล้อง / สถานะ) ใน `Data` ของ alert (ไม่มีหน้า integration — DL53) |
| 13 | `DEVICE_VENDOR_MISSING` | Warning | Admin | job `DeviceSync` (worker — DL53) ไม่พบเครื่องใน DSS device list ที่ครบทั้งรายการ (`VendorMissingSince`) · `DedupeKey` `13:device:{deviceId}` · กล้องกลับมาใน list ⇒ resolve เอง (`Status` 3) · เขียนได้ตั้งแต่ P1 (DL66) |
| 14 | *(สงวน — เลิกใช้ DL58)* | | | เดิม `WORK_ORDER_NO_CHECKOUT` (ไม่มี check-out เกิน 36 ชม. — เหลือ badge `NeedsReview` NoCheckout) |
| 15 | *(สงวน — เลิกใช้ DL33)* | | | เดิม `WORK_ORDER_AUTO_VOIDED` (auto-void ใบที่ไม่มี recording) |
| 16 | *(สงวน — เลิกใช้ DL33)* | | | เดิม `REVIEW_QUEUE_OVERDUE` (SLA คิวตรวจสอบ) |
| 17 | `BOOKING_INBOUND_SILENT` | Warning | Admin | ไม่ได้รับ POST จาก Smart Booking (ที่ผ่าน auth) นาน `booking.inbound-silence-alert-hours` (24 ชม. · 0 = ปิด) — อาจเป็นปัญหาฝั่งผู้ส่งที่เรามองไม่เห็น (DL46) |

ผู้รับ **Operator** = ผู้ใช้ web ที่มี `alerts:view` (room `alerts` — ทุก role web เห็นทั้งบริษัท ไม่มีแผนก DL53) · ผู้รับ **Admin** = role `SUPER_ADMIN` เท่านั้น (`user:{id}`) — `ADMIN` ไม่ได้รับ alert ระบบ / การเชื่อมต่อ (DL51) · ไม่มีหน้า integration แล้ว alert 10 / 11 / 12 / 17 จึงเป็นช่องทางเดียวที่ `SUPER_ADMIN` รู้ปัญหาการเชื่อมต่อ Booking (DL53)

alert ส่งให้ผู้ใช้ web เท่านั้น (กระดิ่ง + toast) — ไม่ push เข้าแอปหัวหน้าทีม (DL47)

ทุก alert มี `DedupeKey` รูปแบบ `{alertType}:{ชนิด}:{id}` (เช่น `13:device:57`) กันซ้ำขณะยัง New/Acknowledged · ไม่มีการ "re-nag"

**ปิดเรื่องด้วยมือ = จบเหตุการณ์นั้น (DL101)**: ผู้ใช้กด "ปิดเรื่อง" (มี dialog ยืนยัน) แล้ว ระบบจะไม่ยก alert ซ้ำตราบที่ต้นเหตุเดิมยังอยู่ — ยก alert ใหม่เฉพาะเมื่อต้นเหตุหายไปแล้วเกิดขึ้นใหม่ (เช่น alert 13 ยกเมื่อไม่มีแถวของกล้องนั้นที่ `OccurredAt` ≥ `VendorMissingSince` ไม่ว่าสถานะใด · กล้องกลับมา ⇒ ระบบปิดเอง (`resolvedBySystem`) · หายอีกรอบ = `VendorMissingSince` ใหม่ ⇒ alert ใหม่) · ตัวเขียน alert ทุกชนิดที่จะเพิ่มใน P3b (4, 9, 10, 11, 12, 17) ต้องทำตามกติกานี้ · กลุ่มผู้รับของแต่ละชนิดอยู่ใน `ALERT_AUDIENCE` (`server/src/modules/alerts/alert-types.ts`) — ใช้ทั้งการส่ง event และการกรองหน้า แจ้งเตือน

---

## 5.7 Permission Catalog

Catalog มี **24 permission** (DL53) · ทุก role web ใช้ scope `all`

| Permission | SUPER_ADMIN | ADMIN (DL51) | OPERATOR | VIEWER | TEAM_LEADER (scope `team` · มือถือ) | ใช้ที่ (เมนู / หน้า) |
|---|:-:|:-:|:-:|:-:|:-:|---|
| `dashboard:view` | ✓ | ✓ | ✓ | ✓ | | แดชบอร์ด |
| `tracking:view` | ✓ | ✓ | ✓ | ✓ | | แผนที่ติดตาม · room `tracking` |
| `tracking:history` | ✓ | ✓ | ✓ | ✓ | | ประวัติเส้นทาง |
| `work-orders:read` | ✓ | ✓ | ✓ | ✓ | ✓ | ใบงาน · รายละเอียดใบงาน · วิดีโอย้อนหลัง · `/mobile/jobs` |
| `work-orders:edit-note` | ✓ | ✓ | ✓ | | | หมายเหตุใบงาน |
| `booking:read` | ✓ | ✓ | ✓ | ✓ | ✓ | panel Booking ของใบงาน · `/mobile/jobs/:id` |
| `booking:refresh` | ✓ | ✓ | ✓ | | | ปุ่ม refresh (เฉพาะมี read API) |
| `devices:read` | ✓ | ✓ | ✓ | ✓ | ✓ | `GET /devices` (ภาพสดหลายจอ, ประวัติเส้นทาง, มือถือ) |
| `org:read` | ✓ | ✓ | ✓ | ✓ | | พนักงาน |
| `org:manage` | ✓ | ✓ | | | | แก้ไขพนักงาน |
| `users:read` | ✓ | ✓ | | | | ผู้ใช้ระบบ (+ matrix สิทธิ์แบบอ่านอย่างเดียว) |
| `users:manage` | ✓ | ✓ (ไม่เห็นบัญชี `SUPER_ADMIN` — DL55) | | | | จัดการผู้ใช้ · ผู้ใช้จาก Entra |
| `roles:manage` | ✓ | ✕ | | | | แก้ matrix สิทธิ์ · `/streams/role-access` |
| `streaming:view-live` | ✓ | ✓ | ✓ | | ✓ | ปุ่ม ดูสด · `/streams/live` · live ในแอป (`/streams/sessions` กับ `/streams/:token/stop` เป็น `@LoginOnly` — DL87) |
| `streaming:live-wall` | ✓ | ✓ | ✓ | | | เมนู / หน้า ภาพสดหลายจอ (ฝั่ง client เท่านั้น — API ไม่ตรวจ) |
| `streaming:talk` | ✓ | ✓ | ✓ | | | talk ในภาพสดหลายจอ และทุก dialog ดูสดบน web (DL62) |
| `playback:view` | ✓ | ✓ | ✓ | | | ปุ่ม ดูย้อนหลัง ของใบงาน · วิดีโอย้อนหลัง (รายกล้อง) · `/streams/recordings` · `/streams/playback` (DL87) |
| `evidence:export` | ✓ | ✓ | ✓ | | | สร้างไฟล์ MP4 |
| `evidence:download` | ✓ | ✓ | ✓ | | | ดาวน์โหลด MP4 |
| `notifications:read` | ✓ | ✓ | ✓ | ✓ | ✓ | แจ้งเตือน · push token |
| `alerts:view` | ✓ | ✓ | ✓ | ✓ | | แจ้งเตือน · room `alerts` |
| `alerts:manage` | ✓ | ✓ | ✓ | | | รับทราบ / ปิด alert |
| `audit:view` | ✓ | ✕ | | | | ประวัติการใช้งาน |
| `settings:manage` | ✓ | ✕ | | | | ตั้งค่าระบบ |

- ✕ = **permission สงวนของ `SUPER_ADMIN`** (DL51 · เหลือ 3 ตัวตาม DL53): `audit:view`, `settings:manage`, `roles:manage`
- **ตัดตาม DL53** (ยังไม่มีโค้ด — ไม่ต้องสงวน code): `sessions:read`, `teams:read`, `teams:manage`, `devices:manage`, `devices:sync`, `integration:view`, `integration:manage`
- **ไม่มี permission ปิด/reopen ใบงาน** — สถานะใบงานตาม check-in/check-out ของ Booking **[Confirmed — Q1, Q2, Q9]**
- **ไม่มี permission link / void ใบงาน หรือ classify session** — ใบงานมาจาก Booking เท่านั้น และ session ผูกกับใบงานโดย matching อัตโนมัติ (DL33) · OPERATOR = monitor (แผนที่, ภาพสดหลายจอ, dialog ดูสด + talk — DL62), ดูย้อนหลัง/export หลักฐาน, รับทราบ alert · ไม่มีงานจัดการทีม (ทีมมาจาก Booking — DL53)
- **role `TEAM_LEADER` (DL47)** — หัวหน้าทีมภาคสนาม ใช้ **แอปมือถือเท่านั้น** (live กล้องของตัวเอง + รายละเอียดใบงาน — §5.4) · ทุก permission ประเมินด้วย data scope **`team`** · **ไม่มี web UI** — login web แล้วเห็นหน้า "ใช้งานผ่านแอปมือถือ" (ไม่มีเมนู) · check-in/check-out ยังทำใน Booking app · role ใส่ผ่าน data migration · บัญชีต้องผูกพนักงาน (`TeamMembers.UserId` — ตรวจใน service)
- ชื่อ role ไม่เปลี่ยน (DL48): "แอดมินฝ่ายความปลอดภัย" ใน requirement = `ADMIN` (DL55 — `SUPER_ADMIN` เป็นบัญชี super admin ของฝั่ง dev ไม่ใช่บทบาทของลูกค้า) · "ผู้จัดการแผนก/ฝ่าย" = `OPERATOR` (scope `all` — ไม่มีแผนก DL53) · `VIEWER` คงไว้
- **role `ADMIN` (DL51)** — ผู้ดูแลบริษัท (web, scope `all`) = ชุดของ `OPERATOR` + `org:manage` + `users:read` / `users:manage` · **ไม่ bypass** permission · ต่างจาก `SUPER_ADMIN` แค่ audit, settings, แก้ matrix สิทธิ์ และบัญชี `SUPER_ADMIN` (DL53) · ✕ = **permission สงวนของ `SUPER_ADMIN`** (`audit:view`, `settings:manage`, `roles:manage`) — ให้ role ที่ไม่ใช่ `SUPER_ADMIN` ไม่ได้ (`PUT /roles/:id/permissions` ⇒ 400 `PERMISSION_RESERVED_FOR_SUPER_ADMIN` · matrix ล็อกช่องตาม `reservedPermissions` จาก `GET /roles`) · จัดการบัญชีทุก role ยกเว้น `SUPER_ADMIN` — บัญชี `SUPER_ADMIN` ถูกซ่อน (⇒ 404) และกำหนด role `SUPER_ADMIN` ไม่ได้ (⇒ 403 `SUPER_ADMIN_ACCOUNT_PROTECTED` · §5.2 · DL55) · ดู matrix ได้อย่างเดียวผ่าน `users:read`
- `POST /integration/booking/jobs` **ไม่ใช้ permission ของผู้ใช้** — ตรวจด้วย `BookingInboundAuthGuard` (HMAC / api-key ของ Smart Booking) แทน (DL46)
- การผูกกล้องกับทีม/งาน (รวมกล้องสำรอง) **มาจาก Booking เท่านั้น** (`DeviceRefs` ในใบงานที่ Smart Booking POST มา) **[Confirmed — Q4, Q20]** — ไม่มี permission ผูกกล้องในระบบนี้
- `audit:view` = `SUPER_ADMIN` เท่านั้น **[Confirmed — Q19 · ยืนยันอีกครั้งโดย DL51: `ADMIN` ดู log ไม่ได้]**
- SUPER_ADMIN bypass permission/scope (กติกาเดิม) แต่ยังผ่าน audit · role อื่นทุกตัว (รวม `ADMIN`) ใช้ permission ตามตาราง
- Permission/role ใหม่ใส่ผ่าน **data migration** เท่านั้น (ไม่พึ่ง seed)
- Toggle สิทธิ์สตรีมต่อ role ผ่าน `/streams/role-access` (port `RoleStreamAccessPanel`)
