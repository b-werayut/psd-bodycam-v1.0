# Deploy ทับระบบเดิมบน Azure DevOps + Kubernetes `team3`

ระบบนี้แทนที่ระบบเดิม (`psd-bwc-frontend`, `psd-bwc-web-backend`) แบบ deploy ทับ (DL60) โดยใช้ repo, Azure pipeline, Harbor, gitops และชื่อ Deployment / Service ชุดเดิม · การตัดสินใจรอบแรก: DL93 (Part 9 §9.5)

## 1. อะไรไปอยู่ที่ไหน

| repo บน Azure DevOps (`PSD-Body-Worn-Camera`) | เนื้อหา | ไฟล์ของ Azure ที่คงไว้ |
|---|---|---|
| `psd-bwc-web-backend` (branch `develop`) | ทุกไฟล์ใน `server/` ที่ git ติดตาม | `azure-pipelines.yml`, `sonar-project.properties`, `.dockerignore` |
| `psd-bwc-frontend` (branch `develop`) | ทุกไฟล์ใน `client/` ที่ git ติดตาม | `azure-pipelines.yml`, `sonar-project.properties` |

- repo นี้ (`psd-bodycam-v1.0`) คือต้นฉบับ แก้โค้ดที่นี่เท่านั้น แล้วค่อยแทนเนื้อหา repo บน Azure ทั้งก้อน
- commit สุดท้ายของระบบเดิมติด tag `pre-psd-bodycam` ไว้ในทั้งสอง repo บน Azure (ใช้ rollback)
- pipeline เป็น `trigger: none` ⇒ กดรันเองใน Azure DevOps: backend ใช้ template `nodejs-full-nwl`, frontend ใช้ `web-full-nwl` ทั้งคู่ build stage `runner` แล้ว push image ไป Harbor และอัปเดต `gitops-dev-nwl` / `gitops-uat-nwl`
- pipeline รัน `npm run coverage`
  - backend = `scripts/ci-coverage.ts`: เปิด postgres + redis เป็น container ชั่วคราว (agent ต้องมี Docker) → `db:prepare:test` → unit + integration → รวม coverage เป็น `coverage/lcov.info`, junit อยู่ที่ `test-results/`
  - frontend = `vitest run --coverage` + junit

## 2. เตรียมก่อน deploy ครั้งแรก (ทำครั้งเดียว)

1. **Backup DB เดิม** (`pg_dump`) เก็บไว้ rollback
2. **สร้าง database ใหม่ชื่อ `psd_bwc`** บน PostgreSQL เดิม ห้ามใช้ DB ของระบบเดิม เพราะชื่อตารางและ `drizzle.__drizzle_migrations` ชนกัน (Part 4 §4.7)
   ```sql
   CREATE DATABASE psd_bwc OWNER <db_user>;
   ```
   migration `0001` สร้าง extension `btree_gist` เอง (เป็น trusted extension ตั้งแต่ PostgreSQL 13 · owner ของ DB สร้างได้)
3. **DSS middleware** (`psd-bwc-dss-services`, systemd): ตั้ง `REQUEST_LOG_DATABASE_URL` ให้ชี้ `psd_bwc` แล้ว restart (มันสร้าง schema `dss` เอง)
4. **ปิดระบบเดิม**: scale `web` / `api` / worker เดิมเป็น 0 ใน gitops ก่อนระบบนี้เริ่ม poll DSS (R12)

## 3. แก้ gitops (`gitops-dev-nwl`, ภายหลัง `gitops-uat-nwl`)

| Deployment | สิ่งที่เปลี่ยน |
|---|---|
| `psd-bwc-web-backend` (api) | image ใหม่ · CMD เดิม `node dist/main.api.js` · env ตาม §4 · mount PVC ที่ path เดียวกับ `STORAGE_LOCAL_DIR` · ตั้ง `requests` (DL39) · probe `GET /api/health` (port 3000) |
| migrate (Job หรือ initContainer ก่อน api / worker) | `node dist/db/migrate.entry.js` · `DATABASE_URL` เดียวกับ api · ระบบเดิมใช้คำสั่งชื่อเดียวกัน · api / worker ไม่ยอม boot ถ้า migration ยังไม่ครบ (`DB_MIGRATION_CHECK=enforce`) |
| worker (ชื่อเดิมใน gitops) | image เดียวกับ api · command `node dist/main.worker.js` · env ชุดเดียวกับ api + `WORKER_ROLES=tracking,integration,media` · mount PVC เดียวกับ api · ไม่เปิด port · `limits` CPU 1 / memory 1Gi (DL39) · image มี ffmpeg แล้ว |
| `psd-bwc-frontend` (web) | image ใหม่ · **port 80 → 8080** (containerPort, Service `targetPort`, probe) · env `BACKEND_URL=http://psd-bwc-web-backend.team3.svc:3000` (ไม่ตั้ง หรือมี path ⇒ container ไม่ start) · รันเป็น user `nginx` (ไม่ใช่ root) |

ingress, โดเมน และ redirect URI ของ Entra ใช้ของเดิม

## 4. env ของ api / worker (checklist)

ค่าตัวอย่างพร้อมคำอธิบายอยู่ที่ `server/.env.production.example` · รายการ "ลบ" มาจาก `.env.example` / `.env` ของระบบเดิม ⇒ เทียบกับ gitops จริงอีกครั้ง

### เปลี่ยนค่า

| env | ค่าใหม่ |
|---|---|
| `DATABASE_URL` | `postgres://<user>:<password>@<host>:5432/psd_bwc` (key ของ Redis ขึ้นต้นด้วย `lock:psd_bwc` / `cache:psd_bwc` เองจากชื่อ DB) |
| `TRUST_PROXY` | `2` (ingress + nginx ของ web) |
| `COOKIE_SAMESITE` | `lax` |

### เพิ่มใหม่

| env | ค่า |
|---|---|
| `DSS_DRIVER` | `dss` — **ไม่ตั้ง = ทั้งระบบใช้กล้องจำลอง 100 ตัว** |
| `DSS_BASE_URL` | `http://<host>:3004` = host:port เดียวกับ `LOCATION_API_URL` เดิม ไม่มี path |
| `BOOKING_INBOUND_AUTH` | `hmac` |
| `BOOKING_INBOUND_SECRETS` | สุ่ม ≥ 32 ตัวอักษร (`openssl rand -base64 48`) · ไม่ตั้ง = endpoint รับใบงานตอบ 401 ทุกคำขอ |
| `BOOKING_INBOUND_MAPPER` | `v1` |
| `WORKER_ROLES` | เฉพาะ worker: `tracking,integration,media` |
| ไม่บังคับ | `DSS_TIMEOUT_MS`, `LOG_LEVEL`, `SWAGGER_ENABLED`, `DB_MIGRATION_CHECK`, `DB_MIGRATE_LOCK_WAIT_SECONDS`, `BOOKING_INBOUND_ALLOWED_CIDRS`, `BOOKING_INBOUND_RATE_LIMIT_PER_MIN`, `SESSION_SWEEP_ENABLED`, `RETENTION_ENABLED` |

### คงไว้ชื่อเดิม (ตรวจค่า)

`NODE_ENV=production`, `PORT=3000`, `REDIS_URL`, `REDIS_CONNECT_TIMEOUT_MS`, `JWT_ACCESS_SECRET`, `ACCESS_TOKEN_TTL`, `REFRESH_TOKEN_TTL_HOURS`, `REFRESH_TOKEN_TTL_HOURS_DEVICE`, `COOKIE_SECURE=true`, `CORS_ORIGINS`, `AUTH_PASSWORD_LOGIN_ENABLED`, `AUTH_LOGIN_RATE_LIMIT_PER_MIN`, `AUTH_SSO_RATE_LIMIT_PER_MIN`, `AUTH_REFRESH_RATE_LIMIT_PER_MIN`, `AZURE_AD_TENANT_ID`, `AZURE_AD_CLIENT_ID`, `AZURE_AD_ALLOWED_EMAIL_DOMAINS`, `GRAPH_TENANT_ID`, `GRAPH_CLIENT_ID`, `GRAPH_CLIENT_SECRET`, `GRAPH_ALLOWED_DOMAINS`, `GRAPH_DOMAIN_FIELD`, `GRAPH_INCLUDE_ALL`, `DSS_API_KEY`, `GPS_POLL_ENABLED`, `GPS_POLL_CONCURRENCY`, `STORAGE_DRIVER=local`, `STORAGE_LOCAL_DIR`, `EVIDENCE_EXPORT_CONCURRENCY`, `EVIDENCE_EXPORT_TIMEOUT_MINUTES`, `EVIDENCE_EXPORT_RATE_LIMIT_PER_HOUR`, `EVIDENCE_DOWNLOAD_RATE_LIMIT_PER_MIN`, `FFMPEG_PATH` (ไม่ตั้ง = `ffmpeg` ใน PATH ของ image), `STREAM_URL_SECRET`, `STREAM_API_URL` (ไม่ตั้ง = `DSS_BASE_URL/api/v1/stream`), `STREAM_ALLOWED_HOSTS` (ไม่ตั้ง = host ของ `DSS_BASE_URL` / `STREAM_API_URL`)

### ลบ (ระบบนี้ไม่อ่านแล้ว)

- BRMS: `BRMS_*` ทั้งหมด (DL30)
- driver / URL เดิมของ DSS: `LOCATION_PROVIDER_DRIVER`, `LOCATION_API_URL`, `DEVICE_INVENTORY_DRIVER`, `DEVICE_LIST_API_URL`, `DEVICE_LIST_TIMEOUT_MS`, `LOGIN_API_URL`, `USER_DSS`, `PWD_DSS`, `MOCK_API_BASE`
- stream / playback / talk เดิม: `STREAM_PROVIDER_DRIVER`, `STREAM_API_METHOD`, `STREAM_API_SESSION_PATH`, `STREAM_API_STOP_URL`, `STREAM_API_TIMEOUT_MS`, `STREAM_API_TOKEN`, `STREAM_API_URL_PATH`, `STREAM_DEFAULT_CHANNEL`, `STREAM_MOCK_URL`, `STREAM_RATE_LIMIT_PER_MIN`, `PLAYBACK_*`, `RECORDING_SEARCH_API_URL`, `TALK_PROVIDER_DRIVER`, `TALK_API_URL`
- ไม่มี road matching / MinIO / push / webhook เดิม: `OSRM_*`, `ROAD_MATCH_DRIVER`, `MINIO_*`, `FCM_*`, `PUSH_PROVIDER_DRIVER`, `INTEGRATION_WEBHOOK_SECRET`, `INTEGRATION_WEBHOOK_TOKEN`, `WEBHOOK_RATE_LIMIT_PER_MIN`, `UPLOAD_RATE_LIMIT_PER_HOUR`, `MAX_IMAGE_UPLOAD_MB`
- อื่น ๆ: `GPS_POLL_MAX_DEVICES`, `GPS_POLL_TIMEOUT_MS`, `EVIDENCE_EXPORT_WORKER_ENABLED`, `QUEUE_PREFIX`, `LOCK_PREFIX` (ไม่ตั้ง = แยก key ตามชื่อ DB เอง · ถ้าคงค่าเดิมไว้จะใช้ key ร่วมกับระบบเดิม), `SEED_ADMIN_PASSWORD`, `SEED_DEMO_PASSWORD`, `DATABASE_URL_TEST`

ตรวจชุดค่าก่อน apply ได้บนเครื่อง dev: ใส่ค่าลง shell (ไม่ใช่ไฟล์ที่ commit) แล้วรัน `npm run prod:check` ใน `server/`

## 5. ลำดับ deploy

1. รัน pipeline ของ **backend ก่อน** แล้วรอ image ขึ้น Harbor และ gitops อัปเดต tag
2. apply การแก้ gitops ตาม §3–§4 → migrate รัน → api + worker ขึ้น
3. ตรวจ `GET /api/health`, `/api/health/db`, `/api/health/redis` (503 = ส่วนนั้นยังต่อไม่ได้)
4. สร้าง `SUPER_ADMIN` คนแรก (§6)
5. รัน pipeline ของ **frontend** (API ก่อน web เสมอ)
6. smoke test: เข้าสู่ระบบ → แผนที่ติดตามเห็นกล้องจริง (ไม่ใช่ `SIM-*`) → ดูสด → วิดีโอย้อนหลัง → ดาวน์โหลด MP4 → เพิ่มผู้ใช้จากหน้า ผู้ใช้ระบบ / ผู้ใช้จาก Entra

## 6. สร้าง SUPER_ADMIN คนแรก

DB ใหม่ไม่มีผู้ใช้เลย และ `db:seed` ใช้บน production ไม่ได้ ⇒ ใช้คำสั่งใน image `node dist/db/create-admin.entry.js`

- argument: `--username` (3–50 ตัว a–z 0–9 `. _ @ -`), `--first-name`, `--last-name` (ไม่บังคับ), `--email` (ไม่บังคับ)
- รหัสผ่าน 10–200 ตัวอักษร **ส่งทาง stdin เท่านั้น** (ไม่รับจาก argument ไม่ถาม prompt)
- สร้างได้เฉพาะเมื่อยังไม่มีบัญชี `SUPER_ADMIN` (ที่ไม่ถูกลบ) · ชื่อผู้ใช้หรืออีเมลซ้ำก็ไม่สร้าง
- exit 0 สร้างแล้ว · 1 ไม่สร้าง (มี SUPER_ADMIN แล้ว / ชื่อ / อีเมลซ้ำ) · 2 argument ผิด หรือ error

bash (ไม่ให้รหัสผ่านค้างใน history):

```bash
read -rs PW
printf '%s\n' "$PW" | kubectl -n team3 exec -i deploy/psd-bwc-web-backend -- node dist/db/create-admin.entry.js --username admin --first-name "ผู้ดูแลระบบ"
unset PW
```

PowerShell:

```powershell
$pw = Read-Host 'password' -AsSecureString; [System.Net.NetworkCredential]::new('', $pw).Password | kubectl -n team3 exec -i deploy/psd-bwc-web-backend -- node dist/db/create-admin.entry.js --username admin --first-name 'ผู้ดูแลระบบ'
```

บนเครื่อง dev ใช้ `npm run admin:create -- --username … --first-name …` (อ่าน `DATABASE_URL` จาก `server/.env`)

## 7. Rollback

1. gitops: เปลี่ยน image tag ของ `web` / `api` / worker กลับเป็น tag เดิมใน Harbor · env กลับเป็นชุดเดิม (`DATABASE_URL` = DB เดิม) · port ของ `web` กลับเป็น 80
2. ถ้าต้อง build ระบบเดิมใหม่: checkout tag `pre-psd-bodycam` ใน repo บน Azure
3. DB `psd_bwc` ไม่ต้องลบ (ระบบเดิมไม่แตะ)

## 8. ยังค้าง

- `VITE_MAP_TILE_URL`: ยังไม่มี `client/.env.production` ⇒ แผนที่ใช้ tile สาธารณะของ OpenStreetMap (นโยบาย OSM ห้ามใช้กับระบบที่มีผู้ใช้มาก) · ได้ URL tile server แล้วให้สร้างไฟล์จาก `client/.env.production.example`, commit แล้ว build frontend ใหม่
- Entra SSO: app registration ต้องมี Redirect URI แบบ SPA ของโดเมนจริง (มีอยู่แล้วจากระบบเดิม)
