# ทดสอบแอปกับ backend บนเครื่อง dev

ขั้นตอนนี้ใช้ทำตัวอย่าง JSON ใน [mobile-api.md](mobile-api.md) (บนเครื่อง dev วันที่ 2026-12-02) · ทำซ้ำได้ทุกเมื่อ

## 1. เปิด backend

ตั้งเครื่องตาม [runbook local-dev](../runbooks/local-dev.md) ข้อ 1–6 (PostgreSQL, Redis, `server/.env`, `npm run db:migrate`, `npm run db:seed`) แล้วเปิด 2 terminal ใน `server/`:

```powershell
npm run start:api:dev
```

```powershell
npm run start:worker:dev
```

- worker ต้องมี role `integration` (`WORKER_ROLES` ไม่ตั้ง = ทุก role) — ตัวนี้ประมวลผลใบงานจำลองและส่ง push
- ตรวจว่าขึ้นแล้ว: `http://localhost:3000/api/health` ตอบ `{ "status": "ok" }`
- หน้าเว็บ (`client`) ไม่ต้องเปิดสำหรับทดสอบแอป

## 2. ให้แอปต่อถึงเครื่อง dev

| แอปรันบน | Base URL |
|---|---|
| Android emulator | `http://10.0.2.2:3000/api` |
| iOS simulator | `http://localhost:3000/api` |
| มือถือจริง (Wi-Fi วงเดียวกับเครื่อง dev) | `http://<IP เครื่อง dev>:3000/api` · Windows: เปิด inbound port 3000 ใน Windows Defender Firewall |

- เครื่อง dev เป็น `http` ⇒ build สำหรับ dev ต้องอนุญาต cleartext (Android `network_security_config` เฉพาะ host นี้ · iOS ATS exception) — build production ใช้ `https` เท่านั้น
- Socket.IO ต่อที่ host เดียวกัน (`http://10.0.2.2:3000/realtime` ฯลฯ)

## 3. บัญชีทดสอบ

`npm run db:seed` สร้าง `teamleader1` (หัวหน้าทีม · รหัสพนักงาน `BK-EMP-0002`) · รหัสผ่าน = `SEED_DEMO_PASSWORD` ใน `server/.env` (ไม่ตั้ง = ค่าเริ่มต้นใน runbook local-dev ข้อ 7)

- ใส่รหัสผิด 3 ครั้งบัญชีถูกล็อก 15 นาที · ปลดเร็ว: `npm run db:seed` อีกครั้ง (รีเซ็ตบัญชีทดสอบทั้งหมด)
- บัญชีอื่นใน seed (`operator1`, `viewer1`, …) login จากแอปจะได้ 403 `MOBILE_ROLE_NOT_ALLOWED` — ใช้ทดสอบหน้านั้นได้
- Entra SSO บนเครื่อง dev ยังใช้ไม่ได้จนกว่าจะเพิ่ม redirect URI ของแอปใน app registration (mobile-api.md ข้อ 2.4) · ทดสอบด้วยรหัสผ่านไปก่อน

## 4. สร้างใบงานจำลอง

Smart Booking ยังไม่ส่งข้อมูลจริง · ตัวจำลองยิงใบงานเข้า api แบบเดียวกับ Booking (ค่าเริ่มต้น: กล้อง `1000027`, ทีม `TEAM-DEMO`, หัวหน้าทีม `BK-EMP-0002` = `teamleader1`) · รันใน `server/`:

```powershell
npm run booking:simulate -- demo
```

ได้ 3 ใบ: รอเริ่มงาน · กำลังดำเนินการ (check-in แล้ว ⇒ `teamleader1` เป็นหัวหน้า `TEAM-DEMO`) · ปิดแล้ว (เมื่อวาน — อยู่ใน `?status=recent`)

ใบงานใหม่ 1 ใบ (ได้แจ้งเตือน + push):

```powershell
npm run booking:simulate -- new
```

เปลี่ยนสถานะใบงานเดิม (`<jobId>` = `externalJobId` ที่ตัวจำลองพิมพ์ออกมา):

```powershell
npm run booking:simulate -- checkin --job <jobId>
```

```powershell
npm run booking:simulate -- checkout --job <jobId>
```

```powershell
npm run booking:simulate -- cancel --job <jobId>
```

ทุกครั้งที่ใบงานเปลี่ยน แอปที่ต่อ realtime อยู่จะได้ `workorder:changed`

## 5. Push

1. login จากแอป แล้วลงทะเบียน FCM token (`POST /notifications/push-tokens`)
2. `npm run booking:simulate -- new`
3. ผล:
   - กล่องข้อความ: `GET /notifications` มีรายการใหม่ "ใบงานใหม่ของทีม" · แอปที่เปิดอยู่ได้ `notification:new`
   - `PUSH_PROVIDER_DRIVER=mock` (ค่าเริ่มต้น dev): ไม่ส่งถึงเครื่องจริง · log ของ worker ขึ้น `Mock push to 1 token(s): ใบงานใหม่ของทีม`
   - `PUSH_PROVIDER_DRIVER=fcm`: ส่งถึงเครื่องจริง · ตั้งใน `server/.env` แล้ว restart worker:
     - `FCM_SERVICE_ACCOUNT_FILE=<path ของ service_account.json ของ Firebase project เดียวกับ google-services.json / GoogleService-Info.plist ของแอป>`
     - ไฟล์ service account เป็นความลับ ห้าม commit / ส่งทางแชต
4. ไม่ได้ push ให้เช็ค: ลงทะเบียน token หลัง login แล้วหรือยัง · `pushEnabled` ของเครื่อง (`GET /auth/devices`) · logout ไปแล้วหรือเปล่า (logout ลบ token ของเครื่อง)

## 6. ภาพสด

ภาพสดต้องใช้ระบบกล้องจริง: `DSS_DRIVER=dss` + ต่อ VPN ของ PSD (runbook local-dev ข้อ 9) และกล้อง `1000027` ต้องเปิดอยู่
- ไม่ได้ต่อ / กล้องปิด ⇒ `POST /streams/live` ได้ 502 `STREAM_START_FAILED` (ใช้ทดสอบหน้า error ได้)
- กล้องที่ไม่อยู่ในใบงานของทีม ⇒ 404 `DEVICE_NOT_FOUND`

## 7. Swagger

- `http://localhost:3000/api/docs` · แท็ก `auth`, `mobile`, `streams`, `notifications`
- เปิด `POST /api/auth/login` → Try it out → ใส่ `username`, `password` และ `device` (`installationId` เป็น UUID อะไรก็ได้, `platform` 1) → Execute → copy `accessToken`
- กด Authorize ด้านบน ใส่ `accessToken` (ไม่ต้องพิมพ์คำว่า Bearer) แล้วลอง endpoint อื่นได้
- refresh / logout ใส่ refresh token ที่ช่อง header `x-refresh-token`
- schema JSON ทั้งหมด: `http://localhost:3000/api/docs-json` (ใช้ generate client ได้)

## 8. ลองด้วย PowerShell

```powershell
$base = 'http://localhost:3000/api'
$device = @{ installationId = [guid]::NewGuid().ToString(); platform = 1; deviceName = 'PowerShell' }
$login = Invoke-RestMethod "$base/auth/login" -Method Post -ContentType 'application/json' -Body (@{ username = 'teamleader1'; password = $env:SEED_DEMO_PASSWORD; device = $device } | ConvertTo-Json)
$auth = @{ Authorization = "Bearer $($login.accessToken)" }
Invoke-RestMethod "$base/mobile/me" -Headers $auth | ConvertTo-Json -Depth 6
Invoke-RestMethod "$base/mobile/jobs" -Headers $auth | ConvertTo-Json -Depth 6
Invoke-RestMethod "$base/notifications" -Headers $auth | ConvertTo-Json -Depth 6
Invoke-RestMethod "$base/auth/logout" -Method Post -Headers @{ 'x-refresh-token' = $login.refreshToken }
```

(ตั้ง `$env:SEED_DEMO_PASSWORD` ใน terminal ก่อน ด้วยค่าเดียวกับใน `server/.env`)

## 9. ปัญหาที่เจอบ่อย

| อาการ | สาเหตุ / แก้ |
|---|---|
| login ได้ 400 `property device should not exist` | api ยังเป็น build เก่าก่อนมีแอปมือถือ ⇒ หยุดแล้วเปิด `npm run start:api:dev` ใหม่ |
| api ไม่ start: migration ค้าง | `npm run db:migrate` |
| `/mobile/me` ได้ `team: null` | ยังไม่มีใบงานของทีมที่ check-in ⇒ `booking:simulate -- demo` หรือ `checkin --job` |
| `/mobile/jobs` ว่าง | บัญชีไม่มีรหัสพนักงาน หรือรหัสไม่ตรง `--leader` ⇒ ผู้ดูแลแก้ที่หน้า ผู้ใช้ระบบ (`teamleader1` = `BK-EMP-0002`) |
| ใบงานใหม่ไม่มาที่แอป | worker ไม่ได้เปิด หรือไม่มี role `integration` |
| 403 `FORBIDDEN` | เรียก endpoint ของเว็บ ⇒ ดูรายการที่เรียกได้ใน mobile-api.md ข้อ 10 |
