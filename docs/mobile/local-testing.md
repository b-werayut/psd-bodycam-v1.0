# ทดสอบแอปกับ backend บนเครื่อง dev

ตัวอย่าง JSON ใน [mobile-api.md](mobile-api.md) ได้มาจากขั้นตอนนี้บนเครื่อง dev เมื่อวันที่ 2026-12-02 ทำซ้ำได้ทุกเมื่อ

## 1. เปิด backend

ตั้งเครื่องตาม [runbook local-dev](../runbooks/local-dev.md) ข้อ 1 ถึง 6 ได้แก่ PostgreSQL, Redis, `server/.env`, `npm run db:migrate` และ `npm run db:seed` แล้วเปิด 2 terminal ใน `server/`:

```powershell
npm run start:api:dev
```

```powershell
npm run start:worker:dev
```

- worker ต้องมี role `integration` ซึ่งเป็นตัวประมวลผลใบงานจำลองและส่ง push ถ้าไม่ตั้ง `WORKER_ROLES` worker จะรันทุก role อยู่แล้ว
- ตรวจว่า api ขึ้นแล้วโดยเปิด `http://localhost:3000/api/health` ต้องได้ `{ "status": "ok" }`
- ไม่ต้องเปิดหน้าเว็บ (`client`) ตอนทดสอบแอป

## 2. ให้แอปต่อถึงเครื่อง dev

| แอปรันบน | Base URL |
|---|---|
| Android emulator | `http://10.0.2.2:3000/api` |
| iOS simulator | `http://localhost:3000/api` |
| มือถือจริงที่ต่อ Wi-Fi วงเดียวกับเครื่อง dev | `http://<IP เครื่อง dev>:3000/api` บน Windows ต้องเปิด inbound port 3000 ใน Windows Defender Firewall |

- เครื่อง dev ใช้ `http` build สำหรับ dev จึงต้องอนุญาต cleartext เฉพาะ host นี้ บน Android ใช้ `network_security_config` และบน iOS ใช้ ATS exception ส่วน build production ใช้ `https` เท่านั้น
- Socket.IO ต่อที่ host เดียวกัน เช่น `http://10.0.2.2:3000/realtime`

## 3. บัญชีทดสอบ

`npm run db:seed` สร้างบัญชี `teamleader1` เป็นหัวหน้าทีม รหัสพนักงาน `BK-EMP-0002` รหัสผ่านคือค่า `SEED_DEMO_PASSWORD` ใน `server/.env` ถ้าไม่ได้ตั้งค่านี้ ให้ใช้ค่าเริ่มต้นใน runbook local-dev ข้อ 7

- ใส่รหัสผิด 3 ครั้ง บัญชีจะถูกล็อก 15 นาที ถ้าต้องการปลดเร็ว ให้รัน `npm run db:seed` อีกครั้ง คำสั่งนี้รีเซ็ตบัญชีทดสอบทั้งหมด
- บัญชีอื่นใน seed เช่น `operator1` และ `viewer1` login จากแอปแล้วจะได้ 403 `MOBILE_ROLE_NOT_ALLOWED` ใช้ทดสอบหน้าจอของกรณีนี้ได้
- Entra SSO บนเครื่อง dev ยังใช้ไม่ได้จนกว่าจะเพิ่ม redirect URI ของแอปใน app registration (mobile-api.md ข้อ 2.4) ระหว่างนี้ให้ทดสอบด้วยรหัสผ่าน

## 4. สร้างใบงานจำลอง

Smart Booking ยังไม่ส่งข้อมูลจริง ตัวจำลองยิงใบงานเข้า api แบบเดียวกับที่ Booking จะส่ง ค่าเริ่มต้นคือกล้อง `1000027` ทีม `TEAM-DEMO` และหัวหน้าทีม `BK-EMP-0002` ซึ่งคือ `teamleader1` รันใน `server/`:

```powershell
npm run booking:simulate -- demo
```

คำสั่งนี้สร้างใบงาน 3 ใบ ใบแรกรอเริ่มงาน ใบที่สองกำลังดำเนินการและ check-in แล้ว ทำให้ `teamleader1` เป็นหัวหน้า `TEAM-DEMO` ใบที่สามปิดไปเมื่อวานและอยู่ใน `?status=recent`

สร้างใบงานใหม่ 1 ใบ ซึ่งจะได้แจ้งเตือนและ push ด้วย:

```powershell
npm run booking:simulate -- new
```

เปลี่ยนสถานะใบงานเดิม โดย `<jobId>` คือ `externalJobId` ที่ตัวจำลองพิมพ์ออกมา:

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

1. login จากแอป แล้วลงทะเบียน FCM token ด้วย `POST /notifications/push-tokens`
2. รัน `npm run booking:simulate -- new`
3. ตรวจผล:
   - `GET /notifications` มีรายการใหม่ "ใบงานใหม่ของทีม" ในกล่องข้อความ และแอปที่เปิดอยู่ได้ `notification:new`
   - ถ้า `PUSH_PROVIDER_DRIVER=mock` ซึ่งเป็นค่าเริ่มต้นของ dev push จะไม่ไปถึงเครื่องจริง แต่ log ของ worker จะขึ้น `Mock push to 1 token(s): ใบงานใหม่ของทีม`
   - ถ้า `PUSH_PROVIDER_DRIVER=fcm` push จะไปถึงเครื่องจริง ตั้งค่าต่อไปนี้ใน `server/.env` แล้ว restart worker:
     - `FCM_SERVICE_ACCOUNT_FILE=<path ของ service_account.json ของ Firebase project เดียวกับ google-services.json / GoogleService-Info.plist ของแอป>`
     - ไฟล์ service account เป็นความลับ ห้าม commit และห้ามส่งทางแชต
4. ถ้าไม่ได้ push ให้ตรวจว่าแอปลงทะเบียน token หลัง login แล้วหรือยัง ตรวจ `pushEnabled` ของเครื่องจาก `GET /auth/devices` และตรวจว่าเครื่องนั้น logout ไปแล้วหรือไม่ เพราะ logout จะลบ token ของเครื่อง

## 6. ภาพสด

ภาพสดต้องใช้ระบบกล้องจริง ตั้ง `DSS_DRIVER=dss` และต่อ VPN ของ PSD ตาม runbook local-dev ข้อ 9 และกล้อง `1000027` ต้องเปิดอยู่
- ถ้าไม่ได้ต่อ VPN หรือกล้องปิดอยู่ `POST /streams/live` จะได้ 502 `STREAM_START_FAILED` ใช้ทดสอบหน้า error ได้
- กล้องที่ไม่อยู่ในใบงานของทีมจะได้ 404 `DEVICE_NOT_FOUND`

## 7. Swagger

- เปิด `http://localhost:3000/api/docs` แอปใช้แท็ก `auth`, `mobile`, `streams` และ `notifications`
- เปิด `POST /api/auth/login` กด Try it out แล้วใส่ `username`, `password` และ `device` โดย `installationId` เป็น UUID อะไรก็ได้และ `platform` เป็น 1 กด Execute แล้ว copy `accessToken`
- กด Authorize ด้านบน ใส่ `accessToken` โดยไม่ต้องพิมพ์คำว่า Bearer แล้วลอง endpoint อื่นได้
- ตอนลอง refresh และ logout ให้ใส่ refresh token ในช่อง header `x-refresh-token`
- schema JSON ทั้งหมดอยู่ที่ `http://localhost:3000/api/docs-json` ใช้ generate client ได้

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

ก่อนรัน ให้ตั้ง `$env:SEED_DEMO_PASSWORD` ใน terminal ด้วยค่าเดียวกับใน `server/.env`

## 9. ปัญหาที่เจอบ่อย

| อาการ | สาเหตุและวิธีแก้ |
|---|---|
| login ได้ 400 `property device should not exist` | api ยังเป็น build เก่าก่อนมีแอปมือถือ ให้หยุด api แล้วเปิด `npm run start:api:dev` ใหม่ |
| api ไม่ start เพราะ migration ค้าง | รัน `npm run db:migrate` |
| `/mobile/me` ได้ `team: null` | ยังไม่มีใบงานของทีมที่ check-in แล้ว ให้รัน `booking:simulate -- demo` หรือ `checkin --job` |
| `/mobile/jobs` ว่าง | บัญชีไม่มีรหัสพนักงาน หรือรหัสไม่ตรงกับ `--leader` ให้ผู้ดูแลแก้ที่หน้า ผู้ใช้ระบบ (`teamleader1` คือ `BK-EMP-0002`) |
| ใบงานใหม่ไม่มาที่แอป | worker ไม่ได้เปิด หรือไม่มี role `integration` |
| 403 `FORBIDDEN` | แอปเรียก endpoint ของเว็บ ดูรายการที่เรียกได้ใน mobile-api.md ข้อ 10 |
