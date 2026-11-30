# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

**PSD Body worn camera** (repo `psd-bodycam-v1.0`) — a new Bodycam-only tracking and work-order system. It rebuilds the Bodycam part of the reference project `C:\Git\Internal-BodyCam` (with Dashcam and vehicles removed entirely) and links camera usage to work orders from an external **Booking** system (named **Smart Booking** in the requirements).

Requirements: `docs/requirements/2026-11-12-body-camera-requirements.md`, adopted as a whole (DL48) with two overrides: role names stay generic (no "Safety"), and GPS history + talk are Must, not Optional.

## Language policy

- Talk to the user in **Thai**, keeping technical terms in English.
- Everything under `docs/` is Thai. UI strings default to Thai (i18n th/en).
- Server log / console output is **English only** (`Logger`, `console.*`, CLI scripts, boot/config errors): Thai prints as mojibake on the Windows console. Strings that reach a client stay Thai (`AppException` messages, validation messages, alerts, role names).
- This file is in English only to save tokens.

## Current state: P0 done, P1 (devices & tracking), P3a (Booking inbound + work-order pages), part of P4 (live wall + talk + live dialogs + วิดีโอย้อนหลัง search/playback + MP4 download), the camera side of P2 (TrackingSessions engine) and the dashboard `/` implemented

- Code exists in `server/` (NestJS) and `client/` (Vite + React). P0 task plans (2026-11-20, replace the 2026-11-04 ones): `docs/superpowers/plans/2026-11-20-p0-server-foundation.md` and `2026-11-20-p0-client-completion.md`. Check the code to see which tasks are done; the plan checkboxes are not kept up to date. The client plan is done (Tasks 1–4): the users page follows the server's `availableActions` / `reservedPermissions` (matrix read-only without `roles:manage`), ผู้ใช้จาก Entra at `/entra-users`, one `<Toaster />` in `app/providers.tsx`, logout clears locally first then revokes in the background, `api` drops 401s of an older session (epoch) and times out at 15 s. Open item: `entraLink.ts` is unused until `GET /users` also returns `azureObjectId`.
- Dev environment (DL63): this local machine — PostgreSQL + Redis installed locally (new DB `bwc` / `bwc_test`, never the old system's DB), DSS middleware reached over VPN, Booking stays mock/simulator. No Azure deploy until the user says so. Entra SSO on localhost needs redirect URI `http://localhost:5173` added to the dev app registration (it currently only has the deployed `psd-bwc-frontend` domain).
- DB so far: P0 + P1 + P3a tables (`server/src/db/schema.ts`, partitioned ones in `schema.partitioned.ts`) + migrations `0000_baseline`, `0001_extensions_partitions` (`btree_gist` + `AuditLogs`), `0002_drop_departments` (DL53: no `Departments` table, no `DepartmentId` columns), `0003_reference_data` (4 roles, the 24-permission catalog + grants, `auth.*` lockout settings; generated from `server/src/common/auth/permission-catalog.ts`, kept in sync by `reference-data.int-test.ts`) `0004_refresh_replaced_at`, `0005_p1_devices` (`Devices`, `DeviceState`, `DeviceStatusHistory`, `Teams`, `TeamMembers`, `Depots`, `Alerts`) `0006_p1_tracking_custom` (`GpsLocations` partitioned by month + BRIN, `EX_TeamMembers_LeaderNoOverlap`, the 6 tracking settings), `0007`–`0011` (users / roles — DL78–DL83), `0012_p3a_booking` (`IntegrationInbox`, `IntegrationSyncState`, `IntegrationCallLogs`, `BookingJobs`, `WorkOrders`, `WorkOrderCounters`, `WorkOrderEvents`; `CK_WO_Closed` = Closed/Cancelled ⇔ `ClosedAt`; `Teams.Code` varchar(64)) and `0013_p4_live_streaming` and `0014_p4_talk` (`TalkSessions` + `UX_Talk_Device_Open` / `UX_Talk_User_Open`, setting `streaming.talk-max-seconds` 600 / 60–3600) and `0015_p4_evidence_exports` (`EvidenceExports` + 3 indexes, setting `streaming.download-max-minutes` 120 / 5–1440) and `0016_p2_tracking_sessions` (`TrackingSessions` + `UQ_TS_OpenPerDevice` / `EX_TS_NoOverlap` / `CK_TS_Window` / `CK_TS_Attached` / `IX_TS_WorkOrder` / `IX_TS_Device` / `IX_TS_Team` / `IX_TS_Unresolved`, `DeviceState.ObservationGapFrom` / `Until`, the 4 `session` settings).
- Local setup: `docs/runbooks/local-dev.md` (Thai). Swagger UI `http://localhost:3000/api/docs` (off in production unless `SWAGGER_ENABLED=true`), health `/api/health`, `/api/health/db`, `/api/health/redis` (503 when down). Unit tests that mount `AppController` need `HEALTH_STUB_PROVIDERS` from `src/test/health-stubs.ts`.
- Server P0 done so far: Tasks 1–11 of the server plan (Entra SSO `POST /api/auth/azure`: id_token verified against the tenant JWKS, account must already exist — matched by oid, else by email then linked; a password lockout does not block SSO; Entra directory / sync via Microsoft Graph: `GET /users/entra-directory`, `POST /users/sync-entra` — never creates accounts, hides SUPER_ADMIN accounts from non-SUPER_ADMIN callers; integration tests stub `fetch`, never call Microsoft; helmet + Swagger + health checks + runbook; drift guard, catalog + seed, Redis/locks/rate limit, password auth with refresh rotation + race grace + global guards, audit interceptor + `/audit-logs` + `/settings`, `/users` + `/roles` with the ADMIN / hidden-SUPER_ADMIN rules, realtime gateway `/realtime` with handshake auth (token + account still active) and `session:revoked` on suspend / delete / admin password reset). Push from any process through `RealtimeGateway.bus` (Socket.IO server in `api`, Redis emitter in `worker`). Integration tests create users with `createTestUsers` / `dropTestUsers` from `src/test/int-helpers.ts`. Real Microsoft sign-in on localhost still needs redirect URI `http://localhost:5173` in the app registration; until then use username/password (DL65). Lockout = 3 wrong passwords ⇒ 15 min, editable by SUPER_ADMIN (`auth.max-failed-logins` / `auth.lockout-minutes`). No data is ever copied from the old system (Part 4 §4.7, Q13): dev users come only from `npm run db:seed` (`admin`, `companyadmin1`, `operator1`, `viewer1`, `teamleader1`). Tables of later phases (`MatchAttempts`, `DeviceAssignments`, `Notifications`, …) are not created yet.
- P1 done (plan `docs/superpowers/plans/2026-11-23-p1-devices-tracking.md`, decisions recorded in Part 9 §9.5): one `DssClient` (`common/dss/`, `DSS_DRIVER=mock` simulator by default — 100 cameras `SIM-0001`…; `dss` = `psd-bwc-dss-services` with a per-request HS256 JWT from `DSS_API_KEY`); worker role `tracking` = `TrackingWorkerModule` (DeviceSync hourly, GpsPoll every `gps.poll-interval-seconds` with no overlap and no cap, PartitionMaintenance daily); `DeviceStatusService` is the only writer of `DeviceState` status, `GpsIngestService` of GPS rows and the snapshot; `GET /api/devices` (screen status from the DSS device list cached in Redis `cache:{db}:device-status:{id}`, fail-open), `GET /api/tracking/positions`, `GET /api/tracking/devices/:id/history` (≤ 36 h, `INVALID_RANGE`, audited — DL77); rooms `tracking` / `alerts` from DB grants at handshake; alert 13 `DEVICE_VENDOR_MISSING` → `user:{id}` of every SUPER_ADMIN. Client: `/tracking` (Leaflet + markercluster) and `/tracking/history` (Bangkok start–end date + time, ≤ 36 h across days, loads only on Show route — DL77). Device integration tests start from `resetDevices()` and assert pushes with `recordingGateway()` (`src/test/int-helpers.ts`). Tested against the real DSS over VPN on 2026-11-24 (`DSS_DRIVER=dss` in the dev `server/.env`; DSS has 1 camera, `/location` ~300 ms); the simulator cameras `SIM-*` in the dev DB were soft-deleted for that switch.
- P3a done (plan `docs/superpowers/plans/2026-11-25-p3a-booking-inbound-work-orders.md`, DL84 / DL85): `POST /api/integration/booking/jobs` — HMAC or api-key guard on the raw bytes (route-scoped 256 KB parser, `common/http/route-raw-body.ts`), v1 validation, writes only `IntegrationInbox` + `IntegrationSyncState` + `IntegrationCallLogs`, then enqueues BullMQ `booking-inbox` (`common/queue/`, `bullmq@5.81.5` / `ioredis@5.11.1`). Worker role `integration` = `IntegrationWorkerModule`: mapper v1 → `BookingJobs` projection with a version guard (different `updatedAt` wins, else numeric `version`) → teams created from `teamRef`, leader moved only while the job is checked in (DL85) → `WorkOrders` 1:1 with `WO-YYYYMM-NNNNN` (Bangkok month) + `WorkOrderEvents` → `workorder:changed` after commit. Lock order BookingJobs → Teams → TeamMembers → WorkOrders → WorkOrderCounters, all `FOR NO KEY UPDATE` (FK-safe). `InboxRetryJob` re-processes `Pending` > 1 min + `Failed` from the DB every 5 min (no Redis needed); `Dead` after 10 attempts. Read-only `GET /api/work-orders`, `/:id` (audited `VIEW_WORK_ORDER`; full `booking` only with `booking:read`), `/:id/events`; cameras come from `DeviceRefs` + the DSS status cache. Client `/work-orders` + `/work-orders/:id` (live refresh on `workorder:changed`). Not yet, by DL84: read API / breaker / `DeviceAssignments` sync (P3c), matching (sessions ↔ work orders) + alerts 10/11/12/17 + inbox retry endpoint + `booking.*` settings (P3b); the camera side of sessions is done in P2. `prod:check` fails on a `BOOKING_INBOUND_SECRETS` value shorter than 32 or containing `CHANGE_ME`.
- P4 live + talk done so far (spec `docs/superpowers/specs/2026-11-26-p4-talk-live-dialog-design.md`, DL86): live wall `/live-wall`, `LiveStreamDialog` opened from the tracking map camera card, the work-order list (camera column) and work-order detail (online cameras + `streaming:view-live` only; talk in the footer only with `streaming:talk`; closing = hang up + stop live). `POST /api/talk/sessions` `{ streamSessionToken }` → ticket + raw WS `/api/talk/ws?ticket=` (PCM16LE 8 kHz, `TalkRelay` on the api HTTP server, no-op in the worker); `POST /api/talk/sessions/:id/stop` is `@LoginOnly`. One open call per camera and per user; busy camera is reported after pressing (409 `TALK_DEVICE_BUSY` / `TALK_USER_BUSY`); revalidate 15 s; `TalkIdle` (30 s) runs in every process that loads `AppModule` (`api`, and `worker`, which imports it; not specific to worker `media`) — safe because its UPDATE only closes rows still open. `/streams/live` needs only `streaming:view-live` (the `/live-wall` page still needs `streaming:live-wall`); `/streams/sessions` and `/streams/:token/stop` are `@LoginOnly`, owner-scoped (DL87). Talk driver follows `DSS_DRIVER` (`mock` = echo, automated tests only).
- P4 วิดีโอย้อนหลัง done (spec `docs/superpowers/specs/2026-11-26-p4-evidence-playback-design.md`, DL87): `/evidence` (needs `playback:view` + `devices:read`): camera (retired included) + day (today back to 29 days, Bangkok) → segments → click plays at once. `GET /api/streams/recordings?deviceId&from&to` (live DSS `/api/v1/recording/search`, no cache, `workOrder: null` until matching (P3b)) + `POST /api/streams/playback` (`StreamingSessions.SessionType = 2`, shared per-user quota with live); both `playback:view`; media of a type-2 row needs only `playback:view`. Errors `INVALID_RANGE`, `RECORDING_NOT_FOUND`, `RECORDING_SEARCH_FAILED`, `PLAYBACK_START_FAILED`. `RecordingSegments` + recording index are NOT built (with matching, P3b). Not yet: the work-order playback button and its MP4 download (`?workOrderId=`, `workWindow`). MP4 download of a chosen range is done (next bullet).
- P4 MP4 download done (spec `docs/superpowers/specs/2026-11-27-p4-evidence-export-design.md`, DL88): `/evidence` button ดาวน์โหลด MP4 next to ดูย้อนหลัง (`evidence:export`; the file download needs `evidence:download`; `TEAM_LEADER` has neither). `GET /api/evidence-exports/policy` (`{ maxMinutes }` from `streaming.download-max-minutes`, 120), `POST /api/evidence-exports` (audited, rate limit `evidence-export` per user), `GET /:id` (client polls every 2 s), `POST /:id/download-ticket` (60 s, bound to export + user, reusable inside the 60 s; opening re-checks the user is active with `evidence:download`), `GET /download?ticket=` (`@Public`, rate limit `evidence-download` per IP, Range). Reuse across users when device + channel + exact start/end match a Queued / Processing / Ready-unexpired row (Failed / Expired never reused); retired cameras may export. Worker role `media` (`EvidenceExportWorkerModule`, queue `evidence-export`, job id `evidence-export-{Id}`): one DSS playback URL per job, fetches playlist + segments itself (every URL and redirect hop passes the stream host allowlist) and pipes the segments into ffmpeg stdin (no segment files); ffmpeg copies the video and converts audio to AAC (`-c:v copy -c:a aac`, `FFMPEG_PATH` or PATH) into a temp dir, then SHA-256, copy to `.part` and atomic rename under `STORAGE_LOCAL_DIR/evidence` (on-disk name always ends `_{exportId}.mp4`; the row's `FileName` stays the clean name), Ready for 24 h after `CompletedAt`. `EvidenceCleanup` every 60 s (expired files, stale `.part`, Processing rows older than timeout + 5 min ⇒ Failed, Queued rows older than 2 min re-added to the queue; the queue keeps no finished jobs). A Ready row whose file is missing becomes Expired (404 `EXPORT_EXPIRED`). On worker start Processing rows older than the timeout fail and Queued rows are re-enqueued; graceful shutdown aborts running exports and marks them Failed. `ErrorMessage` is short Thai; ffmpeg detail goes to the English log. Errors `INVALID_RANGE`, `EXPORT_NOT_FOUND` / `EXPORT_NOT_READY` / `EXPORT_EXPIRED` (404). `WorkOrderId` stays null and there is no `TrackingSessionId` until matching (P3b). Not yet: download from the work-order dialog.
- P2 camera-side session engine done (spec `docs/superpowers/specs/2026-11-30-p2-session-engine-design.md`, DL89 / Q65, scope A: camera sessions only, no matching): worker `tracking` runs `SessionSweep` (`modules/sessions/`) every 30 s after the previous round ends, under lock `session:sweep` via `RedisLockService.withLock` (pauses while Redis is down, like GpsPoll), over every `Devices` row in `Id` order, one transaction per device (`DeviceState` `FOR UPDATE` → `TrackingSessions`), time from DB `now()`; off with `SESSION_SWEEP_ENABLED=false`. Pure `decide()` implements rules 1, 2 (open + base), 3, 4, 4a, 5, 5a, 7, 9, 12: open at `max(StateSince, end of a long gap, last EndedAt)` after online ≥ `camera.activation-debounce-minutes`, and when the last EndedAt is later than `StateSince` (camera stayed online across that close) also at the end of any stored gap that ended after it, whatever its length; rule 5a fires for a long gap that ends after `StartedAt` (a segment that started inside it is discarded); rules 4a / 5a apply the offline / unknown rules to recorded facts (`DeviceStatusHistory` OFFLINE spans since `StartedAt`, and `DeviceState.ObservationGapFrom` / `Until`, written by `applyObservations` in the same UPDATE when the old `LastObservedAt` was older than `status.unknown-after-seconds`, latest gap only) so a paused sweep, Redis outage or worker restart gives the same result; candidate close times compete (earliest wins, ties 1, 4a, 5a, 4, 5); the `session.max-segment-hours` cap applies to every close; rules 7 / 9 only while ONLINE; a close at or before the last segment's start discards that segment (still pushes `session:closed`); `atBase` without a fresh fix keeps the previous classification; `EndReason` 10 `DeviceDeactivated` (Maintenance counts as active). Pushes `session:opened` / `session:closed` to room `tracking` after commit (`teamId` / `workOrderId` null). `TeamId` / `WorkOrderId` stay null and the sweep never touches `WorkOrders`. Proof tool: `npm run sessions:verify -- (--device <code>... | --all) [--from --to]` (rules V1–V7 with 60 s slack; a reopen after a `StatusUnknown` close passes V2 / V4 only at the stored gap end, or, when that gap was overwritten, at least `session.unknown-max-minutes` after the close of the immediately preceding session with no ONLINE row between; `session.unknown-max-minutes` × 60 ≥ `status.unknown-after-seconds` is enforced on PATCH; exit 0 PASS, 1 violation, 2 bad args, 3 runtime error; times need `Z` or an offset); live camera test steps in runbook §9.2. Not yet: matching, rules 6 / 8 / 10 / 11, the WO pass (`NeedsReview` / `SafetyTimeout`), `RecordingSegments` + recording index, alerts `CAMERA_ACTIVE_NO_TEAM` / `RECORDING_OUTSIDE_WORK` (all wait for P3b / the Booking spec).
- Dashboard `/` done (spec `docs/superpowers/specs/2026-12-01-dashboard-design.md`, DL90 / Q66): `GET /api/dashboard/overview` (`dashboard:view`, scope `all`, deliberately NOT `@Audit`ed: read-only, polled every 60 s) in `server/src/modules/dashboard` returns `{ generatedAt, cameras, activeSessions, workOrders, usage }`. Cameras exclude deleted and retired (`Status` 4) and take their state from the DSS display-status cache, fail-open (if the DSS lookup fails the existing status data is used; every camera counts as unknown only when Redis / settings / DB fail); `activeSessions` = open `TrackingSessions` with an `idleOrCharging` flag; work orders: planned = Status 6 with `PlannedStartAt` today, open = Status 1, closed / cancelled = Status 2 / 3 with `ClosedAt` today; `usage` = 7 Bangkok days oldest first from the pure `usageByDay` (IdleOrCharging excluded, open sessions counted to now) + top 5 cameras (per-camera `sessions` counts distinct sessions; a session crossing Bangkok midnight counts once). The overview is memoised in `DashboardService` (single-flight + 5 s cache, response is user-independent). Client `features/dashboard/`: panels for camera status, in use now (ดูสด only for online cameras + `streaming:view-live`), work orders today, 7-day usage (plain SVG/CSS bars, no echarts) and top cameras; refresh every 60 s + button + `session:opened` / `session:closed` / `workorder:changed` debounced 2 s; camera cards link to `/tracking` (need `tracking:view`; the "in use" card is not a link) and only the open work-order count links to `/work-orders?status=1` (`work-orders:read`; the other counts are today-only while the tabs are all-time); a hidden tab invalidates without refetching and events get 0-2 s jitter. `HomeRoute` shows it for users with `dashboard:view`, others still redirect to their first menu. Not yet (P3b): sessions awaiting match, match rate, integration status panel, alerts panel (waits for P3b: camera alerts + notifications page).
- The design source of truth is **`docs/blueprint/`**. Read the relevant Part before designing or implementing anything:

| Part | Use it for |
|---|---|
| `README.md` | Summary, glossary, the recommended architecture/schema/plan |
| `01-existing-system-analysis.md` | What to reuse / refactor / remove / rebuild from the reference, with real paths |
| `02-system-architecture.md` | Modules, process roles, dependency rules, failure isolation, security |
| `03-business-workflows.md` | Session lifecycle, `decide()` decision table, matching algorithm, Booking-driven status, Settings keys |
| `04-database-design.md` | **Canonical names** for tables, columns, enums, constraints and indexes, plus retention and migration strategy |
| `05-api-design.md` | REST endpoints, error codes, the Booking inbound endpoint, team-leader mobile API, Socket.IO events, alert types, permission matrix |
| `06-frontend-architecture.md` | Folder structure, routes, screens, component reuse, status→tone mapping |
| `07-integration-strategy.md` | Booking push contract v1 (inbound endpoint, auth, responses), inbound mapper, optional read API, inbox, retry, idempotency, Confirmed vs Assumption |
| `08-implementation-roadmap.md` | Phases P0–P6 with dependencies and acceptance criteria |
| `09-risks-open-questions.md` | Risks, the Booking checklist, and the **decision log §9.5** (user decisions DL1–DL60) |

- Implement in roadmap order.
- P3c (Smart Booking go-live: agreed contract/auth, `smart-booking` mapper if their body is not our v1, optional read API adapter) is blocked until the Booking team provides a spec. Until then, build on our v1 contract, the `booking-simulator` and the `mock` driver (DL25, DL46).
- Once code exists, code is the truth. When docs disagree with code, fix the docs.

## Reference project (read-only)

- `C:\Git\Internal-BodyCam` is **reference only. Never create or modify files there** (user requirement). Reading it is fine.
- Its `CLAUDE.md` is about 400KB. Read it by offset or grep, never whole.
- Its code is more reliable than its docs.
- Main things to port (details and paths in Part 1 §1.5):
  - Server: `server/src/common/*`, `modules/auth`, `modules/realtime`, the GPS pipeline (`modules/tracking/tracking.service.ts`, `modules/scheduler/gps-poll.service.ts`), DSS providers, `modules/streaming` and `modules/talk`.
  - Client: `client/src/styles/tailwind.css` (OKLCH tokens), `client/DESIGN.md`, `components/ui`, `components/command-center`, the app shell, `lib/apiClient.ts`, `features/evidence` (DL36), `features/users/EntraUsersPage.tsx` (DL53).
- Its `scheduler/camera-session.service.ts` is the **anti-pattern** being replaced: a pseudo work order plus reserved seed rows, `.limit(100)` with no `ORDER BY`, and a reopen loop.
- The old system deployed in K8s `team3` is `C:\Git\psd-bwc-frontend` + `C:\Git\psd-bwc-web-backend` (Azure DevOps), with the same `src/` as the reference. It has no real users, and this system **replaces it in place** (DL60): it can be scaled to 0 now, and `server/` / `client/` replace those repos' content so the existing Azure pipelines, Harbor, gitops and Deployment/Service names are reused. Use a **new database**: the old DB's `drizzle.__drizzle_migrations` and table names clash with ours.
  - **This repo is the source of truth.** The Azure repos are only the pipeline input: the user copies committed files of `server/` / `client/` there themselves when deploying, keeping the Azure repos' own `azure-pipelines.yml`, `sonar-project.properties` (and the backend's `.dockerignore`). Never edit the Azure repos; change code here.

## Commands

Server (`cd server`, NestJS):
- `npm run start:api:dev` / `npm run start:worker:dev` — two entry points, `main.api.ts` and `main.worker.ts`
- `npm run lint` / `npm run typecheck`
- `npm test` — Vitest unit tests, `src/**/*.test.ts`
- `npm run test:int` — integration tests, `src/**/*.int-test.ts`, run serially. The test DB comes from `DATABASE_URL_TEST`, or `DATABASE_URL` + `_test`; its name must end in `_test`. `npm run db:prepare:test` creates it and runs the migrations.
- `npm run ci` — lint + typecheck + unit + integration
- `npm run db:generate` (custom SQL: `npm run db:generate -- --custom --name=<name>`) / `npm run db:migrate` — drizzle-kit
- Single test: `npx vitest run path/to/file.test.ts -t "test name"` (integration: add `--config vitest.integration.config.ts`)
- `npm run db:seed` (`src/db/seed.ts` → `dev-seed.ts`) — dev only (refuses `NODE_ENV=production`), run after `db:migrate`; re-running resets the demo accounts. Passwords: `SEED_ADMIN_PASSWORD` / `SEED_DEMO_PASSWORD` (fallback `Admin@12345` / `Demo@12345`).
- `npm run booking:simulate -- <new|checkin|checkout|cancel|duplicate|out-of-order|bad-signature|burst|demo> [--job --camera --team --leader --url --count --dry-run]` — dev stand-in for Smart Booking; signs with the first `BOOKING_INBOUND_SECRETS` from `server/.env` and POSTs to the running api (runbook §9.1). `demo` = 3 jobs on camera `1000027`, team `TEAM-DEMO`, leader `BK-EMP-0002` (`teamleader1` after `db:seed`).
- `coverage` / `test:ci:full` (`scripts/ci-coverage.js`) are in `package.json` but the script does not exist yet.

Client (`cd client`, Vite):
- `npm run dev` / `npm run build` (typecheck + vite build) / `npm run typecheck` / `npm run lint` / `npm test`

## Architecture (big picture)

**Process model**
- NestJS **modular monolith**. Two process types come from one codebase: `api` and `worker`.
- The worker is split by `WORKER_ROLES=tracking,integration,media`, so roles can become separate pods later without code changes.
- Redis provides the Socket.IO adapter/emitter, locks, rate limiting, BullMQ queues, the circuit-breaker state and the screen camera-status cache (DL45). It is not a general data cache: external data is projected into PostgreSQL.

**Two paths that must stay isolated**
- *Real-time path*: DSS (GpsPoll) → `device-status` → `DeviceState` (internal, feeds the session engine) and `gps:batch` → Socket.IO. It **never calls Booking**.
  - No `device:status` push (DL35): screens that show camera status fetch it from DSS on open (`api` → DSS middleware), through a Redis cache `device-status:{deviceId}` with TTL `status.display-cache-seconds` = 10s, fail-open to DSS when Redis is down (DL45). Other events (`gps:batch`, `session:*`, `workorder:changed`, `alert:new`, …) stay.
- *Booking path*: Smart Booking **POSTs** jobs to `POST /api/integration/booking/jobs` (`api` process: HMAC or API-key guard, DTO check, insert raw into `IntegrationInbox` with `Channel = 1 Push`, reply `202 accepted` / `200 duplicate`) → queue `booking-inbox` → inbox processor (worker `integration` role) maps with `BookingInboundMapper` (`v1` | `smart-booking`) → `BookingJobs` (local projection) + its `WorkOrders` row (1:1 upsert, DL33) → queue `matching` attaches sessions.
  - **Push, not pull (DL46, replaces DL31)**: no change feed, no 2-min polling, no `Cursor`. The api never maps or writes `BookingJobs` / `WorkOrders` itself.
  - Optional read API only if Booking offers one: `BookingProvider` (`none` | `mock` | `http`, default `none`) for per-job refresh and a nightly reconcile. The circuit breaker covers only these outbound calls. `csv` import is a manual fallback.
  - Jobs carry DO / SH numbers (`BookingJobs.DoNo` / `ShNo`, meaning still an Assumption) for display and search only, plus check-in / check-out times.
  - Lost POSTs are invisible to us: rely on Booking retries, alert `BOOKING_INBOUND_SILENT`, and the optional reconcile.
  - A POST we received is never lost: its raw body stays in `IntegrationInbox.Payload`. Rows that end `Dead` (10 failed attempts) are reprocessed from that payload, never by asking Booking to resend (DL54): automatically after `re-resolve` and by a daily 03:00 job (rows ≤ 7 days old, `Attempts` reset), or by the SUPER_ADMIN's "ประมวลผลใหม่" button on alert `INTEGRATION_DEAD_LETTER` → `POST /integration/inbox/:id/retry` (`settings:manage`).
  - Matching reads only the projection; it never calls the Booking API live.
  - No write-back, no `IntegrationOutbox`. Booking links to us via `/work-orders/by-booking/{externalJobId}`.
  - `booking-integration` must not import `sessions` or the `work-orders` matcher; matching is handed over through the queue `matching` only. Single exception (Part 2 §2.4 rule 1): the inbox processor calls the `work-orders` writer to upsert the `WorkOrders` row in the same transaction as the projection.
  - Teams come from Booking (DL53, **[Assumption]** that every job carries team + leader refs): in the same transaction the inbox processor creates a `Teams` row for an unknown `teamRef` and moves the active leader in `TeamMembers` to the employee matched by `leaderRef` (`Users.BookingEmployeeRef`). There is no team management screen.

**Core domain**
- `TrackingSessions` record observed camera use. `WorkOrders` come **only from Booking** (DL33): one per `BookingJobs` row, `BookingJobId` NOT NULL. **This system never creates a work order**, and there are no pseudo work orders.
- A session is one camera continuously on, attached to 0..1 work order. One work order holds many sessions; one Booking job maps to one work order.

**Session engine** (`sessions` module, worker `tracking` role)
- Runs as a level-triggered sweep every 30s over **all** devices, ordered by `Id`.
- For each device it locks `DeviceState` with `SELECT … FOR UPDATE`, runs a pure `decide()`, then applies the result. Time comes from the DB `now()`.
- It is the **only writer of session lifecycle** (open, close, split).
- Global lock order: `DeviceState` (by `DeviceId` ascending) → `WorkOrders` (by `Id` ascending) → `TrackingSessions`.

**Device status**
- UNKNOWN is computed from how stale `LastObservedAt` is. **Never write null on a reconnect or worker restart.**
- Camera status comes only from GpsPoll: DSS `/location` returns GPS + online/offline in one call (DL32). No StatusPoll, no BRMS MQ (DL30), no device webhook. `StateSource` values 1, 3 and 4 stay reserved.
- "Camera on" comes from platform status, not GPS: most cameras have no GPS fix indoors.
- DSS middleware = `psd-bwc-dss-services` (FastAPI). It calls the **Dahua DSS Platform** (Dahua's camera VMS) and keeps the DSS tokens; HLS goes through its `/proxy`.
- `Devices` are created/updated only by the worker job `DeviceSync` (DSS device list + `device-sync.plan.ts`, on start + hourly; never deletes, sets `VendorMissingSince` + alert `DEVICE_VENDOR_MISSING`). No device CRUD, manual sync, retire or per-device streaming toggle screen (DL53).

**Work order status follows Booking**
- There are **no departments** (DL53, replaces DL38): no `Departments` table, no `DepartmentId` column anywhere, no Booking `departmentRef`.
- Statuses: `Planned` (synced, no check-in yet, DL37) → `Open` (check-in) → `Closed` (check-out, `BookingCheckout`); a new check-in reopens; a Booking cancel sets `Cancelled`.
- There is **no human close, reopen, link, unlink, merge or void** in this system.
- Open work orders with no check-out get the `NeedsReview` badge 36h after check-in (no alert) and close after 7 days (`SafetyTimeout`). `Planned` ones close only when Booking says so.
- `NeedsReview` is only an info badge, with no alert. There is no review queue and no SLA.
- Alerts are about cameras and video, not work-order management (DL58): web users get only `CAMERA_ACTIVE_NO_TEAM` and `RECORDING_OUTSIDE_WORK` (≥ 30 min); `SUPER_ADMIN` keeps the integration / device alerts. Alerts have "รับทราบ" and "ปิดเรื่อง" (DL57).

**Unmatched sessions (DL33)**
- No candidate, or several candidates ⇒ the session stays `AwaitingMatch` (or `NoTeam`). No work order is created.
- It re-matches automatically when Booking data changes (`matching.rematch`, within `booking.rematch-horizon-hours`).
- No manual link, no human classify, no review queue. Video of a camera without a work order is played back on วิดีโอย้อนหลัง, which searches per camera + day (DL59), and watched live on the live wall while online.

**Matching** (automatic only)
- Order: `BookingJobs.DeviceRefs` first, then the team ref, then the team-leader ref. Exactly one winning candidate ⇒ attach.
- **Camera↔job/team binding comes only from Booking.** There is no screen to bind cameras in this system.
- Every decision is recorded in `MatchAttempts`.

**Charging at base**
- A camera at a depot is not work: the system sets `Classification = IdleOrCharging` on its session. Detection uses the `Depots` radius plus the latest GPS fix.
- The vendor has no charging state.
- There is no depot screen in the first phase (DL53), so `Depots` stays empty in production and this rule does not fire yet (dev seed has mock depots).

**Evidence storage (DL34)**: exported MP4 files go to a local-disk PVC (`STORAGE_DRIVER=local`) shared by `api` and `worker-media`, and are deleted after 24h (`EvidenceCleanup`). No MinIO / object storage. Source video stays on the Dahua DSS Platform.

**Invariants live in the DB** (partial uniques, exclusion constraints, CHECKs):
- `UQ_TS_OpenPerDevice` and `EX_TS_NoOverlap`
- `UQ_WO_BookingJob` (plain unique; `BookingJobId` NOT NULL)
- The exclusion constraints need `btree_gist`.
- Removed enum values (e.g. WO `Voided` / `Merged`, `NoBookingData`, `MappingIssues` 1 `UnknownTeamRef` / 6 `UnknownDepartmentRef`) stay reserved: never reuse their numbers.

Emit realtime events **only after commit**.

## Conventions

**Code comments: banned (user rule, 2026-11-30)**
- No comments in code, 99.99% of the time. Names, types, small functions and tests carry the meaning; when code needs a comment to be understood, rename or restructure it instead.
- Applies to everything under `server/` and `client/`: source, tests, scripts, CSS, config files written in code (`*.ts`, `*.tsx`, `*.js`, `*.mjs`, `*.css`). It does not apply to `docs/`, `*.md`, `.env*.example` (they document settings), generated files, or the SQL migrations in `server/drizzle/` (applied files stay byte-identical).
- Allowed only (the 0.01%): tool directives that change behaviour (`eslint-disable-next-line <rule>`, `@ts-expect-error`, `/// <reference …>`, `/* @vite-ignore */`), the drizzle SQL marker `--> statement-breakpoint` in migrations, and a single line naming an external fact that no code can express (a vendor quirk, a spec clause) when a well-named constant or function cannot carry it.
- No commented-out code, no TODO / FIXME notes (track them in the plan or the blueprint), no JSDoc on DTOs or controllers (Swagger descriptions are not required), no section banners.
- Every implementer brief and every review checks this rule; a new comment is a review finding.

**Database**
- Tables and columns are PascalCase and quoted.
- Primary keys are `bigint` identity, serialized as strings in JSON.
- Timestamps are `timestamptz` in UTC and displayed in Asia/Bangkok.
- Enums are `smallint`, append-only: never renumber them.
- JSON columns use `jsonb`.
- Soft delete applies to master data only.
- `GpsLocations` and `AuditLogs` are partitioned by month. They are declared in `schema.partitioned.ts`, which is kept outside drizzle-kit's schema path, and their DDL is written as custom SQL.
- Dev phase (until the first production go-live, DL50): DB data is disposable. Migrations may be edited, squashed or regenerated, and the DB dropped and recreated. After go-live, migrations are append-only.
- The same DB also holds schema `dss` (table `dss."RequestLogs"`). The DSS middleware (`psd-bwc-dss-services`, env `REQUEST_LOG_DATABASE_URL`) creates and writes it, and re-creates it after a DB reset. It is not one of our tables and Nest never reads it. drizzle-kit leaves it alone because `drizzle.config.ts` has no `schemaFilter` (so only `public` is managed). Never add `dss` to a `schemaFilter`, or push/generate will offer to drop it. See `04-database-design.md` §4.4 I.

**API**
- Prefix is `/api`. All JSON is camelCase.
- List responses use the envelope `{ data, page, pageSize, total }`.
- Errors are `{ statusCode, code, message, details?, correlationId }`.
- Status codes:
  - out of data scope = **404**
  - state conflict = 409
  - `If-Match` / `RowVersion` mismatch = 412
- `availableActions` are computed on the server.

**Access**
- Roles are `SUPER_ADMIN`, `ADMIN`, `OPERATOR` and `VIEWER` (web), plus `TEAM_LEADER` (mobile only, DL47). Never add "Safety" to role names (DL48).
  - `SUPER_ADMIN`: super admin for our dev/ops team, not a customer role (DL55). Bypasses permission and scope checks (still audited). Customer-facing material (Paper brief, diagrams) shows only the 4 customer roles and never the SUPER_ADMIN-only pages (audit log, system settings).
  - `ADMIN` (DL51): company admin, scope `all`, no bypass. Has `OPERATOR`'s permissions plus `org:manage`, `users:read`, `users:manage`. Manages users of every role except `SUPER_ADMIN`. `SUPER_ADMIN` accounts are hidden from every non-`SUPER_ADMIN` caller (DL55): `GET /users`, the Entra page, the employee account picker and `GET /roles` leave them out, and `/users/:id` on an `SUPER_ADMIN` account returns 404. Assigning role `SUPER_ADMIN` ⇒ 403 `SUPER_ADMIN_ACCOUNT_PROTECTED`. Can never hold the `SUPER_ADMIN`-reserved permissions (`audit:view`, `settings:manage`, `roles:manage` — DL53); granting them to any non-`SUPER_ADMIN` role ⇒ 400 `PERMISSION_RESERVED_FOR_SUPER_ADMIN`. Enforce both in the service, not only in the UI.
  - `OPERATOR` replaces the reference's Supervisor and Dispatcher roles (the requirement's department/division manager). It monitors (map, live wall, live dialogs from work orders and the map, talk in every live view — DL62), plays back / exports evidence and acks alerts. It has no link, classify, review or team-management duties (DL33, DL53).
  - `TEAM_LEADER`: field team leader. The mobile app is for this role only: live of their own camera + Booking job details (`/mobile/me`, `/mobile/jobs`, `/streams/live`). No web UI, no playback, GPS, camera-status or user management. Check-in / check-out still happens in the Booking app.
  - Team leaders log in with Entra SSO if they have an Entra account, otherwise with username/password like the reference (`/auth/login`, lockout, refresh rotation) (DL49).
  - The mobile app is built by our own team. Live + job details is the starting scope; the team may add or remove features by adding `/api/mobile/*` endpoints and `TEAM_LEADER` permissions through a data migration (DL49).
- Scope levels are only `all` (every web role: `SUPER_ADMIN`, `ADMIN`, `OPERATOR`, `VIEWER`) and `team` (`TEAM_LEADER`: the team the user's employee currently leads; jobs by `BookingJobs.TeamId` / `LeaderUserId`, cameras of that team or in its open jobs' `DeviceRefs`). No `department` scope (DL53).
- The permission catalog has exactly 24 codes (DL53, Part 5 §5.7). Removed: `sessions:read`, `teams:read`, `teams:manage`, `devices:manage`, `devices:sync`, `integration:view`, `integration:manage`.
- Socket.IO rooms: `org`, `user:{id}`, `tracking` (needs `tracking:view`), `alerts` (needs `alerts:view`), `team:{id}`. No `dept:*` rooms.
- Every endpoint needs `@RequirePermission` + `@Audit` and applies data scope at the query layer.

**Reference data**
- Permissions, roles and Settings ship only through **idempotent data migrations**. Seed is for dev only.
- Adding a setting means updating `SETTING_DEFAULTS` + `SETTING_BOUNDS` + a data migration.

**Retention**: GPS 3 months · work orders 3 months · audit log 12 months · no archive.

**Frontend**: keep the reference design system (OKLCH tokens and the `client/DESIGN.md` rules). Use a real `/work-orders/:id` route, not the reference's `?open=` dialog.
- UI text (web and mobile) never names the data source (DL64): no "จาก / โดย / ใน Booking" or "Smart Booking" in statuses, titles, descriptions, reasons or alerts — e.g. WO `Cancelled` = "ยกเลิก", `AwaitingMatch` = "รอข้อมูลใบงาน", panel "ข้อมูลงาน". Only reference-number labels keep the word: "เลข Booking", "รหัสอ้างอิง Booking" and the search hint "เลขใบงาน / Booking / DO / SH". Code and blueprint names (`Booking*`) stay.
- The web menu is exactly 11 items in 4 groups (DL53, replaces the DL36 main menus):
  - ภาพรวม: แดชบอร์ด `/`
  - ปฏิบัติงาน: ภาพสดหลายจอ `/live-wall`, ใบงาน `/work-orders` (+ `/work-orders/:id`), วิดีโอย้อนหลัง `/evidence` (the old หลักฐาน page), แผนที่ติดตาม `/tracking`, ประวัติเส้นทาง `/tracking/history`
  - ผู้ใช้และสิทธิ์: ผู้ใช้ระบบ `/users`, ผู้ใช้จาก Entra `/entra-users` (port of the reference page: `GET /users/entra-directory`, `POST /users/sync-entra` `{ dryRun, matchByUsername? }`, create accounts from Entra rows one by one or in bulk with one role; needs `users:manage`; `ADMIN` cannot assign `SUPER_ADMIN`)
  - ระบบ: แจ้งเตือน `/notifications`, ประวัติการใช้งาน `/audit-logs`, ตั้งค่าระบบ `/settings`
- Removed, menus and code (DL53): departments, Bodycam device pages, teams, depots, the integration status page (only `SUPER_ADMIN` alerts + the stale banner remain), tracking sessions, the `/recordings` route (per-camera playback now lives in วิดีโอย้อนหลัง, DL59), the per-camera Live menu, `/booking-jobs`.
- ใบงาน `/work-orders` = table of Booking work orders (status tabs, the job's cameras with a live button when online, a playback button for checked-in jobs only, whose dialog lists only recordings inside the job's `workWindow`, DL59). `VIEWER` is read-only.
- วิดีโอย้อนหลัง `/evidence` = per-camera search (DL59): pick a camera + day (≤ 24h per search) → every recorded segment, each tagged with its work order (from that camera's attached session) or "ไม่ผูกใบงาน" → playback / MP4 download; needs `playback:view`. The work-order dialog (ใบงาน list and detail) lists only segments inside the job's `workWindow` (Booking check-in → check-out, computed by the server) and clips playback to it; the "อยู่ในช่วงใบงาน" badge is gone. Reuse an export with the same device + channel + exact start/end that is queued, processing or ready and unexpired.

## Editing the blueprint

- Use the names from Part 4. A change that renames or adds a table, column, enum, permission, setting or alert must be applied to **every Part that mentions it**, including the README summary.
- Mark every fact about Booking as **[Assumption]** or **[Confirmed]**.
- Record each user decision in Part 9 §9.5 with its Q number.
- After editing diagrams, check that every Mermaid block still parses with Mermaid 11.
