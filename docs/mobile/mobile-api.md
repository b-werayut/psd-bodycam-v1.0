# Mobile API สำหรับแอปหัวหน้าทีม

สัญญา API ที่แอปมือถือ (role `TEAM_LEADER`) ใช้ · ตัวอย่าง JSON ทุกก้อนมาจากการเรียกจริงบนเครื่อง dev หรือจาก integration test (ตัด token ให้สั้นลงเท่านั้น) · รายละเอียด schema ครบทุกฟิลด์ดูใน Swagger `/api/docs` แท็ก `auth`, `mobile`, `streams`, `notifications`

## 1. พื้นฐาน

| เรื่อง | ค่า |
|---|---|
| Base URL | `https://<host ของเว็บ>/api` · เครื่อง dev `http://<IP เครื่อง dev>:3000/api` |
| Header | `Authorization: Bearer <accessToken>` ทุก endpoint ยกเว้น login / refresh / logout · `Content-Type: application/json` |
| refresh token | ส่งทาง header `x-refresh-token` (หรือ body `{ "refreshToken": "…" }`) เฉพาะ `/auth/refresh`, `/auth/logout`, `/auth/change-password` · **ไม่มี cookie** ในแอป |
| JSON | camelCase · UTF-8 |
| id | ทุก id เป็น **string** (`"7"`, `"101"`) แม้เป็นตัวเลข — เก็บเป็น string ห้ามแปลงเป็น int |
| เวลา | ISO-8601 UTC ลงท้าย `Z` · แอปแปลงเป็นเวลาไทย (Asia/Bangkok) ตอนแสดงเอง |
| enum | ตัวเลข (ตารางในหัวข้อที่ใช้) |
| รายการแบ่งหน้า | `{ "data": [...], "page": 1, "pageSize": 20, "total": 8 }` · `pageSize` สูงสุด 100 |
| Error | `{ "statusCode", "code", "message", "details"?, "correlationId" }` |

**การจัดการ error**
- ตัดสินใจจาก `code` เสมอ ไม่ใช่จาก `message`
- `message` เป็นภาษาไทยที่แสดงให้ผู้ใช้เห็นได้ตรง ๆ
- เวลาแจ้งปัญหาให้ทีม backend แนบ `correlationId` มาด้วย (ค้น log ได้ทันที)
- `400 VALIDATION_FAILED` = body / query ผิดรูป · `details.messages` เป็นรายการข้อความ (ภาษาอังกฤษ ใช้ debug ไม่ต้องแสดงผู้ใช้)
- `429 TOO_MANY_REQUESTS` = ส่งถี่เกิน · `details.retryAfterSeconds` + header `Retry-After` · login 60 ครั้ง/นาที/IP, refresh 120 ครั้ง/นาที/IP

```json
{
  "statusCode": 404,
  "code": "NOT_FOUND",
  "message": "ไม่พบใบงาน",
  "correlationId": "ce8c1ae2-97a4-4f8b-be9a-b3545c3123a9"
}
```

**ฟิลด์ที่ติดป้าย _อาจเปลี่ยน_** มาจากระบบ Booking ซึ่งยังไม่ส่ง spec จริง (ตอนนี้ใช้สัญญา v1 ของเราและข้อมูลจำลอง) · ชื่อฟิลด์ใน API ของเราจะคงเดิม แต่ความหมาย / รูปแบบค่าอาจเปลี่ยนเมื่อได้ spec · แอปไม่ควร parse ค่าพวกนี้ (แสดงตามที่ได้)

## 2. เข้าสู่ระบบครั้งแรก

### 2.1 installationId

- แอปสร้าง UUID v4 หนึ่งตัวตอนเปิดครั้งแรกหลังติดตั้ง แล้วเก็บไว้ถาวร (ไม่เปลี่ยนจนกว่าจะลบแอป)
- ส่งค่าเดิมทุกครั้งที่ login และตอนลงทะเบียน push token
- server ใช้ค่านี้ผูก "เครื่อง" (`/auth/devices`) · login ซ้ำบนเครื่องเดิมใช้แถวเดิม · login ใหม่บนเครื่องที่เคยถูกเพิกถอน = เปิดใช้เครื่องนั้นอีกครั้ง

### 2.2 ดูว่าเปิดวิธี login อะไรไว้

`GET /auth/config` (ไม่ต้องมี token)

```json
{
  "sso": {
    "enabled": true,
    "clientId": "<client id ของ app registration>",
    "tenantId": "<tenant id>",
    "authority": "https://login.microsoftonline.com/<tenant id>"
  },
  "passwordLogin": { "enabled": true }
}
```

- `passwordLogin.enabled = false` ⇒ ซ่อนช่องรหัสผ่าน (เรียก `/auth/login` จะได้ 403 `PASSWORD_LOGIN_DISABLED`)
- `sso.enabled = false` ⇒ ซ่อนปุ่ม Microsoft

### 2.3 Login ด้วยรหัสผ่าน

`POST /auth/login`

```json
{
  "username": "teamleader1",
  "password": "<รหัสผ่าน>",
  "device": {
    "installationId": "5d1fa68b-4965-4746-9bb4-f46812797dba",
    "platform": 1,
    "deviceName": "Pixel 8"
  }
}
```

- `device` **ต้องส่งเสมอ** จากแอป · ไม่มี `device` = โหมดเว็บ (ได้ cookie ไม่ได้ `refreshToken`)
- `platform`: 1 Android · 2 iOS · `deviceName` ไม่บังคับ ยาวไม่เกิน 100 (ไม่ส่ง = คงชื่อเดิม)

ตอบ 200:

```json
{
  "accessToken": "eyJhbGciOi…",
  "refreshToken": "9f2c4b…",
  "user": {
    "id": "7",
    "username": "teamleader1",
    "firstName": "สมหญิง",
    "lastName": "รักงาน",
    "email": null,
    "roleCode": "TEAM_LEADER",
    "roleName": "หัวหน้าทีม",
    "permissions": ["work-orders:read", "booking:read", "devices:read", "streaming:view-live", "notifications:read"]
  },
  "device": {
    "id": "1",
    "installationId": "5d1fa68b-4965-4746-9bb4-f46812797dba"
  }
}
```

| HTTP | code | แอปทำอะไร |
|---|---|---|
| 401 | `INVALID_CREDENTIALS` | แสดง `message` ("ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง") · ผิด 3 ครั้งติดกันบัญชีถูกล็อก 15 นาที |
| 401 | `ACCOUNT_LOCKED_TEMPORARY` | แสดง `message` · `details.retryAfterMinutes` |
| 401 | `ACCOUNT_DISABLED` | แสดง `message` (ผู้ดูแลระงับบัญชี) |
| 403 | `MOBILE_ROLE_NOT_ALLOWED` | บัญชีนี้ไม่ใช่หัวหน้าทีม — "แอปนี้สำหรับหัวหน้าทีม ใช้งานบทบาทอื่นผ่านเว็บ" |
| 403 | `PASSWORD_LOGIN_DISABLED` | ระบบปิด login ด้วยรหัสผ่าน ให้ใช้ Microsoft |
| 429 | `TOO_MANY_REQUESTS` | รอ `retryAfterSeconds` |

### 2.4 Login ด้วย Microsoft (Entra SSO)

1. ใช้ MSAL (Android / iOS) กับ `clientId` / `authority` จาก `/auth/config` — **app registration ตัวเดียวกับเว็บ**
2. ขอ scope `openid profile email` แล้วเอา **id token** (ไม่ใช่ access token ของ Microsoft)
3. `POST /auth/azure`

```json
{
  "idToken": "<id_token จาก MSAL>",
  "device": { "installationId": "5d1fa68b-4965-4746-9bb4-f46812797dba", "platform": 1, "deviceName": "Pixel 8" }
}
```

- ตอบ 200 รูปเดียวกับ `/auth/login` ทุกฟิลด์
- บัญชีต้องถูกสร้างในระบบไว้ก่อน (ผู้ดูแลสร้างจากหน้า ผู้ใช้จาก Entra) · ไม่มีบัญชี ⇒ 401 `SSO_ACCOUNT_NOT_FOUND` · บัญชีถูกระงับ ⇒ 401 `ACCOUNT_DISABLED`
- บัญชีที่ถูกล็อกเพราะใส่รหัสผ่านผิดยัง login ด้วย Microsoft ได้
- id token ไม่ผ่าน (หมดอายุ / ผิด tenant / ผิด audience) ⇒ 401 `SSO_TOKEN_INVALID` · ระบบปิด SSO ⇒ 403 `SSO_DISABLED`
- role ไม่ใช่หัวหน้าทีม ⇒ 403 `MOBILE_ROLE_NOT_ALLOWED`

**งานฝั่ง Azure (ผู้ดูแล app registration ทำ ไม่ใช่ทีม mobile)**: เปิด app registration ของเว็บ → Authentication → Add a platform
- Android: package name + signature hash ของ keystore ที่ใช้ build (debug และ release คนละ hash)
- iOS: bundle ID
- MSAL จะได้ redirect URI รูป `msauth://<package>/<hash>` (Android) และ `msauth.<bundle id>://auth` (iOS) — ต้องตรงกับที่ลงไว้

### 2.5 หลัง login สำเร็จ

1. เก็บ `refreshToken` ใน Android Keystore / iOS Keychain · เก็บ `accessToken` ในหน่วยความจำ
2. ให้ผู้ใช้ตั้ง PIN / biometric (หัวข้อ 3.4)
3. ลงทะเบียน push token (หัวข้อ 8.1)
4. `GET /mobile/me` แล้วเปิดหน้ารายการใบงาน
5. ต่อ realtime (หัวข้อ 7)

## 3. Token

### 3.1 อายุ

| token | อายุ | หมายเหตุ |
|---|---|---|
| access token (JWT) | 15 นาที | ใช้กับทุก endpoint · มี claim `did` = id ของเครื่อง |
| refresh token | 30 วัน | ตั้งได้ที่ server ด้วย env `REFRESH_TOKEN_TTL_HOURS_DEVICE` (ชั่วโมง) · **sliding**: refresh แต่ละครั้งได้ token ใหม่อายุเต็มอีกรอบ ⇒ ใช้แอปอย่างน้อยเดือนละครั้งก็ไม่ต้อง login ใหม่ |

### 3.2 ต่ออายุ

`POST /auth/refresh` + header `x-refresh-token: <refreshToken>` (ไม่มี body) ⇒ 200

```json
{
  "accessToken": "eyJhbGciOi…",
  "refreshToken": "9f2c4b…",
  "user": { "id": "7", "username": "teamleader1", "firstName": "สมหญิง", "lastName": "รักงาน", "email": null, "roleCode": "TEAM_LEADER", "roleName": "หัวหน้าทีม", "permissions": ["work-orders:read", "booking:read", "devices:read", "streaming:view-live", "notifications:read"] }
}
```

- refresh token **หมุนทุกครั้ง**: เขียนตัวใหม่ลง Keychain / Keystore ก่อนใช้ access token ใหม่ ตัวเก่าใช้ไม่ได้อีก
- ส่ง refresh ทีละคำขอเท่านั้น (ใช้ lock / single-flight ในแอป) · คำขออื่นที่ได้ 401 ระหว่างนั้นรอผลแล้ว retry ด้วย access token ใหม่
- ใช้ token เก่าซ้ำภายใน 10 วินาทีหลังหมุน ⇒ 401 `REFRESH_RACE` (ไม่เสียอะไร รอ refresh ที่กำลังทำอยู่)

```json
{
  "statusCode": 401,
  "code": "REFRESH_RACE",
  "message": "session ถูกต่ออายุจากอีกแท็บพร้อมกัน ลองใหม่",
  "correlationId": "f58ee6fd-703b-486c-a8a1-c2a6beab8cf7"
}
```

- ใช้ token เก่าซ้ำ **หลัง** 10 วินาที ⇒ server ถือว่า token รั่ว ยกเลิก session ทุกเครื่องของบัญชีนี้ ⇒ 401 `REFRESH_INVALID`

### 3.3 401 แต่ละแบบ

| เกิดที่ | code | แอปทำอะไร |
|---|---|---|
| endpoint ใดก็ได้ | `UNAUTHORIZED` | access token หมดอายุ / ไม่มี ⇒ refresh หนึ่งครั้งแล้ว retry คำขอเดิม · refresh ไม่ผ่าน ⇒ ไปหน้า login |
| `/auth/refresh` | `REFRESH_RACE` | มี refresh อื่นกำลังทำ ⇒ รอผลนั้น ไม่ต้องไปหน้า login |
| `/auth/refresh` | `REFRESH_INVALID` | หมดอายุ / logout แล้ว / ถูกยกเลิก / ใช้ซ้ำ ⇒ ล้าง token แล้วไปหน้า login |
| `/auth/refresh` | `DEVICE_REVOKED` | เครื่องนี้ถูกเพิกถอน ⇒ ล้าง token แสดง `message` แล้วไปหน้า login |

```json
{
  "statusCode": 401,
  "code": "UNAUTHORIZED",
  "message": "ยังไม่ได้เข้าสู่ระบบ",
  "correlationId": "a7412ee4-9f6a-497a-8b25-284a56e4ac12"
}
```

### 3.4 PIN

PIN อยู่ฝั่งแอปทั้งหมด server ไม่รู้เรื่อง PIN และไม่มี endpoint
- ตั้ง PIN 6 หลัก (หรือ biometric) หลัง login ครั้งแรก · แอปเก็บและตรวจเอง (Keystore / Keychain) ใช้ปลดล็อก refresh token
- ลืม PIN หรือใส่ผิดเกินที่แอปกำหนด ⇒ ล้าง token แล้วกลับหน้า login · ผู้ดูแลรีเซ็ต PIN ให้ไม่ได้
- ปลด PIN แล้ว refresh ได้ 401 ⇒ ไปหน้า login ทันที ไม่วนกลับหน้า PIN

### 3.5 ออกจากระบบ

`POST /auth/logout` + header `x-refresh-token` ⇒ 204 (ไม่มี body)
- server ยกเลิก refresh token นั้น + push token ทุกตัวของเครื่องนี้ + ตัด socket ของเครื่องนี้ (แอปได้ `session:revoked` scope `device` ก่อนหลุด)
- แอปล้าง token ในเครื่องเสมอ แม้เรียกไม่สำเร็จ (ไม่มีเน็ต)
- access token ที่ออกไปแล้วยังเรียก REST ได้จนหมดอายุ (≤ 15 นาที) — แอปทิ้งเองเมื่อ logout

หลัง logout ใช้ refresh token เดิม:

```json
{
  "statusCode": 401,
  "code": "REFRESH_INVALID",
  "message": "session หมดอายุหรือถูกยกเลิก ให้เข้าสู่ระบบใหม่",
  "correlationId": "cabe053f-82fc-4f07-82ea-b2d1bd1cf922"
}
```

### 3.6 เปลี่ยนรหัสผ่าน

`POST /auth/change-password` + `Authorization` + header `x-refresh-token` · body `{ "oldPassword": "…", "newPassword": "…" }` ⇒ 204
- เครื่องอื่นของบัญชีนี้หลุดทั้งหมด เครื่องนี้ใช้ต่อได้ (ต้องส่ง `x-refresh-token` ให้ server รู้ว่าเครื่องไหนคือเครื่องปัจจุบัน)
- 400 `INVALID_CURRENT_PASSWORD` · 400 `PASSWORD_NOT_SET` (บัญชี Microsoft ไม่มีรหัสผ่าน ซ่อนเมนูนี้ได้เมื่อ login ผ่าน SSO)

### 3.7 ข้อมูลผู้ใช้ปัจจุบัน

`GET /auth/me` ⇒ ก้อน `user` แบบเดียวกับตอน login

## 4. ทะเบียนเครื่อง (`/auth/devices`)

เครื่องที่บัญชีนี้เคย login จากแอป · ใช้ทำหน้า "อุปกรณ์ของฉัน" และปิด/เปิดแจ้งเตือนต่อเครื่อง · แอปรู้ว่าแถวไหนคือเครื่องตัวเองจาก `installationId`

`GET /auth/devices`

```json
{
  "data": [
    {
      "id": "1",
      "installationId": "5d1fa68b-4965-4746-9bb4-f46812797dba",
      "platform": 1,
      "deviceName": "Pixel 8",
      "pushEnabled": true,
      "isRevoked": false,
      "lastSeenAt": "2026-12-02T14:05:26.867Z",
      "createdAt": "2026-12-02T14:05:26.848Z"
    }
  ]
}
```

`PATCH /auth/devices/{id}` body `{ "deviceName"?: string ≤ 100, "pushEnabled"?: boolean }` ⇒ แถวที่แก้แล้ว

```json
{
  "id": "1",
  "installationId": "5d1fa68b-4965-4746-9bb4-f46812797dba",
  "platform": 1,
  "deviceName": "Pixel 8 (งาน)",
  "pushEnabled": true,
  "isRevoked": false,
  "lastSeenAt": "2026-12-02T14:05:26.867Z",
  "createdAt": "2026-12-02T14:05:26.848Z"
}
```

- `pushEnabled: false` ⇒ เครื่องนี้ไม่ได้ push (กล่องข้อความยังได้รายการตามปกติ)

`DELETE /auth/devices/{id}` ⇒ เพิกถอนเครื่อง (เช่น ทำเครื่องหาย แล้วสั่งจากเครื่องใหม่)

```json
{ "id": "1", "revoked": true, "revokedSessions": 1, "revokedPushTokens": 1 }
```

- เครื่องที่ถูกเพิกถอน: socket หลุดทันทีพร้อม `session:revoked` scope `device` · refresh ครั้งถัดไป ⇒ 401 `DEVICE_REVOKED` · ไม่ได้ push อีก
- `{id}` ไม่ใช่เครื่องของตัวเอง ⇒ 404 `USER_DEVICE_NOT_FOUND`

## 5. งานของหัวหน้าทีม (`/mobile/*`)

ใช้ได้เฉพาะบัญชีหัวหน้าทีม (role อื่นได้ 403) · ทุกรายการเห็นเฉพาะของทีมตัวเอง
- **ใบงานของฉัน** = ใบงานของทีมที่ผู้ใช้เป็นหัวหน้าอยู่ตอนนี้ หรือใบงานที่ Booking ระบุผู้ใช้เป็นหัวหน้าทีม (ผูกด้วยรหัสพนักงาน)
- **กล้องของฉัน** = กล้องในใบงานของฉันที่ยังไม่ปิด (`Planned` / `Open`) · กล้องที่ทีมอื่นกำลังใช้อยู่ในใบงาน `Open` ไม่นับ แม้อยู่ในใบงาน `Planned` ของเรา
- หัวหน้าทีมถูกย้ายเข้าทีมตอนใบงาน check-in · ก่อนนั้น `team` เป็น `null` แต่ยังเห็นใบงานที่ระบุชื่อตัวเองได้
- ยังไม่มีทีม / ไม่มีใบงาน ⇒ รายการว่าง ไม่ error

**สถานะใบงาน (`status`)**

| ค่า | ความหมาย | แสดง |
|---|---|---|
| 6 | Planned (ยังไม่ check-in) | รอเริ่มงาน |
| 1 | Open (check-in แล้ว) | กำลังดำเนินการ |
| 2 | Closed (check-out แล้ว) | ปิดแล้ว |
| 3 | Cancelled | ยกเลิก |

UI ห้ามบอกแหล่งข้อมูล (ไม่เขียน "จาก Booking" ในสถานะ / หัวข้อ) · ใช้คำว่า "Booking" ได้เฉพาะป้ายเลขอ้างอิง เช่น "เลข Booking"

### 5.1 `GET /mobile/me`

```json
{
  "user": {
    "id": "7",
    "username": "teamleader1",
    "firstName": "สมหญิง",
    "lastName": "รักงาน",
    "employeeRef": "BK-EMP-0002"
  },
  "team": { "id": "1", "code": "TEAM-DEMO", "name": "TEAM-DEMO" },
  "cameras": [
    { "deviceId": "101", "deviceCode": "1000027", "name": "Bodytest", "kind": 1 }
  ]
}
```

- `team` = `null` เมื่อยังไม่เป็นหัวหน้า active
- `cameras` = กล้องของฉัน · `kind` 1 กล้องหลัก · 2 กล้องสำรอง · `deviceCode` ใช้ขอภาพสด
- `employeeRef` = รหัสพนักงานที่ผู้ดูแลผูกไว้ (`null` = ยังไม่ผูก ⇒ ใบงานที่ระบุชื่อหัวหน้าจะไม่มาถึงบัญชีนี้ — แจ้งผู้ดูแล) · _อาจเปลี่ยน_

### 5.2 `GET /mobile/jobs?status=&page=&pageSize=`

- `status` ไม่ส่ง = `planned` + `open` (open ก่อน) · `planned` · `open` · `recent` = ปิด / ยกเลิกภายใน 7 วัน
- เรียง: planned ตามเวลาเริ่มตามแผน เก่า→ใหม่ · open ตามเวลา check-in ใหม่→เก่า · recent ตามเวลาปิด ใหม่→เก่า
- ไม่บันทึก audit (เรียกบ่อยได้)

`GET /mobile/jobs?page=1&pageSize=20` (ตัดเหลือ 2 แถวจาก 8)

```json
{
  "data": [
    {
      "workOrderId": "9",
      "workOrderNo": "WO-202612-00005",
      "status": 1,
      "title": "ซ่อมบำรุงเครื่องจักร กำลังดำเนินการ (จำลอง)",
      "externalJobNo": "BK-MX671X11-O",
      "doNo": "DO-MX671X11-O",
      "shNo": "SH-MX671X11-O",
      "plannedStartAt": "2026-12-02T13:01:11.000Z",
      "plannedEndAt": "2026-12-02T17:01:11.000Z",
      "checkInAt": "2026-12-02T13:01:11.000Z",
      "checkOutAt": null,
      "site": { "name": "คลังสินค้าตัวอย่าง ลาดกระบัง", "address": "กรุงเทพมหานคร" },
      "cameras": [{ "deviceId": "101", "deviceCode": "1000027", "name": "Bodytest" }]
    },
    {
      "workOrderId": "1",
      "workOrderNo": "WO-202611-00001",
      "status": 6,
      "title": "ตรวจเยี่ยมลูกค้า รอเริ่มงาน (จำลอง)",
      "externalJobNo": "BK-MWW9MK8K-P",
      "doNo": "DO-MWW9MK8K-P",
      "shNo": "SH-MWW9MK8K-P",
      "plannedStartAt": "2026-11-25T16:00:00.000Z",
      "plannedEndAt": "2026-11-25T18:00:00.000Z",
      "checkInAt": null,
      "checkOutAt": null,
      "site": { "name": "โรงงานตัวอย่าง สมุทรปราการ", "address": "กรุงเทพมหานคร" },
      "cameras": [{ "deviceId": "101", "deviceCode": "1000027", "name": "Bodytest" }]
    }
  ],
  "page": 1,
  "pageSize": 20,
  "total": 8
}
```

`GET /mobile/jobs?status=recent`

```json
{
  "data": [
    {
      "workOrderId": "8",
      "workOrderNo": "WO-202612-00004",
      "status": 2,
      "title": "ส่งมอบอุปกรณ์ เสร็จสิ้นเมื่อวาน (จำลอง)",
      "externalJobNo": "BK-MX671X11-C",
      "doNo": "DO-MX671X11-C",
      "shNo": "SH-MX671X11-C",
      "plannedStartAt": "2026-12-01T01:30:00.000Z",
      "plannedEndAt": "2026-12-01T05:00:00.000Z",
      "checkInAt": "2026-12-01T02:00:00.000Z",
      "checkOutAt": "2026-12-01T04:00:00.000Z",
      "site": { "name": "สำนักงานตัวอย่าง บางนา", "address": "กรุงเทพมหานคร" },
      "cameras": [{ "deviceId": "101", "deviceCode": "1000027", "name": "Bodytest" }]
    }
  ],
  "page": 1,
  "pageSize": 20,
  "total": 1
}
```

| ฟิลด์ | ความหมาย |
|---|---|
| `workOrderId` | id ใบงานในระบบนี้ ใช้เรียกรายละเอียด / deep link |
| `workOrderNo` | เลขใบงานของระบบนี้ `WO-YYYYMM-NNNNN` |
| `title`, `externalJobNo` (เลข Booking), `doNo`, `shNo`, `site` | _อาจเปลี่ยน_ · `site` เป็น `null` ได้ |
| `plannedStartAt` / `plannedEndAt` | ช่วงเวลาตามแผน _อาจเปลี่ยน_ · เป็น `null` ได้ |
| `checkInAt` / `checkOutAt` | เวลา check-in / check-out ที่ทำในแอป Booking |
| `cameras` | กล้องที่ใบงานจองไว้และระบบรู้จัก |

### 5.3 `GET /mobile/jobs/{id}`

`{id}` = `workOrderId` ของรายการ

```json
{
  "workOrderId": "9",
  "workOrderNo": "WO-202612-00005",
  "status": 1,
  "title": "ซ่อมบำรุงเครื่องจักร กำลังดำเนินการ (จำลอง)",
  "booking": {
    "id": "9",
    "sourceSystem": "BOOKING",
    "externalJobId": "SIM-MX671X11-OPEN",
    "externalJobNo": "BK-MX671X11-O",
    "doNo": "DO-MX671X11-O",
    "shNo": "SH-MX671X11-O",
    "status": 3,
    "rawStatus": "IN_PROGRESS",
    "plannedStartAt": "2026-12-02T13:01:11.000Z",
    "plannedEndAt": "2026-12-02T17:01:11.000Z",
    "scheduledDate": "2026-12-02",
    "checkInAt": "2026-12-02T13:01:11.000Z",
    "checkOutAt": null,
    "deviceRefs": ["1000027"],
    "site": { "name": "คลังสินค้าตัวอย่าง ลาดกระบัง", "address": "กรุงเทพมหานคร", "lat": 13.7563, "lng": 100.5018 },
    "lastSyncedAt": "2026-12-02T14:01:11.097Z",
    "detail": true
  },
  "team": { "id": "1", "code": "TEAM-DEMO", "name": "TEAM-DEMO" },
  "leader": { "id": "7", "name": "สมหญิง รักงาน" },
  "cameras": [
    { "deviceId": "101", "deviceCode": "1000027", "name": "Bodytest", "kind": 1, "availableActions": ["viewLive"] }
  ],
  "sessions": []
}
```

- ก้อน `booking` ทั้งก้อน _อาจเปลี่ยน_ · `booking.status`: 1 Planned · 2 Confirmed · 3 InProgress · 4 Completed · 5 Cancelled · 9 Unknown · `rawStatus` = ค่าดิบจาก Booking (อย่าใช้ตัดสินใจ ใช้ `status` ของใบงานแทน)
- `cameras[].availableActions` มี `viewLive` ⇒ แสดงปุ่มดูภาพสด · ไม่มี = กล้องไม่อยู่ในความดูแลตอนนี้ / ปิดการดูภาพ / ระบบปิดภาพสด
- แอปไม่แสดงสถานะออนไลน์ / ออฟไลน์ของกล้อง · กดดูภาพสดแล้วกล้องออฟไลน์จะได้ error ตอนขอภาพ (หัวข้อ 6)
- `sessions` = ช่วงที่กล้องเปิดใช้ในใบงานนี้ (`deviceCode`, `startedAt`, `endedAt`) · **ตอนนี้ว่างเสมอ** จนกว่าระบบจับคู่ช่วงใช้กล้องกับใบงานจะเสร็จ
- เรียกแต่ละครั้งบันทึก audit `VIEW_WORK_ORDER` (เรียกเมื่อผู้ใช้เปิดหน้า ไม่ต้อง poll)
- นอก scope / ไม่มี / id ผิดรูป ⇒ 404

```json
{
  "statusCode": 404,
  "code": "NOT_FOUND",
  "message": "ไม่พบใบงาน",
  "correlationId": "ce8c1ae2-97a4-4f8b-be9a-b3545c3123a9"
}
```

## 6. ภาพสด

ลำดับ: ขอภาพ → เล่น HLS → ปิดเมื่อออกจากหน้า

### 6.1 ขอภาพ

`POST /streams/live` body `{ "deviceCode": "1000027" }` (`channel` ไม่ต้องส่ง ค่าเริ่มต้น 1)

ตอบ 200 (จาก integration test):

```json
{
  "sessionToken": "st_7d1e…",
  "protocol": 1,
  "device": { "id": "92476", "deviceCode": "TEST-LIVE-WALL", "deviceName": "Test live camera" },
  "channel": 1,
  "playbackUrl": "/api/streams/st_7d1e…/playlist.m3u8?s=…",
  "idleTimeoutSeconds": 180
}
```

- `playbackUrl` เป็น path — ต่อหน้าด้วย origin ของ server (`https://<host ของเว็บ>`) แล้วเปิดด้วย ExoPlayer / AVPlayer
- URL นี้คือสิทธิ์ดูภาพ **ไม่ต้องใส่ `Authorization`** และห้าม log / แชร์
- player ต้องดึง segment ต่อเนื่อง · ไม่ดึงนาน `idleTimeoutSeconds` วินาที server ปิด session เอง

### 6.2 ปิดภาพ

`POST /streams/{sessionToken}/stop` ⇒ `{ "success": true }` · เรียกซ้ำได้ไม่ error · เรียกเมื่อออกจากหน้าภาพสด / แอปไป background

`GET /streams/sessions` ⇒ session ภาพสดที่ยังเปิดอยู่ของตัวเอง (ใช้เก็บกวาดหลังแอป crash แล้วสั่ง stop)

```json
{ "data": [], "limit": 3 }
```

- `limit` = จำนวนจอที่เปิดพร้อมกันได้ต่อผู้ใช้ (setting ของระบบ ค่าในตัวอย่างมาจาก test)

### 6.3 Error

| HTTP | code | เมื่อไร / แอปทำอะไร |
|---|---|---|
| 404 | `DEVICE_NOT_FOUND` | ไม่มีกล้องนี้ หรือกล้องไม่อยู่ในความดูแลของทีมตอนนี้ |
| 403 | `STREAMING_DISABLED` | ระบบปิดการดูภาพสดไว้ |
| 403 | `DEVICE_STREAM_DISABLED` | กล้องนี้ไม่อนุญาตให้ดูภาพสด |
| 429 | `STREAM_QUOTA_EXCEEDED` | เปิดจอเกินจำนวน · `details.limit` · ปิด session เก่าก่อน (ดู `GET /streams/sessions`) |
| 502 | `STREAM_START_FAILED` | ขอภาพจากระบบกล้องไม่สำเร็จ (กล้องออฟไลน์ / ระบบกล้องขัดข้อง) ⇒ แสดง `message` ให้ลองใหม่ |
| 404 (ตอนเล่น) | `STREAM_NOT_FOUND` | session ปิด / หมดอายุ / ทีมไม่ดูแลกล้องนี้แล้ว ⇒ แสดง "ภาพสดสิ้นสุดแล้ว" ให้กดขอใหม่ |

```json
{
  "statusCode": 502,
  "code": "STREAM_START_FAILED",
  "message": "ขอภาพสดจาก DSS ไม่สำเร็จ ลองอีกครั้ง",
  "correlationId": "d68ea8e9-4205-4dc0-8a29-0344369519da"
}
```

```json
{
  "statusCode": 404,
  "code": "DEVICE_NOT_FOUND",
  "message": "ไม่พบกล้อง",
  "correlationId": "ff2cdb31-87c4-4957-9114-c0d8b78f70fd"
}
```

- ทีมเปลี่ยนหัวหน้า / ใบงานปิด ⇒ server ตรวจสิทธิ์ซ้ำทุกประมาณ 15 วินาทีระหว่างเล่น ภาพที่เปิดค้างจะตัดเองภายใน ~15 วินาที
- หัวหน้าทีมใช้ภาพย้อนหลัง / ดาวน์โหลด / พูดคุยผ่านกล้องไม่ได้ (403)

## 7. Realtime (Socket.IO)

- client Socket.IO v4 · host เดียวกับเว็บ · namespace `/realtime` · path `/socket.io` (ค่าเริ่มต้น)
- ส่ง access token ใน `auth`: `io('https://<host ของเว็บ>/realtime', { auth: { token: accessToken }, transports: ['websocket'] })`
- token ผิด / หมดอายุ ⇒ `connect_error` ข้อความ `unauthorized` ⇒ refresh ก่อนแล้วต่อใหม่ด้วย token ใหม่ (อัปเดต `auth.token` ก่อน reconnect ทุกครั้ง)
- socket ที่ต่ออยู่แล้วไม่หลุดเมื่อ access token หมดอายุ · หลุดเมื่อ logout / เพิกถอนเครื่อง / ระงับบัญชี
- room เข้าให้อัตโนมัติ: `org`, `user:{id}`, `team:{teamId}` (เมื่อเป็นหัวหน้า active), `device:{id เครื่อง}` · Booking ย้ายหัวหน้าทีม ⇒ server ย้าย room ให้เอง · กรณีอื่น (เช่น ผู้ดูแลแก้รหัสพนักงาน) room ใหม่มีผลเมื่อต่อใหม่

| event | payload | แอปทำอะไร |
|---|---|---|
| `workorder:changed` | `{ workOrderId, status, needsReview, rowVersion, change }` · `change` = `created` / `statusChanged` / `updated` | refetch รายการ (และรายละเอียดถ้าเปิดใบนั้นอยู่) |
| `notification:new` | `{ notificationId, type: "team-job-created", workOrderId }` | อัปเดตตัวเลขกล่องข้อความ (`/notifications/unread-count`) |
| `session:revoked` | `{ scope: "account", reason }` หรือ `{ scope: "device", userDeviceId, reason }` | ล้าง token แสดง `reason` แล้วไปหน้า login |

- `scope: "account"` = ทั้งบัญชีถูกตัด (ผู้ดูแลระงับบัญชี / ลบ / ตั้งรหัสผ่านใหม่)
- `scope: "device"` = เฉพาะเครื่องนี้ (เพิกถอนเครื่อง หรือ logout ของเครื่องนี้) · ตรวจ `userDeviceId` ตรงกับ `device.id` ที่ได้ตอน login
- เหตุการณ์ของเว็บอื่น (`gps:batch`, `alert:*`, `session:opened` ฯลฯ) ไม่ส่งมาที่แอป

## 8. Push notification

### 8.1 ลงทะเบียน token

หลัง login และทุกครั้งที่ FCM ให้ token ใหม่ (`onNewToken`):

`POST /notifications/push-tokens`

```json
{ "token": "<FCM registration token>", "platform": 1, "installationId": "5d1fa68b-4965-4746-9bb4-f46812797dba" }
```

ตอบ 201:

```json
{ "id": "1", "platform": 1, "userDeviceId": "1", "createdAt": "2026-12-02T14:05:26.890Z" }
```

- `token` ยาว 20–512 · `installationId` ต้องเป็นเครื่องที่ login อยู่และยังไม่ถูกเพิกถอน (ไม่ใช่ ⇒ 404 `USER_DEVICE_NOT_FOUND`)
- token ที่เคยลงไว้ (บัญชีอื่น / เครื่องอื่น) ⇒ ย้ายมาเป็นของบัญชีนี้ + เครื่องนี้ · ลงซ้ำได้ไม่ error
- iOS ใช้ FCM token (ผ่าน Firebase SDK) ไม่ใช่ APNs token ตรง

`GET /notifications/push-tokens` ⇒ token ของตัวเอง (แสดง 12 ตัวท้าย)

```json
{
  "data": [
    { "id": "1", "tokenTail": "842b205e6a74", "platform": 1, "userDeviceId": "1", "isRevoked": false, "lastUsedAt": null, "createdAt": "2026-12-02T14:05:26.890Z" }
  ]
}
```

`DELETE /notifications/push-tokens/{token}` (URL-encode token) ⇒ 204 · ไม่ใช่ของตัวเอง ⇒ 404 `PUSH_TOKEN_NOT_FOUND` · logout ลบให้อัตโนมัติ ไม่ต้องเรียกเอง

### 8.2 เมื่อไรถึงได้ push

- มีใบงานใหม่ของทีม (สร้างครั้งแรกในสถานะรอเริ่มงาน / กำลังดำเนินการ) · ผู้รับ = หัวหน้าทีมที่ active + หัวหน้าที่ใบงานระบุ
- ส่งเฉพาะเครื่องที่ `pushEnabled = true`, ไม่ถูกเพิกถอน และยังมี refresh token ใช้ได้ (logout / หมดอายุ 30 วัน / เปลี่ยนรหัสผ่านจากเครื่องอื่น ⇒ ไม่ได้ push)
- ส่งไม่สำเร็จ server ลองใหม่สูงสุด 5 ครั้ง · ค้างเกิน 24 ชม. ไม่ส่ง (แต่ยังอยู่ในกล่องข้อความ)
- token ที่ FCM บอกว่าใช้ไม่ได้แล้ว server ยกเลิกเอง

### 8.3 Payload

```json
{
  "notification": { "title": "ใบงานใหม่ของทีม", "body": "WO-202612-00008 · ติดตั้งอุปกรณ์ตามแผน (จำลอง) · เริ่ม 02/12/2026 23:05" },
  "data": {
    "type": "team-job-created",
    "notificationId": "2",
    "workOrderId": "12",
    "link": "bodycam://jobs/12"
  },
  "android": { "priority": "high" },
  "apns": { "headers": { "apns-priority": "10" } }
}
```

- ค่าใน `data` เป็น string ทั้งหมด
- กด notification ⇒ เปิด `GET /mobile/jobs/{data.workOrderId}` (deep link `bodycam://jobs/{workOrderId}`) แล้ว `PATCH /notifications/{notificationId}/read`
- `body` ต่อท้าย " · เริ่ม dd/MM/yyyy HH:mm" (เวลาไทย) เมื่อใบงานมีเวลาเริ่ม

## 9. กล่องข้อความ (`/notifications`)

เก็บ 90 วัน · เห็นเฉพาะของตัวเอง

`GET /notifications?unreadOnly=&page=&pageSize=` (ใหม่→เก่า · `unreadOnly=true` = เฉพาะยังไม่อ่าน)

```json
{
  "data": [
    {
      "id": "2",
      "type": "team-job-created",
      "title": "ใบงานใหม่ของทีม",
      "body": "WO-202612-00008 · ติดตั้งอุปกรณ์ตามแผน (จำลอง) · เริ่ม 02/12/2026 23:05",
      "data": { "workOrderId": "12" },
      "readAt": null,
      "createdAt": "2026-12-02T14:05:33.142Z"
    },
    {
      "id": "1",
      "type": "team-job-created",
      "title": "ใบงานใหม่ของทีม",
      "body": "WO-202612-00007 · ติดตั้งอุปกรณ์ตามแผน (จำลอง) · เริ่ม 02/12/2026 23:04",
      "data": { "workOrderId": "11" },
      "readAt": null,
      "createdAt": "2026-12-02T14:04:57.435Z"
    }
  ],
  "page": 1,
  "pageSize": 20,
  "total": 2
}
```

| endpoint | ตอบ |
|---|---|
| `GET /notifications/unread-count` | `{ "count": 2 }` |
| `PATCH /notifications/{id}/read` | `{ "id": "2", "readAt": "2026-12-02T14:05:41.982Z" }` · อ่านซ้ำได้ (คืน `readAt` ครั้งแรก) · ไม่ใช่ของตัวเอง ⇒ 404 `NOTIFICATION_NOT_FOUND` |
| `POST /notifications/read-all` | `{ "updated": 1 }` (จำนวนที่เพิ่งถูกอ่าน) |

- `type` ตอนนี้มีค่าเดียว `team-job-created` · แอปควรข้าม type ที่ไม่รู้จัก (แสดง `title` / `body` ได้ แต่ไม่ต้องทำ deep link)
- ใบงานที่ `data.workOrderId` ชี้อาจถูกลบไปแล้ว (เก็บ 3 เดือนหลังปิด) ⇒ เปิดแล้วได้ 404 ให้แสดง "ไม่พบใบงาน"

## 10. Endpoint ที่แอปเรียกได้

ทั้งหมดที่บัญชีหัวหน้าทีมเรียกได้:

| กลุ่ม | endpoint |
|---|---|
| auth | `GET /auth/config` · `POST /auth/login` · `POST /auth/azure` · `POST /auth/refresh` · `POST /auth/logout` · `GET /auth/me` · `POST /auth/change-password` |
| เครื่อง | `GET /auth/devices` · `PATCH /auth/devices/{id}` · `DELETE /auth/devices/{id}` |
| งาน | `GET /mobile/me` · `GET /mobile/jobs` · `GET /mobile/jobs/{id}` |
| ภาพสด | `POST /streams/live` · `POST /streams/{sessionToken}/stop` · `GET /streams/sessions` · media ของ `playbackUrl` |
| แจ้งเตือน | `GET /notifications` · `GET /notifications/unread-count` · `PATCH /notifications/{id}/read` · `POST /notifications/read-all` · `POST/GET /notifications/push-tokens` · `DELETE /notifications/push-tokens/{token}` |

endpoint อื่นทุกตัวของเว็บ (แดชบอร์ด, แผนที่, ใบงานของเว็บ `/work-orders`, ภาพย้อนหลัง, ผู้ใช้ ฯลฯ) ⇒ 403 แม้จะมีสิทธิ์ตรงกัน:

```json
{
  "statusCode": 403,
  "code": "FORBIDDEN",
  "message": "ไม่มีสิทธิ์ใช้งานส่วนนี้",
  "correlationId": "57aa67e6-c00e-4591-92ab-ae0104c58dfe"
}
```

ต้องการข้อมูลเพิ่ม ⇒ ขอทีม backend เพิ่ม endpoint ใต้ `/api/mobile/*` (และสิทธิ์ของหัวหน้าทีมผ่าน data migration) ไม่เรียก endpoint ของเว็บตรง

## 11. ตาราง error code ที่แอปต้องรู้จัก

| HTTP | code | ที่ไหน |
|---|---|---|
| 400 | `VALIDATION_FAILED` | ทุก endpoint ที่รับ body / query |
| 400 | `INVALID_CURRENT_PASSWORD` · `PASSWORD_NOT_SET` | `/auth/change-password` |
| 401 | `UNAUTHORIZED` | ทุก endpoint ที่ต้อง login |
| 401 | `INVALID_CREDENTIALS` · `ACCOUNT_LOCKED_TEMPORARY` · `ACCOUNT_DISABLED` | `/auth/login` (`ACCOUNT_DISABLED` เกิดกับ `/auth/azure` ได้) |
| 401 | `SSO_TOKEN_INVALID` · `SSO_ACCOUNT_NOT_FOUND` | `/auth/azure` |
| 401 | `REFRESH_INVALID` · `REFRESH_RACE` · `DEVICE_REVOKED` | `/auth/refresh` |
| 403 | `MOBILE_ROLE_NOT_ALLOWED` | `/auth/login`, `/auth/azure` |
| 403 | `PASSWORD_LOGIN_DISABLED` · `SSO_DISABLED` | `/auth/login` · `/auth/azure` |
| 403 | `FORBIDDEN` | endpoint ที่หัวหน้าทีมใช้ไม่ได้ |
| 403 | `STREAMING_DISABLED` · `DEVICE_STREAM_DISABLED` | `/streams/live` |
| 404 | `NOT_FOUND` | `/mobile/jobs/{id}` |
| 404 | `DEVICE_NOT_FOUND` | `/streams/live` |
| 404 | `STREAM_NOT_FOUND` | `/streams/{token}/stop` ของคนอื่น · media ของ session ที่ปิดแล้ว |
| 404 | `USER_DEVICE_NOT_FOUND` | `/auth/devices/{id}` · `POST /notifications/push-tokens` |
| 404 | `NOTIFICATION_NOT_FOUND` | `PATCH /notifications/{id}/read` |
| 404 | `PUSH_TOKEN_NOT_FOUND` | `DELETE /notifications/push-tokens/{token}` |
| 429 | `TOO_MANY_REQUESTS` | `/auth/login`, `/auth/azure`, `/auth/refresh` |
| 429 | `STREAM_QUOTA_EXCEEDED` | `/streams/live` |
| 502 | `STREAM_START_FAILED` | `/streams/live` |
