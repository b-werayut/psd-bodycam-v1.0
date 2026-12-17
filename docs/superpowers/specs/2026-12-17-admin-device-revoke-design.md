# ผู้ดูแลดูและยกเลิกมือถือที่ผูกของหัวหน้าทีม + ให้เครื่องที่ถูกยกเลิกหลุดทันที (design)

วันที่ 2026-12-17 · ผู้ตัดสิน: ผู้ใช้ (เพิ่มปุ่มดูรายการมือถือที่ผูกและยกเลิกทีละเครื่องในคอลัมน์เครื่องมือของหน้าผู้ใช้ระบบ แบบระบบเก่า, ปิดช่องว่างให้เครื่องที่ถูกยกเลิกหลุดทันทีด้วยแบบที่ 1) · ผู้ออกแบบ: ส่วนที่ระบุว่า "ผู้ออกแบบเลือก"

สถานะ: ทำแล้ว 2026-12-17 (plan `docs/superpowers/plans/2026-12-17-admin-device-revoke.md`) · บันทึกเป็น DL127 / Q103 ใน Part 9 §9.5 (DL126 / Q102 ถูกใช้กับแท็บคำขอในหน้าผู้ใช้ระบบไปก่อน)

## 1. ปัญหาและเป้าหมาย

วันนี้ผู้ดูแลเห็นแค่ป้าย "ใช้งานแอปแล้ว (N เครื่อง)" (DL125) แต่ไม่รู้ว่าเป็นเครื่องอะไร และทางเดียวที่ตัดเครื่องได้คือ "รีเซ็ตการเข้าใช้" ซึ่งล้างรหัสผ่าน PIN และทุกเครื่องของบัญชี หัวหน้าทีมต้องเปิดใช้งานใหม่ทั้งหมด ระบบเก่า (`Internal-BodyCam`, `UserDevicesDialog` + `GET` / `DELETE /users/:id/devices`) ให้ผู้ดูแลเลือกยกเลิกทีละเครื่องได้

เป้าหมาย:
- ผู้ดูแลเห็นว่าหัวหน้าทีมแต่ละคนผูกมือถือเครื่องไหนอยู่
- ผู้ดูแลยกเลิกเครื่องเดียวได้ (เช่นมือถือหาย หรือเปลี่ยนเครื่อง) โดยเครื่องอื่นของบัญชีใช้ต่อได้ และไม่ต้องเปิดใช้งานใหม่
- เครื่องที่ถูกยกเลิกหลุดทันทีจริง แม้แอปพลาด event `session:revoked`

ช่องว่างที่มีวันนี้ (ตรวจจากโค้ด 2026-12-17):
1. `JwtAuthGuard` เช็คแค่ลายเซ็นและเวลาหมดอายุของ access token (อายุ 15 นาที, `ACCESS_TOKEN_TTL`) socket handshake (`RealtimeGateway.authenticate`) เช็คแค่บัญชียังใช้งานได้ เครื่องที่พลาด event แล้วกลับมาภายใน 15 นาทียังเรียก API และต่อ socket ได้จน token หมดอายุ
2. ภาพสดที่เปิดค้าง: media proxy (`StreamingService.media`) เช็คสิทธิ์ทุกครั้งที่ดึง playlist / segment แต่ `StreamingSessions` ไม่รู้ว่าเปิดจากเครื่องไหน ภาพสดจากเครื่องที่ถูกยกเลิกจึงเล่นต่อได้จนจอหมดอายุ ช่องนี้เกิดกับ "รีเซ็ตการเข้าใช้" ด้วย เพราะบัญชียังใช้งานได้และยังอยู่ในทีม

## 2. ขอบเขต

- เฉพาะบัญชี `TEAM_LEADER` (มีแต่บัญชีนี้ที่มีเครื่องผูก)
- ผู้ที่ใช้ได้: ผู้ถือ `users:manage` (`ADMIN`) และ `SUPER_ADMIN` ตามกติกาเดิมของหน้าผู้ใช้ระบบ (`ADMIN` ไม่เห็นบัญชี `SUPER_ADMIN`)
- การเช็คเครื่องใหม่ใช้กับ token มือถือ (มี claim `did`) เท่านั้น token เว็บไม่เปลี่ยน

Non-goals:
- ปิดช่องว่าง 15 นาทีของ token เว็บหลังระงับบัญชี / ลบบัญชี / เปลี่ยนบทบาท
- เช็คว่าบทบาทยังเป็น `TEAM_LEADER` ทุก request (เปลี่ยนบทบาทยังพึ่ง refresh เหมือนเดิม)
- แจ้งเตือน push ไปเครื่องอื่นของบัญชีเมื่อผู้ดูแลยกเลิกเครื่อง (ผู้ดูแลโทรแจ้งเอง)
- แสดงประวัติเครื่องที่ยกเลิกแล้ว หรือเครื่องที่ login ค้างแต่ยังไม่ผูก
- ให้ผู้ดูแลแก้ชื่อเครื่อง หรือเปิด / ปิดแจ้งเตือนของเครื่อง
- ตัด socket ที่ต่อค้างอยู่เมื่อคำสั่งตัด (`revokeDeviceSessions` ผ่าน Redis adapter / emitter) ไปไม่ถึง เช่น api หลาย replica แล้ว Redis ล่ม ไม่มีการเช็ค socket ที่ต่ออยู่ซ้ำเป็นรอบ (ผู้ใช้ยอมรับช่องนี้ 2026-12-17: ช่วงนั้น REST, refresh และภาพสดถูกบล็อกแล้ว เหลือแค่ข้อมูลที่ push ทาง socket)

Anti-goals (ถ้าเกิดถือว่าพัง แม้หน้าจะใช้งานได้):
- ยกเลิกเครื่องแล้ว เครื่องนั้นยังเรียก API ใดๆ ด้วย token เดิมได้สำเร็จ หรือต่อ socket ใหม่ได้ (จนกว่าเครื่องเดิมจะ login และผูกใหม่ด้วยรหัสผ่าน + PIN ดู §4)
- ยกเลิกเครื่องแล้ว ภาพสดที่เปิดจากเครื่องนั้นยังได้ segment ใหม่
- ยกเลิกเครื่องหนึ่งแล้วอีกเครื่องของบัญชีเดียวกันหลุด หรือภาพสดของอีกเครื่องถูกตัด
- request ปกติของแอปที่เครื่องยังผูกอยู่ถูกปฏิเสธ
- ผู้ดูแลเห็นหรือยกเลิกเครื่องของบัญชีที่ตัวเองมองไม่เห็นได้

## 3. Approaches

| แบบ | วิธี | ข้อดี | ข้อเสีย |
|---|---|---|---|
| **1 (เลือก)** | token มือถือทุก request และ socket handshake ต้องผ่านการเช็คใน DB ว่าเครื่องยังผูกอยู่และบัญชียังใช้งานได้ · `StreamingSessions` เก็บ `UserDeviceId` แล้ว media proxy ปิดจอของเครื่องที่ไม่ผูกแล้ว | หลุดทันทีจริง · ครอบคลุมทุกทางที่ยกเลิกเครื่องโดยไม่ต้องแก้ทีละจุด · ตัดเฉพาะเครื่องนั้น · ไม่พึ่ง Redis | query หา row ด้วย PK 1 ครั้งต่อ request มือถือ และต่อการดึง playlist / segment ของจอที่เปิดจากมือถือ · migration 1 ตัว |
| 2 | ตอนยกเลิก เขียน Redis denylist อายุ 15 นาที guard เช็ค key · ปิดภาพสดทุกจอของ user | ไม่ต้อง migration · เร็วกว่าเล็กน้อย | Redis ล่ม = ช่องว่างกลับมา หรือล็อกมือถือทุกคน · ทุกทางยกเลิกต้องจำเขียน key · เครื่องอีกเครื่องโดนตัดภาพสด |
| 3 (ตัดทิ้ง) | ลดอายุ access token มือถือเหลือ 1 นาที | ไม่ต้องเช็คต่อ request | ไม่ปิดจริง · refresh ถี่ขึ้น 15 เท่า · ภาพสดยังค้าง |

ผู้ใช้เลือกแบบที่ 1 (2026-12-17)

## 4. นิยาม "เครื่องที่ยังใช้งานได้"

แถว `UserDevices` ที่ `Id` = `did` และ `UserId` = `sub` ของ token, `IsRevoked = false`, `BoundAt IS NOT NULL` และเจ้าของบัญชี `Users.Status = 1` และ `IsDeleted = false`

ทุกทางที่ทำให้เครื่องใช้ไม่ได้ในวันนี้เข้าเงื่อนไขนี้อยู่แล้ว จึงไม่ต้องแก้ทางเหล่านั้น:
- ยกเลิกทีละเครื่อง (`revokeInTx`: ผู้ดูแลใหม่, `DELETE /auth/devices/:id`, signed revoke, ผูกเครื่องใหม่แทนเครื่องเดิม `replaceDeviceId`) ⇒ `IsRevoked = true` + ล้าง `BoundAt`
- `cutAllSessions` (ระงับ, ลบ, รีเซ็ตการเข้าใช้ และทางอื่นที่เรียก) ⇒ ล้าง `BoundAt` ทุกเครื่องของบัญชี
- ระงับ / ลบบัญชี ⇒ `Users.Status` / `IsDeleted`

logout ของเครื่องที่ผูกอยู่ไม่ยกเลิกการผูก (DL116) token เดิมของเครื่องนั้นจึงยังผ่าน ซึ่งถูกต้อง เพราะเป็นเครื่องของเจ้าของเองและแอปทิ้ง token แล้ว

**ผูกใหม่บนเครื่องเดิม (ผู้ออกแบบเลือก):** ผูกเครื่องใหม่ด้วย installation เดิม upsert กลับมาเป็นแถว `UserDevices` เดิม (`Id` เดิม) ถ้าผูกใหม่ภายใน 15 นาทีหลังถูกยกเลิก access token เก่าของเครื่องนั้นจะผ่านอีกครั้ง ยอมรับได้ เพราะการผูกใหม่ต้องรู้รหัสผ่านและ PIN และเป็นเครื่องเดียวกัน ไม่เทียบ `iat` ของ token กับ `BoundAt`

**refresh ใช้เงื่อนไขเดียวกัน (ผู้ออกแบบเลือก):** วันนี้ `TokensService.rotate` เช็คแค่ `UserDevices.IsRevoked` ไม่เช็ค `BoundAt` refresh token ของเครื่องที่ login ก่อน DL116 แล้วไม่เคยผูก (ไม่ได้ถูกตัดตอน migration `0021`) จึงยัง refresh ได้ ถ้าไม่แก้ เครื่องแบบนั้นจะ refresh ผ่านแล้วได้ 401 จาก guard ทุก request และแอปจะวน refresh ไม่จบ ให้ `rotate` ใช้เงื่อนไข §4 เดียวกัน (ไม่ผ่าน ⇒ 401 `DEVICE_REVOKED` และตัด refresh token นั้น) เครื่องแบบนั้นจะกลับไปหน้า login แล้วผูกตาม DL116

## 5. Server

### 5.1 เช็คเครื่องทุก request ของ token มือถือ

- `JwtAuthGuard`: เมื่อ token มี `did` ให้เช็คตาม §4 ก่อนตั้ง `req.user` ไม่ผ่าน ⇒ 401 `DEVICE_REVOKED` ข้อความ "เครื่องนี้ถูกยกเลิกแล้ว เข้าสู่ระบบใหม่" (code เดียวกับที่ `/auth/refresh` ใช้อยู่ แอปที่จัดการ `DEVICE_REVOKED` ไว้แล้วไม่ต้องแก้)
- route `@Public` ไม่เช็ค (guard ข้ามอยู่แล้ว)
- `RealtimeGateway.authenticate`: token ที่มี `did` ต้องผ่านเงื่อนไขเดียวกัน ไม่ผ่าน ⇒ ปฏิเสธการต่อ (`Error('device revoked')`)
- `TokensService.rotate` (refresh ของ token มือถือ) ใช้เงื่อนไขเดียวกันแทนการเช็คแค่ `IsRevoked` (§4)
- เงื่อนไขอยู่ที่เดียว (ฟังก์ชันหรือ service ร่วมใน `common/auth`) ใช้ทั้ง guard, gateway และ refresh
- ไม่ cache (cache ทำให้ช่องว่างกลับมา) query เดียว join `UserDevices` กับ `Users` ด้วย PK

### 5.2 ภาพสดผูกกับเครื่อง

- migration ใหม่ (append-only หลัง go-live, เลขถัดจากล่าสุดตอนเริ่มทำ ตอนนี้คือ `0024`): `StreamingSessions."UserDeviceId" bigint NULL REFERENCES "UserDevices"("Id")` + index `IX_Stream_UserDevice ("UserDeviceId") WHERE "UserDeviceId" IS NOT NULL`
- `startLive` / `startPlayback` บันทึก `UserDeviceId = user.userDeviceId` (null สำหรับเว็บ)
- `StreamingService.media`: เมื่อ `row.UserDeviceId` ไม่ null และเครื่องไม่ผ่าน §4 ⇒ ปิดจอ (`end(row, 4)`, เหตุผลเดียวกับเสียสิทธิ์) แล้วตอบ 404 `STREAM_NOT_FOUND` · เช็คทุกครั้งที่ดึง ไม่ใช้ cache 15 วินาทีของ team scope
- ผลคือจอของเครื่องที่ถูกยกเลิกหยุดได้ภายในรอบดึง segment ถัดไป (ไม่กี่วินาที) ไม่ว่ายกเลิกด้วยทางไหน รวมรีเซ็ตการเข้าใช้
- จอของเครื่องอื่นในบัญชีเดียวกันมี `UserDeviceId` ต่างกันจึงไม่โดน
- `UserDevices` ไม่อยู่ใน retention FK ใหม่จึงไม่ต้องเพิ่มกติกา retention (`StreamingSessions` ถูกลบตามเดิม 12 เดือน) แต่ต้องผ่าน integration test ที่ตรวจ FK / index ที่มีอยู่

### 5.3 API สำหรับผู้ดูแล

ทั้งสอง route อยู่ใน `UsersController`, `@RequirePermission('users:manage')`, ไม่ `@TeamScoped`, ใช้ `visible(actor, id)` เดิม (บัญชีที่มองไม่เห็นหรือไม่มี ⇒ 404 `NOT_FOUND`) และบัญชีที่ไม่ใช่ `TEAM_LEADER` ⇒ 400 `MOBILE_ACCESS_NOT_APPLICABLE` (error เดิม)

- `GET /api/users/:id/devices` ⇒ `{ data: AdminUserDeviceView[] }` เฉพาะเครื่องที่ผูกอยู่ (`IsRevoked = false` และ `BoundAt IS NOT NULL`) เรียง `BoundAt` ใหม่ก่อน · ไม่ audit (อ่านอย่างเดียว เหมือน `GET /users`) · ฟิลด์ที่ dialog ใช้: `id`, `platform`, `deviceName`, `boundAt`, `lastSeenAt`, `pinLocked`, `pushEnabled` (ผู้ออกแบบเลือก: ใช้ `UserDeviceView` / `UserDeviceListDto` เดิมของ `/auth/devices` ซึ่งมีฟิลด์เหล่านี้ครบ ไม่สร้าง DTO ใหม่)
- `DELETE /api/users/:id/devices/:deviceId` ⇒ `RevokedDeviceDto` เดิม (`id`, `revoked`, `revokedSessions`, `revokedPushTokens`) · audit `REVOKE_USER_DEVICE` / `UserDevices` (code เดียวกับยกเลิกเอง ผู้กระทำแยกได้จาก actor ของ audit) · เรียก `revokeInTx` ใน transaction แล้ว `disconnect` หลัง commit ด้วยเหตุผลใหม่ `REVOKE_REASON.DEVICE_BY_ADMIN` = "ผู้ดูแลยกเลิกเครื่องนี้แล้ว" · เครื่องที่ไม่ใช่ของบัญชีนี้ ถูกยกเลิกแล้ว หรือยังไม่ผูก ⇒ 404 `USER_DEVICE_NOT_FOUND` · `deviceId` ผิดรูป ⇒ 400 `VALIDATION_FAILED` (`ParseBigIntPipe`)
- `availableActions` ของแถว: เพิ่ม `manage-devices` ในกรณีเดียวกับ `reset-access` (ผู้กระทำมี `users:manage` หรือเป็น `SUPER_ADMIN` และเป้าหมายเป็น `TEAM_LEADER`)
- route ใหม่ต้องเข้า `route-guard-coverage.int-test.ts` และ Swagger (tag `users`, response DTO)

### 5.4 ผลต่อเครื่องที่ถูกยกเลิก (หลังทำ)

1. ทันที: `session:revoked` scope `device` + reason ใหม่ แล้ว socket หลุด (เหมือนเดิม)
2. request ถัดไปด้วย token เดิม ⇒ 401 `DEVICE_REVOKED` ทุก endpoint (ใหม่)
3. ต่อ socket ใหม่ไม่ได้ (ใหม่)
4. refresh ⇒ 401 `DEVICE_REVOKED`, PIN login ⇒ `DEVICE_REVOKED` (เหมือนเดิม · refresh ของเครื่องที่ไม่เคยผูกก็ได้ `DEVICE_REVOKED` ด้วย ใหม่)
5. ภาพสดที่เปิดค้างหยุดที่การดึง segment ถัดไป (ใหม่)
6. refresh token และ push token ของเครื่องถูกตัด (เหมือนเดิม)

กลับมาใช้ได้ด้วย login ใหม่และผูกเครื่องใหม่ตาม DL116 (นับโควตา 2 เครื่อง)

## 6. Client (หน้าผู้ใช้ระบบ)

- เมนูแถว (คอลัมน์เครื่องมือ) เพิ่ม "มือถือที่ผูก" เมื่อแถวมี `manage-devices`
- กดแล้วเปิด `UserDevicesDialog`: ตารางเครื่องที่ผูก คอลัมน์ ชื่อเครื่อง (ไม่มีชื่อ ⇒ แสดงแพลตฟอร์ม), แพลตฟอร์ม (Android / iOS), ผูกเมื่อ, ใช้งานล่าสุด, ป้าย "PIN ถูกล็อก" / "ปิดแจ้งเตือน" เมื่อเป็นจริง, ปุ่ม "ยกเลิกเครื่องนี้" ต่อแถว
- ยกเลิกต้องผ่าน confirm (tone destructive) ข้อความบอกว่าเครื่องจะหลุดทันที ภาพสดจะหยุด และหัวหน้าทีมต้อง login และผูกเครื่องใหม่ถ้าจะใช้เครื่องนี้อีก
- สำเร็จ ⇒ toast + refetch รายการเครื่อง และ `['users']` (ป้าย DL125 เปลี่ยนจำนวน) · ผิดพลาด ⇒ toast ข้อความจาก server แล้ว refetch
- ว่าง ⇒ "ยังไม่มีมือถือที่ผูก"
- ข้อความ i18n th / en ห้ามระบุแหล่งข้อมูล (DL64)
- reuse ของระบบเก่าได้ (`client/src/features/users/components/UserDevicesDialog.tsx`) แต่ตัดส่วนที่ไม่มีในระบบนี้ (web platform, biometric, revoked rows, deviceId / appVersion)
- หน้านี้มีงานอื่นกำลังแก้พร้อมกัน (tab ในหน้าผู้ใช้, `renderUsersPage`) ผู้ทำต้องอ่านไฟล์ล่าสุดก่อนแก้และไม่ทับงานนั้น

## 7. เอกสาร

- `docs/mobile/mobile-api.md` + `device-binding-pin.md` (+ `device-binding-flows.md` ถ้ามีตารางผลการยกเลิก): token มือถือที่เครื่องถูกยกเลิก / ไม่ผูก / บัญชีถูกระงับ ได้ 401 `DEVICE_REVOKED` จากทุก endpoint และต่อ socket ไม่ได้ แอปให้ล้าง token แล้วไปหน้า login (แอปที่ refresh เมื่อได้ 401 แล้วจัดการ `DEVICE_REVOKED` อยู่แล้วทำงานถูกโดยไม่ต้องแก้) · ภาพสดของเครื่องนั้นได้ 404 · reason ใหม่ของ `session:revoked`
- blueprint: Part 4 (`StreamingSessions.UserDeviceId` + index), Part 5 (2 endpoint, action `manage-devices`, `DEVICE_REVOKED` จาก guard), Part 6 (dialog ในหน้าผู้ใช้ระบบ), Part 9 DL127 / Q103, README ถ้าสรุปเรื่องนี้
- `docs/guides/admin-mobile-team-leader.md`: หัวข้อมือถือหาย / เปลี่ยนเครื่อง ให้ใช้ "มือถือที่ผูก" ยกเลิกเครื่องเดียวแทนรีเซ็ตการเข้าใช้
- `CLAUDE.md`: สรุปสั้นในหัวข้อ device binding + migration ใหม่

## 8. ทดสอบ

- unit: ฟังก์ชันเช็คเครื่อง, guard (มี / ไม่มี `did`, ผ่าน / ไม่ผ่าน), `availableUserActions`
- integration:
  - token มือถือของเครื่องที่ถูกยกเลิก (ทุกทาง: ผู้ดูแล, เอง, รีเซ็ตการเข้าใช้, ระงับบัญชี) เรียก `/mobile/me` ⇒ 401 `DEVICE_REVOKED` · เครื่องที่ยังผูกของบัญชีเดียวกันยังได้ 200
  - refresh token ของเครื่องที่ `BoundAt` null ⇒ 401 `DEVICE_REVOKED`
  - socket handshake ด้วย token ของเครื่องที่ถูกยกเลิกถูกปฏิเสธ
  - ภาพสดที่เปิดจากเครื่อง A หยุด (404 + row ปิดด้วย `EndReason` 4) หลังยกเลิกเครื่อง A ส่วนจอของเครื่อง B เล่นต่อ · จอเว็บ (`UserDeviceId` null) ไม่ถูกกระทบ
  - admin endpoint: scope (`ADMIN` มองไม่เห็น `SUPER_ADMIN`), ไม่ใช่ `TEAM_LEADER` ⇒ 400, เครื่องของบัญชีอื่น / ยกเลิกแล้ว ⇒ 404, ไม่มี `users:manage` ⇒ 403, audit ถูกเขียน, `session:revoked` ถูกส่งหลัง commit
- client: dialog (โหลด, ว่าง, ผิดพลาด, ยกเลิกผ่าน confirm, toast, refetch), เมนูแถวแสดงตาม `availableActions`
- coverage 100% ทั้ง server และ client ตาม pipeline · ไม่มี comment ในโค้ด

## 9. ที่ปล่อยให้ผู้ทำตัดสิน

- ชื่อ / ตำแหน่งของฟังก์ชันเช็คเครื่องร่วมใน `common/auth` และวิธี inject DB เข้า `JwtAuthGuard`
- ชื่อ DTO และ i18n key
- ลำดับคอลัมน์และ layout ของ dialog ตามระบบ design ที่มี
