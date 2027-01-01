# ทดสอบแอปกับ backend บนเครื่อง dev

ตัวอย่าง JSON ใน [mobile-api.md](mobile-api.md) ได้มาจากขั้นตอนนี้บนเครื่อง dev เมื่อวันที่ 2026-12-02 ตัวอย่างใน [device-binding-pin.md](device-binding-pin.md) ได้มาเมื่อวันที่ 2026-12-15 ทำซ้ำได้ทุกเมื่อ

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
- เปิด api ให้ขึ้นก่อนแล้วค่อยเปิด worker ถ้าเปิดพร้อมกัน ทั้งสองตัวลบโฟลเดอร์ `dist` พร้อมกันแล้วล้มด้วย `EPERM: operation not permitted, rmdir`
- ไม่ต้องเปิดหน้าเว็บ (`client`) ตอนทดสอบแอป ยกเว้นเมนูคู่มือกล้อง (ข้อ 9)

## 2. ให้แอปต่อถึงเครื่อง dev

| แอปรันบน | Base URL |
|---|---|
| Android emulator | `http://10.0.2.2:3000/api` |
| iOS simulator | `http://localhost:3000/api` |
| มือถือจริงที่ต่อ Wi-Fi วงเดียวกับเครื่อง dev | `http://<IP เครื่อง dev>:3000/api` บน Windows ต้องเปิด inbound port 3000 ใน Windows Defender Firewall |

- เครื่อง dev ใช้ `http` build สำหรับ dev จึงต้องอนุญาต cleartext เฉพาะ host นี้ บน Android ใช้ `network_security_config` และบน iOS ใช้ ATS exception ส่วน build production ใช้ `https` เท่านั้น
- Socket.IO ต่อที่ host เดียวกัน เช่น `http://10.0.2.2:3000/realtime`

## 3. บัญชีทดสอบ

`npm run db:seed` สร้างบัญชี `teamleader1` เป็นหัวหน้าทีม รหัสอ้างอิง Booking `BK-EMP-0002` รหัสพนักงาน `EMP-0002` เบอร์โทร `0812345678` รหัสผ่านคือค่า `SEED_DEMO_PASSWORD` ใน `server/.env` ถ้าไม่ได้ตั้งค่านี้ ให้ใช้ค่าเริ่มต้นใน runbook local-dev ข้อ 7

- seed ตั้งรหัสผ่านให้ `teamleader1` ตรง ๆ บัญชีจึงเปิดใช้งานแล้ว ใช้ทดสอบ login แล้วผูกเครื่องได้เลย (บัญชีหัวหน้าทีมที่สร้างจากเว็บไม่มีรหัสผ่าน ต้องขอเปิดใช้งาน)
- ทดสอบการเปิดใช้งานครั้งแรก: ให้ `companyadmin1` กด "รีเซ็ตการเข้าใช้" ของ `teamleader1` ที่หน้า ผู้ใช้ระบบ (หรือ `POST /users/{id}/reset-access`) บัญชีจะกลับเป็น "รอเปิดใช้งาน" แล้วทำตามข้อ 8 · `npm run db:seed` อีกครั้งคืนรหัสผ่านเดิม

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
   - ถ้า `PUSH_PROVIDER_DRIVER=mock` ซึ่งเป็นค่าเริ่มต้นของ dev push จะไม่ไปถึงเครื่องจริง แต่ log ของ worker จะขึ้น `Mock push to 1 token(s): team-job-created`
   - รหัสยืนยัน 4 หลัก (เปิดใช้งาน / กู้รหัสผ่าน) กับ mock ขึ้นใน log ของ worker เช่น `Mock auth code 2828 for request 1 (password-reset)` เฉพาะเมื่อ `NODE_ENV` ไม่ใช่ `production`
   - ถ้า `PUSH_PROVIDER_DRIVER=fcm` push จะไปถึงเครื่องจริง ตั้งค่าต่อไปนี้ใน `server/.env` แล้ว restart worker:
     - `FCM_SERVICE_ACCOUNT_FILE=<path ของ service_account.json ของ Firebase project เดียวกับ google-services.json / GoogleService-Info.plist ของแอป>`
     - ไฟล์ service account เป็นความลับ ห้าม commit และห้ามส่งทางแชต
4. ถ้าไม่ได้ push ให้ตรวจว่าแอปลงทะเบียน token หลังผูกเครื่องแล้วหรือยัง (หรือส่ง `pushToken` ตอนผูก) ตรวจ `pushEnabled` และ `boundAt` ของเครื่องจาก `GET /auth/devices` เครื่องที่ไม่ได้ผูกแล้ว logout จะถูกลบ token

## 6. ภาพสด

ภาพสดต้องใช้ระบบกล้องจริง ตั้ง `DSS_DRIVER=dss` และต่อ VPN ของ PSD ตาม runbook local-dev ข้อ 9 และกล้อง `1000027` ต้องเปิดอยู่
- ถ้าไม่ได้ต่อ VPN หรือกล้องปิดอยู่ `POST /streams/live` จะได้ 502 `STREAM_START_FAILED` ใช้ทดสอบหน้า error ได้
- กล้องที่ไม่อยู่ในใบงานของทีมจะได้ 404 `DEVICE_NOT_FOUND`

## 7. Swagger

- เปิด `http://localhost:3000/api/docs` แอปใช้แท็ก `auth`, `mobile`, `streams` และ `notifications`
- login จากแอปได้ `bindingTicket` และการผูกเครื่องต้องใช้ public key + ลายเซ็น ซึ่งพิมพ์ใน Swagger ไม่สะดวก ให้ได้ token ด้วยสคริปต์ในข้อ 8 แล้ว copy `accessToken` จากผลลัพธ์
- กด Authorize ด้านบน ใส่ `accessToken` โดยไม่ต้องพิมพ์คำว่า Bearer แล้วลอง endpoint อื่นได้
- ตอนลอง refresh และ logout ให้ใส่ refresh token ในช่อง header `x-refresh-token`
- schema JSON ทั้งหมดอยู่ที่ `http://localhost:3000/api/docs-json` ใช้ generate client ได้

## 8. ลองด้วยสคริปต์ Node

สคริปต์นี้จำลอง API ของแอป: สร้าง key P-256 สองคู่ ผูกเครื่อง เปิดด้วย PIN เปิดหรือปิด biometric login ด้วย key ชุดที่สาม กู้รหัสผ่าน กู้ PIN และเปิดใช้งานบัญชีครั้งแรก เก็บสถานะไว้ในไฟล์ข้าง ๆ สคริปต์ เซฟเป็น `%TEMP%\bwc-flow.mjs` (นอก repo) แล้วรันทีละขั้นด้วย `node $env:TEMP\bwc-flow.mjs <ขั้น>` ใช้เฉพาะ dev เพราะ key ในสคริปต์เป็น key จำลองที่ไม่มีการป้องกันด้วย biometric ของ OS:

```js
import { generateKeyPairSync, randomUUID, sign, createPrivateKey } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const BASE = 'http://localhost:3000/api';
const WEB = 'http://127.0.0.1:8080';
const PASSWORD = process.env.SEED_DEMO_PASSWORD ?? 'Demo@12345';
const STATE = new URL('./bwc-flow-state.json', import.meta.url);
const state = existsSync(STATE) ? JSON.parse(readFileSync(STATE, 'utf8')) : {};
const save = () => writeFileSync(STATE, JSON.stringify(state, null, 2));

async function call(method, path, body, token) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  const json = text ? JSON.parse(text) : null;
  console.log(method, path, res.status, JSON.stringify(json, null, 2));
  return json;
}

function keyPair() {
  const pair = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  return {
    publicKey: pair.publicKey.export({ type: 'spki', format: 'der' }).toString('base64'),
    privateKey: pair.privateKey.export({ type: 'pkcs8', format: 'pem' }),
  };
}
const signWith = (pem, text) => sign('sha256', Buffer.from(text), createPrivateKey(pem)).toString('base64');
const newDevice = () => {
  delete state.biometric;
  Object.assign(state, { installationId: randomUUID(), key: keyPair(), recovery: keyPair() });
};
const device = () => ({ installationId: state.installationId, platform: 1, deviceName: 'Pixel 8' });
const challenge = async () => (await call('POST', '/auth/pin/challenge', { deviceId: state.deviceId })).challenge;
const biometricChallenge = async () => (await call('POST', '/auth/biometric/challenge', { deviceId: state.deviceId })).challenge;
const bind = async (bindingTicket, extra = {}) => {
  const bound = await call('POST', '/auth/device-binding', {
    bindingTicket, publicKey: state.key.publicKey, recoveryPublicKey: state.recovery.publicKey,
    pin: '258147', pushToken: `dev-push-${state.installationId}`, ...extra,
  });
  state.deviceId = bound.device?.id;
  save();
};

const steps = {
  async bind() {
    newDevice();
    const login = await call('POST', '/auth/login', { username: 'teamleader1', password: PASSWORD, device: device() });
    await bind(login.bindingTicket);
  },
  async pin(pin = '258147') {
    const text = await challenge();
    return call('POST', '/auth/pin/login', { deviceId: state.deviceId, challenge: text, signature: signWith(state.key.privateKey, text), pin });
  },
  async 'biometric-enable'(pin = '258147') {
    const session = await steps.pin(pin);
    if (!session?.accessToken) return;
    const key = keyPair();
    const text = await biometricChallenge();
    const result = await call('POST', '/auth/biometric/enable', {
      deviceId: state.deviceId, challenge: text, signature: signWith(key.privateKey, text), publicKey: key.publicKey, currentPin: pin,
      deviceSignature: signWith(state.key.privateKey, `biometric-enable:${text}:${key.publicKey}`),
    }, session.accessToken);
    if (result === null) {
      state.biometric = key;
      save();
    }
  },
  async biometric() {
    const text = await biometricChallenge();
    await call('POST', '/auth/biometric/login', {
      deviceId: state.deviceId, challenge: text, signature: signWith(state.biometric.privateKey, text),
    });
  },
  async 'biometric-disable'(pin = '258147') {
    const session = await steps.pin(pin);
    if (!session?.accessToken) return;
    await call('POST', '/auth/biometric/disable', undefined, session.accessToken);
  },
  async guide() {
    const session = await steps.pin();
    if (!session?.accessToken) return;
    const ticket = await call('POST', '/mobile/camera-guide/ticket', undefined, session.accessToken);
    console.log(`เปิดภายใน ${ticket.expiresIn} วินาที: ${WEB}${ticket.url}`);
  },
  async 'reset-request'() {
    const res = await call('POST', '/auth/password-reset/request', {
      employeeCode: 'EMP-0002', phone: '0812345678', pin: '258147', installationId: state.installationId,
    });
    state.requestId = res.requestId;
    save();
  },
  async 'reset-verify'(code) {
    await call('POST', '/auth/password-reset/verify', {
      requestId: state.requestId, installationId: state.installationId, code, newPassword: 'Field-Reset-2026',
    });
  },
  async 'pin-reset'(newPin = '369258') {
    const text = await challenge();
    await call('POST', '/auth/pin/reset', {
      deviceId: state.deviceId, employeeCode: 'EMP-0002', phone: '0812345678',
      challenge: text, signature: signWith(state.recovery.privateKey, `pin-reset:${text}:${newPin}`), newPin,
    });
  },
  async activate() {
    newDevice();
    const res = await call('POST', '/auth/activation/request', {
      employeeCode: 'EMP-0002', phone: '0812345678', ...device(), pushToken: `dev-push-${state.installationId}`,
    });
    state.requestId = res.requestId;
    save();
  },
  async status() {
    await call('GET', `/auth/activation/${state.requestId}?installationId=${state.installationId}`);
  },
  async 'activate-verify'(code) {
    const res = await call('POST', '/auth/activation/verify', { requestId: state.requestId, installationId: state.installationId, code });
    await bind(res.bindingTicket, { newPassword: 'Field-First-2026' });
  },
};

const [step, arg] = process.argv.slice(2);
await steps[step](arg);
```

ลำดับที่ใช้บ่อย:
1. `bind` แล้ว `pin` (ใส่ PIN ผิดด้วย `pin 111222` จะได้ 401 `PIN_INVALID` ครบ 5 ครั้งได้ 423 `DEVICE_PIN_LOCKED`)
2. กู้รหัสผ่าน: `reset-request` แล้วดูรหัสใน log ของ worker (`Mock auth code …`) แล้ว `reset-verify <รหัส>` · `npm run db:seed` คืนรหัสผ่านเดิม
3. กู้ PIN: `pin-reset` แล้ว `pin 369258`
4. เปิดใช้งานครั้งแรก: รีเซ็ตการเข้าใช้ตามข้อ 3 → `activate` → `status` (ได้ `pending-approval`) → `companyadmin1` กดอนุมัติที่หน้า ผู้ใช้ระบบ → `status` (ได้ `code-sent`) → `activate-verify <รหัสจาก log>`
5. Biometric: `bind` → `biometric-enable` (204) → `biometric` (200 ได้ token) → `pin` (200) → `biometric-disable` (204) → `biometric` (401 `BIOMETRIC_NOT_ENABLED`)
6. คู่มือกล้อง: เปิด nginx ตามข้อ 9 → `bind` → `guide` แล้วเปิดลิงก์ที่ได้

ทดสอบบนมือถือจริงด้วยทั้ง iOS และ Android: เปิดใช้จากค่าเริ่มต้นปิด, สแกนสำเร็จ, ผู้ใช้ยกเลิก, สแกนไม่ผ่าน, ใช้ PIN แทน, เพิ่มหรือเปลี่ยนใบหน้า/ลายนิ้วมือจน key เดิมใช้ไม่ได้, สแกนในเครื่อง Android ที่รองรับเฉพาะ weak biometric, ปิดใช้แล้วเปิดแอปใหม่, เครื่องถูกล็อก PIN และถูกเพิกถอนจากระบบ

- กลุ่มผูกเครื่องจำกัด 60 ครั้งต่อนาที, PIN/biometric 30 ครั้งต่อนาที และกู้บัญชีเอง 10 ครั้งต่อชั่วโมงต่อ IP ถ้าได้ 429 ระหว่างทดสอบ ตรวจ `retryAfterSeconds` และปรับเฉพาะ dev ด้วย `AUTH_BINDING_RATE_LIMIT_PER_MIN`, `AUTH_PIN_RATE_LIMIT_PER_MIN` หรือ `AUTH_SELF_SERVICE_RATE_LIMIT_PER_HOUR` ใน `server/.env` แล้ว restart api
- บัญชีผูกได้ 2 เครื่อง รัน `bind` ครั้งที่ 3 จะได้ 409 `DEVICE_LIMIT_REACHED` ยกเลิกเครื่องที่ `DELETE /auth/devices/{id}` หรือรีเซ็ตการเข้าใช้

## 9. คู่มือกล้อง

API ที่ port 3000 ไม่มีไฟล์คู่มือ ขอ ticket ได้ แต่ WebView จะได้ 404 หลังถูกพาไป `/nwl-mpt230/` จึงต้องทดสอบผ่าน nginx ของเว็บ ซึ่งใช้ image เดียวกับ production

1. เปิด api ตามข้อ 1
2. build image ของเว็บที่ root ของ repo ทำครั้งเดียว แล้วทำใหม่เมื่อไฟล์ใน `client/` เปลี่ยน

```powershell
docker build -t bwc-web client
```

3. เปิด nginx ที่ port 8080 แล้วปล่อยหน้าต่างนี้ไว้

```powershell
docker run --rm -p 8080:80 -e BACKEND_URL=http://host.docker.internal:3000 bwc-web
```

4. เปลี่ยน port ใน Base URL ของแอป (ข้อ 2) จาก 3000 เป็น 8080 เช่น `http://10.0.2.2:8080/api` ทุก endpoint และ Socket.IO ใช้ port นี้ได้ มือถือจริงต้องเปิด inbound port 8080 ใน Windows Defender Firewall

ลองได้โดยไม่ต้องมีแอป ด้วยสคริปต์ในข้อ 8: รัน `bind` หนึ่งครั้ง แล้วรัน `guide` สคริปต์พิมพ์ลิงก์เต็มออกมา ให้เปิดในหน้าต่างไม่ระบุตัวตนของเบราว์เซอร์ที่ย่อเป็นขนาดมือถือ ใน bruno คือ request ที่ 6 และ 7

| ทำ | ผลที่ต้องได้ |
|---|---|
| เปิดลิงก์ภายใน 60 วินาที | คู่มือขึ้นครบโดยไม่เจอหน้า login และ URL เปลี่ยนเป็น `/nwl-mpt230/` |
| เปิดลิงก์เดิมหลังครบ 60 วินาที | 401 `CAMERA_GUIDE_TICKET_INVALID` |
| เปิด `http://127.0.0.1:8080/nwl-mpt230/` ในหน้าต่างใหม่ที่ไม่มี cookie | ถูกพาไป `/camera-guide` แล้วไปหน้า login ของเว็บ แอปต้องหยุดก่อนถึงสองหน้านี้ |
| เพิกถอนเครื่องที่ `DELETE /auth/devices/{id}` แล้วโหลดหน้าคู่มือใหม่ | เปิดไม่ได้ |
| หยุด api (nginx ยังรันอยู่) แล้วโหลดหน้าคู่มือใหม่ | server ตอบ 500 เป็นหน้า HTML ภาษาอังกฤษ แอปต้องแสดงข้อผิดพลาดของตัวเองพร้อมปุ่มลองใหม่แทน |

`npm run dev` ของเว็บ (port 5173) เปิดไฟล์คู่มือได้โดยไม่ตรวจ cookie เพราะไม่มี nginx จึงใช้ทดสอบสิทธิ์ไม่ได้

## 10. ปัญหาที่เจอบ่อย

| อาการ | สาเหตุและวิธีแก้ |
|---|---|
| login ได้ 400 `property device should not exist` | api ยังเป็น build เก่าก่อนมีแอปมือถือ ให้หยุด api แล้วเปิด `npm run start:api:dev` ใหม่ |
| api ไม่ start เพราะ migration ค้าง | รัน `npm run db:migrate` |
| `/mobile/me` ได้ `team: null` | ยังไม่มีใบงานของทีมที่ check-in แล้ว ให้รัน `booking:simulate -- demo` หรือ `checkin --job` |
| `/mobile/jobs` ว่าง | บัญชีไม่มีรหัสอ้างอิง Booking หรือรหัสไม่ตรงกับ `--leader` ให้ผู้ดูแลแก้ที่หน้า ผู้ใช้ระบบ (`teamleader1` คือ `BK-EMP-0002`) |
| login ได้ `bindingTicket` ไม่ได้ token | ถูกต้อง แอปต้องผูกเครื่องต่อ (device-binding-pin.md หัวข้อ 3) |
| ขอเปิดใช้งาน / กู้รหัสผ่านได้ 400 `SELF_SERVICE_INVALID` | รหัสพนักงานหรือเบอร์ไม่ตรงกับหน้า ผู้ใช้ระบบ หรือบัญชีเปิดใช้งานแล้ว (ขอเปิดใช้งานได้เฉพาะบัญชีที่ "รอเปิดใช้งาน") |
| ได้ 423 `SELF_SERVICE_LOCKED` | ใส่ข้อมูลยืนยันตัวตนผิดครบ 5 ครั้ง ผู้ดูแลกด "ปลดล็อกการกู้บัญชีเอง" ที่หน้า ผู้ใช้ระบบ หรือรัน `npm run db:seed` |
| ไม่เห็นรหัส 4 หลักใน log | worker ไม่ได้เปิด, ไม่มี role `integration`, `PUSH_PROVIDER_DRIVER` ไม่ใช่ `mock` หรือ `NODE_ENV=production` |
| ใบงานใหม่ไม่มาที่แอป | worker ไม่ได้เปิด หรือไม่มี role `integration` |
| 403 `FORBIDDEN` | แอปเรียก endpoint ของเว็บ ดูรายการที่เรียกได้ใน mobile-api.md ข้อ 10 |
| เปิดคู่มือกล้องแล้วได้ 404 | แอปต่อ api ที่ port 3000 ตรง ซึ่งไม่มีไฟล์คู่มือ ให้ต่อผ่าน nginx ตามข้อ 9 |
| เปิดคู่มือกล้องแล้วถูกพาไป `/camera-guide` หรือ `/login` | WebView ไม่รับ cookie หรือ `COOKIE_SECURE=true` ใน `server/.env` ขณะใช้ `http` |
| เปิดคู่มือกล้องแล้วได้ 500 | api ยังเป็น build เก่าที่ไม่มี `/camera-guide/access` ให้หยุดแล้วเปิด api ใหม่ |
