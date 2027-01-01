# Mobile API สำหรับแอปหัวหน้าทีม

เอกสารนี้อธิบาย API ที่แอปมือถือของหัวหน้าทีม (role `TEAM_LEADER`) เรียกใช้ ตัวอย่าง JSON ทุกตัวได้จากการเรียกจริงบนเครื่อง dev หรือจาก integration test โดยตัด token ให้สั้นลงอย่างเดียว schema ของทุกฟิลด์ดูได้ใน Swagger `/api/docs` แท็ก `auth`, `mobile`, `streams` และ `notifications`

> การผูกเครื่อง, PIN และการกู้บัญชีเองอยู่ในเอกสารแยก API อยู่ใน [device-binding-pin.md](device-binding-pin.md) และลำดับการใช้งานอยู่ใน [device-binding-flows.md](device-binding-flows.md) แอปเวอร์ชันก่อนวันที่ 2026-12-15 ใช้กับ server นี้ไม่ได้ เพราะ login ที่ส่ง `device` ได้ `bindingTicket` แทน token รายการที่เปลี่ยนทั้งหมดอยู่ต้น device-binding-pin.md

## 1. พื้นฐาน

| เรื่อง | ค่า |
|---|---|
| Base URL | `https://<host ของเว็บ>/api` บนเครื่อง dev ใช้ `http://<IP เครื่อง dev>:3000/api` |
| Header | ส่ง `Authorization: Bearer <accessToken>` ทุก endpoint ยกเว้น login, refresh และ logout และส่ง `Content-Type: application/json` |
| refresh token | ส่งทาง header `x-refresh-token` หรือ body `{ "refreshToken": "…" }` เฉพาะ `/auth/refresh`, `/auth/logout` และ `/auth/change-password` แอปไม่ใช้ cookie ยกเว้นใน WebView ของคู่มือกล้อง (หัวข้อ 5.4) |
| JSON | camelCase และ UTF-8 |
| id | id ทุกตัวเป็น string เช่น `"7"`, `"101"` แม้ค่าจะเป็นตัวเลข ให้เก็บเป็น string อย่าแปลงเป็น int |
| เวลา | ISO-8601 แบบ UTC ลงท้ายด้วย `Z` แอปแปลงเป็นเวลาไทย (Asia/Bangkok) เองตอนแสดง |
| enum | เป็นตัวเลข ดูตารางในหัวข้อที่ใช้ค่านั้น |
| รายการแบ่งหน้า | `{ "data": [...], "page": 1, "pageSize": 20, "total": 8 }` โดย `pageSize` สูงสุด 100 |
| Error | `{ "statusCode", "code", "message", "details"?, "correlationId" }` |

### 1.1 การจัดการ error

- ใช้ `code` ตัดสินใจเสมอ อย่าใช้ `message`
- `message` เป็นภาษาไทย แสดงให้ผู้ใช้เห็นได้ทันที
- เวลาแจ้งปัญหาให้ทีม backend ให้แนบ `correlationId` มาด้วย ทีม backend ใช้ค่านี้ค้น log ได้ทันที
- `400 VALIDATION_FAILED` หมายถึง body หรือ query ผิดรูปแบบ `details.messages` เป็นรายการข้อความภาษาอังกฤษไว้ใช้ debug ไม่ต้องแสดงให้ผู้ใช้เห็น
- `429 TOO_MANY_REQUESTS` หมายถึงส่งคำขอถี่เกินไป ให้รอตาม `details.retryAfterSeconds` หรือ header `Retry-After` ขีดจำกัดต่อ IP คือ login 60 ครั้งต่อนาที และ refresh 120 ครั้งต่อนาที ขีดจำกัดของผูกเครื่อง, PIN และกู้บัญชีเองอยู่ใน device-binding-pin.md หัวข้อ 12 ค่าทั้งหมดตั้งที่ server ได้

```json
{
  "statusCode": 404,
  "code": "NOT_FOUND",
  "message": "ไม่พบใบงาน",
  "correlationId": "ce8c1ae2-97a4-4f8b-be9a-b3545c3123a9"
}
```

### 1.2 ฟิลด์ที่ติดป้าย _อาจเปลี่ยน_

ฟิลด์เหล่านี้มาจากระบบ Booking ซึ่งยังไม่ส่ง spec จริงมา ตอนนี้ระบบใช้รูปแบบข้อมูล v1 ของเราและข้อมูลจำลอง ชื่อฟิลด์ใน API ของเราจะไม่เปลี่ยน แต่ความหมายหรือรูปแบบค่าอาจเปลี่ยนเมื่อได้ spec แอปจึงไม่ควร parse ค่าเหล่านี้ ให้แสดงตามที่ได้รับ

## 2. เข้าสู่ระบบครั้งแรก

### 2.1 installationId

- ตอนเปิดแอปครั้งแรกหลังติดตั้ง แอปสร้าง UUID v4 หนึ่งตัวแล้วเก็บไว้ถาวร ค่านี้ไม่เปลี่ยนจนกว่าผู้ใช้จะลบแอป ไม่รวม installationId, device.id, key alias และสถานะเปิดใช้ biometric ใน backup/restore ข้ามเครื่อง เมื่อติดตั้งใหม่ให้สร้าง installationId และ key ใหม่แล้วผูกเครื่องอีกครั้ง
- ส่งค่าเดิมทุกครั้งที่ login และตอนลงทะเบียน push token
- server ใช้ค่านี้ระบุเครื่อง (`/auth/devices`) การ login ซ้ำบนเครื่องเดิมจะใช้แถวเดิม ถ้าเครื่องนั้นเคยถูกเพิกถอน การ login ใหม่จะเปิดใช้เครื่องนั้นอีกครั้ง

### 2.2 ดูว่าเปิดวิธี login แบบไหนไว้

`GET /auth/config` เรียกได้โดยไม่ต้องมี token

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

- ถ้า `passwordLogin.enabled` เป็น `false` ให้ซ่อนช่องรหัสผ่าน เพราะ `/auth/login` จะตอบ 403 `PASSWORD_LOGIN_DISABLED`
- ถ้า `sso.enabled` เป็น `false` ให้ซ่อนปุ่ม Microsoft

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

- แอปต้องส่ง `device` ทุกครั้ง ถ้าไม่มี `device` server จะถือว่าเป็นการ login จากเว็บ ซึ่งตอบเป็น cookie และไม่ส่ง `refreshToken` มา token แบบนั้นเรียก endpoint ของแอปไม่ได้ ได้ 403 `FORBIDDEN`
- `platform` มีค่า 1 คือ Android และ 2 คือ iOS ส่วน `deviceName` ไม่บังคับ ยาวได้ไม่เกิน 100 ตัวอักษร ถ้าไม่ส่ง server จะใช้ชื่อเดิม

ตอบ 200 ยังไม่ได้ token:

```json
{
  "bindingTicket": "FnU7iMdXXPBhkZTGvEEJ…",
  "expiresIn": 600,
  "boundDevices": [],
  "pinSet": false
}
```

- แอปต้องผูกเครื่องก่อนจึงได้ token ความหมายของแต่ละฟิลด์อยู่ใน device-binding-pin.md หัวข้อ 2 และการผูกเครื่องอยู่ในหัวข้อ 3
- บัญชีที่ยังไม่เปิดใช้งานไม่มีรหัสผ่าน จึง login ไม่ผ่าน ให้ไปหน้าเปิดใช้งานตาม device-binding-pin.md หัวข้อ 9

| HTTP | code | แอปทำอะไร |
|---|---|---|
| 401 | `INVALID_CREDENTIALS` | แสดง `message` ("ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง") ถ้าใส่ผิด 3 ครั้งติดกัน บัญชีจะถูกล็อก 15 นาที |
| 401 | `ACCOUNT_LOCKED_TEMPORARY` | แสดง `message` จำนวนนาทีที่ต้องรออยู่ใน `details.retryAfterMinutes` |
| 401 | `ACCOUNT_DISABLED` | แสดง `message` ผู้ดูแลระงับบัญชีนี้ไว้ |
| 403 | `MOBILE_ROLE_NOT_ALLOWED` | บัญชีนี้ไม่ใช่หัวหน้าทีม แสดง `message` ("แอปนี้สำหรับหัวหน้าทีม ใช้งานบทบาทอื่นผ่านเว็บ") |
| 403 | `PASSWORD_LOGIN_DISABLED` | ระบบปิด login ด้วยรหัสผ่าน ให้ใช้ Microsoft แทน |
| 429 | `TOO_MANY_REQUESTS` | รอตาม `retryAfterSeconds` |

### 2.4 Login ด้วย Microsoft (Entra SSO)

1. ใช้ MSAL ของ Android หรือ iOS กับ `clientId` และ `authority` จาก `/auth/config` แอปใช้ app registration ตัวเดียวกับเว็บ
2. ขอ scope `openid profile email` แล้วใช้ id token ที่ได้ อย่าใช้ access token ของ Microsoft
3. เรียก `POST /auth/azure`

```json
{
  "idToken": "<id_token จาก MSAL>",
  "device": { "installationId": "5d1fa68b-4965-4746-9bb4-f46812797dba", "platform": 1, "deviceName": "Pixel 8" }
}
```

- server ตอบ 200 ด้วยรูปแบบเดียวกับ `/auth/login` ทุกฟิลด์ (ได้ `bindingTicket` แล้วผูกเครื่องต่อ) บัญชีที่มี Microsoft ไม่ต้องขอเปิดใช้งาน
- ผู้ดูแลต้องสร้างบัญชีในระบบไว้ก่อนจากหน้า "ผู้ใช้จาก Entra" ถ้าไม่มีบัญชี server ตอบ 401 `SSO_ACCOUNT_NOT_FOUND` ถ้าบัญชีถูกระงับ server ตอบ 401 `ACCOUNT_DISABLED`
- บัญชีที่ถูกล็อกเพราะใส่รหัสผ่านผิดยัง login ด้วย Microsoft ได้
- ถ้า id token ไม่ผ่านการตรวจ เช่น หมดอายุ ผิด tenant หรือผิด audience server ตอบ 401 `SSO_TOKEN_INVALID` ถ้าระบบปิด SSO server ตอบ 403 `SSO_DISABLED`
- หากผู้ดูแลปิด SSO ของบัญชี server ตอบ 403 `SSO_DISABLED_FOR_USER` ผู้ใช้ที่มีรหัสผ่านยัง login ด้วย `/auth/login` ได้ และเครื่องที่ผูกแล้วใช้ PIN หรือ biometric ที่เปิดไว้ได้ตามปกติ
- ถ้า role ไม่ใช่หัวหน้าทีม server ตอบ 403 `MOBILE_ROLE_NOT_ALLOWED`

งานฝั่ง Azure เป็นหน้าที่ของผู้ดูแล app registration ไม่ใช่ทีม mobile ผู้ดูแลเปิด app registration ของเว็บ เข้าเมนู Authentication แล้วกด Add a platform:
- Android: ใส่ package name และ signature hash ของ keystore ที่ใช้ build โดย debug กับ release ใช้ hash คนละตัว
- iOS: ใส่ bundle ID
- redirect URI ที่ MSAL ใช้คือ `msauth://<package>/<hash>` สำหรับ Android และ `msauth.<bundle id>://auth` สำหรับ iOS ค่าต้องตรงกับที่ลงทะเบียนไว้

### 2.5 ผูกเครื่อง, PIN และกู้บัญชีเอง

เนื้อหาส่วนนี้อยู่ใน [device-binding-pin.md](device-binding-pin.md):
- ผูกเครื่อง `POST /auth/device-binding` หัวข้อ 3
- สร้าง key และลายเซ็น หัวข้อ 4
- เปิดใช้งานบัญชีครั้งแรก หัวข้อ 9

ลำดับการใช้งานของแต่ละกรณีอยู่ใน [device-binding-flows.md](device-binding-flows.md)

## 3. Token

### 3.1 อายุ

| token | อายุ | หมายเหตุ |
|---|---|---|
| access token (JWT) | 15 นาที | ใช้กับทุก endpoint มี claim `did` เป็น id ของเครื่อง และ `deviceSessionVersion` สำหรับตรวจ session ของอุปกรณ์โดย server |
| refresh token | 30 วัน | ตั้งค่าที่ server ได้ด้วย env `REFRESH_TOKEN_TTL_HOURS_DEVICE` หน่วยเป็นชั่วโมง อายุเป็นแบบ sliding สำหรับ session ระหว่างเปิดแอป ผู้ใช้เปิดแอปใหม่ด้วย PIN หรือ biometric ตามที่เลือก |

### 3.2 ต่ออายุ

`POST /auth/refresh` ส่ง header `x-refresh-token: <refreshToken>` โดยไม่มี body แล้ว server ตอบ 200:

```json
{
  "accessToken": "eyJhbGciOi…",
  "refreshToken": "9f2c4b…",
  "user": { "id": "7", "username": "teamleader1", "firstName": "สมหญิง", "lastName": "รักงาน", "email": null, "roleCode": "TEAM_LEADER", "roleName": "หัวหน้าทีม", "permissions": ["tracking:view", "work-orders:read", "booking:read", "devices:read", "streaming:view-live", "notifications:read"] }
}
```

- refresh token เปลี่ยนเป็นตัวใหม่ทุกครั้งที่ refresh ให้แทนตัวเดิมในหน่วยความจำก่อนใช้ access token ใหม่ ตัวเก่าใช้ไม่ได้อีก เมื่อปิดแอปให้ทิ้ง token และเปิดใหม่ด้วย PIN หรือ biometric
- ส่งคำขอ refresh ทีละคำขอเท่านั้น โดยใช้ lock หรือ single-flight ในแอป คำขออื่นที่ได้ 401 ระหว่างนั้นให้รอผล แล้ว retry ด้วย access token ใหม่
- ถ้าส่ง token เก่าซ้ำภายใน 10 วินาทีหลังเปลี่ยน server ตอบ 401 `REFRESH_RACE` กรณีนี้ไม่มีผลเสีย ให้รอผล refresh ที่กำลังทำอยู่

```json
{
  "statusCode": 401,
  "code": "REFRESH_RACE",
  "message": "session ถูกต่ออายุจากอีกแท็บพร้อมกัน ลองใหม่",
  "correlationId": "f58ee6fd-703b-486c-a8a1-c2a6beab8cf7"
}
```

- ถ้าส่ง token เก่าซ้ำหลัง 10 วินาที server จะถือว่า token รั่ว แล้วยกเลิก session ทุกเครื่องของบัญชีนี้และตอบ 401 `REFRESH_INVALID`

### 3.3 Error ของ session และอุปกรณ์

| เกิดที่ | code | แอปทำอะไร |
|---|---|---|
| endpoint ใดก็ได้ | `UNAUTHORIZED` | access token หมดอายุหรือไม่ได้ส่งมา ให้ refresh หนึ่งครั้งแล้ว retry คำขอเดิม ถ้า refresh ไม่ผ่าน ให้ทำตาม error ของ refresh ด้านล่าง |
| `/auth/refresh` | `REFRESH_RACE` | มี refresh อื่นกำลังทำอยู่ ให้รอผลนั้น ไม่ต้องไปหน้า login |
| `/auth/refresh` | `REFRESH_INVALID` | token หมดอายุ, logout ไปแล้ว, ถูกยกเลิก หรือถูกใช้ซ้ำ ให้ล้าง token กลับหน้า PIN/biometric ถ้ายังมี binding และ key ในเครื่อง |
| endpoint ที่ใช้ token ของเครื่อง / `/auth/refresh` | `DEVICE_SESSION_REVOKED` | session ก่อนผูกเครื่องซ้ำหรือก่อนล็อก PIN ถูกยกเลิก ให้ล้าง token แล้วกลับหน้า PIN/biometric ถ้า key ใช้ไม่ได้จึงผูกเครื่องใหม่ |
| endpoint ที่ใช้ token ของเครื่อง / `/auth/refresh` | `DEVICE_PIN_LOCKED` (HTTP 423) | เครื่องนี้ถูกล็อกเพราะใส่ PIN ผิดครบ 5 ครั้ง ล้าง token ปิดภาพสดและ socket คง device.id กับ key สำหรับกู้ PIN แล้วไป flow 3 ห้าม refresh ซ้ำ |
| endpoint ใดก็ได้ที่ใช้ token จาก SSO | `SSO_SESSION_REVOKED` | ผู้ดูแลปิด SSO ให้ล้าง access token และ refresh token ของ Bodycam คง `device.id` และ key ที่ผูกไว้ทั้งหมด ถ้าเครื่องยังผูกอยู่ให้กลับไปหน้าใส่ PIN หรือ biometric |
| `/auth/refresh` | `DEVICE_REVOKED` | เครื่องนี้ถูกเพิกถอน ไม่ได้ผูกแล้ว บัญชีถูกระงับ / ลบ หรือบัญชีไม่ได้เป็นหัวหน้าทีมแล้ว ให้ล้าง token แสดง `message` แล้วไปหน้า login |
| endpoint ใดก็ได้ที่ใช้ token ของเครื่อง | `DEVICE_REVOKED` | เครื่องนี้ถูกเพิกถอน (ผู้ดูแลยกเลิก, ยกเลิกจากเครื่องอื่น, ผูกเครื่องใหม่แทน) ไม่ได้ผูกแล้ว (ผู้ดูแลรีเซ็ตการเข้าใช้) หรือบัญชีถูกระงับ / ลบ server ตอบทันทีแม้ access token ยังไม่หมดอายุ ให้ล้าง token แสดง `message` แล้วไปหน้า login ไม่ต้อง refresh (แอปที่ refresh เมื่อได้ 401 ก็จะได้ `DEVICE_REVOKED` จาก refresh แล้วไปหน้า login เหมือนกัน) |

```json
{
  "statusCode": 401,
  "code": "UNAUTHORIZED",
  "message": "ยังไม่ได้เข้าสู่ระบบ",
  "correlationId": "a7412ee4-9f6a-497a-8b25-284a56e4ac12"
}
```

### 3.4 PIN และกู้บัญชี

เรื่องเหล่านี้อยู่ใน [device-binding-pin.md](device-binding-pin.md):
- เปิดแอปด้วย PIN หัวข้อ 5 และ Face ID / biometric แบบเลือกเปิดใช้เอง หัวข้อ 5.1
- เปลี่ยน PIN หัวข้อ 6
- กู้ PIN หัวข้อ 7
- ยกเลิกเครื่องที่ไม่ใช่ของคุณ หัวข้อ 8
- ลืมรหัสผ่าน หัวข้อ 10

### 3.5 ออกจากระบบ

`POST /auth/logout` ส่ง header `x-refresh-token` แล้ว server ตอบ 204 โดยไม่มี body
- server ยกเลิก refresh token ตัวนั้นและตัด socket ของเครื่องนี้ แอปจะได้ `session:revoked` scope `device` ก่อน socket หลุด
- เครื่องที่ผูกแล้วยังผูกอยู่และเก็บ push token ไว้ (ยังได้รับรหัสยืนยันและแจ้งเตือนความปลอดภัย) เปิดแอปครั้งต่อไปใช้ PIN หรือ biometric ที่เปิดไว้ได้ ถ้าต้องการถอดเครื่องออกจากบัญชีจริงให้ใช้ `DELETE /auth/devices/{id}`
- แอปล้าง token ในเครื่องทุกครั้ง แม้เรียก logout ไม่สำเร็จ เช่น ตอนไม่มีเน็ต
- access token ที่ออกไปแล้วยังเรียก REST ได้จนหมดอายุ ซึ่งไม่เกิน 15 นาที แอปต้องทิ้ง access token เองเมื่อ logout
- ล้าง cookie ของ WebView ที่ใช้เปิดคู่มือกล้องด้วย ([camera-guide.md](camera-guide.md) ข้อ 7) server ล้างแทนไม่ได้

หลัง logout ถ้าส่ง refresh token เดิมจะได้:

```json
{
  "statusCode": 401,
  "code": "REFRESH_INVALID",
  "message": "session หมดอายุหรือถูกยกเลิก ให้เข้าสู่ระบบใหม่",
  "correlationId": "cabe053f-82fc-4f07-82ea-b2d1bd1cf922"
}
```

### 3.6 เปลี่ยนรหัสผ่าน

`POST /auth/change-password` ส่ง `Authorization` และ header `x-refresh-token` พร้อม body `{ "oldPassword": "…", "newPassword": "…" }` แล้ว server ตอบ 204
- เครื่องอื่นของบัญชีนี้จะหลุดทั้งหมด เครื่องนี้ใช้งานต่อได้ แอปต้องส่ง `x-refresh-token` เพื่อให้ server รู้ว่าเครื่องไหนคือเครื่องปัจจุบัน
- error ที่อาจได้คือ 400 `INVALID_CURRENT_PASSWORD`, 400 `PASSWORD_NOT_SET` และ 423 `ACCOUNT_LOCKED_TEMPORARY` (นาทีที่ต้องรออยู่ใน `details.retryAfterMinutes`) บัญชีที่ login ด้วย Microsoft ไม่มีรหัสผ่าน แอปจึงซ่อนเมนูนี้ได้เมื่อ `user.hasPassword` เป็น `false`
- รหัสเดิมผิดนับรวมกับการล็อกของ login (ผิด 3 ครั้งล็อก 15 นาที) ระหว่างล็อกจะไม่ตรวจรหัสและตอบ 423 ทันที
- เปลี่ยนสำเร็จล้างรหัสตั้งค่าของเว็บที่ค้างอยู่ด้วย ไม่กระทบแอปหรือการผูกเครื่อง

### 3.7 ข้อมูลผู้ใช้ปัจจุบัน

`GET /auth/me` ตอบ object `user` แบบเดียวกับตอน login object `user` ทุกจุดมี `hasPassword` (boolean) บอกว่าบัญชีมีรหัสผ่านหรือไม่

## 4. ทะเบียนเครื่อง (`/auth/devices`)

รายการเครื่องที่บัญชีนี้เคย login จากแอป ใช้ทำหน้า "อุปกรณ์ของฉัน" และเปิดหรือปิดแจ้งเตือนรายเครื่อง แอปหาแถวของเครื่องตัวเองได้จาก `installationId`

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
      "boundAt": "2026-12-15T15:07:49.960Z",
      "pinLocked": false,
      "biometricEnabled": false,
      "lastSeenAt": "2026-12-02T14:05:26.867Z",
      "createdAt": "2026-12-02T14:05:26.848Z"
    }
  ]
}
```

- `boundAt` เป็น `null` เมื่อเครื่องยังไม่ผูก (login ค้างไว้ไม่ได้ผูก หรือถูกยกเลิก) · `pinLocked` เป็น `true` เมื่อใส่ PIN ผิดครบ 5 ครั้ง · `biometricEnabled` เป็น `true` เมื่อ server มี biometric key ของเครื่องนี้ ให้เปิดหรือปิดด้วย `/auth/biometric/enable` และ `/auth/biometric/disable`

`PATCH /auth/devices/{id}` ส่ง body `{ "deviceName"?: string ≤ 100, "pushEnabled"?: boolean }` แล้ว server ตอบแถวที่แก้แล้ว

```json
{
  "id": "1",
  "installationId": "5d1fa68b-4965-4746-9bb4-f46812797dba",
  "platform": 1,
  "deviceName": "Pixel 8 (งาน)",
  "pushEnabled": true,
  "isRevoked": false,
  "boundAt": "2026-12-15T15:07:49.960Z",
  "pinLocked": false,
  "biometricEnabled": false,
  "lastSeenAt": "2026-12-02T14:05:26.867Z",
  "createdAt": "2026-12-02T14:05:26.848Z"
}
```

- ถ้าตั้ง `pushEnabled: false` เครื่องนี้จะไม่ได้รับ push ใบงาน แต่กล่องข้อความยังได้รายการตามปกติ รหัสยืนยันและแจ้งเตือนความปลอดภัยยังส่งมาที่เครื่องที่ผูกไว้เสมอ

`DELETE /auth/devices/{id}` ใช้เพิกถอนเครื่อง เช่น ผู้ใช้ทำเครื่องหายแล้วสั่งจากเครื่องใหม่

```json
{ "id": "1", "revoked": true, "revokedSessions": 1, "revokedPushTokens": 1 }
```

- เครื่องที่ถูกเพิกถอนจะหลุด socket ทันทีพร้อม `session:revoked` scope `device` ทุกคำขอถัดไปที่ใช้ token เดิม (รวม refresh) ได้ 401 `DEVICE_REVOKED` ต่อ socket ใหม่ไม่ได้ ภาพสดที่เปิดอยู่หยุดที่ segment ถัดไป (404 `STREAM_NOT_FOUND`) และเครื่องนั้นจะไม่ได้รับ push อีก
- ผู้ดูแลยกเลิกเครื่องได้จากหน้าผู้ใช้ระบบ ผลเหมือนกัน แต่ `reason` ของ `session:revoked` คือ "ผู้ดูแลยกเลิกเครื่องนี้แล้ว"
- ถ้า `{id}` ไม่ใช่เครื่องของตัวเอง server ตอบ 404 `USER_DEVICE_NOT_FOUND`

## 5. งานของหัวหน้าทีม (`/mobile/*`)

endpoint กลุ่มนี้ใช้ได้เฉพาะบัญชีหัวหน้าทีม และต้องใช้ token ที่ได้จากเครื่องที่ผูกไว้ (ผูกเครื่องหรือ login ด้วย PIN) role อื่นหรือ token จากเว็บได้ 403 ทุกรายการแสดงเฉพาะข้อมูลของทีมตัวเอง
- ใบงานของฉัน คือใบงานของทีมที่ผู้ใช้เป็นหัวหน้าอยู่ตอนนี้ และใบงานที่ Booking ระบุผู้ใช้เป็นหัวหน้าทีม ระบบจับคู่ผู้ใช้ผ่านรหัสพนักงาน
- กล้องของฉัน คือกล้องในใบงานของฉันที่ยังไม่ปิด (`Planned` หรือ `Open`) ถ้าทีมอื่นกำลังใช้กล้องตัวนั้นในใบงาน `Open` ระบบไม่นับเป็นกล้องของเรา แม้กล้องจะอยู่ในใบงาน `Planned` ของเราด้วย
- ระบบตั้งผู้ใช้เป็นหัวหน้าทีมตอนใบงาน check-in ก่อนหน้านั้น `team` เป็น `null` แต่ผู้ใช้ยังเห็นใบงานที่ระบุชื่อตัวเอง
- ถ้ายังไม่มีทีมหรือไม่มีใบงาน server ตอบรายการว่าง ไม่ตอบ error

ค่า `status` ของใบงาน:

| ค่า | ความหมาย | แสดง |
|---|---|---|
| 6 | Planned (ยังไม่ check-in) | รอเริ่มงาน |
| 1 | Open (check-in แล้ว) | กำลังดำเนินการ |
| 2 | Closed (check-out แล้ว) | ปิดแล้ว |
| 3 | Cancelled | ยกเลิก |

UI ห้ามบอกแหล่งข้อมูล ไม่เขียนคำว่า "จาก Booking" ในสถานะหรือหัวข้อ ใช้คำว่า "Booking" ได้เฉพาะป้ายเลขอ้างอิง เช่น "เลข Booking"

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
    {
      "deviceId": "101",
      "deviceCode": "1000027",
      "name": "Bodytest",
      "kind": 1,
      "platformState": "online",
      "platformStatusFetchedAt": "2026-12-08T09:41:05.123Z",
      "lastPosition": {
        "lat": 13.7563,
        "lng": 100.5018,
        "speedKph": null,
        "heading": null,
        "recordedAt": "2026-12-08T09:40:50.000Z"
      }
    }
  ]
}
```

- `team` เป็น `null` เมื่อผู้ใช้ยังไม่ได้เป็นหัวหน้าทีมที่ active
- `cameras` คือกล้องของฉัน `kind` 1 คือกล้องหลัก และ 2 คือกล้องสำรอง ใช้ `deviceCode` ตอนขอภาพสด
- `platformState` คือสถานะของกล้อง: `online` เปิดอยู่, `offline` ปิดอยู่, `unknown` ระบบไม่รู้สถานะ เช่น ไม่ได้ข้อมูลจากกล้องนานเกินกำหนด ถ้าเป็น `null` แปลว่าบัญชีไม่มีสิทธิ์ `devices:read` ให้ซ่อนสถานะ
- `platformStatusFetchedAt` คือเวลาที่ server ได้สถานะจากระบบกล้อง ถ้าเป็น `null` แปลว่าตอนนั้นระบบกล้องไม่ตอบ server จึงใช้สถานะล่าสุดที่บันทึกไว้ ซึ่งอาจเก่ากว่าปกติ
- server ตรวจสถานะกล้องทุก 15 วินาที เมื่อกล้องของเราตัวใดเปลี่ยนสถานะ แอปจะได้ event `mobile:camera-status-changed` (หัวข้อ 7) ให้ดึง `/mobile/me` ใหม่ และดึง `/mobile/jobs/{id}` ใหม่ถ้าผู้ใช้เปิดใบงานนั้นอยู่ แอปไม่ต้อง poll
- event ส่งได้เฉพาะตอน socket ต่ออยู่ แอปจึงยังต้องดึง `/mobile/me` ใหม่ตอนเปิดหน้า ตอนกลับมาจาก background ตอน socket ต่อกลับมาใหม่ ตอนผู้ใช้ดึงรีเฟรช และตอนได้ `workorder:changed`
- `lastPosition` คือพิกัดล่าสุดที่ถูกต้องของกล้อง ใช้วางหมุดบนแผนที่ทันทีตอนเปิดหน้า ไม่ต้องรอ `gps:batch` ฟิลด์ข้างในชื่อเดียวกับจุดของ `gps:batch` (หัวข้อ 7) ถ้าเป็น `null` แปลว่ากล้องยังไม่เคยมีพิกัด หรือบัญชีไม่มีสิทธิ์ `tracking:view` · เป็นพิกัดเก่าได้ เช่น กล้องปิดหรืออยู่ในอาคาร ให้ดูอายุจาก `recordedAt` แล้วแสดงหมุดจางหรือบอกเวลาเมื่อเก่าเกินที่แอปกำหนด · เมื่อได้ `gps:batch` ใช้จุดที่ `recordedAt` ใหม่กว่าเท่านั้น
- `availableActions` ใน `/mobile/jobs/{id}` ไม่ได้ดูสถานะกล้อง ถ้า `platformState` เป็น `offline` การขอภาพสดมักไม่สำเร็จ แอปควรปิดปุ่มดูภาพสดหรือเตือนผู้ใช้ก่อน
- `employeeRef` คือรหัสพนักงานที่ผู้ดูแลผูกไว้ ถ้าเป็น `null` แปลว่ายังไม่ผูก ใบงานที่ระบุชื่อหัวหน้าทีมจะไม่มาถึงบัญชีนี้ ให้ผู้ใช้แจ้งผู้ดูแล _อาจเปลี่ยน_

### 5.2 `GET /mobile/jobs?status=&page=&pageSize=`

- `status` มีค่า `planned`, `open` และ `recent` ถ้าไม่ส่ง server ตอบทั้ง `planned` และ `open` โดยเรียง `open` ไว้ก่อน ส่วน `recent` คือใบงานที่ปิดหรือยกเลิกภายใน 7 วัน
- `planned` เรียงตามเวลาเริ่มตามแผนจากเก่าไปใหม่ `open` เรียงตามเวลา check-in จากใหม่ไปเก่า และ `recent` เรียงตามเวลาปิดจากใหม่ไปเก่า
- endpoint นี้ไม่บันทึก audit แอปเรียกบ่อยได้

`GET /mobile/jobs?page=1&pageSize=20` ตัวอย่างนี้ตัดเหลือ 2 แถวจากทั้งหมด 8 แถว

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
| `workOrderId` | id ใบงานในระบบนี้ ใช้เรียกรายละเอียดและทำ deep link |
| `workOrderNo` | เลขใบงานของระบบนี้ รูปแบบ `WO-YYYYMM-NNNNN` |
| `title`, `externalJobNo` (เลข Booking), `doNo`, `shNo`, `site` | _อาจเปลี่ยน_ และ `site` เป็น `null` ได้ |
| `plannedStartAt`, `plannedEndAt` | ช่วงเวลาตามแผน _อาจเปลี่ยน_ และเป็น `null` ได้ |
| `checkInAt`, `checkOutAt` | เวลา check-in และ check-out ที่ทำในแอป Booking |
| `cameras` | กล้องที่ใบงานจองไว้และระบบรู้จัก |

### 5.3 `GET /mobile/jobs/{id}`

`{id}` คือ `workOrderId` จากรายการ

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
    {
      "deviceId": "101",
      "deviceCode": "1000027",
      "name": "Bodytest",
      "kind": 1,
      "platformState": "online",
      "platformStatusFetchedAt": "2026-12-08T09:41:05.123Z",
      "availableActions": ["viewLive"]
    }
  ],
  "sessions": []
}
```

- object `booking` ทั้งหมด _อาจเปลี่ยน_ ค่า `booking.status` มี 1 Planned, 2 Confirmed, 3 InProgress, 4 Completed, 5 Cancelled และ 9 Unknown ส่วน `rawStatus` เป็นค่าดิบจาก Booking อย่าใช้ค่านี้ตัดสินใจ ให้ใช้ `status` ของใบงานแทน
- ถ้า `cameras[].availableActions` มี `viewLive` ให้แสดงปุ่มดูภาพสด ถ้าไม่มี แปลว่ากล้องไม่อยู่ในความดูแลของทีมตอนนี้ กล้องปิดการดูภาพ หรือระบบปิดภาพสดไว้
- `platformState` และ `platformStatusFetchedAt` มีความหมายเหมือนใน `/mobile/me` (หัวข้อ 5.1) และมีให้ทุกกล้องของใบงาน รวมกล้องที่ไม่มี `viewLive`
- `sessions` คือช่วงที่กล้องเปิดใช้ในใบงานนี้ แต่ละรายการมี `deviceCode`, `startedAt` และ `endedAt` ตอนนี้ค่านี้ว่างเสมอ จนกว่าระบบจับคู่ช่วงใช้กล้องกับใบงานจะเสร็จ
- การเรียกแต่ละครั้งบันทึก audit `VIEW_WORK_ORDER` ให้เรียกเมื่อผู้ใช้เปิดหน้า ไม่ต้อง poll
- ถ้าใบงานอยู่นอก scope ไม่มีอยู่ หรือ id ผิดรูปแบบ server ตอบ 404

```json
{
  "statusCode": 404,
  "code": "NOT_FOUND",
  "message": "ไม่พบใบงาน",
  "correlationId": "ce8c1ae2-97a4-4f8b-be9a-b3545c3123a9"
}
```

### 5.4 คู่มือกล้อง (`POST /mobile/camera-guide/ticket`)

คู่มือกล้อง MPT230 เป็นหน้าเว็บที่แอปเปิดเต็มจอใน WebView ผู้ใช้ไม่ต้อง login ซ้ำ แอปขอ ticket อายุสั้นด้วย access token แล้วเปิด `url` ที่ได้ server ตั้ง cookie ให้ WebView และพาไปหน้าคู่มือเอง

`POST /mobile/camera-guide/ticket` ไม่ต้องส่ง body server ตอบ 201:

```json
{
  "url": "/api/camera-guide/open?ticket=1FAX7CEj…",
  "expiresIn": 60
}
```

- `url` เป็น path ที่ขึ้นต้นด้วย `/api` ให้ต่อกับ host แบบเดียวกับ `playbackUrl` (หัวข้อ 6.1) เช่น เรียก API ที่ `https://<host>/api` ให้เปิด `https://<host>` + `url`
- `expiresIn` คืออายุของ `url` เป็นวินาที
- `url` ใช้เป็นสิทธิ์เปิดคู่มือในตัว ไม่ต้องใส่ `Authorization` ห้ามเก็บไว้ใช้ซ้ำ ห้ามแชร์ และห้ามเขียนลง log รวมถึง log ของ HTTP client และ crash report
- การขอแต่ละครั้งบันทึก audit `OPEN_CAMERA_GUIDE` ให้ขอเมื่อผู้ใช้เปิดเมนู ไม่ต้องขอล่วงหน้า

ขั้นตอนในแอป การตั้งค่า WebView การนำทาง การล้าง cookie และโค้ดตัวอย่าง อยู่ใน [camera-guide.md](camera-guide.md)

#### Error

| HTTP | code | เมื่อไรและแอปทำอะไร |
|---|---|---|
| 401 | `UNAUTHORIZED` | access token หมดอายุตอนขอ ticket ให้ refresh แล้วขอใหม่ |
| 401 | `DEVICE_REVOKED`, `DEVICE_SESSION_REVOKED`, `SSO_SESSION_REVOKED` | เครื่องหรือ session ใช้ไม่ได้แล้ว ทำตามหัวข้อ 3.3 |
| 423 | `DEVICE_PIN_LOCKED` | เครื่องถูกล็อกเพราะใส่ PIN ผิดครบ 5 ครั้ง ทำตามหัวข้อ 3.3 |
| 403 | `FORBIDDEN` | token ไม่ได้มาจากเครื่องที่ผูกไว้ หรือบัญชีไม่มีสิทธิ์ดูข้อมูลกล้อง ให้แสดง `message` |
| 401 (ใน WebView) | `CAMERA_GUIDE_TICKET_INVALID` | ticket หมดอายุหรือไม่ถูกต้อง หรือบัญชีกับเครื่องใช้ไม่ได้แล้ว ให้ขอ ticket ใหม่ |
| 404 หรือ 5xx (ใน WebView) | ไม่มี | server เปิดคู่มือไม่ได้ในขณะนั้น คำตอบอาจเป็นหน้า HTML ให้แสดงข้อผิดพลาดของแอปพร้อมปุ่มลองใหม่ |

```json
{
  "statusCode": 401,
  "code": "CAMERA_GUIDE_TICKET_INVALID",
  "message": "ลิงก์เปิดคู่มือใช้ไม่ได้หรือหมดอายุแล้ว เปิดคู่มือกล้องใหม่อีกครั้ง",
  "correlationId": "c4ecc95f-e079-499f-9e91-22cf4bffc68f"
}
```

## 6. ภาพสด

ขั้นตอนคือขอภาพ เล่น HLS แล้วปิดภาพเมื่อผู้ใช้ออกจากหน้า

### 6.1 ขอภาพ

`POST /streams/live` ส่ง body `{ "deviceCode": "1000027" }` ไม่ต้องส่ง `channel` เพราะค่าเริ่มต้นคือ 1

server ตอบ 200 ตัวอย่างนี้มาจาก integration test:

```json
{
  "sessionToken": "7d1eQx…",
  "protocol": 1,
  "device": { "id": "92476", "deviceCode": "TEST-LIVE-WALL", "deviceName": "Test live camera" },
  "channel": 1,
  "playbackUrl": "/api/streams/7d1eQx…/playlist.m3u8?s=…",
  "idleTimeoutSeconds": 180
}
```

- `playbackUrl` เป็น path ที่ขึ้นต้นด้วย `/api` ให้ต่อหน้าด้วย base URL เดียวกับที่ใช้เรียก API โดยตัด `/api` ท้าย base ออก แล้วเปิดด้วย ExoPlayer หรือ AVPlayer เช่น เรียก API ที่ `https://<host>/api` ให้ใช้ `https://<host>` + `playbackUrl` ถ้า server อยู่ใต้ path prefix เช่น `https://<host>/psd-bwc/api` ให้ใช้ `https://<host>/psd-bwc` + `playbackUrl`
- segment ใน playlist เป็น relative URL (`segment?s=…`) player ต่อกับ URL ของ playlist เอง แอปไม่ต้องแก้ playlist
- URL นี้ใช้เป็นสิทธิ์ดูภาพในตัว ไม่ต้องใส่ `Authorization` และห้าม log หรือแชร์ URL นี้
- player ต้องดึง segment ต่อเนื่อง ถ้าไม่ดึงเกิน `idleTimeoutSeconds` วินาที server จะปิด session เอง

### 6.2 ปิดภาพ

`POST /streams/{sessionToken}/stop` ตอบ `{ "success": true }` เรียกซ้ำได้โดยไม่ error ให้เรียกเมื่อผู้ใช้ออกจากหน้าภาพสด หรือเมื่อแอปไป background

`GET /streams/sessions` ตอบ session ภาพสดของตัวเองที่ยังเปิดอยู่ ใช้เก็บกวาดหลังแอป crash แล้วสั่ง stop

```json
{ "data": [], "limit": 3 }
```

- `limit` คือจำนวนจอที่ผู้ใช้หนึ่งคนเปิดพร้อมกันได้ ค่านี้เป็น setting ของระบบ ค่าในตัวอย่างมาจาก test

### 6.3 Error

| HTTP | code | เมื่อไรและแอปทำอะไร |
|---|---|---|
| 404 | `DEVICE_NOT_FOUND` | ไม่มีกล้องนี้ หรือกล้องไม่อยู่ในความดูแลของทีมตอนนี้ |
| 403 | `STREAMING_DISABLED` | ระบบปิดการดูภาพสดไว้ |
| 403 | `DEVICE_STREAM_DISABLED` | กล้องนี้ไม่อนุญาตให้ดูภาพสด |
| 429 | `STREAM_QUOTA_EXCEEDED` | เปิดจอเกินจำนวนที่ `details.limit` กำหนด ให้ปิด session เก่าก่อน ดูรายการได้จาก `GET /streams/sessions` |
| 502 | `STREAM_START_FAILED` | ขอภาพจากระบบกล้องไม่สำเร็จ เช่น กล้องออฟไลน์หรือระบบกล้องขัดข้อง ให้แสดง `message` และให้ผู้ใช้ลองใหม่ |
| 404 (ตอนเล่น) | `STREAM_NOT_FOUND` | session ปิดแล้ว หมดอายุ หรือทีมไม่ได้ดูแลกล้องนี้แล้ว ให้แสดง "ภาพสดสิ้นสุดแล้ว" และให้ผู้ใช้กดขอใหม่ |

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

- ถ้าทีมเปลี่ยนหัวหน้าหรือใบงานปิด ภาพที่เปิดค้างอยู่จะถูกตัดภายในประมาณ 15 วินาที เพราะ server ตรวจสิทธิ์ซ้ำทุก 15 วินาทีระหว่างเล่น
- หัวหน้าทีมใช้ภาพย้อนหลัง ดาวน์โหลดวิดีโอ หรือพูดคุยผ่านกล้องไม่ได้ server ตอบ 403

## 7. Realtime (Socket.IO)

- ใช้ client Socket.IO v4 ต่อที่ host เดียวกับเว็บ namespace `/realtime` และ path `/socket.io` ซึ่งเป็นค่าเริ่มต้น
- ส่ง access token ใน `auth` เช่น `io('https://<host ของเว็บ>/realtime', { auth: { token: accessToken }, transports: ['websocket'] })`
- ถ้า token ผิดหรือหมดอายุ แอปจะได้ `connect_error` ข้อความ `unauthorized` ให้ refresh ก่อนแล้วต่อใหม่ด้วย token ใหม่ ต้องอัปเดต `auth.token` ก่อน reconnect ทุกครั้ง
- เครื่องที่ถูกเพิกถอน ไม่ได้ผูกแล้ว หรือบัญชีถูกระงับ ก็ได้ `connect_error` `unauthorized` เหมือนกัน แอปจะ refresh แล้วได้ 401 `DEVICE_REVOKED` ให้ล้าง token แล้วไปหน้า login ห้าม reconnect ซ้ำ
- socket ที่ต่ออยู่แล้วไม่หลุดเมื่อ access token หมดอายุ แต่จะหลุดเมื่อ logout เพิกถอนเครื่อง หรือระงับบัญชี
- server พาเข้า room ให้อัตโนมัติ ได้แก่ `org`, `user:{id}`, `team:{teamId}` (เมื่อเป็นหัวหน้าทีมที่ active) และ `device:{id เครื่อง}` ถ้า Booking ย้ายหัวหน้าทีม server ย้าย room ให้เอง ถ้าผู้ดูแลเปลี่ยนหรือล้างรหัสอ้างอิง Booking ของบัญชี server พาออกจาก room ของทีมเดิมทันที ทั้งสองกรณี socket ไม่หลุดและแอปไม่ต้องต่อใหม่

| event | payload | แอปทำอะไร |
|---|---|---|
| `workorder:changed` | `{ workOrderId, status, needsReview, rowVersion, change }` ค่า `change` เป็น `created`, `statusChanged` หรือ `updated` | โหลดรายการใหม่ และโหลดรายละเอียดใหม่ถ้าผู้ใช้เปิดใบงานนั้นอยู่ |
| `notification:new` | `{ notificationId, type: "team-job-created", workOrderId }` | อัปเดตตัวเลขของกล่องข้อความจาก `/notifications/unread-count` |
| `notification:new` | `{ notificationId, type: "security-notice", event }` | ดึงรายการแจ้งเตือนและจำนวน unread ใหม่ แสดงรายละเอียดการตรวจสอบบัญชี เช่น `biometric-enabled` ตามหัวข้อ 11 ใน device-binding-pin.md |
| `session:revoked` | `{ scope: "account", reason, code?, ssoVersion? }` หรือ `{ scope: "device", userDeviceId, reason, code? }` | ล้าง token แสดง `reason` แล้วไปหน้า login หรือหน้าใส่ PIN ตามสาเหตุ |
| `gps:batch` | `{ points: [{ deviceId, lat, lng, speedKph, heading, recordedAt, isValidFix }] }` | อัปเดตตำแหน่งกล้องบนแผนที่ โดยจับคู่ `deviceId` กับ `cameras[].deviceId` |
| `mobile:camera-status-changed` | ไม่มี payload | ดึง `/mobile/me` ใหม่ และดึง `/mobile/jobs/{id}` ใหม่ถ้าผู้ใช้เปิดใบงานนั้นอยู่ |

- `scope: "account"` ใช้เมื่อผู้ดูแลระงับบัญชี ลบบัญชี ตั้งรหัสผ่านใหม่ หรือปิด SSO รายบัญชี
- `code` เป็นค่าเสริม ปัจจุบันมี `"password-changed"`, `"password-setup"` และ `"sso-disabled"` กรณี `"sso-disabled"` (ผู้ดูแลปิด SSO หรือเปลี่ยนบัญชี Microsoft ที่เชื่อม) event ส่งเฉพาะ Session จาก SSO (รวม Session รุ่นเก่าที่ไม่ทราบวิธี login) ให้ล้างเฉพาะ token ของ Bodycam คง `device.id`, installation ID และ key ที่ผูกไว้ทั้งหมดเพื่อให้ login ด้วย PIN หรือ biometric ได้ต่อ
- `scope: "device"` หมายถึงตัดเฉพาะเครื่องเดียว ให้ตรวจว่า `userDeviceId` ตรงกับ `device.id` ที่ได้ตอน login ถ้า `code` เป็น `pin-locked` ให้ไป flow 3 และคง key ไว้ ถ้า `device-rebound` ให้จบ session เก่าแล้วตรวจ key/binding ใหม่ ถ้าไม่มี `code` ให้ใช้เหตุผลตามเดิม (เพิกถอนหรือ logout) และตรวจ API เมื่อ reconnect กรณี event มาไม่ถึง
- `gps:batch` ของแอปมีเฉพาะจุดของกล้องที่อยู่ใน `cameras` ของ `/mobile/me` ตอนนั้น server ส่งเข้า room `user:{id}` ในรอบที่ดึงพิกัดได้จุดใหม่ (ปกติทุก 15 วินาที) รอบที่ไม่มีจุดใหม่ของกล้องเราจะไม่มี event
- ได้รับ `gps:batch` เฉพาะบัญชีที่มีสิทธิ์ `tracking:view` ค่าเริ่มต้นของหัวหน้าทีมมีสิทธิ์นี้ ถ้าผู้ดูแลถอนสิทธิ์ event จะหยุดในรอบถัดไปโดยไม่ต้องต่อ socket ใหม่
- ได้รับ `workorder:changed` เฉพาะบัญชีที่มีสิทธิ์ `work-orders:read` และได้แจ้งใบงานใหม่ (`notification:new` แบบ `team-job-created` รายการในกล่องข้อความ และ push) เฉพาะบัญชีที่มีสิทธิ์ `notifications:read` ค่าเริ่มต้นของหัวหน้าทีมมีทั้งสองสิทธิ์ การถอนหรือคืนสิทธิ์มีผลกับใบงานถัดไปโดยไม่ต้องต่อ socket ใหม่ ใบงานที่เข้ามาระหว่างไม่มีสิทธิ์จะไม่มีแจ้งเตือนย้อนหลัง
- `speedKph` และ `heading` เป็น `null` ได้ เพราะระบบกล้องตอนนี้ไม่ส่งค่า
- `mobile:camera-status-changed` ส่งเข้า room `user:{id}` เมื่อกล้องใน `cameras` ของเราอย่างน้อยหนึ่งตัวเปลี่ยนสถานะ (`platformState` เปลี่ยน หรือระบบกล้องเริ่มตอบไม่ได้ / กลับมาตอบได้) ส่งครั้งเดียวต่อรอบไม่ว่าจะเปลี่ยนกี่ตัว ต้องมีสิทธิ์ `devices:read` หลัง server เริ่มทำงานใหม่ แอปอาจได้ event นี้หนึ่งครั้งแม้สถานะไม่เปลี่ยน
- กล้องที่ระบบกล้องไม่มีในรายการแล้ว (ถูกถอดออกจากระบบกล้อง) หายจาก `cameras` ของ `/mobile/me` และ `/mobile/jobs*`, จาก `booking.deviceRefs` ของ `/mobile/jobs/{id}`, จาก `sessions` และจาก `gps:batch` ทันที โดย**ไม่มี** event `mobile:camera-status-changed` บอก แอปจะเห็นว่ากล้องหายไปเมื่อดึงข้อมูลครั้งถัดไป และ `POST /streams/live` ของกล้องนั้นตอบ 404 `DEVICE_NOT_FOUND` (ภาพสดที่เปิดอยู่ถูกตัด) · รหัสอ้างอิงที่ไม่ตรงกับกล้องใดยังอยู่ใน `booking.deviceRefs` ตามเดิม
- กล้องที่ไม่มีสัญญาณ GPS เช่น อยู่ในอาคาร หรือกล้องที่พิกัดไม่เปลี่ยน จะไม่มีจุดใหม่ส่งมา แอปจึงต้องวางหมุดแรกจาก `cameras[].lastPosition` ของ `/mobile/me` (หัวข้อ 5.1) แล้วค่อยขยับตาม `gps:batch`
- event อื่นของเว็บ เช่น `alert:*` และ `session:opened` ไม่ส่งมาที่แอป

## 8. Push notification

### 8.1 ลงทะเบียน token

ลงทะเบียนหลัง login และทุกครั้งที่ FCM ให้ token ใหม่ (`onNewToken`)

`POST /notifications/push-tokens`

```json
{ "token": "<FCM registration token>", "platform": 1, "installationId": "5d1fa68b-4965-4746-9bb4-f46812797dba" }
```

ตอบ 201:

```json
{ "id": "1", "platform": 1, "userDeviceId": "1", "createdAt": "2026-12-02T14:05:26.890Z" }
```

- `token` ยาว 20 ถึง 512 ตัวอักษร `installationId` ต้องเป็นเครื่องที่ login อยู่และยังไม่ถูกเพิกถอน ถ้าไม่ใช่ server ตอบ 404 `USER_DEVICE_NOT_FOUND`
- ถ้า token นี้เคยลงทะเบียนไว้กับบัญชีอื่นหรือเครื่องอื่น server จะย้ายมาเป็นของบัญชีและเครื่องนี้ ลงทะเบียนซ้ำได้โดยไม่ error
- iOS ใช้ FCM token ที่ได้จาก Firebase SDK ไม่ใช้ APNs token ตรง

`GET /notifications/push-tokens` ตอบ token ของตัวเอง โดยแสดงเฉพาะ 12 ตัวท้าย

```json
{
  "data": [
    { "id": "1", "tokenTail": "842b205e6a74", "platform": 1, "userDeviceId": "1", "isRevoked": false, "lastUsedAt": null, "createdAt": "2026-12-02T14:05:26.890Z" }
  ]
}
```

`DELETE /notifications/push-tokens/{id}` ใช้ `id` ที่ได้จาก `POST` หรือ `GET` ด้านบน ไม่ต้องใส่ตัว token ใน URL server ตอบ 204 ถ้าไม่ใช่ของตัวเองหรือไม่พบ server ตอบ 404 `PUSH_TOKEN_NOT_FOUND` ตอน logout จากเครื่องที่ยังไม่ผูก server ลบ token ของเครื่องให้เอง เครื่องที่ผูกแล้วเก็บ token ไว้ แอปไม่ต้องเรียก endpoint นี้ทั้งสองกรณี

### 8.2 เมื่อไรจะได้ push

- ทีมมีใบงานใหม่ที่สร้างครั้งแรกในสถานะรอเริ่มงานหรือกำลังดำเนินการ ผู้รับคือหัวหน้าทีมที่ active และหัวหน้าที่ใบงานระบุ ซึ่งต้องมีสิทธิ์ `notifications:read`
- push ใบงานส่งเฉพาะเครื่องที่ `pushEnabled = true` ไม่ถูกเพิกถอน และผูกอยู่หรือยังมี refresh token ที่ใช้ได้ เครื่องที่ไม่ได้ผูกแล้ว logout, token หมดอายุครบ 30 วัน หรือถูกตัดเพราะเปลี่ยนรหัสผ่านจากเครื่องอื่น จะไม่ได้ push เครื่องที่ผูกไว้ยังได้แม้ logout
- ถ้าส่งไม่สำเร็จ server ลองใหม่สูงสุด 5 ครั้ง ถ้าค้างเกิน 24 ชั่วโมง server เลิกส่ง แต่รายการยังอยู่ในกล่องข้อความ
- รหัสยืนยันและแจ้งเตือนความปลอดภัยมีกติกาของตัวเอง และไม่ขึ้นกับ `pushEnabled` ดู device-binding-pin.md หัวข้อ 11
- server ยกเลิก token ที่ FCM แจ้งว่าใช้ไม่ได้แล้วเอง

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
- เมื่อผู้ใช้กด notification ให้เปิด `GET /mobile/jobs/{data.workOrderId}` (deep link `bodycam://jobs/{workOrderId}`) แล้วเรียก `PATCH /notifications/{notificationId}/read`
- ถ้าใบงานมีเวลาเริ่ม `body` จะต่อท้ายด้วย " · เริ่ม dd/MM/yyyy HH:mm" เป็นเวลาไทย

payload ของรหัสยืนยันและแจ้งเตือนความปลอดภัยอยู่ใน device-binding-pin.md หัวข้อ 11

## 9. กล่องข้อความ (`/notifications`)

ระบบเก็บรายการไว้ 90 วัน ผู้ใช้เห็นเฉพาะรายการของตัวเอง

`GET /notifications?unreadOnly=&page=&pageSize=` เรียงจากใหม่ไปเก่า ส่ง `unreadOnly=true` เพื่อดูเฉพาะรายการที่ยังไม่อ่าน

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
| `PATCH /notifications/{id}/read` | `{ "id": "2", "readAt": "2026-12-02T14:05:41.982Z" }` เรียกซ้ำได้และจะได้ `readAt` ของครั้งแรก ถ้าไม่ใช่ของตัวเอง server ตอบ 404 `NOTIFICATION_NOT_FOUND` |
| `POST /notifications/read-all` | `{ "updated": 1 }` คือจำนวนรายการที่เพิ่งเปลี่ยนเป็นอ่านแล้ว |

- `type` มี 2 ค่า: `team-job-created` (`data.workOrderId`) และ `security-notice` (`data.event` และ `data.deviceId` ถ้ามี ดู device-binding-pin.md หัวข้อ 11) แอปควรข้าม type ที่ไม่รู้จัก แสดง `title` และ `body` ได้ แต่ไม่ต้องทำ deep link
- ใบงานที่ `data.workOrderId` ชี้ไปอาจถูกลบแล้ว เพราะระบบเก็บใบงานไว้ 3 เดือนหลังปิด ถ้าเปิดแล้วได้ 404 ให้แสดง "ไม่พบใบงาน"

## 10. Endpoint ที่แอปเรียกได้

บัญชีหัวหน้าทีมเรียกได้เฉพาะ endpoint ในตารางนี้

| กลุ่ม | endpoint |
|---|---|
| auth | `GET /auth/config`, `POST /auth/login`, `POST /auth/azure`, `POST /auth/refresh`, `POST /auth/logout`, `GET /auth/me`, `POST /auth/change-password` |
| ผูกเครื่อง + PIN | `POST /auth/device-binding`, `POST /auth/pin/challenge`, `POST /auth/pin/login`, `POST /auth/pin/change`, `POST /auth/pin/reset`, `POST /auth/device-binding/revoke` |
| biometric login | `POST /auth/biometric/challenge`, `POST /auth/biometric/login`, `POST /auth/biometric/enable`, `POST /auth/biometric/disable` |
| กู้บัญชีเอง | `POST /auth/password-reset/request`, `POST /auth/password-reset/verify`, `POST /auth/activation/request`, `GET /auth/activation/{requestId}`, `POST /auth/activation/verify`, `POST /auth/activation/{requestId}/resend` |
| เครื่อง | `GET /auth/devices`, `PATCH /auth/devices/{id}`, `DELETE /auth/devices/{id}` |
| งาน | `GET /mobile/me`, `GET /mobile/jobs`, `GET /mobile/jobs/{id}` |
| คู่มือกล้อง | `POST /mobile/camera-guide/ticket` แล้วเปิด `url` ที่ได้ (`GET /camera-guide/open`) ใน WebView |
| ภาพสด | `POST /streams/live`, `POST /streams/{sessionToken}/stop`, `GET /streams/sessions` และ media ของ `playbackUrl` |
| แจ้งเตือน | `GET /notifications`, `GET /notifications/unread-count`, `PATCH /notifications/{id}/read`, `POST /notifications/read-all`, `POST /notifications/push-tokens`, `GET /notifications/push-tokens`, `DELETE /notifications/push-tokens/{id}` |

endpoint อื่นของเว็บทุกตัว เช่น แดชบอร์ด แผนที่ ใบงานของเว็บ (`/work-orders`) ภาพย้อนหลัง และผู้ใช้ จะตอบ 403 แม้ role จะมีสิทธิ์ที่ตรงกัน:

```json
{
  "statusCode": 403,
  "code": "FORBIDDEN",
  "message": "ไม่มีสิทธิ์ใช้งานส่วนนี้",
  "correlationId": "57aa67e6-c00e-4591-92ab-ae0104c58dfe"
}
```

ถ้าต้องการข้อมูลเพิ่ม ให้ขอทีม backend เพิ่ม endpoint ใต้ `/api/mobile/*` และเพิ่มสิทธิ์ของหัวหน้าทีมผ่าน data migration อย่าเรียก endpoint ของเว็บตรง

## 11. ตาราง error code ที่แอปต้องรู้จัก

error ของผูกเครื่อง, PIN และกู้บัญชีเองอยู่ใน device-binding-pin.md หัวข้อ 13

| HTTP | code | ที่ไหน |
|---|---|---|
| 400 | `VALIDATION_FAILED` | ทุก endpoint ที่รับ body หรือ query |
| 400 | `INVALID_CURRENT_PASSWORD`, `PASSWORD_NOT_SET` | `/auth/change-password` |
| 423 | `ACCOUNT_LOCKED_TEMPORARY` | `/auth/change-password` (รหัสเดิมผิดครบ 3 ครั้ง หรือบัญชีถูกล็อกอยู่) |
| 401 | `UNAUTHORIZED` | ทุก endpoint ที่ต้อง login |
| 401 | `INVALID_CREDENTIALS`, `ACCOUNT_LOCKED_TEMPORARY`, `ACCOUNT_DISABLED` | `/auth/login` และ `ACCOUNT_DISABLED` เกิดที่ `/auth/azure` ได้ด้วย |
| 401 | `SSO_TOKEN_INVALID`, `SSO_ACCOUNT_NOT_FOUND` | `/auth/azure` |
| 401 | `SSO_SESSION_REVOKED` | ทุก endpoint ที่ใช้ access token จาก Session SSO ที่ถูกผู้ดูแลยกเลิก |
| 401 | `REFRESH_INVALID`, `REFRESH_RACE`, `DEVICE_REVOKED` | `/auth/refresh` |
| 401 | `DEVICE_REVOKED` | ทุก endpoint ที่ใช้ token ของเครื่อง เมื่อเครื่องถูกเพิกถอน ไม่ได้ผูกแล้ว หรือบัญชีถูกระงับ / ลบ |
| 401 | `CAMERA_GUIDE_TICKET_INVALID` | `GET /camera-guide/open` ใน WebView ของคู่มือกล้อง |
| 403 | `MOBILE_ROLE_NOT_ALLOWED` | `/auth/login`, `/auth/azure` |
| 403 | `PASSWORD_LOGIN_DISABLED` | `/auth/login` |
| 403 | `SSO_DISABLED`, `SSO_DISABLED_FOR_USER` | `/auth/azure` |
| 403 | `FORBIDDEN` | endpoint ที่หัวหน้าทีมใช้ไม่ได้ หรือ token ไม่ได้มาจากเครื่องที่ผูกไว้ |
| 403 | `STREAMING_DISABLED`, `DEVICE_STREAM_DISABLED` | `/streams/live` |
| 404 | `NOT_FOUND` | `/mobile/jobs/{id}` |
| 404 | `DEVICE_NOT_FOUND` | `/streams/live` |
| 404 | `STREAM_NOT_FOUND` | `/streams/{token}/stop` ของ session คนอื่น และ media ของ session ที่ปิดแล้ว |
| 404 | `USER_DEVICE_NOT_FOUND` | `/auth/devices/{id}`, `POST /notifications/push-tokens` |
| 404 | `NOTIFICATION_NOT_FOUND` | `PATCH /notifications/{id}/read` |
| 404 | `PUSH_TOKEN_NOT_FOUND` | `DELETE /notifications/push-tokens/{id}` |
| 429 | `TOO_MANY_REQUESTS` | `/auth/login`, `/auth/azure`, `/auth/refresh` และ endpoint ใน device-binding-pin.md |
| 429 | `STREAM_QUOTA_EXCEEDED` | `/streams/live` |
| 502 | `STREAM_START_FAILED` | `/streams/live` |
