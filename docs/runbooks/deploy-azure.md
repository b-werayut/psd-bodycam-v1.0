# Deploy ทับระบบเดิมบน Azure DevOps + Kubernetes `team3`

ระบบนี้แทนที่ระบบเดิม (`psd-bwc-frontend`, `psd-bwc-web-backend`) แบบ deploy ทับ (DL60) โดยใช้ repo, Azure pipeline, Harbor, gitops และชื่อ Deployment / Service ชุดเดิม · การตัดสินใจรอบแรก: DL93 (Part 9 §9.5)

## 1. อะไรไปอยู่ที่ไหน

| repo บน Azure DevOps (`PSD-Body-Worn-Camera`) | เนื้อหา | ไฟล์ของ Azure ที่คงไว้ |
|---|---|---|
| `psd-bwc-web-backend` (branch `develop`) | ทุกไฟล์ใน `server/` ที่ git ติดตาม ยกเว้น `.env.example`, `.env.production.example` (เอกสารค่าตั้งต้น อ่านใน repo นี้) | `azure-pipelines.yml`, `sonar-project.properties`, `.dockerignore` |
| `psd-bwc-frontend` (branch `develop`) | ทุกไฟล์ใน `client/` ที่ git ติดตาม ยกเว้น `DESIGN.md`, `design-qa.md`, `components.json`, `.env.example`, `.env.production.example` และโฟลเดอร์ `scripts/` (ใช้ตอนพัฒนาเท่านั้น ไม่ใช้ใน build / test / lint / pipeline) | `azure-pipelines.yml`, `sonar-project.properties` |

- repo นี้ (`psd-bodycam-v1.0`) คือต้นฉบับ แก้โค้ดที่นี่เท่านั้น แล้วค่อยแทนเนื้อหา repo บน Azure ทั้งก้อน
- commit สุดท้ายของระบบเดิมติด tag `pre-psd-bodycam` ไว้ในทั้งสอง repo บน Azure (ใช้ rollback)
- pipeline เป็น `trigger: none` ⇒ กดรันเองใน Azure DevOps: backend ใช้ template `nodejs-full-nwl`, frontend ใช้ `web-full-nwl` ทั้งคู่ build stage `runner` แล้ว push image ไป Harbor และอัปเดต `gitops-dev-nwl` / `gitops-uat-nwl`
- pipeline รัน `npm run coverage`
  - backend = `scripts/ci-coverage.ts`: เปิด postgres + redis เป็น container ชั่วคราว (agent ต้องมี Docker) → `db:prepare:test` → unit + integration → รวม coverage เป็น `coverage/lcov.info`, junit อยู่ที่ `test-results/`; coverage รวมต่ำกว่า 100% (statements / branches / functions / lines) ⇒ ล้ม พร้อมรายชื่อไฟล์ที่ไม่ถึง
  - frontend = `vitest run --coverage` + junit; threshold 100% ทั้ง 4 ตัวใน `vite.config.ts`
- pipeline สแกนหา secret ด้วย gitleaks ทั้งประวัติ commit และรายงานแต่ละจุดเป็น test ที่ไม่ผ่านในแท็บ Tests (`<rule> has detected a secret in file …`)
  - `server/.gitleaksignore` และ `client/.gitleaksignore` ยกเว้นเฉพาะจุดที่ตรวจแล้วว่าเป็นค่าปลอมใน test หรือสแกนผิด บรรทัดละ 1 จุด รูปแบบ `<commit ของ repo บน Azure>:<ไฟล์>:<rule>:<บรรทัด>` · จุดใหม่ยังถูกจับตามปกติ
  - เจอจุดใหม่: ถ้าเป็น secret จริง ให้เปลี่ยน secret นั้นทันที ห้ามใส่ในไฟล์ยกเว้น · ถ้าเป็นค่าปลอม ให้เปลี่ยนค่าใน test ไม่ให้เหมือน key จริง (เช่น `test-key-test-key-…`) แล้วเพิ่ม fingerprint ของ commit เดิม

## 2. เตรียมก่อน deploy ครั้งแรก (ทำครั้งเดียว)

ใช้ **database ใหม่** บน PostgreSQL เดิม (DL97 · แทน DL94) · DB ของระบบเดิมไม่แตะ เก็บไว้ rollback แล้วค่อย drop · ห้าม migrate ลง DB ของระบบเดิม เพราะชื่อตารางและ `drizzle.__drizzle_migrations` ชนกัน (Part 4 §4.7)

1. **ปิดระบบเดิม**: scale `web` / `api` / worker เดิมเป็น 0 ใน gitops ก่อนระบบนี้เริ่ม poll DSS (R12)
2. **DB ใหม่ต้องว่าง และ user ใน `DATABASE_URL` ต้องสร้างตารางได้** — ง่ายสุดคือให้ user นั้นเป็น owner (DBeaver ต่อ DB `postgres` แบบ Auto-Commit):
   ```sql
   CREATE DATABASE <ชื่อ DB ใหม่> OWNER <db_user>;
   ```
   - สร้างไว้แล้วด้วย user อื่น ⇒ `ALTER DATABASE <ชื่อ DB ใหม่> OWNER TO <db_user>;` (PostgreSQL ≥ 15 ไม่ให้ทุก user สร้างตารางใน schema `public` แล้ว ถ้าไม่ใช่ owner migrate จะล้มที่ `0000_baseline`)
   - ตรวจ (ต่อ DB ใหม่): owner ต้องเป็น user ใน `DATABASE_URL` และจำนวนตารางต้องเป็น 0
     ```sql
     SELECT pg_get_userbyid(datdba) AS owner FROM pg_database WHERE datname = current_database();
     SELECT count(*) FROM pg_tables WHERE schemaname NOT IN ('pg_catalog', 'information_schema');
     ```
   - migration `0001` สร้าง extension `btree_gist` เอง (trusted extension ตั้งแต่ PostgreSQL 13 · owner ของ DB สร้างได้)
3. **DSS middleware** (`psd-bwc-dss-services`, systemd): ย้าย `REQUEST_LOG_DATABASE_URL` มาชี้ DB ใหม่แล้ว restart (มันสร้าง schema `dss` เอง) · ทำเมื่อไรก็ได้ แต่ต้องก่อน drop DB เดิม
4. **Redis ไม่ต้องล้าง**: key ของระบบนี้ขึ้นต้น `lock:` / `cache:` / `bq-` + ชื่อ DB ใหม่ ไม่ชนกับระบบเดิม

## 3. แก้ gitops (`gitops-dev-nwl`, ภายหลัง `gitops-uat-nwl`)

| Deployment | สิ่งที่เปลี่ยน |
|---|---|
| `psd-bwc-web-backend` (api) | image ใหม่ · CMD เดิม `node dist/main.api.js` · env ตาม §4 · mount PVC ที่ path เดียวกับ `STORAGE_LOCAL_DIR` · ตั้ง `requests` (DL39) · probe `GET /api/health` (port 3000) |
| migrate (Job หรือ initContainer ก่อน api / worker) | `node dist/db/migrate.entry.js` · `DATABASE_URL` เดียวกับ api · ระบบเดิมใช้คำสั่งชื่อเดียวกัน · api / worker ไม่ยอม boot ถ้า migration ยังไม่ครบ (`DB_MIGRATION_CHECK=enforce`) |
| worker เดิม (ชื่อเดิมใน gitops) (DL98) | image เดียวกับ api · command `node dist/main.worker.js` · env ชุดเดียวกับ api + `WORKER_ROLES=tracking,integration` · **replicas 1** · ไม่ต้อง mount PVC · ไม่เปิด port · `limits` CPU 1 / memory 1Gi |
| `psd-bwc-web-backend-worker-media` (**ใหม่** · DL98) | copy จาก worker เดิม · `WORKER_ROLES=media` · replicas 1..N · mount PVC เดียวกับ api ที่ `STORAGE_LOCAL_DIR` + `emptyDir` ที่ `/tmp` · `limits` CPU 1 / memory 1Gi (DL39) · ตัวอย่างใน §3.1 |
| `psd-bwc-frontend` (web) | image ใหม่ · port 80 เหมือนเดิม ไม่ต้องแก้ manifest (DL103) · `BACKEND_URL` ไม่ต้องตั้ง: ค่าเริ่มต้นใน image = `http://psd-bwc-web-backend.team3.svc:3000` (DL99) · ถ้าตั้งเอง ค่าที่มี path ⇒ container ไม่ start · master process ของ nginx รันเป็น root เหมือน image เดิม (worker process เป็น user `nginx`) |

ingress, โดเมน และ redirect URI ของ Entra ใช้ของเดิม

เอกสารส่ง DevOps มีเฉพาะสิ่งที่ต้องแก้ใน gitops: [gitops-change-request.md](gitops-change-request.md)

### 3.1 แยก worker ตาม role (DL98)

production รัน worker 2 Deployment (DL98 · แทน 3 Deployment ของ DL96): worker เดิมรัน `tracking,integration` และแยก `media` ออกเป็น `worker-media` เพื่อไม่ให้งาน export MP4 แย่ง CPU / network / disk กับ GpsPoll และ SessionSweep · ถ้าไม่ตั้ง `WORKER_ROLES` worker ตัวเดียวรันครบ 3 role (ใช้บน dev)

| Deployment | `WORKER_ROLES` | งานที่รันตอนนี้ | replicas | PVC | resources (requests → limits) |
|---|---|---|---|---|---|
| worker เดิม | `tracking,integration` | tracking: DeviceSync, GpsPoll, CameraStatusRefresh, SessionSweep, PartitionMaintenance, Retention · integration: consumer ของ queue `booking-inbox` (4 งานพร้อมกันต่อ pod), InboxRetry ทุก 5 นาที, consumer ของ queue `notification-push` (4 งานพร้อมกันต่อ pod · ส่ง push แอปมือถือ — P5), PushSweep ทุก 60 วินาที | **1** · งาน tracking ทุกตัวอยู่ใต้ Redis lock ⇒ pod ที่ 2 ไม่ได้ช่วยอะไร | ไม่ต้อง · mount secret `service_account.json` ของ Firebase ที่ `FCM_SERVICE_ACCOUNT_FILE` (เฉพาะ worker ที่มี role `integration`) | CPU 100m → 1 · memory 256Mi → 1Gi |
| `psd-bwc-web-backend-worker-media` | `media` | consumer ของ queue `evidence-export` (`EVIDENCE_EXPORT_CONCURRENCY` งานต่อ pod) และ `gps-export` (`GPS_EXPORT_CONCURRENCY` งานต่อ pod · เขียนไฟล์ Excel ลง `gps-exports/` บน PVC เดียวกัน — DL106), EvidenceCleanup และ GpsExportCleanup ทุก 60 วินาที | 1..N | PVC evidence ตัวเดียวกับ api + `emptyDir` ที่ `/tmp` (ffmpeg เขียนไฟล์ชั่วคราวก่อนคัดลอกเข้า PVC) | CPU 250m → 1 · memory 512Mi → 1Gi (DL39 · request ≥ 512Mi ตามหมายเหตุ memory ด้านล่าง) |

- worker เดิมคงชื่อเดิมไว้ (pipeline รู้จักชื่อนี้อยู่แล้ว)
- แยก `integration` ออกเป็น Deployment ของตัวเองภายหลังได้โดยไม่แก้ code: worker เดิมเปลี่ยนเป็น `tracking` แล้วเพิ่ม Deployment ที่ `WORKER_ROLES=integration`
- memory: worker แต่ละ role ใช้ RSS ราว 120 MB ตอนว่าง และสูงสุดราว 200–220 MB ตอน boot (วัดบน dev 2026-12-02) · tracking โตตามจำนวนกล้อง · media นับ ffmpeg ที่เป็น process ลูกด้วย
- memory ของ `worker-media` ตอน export GPS (DL106): เคสใหญ่สุด 30 กล้อง × 92 วัน (~15.9 ล้านแถว) ที่ `GPS_EXPORT_CONCURRENCY=1` ใช้ RSS สูงสุด 355 MB คงที่ตลอดการเขียน (วัดบนเครื่อง dev 2026-12-08 · รายละเอียดท้าย `docs/superpowers/plans/2026-12-03-gps-history-export.md`) · หลังเพิ่มระยะทางรวม + รายวันในไฟล์ (DL110, วัด 2026-12-09) เคสเดียวกันใช้ RSS สูงสุด 348 MB เมื่อจำกัด heap ใกล้เคียง pod (`--max-old-space-size=384`) และ 613 MB บน dev ที่ heap กว้าง ~4.3 GB (ส่วนเกินเป็นขยะที่ GC ยังไม่เก็บ) · เวลา ~3–4 นาทีบน dev ⇒ request 256Mi ต่ำกว่าที่ใช้จริง · **แนะนำ request memory อย่างน้อย 512Mi** (limit 1Gi เท่าเดิม) · ถ้า manifest ตั้ง 256Mi ไปแล้วให้แจ้ง DevOps ปรับ · **ยังไม่ได้วัด memory** เมื่อตั้ง `GPS_EXPORT_CONCURRENCY` มากกว่า 1, เมื่อมี `worker-media` มากกว่า 1 replica หรือเมื่องาน MP4 (ffmpeg) รันพร้อมกับ export GPS ใน pod เดียวกัน ⇒ ถ้าจะเพิ่มค่าเหล่านี้ให้วัดก่อน
- งานใน diagram ที่ยังไม่มีใน code (มาพร้อม P3b / P3c): AlertSweep, recording-index, matching, reconcile · StreamIdle / TalkIdle ไม่ได้ผูกกับ role ใด รันทุก 30 วินาทีในทุก process (api และ worker ทุกตัว) ซ้ำกันได้

**`WORKER_ROLES` ต้องต่างกันต่อ Deployment** ⇒ ห้ามใส่ในชุด env กลางที่ api และ worker ทุกตัวใช้ร่วม (ทุก worker จะได้ค่าเดียวกัน แล้ว role ที่เหลือไม่มีใครรัน) · ใส่เป็น `env` ใน manifest ของแต่ละ worker แทน (Kubernetes ให้ `env` ชนะ `envFrom` เมื่อชื่อซ้ำ) · ถ้า env ตั้งแยกต่อ Deployment ได้อยู่แล้ว ตั้งตรงนั้นได้เลย

ตัวอย่าง `worker-media` (Kubernetes ดิบ · ถ้า gitops ใช้ Helm / Kustomize ให้แปลงตามโครงเดิม · ค่าที่มี `#` ให้ copy จาก worker เดิม):

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: psd-bwc-web-backend-worker-media
  namespace: team3
  labels:
    app: psd-bwc-web-backend-worker-media
spec:
  replicas: 1
  selector:
    matchLabels:
      app: psd-bwc-web-backend-worker-media
  template:
    metadata:
      labels:
        app: psd-bwc-web-backend-worker-media
    spec:
      imagePullSecrets: []        # เหมือน worker เดิม
      containers:
        - name: worker-media
          image: harbor.testdays.me:8980/CHANGE_ME:CHANGE_ME   # image + tag เดียวกับ api เสมอ
          command: ["node", "dist/main.worker.js"]
          envFrom: []             # ConfigMap / Secret ชุดเดียวกับ api และ worker เดิม
          env:
            - name: WORKER_ROLES
              value: media
          resources:
            requests:
              cpu: 250m
              memory: 512Mi
            limits:
              cpu: "1"
              memory: 1Gi
          volumeMounts:
            - name: evidence
              mountPath: /app/storage   # = STORAGE_LOCAL_DIR
            - name: tmp
              mountPath: /tmp
      volumes:
        - name: evidence
          persistentVolumeClaim:
            claimName: CHANGE_ME     # PVC ตัวเดียวกับที่ api mount
        - name: tmp
          emptyDir:
            sizeLimit: 10Gi        # ≥ 2 เท่าของไฟล์ MP4 ที่ใหญ่ที่สุด ปรับตามจริง
```

worker เดิม: เพิ่ม `env` ใน manifest

```yaml
          env:
            - name: WORKER_ROLES
              value: tracking,integration
```

จุดที่พลาดง่าย
- **ทุก role ต้องมี Deployment เสมอ** ระบบไม่เตือนถ้าขาด: ขาด `tracking` = สถานะกล้อง / แผนที่ / session หยุด · ขาด `integration` = ใบงานค้าง `Pending` ใน inbox (ไม่หาย ทำต่อเมื่อ role กลับมา) · ขาด `media` = export ค้าง `Queued`
- **pod ที่รัน `media` ต้อง mount PVC ตัวเดียวกับ api** ไม่งั้นไฟล์ MP4 อยู่ในดิสก์ของ worker ที่ api มองไม่เห็น ⇒ ดาวน์โหลดได้ 404 `EXPORT_EXPIRED`
- **image tag**: pipeline ของ backend อัปเดต tag ใน gitops ให้ Deployment ที่มันรู้จักเท่านั้น ⇒ `worker-media` ต้องใช้ค่า tag เดียวกับ api (เช่นอ้าง values key เดียวกัน) ไม่งั้นค้าง image เก่า · image เก่ายัง boot ได้เมื่อ DB ใหม่กว่า (มีแค่ log เตือน) แต่คำสั่งที่อ่านตารางหรือคอลัมน์ที่ migration ใหม่ลบไปแล้วจะล้มเหลว (§7.1)
- **label / selector** ของ `worker-media` ต้องไม่ซ้ำกับ worker เดิม (copy มาแล้วลืมเปลี่ยน ⇒ สอง Deployment แย่ง pod กัน)
- **env** ทุก worker ใช้ชุดเดียวกับ api (worker ทุกตัวโหลด `AppModule` ทั้งก้อน) ต่างกันแค่ `WORKER_ROLES` · ชื่อ role ผิด ⇒ worker ไม่ boot (`WORKER_ROLES has unknown role(s)`)
- **apply ทั้งสองตัวใน commit เดียว**: ช่วงที่ไม่มี role `media` export ค้าง `Queued` · `worker-media` ส่งงาน `Queued` เข้า queue ใหม่เองตอนเริ่ม
- **PVC ReadWriteOnce** ใช้ร่วมกับ api ได้เพราะมี node เดียว (Part 9 R16)
- **`terminationGracePeriodSeconds` ของ worker ต้องไม่ต่ำกว่า 30** (ค่าเริ่มต้นของ Kubernetes): ตอนปิด worker รองานที่กำลังทำได้ไม่เกิน 10 วินาทีแล้วคืน lock · ถ้าถูก kill ก่อน lock ค้างจนหมดอายุ งาน GPS และสถานะกล้องหยุดได้ถึง 5 นาที
- worker ไม่เปิด port ⇒ ไม่มี HTTP probe · ถ้า migrate เป็น initContainer ของ api: worker อาจ restart สองสามรอบจนกว่า migrate เสร็จ (ตั้งใจ — `DB_MIGRATION_CHECK=enforce`)

## 4. env ของ api / worker (checklist)

ค่าตัวอย่างพร้อมคำอธิบายอยู่ที่ `server/.env.production.example` · รายการ "ลบ" มาจาก `.env.example` / `.env` ของระบบเดิม ⇒ เทียบกับ gitops จริงอีกครั้ง

### เปลี่ยนค่า

| env | ค่าใหม่ |
|---|---|
| `DATABASE_URL` | `postgres://<user>:<password>@<host>:5432/<ชื่อ DB ใหม่>` (DL97 · key ของ Redis ขึ้นต้น `lock:` / `cache:` / `bq-` + ชื่อ DB เอง) |
| `TRUST_PROXY` | `2` (ingress + nginx ของ web) |
| `COOKIE_SAMESITE` | `lax` |

### เพิ่มใหม่

| env | ค่า |
|---|---|
| `DSS_DRIVER` | `dss` — **ไม่ตั้ง = ทั้งระบบใช้กล้องจำลอง 100 ตัว** |
| `DSS_BASE_URL` | scheme + host (+ port) ของ `LOCATION_API_URL` / `DEVICE_LIST_API_URL` เดิม ไม่มี path · dev = `https://bwc-dss-dev.nwl-dev.com` |
| `BOOKING_INBOUND_AUTH` | `hmac` |
| `BOOKING_INBOUND_SECRETS` | สุ่ม ≥ 32 ตัวอักษร (`openssl rand -base64 48`) · ไม่ตั้ง = endpoint รับใบงานตอบ 401 ทุกคำขอ |
| `BOOKING_INBOUND_MAPPER` | `v1` |
| `WORKER_ROLES` | เฉพาะ worker และ**ต่างกันต่อ Deployment** (DL98 · §3.1): worker เดิม `tracking,integration` · `worker-media` `media` · ห้ามใส่ในชุด env กลาง · ไม่ตั้ง = รันครบ 3 role |
| ไม่บังคับ (Export Excel พิกัด GPS — DL106 · ตั้งที่ pod ที่รัน api / `worker-media`) | `GPS_EXPORT_CONCURRENCY` (default 1, ≤ 4), `GPS_EXPORT_TIMEOUT_MINUTES` (default 60, ≤ 1440), `GPS_EXPORT_MIN_FREE_MB` (default 2048 · พื้นที่ว่างของ PVC ต่ำกว่านี้งานไม่เริ่ม), `GPS_EXPORT_RATE_LIMIT_PER_HOUR` (default 10 ต่อผู้ใช้ · api), `GPS_DOWNLOAD_RATE_LIMIT_PER_MIN` (default 60 ต่อ IP · api) · ไฟล์อยู่ที่ `STORAGE_LOCAL_DIR/gps-exports` บน PVC เดียวกับ MP4 (ต้องมีที่ว่างสำหรับไฟล์ ≤ 3 ไฟล์ต่อผู้ใช้ · ขนาดเคสใหญ่สุดดูท้ายแผน `docs/superpowers/plans/2026-12-03-gps-history-export.md`) |
| ไม่บังคับ | `DSS_TIMEOUT_MS`, `LOG_LEVEL`, `SWAGGER_ENABLED`, `DB_MIGRATION_CHECK`, `DB_MIGRATE_LOCK_WAIT_SECONDS`, `BOOKING_INBOUND_ALLOWED_CIDRS`, `BOOKING_INBOUND_RATE_LIMIT_PER_MIN`, `SESSION_SWEEP_ENABLED`, `RETENTION_ENABLED` |

### คงไว้ชื่อเดิม (ตรวจค่า)

`NODE_ENV=production`, `PORT=3000`, `REDIS_URL`, `REDIS_CONNECT_TIMEOUT_MS`, `JWT_ACCESS_SECRET`, `ACCESS_TOKEN_TTL`, `REFRESH_TOKEN_TTL_HOURS`, `REFRESH_TOKEN_TTL_HOURS_DEVICE`, `COOKIE_SECURE=true`, `CORS_ORIGINS`, `AUTH_PASSWORD_LOGIN_ENABLED`, `AUTH_LOGIN_RATE_LIMIT_PER_MIN`, `AUTH_SSO_RATE_LIMIT_PER_MIN`, `AUTH_REFRESH_RATE_LIMIT_PER_MIN`, `AZURE_AD_TENANT_ID`, `AZURE_AD_CLIENT_ID`, `AZURE_AD_ALLOWED_EMAIL_DOMAINS`, `GRAPH_TENANT_ID`, `GRAPH_CLIENT_ID`, `GRAPH_CLIENT_SECRET`, `GRAPH_ALLOWED_DOMAINS`, `GRAPH_DOMAIN_FIELD`, `GRAPH_INCLUDE_ALL`, `DSS_API_KEY`, `GPS_POLL_ENABLED`, `GPS_POLL_CONCURRENCY`, `STORAGE_LOCAL_DIR`, `EVIDENCE_EXPORT_CONCURRENCY`, `EVIDENCE_EXPORT_TIMEOUT_MINUTES`, `EVIDENCE_EXPORT_RATE_LIMIT_PER_HOUR`, `EVIDENCE_DOWNLOAD_RATE_LIMIT_PER_MIN`, `FFMPEG_PATH` (ไม่ตั้ง = `ffmpeg` ใน PATH ของ image), `STREAM_URL_SECRET`, `STREAM_API_URL` (ไม่ตั้ง = `DSS_BASE_URL/api/v1/stream`), `STREAM_ALLOWED_HOSTS` (ไม่ตั้ง = host ของ `DSS_BASE_URL` / `STREAM_API_URL`)

ค่าที่ต้องดูเป็นพิเศษ (แอปมือถือ — P5):

| env | ค่า |
|---|---|
| `REFRESH_TOKEN_TTL_HOURS_DEVICE` | อายุ refresh token ของแอปมือถือ (ชั่วโมง · sliding) · ไม่ตั้ง / ค่าว่าง = `720` (30 วัน) · ระบบเดิมอาจตั้งว่างไว้ ⇒ ได้ 30 วันโดยไม่ต้องแก้ · เว็บยังใช้ `REFRESH_TOKEN_TTL_HOURS` |
| `PUSH_PROVIDER_DRIVER` | `fcm` (ระบบเดิมอาจเป็น `mock` ⇒ เปลี่ยน) · ไม่ตั้ง = `mock` ไม่ส่ง push จริง (`prod:check` เตือน) |
| `FCM_SERVICE_ACCOUNT_FILE` | path ของ `service_account.json` ของ Firebase project ของแอป (มีอยู่แล้วบน prod) · ต้องมีใน pod ของ worker ที่รัน role `integration` (worker เดิม) · api / `worker-media` ไม่อ่านไฟล์นี้ · แทนได้ด้วย `FCM_SERVICE_ACCOUNT_JSON` หรือ `FCM_PROJECT_ID` + `FCM_CLIENT_EMAIL` + `FCM_PRIVATE_KEY` · อ่าน credential ไม่ได้ ⇒ `prod:check` fail และ push เป็น Pending แล้ว Failed (worker log บอกสาเหตุ) |
| `FCM_TIMEOUT_MS` | ไม่บังคับ (ค่าเริ่มต้น 10000) |

### ลบ (ระบบนี้ไม่อ่านแล้ว)

- BRMS: `BRMS_*` ทั้งหมด (DL30)
- driver / URL เดิมของ DSS: `LOCATION_PROVIDER_DRIVER`, `LOCATION_API_URL`, `DEVICE_INVENTORY_DRIVER`, `DEVICE_LIST_API_URL`, `DEVICE_LIST_TIMEOUT_MS`, `LOGIN_API_URL`, `USER_DSS`, `PWD_DSS`, `MOCK_API_BASE`
- stream / playback / talk เดิม: `STREAM_PROVIDER_DRIVER`, `STREAM_API_METHOD`, `STREAM_API_SESSION_PATH`, `STREAM_API_STOP_URL`, `STREAM_API_TIMEOUT_MS`, `STREAM_API_TOKEN`, `STREAM_API_URL_PATH`, `STREAM_DEFAULT_CHANNEL`, `STREAM_MOCK_URL`, `STREAM_RATE_LIMIT_PER_MIN`, `PLAYBACK_*`, `RECORDING_SEARCH_API_URL`, `TALK_PROVIDER_DRIVER`, `TALK_API_URL`
- ไม่มี road matching / MinIO / webhook เดิม: `OSRM_*`, `ROAD_MATCH_DRIVER`, `MINIO_*`, `INTEGRATION_WEBHOOK_SECRET`, `INTEGRATION_WEBHOOK_TOKEN`, `WEBHOOK_RATE_LIMIT_PER_MIN`, `UPLOAD_RATE_LIMIT_PER_HOUR`, `MAX_IMAGE_UPLOAD_MB`
- อื่น ๆ: `STORAGE_DRIVER` (มีแต่ local disk · ไม่อ่านแล้ว), `GPS_POLL_MAX_DEVICES`, `GPS_POLL_TIMEOUT_MS`, `EVIDENCE_EXPORT_WORKER_ENABLED`, `QUEUE_PREFIX`, `LOCK_PREFIX` (ระบบนี้ตั้ง prefix จากชื่อ DB เอง), `SEED_ADMIN_PASSWORD`, `SEED_DEMO_PASSWORD`, `DATABASE_URL_TEST`

ตรวจชุดค่าก่อน apply ได้บนเครื่อง dev: ใส่ค่าลง shell (ไม่ใช่ไฟล์ที่ commit) แล้วรัน `npm run prod:check` ใน `server/` · ตัวแปรใดยังมีคำว่า `CHANGE_ME` จากไฟล์ตัวอย่าง ผลเป็น `fail` ทุกตัว · api ที่รันด้วย `NODE_ENV=production` ไม่ยอม boot เมื่อ `JWT_ACCESS_SECRET` หรือ `STREAM_URL_SECRET` ยังเป็นค่าตัวอย่าง เพราะคนที่เห็นไฟล์ตัวอย่างจะสร้าง token เข้าระบบเป็นใครก็ได้

## 5. ลำดับ deploy

1. รัน pipeline ของ **backend ก่อน** แล้วรอ image ขึ้น Harbor และ gitops อัปเดต tag · pipeline ทั้งสองตั้ง `trigger: none` จึงไม่รันเองตอน push ต้องกด Run บน branch `develop`
2. apply การแก้ gitops ตาม §3–§4 และคืน replicas ของ api / worker → migrate รัน → api + worker ขึ้น · ห้ามคืน replicas ก่อน tag อัปเดต: image เดิมมี `migrate.entry.js` ของระบบเดิม จะสร้างตารางของระบบเดิมลง DB ใหม่
3. ตรวจ `GET /api/health`, `/api/health/db`, `/api/health/redis` (503 = ส่วนนั้นยังต่อไม่ได้)
4. สร้าง `SUPER_ADMIN` คนแรก (§6: ตั้ง env `INITIAL_ADMIN_*` ไว้ก่อนขั้น 2 ก็ได้ api จะสร้างให้ตอน start)
5. รัน pipeline ของ **frontend** (API ก่อน web เสมอ · web ที่ขึ้นก่อน API รุ่นใหม่เปิดคู่มือกล้องไม่ได้ ตอบ 500 จนกว่า API จะขึ้น ส่วนหน้าอื่นใช้ได้ปกติ)
6. smoke test: เข้าสู่ระบบ → แผนที่ติดตามเห็นกล้องจริง (ไม่ใช่ `SIM-*`) → ดูสด → วิดีโอย้อนหลัง → ดาวน์โหลด MP4 → เพิ่มผู้ใช้จากหน้า ผู้ใช้ระบบ / ผู้ใช้จาก Entra → เปิดเมนู คู่มือกล้อง แล้วออกจากระบบและเปิด `https://<host>/nwl-mpt230/` ตรงๆ ต้องถูกพาไปหน้าเข้าสู่ระบบ ส่วนไฟล์ภาพ `https://<host>/nwl-mpt230/stills/hero.webp` ต้องได้ 401

ผู้ใช้ที่เปิดเว็บค้างไว้ขณะ deploy frontend: หน้าที่เคยเปิดแล้วยังเป็นเวอร์ชันเดิมจนกว่าจะโหลดใหม่ ส่วนเมนูที่ยังไม่เคยเปิดจะพาไปเวอร์ชันใหม่ให้เอง (DL134) · แท็บที่เปิดจาก image ก่อน DL134 ยังไม่มีส่วนนี้ จะเห็นพื้นที่ว่างหลังกดเมนู ให้กดรีเฟรชหนึ่งครั้ง · ถ้ารอบ deploy นั้นอัปเดต library `hls.js` หรือ `@azure/msal-browser` ด้วย แท็บที่ค้างอยู่จะเปิดภาพสดแล้วค้างที่ข้อความรอภาพ หรือกดเข้าสู่ระบบด้วย Microsoft แล้วขึ้น "เชื่อมต่อระบบไม่ได้" โดยไม่โหลดใหม่ให้เอง ให้กดรีเฟรชหนึ่งครั้งเช่นกัน

### 5.1 อัปเดตหน้าคู่มือกล้อง MPT230 (DL135)

หน้าคู่มือเป็นเว็บ static ที่ build เสร็จแล้ว แยกจาก React app ของระบบ · ไฟล์อยู่ที่ `client/public/nwl-mpt230/` ใน repo นี้ และไปกับ `client/` ตอนแทนเนื้อหา repo บน Azure เหมือนไฟล์อื่น

1. build โปรเจกต์คู่มือ แล้วตรวจว่า `dist/index.html` เป็นเวอร์ชันที่ต้องการ
2. ลบโฟลเดอร์ `client/public/nwl-mpt230/` ทั้งโฟลเดอร์ แล้วคัดลอกทุกไฟล์ใน `dist` มาแทน **ยกเว้น `web.config`** (ใช้กับ IIS เท่านั้น) · ต้องแทนทั้งโฟลเดอร์ เพราะชื่อไฟล์ใน `assets/` เปลี่ยนทุกครั้งที่ build และไฟล์เก่าจะค้าง

```powershell
Remove-Item -Recurse -Force client\public\nwl-mpt230
```

```powershell
robocopy C:\Git\awesome-frontend\mpt-230-nwl\dist client\public\nwl-mpt230 /E /XF web.config
```

3. เปิด `http://localhost:5173/camera-guide` ดูว่าขึ้นครบ รันสคริปต์ตรวจสิทธิ์ตาม [local-dev.md](local-dev.md) หัวข้อ ทดสอบ คู่มือกล้อง แล้ว deploy frontend ตามปกติ · ไม่ต้องแก้โค้ด ไม่ต้อง deploy API · `robocopy` จบด้วย exit code 1 เมื่อคัดลอกสำเร็จ (8 ขึ้นไป = ผิดพลาด)
4. ผู้ใช้เห็นเวอร์ชันใหม่เมื่อเปิดคู่มือครั้งถัดไป: ไฟล์ใต้ `/nwl-mpt230/` ใช้ `Cache-Control: private, no-cache` เบราว์เซอร์จึงถามเวอร์ชันล่าสุดทุกครั้ง

ก่อน deploy ตรวจว่าชุดใน repo เป็นรุ่นล่าสุดด้วยคำสั่งนี้ ผลต้องมีแค่ `web.config` ถ้ามีไฟล์อื่น แปลว่าคู่มือถูก build ใหม่หลังคัดลอก ให้ทำขั้น 2 อีกครั้ง

```powershell
git -c core.safecrlf=false diff --no-index --stat C:\Git\awesome-frontend\mpt-230-nwl\dist client\public\nwl-mpt230
```

ห้ามแก้ไฟล์ในโฟลเดอร์นี้ด้วยมือ และห้ามเปลี่ยนชื่อโฟลเดอร์: path `/nwl-mpt230/` ผูกกับ `client/nginx.conf`, `Path` ของ cookie ใน API และแอปมือถือ

## 6. สร้าง SUPER_ADMIN คนแรก

DB ใหม่ไม่มีผู้ใช้เลย และ `db:seed` ใช้บน production ไม่ได้ ⇒ เลือกทางใดทางหนึ่ง

### 6.1 ผ่าน env (ไม่ต้องใช้ kubectl · DL100)

1. ตั้ง env ของ api: `INITIAL_ADMIN_USERNAME`, `INITIAL_ADMIN_FIRST_NAME`, `INITIAL_ADMIN_PASSWORD` (ไม่บังคับ: `INITIAL_ADMIN_LAST_NAME`, `INITIAL_ADMIN_EMAIL`) · ใส่ใน Secret ไม่ใช่ ConfigMap
2. api start ⇒ ถ้ายังไม่มี `SUPER_ADMIN` จะสร้างให้ · log `Created SUPER_ADMIN '<username>' (user id …) from INITIAL_ADMIN_PASSWORD. Remove INITIAL_ADMIN_PASSWORD from the environment now`
3. เข้าสู่ระบบให้ได้ แล้ว **ลบ `INITIAL_ADMIN_PASSWORD` ออกจาก env ทันที** (ชื่อผู้ใช้ค้างไว้ได้ ไม่มีผล)

- กติกาเดียวกับคำสั่งด้านล่าง: สร้างเฉพาะเมื่อยังไม่มี `SUPER_ADMIN` · ชื่อผู้ใช้ / อีเมลซ้ำ หรือมี `SUPER_ADMIN` แล้ว ⇒ ไม่สร้าง แค่ log warn แล้ว start ต่อ
- ค่าผิด (ชื่อผู้ใช้ผิดรูปแบบ, ไม่มีชื่อจริง, รหัสผ่านไม่ถึง 10 ตัว) ⇒ api ไม่ start และ log บอกว่า env ตัวไหนผิด
- api หลาย pod start พร้อมกันได้ (advisory lock) · worker ไม่ทำขั้นนี้ · api ลบ `INITIAL_ADMIN_PASSWORD` ออกจาก `process.env` หลังอ่าน
- ค้างไว้ = รหัสผ่านอยู่ใน env ให้คนที่อ่าน Secret ได้เห็น · `prod:check` เตือน · ถ้าวันหนึ่งไม่มี `SUPER_ADMIN` เหลือ api จะสร้างบัญชีนี้กลับมาด้วยรหัสผ่านเดิม
- ยังไม่มีหน้าเปลี่ยนรหัสผ่านของตัวเองบนเว็บ · รหัสผ่านนี้จึงใช้ต่อไปจนกว่าจะเปลี่ยนผ่าน `POST /api/auth/change-password`

### 6.2 ผ่านคำสั่งใน pod

ใช้คำสั่งใน image `node dist/db/create-admin.entry.js`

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

1. gitops: เปลี่ยน image tag ของ `web` / `api` / worker กลับเป็น tag เดิมใน Harbor · env กลับเป็นชุดเดิม (`DATABASE_URL` = DB เดิม) · ลบ Deployment `worker-media` ที่เพิ่มใหม่
2. ถ้าต้อง build ระบบเดิมใหม่: checkout tag `pre-psd-bodycam` ใน repo บน Azure
3. DB เดิมยังอยู่ครบ ไม่ต้อง restore · DB ใหม่ไม่ต้องลบ (ระบบเดิมไม่แตะ)

### 7.1 ถอย image ของระบบนี้เอง (DB ใหม่ตัวเดิม)

1. ดูเลข migration ล่าสุดใน DB (`drizzle.__drizzle_migrations`) เทียบกับไฟล์ใน `server/drizzle/` ของ image ที่จะถอยไป
2. **ห้ามถอยไป image ที่เก่ากว่า `0030_drop_depots`** หลัง migration นี้ลงแล้ว: โค้ดเก่ายังอ่านตาราง `Depots` และคอลัมน์ `DeviceState.IsAtDepot` ⇒ แผนที่และ session กล้องหยุดทำงาน แม้ api / worker boot ผ่าน
3. ถอยข้าม migration ที่เพิ่มอย่างเดียว (ตาราง คอลัมน์ index ใหม่) ทำได้ · log ตอน boot เตือนว่า DB ใหม่กว่า image เป็นเรื่องปกติในกรณีนี้
4. ถอย api กับ worker ทุกตัวพร้อมกันให้ใช้ tag เดียวกัน

## 8. ยังค้าง

- drop DB ของระบบเดิมเมื่อมั่นใจว่าไม่ rollback แล้ว (ย้าย `REQUEST_LOG_DATABASE_URL` ของ DSS middleware ก่อน — §2 ข้อ 3)
- tile ของแผนที่: production ใช้ tile สาธารณะของ OpenStreetMap ไปก่อน (DL102 · ผู้ใช้ประมาณ 500 คน · ไม่ต้องมี `client/.env.production`) · ถ้า OSM บล็อก (หน้าแผนที่ขึ้น "โหลดแผนที่พื้นหลังไม่ได้") หรือผู้ใช้เพิ่มมาก ส่ง [tile-server-request.md](tile-server-request.md) ให้ DevOps · เมื่อ DevOps ตรวจผ่าน ให้สร้าง `client/.env.production` จาก `client/.env.production.example` โดยตั้ง `VITE_MAP_TILE_URL=/tile/{z}/{x}/{y}.png` (path แบบ relative ใช้ได้ทั้ง dev และ uat) commit แล้ว build frontend ใหม่
- Entra SSO: app registration ต้องมี Redirect URI แบบ SPA ของโดเมนจริง (มีอยู่แล้วจากระบบเดิม)
- แอปมือถือ (P5): login ด้วย Microsoft ใช้ app registration ตัวเดียวกับเว็บ ⇒ เพิ่ม platform Android (package name + signature hash ของ keystore release) และ iOS (bundle ID) ที่ Authentication ของ registration นั้น (รายละเอียด [docs/mobile/mobile-api.md](../mobile/mobile-api.md) ข้อ 2.4) · ยังไม่เพิ่ม = หัวหน้าทีม login ได้เฉพาะรหัสผ่าน
- บัญชีหัวหน้าทีม: ผู้ดูแลต้องใส่ "รหัสพนักงาน" (= รหัสหัวหน้าทีมที่ Booking ส่งมา) ให้แต่ละบัญชีที่หน้า ผู้ใช้ระบบ ไม่งั้นใบงานไม่มาถึงแอป
