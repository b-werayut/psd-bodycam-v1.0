# Part 2 — Proposed System Architecture

---

## 2.1 Architecture Style: Modular Monolith

| เกณฑ์ | Modular Monolith (เลือก) | Microservices |
|---|---|---|
| ขนาดทีม / ระบบ | เหมาะกับทีมเล็ก กล้องประมาณ 100 ตัว · ผู้ใช้พร้อมกัน 100 คน (DL56) | overhead สูงเกินขนาดงาน |
| Reuse จาก reference | port โค้ด NestJS เดิมได้ตรง (`server/src/common/*`, auth, tracking, streaming) | ต้องแตกโค้ดเดิมใหม่ทั้งหมด |
| Transaction ข้าม domain | session + work order + events อยู่ใน transaction เดียวได้ | ต้องใช้ saga/distributed tx |
| Failure isolation | ได้จาก **process role + queue แยก + circuit breaker** (ดู 2.6) | ได้โดยธรรมชาติ |
| การ scale | แยก worker role เป็น pod ได้ด้วย env โดยไม่แก้โค้ด | scale รายบริการ |

**ข้อสรุป**: Modular Monolith บน NestJS · 1 codebase · หลาย process role · boundary ชัดเจนระดับ module (ห้าม import ข้าม boundary ที่กำหนด) · แตกเป็น service ได้ภายหลังถ้าจำเป็น (Booking Integration เป็นตัวแรกที่แตกได้ เพราะคุยกับส่วนอื่นผ่าน table + queue อยู่แล้ว)

---

## 2.2 System Context

```mermaid
flowchart TB
  subgraph Users["ผู้ใช้"]
    OPS["Admin / Company admin / Operator / Viewer<br/>Web browser"]
    LEAD["หัวหน้าทีม · TEAM_LEADER<br/>Mobile app ของระบบนี้"]
    TL["หัวหน้าทีม<br/>Smart Booking app"]
  end
  subgraph Sys["PSD Body worn camera (ระบบใหม่)"]
    CORE["PSD Body worn camera<br/>NestJS API + Workers"]
    DISK[("Local disk (PVC)<br/>MP4 export ชั่วคราว 24 ชม.")]
  end
  subgraph Ext["ระบบภายนอก"]
    BOOK["Smart Booking<br/>ต้นทางใบงาน"]
    DSSMW["DSS middleware<br/>psd-bwc-dss-services · FastAPI"]
    DSSSRV["Dahua DSS Platform<br/>วิดีโอหลักฐาน 3 เดือน"]
    ENTRA["Microsoft Entra ID<br/>SSO"]
    FCM["Firebase Cloud Messaging"]
  end
  CAM["Bodycam devices"]
  OPS -- "HTTPS REST + Socket.IO" --> CORE
  LEAD -- "HTTPS REST + push<br/>live กล้องตัวเอง · ใบงานของทีม" --> CORE
  TL -- "check-in / check-out" --> BOOK
  BOOK -- "POST ใบงาน · HMAC / api-key" --> CORE
  CORE -. "read API optional<br/>refresh / reconcile" .-> BOOK
  CORE -- "devices, location, stream, playback, talk" --> DSSMW
  DSSMW -- "DSS API · HLS · RTSP talk" --> DSSSRV
  CORE -- "OIDC id_token verify" --> ENTRA
  CORE -- "push" --> FCM
  CORE -- "เขียน / อ่านไฟล์ export" --> DISK
  CAM -- "4G" --> DSSSRV
```

ขอบเขต: ระบบใหม่ **ไม่คุยกับกล้องโดยตรง** (เหมือน reference) และ **ไม่สร้างใบงานเอง** — ใบงานทุกใบมาจาก Booking (DL33)

- **Smart Booking เรียกเข้าระบบเรา (DL46)**: POST ใบงานที่ `POST /api/integration/booking/jobs` เมื่อสร้างใบงาน **[Confirmed]** และ (คาดว่า) ทุกครั้งที่ใบงานเปลี่ยน **[Assumption]** · ระบบเราเรียก read API ของ Booking เฉพาะเมื่อมี (optional) · ไม่ส่งข้อมูลกลับ — Booking app ลิงก์มาดูหลักฐานผ่าน deep link (Part 7 §7.9)
- **หัวหน้าทีมใช้ 2 แอป (DL47)**: check-in / check-out ใน Smart Booking app · live กล้องตัวเอง + รายละเอียดใบงานใน mobile app ของระบบนี้
- **DSS มี 2 ชั้น [Confirmed — reference `docs/LIVE-STREAMING-CONTRACT.md`]**: ระบบเราเรียก DSS middleware (`psd-bwc-dss-services`, FastAPI) เท่านั้น แล้ว middleware เรียก Dahua DSS Platform (VMS กล้องของ Dahua) อีกชั้น · token / URL / session ของ DSS Platform ไม่ออกจาก middleware · HLS URL ที่ได้ชี้กลับ `/proxy` ของ middleware · talk เป็น RTSP ระหว่าง middleware กับ DSS Platform · กล้องลงทะเบียนกับ DSS Platform ผ่าน 4G · ทั้ง DSS middleware และ Dahua DSS Platform ติดตั้งใน **PSD on-premise** (DL40)
- วิดีโอหลักฐานต้นฉบับอยู่บน Dahua DSS Platform (retention 3 เดือน ฝั่ง infra) · ระบบเราเก็บเฉพาะไฟล์ MP4 ที่ export ชั่วคราวบน Local disk (PVC) — ไม่มี MinIO / object storage (DL34)

---

## 2.3 Container & Deployment

```mermaid
flowchart LR
  BOOK["Smart Booking"]
  subgraph Edge["Ingress / LB"]
    ING["TLS termination<br/>ทุก path → web"]
  end
  subgraph App["Kubernetes namespace team3"]
    SPA["web: nginx<br/>React SPA static<br/>proxy /api/ · /api/talk/ws · /socket.io/"]
    API1["api pod x N<br/>REST · Socket.IO · talk WS<br/>รับ POST ใบงานจาก Smart Booking"]
    WT["worker-tracking x 1<br/>GpsPoll · SessionSweep"]
    WI["worker-integration x 1..N<br/>inbox + upsert WO · matching · push<br/>full reconcile ถ้ามี read API"]
    WM["worker-media x 1..N<br/>evidence export ffmpeg · recording index"]
  end
  subgraph Data["Data"]
    PG[("PostgreSQL 16<br/>+ btree_gist")]
    RD[("Redis 7<br/>adapter · locks · BullMQ · breaker<br/>cache สถานะกล้อง")]
    FS[("Local disk (PVC)<br/>MP4 export ชั่วคราว")]
  end
  BOOK -- "POST /api/integration/booking/jobs" --> ING
  ING --> SPA
  SPA -- "BACKEND_URL" --> API1
  API1 --> PG
  API1 <--> RD
  WT --> PG
  WT <--> RD
  WI --> PG
  WI <--> RD
  WM --> PG
  WM <--> RD
  WM -- "เขียนไฟล์" --> FS
  API1 -- "stream ดาวน์โหลด" --> FS
```

- **Process roles** จาก codebase เดียว: `main.api.ts` และ `main.worker.ts` + env `WORKER_ROLES` (`tracking`, `integration`, `media` — ใส่หลายค่าคั่นด้วย comma ได้) · dev รัน worker ตัวเดียว (ไม่ตั้ง = ครบ 3 role) · production แยก 2 Deployment (DL98): worker เดิม `tracking,integration` + `worker-media` `media` (`docs/runbooks/deploy-azure.md` §3.1) · `WORKER_ROLES` ตั้งต่อ Deployment ไม่อยู่ในชุด env กลาง
- `worker-tracking` ต้องมี **1 instance ที่ active** (Redis lock กันซ้ำอยู่แล้ว แต่ไม่ได้ประโยชน์จากการ scale)
- `worker-integration` / `worker-media` scale แนวนอนได้ (BullMQ consumers)
- Redis ต้องมี persistence (AOF) และใช้ร่วมระหว่าง API กับ worker (key prefix ต่อ environment — port `lock-key.ts` ของ reference: `lock:{database}` / `cache:{database}` จากชื่อ database ใน `DATABASE_URL`)
  - บทบาท: Socket.IO adapter (`api`) / emitter (worker) · lock · rate limit · BullMQ · circuit breaker · ผล `Idempotency-Key` 24 ชม. · **cache สถานะกล้องบนหน้าจอ** (DL45)
  - ไม่ใช้ Redis เป็น cache ข้อมูลทั่วไป — ข้อมูลจากระบบภายนอกเก็บเป็น projection ใน PostgreSQL (`BookingJobs`, `RecordingSegments`, `DeviceState`) · cache ที่เหลือเป็น in-memory ต่อ process (data scope 60s, token read API ของ Booking ถ้ามี) · ไม่มี token DSS ให้ cache — ทุกคำขอไป DSS middleware เซ็น JWT ใหม่ (§2.8)
- `worker-media` image ต้องมี ffmpeg · migrate เป็น job แยกก่อน rollout
- **กันงานแปลงไฟล์แย่งเครื่อง (DL39)** — สำคัญเป็นพิเศษเพราะ `api` กับ worker อยู่บน PSD Server เครื่องเดียวกัน (DL44): การแยก process ยังกัน event loop, crash และ deploy ไม่ให้ลากกัน แต่ CPU / RAM / network / disk ยังใช้ร่วมกัน จึงต้องคุมเพิ่ม
  - Kubernetes `resources` แยกต่อ container: `worker-media` ตั้ง `limits` (เริ่มที่ CPU 1 core / memory 1 GiB แล้วปรับตามโหลดจริง) · `api` ตั้ง `requests` กัน CPU / memory ไว้ให้เสมอ
  - จำกัดงานแปลงพร้อมกันของ queue `evidence-export` ด้วย env `EVIDENCE_EXPORT_CONCURRENCY` (port จาก reference: default 1, สูงสุด 8) · งานที่เกินรอคิว · timeout ต่องาน `EVIDENCE_EXPORT_TIMEOUT_MINUTES` (default 180)
  - **worker `media` ทำงานแล้ว (DL88)**: ขอ playback URL ครั้งเดียวต่องาน → ดึง playlist + segment เอง แล้ว pipe segment เข้า stdin ของ ffmpeg (ไม่มีไฟล์ segment · ทุก URL รวมทุก redirect ผ่าน allowlist ของ stream host) → ffmpeg เขียนผลลงโฟลเดอร์ชั่วคราว → SHA-256 → คัดลอกเป็น `.part` แล้ว `rename` แบบ atomic ใต้ `STORAGE_LOCAL_DIR/evidence` (ชื่อไฟล์บนดิสก์มี id ของ export ต่อท้ายเสมอ กันสองงานเขียนทับกัน) → Ready (หมดอายุ 24 ชม.) · ffmpeg หาจาก `FFMPEG_PATH` ถ้าไม่ตั้งใช้จาก PATH
  - **worker `media` ทำ export GPS เป็น Excel ด้วย (DL106)**: queue `gps-export` (job id `gps-export-{Id}` · concurrency `GPS_EXPORT_CONCURRENCY` default 1, ≤ 4 · timeout `GPS_EXPORT_TIMEOUT_MINUTES` default 60, ≤ 1440) อยู่ใน `GpsExportWorkerModule` และใช้ PVC / cleanup / ticket ร่วมกับ MP4 ผ่านโค้ดกลางใน `modules/evidence-export/` (`export-download`, `export-job-*`) · ขั้นตอน: claim Queued → Processing · ตรวจพื้นที่ว่างของ PVC ≥ `GPS_EXPORT_MIN_FREE_MB` (default 2048) ไม่งั้น Failed · นับจุดเพื่อคำนวณ `Progress` · อ่าน `GpsLocations` (`IsValidFix = true`) ทีละกล้อง แบบ keyset ครั้งละ 10,000 แถวตาม PK `(DeviceId, RecordedAt)` (ไม่ใช้ OFFSET ไม่โหลดทั้งกล้องเข้า memory) · เขียน xlsx แบบ stream (`exceljs` pin 4.4.0 exact · ส่วนที่ใช้ internals ของ exceljs แยกอยู่ใน adapter เดียว `exceljs-stream-internals.ts` เพื่อให้ tab "สรุป" และ "ระยะทางรายวัน" (DL110) เป็น 2 tab แรกและ writer รอ backpressure ได้ · มี test ล็อกลำดับ tab กับ memory กัน upgrade พัง · ระยะทางรายวันคำนวณระหว่างเขียนด้วย `measureRoute` ของ `route-builder` ทีละวัน (เก็บจุดของวันเดียวใน memory) ด้วยกฎจาก settings เดียวกับหน้าแผนที่) เป็น `.part` ใต้ `STORAGE_LOCAL_DIR/gps-exports` → SHA-256 → `rename` แบบ atomic → Ready หมดอายุ 24 ชม. · ไฟล์ Ready ต่อผู้ใช้เก็บ 3 ไฟล์ล่าสุด · งานใหม่ทำงานบน worker `media` ไม่แย่งรอบ GpsPoll ของ worker `tracking` · ปิดแบบสุภาพ ⇒ Failed "ระบบปิดตัวระหว่างสร้างไฟล์ ให้สั่งใหม่" และ worker `media` ที่ถูก claim ระหว่างปิดระบบ (ทั้ง MP4 และ GPS) ตั้ง Failed ทันทีแทนรอ timeout
  - ffmpeg ใช้ `-c:v copy -c:a aac` (วิดีโอ copy ไม่ encode ใหม่ · เสียงแปลงเป็น AAC) จึงกิน CPU น้อย — ภาระหลักคือ network (ดึง segment จาก DSS) กับ disk (เขียน MP4) · คิวยาวให้เพิ่ม pod `worker-media` (× 1..N) แทนการเพิ่ม concurrency ในเครื่องเดียว
- **ไฟล์ export (DL34)**: Local disk (PVC, `STORAGE_DRIVER=local`) mount ทั้ง `api` และ `worker-media` — `worker-media` เขียนไฟล์ MP4, `api` stream ให้ดาวน์โหลดผ่าน download ticket · ลบไฟล์หลัง 24 ชม. (`EvidenceCleanup`) แต่เก็บแถว `EvidenceExports` 12 เดือน (ไฟล์ Excel ของ GPS export อยู่ PVC เดียวกันที่ `gps-exports/` · แถว `GpsExports` เก็บ 12 เดือน — DL106) · ไม่มี MinIO / object storage · ตอนนี้มี node เดียว (PSD Server) ใช้ PVC แบบ ReadWriteOnce ได้ · ถ้าเพิ่ม node ภายหลังต้องเป็น ReadWriteMany (Part 9 R16)
- **เส้นทาง HTTP เหมือนระบบเดิม** (`psd-bwc-frontend` ที่ระบบนี้มาแทน — DL60): ingress ส่งทุก path ไปที่ container `web` แล้ว nginx ของ `web` proxy `/api/`, `/api/talk/ws` (WebSocket ดิบของ talk) และ `/socket.io/` ต่อไปที่ API ผ่าน env `BACKEND_URL` (`scheme://host:port` ไม่มี path) — ดู `client/nginx.conf` · หน้าเว็บกับ API จึงเป็น same-origin (`VITE_API_BASE=/api`) ไม่ต้องตั้ง CORS / `COOKIE_SAMESITE` ข้ามโดเมน
  - คู่มือกล้อง `/nwl-mpt230/` (DL135) เป็นไฟล์ static ใน image ของ `web` แต่ไม่เปิดสาธารณะ: nginx ใช้ `auth_request` ถาม `GET /api/camera-guide/access` ก่อนส่งทุกไฟล์ · API ล่มหรือเป็นเวอร์ชันเก่าที่ไม่มี endpoint นี้ ⇒ คู่มือตอบ 500 แต่หน้าอื่นไม่กระทบ
  - `BACKEND_URL` มีค่าเริ่มต้นใน image = `http://psd-bwc-web-backend.team3.svc:3000` (DL99) · ค่าที่มี path หรือไม่ขึ้นต้นด้วย http(s):// ทำให้ container `web` ไม่ยอม start (`client/docker-entrypoint.d/15-require-backend-url.sh`)
  - API อยู่หลัง proxy 2 ชั้น (ingress + nginx ของ `web`) ⇒ ตั้ง `TRUST_PROXY=2` หรือช่วง IP ของ pod / ingress — ค่าเริ่มต้น `loopback` ใช้ไม่ได้บน Kubernetes (`req.ip` จะเป็น IP ของ nginx ทุกคำขอ)
  - ลำดับปล่อยเวอร์ชัน: API ก่อน `web` เสมอ
  - POST จาก Smart Booking (`/api/integration/booking/*`) ใช้เส้นทางเดียวกันนี้ (ingress → nginx `web` → api — DL29) · ไม่มีอะไรใหม่ใน K8s (DL46)
- **Namespace = `team3` เดิม (DL41) · deploy ทับระบบเดิม ไม่รันคู่ (DL60)** — `team3` เป็น namespace ของทีม ไม่ใช่ชื่อระบบ · ระบบเดิมที่รันอยู่ (`psd-bwc-frontend`, `psd-bwc-web-backend` — โค้ดชุดเดียวกับ reference) ไม่มีผู้ใช้จริง ระบบนี้จึงมาแทนที่
  - **ช่วง dev พัฒนาบนเครื่อง local (DL63)**: PostgreSQL + Redis บนเครื่อง, DSS middleware ผ่าน VPN · ผู้ใช้สั่ง deploy ทับระบบเดิมครั้งแรก 2026-12-02 (DL93) · ขั้นตอน + checklist env อยู่ที่ `docs/runbooks/deploy-azure.md`
  - ปิดระบบเดิมได้ทันที (scale web / api / worker เดิมเป็น 0 ใน gitops) — ไม่ poll DSS ซ้ำ (Part 9 R12)
  - ใช้ repo, Azure pipeline (`nodejs-full-nwl` / `web-full-nwl`), Harbor และ `gitops-dev-nwl` / `gitops-uat-nwl` ชุดเดิม: `server/` แทนเนื้อหา `psd-bwc-web-backend` และ `client/` แทน `psd-bwc-frontend` ทั้งก้อน (HEAD เดิมติด tag `pre-psd-bodycam` ไว้ rollback) · โค้ดหลักอยู่ที่ `psd-bodycam-v1.0` — ตอน deploy แทนเนื้อหา repo บน Azure (branch `develop`) ด้วยไฟล์ที่ git ติดตามของ `server/` / `client/` โดยคง `azure-pipelines.yml`, `sonar-project.properties` (และ `.dockerignore` ของ backend) ของ repo บน Azure ไว้ · image ของ backend มาจาก `server/Dockerfile` · pipeline รัน `npm run coverage` (backend: `scripts/ci-coverage.ts` เปิด postgres + redis เป็น container ชั่วคราว)
  - Deployment / Service / container / volume ชื่อเดิม (DL99): `psd-bwc-web-backend` = `api`, `psd-bwc-frontend` = `web`, worker ใช้ชื่อเดิมใน gitops · ชื่อใหม่มีเฉพาะ `psd-bwc-web-backend-worker-media` ⇒ ingress, โดเมน และ redirect URI ของ Entra เหมือนเดิม
  - `BACKEND_URL` ของ `web` = `http://psd-bwc-web-backend.team3.svc:3000` เป็นค่าเริ่มต้นใน image แล้ว ไม่ต้องตั้งใน gitops (DL99)
  - env ใน gitops เป็นชุดใหม่ทั้งหมด: ตัดของระบบเดิม (`BRMS_*`, `ROAD_MATCH_DRIVER` / `OSRM_URL`, `INTEGRATION_WEBHOOK_*`, driver `DEVICE_*` / `LOCATION_*` เดิม) · ถอด OSRM ถ้ามี (ระบบนี้ไม่มี road-match) · `web` ใช้ port 80 เหมือนเดิม (DL103)
  - **database ใหม่ (DL97 · แทน DL94)** บน PostgreSQL เดิม ไม่ migrate ทับ DB ของระบบเดิม (ชื่อตารางและ `drizzle.__drizzle_migrations` ชนกัน — Part 4 §4.7) · DB เดิมเก็บไว้ rollback แล้วค่อย drop · DSS middleware ย้าย `REQUEST_LOG_DATABASE_URL` มา DB ใหม่ก่อน drop DB เดิม
  - rollback = revert gitops กลับ image tag เดิมใน Harbor + `DATABASE_URL` เดิม
  - DB ใหม่ไม่มีผู้ใช้ ⇒ `SUPER_ADMIN` คนแรกสร้างด้วย env `INITIAL_ADMIN_*` ที่ api อ่านตอน start (DL100 · ลบ `INITIAL_ADMIN_PASSWORD` หลังเข้าสู่ระบบได้) หรือ `node dist/db/create-admin.entry.js` ใน pod ของ api (รหัสผ่านทาง stdin) · ทั้งสองทางทำได้เฉพาะเมื่อยังไม่มี `SUPER_ADMIN` · `db:seed` ใช้บน production ไม่ได้
  - quota CPU / memory ของ namespace ใช้ร่วมกับระบบอื่นของทีม ⇒ `requests` / `limits` ตาม DL39 ต้องตั้งให้ครบทุก container
- **ทั้งระบบอยู่ใน PSD on-premise (DL43)** — อยู่ใน data center ของ PSD **2 VM (DL44)**
  - **PSD Server** (VM Ubuntu · `xxx.xxx.x.xx`) เครื่องเดียวรัน Kubernetes namespace `team3` (web / api / worker-\*), data tier (PostgreSQL / Redis / PVC) และ DSS middleware (systemd นอก K8s)
  - **Dahua DSS Platform** (VM Windows · `xxx.xxx.x.xx`) อยู่คนละเครื่อง
  - PSD Server เป็น single point of failure (Part 9 R17) ⇒ backup PostgreSQL ต้องเก็บนอกเครื่อง
  - นอก on-prem: ผู้ใช้ (browser / mobile), Microsoft Entra ID, FCM, Smart Booking (ตำแหน่ง **[Assumption]**) และกล้องที่ต่อเข้ามาทาง 4G
  - firewall ขาออกจาก cluster ต้องเปิด: Entra ID (JWKS / OIDC), FCM HTTP v1 (`fcm.googleapis.com` + `oauth2.googleapis.com` สำหรับ token ของ service account — จาก worker `integration` · DL105) · read API ของ Booking เฉพาะเมื่อใช้ (optional — DL46) · ขาเข้า: HTTPS ที่ ingress **รวมจาก egress IP ของ Smart Booking** (DL46)
- DSS middleware (`psd-bwc-dss-services`, FastAPI) รันเป็น systemd บน **PSD Server** เครื่องเดียวกับ K8s (นอก cluster) ได้ instance เดียว (`WORKERS=1`, state อยู่ใน memory) — API และ worker เรียกผ่าน HTTP ภายในเครื่อง (`xxx.xxx.x.xx:3004`, ไม่ออก network) แล้ว middleware เรียก Dahua DSS Platform อีกเครื่องต่อ (§2.2) · ถ้าแยก middleware ไปเครื่องอื่นภายหลัง talk ต้องเข้ารหัส (TLS / VPN) · diagram infra ดู `docs/diagrams/infrastructure.drawio`
  - **env ที่ต่อ DSS middleware** (DL75 · `server/src/common/dss/dss-config.ts` อ่านตอน boot · ค่าผิด ⇒ process หยุดพร้อมชื่อ env): `DSS_DRIVER` = `mock` (ค่าเริ่มต้น — simulator ในตัว DL68) | `dss` (ของจริง) · `DSS_BASE_URL` = host:port ของ `psd-bwc-dss-services` (ไม่ต้องมี `/api/v1` — client ต่อ `/api/v1/location`, `/api/v1/devices` เอง) · `DSS_API_KEY` = `API_SECRET_KEY` ของ middleware · `DSS_TIMEOUT_MS` (default 10000 · 1000–60000 · ครอบทั้งการรอ header และการอ่าน body ของคำตอบ — DSS ที่ส่ง header แล้วค้างถูกตัดที่ค่านี้ ไม่ถือรอบ poll ไว้ · `dssRequest` ใน `server/src/common/dss/dss-auth.ts`) · `DSS_MOCK_DEVICES` (default 100 · 1–1000) · `GPS_POLL_ENABLED` (default true · `false` / `0` / `no` = ปิด) · `GPS_POLL_CONCURRENCY` (default 8 · 1–32) · `DSS_DRIVER=dss` ต้องมีทั้ง URL และ key · `prod:check` ไม่ผ่านถ้าไม่ใช่ `DSS_DRIVER=dss` ที่มี URL + key
  - **simulator (DL68)** = `DSS_DRIVER=mock` (`server/src/common/dss/dss-mock.client.ts`): กล้อง `SIM-0001`… จำนวน `DSS_MOCK_DEVICES` · vendorType `MPT` / รุ่น `DH-MPT230` · แต่ละตัววนรัศมีราว 110 m รอบจุดของตัวเองแถวกรุงเทพ · ลำดับที่หาร 10 ลงตัว offline (ไม่มีตำแหน่ง) · ลำดับที่หาร 7 ลงตัวในที่เหลือ online แต่ไม่มี GPS fix (เหมือนอยู่ในอาคาร) · ใช้ทั้ง device list และ `/location` · dev ต่อ DSS จริงผ่าน VPN ได้ด้วย `DSS_DRIVER=dss` (DL63)

---

## 2.4 Module Map

```mermaid
flowchart TB
  subgraph Interface["Interface layer (api process)"]
    REST["REST controllers"]
    INB["Booking inbound<br/>POST /api/integration/booking/jobs"]
    GW["RealtimeGateway<br/>Socket.IO /realtime"]
    TALKWS["Talk WebSocket"]
  end
  subgraph Domain["Domain modules"]
    AUTH["auth"]
    USERS["users + roles"]
    ORG["org: employees"]
    TEAMS["teams<br/>จากใบงาน Booking"]
    DEV["devices + device-assignments<br/>DeviceSync จาก DSS"]
    DSTAT["device-status<br/>observation ingest"]
    TRK["tracking<br/>GPS pipeline + history"]
    SES["sessions<br/>session engine"]
    WO["work-orders<br/>WO จาก Booking + matching อัตโนมัติ"]
    BKG["booking-integration<br/>inbound · inbox · mapper · projection<br/>read API optional"]
    MEDIA["streaming + evidence + talk"]
    NOTI["notifications + alerts<br/>กล่องข้อความ + push มือถือ"]
    MOB["mobile<br/>scope team · /mobile/*"]
    DASH["dashboard"]
  end
  subgraph Common["common (global)"]
    C1["db · scope · settings · lock · queue · rate-limit"]
    C2["audit · context · storage · push · realtime-bus · vendor clients"]
  end
  REST --> AUTH & USERS & ORG & DEV & TRK & WO & BKG & MEDIA & NOTI & MOB & DASH
  INB -- "เขียน IntegrationInbox เท่านั้น" --> BKG
  BKG -- "upsert ทีม + หัวหน้าทีม จาก ref ของใบงาน" --> TEAMS
  DSTAT --> DEV
  TRK --> DEV
  SES --> DEV & TEAMS & WO
  WO --> TEAMS
  WO -. "อ่าน BookingJobs (read-only)" .-> BKG
  BKG -- "upsert WO 1:1 (DL33)" --> WO
  BKG -. "queue: matching.rematch" .-> WO
  WO --> NOTI
  SES --> NOTI
  BKG -- "TeamJobNotifier ใน tx เดียวกัน" --> NOTI
  USERS -- "reassignLeaderRef" --> BKG
  MOB -. "อ่าน WorkOrders + BookingJobs" .-> WO
  MOB --> TEAMS & DEV
  MEDIA -- "TeamScopeService" --> MOB
  GW -. "ทีมของหัวหน้าตอน handshake" .-> MOB
  Domain --> Common
  GW --> Common
```

### หน้าที่ของแต่ละ module

| Module | Responsibility | Reuse จาก reference |
|---|---|---|
| `auth` | login password + Entra SSO, refresh rotation, lockout, ทะเบียนเครื่องมือถือ (PIN อยู่บนเครื่องเท่านั้น server ไม่เก็บ — DL61) · **โหมดมือถือ (DL105)**: `device` ใน body ของ login (เฉพาะ `TEAM_LEADER`), upsert `UserDevices`, claim `did`, refresh token ผูกเครื่อง อายุ `REFRESH_TOKEN_TTL_HOURS_DEVICE` อ่านจาก header `x-refresh-token` / body, `/auth/devices` (`UserDevicesService` — เพิกถอนเครื่อง + `session:revoked` scope `device`) | `modules/auth` เกือบทั้งหมด |
| `users` | ผู้ใช้, role, role-permission matrix, ระงับบัญชี (`cutAllSessions`) · ผู้ใช้จาก Entra (`GET /users/entra-directory`, `POST /users/sync-entra` ผ่าน Microsoft Graph — DL53) · รหัสพนักงาน `bookingEmployeeRef` ของบัญชี (ไม่บังคับ · ซ้ำ ⇒ 409 `EMPLOYEE_REF_TAKEN` · เปลี่ยนแล้วเรียก `reassignLeaderRef` — DL105 · ย้ายไปบทบาทอื่นแล้วล้างให้ — DL133) | `modules/users` (ตัด company · รวม `entra-user-sync.*`, `graph-users.client.ts`) |
| `org` | employees, link employee ↔ user, `BookingEmployeeRef` · ไม่มีแผนก (DL53) | `employees` |
| `teams` | ทีม + หัวหน้าทีม (ประวัติใน `TeamMembers`) — สร้าง/อัปเดตโดย inbox processor จาก `teamRef` / leader ref ของใบงาน **[Assumption]** · ไม่มีหน้าจัดการทีม (DL53) · `BookingTeamRef` | ใหม่ |
| `devices` | ทะเบียน bodycam — job `DeviceSync` ใน worker sync จาก DSS device list ตามรอบ (`device-sync.plan.ts` · ไม่มีหน้าแก้ไข / sync ด้วยมือ / ปลดระวาง — DL53) · การผูกกล้อง → ทีม **มาจากข้อมูล Booking เท่านั้น** (ไม่มีหน้าจอผูกเอง — Q20) · สถานะกล้องที่แสดงบนหน้าจอ `api` ถาม DSS middleware ตอน request (DL35) ผ่าน cache Redis (DL45, DL69 — `device-status-display.service.ts`) · `GET /devices` | `devices`, `device-assignments` (refactor เป็น read-only projection) |
| `device-status` | **Device Event Processing**: รับ observation จาก GpsPoll (`/location` ให้ทั้ง GPS และ online/offline — DL32) → `DeviceState` (แถวสร้างโดย `DeviceSync` — DL67) + `DeviceStatusHistory` ให้ session engine ใช้ภายใน · ไม่ push สถานะขึ้นหน้าจอ (ไม่มี `device:status` — DL35) · ไม่มี business logic | แยกจาก `GpsPoll.applyVendorStatuses` (ไม่ port `brms-mq.service.ts` — DL30) |
| `tracking` | GpsPoll + GPS ingestion pipeline (`gps-ingest.service.ts` — Part 3 §3.1), positions snapshot (`GET /tracking/positions`), route history (`GET /tracking/devices/:id/history` — `route-builder.ts`), `PartitionMaintenance` | `modules/tracking` (ตัด road-match / OSRM) |
| `sessions` | **Session engine** (sweep, pure `decide()`, open/close/split) · เป็น writer เดียวของ lifecycle session · ไม่สร้างใบงาน — match ไม่ได้ ⇒ session ค้าง `AwaitingMatch` / `NoTeam` · recording index | ใหม่ (แทน `camera-session.service.ts`) |
| `work-orders` | WO **1:1 กับ `BookingJobs`** สร้าง/อัปเดตจากข้อมูลที่ Smart Booking ส่งเข้ามาเท่านั้น (inbox processor เรียก writer ของ module นี้ — DL33, DL46) · สถานะตาม Booking (check-in / check-out / ยกเลิก) · **matching อัตโนมัติ** attach session เข้า WO ของ Booking job (อ่าน `BookingJobs`) · read model ใบงาน (หน้า ใบงาน / วิดีโอย้อนหลัง / รายละเอียด · `selectWorkOrderRecords` / `work-order.view.ts` ที่ module `mobile` ใช้ร่วม) · ไม่มี link / unlink / merge / void / คิวตรวจสอบ (DL33) | ใหม่ |
| `mobile` | **ทำแล้ว (DL105)**: `/mobile/me`, `/mobile/jobs`, `/mobile/jobs/:id` (เฉพาะผู้ใช้ scope `team`) · `TeamScopeService` = กติกา scope `team` ที่เดียว (ทีม / ใบงาน / กล้องในความดูแล · อ่านสดทุกคำขอ) export ให้ `streaming` ใช้ตรวจ live และ `realtime` ใช้หาทีมตอน handshake (`activeLeaderTeam`) · กติกากล้องใน scope เป็นฟังก์ชันล้วน `camerasInScope` (`scope-cameras.ts`) ใช้ทั้งต่อคำขอ (`cameras`) และทีละหลายคน (`cameraIdsByOwner`) · สถานะกล้องใน `/mobile/me` / `/mobile/jobs/:id` อ่านจาก `DeviceStatusDisplayService` ของ `devices` · `TeamGpsPublisher` ส่ง `gps:batch` ของกล้องใน scope ไป `user:{id}` ของหัวหน้าทีม (DL107) · `TeamCameraStatusPublisher` ส่ง `mobile:camera-status-changed` ไป `user:{id}` ของหัวหน้าทีมที่กล้องใน scope เปลี่ยนสถานะ (DL108) · ผู้รับทั้งสองมาจาก `TeamScopeService.cameraIdsOfLeadersWith(permission)` · อ่าน `WorkOrders` + `BookingJobs` ผ่าน query / view ของ `work-orders` และ `resolveDeviceRefs` ของ `devices` | ใหม่ |
| `camera-guide` | **ทำแล้ว (DL135)**: cookie คู่มือกล้อง (`POST /camera-guide/session`), ตรวจ cookie ให้ nginx (`GET /camera-guide/access`), แลก ticket ของแอปเป็น cookie (`GET /camera-guide/open`) · ticket ออกที่ `mobile` · ไม่มีตาราง ไม่เก็บสถานะ ตรวจบัญชี / สิทธิ์ / เครื่องจาก DB ทุกคำขอ | ใหม่ |
| `booking-integration` | **inbound endpoint** `POST /api/integration/booking/jobs` (รันใน `api`: auth `BookingInboundAuthGuard` + validate + insert `IntegrationInbox` แล้ว enqueue `booking-inbox` — DL46) · **inbox processor** ใน worker `integration` (`BookingInboundMapper` → upsert `BookingJobs` + `WorkOrders` 1:1 ใน transaction เดียว) · `BookingProvider` port (read API optional: `none` / `mock` / `http`) สำหรับ refresh รายใบ / full reconcile · CSV import (ระยะแรกยังไม่มีหน้า upload — DL53) · circuit breaker (เฉพาะ read API) · mapping · upsert ทีม / หัวหน้าทีมจาก ref ของใบงาน (DL53) · ไม่มี endpoint / หน้า monitoring (DL53 — แจ้งด้วย alert ถึง `SUPER_ADMIN`) | ใหม่ (ใช้ pattern provider/driver ของ reference) |
| `streaming` / `evidence` / `talk` | live, playback, recording search, MP4 export (ไฟล์บน Local disk PVC — DL34 · ช่วงเดิมที่ยังใช้ได้ ⇒ reuse job เดิม — DL36), two-way talk, quota, role/device access · live ของผู้ใช้ scope `team` ตรวจกล้องด้วย `TeamScopeService` ตอนขอและทุก ~15 วินาทีระหว่างเล่น (DL105) | port ทั้งหมด |
| `notifications` | alert engine (dedupe), in-app inbox, FCM push via BullMQ — push ถึงหัวหน้าทีมเมื่อมีใบงานใหม่ของทีม · alert ไม่ push ขึ้นมือถือ (DL47) · **กล่องข้อความ + push ทำแล้ว (DL105)** ใน `server/src/modules/notifications/`: `TeamJobNotifier` (เขียน `Notifications` ใน transaction ของ inbox processor — `NotificationsWriterModule`), `/notifications*` + push tokens (api), `NotificationPushWorkerModule` (worker `integration`: worker ของ queue `notification-push` + `PushSweep`) · provider อยู่ที่ `common/push` (`PushProvider`: `mock` / `fcm` ตาม `PUSH_PROVIDER_DRIVER`) · ทำแล้วใน `server/src/modules/alerts/`: ตัวเขียน alert (`alert-writer.service.ts`: insert ตาม `DedupeKey` + resolve เอง — DL66) · `AlertPublisher` ส่ง `alert:new` / `alert:changed` ตามกลุ่มผู้รับ (`ALERT_AUDIENCE`: Admin ⇒ `user:{id}` ของ `SUPER_ADMIN` · Operator ⇒ room `alerts`) · `AlertsService` + `/alerts` API ของหน้า แจ้งเตือน (DL101) | port + alert types ใหม่ |
| `dashboard` | overview cards | refactor |
| `realtime` | Socket.IO gateway, rooms (รวม `team:{id}` สำหรับ `TEAM_LEADER` — DL47 · `device:{id}` สำหรับ token ที่มี `did` — DL105), auth, emitter จาก worker · join `tracking` / `alerts` ตามสิทธิ์ของ role ที่อ่านจาก DB ตอน handshake (Part 5 §5.5) · `moveTeamRoom` ย้าย socket ออก / เข้า `team:{id}` หลังย้ายหัวหน้า · `leaveTeamRooms` พา socket ออกจาก `team:{id}` เมื่อผู้ดูแลเปลี่ยนหรือล้างรหัสอ้างอิง Booking ของหัวหน้า · `revokeDeviceSessions` ตัด socket ของเครื่องเดียว | port |
| `audit-logs`, `settings`, `health` | ตาม reference + health ของ Redis/integration | port + ขยาย |

### กติกา dependency (บังคับด้วย lint rule `no-restricted-imports` หรือ dependency-cruiser)

1. `booking-integration` **ห้าม import** `sessions` และ matcher ของ `work-orders` — ส่งงาน match ต่อผ่าน BullMQ queue `matching` เท่านั้น · ข้อยกเว้น (ตามโค้ด P3a): inbox processor เรียก writer ของ `work-orders` เพื่อ upsert `WorkOrders` 1:1 กับ `BookingJobs` (+ สถานะตาม Booking) ใน transaction เดียวกับ projection — writer นี้ lock แค่แถว `WorkOrders` ไม่แตะ session / `DeviceState` (DL33) · การ upsert `Teams` / `TeamMembers` จาก ref ของใบงาน (DL53) เรียก writer ของ `teams` ได้ (ไม่ขัดกติกานี้) และทำก่อน resolve `BookingJobs.TeamId` ใน transaction เดียวกัน · **ย้ายหัวหน้าทีมเฉพาะตอนเข้างาน** (มี check-in ยังไม่ check-out — DL85 · Q55) · **import ที่อนุญาตเพิ่ม**: `booking-integration` import ฟังก์ชันกฎล้วน ๆ ของ `work-orders` (เช่น `isCheckedIn`) และ `devices/resolveDeviceRefs` ได้ — ยังห้าม import `sessions` และ matcher · **ลำดับ lock ของ inbox processor**: `BookingJobs` → `Teams` → `TeamMembers` → `WorkOrders` → `WorkOrderCounters` (แถว `Teams` / `WorkOrders` ใช้ `FOR NO KEY UPDATE`) · **ข้อยกเว้นของ P5 (DL105)**: inbox processor เรียก `TeamJobNotifier.record(tx, change)` ของ `notifications` ใน transaction เดียวกัน (ใบงานที่ถูกสร้างใน Planned / Open ⇒ แถว `Notifications` ของหัวหน้า) — insert อย่างเดียว ไม่ lock แถวของ module อื่น · enqueue `notification-push` + `notification:new` หลัง commit
2. `work-orders` อ่าน `BookingJobs` ผ่าน `BookingReadModel` (read-only repository ของ `work-orders` เอง — ไม่ import `booking-integration` จึงไม่เกิด import วน) — ไม่เรียก Booking API
3. `tracking` / `device-status` / `sessions` **ห้ามเรียกระบบภายนอกที่ไม่ใช่ vendor กล้อง** — real-time path ไม่ขึ้นกับ Booking
4. ทุก write ที่แตะ session ของอุปกรณ์ต้องถือ row lock `DeviceState` ของอุปกรณ์นั้น (lock order: `DeviceId` จากน้อยไปมาก → `WorkOrders` → `TrackingSessions`)
5. Worker-only modules (`scheduler` timers, BullMQ processors) ห้าม import เข้า `AppModule` (กติกาเดิมของ reference)
6. inbound endpoint ของ Booking ใน `api` เขียนแค่ `IntegrationInbox` (+ `IntegrationSyncState.LastReceivedAt`, `IntegrationCallLogs`) แล้ว enqueue — **ไม่ map และไม่แตะ `BookingJobs` / `WorkOrders`** (DL46)
7. **ข้อยกเว้นของ P5 (DL105)**: `users` เรียก `reassignLeaderRef` (`booking-integration/projection/leader-ref-reassign.ts`) ใน transaction เดียวกับ INSERT / UPDATE ผู้ใช้ เมื่อ `bookingEmployeeRef` ถูกตั้ง / เปลี่ยน / ล้าง (รวมตอนเปลี่ยนเป็นบทบาทที่ไม่ใช่หัวหน้าทีม ซึ่งล้างให้อัตโนมัติ — DL133) — ผูก `BookingJobs.LeaderUserId` / `WorkOrders.LeaderUserId` ของใบงานที่ `BookingLeaderRef` = ค่าใหม่ ปลดใบที่ ref ไม่ตรงแล้ว และปิดการเป็นหัวหน้า active ของผู้ใช้นั้นใน `TeamMembers` (ไม่ตั้งเป็นหัวหน้าทีมเอง — รอ check-in ถัดไป DL85) · ลำดับ lock `BookingJobs` → `TeamMembers` → `WorkOrders` (ตามลำดับของ inbox processor กัน deadlock) · หลัง commit `users` เรียก `leaveTeamRooms` พา socket ของบัญชีนั้นออกจาก room `team:{id}` ของทีมที่พ้นหัวหน้า โดยไม่ตัดการเชื่อมต่อ · `streaming` และ `realtime` import `TeamScopeService` / `activeLeaderTeam` ของ `mobile` ได้ (กติกา scope `team` อยู่ที่เดียว) · `tracking` import `TeamGpsPublisher` ของ `mobile` ได้ (DL107): `GpsIngestService` เรียกหลัง emit `gps:batch` เข้า room `tracking` · error ถูกจับและ log ไม่กระทบการบันทึกพิกัด · `CameraStatusRefreshJob` (`devices`, worker `tracking`) import `TeamCameraStatusPublisher` ของ `mobile` ได้ (DL108): เรียกหลัง emit event สถานะกล้องของเว็บ · error ถูกจับและ log

---

## 2.5 Data Flows

### (A) Real-time tracking — ไม่แตะ Booking

```mermaid
flowchart LR
  DSS["DSS middleware"] -- "/location ต่อเครื่อง<br/>GPS + online/offline" --> GP["GpsPoll 15s"]
  GP --> TRK["tracking<br/>ingestLocations"]
  GP -- "online/offline" --> DS["device-status<br/>applyObservation"]
  TRK --> DS
  DS --> PG[("DeviceState<br/>DeviceStatusHistory")]
  TRK --> GPS[("GpsLocations")]
  TRK -- "gps:batch" --> BUS["Redis emitter"]
  BUS --> GW["Socket.IO"] --> WEB["Map (ตำแหน่งสด)"]
```

- สถานะ online/offline **ไม่ถูก push ขึ้นหน้าจอ** (ไม่มี `device:status` — DL35) · `DeviceState` ใช้ภายในโดย session engine · หน้าจอที่แสดงสถานะกล้อง (ภาพสดหลายจอ, คอลัมน์กล้องในหน้า ใบงาน, แผนที่ติดตาม, ก่อนเปิด live) ให้ `api` ถาม DSS middleware ตอนเปิดหน้า
- **cache สถานะกล้อง (DL45, DL69)**: `api` อ่าน Redis key `cache:{database}:device-status:{deviceId}` ทีละหลาย key (`MGET`) · มีกล้องที่ไม่อยู่ใน cache ⇒ เรียก DSS device list (`GET /api/v1/devices`) **ครั้งเดียวได้ทุกกล้อง** แล้วเติมทุก key อายุ `status.display-cache-seconds` (10s) ใช้ร่วมทุก api pod · prefix `cache:{database}` (ชื่อ database จาก `DATABASE_URL`) แยก dev `bwc` กับ test `bwc_test` ที่ใช้ Redis ตัวเดียวกัน · Redis ล่ม ⇒ ถาม DSS ตรง (fail-open) · DSS ล่ม ⇒ คำนวณจาก `DeviceState` แทนโดย `platformStatusFetchedAt: null` · กล้องที่ DSS ไม่ส่งมาใน list ⇒ `unknown` · หลายคนเปิดหน้าพร้อมกันจึงไม่ยิง DSS ซ้ำ · session engine ไม่ใช้ cache นี้ และ `DeviceState` ยังเขียนจาก `/location` อย่างเดียว (DL32)

### (B) Session → Work Order ของ Booking job

```mermaid
flowchart LR
  SW["SessionSweep 30s<br/>per device FOR UPDATE"] -- "decide()" --> TS[("TrackingSessions")]
  SW -- "match" --> M["Matcher<br/>work-orders"]
  M -- "read" --> BJ[("BookingJobs projection")]
  M -- "attach เมื่อได้ candidate เดียว" --> WO[("WorkOrders + WorkOrderEvents<br/>มีอยู่แล้วจากใบงานที่ Booking POST")]
  M -- "record" --> MA[("MatchAttempts")]
  M -. "ไม่มี / หลาย candidate" .-> AW["session ค้าง AwaitingMatch / NoTeam<br/>รอ matching.rematch"]
  WO -- "workorder:changed" --> RT["Realtime + Alerts + Push"]
```

- เส้นทาง session **ไม่สร้างใบงาน** — ใบงานเกิดจากข้อมูลที่ Smart Booking ส่งเข้ามาเท่านั้น (flow C · DL33) · ไม่มีการ link / override ด้วยมือ · rematch อัตโนมัติเมื่อข้อมูล Booking เปลี่ยน ภายใน `booking.rematch-horizon-hours`

### (C) Booking push — Smart Booking POST เข้ามา (DL46), แยก queue · ทางเดียวที่สร้างใบงาน (DL33)

```mermaid
flowchart LR
  BOOK["Smart Booking"] -- "POST /api/integration/booking/jobs" --> INB["api: inbound endpoint<br/>auth · validate"]
  INB -- "INSERT dedupe<br/>Channel 1 Push" --> IN[("IntegrationInbox")]
  INB -- "หลัง commit" --> QI["queue: booking-inbox"]
  SWP["inbox retry sweep 5m<br/>Pending + Failed"] -.-> QI
  QI --> PROC["inbox processor<br/>worker integration"]
  IN --> PROC
  SCH["full reconcile 02:00<br/>เฉพาะเมื่อมี read API"] -. "fetchWindow via breaker" .-> BOOK
  REF["api: ปุ่ม refresh<br/>fetchJob · read API"] -. "HTTP" .-> BOOK
  SCH -. "Channel 2 Reconcile" .-> IN
  REF -. "Channel 4 Refresh" .-> IN
  PROC -- "BookingInboundMapper<br/>upsert + version guard" --> BJ[("BookingJobs")]
  PROC -- "upsert 1:1 + สถานะตาม Booking<br/>transaction เดียวกัน" --> WO[("WorkOrders")]
  PROC -- "enqueue rematch" --> Q["queue: matching"]
  Q --> WOM["work-orders matcher<br/>attach session"]
  PROC -- "ใบงานใหม่ Planned / Open<br/>TeamJobNotifier · transaction เดียวกัน" --> NT[("Notifications")]
  PROC -- "หลัง commit" --> QN["queue: notification-push"]
  QN --> PW["push worker + PushSweep 60s<br/>worker integration"]
  NT -.-> PW
  PW -- "FCM HTTP v1" --> FCM["Firebase Cloud Messaging<br/>แอปหัวหน้าทีม"]
```

- **ใบงานใหม่ของทีม (DL105)**: ใบงานที่ถูกสร้างในสถานะ Planned / Open ⇒ แถว `Notifications` ของหัวหน้า active ของทีม ∪ `LeaderUserId` (role `TEAM_LEADER` และบทบาทนี้มีสิทธิ์ `notifications:read` ใน DB ตอนนั้น) ใน transaction เดียวกับ projection · หลัง commit: enqueue `notification-push` + `notification:new` ไป `user:{id}` · queue ล่มไม่เสียงาน (`PushSweep` หยิบแถว Pending) · ประมวลผลซ้ำไม่แจ้งซ้ำ (`UQ_Notif_TeamJob`) · ย้ายหัวหน้าทีม ⇒ ย้าย socket ออก / เข้า room `team:{id}` หลัง commit

- `api` ตอบ 202 `accepted` / 200 `duplicate` ทันทีหลัง insert inbox — ไม่รอ processor · ไม่ map และไม่แตะ `BookingJobs` / `WorkOrders` · enqueue ไม่ได้ก็ยังตอบ 202 แล้ว retry sweep เก็บ (Part 7 §7.5.1)
- เส้นประ = read API ขาออก **optional** (`BOOKING_PROVIDER_DRIVER=none` ⇒ ไม่มี) · CSV import ของ admin เข้า inbox เดียวกัน (`Channel = 3 CsvImport`)
- ทุกแถว `BookingJobs` มี `WorkOrders` 1 แถว (`UQ_WO_BookingJob`) · ใบงานที่ยังไม่ check-in ⇒ Planned (DL37) · check-in ⇒ Open · check-out ⇒ Closed (`BookingCheckout`) · Booking ยกเลิก ⇒ Cancelled (ยังดูหลักฐานได้) · emit `workorder:changed` หลัง commit (รวม room `team:{teamId}` ของงาน — DL47)

### (D) Streaming

Browser → `POST /api/streams/live` → `StreamingService` ตรวจสิทธิ์สด + scope + `StreamingEnabled` + quota → ขอ URL จาก DSS middleware (ชี้กลับ `/proxy` ของ middleware) → seal AES-GCM → browser เล่นผ่าน proxy `/api/streams/:token/playlist.m3u8` (port จาก reference ทั้ง flow)

Evidence (DL36, DL53, DL59, DL87): (ก) หน้า วิดีโอย้อนหลัง `/evidence` — เลือกกล้อง + วัน (ย้อนหลัง 30 วัน) → `GET /api/streams/recordings?deviceId&from&to` ค้น DSS middleware (`/api/v1/recording/search`) สดทุกครั้ง คืนไฟล์ทุกช่วง → เล่นด้วย `POST /api/streams/playback` (`StreamingSessions` `SessionType = 2`, DSS `/api/v1/playback`) · ป้ายใบงานรอ `RecordingSegments` + recording index ของ P2 — ก่อนนั้นทุกไฟล์เป็น ไม่ผูกใบงาน (ไม่มีตาราง cache ในตอนนี้) (ข) dialog ดูวิดีโอของใบงาน (หน้า ใบงาน / รายละเอียดใบงาน) — กล้อง (sessions + `DeviceRefs`) + เฉพาะไฟล์ที่ทับ `workWindow` และตัดช่วงให้อยู่ใน `workWindow` → playback หรือ `POST /api/evidence-exports` (device + channel + start/end เดิมที่ยัง queued / processing / ready ไม่หมดอายุ ⇒ ใช้ job เดิม) → `worker-media` ดึง HLS → ffmpeg → เขียน MP4 ลง Local disk (PVC) → ดาวน์โหลดผ่าน ticket จาก `api` (DL34)

---

## 2.6 Failure Isolation

| สิ่งที่ล่ม | ผลกระทบ | สิ่งที่ยังทำงาน | กลไก |
|---|---|---|---|
| **Smart Booking ล่ม / ไม่ส่ง POST** | ไม่มีใบงานใหม่ / สถานะใบงานไม่อัปเดต · ระบบเรา**ไม่รู้**ว่ามีใบงานที่ส่งไม่ถึง | tracking, session, match กับ projection เดิม, live/playback ทั้งหมด | ฝั่งเราทำอะไรไม่ได้นอกจากแจ้ง: alert 17 `BOOKING_INBOUND_SILENT` เมื่อไม่มี POST นาน `booking.inbound-silence-alert-hours` (DL46) · session ที่ match ไม่ได้ค้าง `AwaitingMatch` แล้ว rematch อัตโนมัติเมื่อ POST มาถึง · ถ้ามี read API: full reconcile รายคืนเก็บใบที่หาย |
| **api ของเราล่ม** ตอน Booking POST | Booking ได้ timeout / 5xx | — | Smart Booking retry แบบ backoff ≥ 24 ชม. **[Assumption]** · รับซ้ำได้ปลอดภัย (inbox dedupe + version guard) |
| Booking read API ช้า / ล่ม (optional) | refresh รายใบ / full reconcile ใช้ไม่ได้ | ทุกอย่างอื่น **รวมการรับ POST** | circuit breaker (Redis) · timeout 5s / 8s · concurrency จำกัด · อยู่คนละ worker role |
| worker-integration ค้าง / ล่ม | POST ยังรับได้ (เก็บใน inbox) แต่ยังไม่ถูก process ⇒ ใบงานใหม่ยังไม่เห็น | api รับ POST, tracking, session, live/playback | inbox เป็น buffer · retry sweep · alert 10 `BOOKING_SYNC_STALE` + banner "ข้อมูล Booking ไม่เป็นปัจจุบัน" เมื่อ backlog เก่ากว่า `booking.stale-after-minutes` · matching ได้ `ProjectionStale` |
| DSS middleware / Dahua DSS Platform | ไม่มี status/GPS ใหม่, live/playback ใช้ไม่ได้, หน้าจอได้สถานะจาก DSS ไม่ได้ (DL35) เมื่อ cache หมดอายุ (≤ 10s — DL45) ⇒ `api` คำนวณจาก `DeviceState` แทน (`platformStatusFetchedAt: null` — DL69) | หน้าจอ, WO เดิม, รับใบงานจาก Booking | สถานะอุปกรณ์กลายเป็น UNKNOWN (คำนวณจากอายุข้อมูล) · session **ไม่ถูกปิดทันที** (hold ≤ `session.unknown-max-minutes`) |
| Redis | ไม่มี realtime จาก worker, ไม่มี lock, queue หยุด, ไม่มี cache สถานะกล้อง | REST API, DB, รับ POST จาก Booking (เก็บใน inbox — enqueue ไม่ได้ก็ตอบ 202 แล้ว sweep เก็บทีหลัง) | health check แจ้ง · worker-tracking หยุด sweep เมื่อ lock ไม่ได้ (fail-safe) · `api` ข้าม cache แล้วถาม DSS ตรง (fail-open — DL45) · กลับมาเองเมื่อ Redis กลับ รวม `api` ที่เริ่มก่อน Redis (Socket.IO ต่อ Redis ใหม่เอง ไม่ต้อง restart) · ส่งงานเข้า queue รอไม่เกิน 1 วินาที แถวค้าง `Queued` แล้ว cleanup เก็บเข้า queue ภายใน 2–3 นาที · ส่ง event ไม่สำเร็จไม่ทำให้ process ล้ม · การตัด socket ระหว่าง Redis ล่มมีผลเมื่อ Redis กลับ (REST ถูกปฏิเสธทันทีเพราะตรวจจาก DB) (DL132) |
| worker-tracking | ไม่มี session ใหม่ / ไม่มี GPS ใหม่ | UI, รับใบงานจาก Booking | level-triggered sweep ⇒ เมื่อกลับมา คำนวณใหม่จาก state ปัจจุบันได้เอง |
| PostgreSQL | ระบบหยุด · POST จาก Booking ได้ 503 | — | managed HA + backup (นอกขอบเขต design นี้) · Booking retry **[Assumption]** |

---

## 2.7 Worker Jobs & Queues

| Role | Job | กลไก | ความถี่ | Lock / Concurrency |
|---|---|---|---|---|
| tracking | `GpsPoll` (DSS `/location` → GPS + online/offline — DL32 · ทุกกล้องที่ไม่ถูกลบและ `Status ≠ 4` ทุกรอบ ไม่มี cap — DL70) | timer | รอบถัดไปเริ่ม `gps.poll-interval-seconds` (15s) หลังรอบก่อนจบ — ไม่ซ้อนรอบ · รอบช้า ⇒ log warn ไม่ข้ามกล้อง | lock `gps:poll` TTL 300s · concurrency `GPS_POLL_CONCURRENCY` (8 · 1–32) · ปิดได้ด้วย `GPS_POLL_ENABLED` |
| tracking | `SessionSweep` (open/close/split session · **ทำงานจริงแล้วใน worker `tracking` — DL89**: ฝั่งกล้องอย่างเดียว ยังไม่มี matching และไม่แตะ `WorkOrders` · pass ระดับ WO — badge ไม่มี check-out 36 ชม. / ปิด `SafetyTimeout` 7 วัน — ยังไม่ทำ รอ P3b) | timer | 30s นับจากรอบก่อนจบ (ไม่ซ้อนรอบ · รอบช้า ⇒ log warn ไม่ข้ามกล้อง) | lock `session:sweep` ผ่าน `RedisLockService.withLock` (Redis ล่ม ⇒ sweep หยุดรอ เหมือน GpsPoll) · ทุกแถว `Devices` เรียง `Id` · ปิดได้ด้วย env `SESSION_SWEEP_ENABLED=false` · เวลาตัดสินใจใช้ DB `now()` ใน transaction เดียวกัน · เขียน `TrackingSessions` เป็นตัวเดียว · push `session:opened` / `session:closed` หลัง commit |
| tracking | `AlertSweep` (inbox backlog — alert 10 · Booking ไม่ส่ง POST — alert 17 · ไม่มี alert กล้อง offline ระหว่างงานแล้ว — DL58) | timer | 60s | lock `alert:sweep` |
| tracking | `DeviceSync` (DSS device list → upsert `Devices` ด้วย `device-sync.plan.ts` · สร้างเฉพาะ bodycam (`Kind` 1, `DeviceCode` = DSS `deviceCode` — DL71) + แถว `DeviceState` ใน transaction เดียวกัน (DL67) · กล้องที่แถว `DeviceState` หายไป ⇒ สร้างคืน · ค่าจาก DSS เติมเฉพาะช่องที่ว่าง · เครื่องที่ DSS ไม่ส่งมา ⇒ `VendorMissingSince` + alert 13 `DEVICE_VENDOR_MISSING` เฉพาะเมื่อ list ครบ (`totalCount` ≤ แถวที่ได้) · กลับมา ⇒ ล้างค่า + resolve alert · ไม่ลบ — DL53 แทนปุ่ม sync ด้วยมือ) | timer | ตอน worker start + รายชั่วโมง | lock `device:sync` TTL 600s · concurrency 1 |
| integration | `booking-inbox` (map ด้วย `BookingInboundMapper` → upsert `BookingJobs` + `WorkOrders` 1:1) | BullMQ · `api` enqueue หลังรับ POST (DL46) | ทันที | concurrency 4 · ต่อ job ใช้ version guard |
| integration | inbox retry sweep (`Failed` + `Pending` ที่เก่ากว่า 1 นาที → enqueue `booking-inbox` ซ้ำ · ครบ 10 ครั้ง ⇒ `Dead`) | BullMQ repeatable | 5 นาที | concurrency 1 |
| integration | `booking-sync` full reconcile — **เฉพาะเมื่อมี read API** (`BOOKING_PROVIDER_DRIVER` ≠ `none` — DL46) | BullMQ repeatable | รายคืน 02:00 + ทันทีที่ breaker ปิด | concurrency 1 · ข้ามเมื่อ breaker เปิด |
| integration | `matching` (rematch session → WO อัตโนมัติ) | BullMQ `jobId` dedupe ต่อทีม+ช่วงเวลา | ทันที | concurrency 2 |
| integration | `notification-push` (**ทำแล้ว — DL105** · `NotificationPushWorkerModule`: ส่ง push ของแถว `Notifications` ผ่าน `PushProvider` `mock` / `fcm` · token ใช้ไม่ได้ ⇒ revoke · ล้มชั่วคราว ⇒ ลองใหม่ ครบ 5 ครั้ง ⇒ Failed · Pending เก่ากว่า 24 ชม. ⇒ Failed ไม่ส่ง) | BullMQ · inbox processor enqueue หลัง commit (job id `notification-push-{Id}`) | ทันที | concurrency 4 · claim แถวด้วย `FOR UPDATE SKIP LOCKED` ถือ lock ข้ามการเรียก provider ⇒ ไม่ส่งซ้ำ |
| integration | `PushSweep` (แถว `Notifications` ที่ยัง Pending และเก่ากว่า 1 นาที — กันกรณี enqueue ไม่สำเร็จ / Redis ล่ม · DL105) | timer | ทุก 60s (รอบแรก 60s หลัง worker start) | ไม่ใช้ Redis lock — claim ด้วย `SKIP LOCKED` เดียวกับ queue · ครั้งละ ≤ 200 แถว |
| media | `evidence-export` | BullMQ | ทันที | concurrency `EVIDENCE_EXPORT_CONCURRENCY` (default 1, ≤ 8 — DL39) · ffmpeg · เขียนไฟล์ลง Local disk PVC (DL34) · **ทำแล้ว (DL88)**: job id `evidence-export-{Id}` · ตอน worker เริ่ม enqueue แถว Queued ใหม่ + ตั้ง Failed ให้ Processing ที่เก่ากว่า timeout · ปิดแบบสุภาพ ⇒ Failed "ระบบหยุดทำงานระหว่างแปลงไฟล์" |
| media | `gps-export` | BullMQ | ทันที | concurrency `GPS_EXPORT_CONCURRENCY` (default 1, ≤ 4) · timeout `GPS_EXPORT_TIMEOUT_MINUTES` (default 60) · เขียน `.xlsx` ลง Local disk PVC `gps-exports/` · **ทำแล้ว (DL106)**: job id `gps-export-{Id}` · ตอน worker เริ่ม enqueue แถว Queued ใหม่ + ตั้ง Failed ให้ Processing ที่เก่ากว่า timeout |
| media | `recording-index` | BullMQ repeatable | session เปิด: ทุก 30 นาที · ปิดแล้ว: 30 นาทีหลังจบ | concurrency 2 |
| media | `GpsExportCleanup` (DL106) | timer | 60s | ลบไฟล์ Ready ที่หมดอายุ + `.part` ค้าง · Processing เก่ากว่า timeout + 5 นาที ⇒ Failed · Queued เก่ากว่า 2 นาที ⇒ ใส่คิวใหม่ · Ready ที่ไฟล์หาย ⇒ Expired |
| media | `StreamIdle` / `EvidenceCleanup` | timer | 60s | port · `EvidenceCleanup` ทำแล้ว (DL88): ลบไฟล์ Ready ที่หมดอายุ + `.part` เก่ากว่า 1 ชม. และตั้ง Failed ให้แถว Processing ที่ `StartedAt` เก่ากว่า timeout + 5 นาที |
| api | `TalkIdle` (อยู่ใน `TalkService` — รันในทุก process ที่โหลด `AppModule` คือ `api` และ `worker` (worker import `AppModule` ด้วย ไม่ได้เจาะจงเฉพาะ worker `media`) ปลอดภัยเพราะ UPDATE ปิดเฉพาะแถวที่ยังเปิดอยู่ — ปิด `TalkSessions` ที่ `Requested` / `Active` และเงียบเกิน 60 วินาที แล้วสั่ง middleware ปิดสาย · worker ไม่เปิด WS) | timer (`setInterval`) | 30s | DL86 |
| tracking | `PartitionMaintenance` (P1 · สร้าง partition เดือนปัจจุบัน + 2 เดือนถัดไปของ `GpsLocations` และ `AuditLogs` · `_default` มีแถวของเดือนนั้นแล้ว ⇒ ไม่สร้าง + log error — Part 4 §4.9) | timer | ตอน worker start + ทุก 24 ชม. | lock `partition:maintenance` TTL 300s |
| tracking | `Retention` (ทำแล้ว — DL92 · GPS 3 เดือน, `DeviceStatusHistory` 3 เดือน, ใบงาน 3 เดือน, audit 12 เดือน, แถว `EvidenceExports` / สตรีม 12 เดือน, `Alerts` 90 วัน, `Notifications` 90 วัน (DL105), inbox / call logs 30 วัน · ไม่มี archive · Part 4 §4.5) | timer (ไม่ใช่ BullMQ) | ทุกวัน 03:30 Asia/Bangkok · ไม่รันตอน worker start | lock `retention:daily` TTL 1800s · env `RETENTION_ENABLED` (false = ปิด) · CLI `npm run retention:report` |

หลักคิด: งานความถี่สูงที่ level-triggered (poll/sweep) ใช้ timer + Redis lock (แบบ reference — ง่าย, self-healing) · งานที่ต้อง retry/durable ใช้ BullMQ

---

## 2.8 Authentication / Authorization Layer

- **Guard chain** (port): `JwtAuthGuard` → `RateLimitGuard` → `PermissionsGuard` + `AuditInterceptor` · secure by default (`@Public()` เท่านั้นที่เปิด) · ข้อยกเว้นเดียวที่ไม่ใช่ผู้ใช้: inbound endpoint ของ Booking ใช้ `@Public()` + `BookingInboundAuthGuard` (§2.9 · DL46) · **allowlist ของ scope `team` (DL105)**: ใน `PermissionsGuard` หลังตรวจ `@Public` และว่ามีผู้ใช้ — role ที่ `ROLE_SCOPE` = `team` บน route ที่ไม่ติด `@TeamScoped()` (handler หรือ controller) ⇒ 403 `FORBIDDEN` + audit `ACCESS_DENIED` (`deniedReason: 'team-scope'`) ก่อนตรวจ `@LoginOnly` / permission ⇒ route ใหม่ปิดสำหรับหัวหน้าทีมโดยค่าเริ่มต้น
- **Roles** (บริษัทเดียว):

| Role | Data scope | ใช้ทำอะไร |
|---|---|---|
| `SUPER_ADMIN` | all | super admin — ทุกอย่าง รวม settings, roles, audit · bypass permission/scope |
| `ADMIN` | all | ผู้ดูแลบริษัท (web — DL51): งานแบบ `OPERATOR` + จัดการพนักงาน (`org:manage`) + จัดการผู้ใช้ทุก role **ยกเว้น `SUPER_ADMIN`** (รวมผู้ใช้จาก Entra) · ไม่มี audit, settings, แก้ matrix สิทธิ์ (permission สงวนของ `SUPER_ADMIN` — DL53 เหลือ 3 ตัว) · ไม่ bypass |
| `OPERATOR` | all | ศูนย์ควบคุม (web): เฝ้าดู (แผนที่ / ภาพสดหลายจอ / ดูสดจากหน้า ใบงาน และแผนที่ / talk ในทุกจุดที่ดูสด — DL62), playback / export หลักฐาน, ack alert · ไม่มีคิวตรวจสอบ / link / classify (DL33) · ไม่มีงานจัดการทีม (ทีมมาจาก Booking — DL53) |
| `VIEWER` | all | อ่านอย่างเดียว (web) |
| `TEAM_LEADER` | team | **แอปมือถือเท่านั้น**: live กล้องของตัวเอง/ทีม + รายละเอียดใบงานของทีมจาก Smart Booking + สถานะเปิด / ปิดและจุด GPS สดของกล้องใน scope (DL107) · ไม่มี web UI (login เว็บเห็นหน้า "ใช้งานผ่านแอปมือถือ") · ไม่มี playback / หลักฐาน / ประวัติเส้นทาง / แผนที่ทุกกล้อง / talk / alert (DL47) |

- `OPERATOR` แทน `SUPERVISOR` + `DISPATCHER` ของ reference — ระบบใหม่ไม่มีงานสร้าง/อนุมัติ/มอบหมายใบงาน จึงไม่ต้องแยก 2 บทบาท (Part 9 DL14)
- ชื่อ role เป็นชื่อกลาง ไม่ใช้คำว่า Safety (DL48): "แอดมินฝ่ายความปลอดภัย" ใน requirement = `ADMIN` (DL55 — `SUPER_ADMIN` เป็นบัญชี super admin ของฝั่ง dev ไม่ใช่บทบาทของลูกค้า) · "ผู้จัดการแผนก/ฝ่าย" = `OPERATOR` (scope `all` — ไม่มีแผนก DL53) · `VIEWER` คงไว้
- **`ADMIN` (DL51)** — กันยกระดับสิทธิ์ใน service ไม่พึ่ง UI: (1) permission สงวนของ `SUPER_ADMIN` (`audit:view`, `settings:manage`, `roles:manage` — DL53) ให้ role อื่นที่ไม่ใช่ `SUPER_ADMIN` ไม่ได้ — `PUT /roles/:id/permissions` ⇒ 400 `PERMISSION_RESERVED_FOR_SUPER_ADMIN` (2) ผู้ใช้ที่ไม่ใช่ `SUPER_ADMIN` กำหนด role `SUPER_ADMIN` ไม่ได้ (รวมการสร้างบัญชีจาก Entra) ⇒ 403 `SUPER_ADMIN_ACCOUNT_PROTECTED` (3) ผู้ใช้ที่ไม่ใช่ `SUPER_ADMIN` **มองไม่เห็นบัญชี `SUPER_ADMIN`** (DL55): `GET /users`, หน้า ผู้ใช้จาก Entra และตัวเลือกบัญชีในหน้า พนักงาน ไม่คืนบัญชี role `SUPER_ADMIN` · `GET` / `PATCH` / `DELETE /users/:id` และ `/users/:id/access` ที่ชี้บัญชี `SUPER_ADMIN` ⇒ **404** (เหมือนนอก scope) · `GET /roles` ไม่คืน role `SUPER_ADMIN`
- Data scope ตาม role code: `SUPER_ADMIN`, `ADMIN`, `OPERATOR`, `VIEWER` = `all` · `TEAM_LEADER` = `team` · ไม่มี scope `department` (ไม่มีแผนก — DL53)
- **ไม่มีการสร้าง/ปิด/reopen/void ใบงานโดยคนในระบบนี้** — ใบงานทุกใบมาจาก Booking และเปลี่ยนสถานะตาม check-in / check-out / ยกเลิกของ Booking (หัวหน้าทีม/แอดมินทำฝั่ง Booking) **[Confirmed — DL13, DL15, DL33]**
- **หัวหน้าทีมใช้แอปมือถือของระบบนี้** (role `TEAM_LEADER`) — check-in / check-out ยังทำใน Smart Booking app **[Confirmed — requirement ฉบับ 2026-11-12 · DL47 แทน DL4 / DL16]**
  - บัญชีสร้างโดย `SUPER_ADMIN` หรือ `ADMIN` (DL51) ในหน้า ผู้ใช้ระบบ พร้อมรหัสพนักงาน `bookingEmployeeRef` (ไม่บังคับ — ใช้จับ `leaderRef` ของใบงาน · DL105) · login ได้ทั้ง Entra SSO (มีบัญชี Entra) และ username/password แบบ reference (ไม่มี Entra) **[Confirmed — DL49]** · login จากแอปส่ง `device` ⇒ refresh token ผูกเครื่อง อายุ 30 วัน (`REFRESH_TOKEN_TTL_HOURS_DEVICE`) · role อื่น login จากแอป ⇒ 403 `MOBILE_ROLE_NOT_ALLOWED` (Part 5 §5.4)

- **Scope** port `server/src/common/scope/*` แล้วเปลี่ยน level เป็น `all` / `team` (DL53 ตัด `department`) · นอก scope = 404 (กติกาเดิม)
  - `all` = ไม่เติมเงื่อนไข scope (ทุก role web)
  - `team` (DL47 · ทำแล้วใน `TeamScopeService` ของ module `mobile` — DL105) = ทีมที่ผู้ใช้ (`TeamMembers.UserId = me`) เป็นหัวหน้าที่ active (`TeamMembers.Role = 1 Leader`, `ValidTo IS NULL`) · เปลี่ยนหัวหน้ามีผลทันที (DL22) · ใช้ได้เฉพาะ route ที่ติด `@TeamScoped()` (allowlist ข้างบน)
    - ใบงาน: `WorkOrders.TeamId = myTeam` หรือ `WorkOrders.LeaderUserId = me` (writer เขียนตรงกับ `BookingJobs`)
    - อุปกรณ์: อุปกรณ์ใน `DeviceRefs` ของใบงานใน scope ที่ `Planned` / `Open` (ไม่รวมที่ถูกลบ และที่อยู่ในใบงาน `Open` นอก scope) · `DeviceAssignments` ที่ active ของทีมเพิ่มเมื่อมีตาราง (P3c)
    - ไม่มีทีม / ไม่ได้เป็นหัวหน้า ⇒ รายการว่าง (ไม่ error) · หัวหน้าทีมเปลี่ยนตาม leader ref ของใบงานที่ Booking POST มา **เฉพาะตอนงานอยู่ในสถานะเข้างาน** (DL53 · DL85)
- Permission catalog ดู [05-api-design.md §5.7](05-api-design.md#57-permission-catalog)
- **Service-to-service**:
  - Smart Booking → เรา (DL46): `POST /api/integration/booking/jobs` ตรวจด้วย HMAC-SHA256 (default) หรือ API key (`BOOKING_INBOUND_AUTH`) + IP allowlist (optional) **[Assumption — ตกลงกับ Booking]** · รายละเอียด Part 7 §7.4
  - เรา → Smart Booking: **optional** — เฉพาะเมื่อ Booking มี read API (`BOOKING_PROVIDER_DRIVER=http`) · OAuth2 client credentials หรือ API key ตามที่ Booking กำหนด **[Assumption]** · token cache + refresh ก่อนหมดอายุ
  - เรา → DSS middleware: header `Authorization: Bearer <JWT>` — JWT HS256 ที่เซ็นใหม่ทุกคำขอด้วย `DSS_API_KEY` (= `API_SECRET_KEY` ของ middleware) · `iss` `bwc-nest`, `aud` `psd-bwc-dss-services`, อายุ 60 วินาที · ไม่มี login / refresh / cache token · ไม่ retry (401 = key ผิดหรือนาฬิกาคลาดเกิน 30 วินาที) · `server/src/common/dss/dss-auth.ts` (DL75) · token ของ Dahua DSS Platform อยู่ใน middleware เท่านั้น **[Confirmed]**

---

## 2.9 Security & Reliability

| หัวข้อ | การออกแบบ |
|---|---|
| Authentication | JWT 15 นาที + refresh rotation (reuse ⇒ revoke ทั้งหมด) · Entra SSO · lockout ปรับได้ใน Settings · ระงับบัญชีตัด session ทันที (`cutAllSessions` + `session:revoked`) · `JwtAuthGuard` อ่านสถานะบัญชี บทบาท สิทธิ์ และรุ่นของ session SSO จาก DB ทุกคำขอ (`common/auth/account-access.ts`) ไม่เชื่อบทบาทใน token ⇒ ระงับ ลบ หรือเปลี่ยนบทบาทมีผลกับคำขอถัดไป (DL132) · หลังเปลี่ยนรหัสผ่าน refresh token ถูกยกเลิกทันที แต่ access token เว็บที่ออกไปแล้วใช้ได้จนหมดอายุ (≤ 15 นาที) |
| RBAC + data scope | permission ต่อ endpoint + scope ที่ query layer · action ที่ sensitive (live, talk, export) ตรวจสิทธิ์สดจาก DB (`PermissionCheckService.hasPermissionNow`) |
| API security | `ValidationPipe({whitelist, forbidNonWhitelisted})` (ยกเว้น inbound ของ Booking ที่ยอมรับ field ที่ไม่รู้จักแล้วเก็บใน raw — DL46) · rate limit ต่อกลุ่ม · CORS whitelist (ห้าม `*`) · helmet · ขนาด body จำกัด · ไม่ส่ง stack trace ใน production |
| Inbound endpoint ของ Smart Booking (DL46) | `POST /api/integration/booking/jobs` ไม่ใช้ JWT: `@Public()` + `BookingInboundAuthGuard` — HMAC-SHA256 ของ `{timestamp}.{rawBody}` (±300 s กัน replay) หรือ `X-Api-Key` · เทียบแบบ constant-time · 401 `INBOUND_AUTH_FAILED` ไม่บอกว่าผิดข้อไหน · rate limit group `booking-inbound` 600 req/min (429 + `Retry-After`) · body ≤ 256 KB (413) · `application/json` เท่านั้น (415) · IP allowlist `BOOKING_INBOUND_ALLOWED_CIDRS` (optional · ต้องตั้ง `TRUST_PROXY` ถูก) · ไม่ log secret / signature / body เต็ม (`IntegrationCallLogs` เก็บ excerpt ที่ redact ≤ 4 KB) · `api` เขียนแค่ inbox ไม่ map / ไม่แตะใบงาน |
| Device event validation | observation ต้อง map กับ `Devices.VendorDeviceId` ที่ลงทะเบียนแล้ว (ไม่รู้จัก = นับ + ทิ้ง) · เวลาอนาคตเกิน 2 นาทีปฏิเสธ · จุดที่ไม่ใหม่กว่า `DeviceState.LastFixAt` ทิ้ง · drift filter + stale-start revalidation (Part 3 §3.1 GPS ingest) |
| Secure streaming | URL vendor seal AES-256-GCM ไม่ถึง browser · allowlist host กัน SSRF · session token + idle timeout · toggle ต่อ role / ต่ออุปกรณ์ · audit ทุกการเปิดดู |
| Audit logging | `@Audit` ทุก write + การเปิดดู live/playback/export · `WorkOrderEvents` เป็น timeline ระดับธุรกิจ · partition `AuditLogs` |
| Secret management | env จาก Kubernetes Secret / vault · ไม่มี secret ใน repo · ตัวอย่างค่าของ production + รายการ env ของระบบเดิมที่ต้องลบ / เปลี่ยน: `server/.env.production.example` · `prod:check` (port `prod-readiness.ts`) ตรวจ env ก่อน deploy · ตัวแปรที่ยังมี `CHANGE_ME` = fail ทุกตัว และ `api` ไม่ boot ใน production เมื่อ `JWT_ACCESS_SECRET` / `STREAM_URL_SECRET` ยังเป็นค่าตัวอย่าง (DL132) (รวม `DSS_DRIVER=dss` + `DSS_BASE_URL` + `DSS_API_KEY` — DL75) · rotate secret ขาเข้าของ Booking ได้ (`BOOKING_INBOUND_SECRETS` ใช้พร้อมกัน 2 ตัวช่วงเปลี่ยน — DL46) |
| ข้อมูลลับใน log | log ของ server และ nginx เก็บเฉพาะ path ไม่มี query string · token ของวิดีโอ ticket ดาวน์โหลด และ ticket คู่มือกล้อง (DL135) ถูกปิดบัง · ไม่พิมพ์ค่า parameter ของ SQL และไม่พิมพ์รหัสผ่านใน URL ของ Redis (DL132) · ข้อยกเว้น: `AuditLogs.RequestPath` เก็บ query string (เห็นเฉพาะ `SUPER_ADMIN`) และ error log ของ nginx อาจมีข้อความค้นหาของ `/api/` เมื่อ upstream ล่ม |
| Idempotency | inbox unique `(Source, ExternalEventId)` — POST ซ้ำจาก Booking ⇒ 200 `duplicate` · upsert ใบงานจาก Booking job ด้วย `UQ_WO_BookingJob` + `ON CONFLICT` · API ที่เปลี่ยนสถานะรับ `Idempotency-Key` header (optional) |
| Race condition | row lock `DeviceState` ต่ออุปกรณ์ · compare-and-set (`WHERE Status = expected`) · optimistic `RowVersion` (`If-Match`) สำหรับ action ของคน · exclusion constraint |
| Duplicate event | observation ซ้ำไม่เปลี่ยน `StateSince` · GPS `ON CONFLICT DO NOTHING` · inbox dedupe · alert `DedupeKey` |
| Transaction | domain change + `WorkOrderEvents` ใน transaction เดียว · emit realtime **หลัง commit** เท่านั้น (บทเรียน `cutAllSessions` ของ reference) |
| Retry / backoff | BullMQ exponential + jitter (30s, 1m, 2m, 4m, 8m) · max 5 ครั้ง ⇒ Dead + alert · breaker (เฉพาะ read API ของ Booking) 5 failures ⇒ เปิด 2 นาที ⇒ half-open 1 probe · POST ขาเข้า: Booking retry เอง **[Assumption]** |
| Network failure recovery | level-triggered sweep (state ล่าสุดชนะ) · Booking retry POST เมื่อเราล่ม **[Assumption]** + reconcile full window รายคืน + ตอน breaker ปิด (เฉพาะเมื่อมี read API) · reconnect socket ฝั่ง client invalidate snapshot (pattern `useLivePositions`) |
| Observability | **pino structured log** (JSON) + `correlationId` ต่อ request/job (AsyncLocalStorage — ต่อยอด `common/context`) · Prometheus metrics (`/api/metrics`, ภายในเท่านั้น): sweep duration, devices online, sessions open, match results, booking inbound requests / last received, booking inbox lag, breaker state, queue depth, inbox dead · health `/api/health`, `/db`, `/redis`, `/integrations` · global exception filter (reference ไม่มี) |
