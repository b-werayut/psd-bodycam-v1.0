# คู่มือรันระบบบนเครื่อง dev (local)

ช่วง dev ทั้งทีมพัฒนาบนเครื่องตัวเอง (DL63): PostgreSQL + Redis บนเครื่อง, DSS middleware เรียกผ่าน VPN (เริ่มใช้ใน P1), ใบงานจาก Booking ใช้ mock / `booking-simulator` จนกว่าทีม Booking ส่ง spec · ยังไม่ deploy ขึ้น Azure

> ⚠️ ใช้ database ใหม่ของระบบนี้ (`bwc`, `bwc_test`) เท่านั้น **ห้ามชี้ DB ของระบบเดิม** (`internal_bodycam`, `internal_bodycam_test`) — ชื่อตารางและ `drizzle.__drizzle_migrations` ชนกัน และไม่ย้ายข้อมูลจากระบบเดิม (Part 4 §4.7)

## 1. สิ่งที่ต้องมีบนเครื่อง

| อะไร | เวอร์ชัน / หมายเหตุ |
|---|---|
| Node.js + npm | 22 ขึ้นไป (CI และ pipeline ใช้ 22 · เครื่อง dev ใช้ 24 ได้) |
| PostgreSQL | 16 ขึ้นไป ที่ `localhost:5432` (ทีมใช้ 18) — ต้องมี extension `btree_gist` (ติดมากับตัวติดตั้งมาตรฐาน) |
| Redis | 7 ขึ้นไป ที่ `localhost:6379` — ใช้ Docker ก็ได้ (ข้อ 2) |
| VPN ของ PSD | เมื่อเริ่ม P1 (เรียก DSS middleware) |

ไม่มี PostgreSQL บนเครื่อง ใช้ของ Docker แทนได้:

```powershell
docker compose -f docker-compose.dev.yml --profile postgres up -d
```

(PostgreSQL 16 ที่ port **5433** user / password / database = `bwc` — แก้ `DATABASE_URL` ให้ตรง)

## 2. Redis

```powershell
docker compose -f docker-compose.dev.yml up -d
```

หรือถ้ามี container ชื่อ `redis` อยู่แล้ว: `docker start redis` · ตรวจ: `docker exec redis redis-cli ping` ต้องได้ `PONG`

Redis ไม่ขึ้นระบบยังใช้งานได้ (login / refresh นับโควตาในหน่วยความจำ) แต่ `/api/health/redis` ตอบ 503, งานที่ต้องใช้ lock ถูกข้าม และ event จาก worker ไม่ถึงหน้าจอ

## 3. สร้าง role และ database

รันครั้งเดียวด้วย superuser `postgres` (PowerShell):

```powershell
& "C:\Program Files\PostgreSQL\18\bin\psql.exe" -U postgres -h localhost -c "CREATE ROLE bwc LOGIN CREATEDB PASSWORD 'ตั้งรหัสเอง'"
```

```powershell
& "C:\Program Files\PostgreSQL\18\bin\psql.exe" -U postgres -h localhost -c "CREATE DATABASE bwc OWNER bwc"
```

`bwc_test` ไม่ต้องสร้างเอง — `npm run db:prepare:test` สร้างให้ (role ต้องมีสิทธิ์ `CREATEDB`)

## 4. ตั้งค่า env

```powershell
Copy-Item server\.env.example server\.env
```

แก้ใน `server/.env` อย่างน้อย:

- `DATABASE_URL` / `DATABASE_URL_TEST` — ใส่รหัสของ role `bwc` (อักขระพิเศษต้อง URL-encode เช่น `@` → `%40`)
- `JWT_ACCESS_SECRET` — ค่าสุ่มอย่างน้อย 32 ตัว เช่นจาก `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`
- `BOOKING_INBOUND_SECRETS` — ค่าสุ่มสำหรับ `booking-simulator` (ใช้ตั้งแต่ P3a)
- `AZURE_AD_*` เว้นว่างไว้ได้ (ข้อ 8) · `GRAPH_*` ใส่เมื่อจะใช้หน้า ผู้ใช้จาก Entra

`client/.env` ไม่ต้องมี — Vite proxy `/api` และ `/socket.io` ไปที่ `http://localhost:3000` ให้แล้ว (`client/vite.config.ts`)

## 5. ติดตั้ง, สร้างตาราง, ใส่ข้อมูลตั้งต้น

```powershell
cd server
npm install
npm run db:migrate
npm run db:seed
npm run db:prepare:test
```

- `db:migrate` สร้างตารางและข้อมูลอ้างอิง (role 4 ตัว, permission 25 ตัว, setting การล็อกบัญชี) — รันซ้ำได้ผลเดิม
- `db:seed` สร้างบัญชีทดสอบและพนักงาน 2 คน (ใช้บนเครื่อง dev เท่านั้น · รันซ้ำ = รีเซ็ตรหัสผ่านและปลดล็อกบัญชีทดสอบ)
- `db:prepare:test` สร้าง `bwc_test` + migrate สำหรับ integration test
- ทุกครั้งที่รัน `npm run test:int` จะสร้าง partition รายเดือนของ `GpsLocations` / `AuditLogs` (เดือนนี้ถึงอีก 2 เดือนข้างหน้า) ใน `bwc_test` ให้ก่อนเสมอ (`src/test/int-global-setup.ts` ใช้ logic เดียวกับงาน PartitionMaintenance) จึงไม่ต้องสร้าง test DB ใหม่เมื่อข้ามเดือน
- ตรวจหลัง `db:migrate`: ถ้า log ไม่ขึ้น `migrations applied successfully` ให้รันซ้ำอีกครั้ง (เคยเจอ drizzle-kit จบเงียบ ๆ โดยไม่สร้างตารางในรอบแรก)

เช่นเดียวกันที่ `client/`: `npm install`

## 6. รันระบบ

### ภาพสดหลายจอ (`/live-wall`)

รัน migration ให้ครบ `0013_p4_live_streaming` และ `0014_p4_talk` ก่อนเปิด API: `npm run db:migrate:apply`
ใช้ `DSS_DRIVER=dss`, `DSS_BASE_URL` และ `DSS_API_KEY` ชุดเดียวกับรายการกล้อง / GPS
ระบบขอภาพที่ `POST /api/v1/stream` โดยใช้ `VendorDeviceId` และ channel 1
หาก endpoint แยกออกไป ให้ตั้ง `STREAM_API_URL`

Media host ต้องอยู่ใน `STREAM_ALLOWED_HOSTS` (hostname คั่นด้วย comma)
ถ้าไม่ตั้งจะอนุญาตเฉพาะ host ของ DSS / stream API ที่ตั้งค่าไว้เท่านั้น
URL ของ vendor ถูกเข้ารหัสและผูกกับ session ก่อนส่งให้ browser ผ่าน HLS proxy ของระบบ
API ทุก replica ต้องใช้ `STREAM_URL_SECRET` เดียวกัน (ไม่ตั้ง = ใช้ `JWT_ACCESS_SECRET`)
โหมด `mock` ไม่มีวิดีโอจำลอง: การตรวจภาพจริงต้องเชื่อม DSS

เปิดหน้าเว็บด้วย SUPER_ADMIN, ADMIN หรือ OPERATOR ที่มีทั้ง `streaming:view-live` และ
`streaming:live-wall` พร้อม `devices:read` เพื่อแสดงรายการกล้อง
ตั้งค่าจำนวนจอได้ที่ `streaming.max-concurrent-per-user` (เริ่มต้น 16)
ปิดการดูสดทั้งหมดด้วย `streaming.enabled` และตั้งเวลาปิดจอที่หยุดเล่นด้วย
`streaming.url-ttl-seconds` (เริ่มต้น 180 วินาที) การเปิดและปิดจอมี audit log

### ทดสอบ talk (พูดผ่านกล้อง · DL86)

- ต้องต่อ VPN และตั้ง `DSS_DRIVER=dss` ใน `server/.env` (โหมด `mock` ใช้เฉพาะ test อัตโนมัติ — เสียงสะท้อนกลับ ไม่ใช่การทดสอบจริง) · ไม่มี env ใหม่: ใช้ `DSS_BASE_URL` / `DSS_API_KEY` ชุดเดิม
- รัน api + `client` dev (`npm run dev` ของ Vite proxy `/api/talk/ws` ให้เอง) · ไมโครโฟนใช้ได้เฉพาะ `https` หรือ `localhost`
- ใส่หูฟังเสมอ — เป็น full-duplex ถ้าใช้ลำโพงจะได้ยินเสียงสะท้อน
- เริ่มสายใช้เวลา ~11 วินาที (DSS จับมือ) · ความยาวสูงสุดตั้งที่ `streaming.talk-max-seconds` (เริ่มต้น 600)
- ลองจากทั้ง 3 จุด: การ์ดกล้องบนแผนที่ติดตาม, ตารางใบงาน, รายละเอียดใบงาน (ผู้ใช้ต้องมี `streaming:view-live` + `streaming:talk`) · ปิด dialog แล้วสายต้องหยุด

### ทดสอบ วิดีโอย้อนหลัง (`/evidence` · DL87)

- ต้องต่อ VPN และตั้ง `DSS_DRIVER=dss` ใน `server/.env` (โหมด `mock` คืนไฟล์ตายตัว 2 ไฟล์ ใช้ใน test อัตโนมัติเท่านั้น) · ไม่มี env ใหม่: ใช้ `DSS_BASE_URL` / `DSS_API_KEY` ชุดเดิม
- การค้นรายการไฟล์มีเวลารวม 30 วินาที แยกจาก `DSS_TIMEOUT_MS` เพราะ DSS ครั้งแรกหลังว่างนานอาจใช้ ~19 วินาที · ถ้าล้มเหลวเร็ว จะลองซ้ำได้อีก 1 ครั้งหลัง 500 ms โดยใช้เวลาที่เหลือ · หน้าเว็บรอ 35 วินาที · ถ้ายังไม่ได้ ให้ดูสาเหตุใน server log `DSS recording search failed:`
- เปิดเมนู วิดีโอย้อนหลัง → เลือกกล้อง `1000027` (มีไฟล์ตั้งแต่ 2026-11-03) + วัน เช่น 2026-11-25 → ค้นหา → คลิกไฟล์แล้วต้องเล่นทันที · เลือกวันได้ย้อนหลัง 30 วัน
- ปิดหน้าหรือเปลี่ยนไฟล์แล้ว session ต้องหยุด (`POST /api/streams/:token/stop`) · หยุดเล่นนานเกิน `streaming.url-ttl-seconds` session จะจบ — กด ดูย้อนหลัง เพื่อเล่นใหม่
- ทุกไฟล์แสดง "ไม่ผูกใบงาน" จนกว่าจะทำ P2

### ทดสอบ ดาวน์โหลด MP4 (`/evidence` · DL88)

- ต้องรัน worker ที่มี role `media`: ตั้ง `WORKER_ROLES=tracking,integration,media` ใน `server/.env` (หรือ `WORKER_ROLES=media` แยกตัว) แล้ว `npm run start:worker:dev` · ต้องต่อ VPN + `DSS_DRIVER=dss` และมี Redis (คิว BullMQ `evidence-export`)
- ต้องมี `ffmpeg` ใน PATH (dev: `C:\ffmpeg\bin`) หรือตั้ง `FFMPEG_PATH=C:\ffmpeg\bin\ffmpeg.exe` · ตรวจด้วย `ffmpeg -version`
- ไฟล์อยู่ที่ `STORAGE_LOCAL_DIR/evidence` (`STORAGE_DRIVER=local`, dev `./storage`) · ลบเองหลัง 24 ชม. โดย `EvidenceCleanup` (รันทุก 60 วินาที)
- ลอง: เมนู วิดีโอย้อนหลัง → กล้อง `1000027` วัน 2026-11-25 → ปรับช่วงเป็น 17:06:30–17:11:30 (5 นาที) → กด ดาวน์โหลด MP4 → เห็น รอคิว / กำลังแปลง n% → พร้อม → กดดาวน์โหลด แล้วเปิดไฟล์ต้องเล่นได้ · สั่งช่วงเดิมซ้ำต้องได้ไฟล์เดิมทันที ไม่แปลงใหม่
- ช่วงเกิน 120 นาทีกดไม่ได้ (ปรับที่ `streaming.download-max-minutes` ในหน้า ตั้งค่าระบบ · 5–1440) · ผู้ใช้ต้องมี `evidence:export` (ปุ่ม) และ `evidence:download` (ดาวน์โหลดไฟล์) · ถ้าไม่รัน worker `media` งานจะค้างสถานะ รอคิว
- env ที่เกี่ยวข้อง (ดู `.env.example`): `EVIDENCE_EXPORT_CONCURRENCY`, `EVIDENCE_EXPORT_TIMEOUT_MINUTES`, `EVIDENCE_EXPORT_RATE_LIMIT_PER_HOUR` (ต่อผู้ใช้), `EVIDENCE_DOWNLOAD_RATE_LIMIT_PER_MIN` (ต่อ IP)

### ทดสอบ Export Excel พิกัด GPS (`/tracking/history` · DL106)

- ต้องรัน worker ที่มี role `media` (`WORKER_ROLES` ไม่ตั้ง = ทุก role) และมี Redis (คิว BullMQ `gps-export`) · ไม่ต้องใช้ ffmpeg หรือ VPN ถ้ามีจุด GPS อยู่ใน DB แล้ว
- ผู้ใช้ต้องมี `tracking:export` (`admin`, `companyadmin1`, `operator1` ของ seed มี · `viewer1` ไม่มี ⇒ ไม่เห็นปุ่ม)
- เปิดเมนู ประวัติเส้นทาง → กด Export ประวัติเส้นทาง → เลือกกล้อง 1–30 ตัว + ช่วงวัน (ย้อนได้ 3 เดือน) → สร้างไฟล์ → รอ → ดาวน์โหลด · ไฟล์อยู่ที่ `STORAGE_LOCAL_DIR/gps-exports` ลบเองหลัง 24 ชม. โดย `GpsExportCleanup` (ทุก 60 วินาที)
- ถ้ามีงานค้างอยู่ สั่งใหม่ไม่ได้ (409 `GPS_EXPORT_IN_PROGRESS`) · พื้นที่ว่างของดิสก์ต่ำกว่า `GPS_EXPORT_MIN_FREE_MB` (2048) งานไม่เริ่ม ⇒ ลดค่านี้ใน `server/.env` ถ้าเครื่อง dev ดิสก์ใกล้เต็ม
- env ที่เกี่ยวข้อง (ดู `.env.example`): `GPS_EXPORT_CONCURRENCY`, `GPS_EXPORT_TIMEOUT_MINUTES`, `GPS_EXPORT_MIN_FREE_MB`, `GPS_EXPORT_RATE_LIMIT_PER_HOUR` (ต่อผู้ใช้), `GPS_DOWNLOAD_RATE_LIMIT_PER_MIN` (ต่อ IP)

### ทดสอบ คู่มือกล้อง (`/camera-guide` · DL135)

- ต้องรัน api รุ่นที่มี `POST /api/camera-guide/session` · เข้าสู่ระบบแล้วเปิดเมนู คู่มือกล้อง · ไฟล์คู่มืออยู่ที่ `client/public/nwl-mpt230/` (วิธีอัปเดต: [deploy-azure.md](deploy-azure.md) §5.1)
- **`npm run dev` และ `npm run preview` ไม่มี nginx จึงไม่กันไฟล์คู่มือ**: เปิด `http://localhost:5173/nwl-mpt230/` ได้โดยไม่ต้อง login · ตัวกันจริงอยู่ที่ `client/nginx.conf`
- ทดสอบตัวกันจริงด้วย image ของเว็บ คู่กับ api บนเครื่อง (port 3000):

```powershell
docker build -t bwc-web client
```

```powershell
docker run --rm -p 8080:80 -e BACKEND_URL=http://host.docker.internal:3000 bwc-web
```

- เปิด terminal ใหม่แล้วตรวจกฎทั้งหมดด้วยสคริปต์ ใช้เวลาไม่กี่วินาที ต้องจบด้วย `All checks passed` · รันทุกครั้งที่แก้ `client/nginx.conf` หรืออัปเดตไฟล์คู่มือ เพราะ unit test ไม่ได้ตรวจ nginx:

```powershell
node client/scripts/verify-camera-guide-access.mjs
```

- สคริปต์เข้าสู่ระบบด้วย `viewer1` ของ seed เปลี่ยนได้ด้วย env `QA_USERNAME` / `QA_PASSWORD` และเปลี่ยนที่อยู่ด้วย `APP_URL` · ตอบ 500 = api ที่ port 3000 เป็นรุ่นก่อนมี endpoint นี้ ให้ build และรันใหม่
- ดูด้วยตาที่ `http://127.0.0.1:8080` **ห้ามใช้ `localhost:8080`**: cookie ไม่แยกตาม port การเข้าสู่ระบบที่ `localhost:8080` จึงทับ session ของ `localhost:5173` · เปิด `/nwl-mpt230/` โดยไม่ login ต้องไปหน้าเข้าสู่ระบบ · เข้าสู่ระบบแล้วเปิดเมนู คู่มือกล้อง ต้องขึ้นครบ · ออกจากระบบแล้วเปิดซ้ำไม่ได้
- จำลองแอปมือถือ: [docs/mobile/local-testing.md](../mobile/local-testing.md) §9

### โปรเซสสำหรับพัฒนา

เปิด 3 terminal:

```powershell
cd server; npm run start:api:dev
```

```powershell
cd server; npm run start:worker:dev
```

```powershell
cd client; npm run dev
```

ตอน api / worker เริ่ม ระบบตรวจว่า migration ลงครบ — log `schema ตรงกับ image (ลงแล้ว N migration จาก N ไฟล์)` · ถ้าค้างจะไม่ยอมสตาร์ต (แก้ด้วย `npm run db:migrate`)

ใน Claude Code (desktop) ใช้ preview `api` และ `client` จาก `.claude/launch.json` แทนได้

## 7. เข้าใช้งาน

| อะไร | ที่อยู่ |
|---|---|
| หน้าเว็บ | http://localhost:5173 |
| Swagger UI | http://localhost:3000/api/docs (JSON: `/api/docs-json`) — กด Authorize แล้วใส่ `accessToken` จาก `POST /api/auth/login` |
| Health | `/api/health` · `/api/health/db` · `/api/health/redis` (ปกติตอบ `{ "status": "ok" }`, ล่มตอบ 503) |

บัญชีทดสอบจาก `db:seed`:

| ชื่อผู้ใช้ | บทบาท | รหัสผ่าน |
|---|---|---|
| `admin` | ผู้ดูแลระบบ | `SEED_ADMIN_PASSWORD` (ไม่ตั้ง = `Admin@12345`) |
| `companyadmin1` | ผู้ดูแลบริษัท | `SEED_DEMO_PASSWORD` (ไม่ตั้ง = `Demo@12345`) |
| `operator1` | ผู้ปฏิบัติการ | เหมือนข้างบน |
| `viewer1` | ผู้ดูข้อมูล | เหมือนข้างบน |
| `teamleader1` | หัวหน้าทีม (รหัสพนักงาน `BK-EMP-0002`) · ใช้กับแอปมือถือ · login เว็บจะเห็นหน้า "ใช้งานผ่านแอปมือถือ" | เหมือนข้างบน |

ใส่รหัสผ่านผิด 3 ครั้งบัญชีจะถูกล็อก 15 นาที (DL65 · ปรับได้ที่หน้า ตั้งค่าระบบ ด้วยบัญชี `admin`)

`db:seed` ยังตั้งรหัสผ่านให้บัญชีทดสอบทุกบัญชีได้ เพราะเขียน DB ตรง ไม่ผ่าน API · แต่บัญชี `ADMIN` / `OPERATOR` / `VIEWER` ที่สร้างใหม่ในหน้า ผู้ใช้ระบบ ไม่มีช่องรหัสผ่านแล้ว (DL117) ทดสอบ flow รหัสตั้งค่าได้ดังนี้:

1. เข้าด้วย `admin` หรือ `companyadmin1` ⇒ หน้า ผู้ใช้ระบบ ⇒ เพิ่มผู้ใช้ role ผู้ปฏิบัติการ ⇒ dialog แสดงรหัส `XXXX-XXXX` (แสดงครั้งเดียว · กดคัดลอกไว้)
2. ออกจากระบบ ⇒ หน้า login กดลิงก์ "ตั้งรหัสผ่านด้วยรหัสตั้งค่า" (`/setup-password`) ⇒ กรอกชื่อผู้ใช้ + รหัส (พิมพ์เล็กหรือไม่มี `-` ก็ได้) + รหัสผ่านใหม่ 2 ช่อง
3. สำเร็จแล้วกลับหน้า login พร้อมชื่อผู้ใช้ ⇒ เข้าด้วยรหัสผ่านใหม่ · ใช้รหัสเดิมซ้ำจะได้ "ชื่อผู้ใช้หรือรหัสตั้งค่าไม่ถูกต้อง หรือรหัสหมดอายุแล้ว"
4. ลืมรหัส: `admin` กดเมนูแถว "ออกรหัสตั้งค่ารหัสผ่าน" ออกรหัสใหม่ได้ (รหัสผ่านเดิมยังใช้ได้จนกว่าจะตั้งใหม่)

`/auth/setup-password` จำกัด 10 ครั้ง / ชม. ต่อ IP (`AUTH_SETUP_RATE_LIMIT_PER_HOUR`) · ทดสอบซ้ำบ่อยแล้วโดน 429 ให้ตั้งค่านี้ให้สูงขึ้นใน `server/.env` แล้ว restart api

## 8. เข้าสู่ระบบด้วย Microsoft (Entra SSO) บนเครื่อง

ตอนนี้ app registration ฝั่ง dev ลงทะเบียน redirect URI เฉพาะโดเมนที่ deploy อยู่ จึงใช้ชื่อผู้ใช้ + รหัสผ่านไปก่อน (DL65) · เมื่อจะทดสอบ SSO บนเครื่อง:

1. Azure Portal → App registrations → แอป SSO ของระบบ → Authentication → เพิ่ม platform **Single-page application** redirect URI `http://localhost:5173`
2. ใส่ `AZURE_AD_TENANT_ID` และ `AZURE_AD_CLIENT_ID` ใน `server/.env` แล้ว restart api — หน้า login จะแสดงปุ่ม เข้าสู่ระบบด้วยบัญชีองค์กร
3. ต้องมีบัญชีในระบบก่อน (ระบบไม่สร้างบัญชีให้อัตโนมัติ): สร้างผู้ใช้ที่หน้า ผู้ใช้ระบบ โดยใส่ **อีเมลให้ตรงกับบัญชี Microsoft (UPN)** หรือใช้หน้า ผู้ใช้จาก Entra — เข้าครั้งแรกระบบจะผูกบัญชี Microsoft ให้ ครั้งต่อไปจับคู่ด้วยบัญชีที่ผูกแล้ว
4. ไม่ตรงกับบัญชีใด = `SSO_ACCOUNT_NOT_FOUND` · บัญชีถูกระงับ = `ACCOUNT_DISABLED` · บัญชีที่ถูกล็อกเพราะรหัสผิดยังเข้าด้วย Microsoft ได้และถูกปลดล็อก

## 9. กล้อง: simulator หรือ DSS จริงผ่าน VPN (P1)

worker role `tracking` (`WORKER_ROLES` ไม่ตั้ง = ทุก role) รันงานเหล่านี้: DeviceSync (ตอนเริ่ม + ทุกชั่วโมง) → ตาราง `Devices`, GpsPoll (ทุก `gps.poll-interval-seconds` = 15 วินาที) → สถานะ + พิกัด, PartitionMaintenance (ตอนเริ่ม + ทุกวัน) → partition เดือนถัดไปของ `GpsLocations` / `AuditLogs`, CameraStatusRefresh (ทุก 15 วินาที) → แจ้งหน้าใบงาน / แผนที่ให้โหลดสถานะกล้องใหม่เมื่อสถานะเปลี่ยน (`workorder:camera-status-changed` / `tracking:camera-status-changed`), SessionSweep (ทุก 30 วินาที — DL89) → `TrackingSessions` (ดู §9.2), Retention (ทุกวัน 03:30 — DL92) → ลบข้อมูลเก่า (ดู §9.3) · งานทั้งหมดใช้ lock ใน Redis — Redis ไม่ขึ้นงานจะถูกข้าม

**Simulator (ค่าเริ่มต้น — ไม่ต้องต่อ VPN)**: `DSS_DRIVER=mock` ใน `server/.env` ⇒ กล้องจำลอง `SIM-0001`…`SIM-0100` (`DSS_MOCK_DEVICES`) เดินเป็นวงรอบจุดของตัวเองทั่วกรุงเทพ · ทุกตัวที่ 10 ออฟไลน์ · ทุกตัวที่ 7 (ที่ไม่ใช่ตัวที่ 10) ออนไลน์แต่ไม่มีพิกัด (เหมือนอยู่ในอาคาร)

```powershell
cd server; npm run start:worker:dev
```

log ที่ควรเห็น: `DeviceSync: {"created":100,…}` แล้ว `GpsPoll polled 100 cameras in … ms: statuses 100, fixes 77, …` ทุก ~15 วินาที → เปิด http://localhost:5173/tracking (บัญชี `operator1`) จะเห็นกล้อง 100 ตัว หมุดขยับเองโดยไม่ต้อง refresh และกดการ์ดกล้อง → ประวัติเส้นทาง ได้

**DSS จริงผ่าน VPN**: ต่อ VPN ของ PSD แล้วตั้งใน `server/.env` (อย่าส่งค่าเหล่านี้ทางแชตหรือ commit)

- `DSS_DRIVER=dss`
- `DSS_BASE_URL` = host:port ของ `psd-bwc-dss-services` (ไม่ต้องมี `/api/v1`)
- `DSS_API_KEY` = ค่าเดียวกับ `API_SECRET_KEY` ใน `.env` ของ `psd-bwc-dss-services`

แล้ว restart api + worker · ระบบเซ็น JWT อายุ 60 วินาทีใหม่ทุกคำขอ ⇒ นาฬิกาเครื่องเรากับเครื่อง DSS ต้องคลาดกันไม่เกิน 30 วินาที (ไม่งั้นได้ 401 ทุกคำขอ) · กล้องที่ชนิดไม่ใช่ bodycam (ชื่อชนิด / รุ่น / ชื่อไม่มีคำว่า body cam หรือ MPT) จะถูกข้ามและมี log `DeviceSync ข้าม …`

ไม่อยากให้ worker บนเครื่องยิง DSS: `GPS_POLL_ENABLED=false` · สลับ `mock` ⇄ `dss` บน DB เดียวกัน: กล้องของอีกฝั่งที่ค้างใน DB จะถูกตั้ง `VendorMissingSince` + alert 13 (ระบบไม่ลบกล้อง) และ GpsPoll จะถาม `/location` ของกล้องเหล่านั้นไปที่ DSS ทุกรอบ ⇒ ก่อนสลับให้ soft-delete กล้องของอีกฝั่ง (`update "Devices" set "IsDeleted" = true, "DeletedAt" = now() where "VendorDeviceId" like 'SIM-%'` ตอนไป `dss`) หรือล้าง DB ใหม่ตามข้อ 11 · กล้องที่ soft-delete แล้วจะไม่ถูกสร้างซ้ำ (`VendorDeviceId` ห้ามซ้ำตลอดกาล) — กลับไปใช้ simulator ต้องตั้ง `IsDeleted = false` คืน

แผนที่ใช้ tile ของ OpenStreetMap สาธารณะเมื่อไม่ตั้ง `VITE_MAP_TILE_URL` ใน `client/.env` (production ก็ใช้แบบนี้ไปก่อน — DL102)

## 9.1 ใบงานจำลอง (Booking simulator)

Smart Booking ยังไม่ส่งข้อมูลจริง ใช้ตัวจำลองที่ยิง `POST /api/integration/booking/jobs` พร้อมลายเซ็นเหมือน Booking:

1. ใส่ secret ใน `server/.env` เช่น `BOOKING_INBOUND_SECRETS=dev-secret-change-me` (ตัวจำลองเซ็นด้วยค่าแรก และไม่พิมพ์ secret ออกมา)
2. เปิด api และ worker (`npm run start:api:dev` กับ `npm run start:worker:dev` ใน `server/` — worker ต้องมี role `integration`)
3. `npm run booking:simulate -- demo` ใน `server/` ⇒ ได้ `202` สามครั้ง
4. เปิดหน้า ใบงาน (`/work-orders`) จะเห็น 3 ใบ: รอเริ่ม (วันนี้) · กำลังทำงาน (เช็คอินเมื่อ 1 ชั่วโมงก่อน) · ปิดแล้ว (เมื่อวาน) — ทั้งหมดผูกกล้อง `1000027`, ทีม `TEAM-DEMO`, หัวหน้าทีม `BK-EMP-0002` (= `teamleader1`)

รูปแบบ: `npm run booking:simulate -- <scenario> [--job <jobId>] [--camera] [--team] [--leader] [--url http://localhost:3000] [--count 200] [--dry-run]`
(`--dry-run` พิมพ์คำขอที่เซ็นแล้วโดยไม่ส่ง ไม่ต้องเปิด server)

| scenario | ทำอะไร |
|---|---|
| `new` | ใบงานใหม่ 1 ใบ สถานะรอเริ่ม |
| `checkin` / `checkout` / `cancel` | เปลี่ยนสถานะใบงานเดิม — ต้องใส่ `--job <jobId>` (version = เวลา unix จึงสูงกว่าที่ server มีเสมอ) |
| `duplicate` | ส่ง event เดียวกันสองครั้ง ⇒ ครั้งที่สองได้ `200 duplicate` |
| `out-of-order` | ส่ง version 3 ก่อน version 2 ⇒ version 2 ถูกเก็บเป็นของเก่า ไม่ทับ |
| `bad-signature` | ลายเซ็นผิด ⇒ `401` |
| `burst` | ส่งใบงานใหม่ `--count` ใบ (ค่าเริ่มต้น 200) ติดกัน |
| `demo` | ชุดสามใบงานข้างต้น |

## 9.2 Session กล้อง (`TrackingSessions` · DL89)

`SessionSweep` ใน worker `tracking` ดูกล้องทุกตัวทุก 30 วินาทีแล้วเปิด / ปิด / แยก session เองจากสถานะที่ GpsPoll เก็บไว้ (ยังไม่ผูกใบงาน — `TeamId` / `WorkOrderId` เป็น null) · ไม่อยากให้ worker บนเครื่องรัน: `SESSION_SWEEP_ENABLED=false` · Redis ไม่ขึ้น sweep จะหยุดรอ

**ตรวจผลด้วยสคริปต์** (รันซ้ำได้ ไม่แก้ข้อมูล · ต้องมี `DATABASE_URL` ใน `server/.env`):

```powershell
cd server
npm run sessions:verify -- --device 1000027 --from 2026-11-30T03:00:00Z --to 2026-11-30T09:00:00Z
npm run sessions:verify -- --all
```

- `--device <code>` ใส่ซ้ำได้หลายตัว หรือใช้ `--all` (ห้ามใช้ทั้งสองอย่างพร้อมกัน) · ไม่ใส่ `--from` / `--to` = 24 ชั่วโมงล่าสุด · เวลาต้องมี `Z` หรือ offset (เช่น `+07:00`)
- สคริปต์พิมพ์ timeline ของแต่ละกล้องแล้วตรวจกฎ V1–V7 (เผื่อเวลา 60 วินาที) เทียบกับ `DeviceStatusHistory` และ `DeviceState`
- exit code: `0` ผ่าน · `1` พบ session ที่ผิดกฎ · `2` argument ผิด · `3` เกิด error ระหว่างรัน
- สคริปต์เตือน (ไม่ทำให้ fail) เมื่อ setting ของ session ถูกเปลี่ยนในช่วงที่ตรวจ หรือเมื่อช่วงที่ไม่ได้ข้อมูล (`ObservationGapFrom` / `Until`) อยู่ในช่วงนั้น
- `--to` เป็นเวลาในอดีต ⇒ ไม่ตรวจ V7 · V6 ของ session ที่ยังเปิดวัดถึงเวลาปัจจุบันโดยใช้สถานะกล้องจริงตอนนี้
- **ข้อจำกัดที่รู้แล้ว (ฟ้องเกิน ไม่ปล่อยผ่าน):** `DeviceState` เก็บเฉพาะ gap ล่าสุด ⇒ session ที่เปิดที่ปลาย gap ยาว แล้ว gap นั้นถูก gap ใหม่เขียนทับ และ session ก่อนหน้า**ไม่ได้**จบด้วย `StatusUnknown` (เช่น successor ของ cap หรือของการเข้า/ออกฐานถูกลบ หรือปิด `DeviceOffline` แล้วกล้องหลุดเกิน unknown max ระหว่างรอ debounce) จะได้ V2 ทั้งที่ถูก — เกิดได้ยาก ถ้าเจอให้ดู timeline: ถ้าจุดเริ่มอยู่หลังช่วงที่ไม่มี status row ยาว ≥ unknown max ก็ถือว่าถูก

**ทดสอบกับกล้องจริง** (ต่อ VPN, `DSS_DRIVER=dss`, api + worker รันอยู่, กล้อง `1000027`):

> **เวลาที่บันทึกว่าปิดกล้อง** = เวลาของรอบ GpsPoll แรกที่เห็นกล้อง OFFLINE ไม่ใช่เวลาที่กดปิดจริง — ช้ากว่าความจริงเท่ากับเวลาที่ DSS ใช้ตรวจว่ากล้องหลุด + ไม่เกินหนึ่งรอบ poll (`gps.poll-interval-seconds` = 15 วินาที) · ดังนั้น "ปิดไม่ถึง 1 นาที" อาจถูกบันทึกเป็น OFFLINE นานเกิน merge gap 1 นาทีได้ถ้า DSS ตรวจช้า — ถ้าข้อ 3 แตกเป็น session ใหม่ ให้ดู timeline ของ `sessions:verify` ก่อนสรุปว่าผิด
>
> **เริ่มทดสอบโดยปิดกล้องไว้ก่อนลดค่า setting** — ถ้าลดค่าขณะมี session เปิดอยู่ รอบ sweep ถัดไปใช้ค่าใหม่กับข้อมูลเก่าทันที session นั้นอาจถูกปิดย้อนหลังที่ช่วง OFFLINE หรือ gap เก่าที่บันทึกไว้ (สั้นกว่าค่าเดิมแต่ยาวกว่าค่าใหม่)

1. ปิดกล้องไว้ก่อน แล้วตั้งค่าชั่วคราวที่หน้า ตั้งค่าระบบ (ต้องเป็น `SUPER_ADMIN`): `camera.activation-debounce-minutes` = 1 · `session.merge-gap-minutes` = 1 · `session.unknown-max-minutes` = 5 — **จดค่าเดิมไว้** (15 / 15 / 30)
2. เปิดกล้อง ให้ออนไลน์ต่อเนื่องอย่างน้อย 2 นาที ⇒ มีแถว `TrackingSessions` เปิดอยู่ โดย `StartedAt` = เวลาที่ GpsPoll เห็นกล้องออนไลน์ครั้งแรก (ไม่ใช่เวลาที่ sweep เห็น)
3. ปิดกล้องไม่ถึง 1 นาทีแล้วเปิดใหม่ ⇒ ยังเป็นแถวเดิม ไม่แตก (ถ้า DSS ตรวจว่ากล้องหลุดช้า ช่วง OFFLINE ที่บันทึกอาจเกิน 1 นาทีและแตกเป็น session ใหม่ได้ — ดูหมายเหตุด้านบน) · ผลทดสอบจริง 2026-11-30: กล้อง `1000027` ใช้เวลาต่อกลับ DSS หลังเปิดเครื่อง 46 วินาทีถึง 13 นาที ⇒ ทดสอบข้อนี้ให้ตั้ง `session.merge-gap-minutes` = 20 ชั่วคราว แล้วปิด-เปิดกล้องหนึ่งครั้ง
4. ปิดกล้องเกิน 2 นาที ⇒ session ปิดที่เวลาที่ GpsPoll เห็นกล้อง OFFLINE ครั้งแรก (`EndReason` 1 `DeviceOffline`)
5. restart worker ตอนมี session เปิดอยู่ ⇒ แถวต้องไม่เปลี่ยน
6. (ไม่บังคับ) ตัด VPN เกิน 5 นาที ⇒ session ปิดที่เวลาออนไลน์ล่าสุด (`EndReason` 2 `StatusUnknown`) และจะเปิด session ใหม่ได้ก็ต่อเมื่อเห็นกล้องอีกครั้งและออนไลน์ครบ debounce
7. รัน `npm run sessions:verify -- --device 1000027 --from <เวลาเริ่มทดสอบ> --to <เวลาตอนนี้>` ⇒ timeline ตรงกับที่ทำ และผล `PASS`
8. **คืนค่า setting ทั้ง 3 ตัว** กลับเป็น 15 / 15 / 30

## 9.3 Retention (ลบข้อมูลเก่า · DL92)

worker `tracking` มี job `Retention` ลบข้อมูลที่เกินอายุเก็บรักษาทุกวัน 03:30 (Asia/Bangkok) · **ไม่รันตอน worker start** · Redis ไม่ขึ้น job จะข้ามรอบ

> **เครื่อง dev**: worker บนเครื่อง (`npm run start:worker:dev`) รัน job นี้กับ DB ใน `DATABASE_URL` (ปกติคือ `bwc`) ตอน 03:30 เหมือน production ถ้า worker ยังเปิดค้างอยู่ — แนะนำให้ใส่ `RETENTION_ENABLED=false` ใน `server/.env` ของเครื่อง dev เพื่อไม่ให้ลบข้อมูลทดสอบกล้องจริงใน `bwc`

ดูล่วงหน้าว่าจะลบอะไร (อ่านอย่างเดียว ไม่ลบ ใช้กับ DB dev ได้):

```bash
cd server
npm run retention:report
```

พิมพ์ขอบเวลาและจำนวนแถวต่อตาราง (บน DB dev ปกติได้ 0 เพราะข้อมูลยังไม่เก่า) · ใบงานแสดง `cascaded rows` (`BookingJobs` / `WorkOrderEvents` / `TrackingSessions` ที่ลบตามไปด้วย) · partition ที่จะ drop แสดง `partition rows (estimate)` เป็นค่าประมาณจาก `pg_class.reltuples` (0 ถ้ายังไม่เคย analyze) · exit 0 สำเร็จ, 1 มีตารางที่ error, 2 argument ผิด

- `npm run retention:report -- --apply` **ลบจริงหนึ่งรอบ** และพิมพ์ชื่อ DB เป้าหมายก่อน · **ห้ามใช้บน DB dev ที่มีข้อมูลทดสอบกล้องจริง** ใช้กับ DB ทดสอบ (`bwc_test`) เท่านั้น — CLI อ่าน `DATABASE_URL` จาก `server/.env` (ปกติคือ `bwc`) จึงต้องชี้ไป DB ทดสอบเองทุกครั้ง (ค่าใน environment ชนะค่าใน `.env`) แล้วลบตัวแปรออกหลังใช้ ไม่ให้คำสั่งถัดไปใน shell เดียวกันไปใช้ DB ทดสอบ:

  ```powershell
  cd server
  $env:DATABASE_URL='postgres://bwc:<รหัสผ่าน>@localhost:5432/bwc_test'; npm run retention:report -- --apply
  Remove-Item Env:DATABASE_URL
  ```

  ตรวจบรรทัด `Applying retention to database bwc_test` ก่อนเชื่อผล
- `--apply` ไม่ถือ lock ของ job · **อย่ารันช่วง 03:30** (ซ้อนกับ job)
- backup แบบ `pg_dump` ที่คร่อมช่วง 03:30 ถือ lock ทุกตารางไว้ตลอดการ dump ⇒ DETACH partition ล็อกไม่ได้ภายใน 3 วินาที (`lock_timeout`) จึงรายงาน error แล้ว partition เก่ารอรอบวันถัดไป (การลบแถวของตารางอื่นไม่ติด) · backup แบบ snapshot (ระดับ disk / managed service) ไม่กระทบ
- ถ้า `localhost` ชี้ `::1` แล้วมีโปรเซสอื่นถือพอร์ต 6379 อยู่ ให้ตั้ง `REDIS_URL=redis://127.0.0.1:6379` แล้วรีสตาร์ท api + worker (ดูข้อ 11)

## 9.4 แอปมือถือหัวหน้าทีม (P5)

ทีม mobile ต่อแอปกับ backend บนเครื่องนี้ตาม [docs/mobile/local-testing.md](../mobile/local-testing.md) (Base URL, บัญชี `teamleader1`, ใบงานจำลอง, push, Swagger) · สัญญา API อยู่ที่ [docs/mobile/mobile-api.md](../mobile/mobile-api.md)

- push: `PUSH_PROVIDER_DRIVER=mock` (ค่าเริ่มต้น) ไม่ส่งจริง · worker (role `integration`) log `Mock push to N token(s): …` · ส่งจริงตั้ง `PUSH_PROVIDER_DRIVER=fcm` + `FCM_SERVICE_ACCOUNT_FILE` ใน `server/.env` (ไฟล์ service account ห้าม commit)
- refresh token ของแอปอายุ `REFRESH_TOKEN_TTL_HOURS_DEVICE` ชั่วโมง (ไม่ตั้ง = 720 = 30 วัน)

## 10. ทดสอบ

```powershell
cd server; npm run ci
```

(= lint + typecheck + unit + integration · integration ต้องมี PostgreSQL + Redis และ `bwc_test` · integration ใช้ simulator 100 กล้องเสมอ ไม่ว่า `DSS_DRIVER` / `DSS_MOCK_DEVICES` ใน `server/.env` จะตั้งเป็นอะไร (`src/test/int-setup.ts`) จึงไม่ต้องต่อ VPN) · ฝั่ง client: `npm run lint`, `npm run typecheck`, `npm test`

## 11. ปัญหาที่เจอบ่อย

| อาการ | สาเหตุ / วิธีแก้ |
|---|---|
| `password authentication failed for user "bwc"` | role ยังไม่ถูกสร้าง หรือรหัสใน `DATABASE_URL` ไม่ตรง (ข้อ 3, 4) |
| api / worker ไม่สตาร์ต พร้อม log ว่า migration ค้าง | `npm run db:migrate` · ชั่วคราวตั้ง `DB_MIGRATION_CHECK=warn` ได้ แต่ schema ที่ไม่ตรงจะกลายเป็น 500 |
| api / worker ไม่สตาร์ต พร้อม log `migrations were skipped` ทั้งที่ migrate ครบแล้ว | ไฟล์ `server/drizzle/*.sql` ขึ้นบรรทัดต่างจากตอนที่ migrate (CRLF กับ LF) hash จึงไม่ตรงกับที่ DB จำไว้ · checkout ใหม่ได้ LF เสมอ (`server/.gitattributes`) · checkout เก่าดูไฟล์ที่ยังเป็น `w/crlf` ด้วย `git ls-files --eol server/drizzle` แล้วเขียนใหม่จากรากของ repo ด้วย `Remove-Item (git ls-files 'server/drizzle/*.sql')` ตามด้วย `git checkout -- 'server/drizzle/*.sql'` · DB dev ที่เคย migrate ด้วยไฟล์ CRLF ให้ล้างแล้วเริ่มใหม่ (แถว "อยากล้าง DB เริ่มใหม่") |
| integration test บอกว่าชื่อ database ต้องลงท้าย `_test` | `DATABASE_URL_TEST` ชี้ DB ผิด — ต้องเป็น `bwc_test` |
| login ไม่ได้ ขึ้นว่าบัญชีถูกล็อก | รอ 15 นาที · หรือ `admin` กด คืนสิทธิ์ ที่หน้า ผู้ใช้ระบบ · หรือ `npm run db:seed` (บัญชีทดสอบ) |
| `/api/health/redis` ตอบ 503 | Redis ไม่ขึ้น (ข้อ 2) — ระบบยัง login ได้ |
| ดาวน์โหลด MP4 ค้างที่ "รอคิว" (หรือใบงานจาก Booking ไม่ถูกประมวลผล) ทั้งที่ worker รันอยู่ | `REDIS_URL` ใช้ `localhost` ซึ่งบน Windows ชี้ `::1` → `wslrelay.exe` ที่รีเซ็ต connection ทำให้ worker ของ BullMQ หยุดดึงงานเงียบ ๆ (Redis จริงอยู่ใน Docker) — ใช้ `REDIS_URL=redis://127.0.0.1:6379` แล้วรีสตาร์ท api + worker |
| หน้าเว็บไม่เด้งออกทันทีเมื่อถูกระงับ | socket ต่อไม่ติด — ตรวจว่า api รันอยู่และ Vite proxy `/socket.io` ไปถึง port 3000 |
| อยากล้าง DB เริ่มใหม่ | ช่วง dev ข้อมูลทิ้งได้ (DL50): `DROP DATABASE bwc` / `bwc_test` → `CREATE DATABASE bwc OWNER bwc` → ทำข้อ 5 ใหม่ |
| หน้าเว็บยังเป็นโค้ดเก่าหลังแก้ไฟล์ (เช่นเรียกฟังก์ชันใหม่แล้ว `is not a function`) | file watcher ของ Vite บน Windows พลาดการแก้ไขบางครั้ง — หยุดแล้วรัน `npm run dev` ใหม่ใน `client/` แล้ว refresh หน้า |
| worker log `DSS ตอบ 401` ทุกกล้อง | `DSS_API_KEY` ไม่ตรงกับ `API_SECRET_KEY` ของ `psd-bwc-dss-services` หรือนาฬิกาสองเครื่องคลาดกันเกิน 30 วินาที (ข้อ 9) |
| worker log `เรียก DSS ที่ … ไม่สำเร็จ (ETIMEDOUT …)` | ยังไม่ได้ต่อ VPN หรือ `DSS_BASE_URL` ผิด — ใช้ `DSS_DRIVER=mock` ไปก่อนได้ |
| แผนที่ติดตาม ไม่มีกล้องเลย | worker ไม่ได้รัน (DeviceSync สร้างกล้องตอน worker เริ่ม) หรือ Redis ไม่ขึ้น (งานถูกข้ามเพราะไม่มี lock) |
