# แอปหัวหน้าทีม: ผูกเครื่อง + PIN แบบแอปธนาคาร และกู้บัญชีเองตอนกลางคืน (design)

วันที่ 2026-12-15 · ผู้ตัดสิน: ผู้ใช้ (flow ทั้งหมดใน §4 และคำตอบใน §11) · ผู้ออกแบบ (รายละเอียดเทคนิคใน §5–§9) · DL116 / Q92 · **แก้ DL61** (server ไม่รู้เรื่อง PIN) และ **DL49** ข้อ (1) ส่วนที่ `ADMIN` ตั้งรหัสผ่านเริ่มต้นให้หัวหน้าทีม

## 1. ปัญหา

หัวหน้าทีมภาคสนามลืมรหัสผ่านตอนกลางคืน ทั้งที่:
- ไม่มีอีเมล และส่วนใหญ่ไม่มีบัญชี Microsoft (Entra SSO ใช้ไม่ได้)
- ทีม admin ที่ตั้งรหัสผ่านใหม่ให้ได้ (`users:manage`) ทำงานเฉพาะกลางวัน กลางคืนมีแต่คนภาคสนาม
- ห้ามใช้ third-party เพิ่ม (ไม่มี SMS gateway)
- รอถึงเช้าไม่ได้

ตอนนี้ตั้งรหัสผ่านใหม่ได้ทางเดียว คือ `ADMIN` / `SUPER_ADMIN` ส่ง `password` ใน `PATCH /users/:id` (`users.service.ts`) · ไม่มี forgot password · PIN อยู่บนเครื่องอย่างเดียว ลืม PIN ⇒ กลับหน้า login (DL61)

## 2. แนวคิด

เปลี่ยนจาก "จำรหัสผ่าน" เป็น "ผูกตัวตนกับมือถือ" แบบแอปธนาคาร:
- ผูกเครื่องครั้งเดียว (รหัสผ่านหรือ SSO) แล้วเปิดแอปทุกครั้งด้วย PIN 6 หลัก
- server ตรวจ 2 อย่างพร้อมกัน: **มีเครื่องที่ผูกไว้** (ลายเซ็นจาก key ใน Keystore / Secure Enclave) + **รู้ PIN** (server ตรวจและนับครั้งผิดเอง)
- รหัสผ่านใช้แค่ตอนผูกเครื่อง ลืมรหัสผ่านจึงไม่กระทบการใช้งานประจำ
- กู้รหัสผ่านเองได้ด้วย รหัสพนักงาน + เบอร์โทร + PIN แล้วรับรหัส 4 หลักทาง push ที่มีอยู่แล้ว (FCM — ไม่ใช่ service ใหม่)

ข้อจำกัดที่ยอมรับ: ถ้าไม่มีความลับเหลือ (ลืมทั้งรหัสผ่านและ PIN) และไม่มีเครื่องที่ผูกไว้เหลือ ระบบพิสูจน์ไม่ได้ว่าเป็นเจ้าของจริง ⇒ รอ admin ตอนเช้า (เทียบกับแอปธนาคารที่ต้องไปสาขา)

## 3. ขอบเขต

ใช้กับ `TEAM_LEADER` บนแอปมือถือเท่านั้น (login ที่ส่ง `device`) · เว็บและ role อื่นไม่เปลี่ยน

Non-goals:
- ตัวแอป (ทีม mobile ทำตามสัญญาใน `docs/mobile/device-binding-pin.md` และ flow ใน `docs/mobile/device-binding-flows.md` · ส่วนอื่นของ API อยู่ใน `docs/mobile/mobile-api.md`)
- ตรวจ key attestation ของ Android / iOS (เครื่องที่ถูก root อาจดึง key ได้ — ยอมรับ)
- ส่ง push ให้ Huawei ที่ไม่มี Google (ไม่มี FCM ⇒ รับรหัส 4 หลักไม่ได้ ต้องรอ admin)
- SMS / อีเมล / คำถามกันลืม (ตัดออกตามข้อจำกัด §1 และความปลอดภัย)

## 4. Flow ที่ผู้ใช้ตัดสิน

### 4.1 ข้อมูลบัญชี

- เพิ่มรหัสพนักงานบริษัท `Users.EmployeeCode` แยกจาก `BookingEmployeeRef` (คนละรหัส · ผู้ใช้ยืนยัน) · admin กรอก · ห้ามซ้ำ
- `Users.Phone` ต้องมีค่าและถูกต้อง · บัญชีที่ไม่มี `EmployeeCode` หรือ `Phone` ใช้ flow กู้บัญชีเอง / ขอเปิดใช้งานไม่ได้

### 4.2 เปิดใช้งานครั้งแรก (แบบ 1: admin อนุมัติ)

1. admin สร้างบัญชี `TEAM_LEADER` (ชื่อ, `EmployeeCode`, `Phone`) โดยไม่ตั้งรหัสผ่าน ⇒ สถานะ "รอเปิดใช้งาน"
2. หัวหน้าทีมเปิดแอป กด "ขอรหัสเปิดใช้งาน" กรอก รหัสพนักงาน + เบอร์โทร
3. คำขอขึ้นในหน้า ผู้ใช้ระบบ พร้อมชื่อรุ่นเครื่องที่ขอ · admin กดอนุมัติ (หรือปฏิเสธ)
4. ระบบ push รหัส 4 หลักไปที่เครื่องที่ขอ
5. หัวหน้าทีมกรอกรหัส → ตั้งรหัสผ่านเอง → ตั้ง PIN 6 หลัก → ผูกเครื่องอัตโนมัติ · เปิดลายนิ้วมือได้

บัญชีที่มี Microsoft (SSO) ข้ามข้อ 2–4: login ด้วย Microsoft แล้วตั้ง PIN · ไม่มีรหัสผ่านของระบบ

### 4.3 ใช้งานประจำ

- ถาม PIN **ทุกครั้งที่เปิดแอป**
- PIN ผิด **5 ครั้ง** ⇒ เครื่องนั้นถูกล็อก ต้อง login ด้วยรหัสผ่าน / SSO ใหม่
- ผูกได้สูงสุด **2 เครื่อง** ต่อบัญชี (เผื่อแท็บเล็ต) · ผูกเครื่องที่ 3 ⇒ **ผู้ใช้เลือกเอง**ว่าจะเอาเครื่องไหนออก
- ผูกกับเบอร์โทรอัตโนมัติหลัง login + ตั้ง PIN · ไม่มีปุ่มผูกเบอร์ก่อน login (กันคนอื่นผูกเครื่องตัวเองกับเบอร์ของหัวหน้าทีม)

### 4.4 ลืมรหัสผ่าน (ทำเองได้)

1. กรอก รหัสพนักงาน + เบอร์โทร + PIN
2. ถูกทั้งสาม ⇒ push รหัส 4 หลักไปที่เครื่องที่ผูกไว้ของบัญชี
3. กรอกรหัสบนเครื่องที่ขอ → ตั้งรหัสผ่านใหม่

### 4.5 ลืม PIN (ทำเองได้)

- login ด้วยรหัสผ่าน (หรือ SSO) แล้วตั้ง PIN ใหม่
- หรือสแกนลายนิ้วมือ (ถ้าเปิดไว้) แล้วเปลี่ยน PIN
- หรือ รหัสพนักงาน + เบอร์โทร + **รหัสปลดล็อกหน้าจอมือถือ** บนเครื่องที่ผูกไว้ แล้วตั้ง PIN ใหม่

### 4.6 ลืมทั้งรหัสผ่านและ PIN

- ยังมีเครื่องที่ผูกไว้: ตั้ง PIN ใหม่ด้วยลายนิ้วมือ / รหัสปลดล็อกหน้าจอ (§4.5) แล้วกู้รหัสผ่าน (§4.4)
- ไม่มีเครื่องที่ผูกไว้เหลือ: admin โทรยืนยันตัวตน แล้วกด "รีเซ็ตการเข้าใช้" ⇒ บัญชีกลับไป "รอเปิดใช้งาน" (§4.2)

### 4.7 กฎร่วม

- รหัส 4 หลัก: หมดอายุ 5 นาที · กรอกผิด 5 ครั้งรหัสนั้นใช้ไม่ได้ · ขอได้ไม่เกิน 3 ครั้งต่อชั่วโมง · มีที่ใช้ได้ทีละชุด
- ข้อมูลไม่ตรง ⇒ "ข้อมูลไม่ถูกต้อง" เหมือนกันทุกกรณี ไม่บอกว่าผิดช่องไหน
- กรอกข้อมูลยืนยันตัวตนผิดครบ 5 ครั้ง ⇒ ช่องทางกู้บัญชีเองถูกล็อกจนกว่า admin ปลดล็อก · เครื่องเดิมยังเปิดด้วย PIN ได้ตามปกติ (คนแกล้งทำให้เจ้าของใช้งานไม่ได้ไม่ได้)
- ทุกครั้งที่ผูกเครื่องใหม่ / เปลี่ยน PIN / เปลี่ยนรหัสผ่าน: push แจ้งเครื่องอื่นของบัญชี "ถ้าไม่ใช่คุณ กดยกเลิก" · หน้า ผู้ใช้ระบบ ขึ้น badge · บันทึก audit
- ระงับ / ลบบัญชี / admin รีเซ็ตการเข้าใช้ ⇒ ยกเลิกการผูกทุกเครื่อง

## 5. สถานะบัญชีบนมือถือ (คำนวณ ไม่เพิ่มค่าใน `Users.Status`)

`Users.Status` คง `ACTIVE` / `INACTIVE` (`lockout.ts`) · ไม่เพิ่มค่า "รอเปิดใช้งาน" เพื่อไม่กระทบทุกจุดที่เช็ค active · สถานะบนมือถือคำนวณจากข้อมูล:

| `mobileAccess.state` | เงื่อนไข |
|---|---|
| `pending` | ไม่มี `PasswordHash`, ไม่มี `AzureObjectId` และไม่มีเครื่องที่ผูกอยู่ |
| `active` | มีเครื่องที่ผูกอยู่อย่างน้อย 1 เครื่อง |
| `unbound` | ยัง login ได้ (มีรหัสผ่านหรือ SSO) แต่ไม่มีเครื่องที่ผูกอยู่ |

"เครื่องที่ผูกอยู่" = `UserDevices` ที่ `BoundAt IS NOT NULL` และ `IsRevoked = false`

## 6. Database (ชื่อชั่วคราว · migration ถัดจาก `0020`)

### 6.1 `Users` เพิ่มคอลัมน์

| คอลัมน์ | ชนิด | หมายเหตุ |
|---|---|---|
| `EmployeeCode` | varchar(32) | trim · `UQ_Users_EmployeeCode` บน `lower(EmployeeCode)` WHERE ไม่ถูกลบ · ซ้ำ ⇒ 409 `EMPLOYEE_CODE_TAKEN` |
| `PinHash` | varchar(255) | argon2 เหมือน `PasswordHash` · PIN เป็นของบัญชี ทุกเครื่องใช้ค่าเดียวกัน |
| `PinSetAt` | timestamptz | |
| `SelfServiceFailedCount` | smallint NOT NULL default 0 | ข้อมูลยืนยันตัวตนผิด (§8.4) · reset เมื่อสำเร็จ |
| `SelfServiceLockedAt` | timestamptz | ไม่ null = ช่องทางกู้บัญชีเองถูกล็อกจน admin ปลด |
| `LastSelfResetAt` | timestamptz | badge "กู้รหัสผ่านเองเมื่อ …" |

### 6.2 `UserDevices` เพิ่มคอลัมน์

| คอลัมน์ | ชนิด | หมายเหตุ |
|---|---|---|
| `PublicKey` | text | ECDSA P-256 (SPKI, base64) · key ประจำเครื่อง ไม่ต้องยืนยันผู้ใช้ระดับ OS (PIN ตรวจที่ server) |
| `RecoveryPublicKey` | text | ECDSA P-256 · key ที่ระบบมือถือบังคับให้ปลดล็อกหน้าจอ / ลายนิ้วมือก่อนใช้ทุกครั้ง · ใช้กับ §4.5 ข้อ 3 |
| `BoundAt` | timestamptz | null = ยังไม่ผูก (เครื่องแบบเดิม) |
| `PinFailedCount` | smallint NOT NULL default 0 | |
| `PinLockedAt` | timestamptz | ครบ 5 ⇒ ล็อกเครื่อง · ปลดด้วยการผูกใหม่ (§7.3) |
| `LastNonce` | char(64) | hash ของ challenge ล่าสุดที่ใช้ กัน replay |

### 6.3 ตารางใหม่ `AuthCodeRequests`

| คอลัมน์ | ชนิด | หมายเหตุ |
|---|---|---|
| `Id` | bigint identity | |
| `UserId` | bigint FK `Users` | |
| `Purpose` | smallint | 1 `Activation` · 2 `PasswordReset` |
| `Status` | smallint | 1 `PendingApproval` · 2 `CodeSent` · 3 `Used` · 4 `Expired` · 5 `Rejected` · 6 `Superseded` |
| `InstallationId` | varchar(100) | เครื่องที่ขอ · รหัสใช้ได้กับเครื่องนี้เท่านั้น |
| `Platform` / `DeviceName` | smallint / varchar(100) | แสดงให้ admin |
| `PushToken` | varchar(512) | Activation เท่านั้น (เครื่องยังไม่ลงทะเบียน) |
| `CodeHash` | varchar(255) | argon2 · null ก่อนอนุมัติ |
| `CodeAttempts` | smallint NOT NULL default 0 | ครบ 5 ⇒ `Expired` |
| `CodeExpiresAt` | timestamptz | |
| `RequestExpiresAt` | timestamptz | คำขอเปิดใช้งานที่ไม่ได้อนุมัติหมดอายุ 24 ชม. |
| `DecidedBy` / `DecidedAt` | bigint FK `Users` / timestamptz | admin ที่อนุมัติ / ปฏิเสธ |
| `UsedAt` / `CreatedAt` | timestamptz | |
| `CodeSealed` | text | รหัสที่ผนึกด้วย `sealUrl` ให้ worker ส่ง · ล้างเป็น null เมื่อส่งเสร็จ / ใช้แล้ว / หมดอายุ |
| `PushStatus` / `PushAttempts` | smallint | ค่าเดียวกับ `Notifications.PushStatus` · sweep ส่งซ้ำแถว `PushStatus = 1` ที่รหัสยังไม่หมดอายุ |

- `UX_AuthCode_OpenPerUser` partial unique (`UserId`, `Purpose`) WHERE `Status IN (1, 2)` — ใช้ได้ทีละชุด · คำขอใหม่เปลี่ยนชุดเก่าเป็น `Superseded` ใน transaction เดียวกัน
- `IX_AuthCode_Pending` บน (`Status`, `CreatedAt`) WHERE `Status = 1` — หน้าผู้ใช้
- FK index `IX_AuthCode_DecidedBy` WHERE ไม่ null (กฎ `0017_fk_indexes`)
- Retention: 30 วันหลัง `CreatedAt` (เพิ่มใน `retention-rules.ts` + test FK)

## 7. API

ทุก endpoint ใหม่ของ `/auth/*` ที่เป็น `@Public` มี rate limit ต่อ IP และ audit · ข้อความ error เป็นไทย

### 7.1 login ด้วย `device` เปลี่ยนเป็นได้ binding ticket (breaking change ของแอป)

`POST /auth/login` และ `POST /auth/azure` ที่ส่ง `device` (เฉพาะ `TEAM_LEADER` อยู่แล้ว) ไม่คืน access / refresh token อีก แต่คืน:

```json
{ "bindingTicket": "…", "expiresIn": 600, "boundDevices": [{ "id": "3", "deviceName": "Galaxy A54", "boundAt": "…" }], "pinSet": true }
```

- ticket ผนึกแบบเดียวกับ download ticket (`kind: 'device-binding'`, `userId`, `installationId`, `purpose: 'login' | 'activation'`, อายุ 10 นาที)
- เครื่องที่ถูกล็อก PIN (`PinLockedAt`) ก็ได้ ticket ตามปกติ — การผูกใหม่คือการปลดล็อก

### 7.2 `POST /auth/device-binding` (`@Public`, rate limit `auth-binding` — แก้โดย DL119, เดิม `auth-self-service`)

ตอน implement (final review): ticket ผนึก credential stamp (sha256 ของ `PasswordHash` / `PinHash` / `AzureObjectId` ตอนออก) และ `device-binding` เทียบใต้ lock `Users FOR UPDATE` ⇒ ticket ใช้ผูกได้ครั้งเดียว (การผูก hash PIN ใหม่ทุกครั้ง) และใช้ไม่ได้หลัง reset-access / เปลี่ยนรหัสผ่าน · retry หลัง 409 `DEVICE_LIMIT_REACHED` ใช้ ticket เดิมได้เพราะยังไม่มีอะไรเปลี่ยน

```json
{ "bindingTicket": "…", "publicKey": "…", "recoveryPublicKey": "…", "pin": "123456", "newPassword": "…", "replaceDeviceId": "3", "pushToken": "…" }
```

- ตั้ง / แทน `PinHash` ของบัญชีเสมอ (เพิ่งพิสูจน์ด้วยรหัสผ่าน / SSO / รหัสเปิดใช้งานแล้ว · จะใส่ PIN เดิมก็ได้) · PIN = เลข 6 หลักพอดี · ห้ามเลขเรียง / ซ้ำทั้งชุด (`123456`, `111111` …) ⇒ 400 `PIN_TOO_WEAK`
- `newPassword` บังคับเมื่อ ticket `purpose = 'activation'` และบัญชีไม่มี SSO · ใช้กฎรหัสผ่านเดียวกับ `change-password`
- upsert `UserDevices` ตาม (`UserId`, `InstallationId`) แล้วตั้ง `PublicKey`, `RecoveryPublicKey`, `BoundAt = now()`, ล้าง `PinFailedCount` / `PinLockedAt` · บันทึก `pushToken` เหมือน `/notifications/push-tokens`
- นับเครื่องที่ผูกอยู่ (ไม่นับเครื่องนี้) ≥ 2 และไม่ส่ง `replaceDeviceId` ⇒ 409 `DEVICE_LIMIT_REACHED` พร้อม `details.devices` · ส่ง `replaceDeviceId` ⇒ เพิกถอนเครื่องนั้นแบบเดียวกับ `DELETE /auth/devices/:id` ใน transaction เดียวกัน
- คืน access + refresh token แบบ mobile เดิม (`did` claim) · push แจ้งเครื่องอื่น (§9.3) · audit `BIND_DEVICE`

### 7.3 เปิดแอปด้วย PIN

- `POST /auth/pin/challenge` (`@Public`, rate limit `auth-pin`) `{ deviceId }` ⇒ `{ challenge, expiresIn: 60 }` · challenge ผนึก (`kind: 'pin-challenge'`, `deviceId`, nonce 32 byte, อายุ 60 วินาที) · ตอบรูปแบบเดียวกันแม้ `deviceId` ไม่มีจริง
- `POST /auth/pin/login` (`@Public`, rate limit `auth-pin`) `{ deviceId, challenge, signature, pin }`:
  1. ตรวจ challenge + ลายเซ็นด้วย `PublicKey` · อัปเดตแบบมีเงื่อนไข `LastNonce IS DISTINCT FROM hash(nonce)` กัน replay
  2. เครื่องต้องผูกอยู่ ไม่ถูกเพิกถอน ไม่ถูกล็อก · บัญชี active และยังเป็น `TEAM_LEADER` ⇒ ไม่ผ่าน 401 `DEVICE_REVOKED` (เดิม) / 423 `DEVICE_PIN_LOCKED`
  3. PIN ผิด ⇒ `PinFailedCount + 1` · ครบ 5 ⇒ `PinLockedAt = now()` · 401 `PIN_INVALID` พร้อม `details.remainingAttempts`
  4. ถูก ⇒ ล้างตัวนับ · ออก access + refresh token · อัปเดต `LastSeenAt`
- app ถาม PIN ทุกครั้งที่เปิดแอป: เก็บ refresh token ไว้ในหน่วยความจำระหว่างแอปเปิดเท่านั้น (เป็นพฤติกรรมของแอป server บังคับไม่ได้)
- audit เฉพาะ PIN ผิด / ล็อก (`PIN_LOGIN_FAILED`, `PIN_LOCKED`) · login สำเร็จไม่ audit (เกิดทุกครั้งที่เปิดแอป)

### 7.4 เปลี่ยน PIN และลืม PIN

- `POST /auth/pin/change` (`@LoginOnly`, `@TeamScoped`) `{ currentPin, newPin }` · ใช้ตอนผู้ใช้จำได้ หรือแอปเติม PIN เดิมให้หลังสแกนลายนิ้วมือ (แอปเก็บ PIN เข้ารหัสด้วย key ที่ผูกกับลายนิ้วมือ — §9.1) · `currentPin` ผิดนับรวม `PinFailedCount` ของเครื่องนั้น
- `POST /auth/pin/reset` (`@Public`, rate limit `auth-self-service`) `{ deviceId, employeeCode, phone, challenge, signature, newPin }` — §4.5 ข้อ 3:
  - ลายเซ็นต้องมาจาก `RecoveryPublicKey` (key นี้ใช้ได้หลังผู้ใช้ปลดล็อกหน้าจอ / สแกนนิ้วกับระบบมือถือเท่านั้น จึงพิสูจน์ได้ว่ารู้รหัสปลดล็อกเครื่อง)
  - `employeeCode` + `phone` ต้องตรงกับเจ้าของเครื่อง · ไม่ตรง ⇒ นับ `SelfServiceFailedCount` (§8.4)
  - ใช้ได้แม้เครื่องถูกล็อก PIN (ปลดล็อกให้ด้วย) · audit `RESET_PIN_SELF`

### 7.5 ลืมรหัสผ่าน

- `POST /auth/password-reset/request` (`@Public`, rate limit `auth-self-service`) `{ employeeCode, phone, pin, installationId }`
  - ตรวจตาม §8 · ถูก ⇒ สร้างแถว `PasswordReset` สถานะ `CodeSent` · push รหัสไปทุกเครื่องที่ผูกอยู่ของบัญชี (§9.2) · คืน `{ requestId, expiresIn: 300 }`
  - ไม่มีเครื่องที่ผูกอยู่ที่มี push token ⇒ 409 `NO_BOUND_DEVICE` ("ไม่มีเครื่องที่รับรหัสได้ ติดต่อผู้ดูแล") — ตอบหลังข้อมูลยืนยันถูกแล้วเท่านั้น
- `POST /auth/password-reset/verify` (`@Public`, rate limit `auth-self-service`) `{ requestId, installationId, code, newPassword }`
  - `installationId` ต้องตรงกับคำขอ · รหัสผิด ⇒ `CodeAttempts + 1` ครบ 5 ⇒ `Expired` · 400 `CODE_INVALID` / 410 `CODE_EXPIRED`
  - ถูก ⇒ ตั้งรหัสผ่านใหม่ · `Used` · ตั้ง `LastSelfResetAt` · ล้าง `SelfServiceFailedCount` · **ไม่ยกเลิกการผูกเครื่องและไม่ตัด session ของเครื่องที่ผูกอยู่** (ต่างจาก admin reset — ผู้ขอผ่านด่าน PIN มาแล้ว) · push แจ้งเครื่องอื่น · audit `RESET_PASSWORD_SELF`
  - แอปทำต่อด้วย `POST /auth/login` + `device-binding` ถ้าเครื่องที่ขอยังไม่ผูก

### 7.6 เปิดใช้งานครั้งแรก

- `POST /auth/activation/request` (`@Public`, rate limit `auth-self-service`) `{ employeeCode, phone, installationId, platform, deviceName, pushToken }`
  - บัญชีต้องเป็น `TEAM_LEADER` active ในสถานะ `pending` (§5) · ไม่ตรงทุกกรณี ⇒ 400 `SELF_SERVICE_INVALID`
  - สร้างแถว `Activation` สถานะ `PendingApproval` (`RequestExpiresAt` = +24 ชม.) · คืน `{ requestId }` · แจ้ง admin ผ่าน realtime hint `users:activation-requested` (ห้อง ผู้มี `users:manage` — §9.4)
- `GET /auth/activation/:requestId?installationId=` (`@Public`, rate limit `auth-pin` เพราะแอป poll — ตอน implement) ⇒ `{ status: pending-approval | code-sent | rejected | expired | used }` ให้แอปแสดง "รอผู้ดูแลอนุมัติ" / "ส่งรหัสแล้ว" / "ถูกปฏิเสธ"
- `POST /auth/activation/verify` (`@Public`, rate limit `auth-self-service`) `{ requestId, installationId, code }` ⇒ binding ticket `purpose: 'activation'` · แอปทำต่อ `device-binding` พร้อม `newPassword`
- `POST /auth/activation/:requestId/resend` (`@Public`, rate limit `auth-self-service`) `{ installationId }` — ภายใน 24 ชม. หลังอนุมัติ ส่งรหัสใหม่ได้โดยไม่ต้องขออนุมัติซ้ำ (นับรวมโควตา 3 ครั้งต่อชั่วโมง) · ตอน implement: ตอบ 200 `{ requestId }` เป็นแถวใหม่ (แถวเดิม `Superseded`) · ใช้ได้กับแถว `CodeSent` / `Expired` เท่านั้น อื่น ๆ ⇒ 409 `ACTIVATION_REQUEST_STATE_CONFLICT` · คำขอหรือรหัสที่หมดอายุตอน verify ⇒ 410 `CODE_EXPIRED`
- รหัสเปิดใช้งานหมดอายุ **30 นาที** หลังส่ง (ผู้ออกแบบเลือก: admin อาจอนุมัติตอนหัวหน้าทีมไม่ได้ถือเครื่อง) · รหัสกู้รหัสผ่านหมดอายุ 5 นาทีตาม §4.7

### 7.7 ฝั่ง admin (`users:manage`, audited, service บังคับกฎ `SUPER_ADMIN` เดิม)

- `GET /users/activation-requests` ⇒ คำขอ `PendingApproval` ที่ยังไม่หมดอายุ (ชื่อ, รหัสพนักงาน, เบอร์ที่ปิดบางส่วน, ชื่อรุ่นเครื่อง, เวลา)
- `POST /users/activation-requests/:id/approve` ⇒ สร้างรหัส + push ไป `PushToken` ของคำขอ · `CodeSent` · audit `APPROVE_ACTIVATION`
- `POST /users/activation-requests/:id/reject` ⇒ `Rejected` · audit `REJECT_ACTIVATION`
- `POST /users/:id/reset-access` ⇒ ล้าง `PasswordHash`, `PinHash`, ตัวนับ / ล็อกกู้บัญชีเอง · `cutAllSessions` + ยกเลิกการผูกทุกเครื่อง · คำขอที่ค้างเป็น `Superseded` · บัญชีกลับเป็น `pending` · audit `RESET_MOBILE_ACCESS` · เฉพาะ `TEAM_LEADER`
- `POST /users/:id/unlock-self-service` ⇒ ล้าง `SelfServiceFailedCount` / `SelfServiceLockedAt` · audit `UNLOCK_SELF_SERVICE`
- `POST` / `PATCH /users` รับ `employeeCode` · ส่ง `password` ให้บัญชี `TEAM_LEADER` ⇒ 400 `PASSWORD_SELF_SERVICE` (§11 ข้อ 1)
- `GET /users` และ `/users/:id` เพิ่ม `employeeCode` และ `mobileAccess { state, boundDeviceCount, lastBoundAt, lastSelfResetAt, selfServiceLocked, pendingActivationRequestId }` (เฉพาะ `TEAM_LEADER` · role อื่น `null`)

### 7.8 ของเดิมที่เปลี่ยน

- `DELETE /auth/devices/:id` (ของตัวเอง) = ยกเลิกการผูก: `IsRevoked = true`, ล้าง key, เพิกถอน refresh + push token ของเครื่อง · ใช้กับปุ่ม "ไม่ใช่ฉัน" ใน push แจ้งเตือน
- `POST /auth/logout` จากเครื่องที่ผูกอยู่: เพิกถอน refresh token อย่างเดียว **ไม่ยกเลิกการผูก ไม่เพิกถอน push token** (แอปกลับหน้า PIN เหมือนแอปธนาคาร) · เครื่องที่ไม่ผูกทำแบบเดิม
- `cutAllSessions` (ระงับ / ลบ / admin ตั้งรหัสผ่าน) ยกเลิกการผูกทุกเครื่องด้วย
- `GET /auth/devices` เพิ่ม `boundAt`, `pinLocked`
- `@TeamScoped` list ใน `route-guard-coverage.int-test.ts` เพิ่ม `POST /auth/pin/change`

### 7.9 Error codes ใหม่

`SELF_SERVICE_INVALID` (400) · `PASSWORD_SELF_SERVICE` (400) · `SELF_SERVICE_LOCKED` (423) · `PIN_INVALID` (401) · `DEVICE_PIN_LOCKED` (423) · `PIN_TOO_WEAK` (400) · `DEVICE_LIMIT_REACHED` (409) · `NO_BOUND_DEVICE` (409) · `CODE_INVALID` (400) · `CODE_EXPIRED` (410) · `CODE_RATE_LIMITED` (429) · `EMPLOYEE_CODE_TAKEN` (409) · `BINDING_TICKET_INVALID` (401) · `PIN_CHALLENGE_INVALID` (401) · `ACTIVATION_REQUEST_STATE_CONFLICT` (409) · `MOBILE_ACCESS_NOT_APPLICABLE` (400)

### 7.10 Rate limit ใหม่ (ต่อ IP)

- `auth-self-service`: 10 ครั้ง / ชั่วโมง (request / verify / reset)
- `auth-binding` (**DL119**, final review I3): 60 ครั้ง / นาที ที่ `POST /auth/device-binding` (`AUTH_BINDING_RATE_LIMIT_PER_MIN`) · เดิมใช้ `auth-self-service` ร่วม ⇒ วันเปิดใช้หัวหน้าทีมหลายคนหลัง Wi-Fi / NAT เดียวกันผูกได้แค่ 10 ครั้ง / ชม. · การผูกต้องมี ticket จาก login หรือการเปิดใช้งานที่สำเร็จ (มี rate limit + lockout ของตัวเอง) จึงไม่ต้องจำกัดแน่นเท่าช่องทางที่เดาความลับได้ · ค่าเท่า `auth-login`
- `auth-pin`: 30 ครั้ง / นาที (challenge + login · ตัวนับ PIN ผิดต่อเครื่องคือด่านหลัก) และ `GET /auth/activation/:requestId` (ตอน implement: แอป poll สถานะ ถ้าใช้ 10 / ชม. หน้ารออนุมัติจะได้ 429 หลัง poll ไม่กี่ครั้ง)

## 8. การตรวจข้อมูลยืนยันตัวตน

### 8.1 หาบัญชี

`EmployeeCode` เทียบแบบไม่สนตัวพิมพ์ · บัญชีต้องไม่ถูกลบ, active, role `TEAM_LEADER`

### 8.2 เทียบเบอร์

normalize ทั้งสองฝั่งก่อนเทียบ: เหลือแต่ตัวเลข · ขึ้นต้น `66` ⇒ แทนด้วย `0` · `081-234-5678` = `+66812345678` · ค่าใน `Users.Phone` เก็บตามที่ admin กรอก ไม่แก้

### 8.3 ตอบเหมือนกันทุกกรณี

ไม่พบรหัสพนักงาน / ไม่ใช่ `TEAM_LEADER` / ไม่มีเบอร์ / เบอร์ไม่ตรง / PIN ผิด / ระงับอยู่ ⇒ 400 `SELF_SERVICE_INVALID` "ข้อมูลไม่ถูกต้อง" · ทำ argon2 verify แม้ไม่พบบัญชี เพื่อให้เวลาตอบใกล้กัน

### 8.4 ล็อกช่องทางกู้บัญชีเอง

- นับ `SelfServiceFailedCount` เมื่อรหัสพนักงานพบบัญชีแล้วแต่ส่วนอื่นผิด (เบอร์ / PIN / ลายเซ็น recovery)
- ครบ 5 ⇒ `SelfServiceLockedAt = now()` · ตอบ 423 `SELF_SERVICE_LOCKED` "ติดต่อผู้ดูแลเพื่อปลดล็อก" เฉพาะเมื่อรหัสพนักงาน + เบอร์ตรง (คนที่รู้ทั้งสองอย่างอยู่แล้ว) · นอกนั้นยังตอบ `SELF_SERVICE_INVALID`
- ล็อกนี้ไม่กระทบ `pin/login` / `login` / `device-binding`
- ตัวนับรหัส 4 หลัก (`CodeAttempts`) แยกต่อคำขอ ไม่รวมกับตัวนับนี้

## 9. ผลข้างเคียงกับระบบเดิม

### 9.1 แอปมือถือ

- สร้าง 2 key ตอนผูก: key ประจำเครื่อง (ไม่ต้องยืนยันผู้ใช้) และ recovery key (ต้องปลดล็อกหน้าจอ / ลายนิ้วมือทุกครั้ง) · ทั้งสองไม่ส่งออกจากเครื่อง
- ลายนิ้วมือ = แอปเก็บ PIN ที่เข้ารหัสด้วย key ที่ผูกกับลายนิ้วมือ แล้วเติมให้ (server ยังตรวจ PIN ตามปกติ)
- Android ลบ key เมื่อถอนแอป ⇒ ลงแอปใหม่ต้องผูกใหม่ด้วยรหัสผ่าน (หรือกู้รหัสผ่านถ้ามีเครื่องอื่นที่ผูกไว้)

### 9.2 push

- รหัส 4 หลักและข้อความแจ้งเตือนความปลอดภัยส่งไป push token ของเครื่องที่ผูกอยู่ **โดยไม่สน `PushEnabled` และไม่ต้องมี refresh token ที่ยังไม่หมดอายุ** (ต่างจากกฎของ `Notifications` ปัจจุบัน) · Activation ส่งไป `PushToken` ของคำขอ
- push ใบงานใหม่ของทีม (`TeamJobNotifier`): เครื่องที่ผูกอยู่ใช้เงื่อนไข "ผูกอยู่ + `PushEnabled`" แทน "มี refresh token ที่ยังไม่หมดอายุ" (เพราะแอปไม่เก็บ refresh token ข้ามการเปิดแอปแล้ว) · เครื่องที่ไม่ผูกใช้กฎเดิม
- ส่งผ่าน queue `notification-push` เดิม แต่เป็น job ชนิดใหม่ที่ไม่สร้างแถว `Notifications` (ไม่โผล่ในกล่องข้อความ) · ข้อความ "รหัสยืนยัน 4821 ใช้ได้ 5 นาที อย่าบอกรหัสนี้กับผู้อื่น" — รหัสขึ้นบน lock screen ได้ แต่ใช้ได้กับคำขอของเครื่องที่ขอเท่านั้นและผ่านด่าน PIN / admin มาแล้ว

### 9.3 แจ้งเตือนความปลอดภัย

event `BIND_DEVICE`, `CHANGE_PIN`, `RESET_PIN_SELF`, `RESET_PASSWORD_SELF` ⇒ แถว `Notifications` ชนิดใหม่ `SECURITY_NOTICE` (2) จึงขึ้นในกล่องข้อความของแอปด้วย · push ไปเครื่องที่ผูกอยู่อื่นของบัญชี (ยกเว้นเครื่องที่ทำรายการ ไม่สน `PushEnabled` / refresh): "มีการ{ผูกเครื่องใหม่ …} ถ้าไม่ใช่คุณ กดยกเลิก" · data `{ type: 'security-notice', event, deviceId }` · ปุ่มในแอปเรียก `DELETE /auth/devices/:deviceId`

**แก้โดย DL118 (final review I5)**: การผูกเครื่องตั้ง PIN ของบัญชีใหม่ (§7.2) เจ้าของจึงเปิดแอปด้วย PIN เดิมไม่ได้หลังคนอื่นผูกเครื่อง และไม่มี token ไปเรียก `DELETE` ⇒ เพิ่ม `POST /auth/device-binding/revoke` `{ deviceId, challenge, signature, targetDeviceId }` (`@Public`, rate limit `auth-pin`): challenge จาก `pin/challenge` ของเครื่องที่เซ็น ลายเซ็นด้วย recovery key (ต้องปลดล็อกหน้าจอ) ⇒ ยกเลิกเครื่องเป้าหมายของบัญชีเดียวกันเหมือน `DELETE /auth/devices/:id` · ทุกเครื่องที่ผูกยกเลิกกันได้เท่ากัน (ไม่มีลำดับอาวุโส เพราะ `DELETE` ด้วย token ก็ทำได้อยู่แล้ว) · แอปพาไป `pin/reset` + เปลี่ยนรหัสผ่านต่อทันที

### 9.4 เว็บ หน้า ผู้ใช้ระบบ

- ฟอร์มเพิ่ม / แก้: ช่องรหัสพนักงาน · `TEAM_LEADER` ไม่มีช่องรหัสผ่าน (ใช้การเปิดใช้งาน — §11 ข้อ 1) · ตอน implement: ช่อง `bookingEmployeeRef` เดิมเปลี่ยนชื่อเป็น "รหัสอ้างอิง Booking" (badge "ยังไม่ผูกรหัสอ้างอิง Booking") เพื่อไม่ชนกับ "รหัสพนักงาน" ใหม่ · คำขอเปิดใช้งานแสดงเป็นแผงเหนือตาราง (อนุมัติ / ปฏิเสธ · ปฏิเสธมี dialog ยืนยัน) แทนปุ่มในแถว และ badge "ขอเปิดใช้งานแล้ว" ในแถว
- badge ต่อแถว `TEAM_LEADER`: "รอเปิดใช้งาน" · "มีคำขอเปิดใช้งาน" (ปุ่ม อนุมัติ / ปฏิเสธ พร้อมชื่อรุ่นเครื่อง) · "ผูกเครื่องใหม่เมื่อ …" และ "กู้รหัสผ่านเองเมื่อ …" (7 วันล่าสุด) · "การกู้บัญชีเองถูกล็อก" (ปุ่ม ปลดล็อก)
- เมนูแถว: "รีเซ็ตการเข้าใช้" (dialog ยืนยัน: ล้างรหัสผ่าน PIN และเครื่องทั้งหมด)
- refetch เมื่อได้ hint `users:activation-requested` (payload ว่าง · ส่งเข้า `user:{id}` ของผู้ใช้ active ที่มี `users:manage` อ่าน grant จาก DB)

### 9.5 อื่น ๆ

- Swagger tag `auth` + DTO response ทุก endpoint ใหม่ · `docs/mobile/mobile-api.md` + `local-testing.md` อัปเดต flow ใหม่ (breaking change ของ `/auth/login` แบบ device)
- dev seed: `teamleader1` ได้ `EmployeeCode` + `Phone` ตัวอย่าง
- `PUSH_PROVIDER_DRIVER=mock` log รหัส 4 หลักลง log เฉพาะ `NODE_ENV !== production` เพื่อทดสอบบนเครื่อง dev (ตอน implement: ส่งผ่านฟิลด์ `PushMessage.devCode` ที่ FCM provider ไม่ใส่ใน payload · log ของ mock ใช้ `data.type` แทน title ภาษาไทย)
- blueprint ที่ต้องอัปเดตตอน implement: Part 4 (คอลัมน์ / ตาราง / retention), Part 5 (endpoint / error / rate limit / realtime hint), Part 6 (หน้า ผู้ใช้ระบบ), Part 9 (DL116), README

## 10. Testing

- unit: normalize เบอร์ · `PIN_TOO_WEAK` · คำนวณ `mobileAccess.state` · ตัดสินกฎล็อก
- integration (`*.int-test.ts`, stub push):
  - เปิดใช้งาน: ขอ → อนุมัติ → รหัสผิด 5 ครั้งหมดอายุ → resend → verify → binding พร้อมรหัสผ่าน
  - ผูกเครื่องที่ 3 ⇒ 409 แล้ว `replaceDeviceId` สำเร็จ และเครื่องเก่าถูกเพิกถอน
  - PIN login: ลายเซ็นผิด / replay challenge / PIN ผิด 5 ครั้งล็อก / ผูกใหม่ปลดล็อก
  - ลืมรหัสผ่าน: ข้อมูลผิดทุกแบบได้ `SELF_SERVICE_INVALID` เหมือนกัน · ครบ 5 ล็อก · `pin/login` ยังใช้ได้ระหว่างล็อก · ไม่มีเครื่องรับ ⇒ `NO_BOUND_DEVICE`
  - ลืม PIN ด้วย recovery key: ลายเซ็นจาก key ประจำเครื่องใช้ไม่ได้
  - ระงับ / reset-access ⇒ เครื่องทั้งหมดใช้ `pin/login` ไม่ได้
  - admin ส่ง `password` ให้ `TEAM_LEADER` ⇒ 400 `PASSWORD_SELF_SERVICE` · บัญชีเดิมที่มีรหัสผ่าน login แล้วได้ binding ticket
  - push รหัสไปเครื่องที่ `PushEnabled = false` และ refresh หมดอายุ
  - `route-guard-coverage` + FK index + retention FK test ผ่าน
- rate limit `auth-self-service` / `auth-pin`

## 11. คำตอบของคำถามที่เคยเปิด (ผู้ใช้ 2026-12-15)

1. **admin ตั้งรหัสผ่านให้ `TEAM_LEADER` ไม่ได้แล้ว**: `POST` / `PATCH /users` ที่ส่ง `password` ให้บัญชี `TEAM_LEADER` (หรือเปลี่ยน role เป็น `TEAM_LEADER` พร้อม `password`) ⇒ 400 `PASSWORD_SELF_SERVICE` · หัวหน้าทีมที่เข้าไม่ได้ ⇒ admin ใช้ "รีเซ็ตการเข้าใช้" แล้วหัวหน้าทีมเปิดใช้งานใหม่ · admin จึงไม่รู้รหัสผ่านของหัวหน้าทีมคนใด · ฟอร์มหน้า ผู้ใช้ระบบ ซ่อนช่องรหัสผ่านเมื่อเลือก role `TEAM_LEADER` · เปลี่ยน role จาก `TEAM_LEADER` ไป role web ยังตั้งรหัสผ่านได้ตามปกติ
2. **รหัสเปิดใช้งานอายุ 30 นาที** หลังส่ง (§7.6) · รหัสกู้รหัสผ่าน 5 นาที (§4.7)
3. **บัญชี `TEAM_LEADER` ที่มีอยู่แล้วตอน deploy ผูกเครื่องตอน login ครั้งถัดไป**: login ด้วยรหัสผ่านเดิม (หรือ SSO) ได้ binding ticket ตาม §7.1 แล้วตั้ง PIN + ผูกเครื่องทันที ไม่ต้องขออนุมัติ · migration ไม่แตะ `PasswordHash` เดิม · refresh token ของเครื่องแบบเดิมที่ยังไม่หมดอายุใช้ได้จนกว่าแอปเวอร์ชันใหม่จะเปลี่ยนไปเปิดด้วย PIN (แอปเวอร์ชันใหม่ล้าง token เดิมแล้วพาไป login + ผูกเครื่อง)
