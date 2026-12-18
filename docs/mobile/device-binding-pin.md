# ผูกเครื่อง, PIN และกู้บัญชีเอง

เอกสารนี้อธิบาย API สำหรับผูกเครื่อง เปิดแอปด้วย PIN หรือ biometric และกู้บัญชีเองของแอปหัวหน้าทีม ลำดับการใช้งานของแต่ละกรณีอยู่ใน [device-binding-flows.md](device-binding-flows.md) ส่วน API อื่น เช่น token, ใบงาน, ภาพสด และ push ใบงาน อยู่ใน [mobile-api.md](mobile-api.md)

ตัวอย่าง JSON ใช้ token และลายเซ็นแบบย่อ ทุก endpoint ในเอกสารนี้เรียกได้โดยไม่ต้องมี token ยกเว้น `POST /auth/pin/change`, `POST /auth/biometric/enable` และ `POST /auth/biometric/disable`

เพิ่ม biometric login แบบสมัครใจตามหัวข้อ 5.1 เครื่องที่ผูกอยู่แล้วเลือกเปิดใช้ได้จากหน้าตั้งค่า และแอปที่ใช้ PIN อย่างเดียวยังเรียก API เดิมได้

ก่อนเชื่อมต่อกับ Backend ล่าสุด ให้ปรับแอปสำหรับการกู้ PIN / ยกเลิกเครื่องตามหัวข้อ 7–8 ซึ่งเปลี่ยนข้อความที่ใช้เซ็นลายเซ็น และรองรับ error ใหม่ `DEVICE_SESSION_REVOKED`, `RECOVERY_KEY_INVALID` รวมถึง `DEVICE_PIN_LOCKED` จาก API ที่ใช้ token ประจำเครื่อง ตรวจครบ [Acceptance Test](acceptance-test.md) ก่อนส่งมอบแอป

## สิ่งที่เปลี่ยนจากแอปเวอร์ชันเดิม

แอปเวอร์ชันก่อนวันที่ 2026-12-15 ใช้กับ server นี้ไม่ได้ เพราะเรื่องเหล่านี้เปลี่ยน:
- `POST /auth/login` และ `POST /auth/azure` ที่ส่ง `device` ไม่คืน token แล้ว server คืน `bindingTicket` แทน แอปต้องผูกเครื่องก่อนจึงได้ token
- server ตรวจ PIN เอง แอปเลิกตรวจ PIN ในเครื่อง
- ผู้ดูแลไม่ตั้งรหัสผ่านให้หัวหน้าทีมแล้ว หัวหน้าทีมเปิดใช้งานบัญชีเองจากแอป
- logout จากเครื่องที่ผูกแล้วไม่ลบ push token ของเครื่องนั้น เครื่องยังได้รับรหัสยืนยันและแจ้งเตือนความปลอดภัย
- `GET /auth/devices` มีฟิลด์ใหม่ `boundAt`, `pinLocked` และ `biometricEnabled`
- กล่องข้อความมี `type` ใหม่ชื่อ `security-notice`

## 1. สิ่งที่ใช้ยืนยันตัวตน

| สิ่งที่ใช้ | เก็บที่ไหน | ใช้ตอนไหน |
|---|---|---|
| รหัสผ่าน หรือบัญชี Microsoft | ผู้ใช้จำเอง | login ก่อนผูกเครื่อง |
| PIN 6 หลัก | ผู้ใช้จำเอง server เก็บแค่ค่า hash | เปิดแอป เปิดใช้ biometric และขอกู้รหัสผ่าน |
| key ประจำเครื่อง | Android Keystore หรือ iOS Secure Enclave | เซ็น challenge ตอนเปิดแอปด้วย PIN ใช้ได้โดยไม่ต้องปลดล็อกหน้าจอ |
| key กู้ PIN | Android Keystore หรือ iOS Secure Enclave | กู้ PIN และยกเลิกเครื่องอื่น ผู้ใช้ต้องสแกนลายนิ้วมือหรือใส่รหัสปลดล็อกหน้าจอทุกครั้งที่ใช้ |
| key สำหรับ biometric login (เลือกเปิดใช้ได้) | Android Keystore หรือ iOS Secure Enclave | เซ็น challenge เพื่อเข้าแอปหลังผ่าน biometric ของระบบทุกครั้ง |
| รหัสพนักงานและเบอร์โทร | ผู้ดูแลกรอกไว้ในหน้า ผู้ใช้ระบบ | บอกว่าเป็นบัญชีไหนตอนกู้บัญชีเอง |
| รหัสยืนยัน 4 หลัก | server ส่งทาง push | เปิดใช้งานบัญชี และตั้งรหัสผ่านใหม่ |

PIN เป็นของบัญชี ถ้าบัญชีผูกไว้ 2 เครื่อง ทั้งสองเครื่องใช้ PIN เดียวกัน

server ไม่ยืนยันตัวตนด้วยรหัสพนักงานและเบอร์โทรอย่างเดียว เพราะคนอื่นรู้ข้อมูลนี้ได้ ทุกครั้งต้องมีอย่างใดอย่างหนึ่งคู่กันด้วย คือ PIN, ลายเซ็นของ key กู้ PIN หรือการอนุมัติของผู้ดูแล

## 2. ผลของ login

รูปแบบ request ของ login อยู่ใน mobile-api.md หัวข้อ 2.3 และ 2.4 เมื่อส่ง `device` มาด้วย `POST /auth/login` และ `POST /auth/azure` ตอบ 200 แบบนี้:

```json
{
  "bindingTicket": "FnU7iMdXXPBhkZTGvEEJ…",
  "expiresIn": 600,
  "boundDevices": [],
  "pinSet": false
}
```

- `bindingTicket` ใช้กับ `POST /auth/device-binding` ได้ภายใน 10 นาที
- ticket ใช้ผูกเครื่องสำเร็จได้ครั้งเดียว
- ticket ใช้ไม่ได้ทันทีเมื่อรหัสผ่าน PIN หรือการผูก Microsoft ของบัญชีเปลี่ยนหลังจาก server ออก ticket เช่น ผู้ดูแลกด รีเซ็ตการเข้าใช้ กรณีนี้ server ตอบ 401 `BINDING_TICKET_INVALID` ให้ login ใหม่
- เมื่อผู้ดูแลปิด SSO ticket ที่ออกผ่าน SSO จะใช้ไม่ได้แม้เปิด SSO กลับมาแล้ว ส่วน ticket จาก Username/Password ยังใช้ได้ตามอายุปกติ
- `boundDevices` คือเครื่องที่ผูกอยู่แล้วของบัญชีนี้ แต่ละตัวมี `id`, `deviceName`, `platform` และ `boundAt`
- `pinSet` บอกว่าบัญชีนี้ตั้ง PIN แล้วหรือยัง ถ้าเป็น `true` ให้บอกผู้ใช้ว่าจะใส่ PIN เดิมหรือตั้ง PIN ใหม่ก็ได้ เพราะ PIN ที่ส่งตอนผูกเครื่องจะแทน PIN เดิมของบัญชี
- login บนเครื่องที่ผูกอยู่แล้วก็ได้ ticket เหมือนกัน การผูกซ้ำเป็นวิธีปลดล็อกเครื่องที่ใส่ PIN ผิดครบ 5 ครั้ง
- บัญชีที่ยังไม่เปิดใช้งานไม่มีรหัสผ่าน จึง login ไม่ผ่าน ให้พาไปหน้าเปิดใช้งานตามหัวข้อ 9

## 3. ผูกเครื่อง

ก่อนผูกเครื่อง แอปสร้าง key ECDSA P-256 สองคู่ คือ key ประจำเครื่องและ key กู้ PIN วิธีสร้างอยู่ในหัวข้อ 4 private key ไม่ออกจากเครื่อง

`POST /auth/device-binding`

```json
{
  "bindingTicket": "FnU7iMdXXPBhkZTGvEEJ…",
  "publicKey": "MFkwEwYHKoZIzj0CAQYI…",
  "recoveryPublicKey": "MFkwEwYHKoZIzj0CAQYI…",
  "pin": "258147",
  "pushToken": "<FCM registration token>"
}
```

กรณีเปิดใช้งาน ใช้ `bindingTicket` ที่ได้จาก `POST /auth/activation/verify` (หัวข้อ 9 ขั้นที่ 4) และต้องส่ง `newPassword` ที่ผู้ใช้ตั้งไปด้วย รหัสยืนยัน 4 หลักไม่ต้องส่งซ้ำ เพราะยืนยันไปแล้วตอนขอ ticket ส่วนลืมรหัสผ่านไม่ผ่าน endpoint นี้ ดูหัวข้อ 10

```json
{
  "bindingTicket": "Fi57b_DJKr29z5EJCk4M…",
  "publicKey": "MFkwEwYHKoZIzj0CAQYI…",
  "recoveryPublicKey": "MFkwEwYHKoZIzj0CAQYI…",
  "pin": "258147",
  "newPassword": "Field-Leader-2026",
  "pushToken": "<FCM registration token>"
}
```

| ฟิลด์ | บังคับ | ความหมาย |
|---|---|---|
| `bindingTicket` | ใช่ | ticket จาก login หรือจากการยืนยันรหัสเปิดใช้งาน |
| `publicKey` | ใช่ | public key ของ key ประจำเครื่อง แบบ SPKI ในรูป DER แล้วเข้ารหัส base64 |
| `recoveryPublicKey` | ใช่ | public key ของ key กู้ PIN รูปแบบเดียวกับ `publicKey` ต้องเป็นคนละ key กับ key ประจำเครื่อง |
| `pin` | ใช่ | ตัวเลข 6 หลัก ห้ามเลขเดียวกันทั้งชุดและเลขเรียงขึ้นหรือลง เช่น `111111`, `123456`, `987654`, `901234` |
| `newPassword` | เมื่อ ticket มาจากการเปิดใช้งาน | รหัสผ่านใหม่ยาว 10 ถึง 200 ตัวอักษร |
| `replaceDeviceId` | ไม่ | `id` ของเครื่องที่จะยกเลิกแล้วผูกเครื่องนี้แทน เลือกจาก `boundDevices` ที่ได้ตอน login แม้มีเพียงเครื่องเดียว หรือจาก `details.devices` หลังได้ 409 `DEVICE_LIMIT_REACHED` |
| `pushToken` | ไม่ แต่ควรส่ง | FCM token ของเครื่องนี้ server ผูก token กับเครื่องทันที เครื่องจึงรับรหัสยืนยันได้ |

ตอบ 200:

```json
{
  "accessToken": "eyJhbGciOiJIUzI1NiJ9…",
  "refreshToken": "RoXZLr2D85aNxVMXvvQxPwrlMdajaItG44tNh_i1KeI",
  "user": {
    "id": "7",
    "username": "teamleader1",
    "firstName": "สมหญิง",
    "lastName": "รักงาน",
    "email": null,
    "roleCode": "TEAM_LEADER",
    "roleName": "หัวหน้าทีม",
    "permissions": ["tracking:view", "work-orders:read", "booking:read", "devices:read", "streaming:view-live", "notifications:read"]
  },
  "device": { "id": "3", "installationId": "dd651fca-1108-4325-817c-b641c1d5d2c6" }
}
```

| HTTP | code | แอปทำอะไร |
|---|---|---|
| 400 | `PIN_TOO_WEAK` | ให้ผู้ใช้ตั้ง PIN ใหม่ แสดง `message` |
| 400 | `VALIDATION_FAILED` | key ไม่ใช่ P-256 หรือ ticket มาจากการเปิดใช้งานแต่ไม่ได้ส่ง `newPassword` |
| 401 | `BINDING_TICKET_INVALID` | ticket หมดอายุหรือใช้ไม่ได้แล้ว ให้ login ใหม่ หรือยืนยันรหัสเปิดใช้งานใหม่ |
| 404 | `USER_DEVICE_NOT_FOUND` | `replaceDeviceId` ไม่ใช่เครื่องที่ผูกอยู่ของบัญชีนี้ |
| 409 | `DEVICE_LIMIT_REACHED` | บัญชีผูกครบ 2 เครื่องแล้ว `details.devices` เป็นรายการแบบเดียวกับ `boundDevices` ให้ผู้ใช้เลือกเครื่องที่จะยกเลิก แล้วเรียกซ้ำพร้อม `replaceDeviceId` ด้วย ticket เดิม |

หลังผูกเครื่องสำเร็จ:
1. เก็บ `device.id` ไว้ถาวร ค่านี้ไม่ใช่ความลับ แอปใช้ตอนเปิดแอปด้วย PIN
2. เก็บ `accessToken` และ `refreshToken` ไว้ในหน่วยความจำระหว่างที่แอปเปิดอยู่เท่านั้น ครั้งต่อไปให้ถาม PIN หรือใช้ biometric เมื่อผู้ใช้เปิดใช้งานแล้วตามหัวข้อ 5.1
3. ถ้ายังไม่ได้ส่ง `pushToken` ให้ลงทะเบียน push token ตาม mobile-api.md หัวข้อ 8.1
4. เรียก `GET /mobile/me` แล้วเปิดหน้ารายการใบงาน
5. แสดง `user.username` ในหน้าตั้งค่า และแสดงทันทีหลังเปิดใช้งานบัญชี เพราะ `POST /auth/login` รับเฉพาะ username ไม่รับรหัสพนักงาน หัวหน้าทีมที่เปิดใช้งานเองจะไม่เคยพิมพ์ username มาก่อน

server ส่งแจ้งเตือนความปลอดภัยไปที่เครื่องอื่นของบัญชีทุกครั้งที่มีการผูกเครื่องใหม่ รายละเอียดอยู่ในหัวข้อ 11

## 4. สร้าง key และลายเซ็น

Android:
- สร้างด้วย `KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, "AndroidKeyStore")` และ `KeyGenParameterSpec` ที่ใช้ `PURPOSE_SIGN`, `ECGenParameterSpec("secp256r1")` และ `DIGEST_SHA256`
- `publicKey.encoded` เป็น SPKI DER อยู่แล้ว ให้เข้ารหัส base64 แล้วส่ง
- key กู้ PIN สร้างแยกจาก key ประจำเครื่อง ใส่ `setUserAuthenticationRequired(true)` และบน Android API 30+ ใช้ `setUserAuthenticationParameters(0, AUTH_BIOMETRIC_STRONG or AUTH_DEVICE_CREDENTIAL)` เพื่อบังคับยืนยันทุกครั้ง เซ็นผ่าน `BiometricPrompt` ด้วย `CryptoObject(Signature)` และ authenticator ที่สอดคล้องกับ key ผู้ใช้จึงใช้ biometric ที่รองรับหรือรหัสล็อกหน้าจอได้ ตรวจสอบความสามารถของ OS สำหรับ Android รุ่นเก่า หากเครื่องสร้าง recovery key ที่ยืนยันทุกครั้งไม่ได้ ให้แจ้งว่าเครื่องไม่รองรับการผูกเครื่องด้วย flow นี้ ห้ามลดเงื่อนไขป้องกัน key เพื่อให้ผูกสำเร็จ

iOS:
- สร้างด้วย `SecKeyCreateRandomKey` ชนิด `kSecAttrKeyTypeECSECPrimeRandom` ขนาด 256 bit ใน Secure Enclave
- key กู้ PIN ใช้ `SecAccessControlCreateWithFlags` กับ `kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly` และ flags `[.privateKeyUsage, .userPresence]` ใช้ `LAContext` ใหม่ต่อการเซ็นหนึ่งครั้ง ระบบเลือก Face ID / Touch ID หรือรหัสปลดล็อกหน้าจอได้ตามความสามารถ
- `SecKeyCopyExternalRepresentation` ให้ public key แบบ raw ยาว 65 byte แอปต้องต่อ header SPKI ของ P-256 ไว้ข้างหน้าก่อนเข้ารหัส base64 header นี้ในรูป hex คือ `3059301306072a8648ce3d020106082a8648ce3d030107034200`

อ้างอิงระบบบังคับการใช้ key ยืนยันแต่ละครั้ง [Android auth-per-use keys](https://developer.android.com/identity/sign-in/biometric-auth) และข้อกำหนดของ iOS [SecAccessControlCreateFlags](https://developer.apple.com/documentation/security/secaccesscontrolcreateflags) / [WhenPasscodeSetThisDeviceOnly](https://developer.apple.com/documentation/security/ksecattraccessiblewhenpasscodesetthisdeviceonly)

มือถือต้องตั้งล็อกหน้าจอไว้ก่อนผูกเครื่อง:
- key กู้ PIN ต้องปลดล็อกหน้าจอทุกครั้งที่ใช้ มือถือที่ไม่ได้ตั้งล็อกหน้าจอจึงสร้าง key นี้ไม่ได้ และ server ไม่รับการผูกเครื่องที่ไม่มี `recoveryPublicKey`
- ก่อนสร้าง key ให้เช็กด้วย `KeyguardManager.isDeviceSecure()` บน Android หรือ `LAContext.canEvaluatePolicy(.deviceOwnerAuthentication)` บน iOS
- ถ้ายังไม่ได้ตั้ง ให้บอกผู้ใช้ไปตั้งรหัส PIN, รูปแบบ หรือลายนิ้วมือของมือถือก่อน และมีปุ่มเปิดหน้าตั้งค่าของมือถือ
- ห้ามสร้าง key กู้ PIN แบบไม่ต้องปลดล็อกหน้าจอแทน เพราะคนที่ได้มือถือไปและรู้รหัสพนักงานกับเบอร์โทรจะตั้ง PIN ใหม่ได้

ถ้าผู้ใช้ปิดล็อกหน้าจอหลังผูกเครื่อง key กู้ PIN จะใช้ไม่ได้ Android โยน `KeyPermanentlyInvalidatedException` ส่วน iOS อาจลบ key ทิ้ง ขึ้นกับการตั้งค่า access control ของ key การเปิดแอปด้วย PIN ยังใช้ได้ เพราะ key ประจำเครื่องไม่ต้องปลดล็อกหน้าจอ แอปต้องจับ error นี้ในหัวข้อ 7 และ 8 แล้วพาผู้ใช้ไป login ด้วยรหัสผ่านเพื่อผูกเครื่องใหม่ ทีม mobile ควรทดสอบกรณีนี้บนเครื่องจริงทั้งสองระบบ

ลายเซ็นคือ ECDSA SHA-256 ของข้อความตาม endpoint ทั้ง string แบบ UTF-8 เข้ารหัส DER แล้ว base64 `Signature.getInstance("SHA256withECDSA")` ของ Android และ `.ecdsaSignatureMessageX962SHA256` ของ iOS ให้ผลแบบ DER อยู่แล้ว PIN login เซ็น challenge ตรงตัว ส่วน PIN reset และยกเลิกเครื่องเซ็นข้อความเฉพาะรายการตามหัวข้อ 7–8

ตัวอย่าง Node.js สำหรับทดสอบอยู่ด้านล่าง สคริปต์ที่ทำครบทุกขั้นอยู่ใน [local-testing.md](local-testing.md) หัวข้อ 8

```js
import { generateKeyPairSync, sign } from 'node:crypto';
const pair = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const publicKey = pair.publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
const signature = sign('sha256', Buffer.from(challenge), pair.privateKey).toString('base64');
```

## 5. เปิดแอปด้วย PIN

server ตรวจ PIN และนับครั้งที่ผิด แอปให้ใส่ PIN ทุกครั้งที่เลือกวิธีนี้ ผู้ใช้ที่เปิดใช้ biometric สามารถเข้าแอปด้วยวิธีในหัวข้อ 5.1 ได้

1. `POST /auth/pin/challenge` ส่ง `{ "deviceId": "3" }` server ตอบ 200 `{ "challenge": "e_VSSHpxMUQ63Yv059Q_…", "expiresIn": 60 }` ถึง `deviceId` จะไม่มีจริง server ก็ตอบรูปแบบเดียวกัน
2. เซ็น `challenge` ด้วย key ประจำเครื่อง แล้วเรียก `POST /auth/pin/login`

```json
{
  "deviceId": "3",
  "challenge": "e_VSSHpxMUQ63Yv059Q_…",
  "signature": "MEUCIAPIJRCbY9G+G7/9…",
  "pin": "258147"
}
```

server ตอบ 200 รูปแบบเดียวกับผูกเครื่อง คือ `accessToken`, `refreshToken`, `user` และ `device`

challenge ใช้ได้ครั้งเดียวภายใน 60 วินาที การใช้ challenge ที่ยืนยันลายเซ็นแล้วทำให้ challenge PIN ก่อนหน้าทั้งหมดของเครื่องใช้ไม่ได้ รวมถึงเมื่อส่ง PIN ผิด ให้ขอ challenge ใหม่ทุกครั้งที่ลองอีกครั้ง หากคำตอบหายหรือหมดเวลา อย่าส่งลายเซ็นเดิมซ้ำหรือเดาว่าจำนวนครั้ง PIN ผิดลดลงเอง

ตัวอย่างเมื่อ PIN ผิด:

```json
{
  "statusCode": 401,
  "code": "PIN_INVALID",
  "message": "PIN ไม่ถูกต้อง เหลืออีก 4 ครั้ง",
  "correlationId": "929182b7-18c2-46be-820a-aca69072f4de",
  "details": { "remainingAttempts": 4 }
}
```

| HTTP | code | แอปทำอะไร |
|---|---|---|
| 401 | `PIN_INVALID` | ให้ใส่ใหม่ และแสดงจำนวนครั้งที่เหลือจาก `details.remainingAttempts` |
| 423 | `DEVICE_PIN_LOCKED` | ใส่ผิดครบ 5 ครั้ง เครื่องนี้ถูกล็อก ตัด access token, refresh token, socket และสิทธิ์ภาพสดของเครื่องนี้ ให้เก็บ `device.id` และ key ไว้แล้ว login ด้วยรหัสผ่านหรือ Microsoft เพื่อผูกเครื่องใหม่ หรือกู้ PIN ตามหัวข้อ 7 |
| 401 | `DEVICE_SESSION_REVOKED` | session ของ binding ก่อนหน้าหรือ session ก่อนถูกล็อกใช้ไม่ได้แล้ว ล้าง token แล้วกลับหน้า PIN / biometric หาก key เดิมใช้ไม่ได้ให้ผูกเครื่องใหม่ |
| 401 | `PIN_CHALLENGE_INVALID` | challenge หมดอายุ ใช้ซ้ำ หรือลายเซ็นไม่ตรง ให้ขอ challenge ใหม่หนึ่งครั้ง ถ้ายังได้ code นี้อีก key ในเครื่องอาจหายไป ให้ผูกเครื่องใหม่ |
| 401 | `DEVICE_REVOKED` | เครื่องถูกยกเลิก หรือผู้ดูแลรีเซ็ตหรือระงับบัญชี ให้ล้างข้อมูลในแอปแล้วไปหน้า login (endpoint อื่นที่ใช้ token ของเครื่องก็ตอบ code นี้ทันทีด้วยเหตุเดียวกัน) |

### 5.1 เปิดแอปด้วย Face ID / biometric (ทางเลือก)

เจ้าหน้าที่เลือกเปิดหรือปิดฟีเจอร์เองได้ต่อเครื่อง ค่าเริ่มต้นของทุกเครื่องคือปิด เครื่องที่รองรับใบหน้าหรือลายนิ้วมือที่ใช้กับ key เข้ารหัสได้จึงเลือกเปิดใช้ได้ PIN ยังจำเป็นตอนผูกเครื่องและเป็นทางเลือกเมื่อสแกนไม่ผ่าน

**สร้าง key ชุดที่สามสำหรับ biometric login**

- ใช้ ECDSA P-256 และรูปแบบ public key / signature ตามหัวข้อ 4 โดยสร้าง alias แยกจาก key ประจำเครื่องและ key กู้ PIN ผูก alias กับ `device.id` และบัญชี Private key ต้องอยู่ใน Keystore / Secure Enclave เท่านั้น
- Android: ตรวจ `BiometricManager.canAuthenticate(BIOMETRIC_STRONG)` สร้าง key ใน Android Keystore ด้วย `PURPOSE_SIGN`, `DIGEST_SHA256`, `setUserAuthenticationRequired(true)`, `setUserAuthenticationParameters(0, AUTH_BIOMETRIC_STRONG)` (API 30+) และ `setInvalidatedByBiometricEnrollment(true)` สำหรับเครื่องรุ่นเก่าใช้ key แบบ auth-per-use ที่รองรับ `BIOMETRIC_STRONG` หรือให้ใช้ PIN หากไม่รองรับ ให้เซ็นผ่าน `BiometricPrompt` โดยส่ง `CryptoObject(Signature)` ที่ initialize ด้วย private key นี้ ตั้ง `allowedAuthenticators` เป็น `BIOMETRIC_STRONG` เท่านั้น Android ที่มี Face Unlock แบบ weak ใช้เปิดแอปทางนี้ไม่ได้ ระบบจะเลือก modality ที่รองรับตามเครื่อง
- iOS: ตรวจ `.deviceOwnerAuthenticationWithBiometrics` และ `biometryType` สร้าง key ใน Secure Enclave ด้วย access control `kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly` และ flags `[.privateKeyUsage, .biometryCurrentSet]` ใช้ `LAContext` ใหม่สำหรับการเซ็นแต่ละครั้ง ตั้ง `NSFaceIDUsageDescription` ใน Info.plist
- key ชุดนี้ต้องบังคับยืนยัน biometric ทุกครั้งที่เซ็น การใส่รหัสล็อกหน้าจอมือถือใช้แทนไม่ได้ ให้กลับมาที่ PIN ของแอปแทน การเพิ่มหรือลงทะเบียน biometric ใหม่ต้องทำให้ key เก่าใช้ไม่ได้
- API ตรวจลายเซ็นและการผูก key กับเครื่อง Server ไม่ได้รับรูปใบหน้า ลายนิ้วมือ หรือ PIN เมื่อ login ด้วย biometric ทั้งนี้ server ไม่สามารถตรวจชนิดเซนเซอร์หรือข้อกำหนดของ key จาก public key เพียงอย่างเดียว ทีม mobile ต้องบังคับใช้ข้อกำหนดข้างต้นในแอปจริง

อ้างอิง [Android BiometricPrompt และ auth-per-use keys](https://developer.android.com/identity/sign-in/biometric-auth) และ [Apple biometryCurrentSet](https://developer.apple.com/documentation/security/secaccesscontrolcreateflags/biometrycurrentset) / [Face ID usage description](https://developer.apple.com/documentation/bundleresources/information-property-list/nsfaceidusagedescription)

**ขอ challenge (ไม่ต้องมี token)** `POST /auth/biometric/challenge`

```json
{ "deviceId": "3" }
```

ตอบ 200 `{ "challenge": "…", "expiresIn": 60 }` ถึง `deviceId` จะไม่มีจริง server ก็ตอบรูปแบบเดียวกัน เซ็น string ทั้งหมดตามหัวข้อ 4 Challenge นี้ใช้กับ endpoint biometric เท่านั้น เมื่อเปิดใช้หรือ login สำเร็จ challenge ก่อนหน้าทั้งหมดของเครื่องนี้จะใช้ไม่ได้ ให้ขอใหม่ก่อนแต่ละรายการ

**เปิดใช้/เปลี่ยน key** `POST /auth/biometric/enable`

1. เข้าแอปบนเครื่องที่ผูกไว้ แล้วผู้ใช้เลือกเปิดใช้ในหน้าตั้งค่า
2. ให้กรอก PIN ปัจจุบัน สร้าง key ใหม่ ขอ biometric challenge และเซ็น challenge ด้วย biometric key ใหม่ผ่านหน้าสแกนของระบบ จากนั้นให้ key ประจำเครื่อง (ชุดเดิมที่ใช้กับ PIN login) เซ็นข้อความ `biometric-enable:<challenge>:<publicKey>` ทั้ง string แบบ UTF-8 โดยแทนค่าด้วย challenge และ publicKey ที่จะส่งใน body ตรงตัว เพื่อยืนยันว่าเครื่องที่เคยผูกเป็นเครื่องที่ขอเปิดใช้ key นี้
3. ส่ง `Authorization: Bearer <accessToken>` ของเครื่องนั้น และ body

```json
{
  "deviceId": "3",
  "challenge": "…",
  "signature": "…",
  "publicKey": "MFkwEwYHKoZIzj0CAQYI…",
  "deviceSignature": "…",
  "currentPin": "258147"
}
```

ตอบ 204 ไม่มี body จึงเก็บ alias และสถานะเปิดใช้ของเครื่องไว้ในแอป ลบ key เดิมเมื่อเปิด key ใหม่สำเร็จ ถ้าคำตอบหายระหว่างทาง ให้ตรวจ `GET /auth/devices` และลองเปิดแอปด้วย key ใหม่ หากใช้ไม่ได้ให้เข้าแอปด้วย PIN แล้วเปิดใหม่ server ตรวจ PIN และนับครั้งผิดรวมกับการใส่ PIN เข้าแอป หากกรอกผิดต้องขอ challenge ใหม่ก่อนลองอีกครั้ง เมื่อเปิดใช้หรือเปลี่ยน key สำเร็จ server บันทึก `biometric-enabled` และส่งแจ้งเตือนความปลอดภัยไปเครื่องอื่นของบัญชี

**เข้าสู่ระบบ** `POST /auth/biometric/login` (ไม่ต้องมี token)

1. ถ้าเปิดใช้แล้วและ key ยังใช้ได้ ให้แสดงปุ่ม Face ID / สแกนใบหน้า / สแกนลายนิ้วมือ ตามชนิดที่ระบบรองรับ พร้อมทางเลือกใส่ PIN
2. ขอ biometric challenge แล้วให้ระบบสแกนและเซ็นด้วย biometric key
3. ส่ง body ต่อไปนี้

```json
{
  "deviceId": "3",
  "challenge": "…",
  "signature": "…"
}
```

ตอบ 200 เป็น `accessToken`, `refreshToken`, `user`, `device` เหมือน `pin/login` เก็บ token ในหน่วยความจำและเข้าแอปได้ทันที การสแกนไม่ผ่านหรือถูกยกเลิกที่ OS ให้กลับหน้า PIN โดยไม่ส่ง login และไม่มีผลกับจำนวนครั้ง PIN ผิด การ login ด้วย biometric ไม่ล้างจำนวนครั้งที่ PIN ผิด หากเครื่องถูกล็อกเพราะ PIN ผิดครบ 5 ครั้ง ต้องกู้ PIN หรือผูกเครื่องใหม่ตามเดิม

**ปิดใช้** `POST /auth/biometric/disable` ส่ง bearer token ของเครื่องปัจจุบัน ไม่มี body Server ตอบ 204 และยกเลิก key กับ challenge ของเครื่องนี้ ลบ biometric private key และสถานะในเครื่องหลังได้ 204 ถ้าปิดตอน offline ให้หยุดเสนอการสแกนทันทีและส่งคำขอปิดอีกครั้งเมื่อเข้าด้วย PIN ได้ Endpoint เรียกซ้ำได้

การตรวจสถานะหลังเข้าแอปใช้ `GET /auth/devices` เลือกแถวที่ `id` ตรงกับ `device.id` ฟิลด์ `biometricEnabled: true` หมายถึง server มี key ที่เปิดใช้ไว้ ต้องตรวจความพร้อมของ key ในเครื่องด้วย การผูกเครื่องซ้ำ การเพิกถอนเครื่อง และผู้ดูแลรีเซ็ตการเข้าใช้ จะล้างการเปิด biometric ของเครื่องที่ได้รับผล กระบวนการ logout ปกติ เปลี่ยน PIN หรือกู้ PIN จะคงการเปิดใช้ไว้

| HTTP | code | แอปทำอะไร |
|---|---|---|
| 400 | `VALIDATION_FAILED` | payload หรือ public key ไม่ถูกต้อง ให้สร้าง key ใหม่เมื่อจำเป็น |
| 401 | `BIOMETRIC_CHALLENGE_INVALID` | challenge หมดอายุ ใช้ซ้ำ หรือลายเซ็นไม่ตรง ขอ challenge ใหม่แล้วสแกนอีกครั้ง ถ้ายังไม่ได้ให้กลับ PIN |
| 401 | `BIOMETRIC_NOT_ENABLED` | กลับ PIN และปิดสถานะ biometric ในเครื่อง |
| 401 | `PIN_INVALID` (ตอนเปิดใช้) | แสดง `details.remainingAttempts` และขอ challenge ใหม่ก่อนลองอีกครั้ง |
| 401 | `DEVICE_REVOKED` | ล้าง token, device.id และ key ทั้งหมด แล้วไปหน้า login |
| 403 | `FORBIDDEN` | token ไม่ใช่ของเครื่องที่ผูกอยู่ หรือ `deviceId` ไม่ตรง |
| 423 | `DEVICE_PIN_LOCKED` | ไปกู้ PIN หรือผูกเครื่องใหม่ |
| 429 | `TOO_MANY_REQUESTS` | รอตาม `details.retryAfterSeconds` |

ถ้า OS แจ้ง key invalidated หรือผู้ใช้เปลี่ยนชุดใบหน้า/ลายนิ้วมือ ให้กลับ PIN แล้วให้ผู้ใช้เลือกเปิดใช้ใหม่ด้วย key ใหม่ OS lockout หรือผู้ใช้ยกเลิกสแกนให้ใช้ PIN ของแอปและไม่ส่งคำขอ login ถ้าเซ็นไม่ได้ ห้ามสร้าง key ที่ไม่มีการป้องกัน biometric แทน

## 6. เปลี่ยน PIN

`POST /auth/pin/change` ส่ง header `Authorization` และ body `{ "currentPin": "258147", "newPin": "369258" }` server ตอบ 204

- PIN เดิมที่ผิดนับรวมกับการล็อกเครื่อง จึงได้ 401 `PIN_INVALID` หรือ 423 `DEVICE_PIN_LOCKED` ได้
- ต้องใช้ access token ที่ได้จากเครื่องที่ผูกแล้ว ไม่งั้น server ตอบ 403 `FORBIDDEN`
- server ส่งแจ้งเตือนความปลอดภัยไปที่เครื่องอื่นของบัญชี

## 7. กู้ PIN ด้วย key กู้ PIN

ใช้บนเครื่องที่ผูกไว้เมื่อผู้ใช้ลืม PIN หรือเครื่องถูกล็อก PIN วิธีอื่นของการลืม PIN อยู่ใน device-binding-flows.md ถ้า key กู้ PIN ใช้ไม่ได้เพราะผู้ใช้ปิดล็อกหน้าจอ ให้พาไป login ด้วยรหัสผ่านตามหัวข้อ 4

1. ขอ challenge ตามหัวข้อ 5 ข้อ 1
2. ให้ผู้ใช้ยืนยันกับระบบมือถือ แล้วใช้ key กู้ PIN เซ็นข้อความ `pin-reset:<challenge>:<newPin>` โดยแทน `<challenge>` และ `<newPin>` ด้วยค่าที่จะส่งใน body ตรงตัว ไม่มีเครื่องหมาย `< >` หรือ whitespace เพิ่ม เช่น `pin-reset:IcftC6eEGDBqcO4_8i5m…:369258` การสแกนหน้าเพื่อเข้าแอปใช้ key คนละชุดและใช้เซ็นรายการนี้ไม่ได้
3. เรียก `POST /auth/pin/reset`

```json
{
  "deviceId": "3",
  "employeeCode": "EMP-0002",
  "phone": "0812345678",
  "challenge": "IcftC6eEGDBqcO4_8i5m…",
  "signature": "MEQCIDhqNfjJOFzRtZVH…",
  "newPin": "369258"
}
```

server ตอบ 200 รูปแบบเดียวกับ `pin/login` แล้วปลดล็อก PIN ของเครื่องนี้ PIN ใหม่มีผลทุกเครื่องของบัญชี แต่ lock และการเปิดใช้ biometric เป็นรายเครื่อง เครื่องอื่นที่เคยถูกล็อกยังต้องกู้ PIN หรือผูกซ้ำด้วยตัวเอง Session ที่ถูกตัดเพราะ lock จะใช้ไม่ได้แม้ปลดล็อกแล้ว

| HTTP | code | แอปทำอะไร |
|---|---|---|
| 400 | `SELF_SERVICE_INVALID` | รหัสพนักงาน เบอร์โทร หรือลายเซ็นไม่ตรง ข้อความเดียวกันทุกกรณี |
| 423 | `SELF_SERVICE_LOCKED` | ข้อมูลผิดครบ 5 ครั้ง ให้ติดต่อผู้ดูแลเพื่อปลดล็อก |
| 400 | `PIN_TOO_WEAK` | ให้ตั้ง PIN ใหม่ |
| 401 | `PIN_CHALLENGE_INVALID` | challenge หมดอายุหรือใช้ซ้ำ ให้ขอใหม่ |
| 401 | `RECOVERY_KEY_INVALID` | key เดิมไม่ผ่านเงื่อนไขการแยก key ให้ login ด้วยรหัสผ่าน/Microsoft แล้วผูกเครื่องใหม่ หากทำไม่ได้ให้ผู้ดูแลช่วย |
| 401 | `DEVICE_REVOKED` | เครื่องนี้ถูกยกเลิกแล้ว ให้ไปหน้า login |

## 8. ยกเลิกเครื่องที่ไม่ใช่ของคุณ

ใช้เมื่อได้แจ้งเตือน `device-bound` ว่ามีการผูกเครื่องใหม่ แต่ผู้ใช้ไม่ได้ทำเอง การผูกเครื่องใหม่ตั้ง PIN ของบัญชีใหม่ด้วย ผู้ใช้จึงเปิดแอปด้วย PIN เดิมไม่ได้แล้ว endpoint นี้ให้เครื่องที่ผูกไว้ยกเลิกเครื่องอื่นของบัญชีเดียวกันด้วยลายเซ็นของ key กู้ PIN โดยไม่ต้องมี token และไม่ต้องใส่ PIN

1. ขอ challenge ด้วย `deviceId` ของเครื่องนี้ ตามหัวข้อ 5 ข้อ 1
2. แสดงเครื่องที่จะยกเลิกให้ผู้ใช้ยืนยัน แล้วใช้ key กู้ PIN เซ็นข้อความ `device-revoke:<challenge>:<targetDeviceId>` โดยแทนค่าตรงกับ body ไม่มีเครื่องหมาย `< >` หรือ whitespace เพิ่ม เช่น `device-revoke:IcftC6eEGDBqcO4_8i5m…:4`
3. เรียก `POST /auth/device-binding/revoke`

```json
{
  "deviceId": "3",
  "challenge": "IcftC6eEGDBqcO4_8i5m…",
  "signature": "MEUCIQDx3YzTmP0Mk8vh…",
  "targetDeviceId": "4"
}
```

- `targetDeviceId` คือ `data.deviceId` ในแจ้งเตือน หรือ `id` จาก `GET /auth/devices` หากแจ้งเตือนไม่มี deviceId ให้แสดงรายการเครื่องเพื่อเลือกเอง หาก deviceId ตรงกับเครื่องนี้ อย่าเสนอปุ่มยกเลิกเครื่องอื่นโดยอัตโนมัติ ให้แสดงสถานะของเครื่องนี้และนโยบายปิด biometric หรือให้ผู้ดูแลช่วยตามกรณี
- server ตอบ 204 ไม่มี body
- server ยกเลิกการผูกของเครื่อง `targetDeviceId` ตัด refresh token และ push token ของเครื่องนั้น และส่ง `session:revoked` ให้ socket ของเครื่องนั้นก่อนตัดการเชื่อมต่อ
- access token ที่เครื่องนั้นได้ไปแล้วใช้ไม่ได้ทันที ทุกคำขอได้ 401 `DEVICE_REVOKED` ต่อ socket ใหม่ไม่ได้ และภาพสดที่เปิดอยู่หยุดที่ segment ถัดไป
- ใช้ได้แม้เครื่องนี้ถูกล็อก PIN อยู่
- ใช้ key ประจำเครื่องเซ็นไม่ได้ ต้องเป็น key กู้ PIN

| HTTP | code | แอปทำอะไร |
|---|---|---|
| 401 | `PIN_CHALLENGE_INVALID` | challenge หมดอายุ ใช้ซ้ำ หรือลายเซ็นไม่ตรง ให้ขอ challenge ใหม่ |
| 401 | `DEVICE_REVOKED` | เครื่องนี้เองถูกยกเลิกแล้ว หรือผู้ดูแลรีเซ็ตหรือระงับบัญชี ให้ไปหน้า login |
| 401 | `RECOVERY_KEY_INVALID` | key กู้ PIN เดิมใช้ไม่ได้ ให้ผูกเครื่องใหม่หรือให้ผู้ดูแลช่วยยกเลิกเครื่องเป้าหมาย |
| 404 | `USER_DEVICE_NOT_FOUND` | `targetDeviceId` ไม่ใช่เครื่องของบัญชีนี้ |

หลังยกเลิกสำเร็จ ให้พาผู้ใช้ทำสองขั้นนี้ต่อทันที:
1. ตั้ง PIN ใหม่ด้วย `POST /auth/pin/reset` ตามหัวข้อ 7 ซึ่งเข้าระบบให้ด้วย
2. เปลี่ยนรหัสผ่านตาม mobile-api.md หัวข้อ 3.6 เพราะคนที่ผูกเครื่องรู้รหัสผ่านอยู่ และจะ login แล้วผูกเครื่องกลับมาได้ ถ้าเขาเปลี่ยนรหัสผ่านไปแล้ว ให้ใช้ลืมรหัสผ่านตามหัวข้อ 10 รหัสยืนยันจะไปที่เครื่องที่ยังผูกอยู่เท่านั้น

เครื่องที่ผูกทุกเครื่องของบัญชียกเลิกกันได้เท่ากัน เครื่องที่ทำก่อนจะมีผล แอปจึงควรเปิดหน้านี้ทันทีเมื่อผู้ใช้กดแจ้งเตือน

## 9. เปิดใช้งานบัญชีครั้งแรก

ผู้ดูแลสร้างบัญชีหัวหน้าทีมโดยไม่ตั้งรหัสผ่าน แต่กรอกรหัสพนักงานและเบอร์โทรไว้ บัญชีแบบนี้อยู่ในสถานะ รอเปิดใช้งาน บัญชีที่ login ด้วย Microsoft ได้ไม่ต้องเปิดใช้งาน

ขั้นที่ 1 ขอเปิดใช้งาน `POST /auth/activation/request`

```json
{
  "employeeCode": "EMP-0002",
  "phone": "0812345678",
  "installationId": "fb7e37ca-bf5a-4885-8f49-98ad9a1e2fd7",
  "platform": 1,
  "deviceName": "Pixel 8",
  "pushToken": "<FCM registration token>"
}
```

server ตอบ 200 `{ "requestId": "2" }`

- `phone` จะมีขีดหรือเว้นวรรคก็ได้ server ใช้เฉพาะตัวเลข และรับ `+66` แทน `0` ได้
- `pushToken` บังคับ เพราะ server ส่งรหัสยืนยันไปที่ token นี้เท่านั้น
- รหัสพนักงานหรือเบอร์โทรไม่ตรง หรือบัญชีเปิดใช้งานไปแล้ว server ตอบ 400 `SELF_SERVICE_INVALID` ข้อความเดียวกันทุกกรณี
- ข้อมูลผิดครบ 5 ครั้ง server ล็อกช่องทางกู้บัญชีเองของบัญชีนั้น และตอบ 423 `SELF_SERVICE_LOCKED` จนกว่าผู้ดูแลจะปลดล็อก
- บัญชีหนึ่งขอรหัสได้ 3 ครั้งต่อชั่วโมง นับรวมกับการกู้รหัสผ่าน ถ้าเกิน server ตอบ 429 `CODE_RATE_LIMITED`

ขั้นที่ 2 รอผู้ดูแลอนุมัติ แอปแสดงหน้ารอ แล้วเรียก `GET /auth/activation/{requestId}?installationId=…` ทุก 10 ถึง 15 วินาที server ตอบ `{ "status": "pending-approval" }`

| `status` | ความหมาย | แอปทำอะไร |
|---|---|---|
| `pending-approval` | รอผู้ดูแลอนุมัติ | แสดงหน้ารอต่อ ผู้ดูแลควรโทรยืนยันตัวตนก่อนอนุมัติ |
| `code-sent` | ผู้ดูแลอนุมัติแล้วและ server ส่งรหัสแล้ว | ไปหน้ากรอกรหัส |
| `rejected` | ผู้ดูแลปฏิเสธ | ให้ติดต่อผู้ดูแล |
| `expired` | คำขอหรือรหัสหมดอายุ | ส่งรหัสใหม่ตามขั้นที่ 5 หรือขอใหม่ตั้งแต่ขั้นที่ 1 |
| `used` | ใช้รหัสไปแล้ว | ไปผูกเครื่อง |

- `installationId` ต้องตรงกับตอนขอ ไม่งั้น server ตอบ 404 `NOT_FOUND`
- คำขอที่ไม่มีใครอนุมัติภายใน 24 ชั่วโมงจะหมดอายุ

ขั้นที่ 3 ผู้ดูแลกดอนุมัติบนเว็บ แอปได้ push รหัส 4 หลัก รหัสใช้ได้ 30 นาที

ขั้นที่ 4 ยืนยันรหัส `POST /auth/activation/verify` ส่ง `{ "requestId": "2", "installationId": "…", "code": "1005" }` server ตอบ 200 `{ "bindingTicket": "Fi57b_DJKr29z5EJCk4M…", "expiresIn": 600 }` จากนั้นผูกเครื่องตามหัวข้อ 3 โดยส่ง `newPassword` ที่ผู้ใช้ตั้งไปด้วย

- รหัสผิด server ตอบ 400 `CODE_INVALID`
- ผิดครั้งที่ 5 หรือรหัสหมดอายุ server ตอบ 410 `CODE_EXPIRED`

ขั้นที่ 5 ส่งรหัสใหม่เมื่อไม่ได้รับรหัสหรือรหัสหมดอายุ `POST /auth/activation/{requestId}/resend` ส่ง `{ "installationId": "…" }`

- ทำได้ภายใน 24 ชั่วโมงหลังผู้ดูแลอนุมัติ ไม่ต้องขออนุมัติซ้ำ
- server ตอบ 200 `{ "requestId": "3" }` ซึ่งเป็นคำขอใหม่ ให้ใช้ `requestId` ใหม่ตอน poll และตอนยืนยันรหัส
- คำขอที่ยังไม่อนุมัติ ถูกปฏิเสธ หรือบัญชีถูกรีเซ็ตหรือระงับไปแล้ว server ตอบ 409 `ACTIVATION_REQUEST_STATE_CONFLICT`

## 10. ลืมรหัสผ่าน

ผู้ใช้ต้องรู้ PIN และบัญชีต้องมีเครื่องที่ผูกไว้ซึ่งลงทะเบียน push token แล้วอย่างน้อยหนึ่งเครื่อง จะเป็นเครื่องที่ใช้อยู่หรือเครื่องอื่นก็ได้ ทำได้ตลอด 24 ชั่วโมงโดยไม่ต้องรอผู้ดูแล

ขั้นที่ 1 `POST /auth/password-reset/request`

```json
{
  "employeeCode": "EMP-0002",
  "phone": "081-234-5678",
  "pin": "258147",
  "installationId": "dd651fca-1108-4325-817c-b641c1d5d2c6"
}
```

server ตอบ 200 `{ "requestId": "1", "expiresIn": 300 }` แล้วส่งรหัส 4 หลักทาง push ไปทุกเครื่องที่ผูกไว้ รหัสใช้ได้ 5 นาที

ขั้นที่ 2 `POST /auth/password-reset/verify` ส่งรหัสยืนยันกับรหัสผ่านใหม่ใน call เดียวกัน

```json
{
  "requestId": "1",
  "installationId": "dd651fca-1108-4325-817c-b641c1d5d2c6",
  "code": "2828",
  "newPassword": "Field-Reset-2026"
}
```

server ตอบ 204 แล้วผู้ใช้ login ด้วยรหัสผ่านใหม่ได้ เครื่องที่ผูกไว้ยังเปิดด้วย PIN หรือ biometric ที่เปิดไว้ได้ตามเดิม กรณีนี้ไม่มี `bindingTicket` และไม่ต้องเรียก `POST /auth/device-binding` ต่างจากการเปิดใช้งานในหัวข้อ 9

- `installationId` ตอนยืนยันต้องเป็นเครื่องเดียวกับตอนขอ ไม่งั้น server ตอบ 400 `CODE_INVALID`

| HTTP | code | แอปทำอะไร |
|---|---|---|
| 400 | `SELF_SERVICE_INVALID` | รหัสพนักงาน เบอร์โทร หรือ PIN ไม่ตรง ข้อความเดียวกันทุกกรณี |
| 423 | `SELF_SERVICE_LOCKED` | ข้อมูลผิดครบ 5 ครั้ง ให้ติดต่อผู้ดูแลเพื่อปลดล็อก เครื่องที่ผูกไว้ยังเปิดด้วย PIN ได้ |
| 409 | `NO_BOUND_DEVICE` | ไม่มีเครื่องที่รับรหัสได้ ให้ติดต่อผู้ดูแล |
| 429 | `CODE_RATE_LIMITED` | ขอรหัสเกิน 3 ครั้งต่อชั่วโมง |
| 400 | `CODE_INVALID` | รหัสผิด ให้ใส่ใหม่ |
| 410 | `CODE_EXPIRED` | รหัสหมดอายุหรือผิดครบ 5 ครั้ง ให้ขอรหัสใหม่ |

## 11. push รหัสยืนยันและแจ้งเตือนความปลอดภัย

push สองแบบนี้ไม่ขึ้นกับ `pushEnabled` ของเครื่อง ผู้ใช้ปิดได้แค่ push ใบงาน

รหัสยืนยัน:

```json
{
  "notification": { "title": "รหัสยืนยัน", "body": "รหัสยืนยัน 1005 ใช้ได้ 30 นาที อย่าบอกรหัสนี้กับผู้อื่น" },
  "data": { "type": "auth-code", "purpose": "activation", "requestId": "2" }
}
```

- server ส่งไปที่ `pushToken` ของคำขอเปิดใช้งาน หรือไปทุกเครื่องที่ผูกไว้เมื่อกู้รหัสผ่าน
- `purpose` เป็น `activation` หรือ `password-reset` แอปเปิดหน้ากรอกรหัสของ `requestId` นั้นได้เลย
- รหัสยืนยันไม่เข้ากล่องข้อความ
- ห้ามเขียนรหัสลง log ของแอป

แจ้งเตือนความปลอดภัย:

```json
{
  "notification": { "title": "ความปลอดภัยของบัญชี", "body": "มีการผูกเครื่องใหม่กับบัญชีของคุณ ถ้าไม่ใช่คุณ กดยกเลิกเครื่องนั้นทันที" },
  "data": { "type": "security-notice", "notificationId": "6", "event": "device-bound", "deviceId": "4", "link": "bodycam://security" }
}
```

| `event` | เกิดเมื่อ |
|---|---|
| `device-bound` | มีการผูกเครื่องใหม่ |
| `pin-changed` | มีการเปลี่ยน PIN |
| `pin-reset` | มีการกู้ PIN ด้วย key กู้ PIN |
| `biometric-enabled` | มีการเปิดใช้หรือเปลี่ยน key สำหรับ biometric login |
| `password-reset` | มีการตั้งรหัสผ่านใหม่ด้วยรหัสยืนยัน |

- server ส่งไปที่เครื่องที่ผูกไว้ทุกเครื่อง ยกเว้นเครื่องที่ทำรายการ และเพิ่มรายการเข้ากล่องข้อความด้วย
- `deviceId` คือเครื่องที่ทำรายการ ค่านี้ว่างเมื่อทำผ่านรหัสยืนยัน เช่น ตั้งรหัสผ่านใหม่
- เมื่อผู้ใช้กดแจ้งเตือน ให้เปิดหน้าแจ้งเตือนความปลอดภัยที่มีปุ่มยกเลิกเครื่องนั้น หน้านี้ต้องเปิดได้โดยไม่ต้องใส่ PIN รายละเอียดอยู่ใน device-binding-flows.md หน้า 9
- push ไม่มีชื่อเครื่อง แอปที่เข้าระบบอยู่หาชื่อได้จาก `GET /auth/devices`
- ถ้าแอปยังเข้าระบบอยู่ ปุ่มนี้เรียก `DELETE /auth/devices/{deviceId}`
- ถ้า PIN เปิดแอปไม่ได้แล้ว ปุ่มนี้เรียก `POST /auth/device-binding/revoke` ตามหัวข้อ 8

## 12. ขีดจำกัดจำนวนครั้งต่อ IP

เกินแล้ว server ตอบ 429 `TOO_MANY_REQUESTS` ให้รอตาม `details.retryAfterSeconds` ผู้ดูแลระบบปรับค่าได้ที่ server

| กลุ่ม | ขีดจำกัด | endpoint |
|---|---|---|
| ผูกเครื่อง | 60 ครั้งต่อนาที | `POST /auth/device-binding` |
| PIN / biometric | 30 ครั้งต่อนาที | `POST /auth/pin/challenge`, `POST /auth/pin/login`, `POST /auth/biometric/challenge`, `POST /auth/biometric/login`, `POST /auth/biometric/enable`, `POST /auth/device-binding/revoke`, `GET /auth/activation/{requestId}` |
| กู้บัญชีเอง | 10 ครั้งต่อชั่วโมง | `POST /auth/pin/reset`, `POST /auth/password-reset/request`, `POST /auth/password-reset/verify`, `POST /auth/activation/request`, `POST /auth/activation/verify`, `POST /auth/activation/{requestId}/resend` |

ขีดจำกัดของรหัสยืนยันเป็นต่อบัญชี ไม่ใช่ต่อ IP คือขอได้ 3 ครั้งต่อชั่วโมง ผิดได้ 5 ครั้งต่อรหัส

## 13. error code ของเรื่องนี้

| HTTP | code | เกิดที่ |
|---|---|---|
| 400 | `PIN_TOO_WEAK` | `/auth/device-binding`, `/auth/pin/change`, `/auth/pin/reset` |
| 400 | `SELF_SERVICE_INVALID` | `/auth/password-reset/request`, `/auth/activation/request`, `/auth/pin/reset` |
| 400 | `CODE_INVALID` | `/auth/password-reset/verify`, `/auth/activation/verify` |
| 401 | `BINDING_TICKET_INVALID` | `/auth/device-binding` |
| 401 | `PIN_INVALID` | `/auth/pin/login`, `/auth/pin/change`, `/auth/biometric/enable` |
| 401 | `PIN_CHALLENGE_INVALID` | `/auth/pin/login`, `/auth/pin/reset`, `/auth/device-binding/revoke` |
| 401 | `RECOVERY_KEY_INVALID` | `/auth/pin/reset`, `/auth/device-binding/revoke` ให้ผูกเครื่องใหม่หรือให้ผู้ดูแลช่วย |
| 401 | `DEVICE_SESSION_REVOKED` | token ของเครื่องจาก session เก่าที่ถูกตัด ให้ทิ้งเฉพาะ token |
| 401 | `BIOMETRIC_CHALLENGE_INVALID` | `/auth/biometric/enable`, `/auth/biometric/login` |
| 401 | `BIOMETRIC_NOT_ENABLED` | `/auth/biometric/login` |
| 401 | `DEVICE_REVOKED` | `/auth/pin/login`, `/auth/pin/reset`, `/auth/device-binding/revoke`, `/auth/biometric/login` และ endpoint ที่ต้องใช้ token ของเครื่อง |
| 403 | `FORBIDDEN` | `/auth/pin/change`, `/auth/biometric/enable`, `/auth/biometric/disable` ด้วย token ที่ไม่ได้มาจากเครื่องที่ผูกหรือเป็นคนละเครื่อง |
| 404 | `USER_DEVICE_NOT_FOUND` | `/auth/device-binding` เมื่อส่ง `replaceDeviceId`, `/auth/device-binding/revoke` |
| 404 | `NOT_FOUND` | `GET /auth/activation/{requestId}`, `/auth/activation/{requestId}/resend` เมื่อ `requestId` หรือ `installationId` ไม่ตรง |
| 409 | `DEVICE_LIMIT_REACHED` | `/auth/device-binding` |
| 409 | `NO_BOUND_DEVICE` | `/auth/password-reset/request` |
| 409 | `ACTIVATION_REQUEST_STATE_CONFLICT` | `/auth/activation/{requestId}/resend` |
| 410 | `CODE_EXPIRED` | `/auth/password-reset/verify`, `/auth/activation/verify` |
| 423 | `DEVICE_PIN_LOCKED` | `/auth/pin/login`, `/auth/pin/change`, `/auth/biometric/login`, `/auth/biometric/enable`, `/auth/refresh` และ API ที่ใช้ token ของเครื่องที่ถูกล็อก |
| 423 | `SELF_SERVICE_LOCKED` | `/auth/password-reset/request`, `/auth/activation/request`, `/auth/pin/reset` |
| 429 | `CODE_RATE_LIMITED` | `/auth/password-reset/request`, `/auth/activation/request`, `/auth/activation/{requestId}/resend` |
| 429 | `TOO_MANY_REQUESTS` | endpoint ที่มีขีดจำกัดตามหัวข้อ 12 |
