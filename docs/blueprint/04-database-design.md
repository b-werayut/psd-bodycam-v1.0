# Part 4 — Database Design

> เอกสารนี้เป็น **แหล่งอ้างอิงหลักของชื่อตาราง / คอลัมน์ / enum** — Part อื่นใช้ชื่อตามนี้
> Engine: **PostgreSQL 16** · ORM: **Drizzle ORM 0.45 + drizzle-kit** · driver: postgres.js (เหมือน reference)

---

## 4.1 หลักการออกแบบ (Design Decisions)

| # | Decision | เหตุผล |
|---|---|---|
| D1 | คง convention ของ reference: ตาราง/คอลัมน์ **PascalCase (quoted)**, PK `bigint GENERATED ALWAYS AS IDENTITY`, `timestamptz` (UTC), enum = `smallint` append-only | port โค้ดจาก reference ได้ตรง (`server/src/db/schema.ts`, `scope.predicates.ts`) · ทีมคุ้นเคย |
| D2 | **JSON ใช้ `jsonb`** (reference ใช้ `text`) | query/index ได้, validate ได้ |
| D3 | **แยก observed fact ออกจาก business record**: `TrackingSessions` = กล้องถูกใช้งานจริง · `WorkOrders` = ใบงานธุรกิจ | แก้ design smell pseudo work order (`WorkType = 5` + `CAM-AUTO`/`SITE-CAM`) ของ reference |
| D4 | **ใบงานมาจาก Booking เท่านั้น**: `WorkOrders.BookingJobId` → `BookingJobs` (projection ของงานที่ Smart Booking POST เข้ามา — DL46) · **NOT NULL** · unique = 1 Booking ↔ 1 WO · WO สร้าง/อัปเดตโดย inbox processor เท่านั้น (DL33) | WO มี PK / เลขใบงาน / timeline ของตัวเอง · matching ไม่ต้องเรียก API สด · session ที่ match ไม่ได้รอข้อมูล Booking โดยไม่สร้างใบงาน |
| D5 | เก็บข้อมูล Booking **เท่าที่ต้องใช้ match + แสดงผล** + `Raw jsonb` สำหรับ audit/debug | หลีกเลี่ยง duplicate ข้อมูล Booking โดยไม่จำเป็น · ลด PDPA exposure |
| D6 | **Invariant บังคับที่ DB**: partial unique, exclusion constraint (`btree_gist`), CHECK | race condition ระหว่าง API/worker ไม่สามารถสร้างข้อมูลผิด invariant ได้ แม้ logic มี bug |
| D7 | Hot state แยกตาราง: `DeviceState` (อัปเดตทุก poll) ออกจาก `Devices` (master) | ลด row churn / lock contention บน master |
| D8 | Soft delete เฉพาะ **master data** (Users, Teams, Devices) · fact/log tables **ไม่มี soft delete** (ใช้ status เช่น `Cancelled`) | ประวัติหลักฐานต้องไม่หาย |
| D9 | ไม่มี `CompanyId` (บริษัทเดียว) และ**ไม่มีแผนก** (ระบบใช้กับฝ่าย จป. ฝ่ายเดียว — DL53 ตัด `Departments` และคอลัมน์ `DepartmentId` ทุกตาราง) · scope มี 2 ระดับ: `all` (ทุก role web) และ `team` (`TEAM_LEADER` บนแอปมือถือ = ทีมที่ตนเป็นหัวหน้า active ผ่าน `TeamMembers.UserId` → `TeamMembers` — DL47) | ตัดปัญหา `CompanyId = null` 3 ความหมายของ reference · scope `team` คำนวณจากข้อมูลที่มีอยู่ ไม่ต้องเพิ่มคอลัมน์ |
| D10 | `GpsLocations` และ `AuditLogs` **partition รายเดือน** · retention = `DROP PARTITION` | แทน batched ctid DELETE ของ reference (`retention.service.ts`) |
| D11 | เลขใบงานจาก **counter table** (`WorkOrderCounters`) แบบ atomic upsert | แทน `SELECT max + 1` + retry ของ reference |

Extensions ที่ต้องมี: `btree_gist` (exclusion constraint) — ถ้า managed Postgres ไม่อนุญาต ดู fallback ใน 4.6

---

## 4.2 ERD

> ฉบับ draw.io (ทุกตาราง ทุกคอลัมน์ + เส้นความสัมพันธ์): `docs/diagrams/database-erd.drawio` — หน้า 1 ภาพรวม PK/FK · หน้า 2–4 รายละเอียดตามกลุ่มเดียวกับ §4.2.1–4.2.3 · ใช้นำเสนอลูกค้า จึงไม่มีโน้ตภายใน/สถานะ phase

### 4.2.1 Organization, Teams, Devices

```mermaid
erDiagram
  Roles ||--o{ Users : has
  Roles ||--o{ RolePermissions : grants
  Permissions ||--o{ RolePermissions : "granted by"
  Users ||--o{ UserDevices : registers
  Users ||--o{ RefreshTokens : holds
  Users ||--o{ PushTokens : holds
  Users ||--o{ AuthCodeRequests : requests
  Teams ||--o{ TeamMembers : has
  Users ||--o{ TeamMembers : "member as"
  Teams ||--o{ DeviceAssignments : "assigned camera"
  Devices ||--o{ DeviceAssignments : "assignment history"
  Devices ||--|| DeviceState : "hot state"
  Devices ||--o{ DeviceStatusHistory : transitions

  Users {
    bigint Id PK
    varchar Username UK
    varchar AzureObjectId UK
    varchar Phone
    varchar BookingEmployeeRef UK
    varchar EmployeeCode UK
    bigint RoleId FK
    smallint Status
  }
  Teams {
    bigint Id PK
    varchar Code UK
    varchar BookingTeamRef UK "map to Booking"
  }
  TeamMembers {
    bigint Id PK
    bigint TeamId FK
    bigint UserId FK
    smallint Role "1 Leader 2 Member"
    timestamptz ValidFrom
    timestamptz ValidTo "null = active"
  }
  Devices {
    bigint Id PK
    varchar DeviceCode UK
    varchar VendorDeviceId UK
    smallint Kind "1 Primary 2 Spare"
    smallint Status
  }
  DeviceState {
    bigint DeviceId PK
    smallint PlatformState
    timestamptz StateSince
    timestamptz LastObservedAt
    timestamptz LastFixAt
  }
  DeviceAssignments {
    bigint Id PK
    bigint DeviceId FK
    bigint TeamId FK
    smallint Kind "1 Primary 2 Temporary"
    timestamptz ValidFrom
    timestamptz ValidTo
  }
  DeviceStatusHistory {
    bigint Id PK
    bigint DeviceId FK
    smallint ToState
    timestamptz ObservedAt
  }
```

### 4.2.2 Tracking, Work Orders, Booking

```mermaid
erDiagram
  Devices ||--o{ TrackingSessions : produces
  Teams ||--o{ TrackingSessions : "attributed to"
  WorkOrders ||--o{ TrackingSessions : contains
  TrackingSessions ||--o| TrackingSessions : "split from"
  Teams ||--o{ WorkOrders : performs
  BookingJobs ||--|| WorkOrders : "1:1 created by inbox processor"
  WorkOrders ||--o{ WorkOrderEvents : history
  TrackingSessions ||--o{ MatchAttempts : evaluated
  BookingJobs ||--o{ MatchAttempts : "chosen in"
  Teams ||--o{ BookingJobs : "resolved team"
  Devices ||--o{ GpsLocations : reports
  Devices ||--o{ RecordingSegments : records

  TrackingSessions {
    bigint Id PK
    bigint DeviceId FK
    bigint TeamId FK
    bigint WorkOrderId FK "nullable"
    timestamptz StartedAt
    timestamptz EndedAt "null = open"
    smallint MatchState
    smallint EndReason
  }
  WorkOrders {
    bigint Id PK
    varchar WorkOrderNo UK
    smallint Status
    bigint BookingJobId FK "not null, unique"
    bigint TeamId FK
    timestamptz OpenedAt
    timestamptz ClosedAt
  }
  BookingJobs {
    bigint Id PK
    varchar SourceSystem
    varchar ExternalJobId UK
    varchar DoNo "DL46"
    varchar ShNo "DL46"
    smallint Status
    varchar BookingTeamRef
    bigint TeamId FK "resolved"
    timestamptz PlannedStartAt
    timestamptz PlannedEndAt
    jsonb Raw
  }
  MatchAttempts {
    bigint Id PK
    bigint TrackingSessionId FK
    smallint Result
    bigint ChosenBookingJobId FK
    jsonb Candidates
  }
  WorkOrderEvents {
    bigint Id PK
    bigint WorkOrderId FK
    smallint EventType
    smallint Source
    timestamptz OccurredAt
  }
  GpsLocations {
    bigint DeviceId PK
    timestamptz RecordedAt PK "partition key"
    float Lat
    float Lng
    boolean IsValidFix
  }
  RecordingSegments {
    bigint Id PK
    bigint DeviceId FK
    varchar VendorFileId
    timestamptz StartAt
    timestamptz EndAt
  }
```

### 4.2.3 Integration, Media, System

```mermaid
erDiagram
  IntegrationInbox {
    bigint Id PK
    varchar Source
    varchar ExternalEventId
    smallint Channel "1 Push 2 Reconcile 3 CsvImport 4 Refresh"
    smallint Status
    jsonb Payload
  }
  IntegrationSyncState {
    varchar Source PK
    varchar Resource PK
    timestamptz LastReceivedAt "last inbound POST"
    timestamptz LastSuccessAt
    timestamptz BreakerOpenUntil
  }
  IntegrationCallLogs {
    bigint Id PK
    varchar Operation
    smallint Outcome
    int LatencyMs
  }
  Devices ||--o{ StreamingSessions : streams
  Users ||--o{ StreamingSessions : opens
  StreamingSessions ||--o{ TalkSessions : "talk over"
  WorkOrders ||--o{ EvidenceExports : "context of"
  Devices ||--o{ EvidenceExports : "exported from"
  Users ||--o{ Notifications : receives
  Users ||--o{ GpsExports : requests
  WorkOrders ||--o{ Alerts : about
  StreamingSessions {
    bigint Id PK
    bigint DeviceId FK
    bigint UserId FK
    varchar SessionToken UK
  }
  TalkSessions {
    bigint Id PK
    bigint StreamingSessionId FK
    bigint DeviceId FK
    bigint UserId FK
  }
  EvidenceExports {
    bigint Id PK
    bigint DeviceId FK
    bigint WorkOrderId FK
    smallint Status
  }
  GpsExports {
    bigint Id PK
    smallint Status
    bigint_array DeviceIds "1-30 no FK"
    bigint RequestedBy FK
  }
  Alerts {
    bigint Id PK
    smallint AlertType
    varchar DedupeKey
    smallint Status
  }
  Notifications {
    bigint Id PK
    bigint UserId FK
    smallint NotificationType "1 TeamJobCreated"
    jsonb Data "workOrderId no FK"
    smallint PushStatus "1 Pending 2 Sent 3 Failed 4 Skipped"
    timestamptz ReadAt
  }
```

### 4.2.4 Cardinality สรุป

| ความสัมพันธ์ | Cardinality | บังคับด้วย |
|---|---|---|
| Team ↔ Leader (active) | 1 : 1 | `UQ_TeamMembers_ActiveLeader` |
| Employee ↔ Team (active) | N : 1 (1 คน 1 ทีม ณ เวลาหนึ่ง) | `UQ_TeamMembers_ActiveUser` |
| Team ↔ Primary camera (active) | 1 : 1 | `UQ_DevAsg_TeamActivePrimary` |
| Device ↔ Team ณ เวลาใด ๆ | N : 1 (ไม่ซ้อนเวลา) | `EX_DevAsg_NoOverlap` |
| Device ↔ Open session | 1 : 0..1 | `UQ_TS_OpenPerDevice` + `EX_TS_NoOverlap` |
| WorkOrder ↔ TrackingSession | 1 : N (session ที่ยังไม่มี WO ได้ — รอข้อมูล Booking) | FK `TrackingSessions.WorkOrderId` (nullable) |
| BookingJob ↔ WorkOrder | 1 : 1 (inbox processor สร้าง WO เมื่อได้รับงานจาก Smart Booking — DL33, DL46) | `BookingJobId` NOT NULL + `UQ_WO_BookingJob` |

---

## 4.3 Enums (smallint, append-only — ห้าม renumber)

| Enum | ค่า |
|---|---|
| `Users.Status` | 1 Active · 2 Inactive (admin ปิด) · 3 Locked (ระบบล็อกชั่วคราว ดู `LockedUntil`) |
| `TeamMembers.Role` | 1 Leader · 2 Member |
| `Devices.Kind` | 1 Primary · 2 Spare |
| `Devices.Status` | 1 Active · 2 Inactive · 3 Maintenance · 4 Retired |
| `DeviceState.PlatformState` | 1 Online · 2 Offline (UNKNOWN **ไม่เก็บ** — คำนวณจาก `LastObservedAt` เก่ากว่า `status.unknown-after-seconds`) |
| `DeviceState.LastSource` / `StateSource` / `DeviceStatusHistory.Source` | 1 *(สงวน — เดิม DssDeviceList · เลิกใช้ DL32)* · 2 DssLocation · 3 *(สงวน — เดิม BrmsMq · เลิกใช้ DL30)* · 4 *(สงวน — เดิม Webhook · เลิกใช้ DL32)* · 5 Manual · ห้ามใช้เลขที่สงวนซ้ำ · แหล่งสถานะปกติคือ DssLocation อย่างเดียว (Part 3 §3.1) |
| `DeviceAssignments.Kind` | 1 Primary · 2 Temporary (กล้องสำรอง) |
| `TrackingSessions.MatchState` | 1 Attached (มี WO) · 2 AwaitingMatch (ยังไม่มี WO — รอข้อมูล Booking, re-match อัตโนมัติ) · 3 NoTeam (กล้องไม่ได้ผูกทีม) · 4 *(สงวน — เดิม Classified · เลิกใช้ DL131)* · match ไม่ได้ ⇒ ไม่สร้าง WO · ไม่มีการตั้งค่าโดยคน (DL33) |
| `TrackingSessions.StartInferred` | 1 Observed (StateSince) · 2 SplitBoundary · 3 PlannedBoundary (สลับงานอัตโนมัติ) |
| `TrackingSessions.EndReason` | 1 DeviceOffline · 2 StatusUnknown · 3 WorkOrderClosed (Booking check-out/cancel) · 4 JobSwitched · 5 MaxSegment · 6 DeviceReassigned · 7 AdminSplit · 8 *(สงวน — เดิม WorkOrderVoided · เลิกใช้ DL33)* · 9 *(สงวน — เดิม AtBaseChanged · เลิกใช้ DL131)* · 10 DeviceDeactivated (กล้องถูกลบ `IsDeleted` / `Status` 2 Inactive / `Status` 4 Retired · `Status` 3 Maintenance นับว่ายัง active — DL89) · ห้ามใช้เลขที่สงวนซ้ำ |
| `TrackingSessions.Classification` | ไม่มีค่าที่ใช้อยู่ (คอลัมน์เป็น null เสมอ — DL131) · 1 *(สงวน — เดิม IdleOrCharging · เลิกใช้ DL131)* · 2 *(สงวน — เดิม Test · เลิกใช้ DL33)* · 3 *(สงวน — เดิม Training · เลิกใช้ DL33)* · 9 *(สงวน — เดิม Other · เลิกใช้ DL33)* · ห้ามใช้เลขที่สงวนซ้ำ |
| `WorkOrders.Status` | 1 Open (Booking check-in) · 2 Closed · 3 Cancelled (Booking ยกเลิก — ยังดูหลักฐานได้) · 4 *(สงวน — เดิม Voided · เลิกใช้ DL33)* · 5 *(สงวน — เดิม Merged · เลิกใช้ DL33)* · 6 Planned (รอเริ่ม — ได้รับงานแล้วแต่ยังไม่ check-in · DL37) · ห้ามใช้เลขที่สงวนซ้ำ · **สถานะตาม Booking เท่านั้น** |
| `WorkOrders.CloseReason` | 1 BookingCheckout (check-out หรือ Completed จาก Booking — ทางปิดหลัก) · 2 *(สงวน — เดิม NoBookingData · เลิกใช้ DL33)* · 3 SafetyTimeout (ไม่ check-out ครบ 7 วัน — `workorder.force-close-after-hours`) · ห้ามใช้เลขที่สงวนซ้ำ · **ไม่มีการปิดโดยคนในระบบนี้** |
| `MatchAttempts.Confidence` | 1 High · 2 Medium · 3 Low |
| `WorkOrderEvents.EventType` | 1 Created · 2 StatusChanged · 3 *(สงวน — เดิม Linked · เลิกใช้ DL33)* · 4 *(สงวน — เดิม Unlinked · เลิกใช้ DL33)* · 5 *(สงวน — เดิม Relinked · เลิกใช้ DL33)* · 6 SessionAttached · 7 SessionDetached · 8 *(สงวน — เดิม MergedInto · เลิกใช้ DL33)* · 9 NoteUpdated · 10 ReviewFlagged (ตั้ง badge `NeedsReview`) · 11 *(สงวน — เดิม ReviewCleared · เลิกใช้ DL33)* · ห้ามใช้เลขที่สงวนซ้ำ |
| `WorkOrderEvents.Source` | 1 System · 2 Booking · 3 Operator · 4 Admin |
| `BookingJobs.Status` (canonical) | 1 Planned · 2 Confirmed · 3 InProgress · 4 Completed · 5 Cancelled · 9 Unknown (raw status map ไม่ได้) |
| `MatchAttempts.Trigger` | 1 SessionOpened · 2 Sweep · 3 BookingChanged · 4 AssignmentChanged · 5 *(สงวน — เดิม Manual · เลิกใช้ DL33)* · 6 Reconcile · ห้ามใช้เลขที่สงวนซ้ำ |
| `MatchAttempts.Result` | 1 Linked (attach เข้า WO ของ Booking job) · 2 *(สงวน — เดิม Suggested · เลิกใช้ DL33)* · 3 Ambiguous (หลาย candidate ⇒ `AwaitingMatch`) · 4 NoCandidate · 5 NoTeam · 6 *(สงวน — เดิม SkippedManual · เลิกใช้ DL33)* · 7 ProjectionStale · ห้ามใช้เลขที่สงวนซ้ำ |
| `IntegrationInbox.Status` | 1 Pending · 2 Processed · 3 Failed · 4 Ignored (version เก่า/ซ้ำ) · 5 Dead |
| `IntegrationInbox.Channel` | 1 Push (Smart Booking POST เข้ามา) · 2 Reconcile (read API ตอนกลางคืน — optional) · 3 CsvImport (admin upload CSV — ระยะแรกยังไม่มีหน้า upload · DL53) · 4 Refresh (refresh ต่องานผ่าน read API — optional) (DL46) |
| `IntegrationCallLogs.Outcome` | 1 Success · 2 HttpError · 3 Timeout · 4 NetworkError · 5 CircuitOpen · 6 InvalidResponse |
| `Alerts.Severity` / `Alerts.Status` | 1 Info · 2 Warning · 3 Critical / 1 New · 2 Acknowledged · 3 Resolved · 4 Dismissed |
| `Alerts.AlertType` | ดู [05-api-design.md §5.6](05-api-design.md#56-alert-types) |
| `Notifications.NotificationType` | 1 TeamJobCreated ("ใบงานใหม่ของทีม" · API ส่งเป็นชื่อ `team-job-created`) (DL105) · 2 SecurityNotice ("ความปลอดภัยของบัญชี" · `security-notice` · `Data.event` = `device-bound` / `pin-changed` / `pin-reset` / `password-reset`) (DL116) |
| `AuthCodeRequests.Purpose` / `Status` | 1 Activation · 2 PasswordReset / 1 PendingApproval · 2 CodeSent · 3 Used · 4 Expired · 5 Rejected · 6 Superseded · `PushStatus` ใช้ค่าเดียวกับ `Notifications.PushStatus` (DL116) |
| `Notifications.PushStatus` | 1 Pending · 2 Sent (ส่งถึง token ได้ ≥ 1) · 3 Failed (ครบ 5 ครั้ง / token ใช้ไม่ได้ทั้งหมด / ค้างเกิน 24 ชม.) · 4 Skipped (ไม่มี token ที่ส่งได้) · `CK_Notif_PushStatus` (DL105) |
| `UserDevices.Platform` / `PushTokens.Platform` | 1 Android · 2 iOS · 3 Web (แอปส่งได้แค่ 1 / 2) |
| Streaming / Talk / Evidence | คงค่าจาก reference (`server/src/modules/streaming/streaming-constants.ts`, `talk/talk-constants.ts`) · Protocol 1 HLS · SessionType 1 Live 2 Playback · Evidence 1 Queued 2 Processing 3 Ready 4 Failed 5 Expired |

> `WorkOrders.LinkStatus` / `LinkSource` / `LinkConfidence` และ `TrackingSessions.LinkSource` ถูกตัดทั้งคอลัมน์พร้อม enum (DL33 — ยังไม่มีโค้ด จึงไม่ต้องสงวนเลข) · รายการที่ตัดทั้งหมดดู §4.4 E

---

## 4.4 Table Definitions

> คอลัมน์ audit มาตรฐาน (เรียกว่า **AUDIT**) = `CreatedAt timestamptz NN default now()`, `CreatedBy bigint FK Users`, `UpdatedAt timestamptz NN default now()` (ORM ตั้งค่าใหม่ทุกครั้งที่ update), `UpdatedBy bigint FK Users` · helper `createdAt()` / `updatedAt()` / `auditActor()` ใน `server/src/db/columns.ts`
> **SOFT** = `IsDeleted boolean NN default false`, `DeletedAt timestamptz`, `DeletedBy bigint FK Users` และ unique ทุกตัวเป็น partial `WHERE "IsDeleted" = false` · helper `softDelete()` + `notDeleted(t)`
> NN = NOT NULL

### A. Identity & Access

> ไม่มีตาราง `Employees` แล้ว (DL80 — ใช้ `Users` เป็นทะเบียนบุคคลและ `TeamMembers.UserId` อ้างอิงผู้ใช้โดยตรง)
> ไม่มีตาราง `Departments` (DL53 — ไม่มีแผนก · migration `0002_drop_departments` ลบตารางเดิมพร้อม `Users.DepartmentId` / `Employees.DepartmentId`)

**Users** — บัญชีเข้าระบบ (port จาก reference ตัด `CompanyId`)
| Column | Type | Null | หมายเหตุ |
|---|---|---|---|
| Id | bigint identity | PK | |
| Username | varchar(50) | NN | `UQ_Users_Username` partial |
| PasswordHash | varchar(255) | | null = SSO-only, `TEAM_LEADER` ที่ยังไม่เปิดใช้งาน หรือผู้ใช้เว็บที่ยังไม่ตั้งรหัสผ่าน · argon2 · admin ตั้งได้เฉพาะบัญชี `SUPER_ADMIN` · `TEAM_LEADER` (DL116) และ `ADMIN` / `OPERATOR` / `VIEWER` (DL117) ⇒ 400 `PASSWORD_SELF_SERVICE` |
| Email | varchar(200) | | `UQ_Users_Email` on `lower(Email)` partial |
| Phone | varchar(30) | | เบอร์โทร · กรอกแก้ไขได้ · เติมจาก Microsoft เมื่อยังว่าง · DL80 · บังคับสำหรับ `TEAM_LEADER` ใน service (ใช้ยืนยันตัวตนตอนเปิดใช้งานแอป — DL132) |
| BookingEmployeeRef | varchar(64) | | `UQ_Users_BookingEmployeeRef` partial · ใช้ resolve `leaderRef` **[Assumption: Booking มีรหัสอ้างอิงบุคคล]** · DL80 · ตั้ง / แก้ / ล้างได้ที่หน้า ผู้ใช้ระบบ (`bookingEmployeeRef` · ซ้ำ ⇒ 409 `EMPLOYEE_REF_TAKEN` · เปลี่ยนแล้ว re-resolve `LeaderUserId` ของใบงานทันที — DL105 · เปลี่ยนเป็นบทบาทที่ไม่ใช่หัวหน้าทีมแล้วล้างอัตโนมัติ — DL133) |
| EmployeeCode | varchar(32) | | รหัสพนักงานบริษัท (คนละรหัสกับ `BookingEmployeeRef`) · `UQ_Users_EmployeeCode` on `lower(EmployeeCode)` partial (`IsDeleted = false`) · ใช้คู่กับ `Phone` ยืนยันตัวตนตอนกู้บัญชีเอง · ซ้ำ ⇒ 409 `EMPLOYEE_CODE_TAKEN` · DL116 |
| PinHash | varchar(255) | | PIN 6 หลักของบัญชี (argon2) · ทุกเครื่องที่ผูกใช้ค่าเดียวกัน · ตั้ง / แทนตอนผูกเครื่อง เปลี่ยน / กู้ PIN · ล้างตอนรีเซ็ตการเข้าใช้ · DL116 |
| PinSetAt | timestamptz | | เวลาตั้ง PIN ล่าสุด · DL116 |
| SelfServiceFailedCount | smallint | NN | default 0 · นับข้อมูลยืนยันตัวตนผิด (รหัสพนักงาน / เบอร์ / PIN / ลายเซ็น key กู้ PIN) · ครบ 5 ⇒ ตั้ง `SelfServiceLockedAt` · สำเร็จแล้วรีเซ็ต · DL116 |
| SelfServiceLockedAt | timestamptz | | ไม่ null = ช่องทางกู้บัญชีเองถูกล็อก (423 `SELF_SERVICE_LOCKED`) จน admin ปลด · ไม่กระทบการเปิดแอปด้วย PIN · DL116 |
| LastSelfResetAt | timestamptz | | เวลากู้รหัสผ่าน / PIN เองล่าสุด · badge ในหน้า ผู้ใช้ระบบ 7 วัน · DL116 |
| SetupCodeHash | varchar(255) | | argon2 ของรหัสตั้งค่ารหัสผ่าน 8 ตัว (ตัวอักษร A–Z ไม่มี I / O + ตัวเลข 2–9) · ไม่เก็บรหัสจริง · ออกตอนสร้างบัญชีเว็บที่ไม่มี `AzureObjectId` หรือ `POST /users/:id/setup-code` · ล้างเมื่อตั้งรหัสสำเร็จ, ผิดครบ 5 ครั้ง หรือเปลี่ยน role ออกนอกขอบเขต · `CK_Users_SetupCode`: `SetupCodeHash` กับ `SetupCodeExpiresAt` null พร้อมกัน · DL117 |
| SetupCodeExpiresAt | timestamptz | | หมดอายุ 72 ชม. หลังออก · DL117 |
| SetupCodeAttempts | smallint | NN | default 0 · รหัสผิดของรหัสที่ออกล่าสุด · ครบ 5 ⇒ ล้างรหัส · ออกใหม่แล้วเริ่มนับ 0 · DL117 |
| SetupCodeRequestedAt | timestamptz | | เวลาที่ผู้ใช้เว็บกด ขอรหัสตั้งค่าจากผู้ดูแลระบบ ล่าสุด (`POST /auth/setup-code-request`) · แสดงเป็นคำขอ 7 วัน · ขอซ้ำภายใน 1 ชม. ไม่เขียนทับและไม่แจ้งซ้ำ · ล้างเมื่อออกรหัสตั้งค่า, ตั้งรหัสสำเร็จ, เปลี่ยน role ออกนอกขอบเขต หรือ admin กด ไม่ดำเนินการ · DL124 |
| FirstName | varchar(200) | NN | ชื่อ · DL78 |
| LastName | varchar(200) | NN | นามสกุล · ค่าว่างได้เมื่อไม่มีนามสกุล · DL78 |
| AzureObjectId | varchar(64) | | `UQ_Users_AzureObjectId` partial · null = ยังไม่เคย link (ไม่ใช่ "ห้ามเข้า") |
| RoleId | bigint | NN | FK → Roles · role `TEAM_LEADER` (scope `team`) เห็นใบงานผ่าน `TeamMembers.UserId` (หัวหน้า active) หรือ `WorkOrders.LeaderUserId` ที่ resolve จาก `BookingEmployeeRef` — ไม่บังคับให้มีรหัสพนักงาน (DL105 แก้ "บังคับใน service" ของ DL47) |
| Status | smallint | NN | default 1 |
| FailedLoginCount | smallint | NN | default 0 |
| LockedUntil | timestamptz | | |
| LastLoginAt | timestamptz | | |
| AUDIT, SOFT | | | |

**Roles** (`Id`, `Code varchar(30) UQ`, `Name`, `IsSystem boolean`) — `SUPER_ADMIN` · `ADMIN` (DL51 — scope `all`, web · เพิ่มด้วย data migration) · `OPERATOR` · `VIEWER` · `TEAM_LEADER` (DL47 — เพิ่มด้วย data migration) · data scope มาจาก `Code` (ไม่มีคอลัมน์ scope — Part 2 §2.8) · permission สงวนของ `SUPER_ADMIN` (DL51) เป็นค่าคงที่ในโค้ด ไม่ใช่ข้อมูลใน DB · **Permissions** (`Id`, `Code varchar(100) UQ` รูปแบบ `resource:action`, `Resource`, `Action`, `Description`) · **RolePermissions** (`RoleId`, `PermissionId`, PK composite)

**RefreshTokens** — port ตรงจาก reference: `Id`, `UserId NN`, `TokenHash char(64) UQ`, `ExpiresAt NN`, `RevokedAt`, `ReplacedByTokenId FK self`, `ReplacedAt` (เวลาที่ถูกหมุน — token เก่าที่ถูกใช้ซ้ำภายใน 10 วินาทีหลังหมุน = แท็บแย่งกัน ตอบ `REFRESH_RACE` ไม่ revoke ทั้งหมด · migration `0004_refresh_replaced_at`), `UserDeviceId FK`, `CreatedAt` · IX `(UserId, ExpiresAt)` · `IX_RefreshTokens_ReplacedBy` `(ReplacedByTokenId) WHERE ReplacedByTokenId IS NOT NULL` (DL132) · `UserDeviceId` ตั้งเมื่อ login แบบมือถือ (DL105): rotation คงค่าเดิม · อายุ `REFRESH_TOKEN_TTL_HOURS_DEVICE` (720 ชม.) แทน `REFRESH_TOKEN_TTL_HOURS` (8 ชม.) ของเว็บ · เครื่องยังมีแถวที่ `RevokedAt IS NULL` และ `ExpiresAt > now()` = เงื่อนไขหนึ่งของการส่ง push

**UserDevices** — ทะเบียนเครื่องมือถือ · เขียนโดย login แบบมือถือ (upsert ตาม `UserId` + `InstallationId` · login ซ้ำบนเครื่องที่ถูกเพิกถอนตั้ง `IsRevoked = false`) และ `/auth/devices` (`DeviceName`, `PushEnabled`, เพิกถอน) — DL105 · **ผูกเครื่อง** (DL116 แทน DL61 ที่ PIN อยู่บนเครื่องล้วน): `POST /auth/device-binding` เก็บ public key สองตัว + `BoundAt` · ผูกได้ 2 เครื่องต่อบัญชี (นับแถว `BoundAt IS NOT NULL AND IsRevoked = false`) · เพิกถอน / ระงับ / ลบ / รีเซ็ตการเข้าใช้ ล้าง key + `BoundAt` · ไม่มีกฎ retention
| Column | Type | Null | หมายเหตุ |
|---|---|---|---|
| Id | bigint identity | PK | |
| UserId | bigint | NN | FK → Users |
| InstallationId | varchar(100) | NN | id ที่แอปสร้าง (reference ใช้ชื่อ `DeviceId` ชนกับกล้อง — เปลี่ยนชื่อ) · `UQ_UserDevices_User_Installation (UserId, InstallationId)` |
| Platform | smallint | NN | 1 Android · 2 iOS · 3 Web |
| DeviceName | varchar(100) | | |
| PushEnabled | boolean | NN | default true |
| IsRevoked | boolean | NN | default false |
| PublicKey | text | | key ประจำเครื่อง ECDSA P-256 (SPKI DER base64) · ตรวจลายเซ็น challenge ของ `pin/login` · DL116 |
| RecoveryPublicKey | text | | key กู้ PIN (ระบบมือถือบังคับปลดล็อกหน้าจอก่อนเซ็น) · ตรวจลายเซ็นของ `pin/reset` · DL116 |
| BoundAt | timestamptz | | เวลาผูกเครื่อง · null = ยังไม่ผูก · `CK_UserDevices_Keys`: `BoundAt`, `PublicKey`, `RecoveryPublicKey` null พร้อมกันหรือไม่ null พร้อมกัน · DL116 |
| PinFailedCount | smallint | NN | default 0 · PIN ผิดของเครื่องนี้ · ครบ 5 ⇒ `PinLockedAt` · DL116 |
| PinLockedAt | timestamptz | | ไม่ null = เครื่องถูกล็อก PIN (423 `DEVICE_PIN_LOCKED`) · ปลดเมื่อผูกเครื่องใหม่หรือกู้ PIN · DL116 |
| LastNonce | char(64) | | sha256 ของ challenge ล่าสุดที่ออกให้เครื่องนี้ · ใช้ได้ครั้งเดียว (ล้างเมื่อใช้) · DL116 |
| LastSeenAt | timestamptz | | |
| CreatedAt | timestamptz | NN | |

**PushTokens** — `Id`, `UserId NN`, `UserDeviceId FK`, `Token varchar(512) UQ` (global unique — login ใหม่บนเครื่องเดิมโอนเจ้าของ), `Platform`, `IsRevoked`, `FailureCount`, `LastUsedAt`, `CreatedAt` · IX `(UserId, IsRevoked)` · P5 (DL105): token ทุกตัวผูกเครื่อง (`POST /notifications/push-tokens` บังคับ `installationId`) · logout ของเครื่องที่ยังไม่ผูก / เพิกถอนเครื่อง revoke token ของเครื่องนั้น (logout ของเครื่องที่ผูกแล้วเก็บ token ไว้ — DL116) · FCM ตอบว่า token ใช้ไม่ได้ ⇒ revoke · ไม่มีกฎ retention

**AuthCodeRequests** — คำขอรหัสยืนยัน 4 หลักทาง push (DL116 · migration `0021_mobile_pin_binding`) · เขียนโดย `ActivationService` / `PasswordResetService` (api) · worker `integration` ส่ง push (`AuthCodePushService`, queue `notification-push` + sweep) · retention 30 วันตาม `CreatedAt`
| Column | Type | Null | หมายเหตุ |
|---|---|---|---|
| Id | bigint identity | PK | `requestId` ใน API |
| UserId | bigint | NN | FK → Users · `IX_AuthCode_User` |
| Purpose | smallint | NN | 1 Activation · 2 PasswordReset · `CK_AuthCode_Purpose` |
| Status | smallint | NN | 1 PendingApproval · 2 CodeSent · 3 Used · 4 Expired · 5 Rejected · 6 Superseded (ขอใหม่ / ส่งใหม่แทนชุดเดิม) · `CK_AuthCode_Status` · `UX_AuthCode_OpenPerUser (UserId, Purpose) WHERE Status IN (1, 2)` = เปิดได้ทีละคำขอต่อบัญชีต่อวัตถุประสงค์ · `IX_AuthCode_Pending (Status, CreatedAt) WHERE Status = 1` (รายการรออนุมัติในหน้า ผู้ใช้ระบบ) |
| InstallationId | varchar(100) | NN | เครื่องที่ขอ · verify / poll ต้องส่งค่าเดียวกัน |
| Platform | smallint | | ของเครื่องที่ขอเปิดใช้งาน |
| DeviceName | varchar(100) | | แสดงให้ admin ตอนอนุมัติ |
| PushToken | varchar(512) | | ปลายทางรหัสเปิดใช้งาน (เครื่องยังไม่ผูก) · การกู้รหัสผ่านส่งไปเครื่องที่ผูกไว้แทน |
| CodeHash | varchar(255) | | รหัส 4 หลัก (argon2) · ไม่เก็บรหัสตรง ๆ |
| CodeSealed | text | | รหัสที่ seal ไว้ให้ worker ส่ง · ล้างเป็น null เมื่อส่งเสร็จ (สำเร็จ / ล้มเหลว / ข้าม) |
| CodeAttempts | smallint | NN | default 0 · ผิดครบ 5 ⇒ Expired (410 `CODE_EXPIRED`) |
| CodeExpiresAt | timestamptz | | กู้รหัสผ่าน 5 นาที · เปิดใช้งาน 30 นาทีหลังอนุมัติ |
| RequestExpiresAt | timestamptz | | คำขอเปิดใช้งานที่ไม่มีใครอนุมัติหมดอายุใน 24 ชม. |
| PushStatus | smallint | NN | default 1 · ค่าเดียวกับ `Notifications.PushStatus` · `CK_AuthCode_PushStatus` · `IX_AuthCode_PushPending (CreatedAt) WHERE PushStatus = 1` |
| PushAttempts | smallint | NN | default 0 |
| DecidedBy | bigint | | FK → Users (admin ที่อนุมัติ / ปฏิเสธ) · `IX_AuthCode_DecidedBy` partial |
| DecidedAt | timestamptz | | เวลาอนุมัติ · ส่งรหัสใหม่ได้ภายใน 24 ชม. หลังเวลานี้ |
| UsedAt | timestamptz | | |
| CreatedAt | timestamptz | NN | default `now()` |

### B. Teams

> **ไม่มีหน้าจัดการทีม** (DL53) — inbox processor สร้าง/อัปเดต `Teams` จาก `teamRef` และหัวหน้าทีม (`TeamMembers` Role 1) จาก leader ref ของใบงานที่ Smart Booking POST มา **[Assumption — Booking ส่งรหัสทีมและหัวหน้ามากับทุกใบ]** (Part 7 §7.5.2)

**Teams**
| Column | Type | Null | หมายเหตุ |
|---|---|---|---|
| Id | bigint identity | PK | |
| Code | varchar(64) | NN | `UQ_Teams_Code` partial · ทีมที่ระบบสร้างเองใช้ค่า `teamRef` |
| Name | varchar(200) | NN | ทีมที่ระบบสร้างเองใช้ค่า `teamRef` |
| BookingTeamRef | varchar(64) | | รหัสทีม/รถ/กะใน Booking · `UQ_Teams_BookingRef` partial · ไม่พบแถวที่ตรง ⇒ inbox processor สร้างทีมใหม่ (DL53) **[Assumption]** |
| IsActive | boolean | NN | default true |
| AUDIT, SOFT | | | |

**TeamMembers** — ประวัติสมาชิก (ไม่มี DELETE — ปิดด้วย `ValidTo`) · หัวหน้าทีมเปลี่ยนตาม leader ref ของใบงาน: ปิดแถว Leader เดิม + เปิดแถวใหม่ใน transaction เดียว (DL53) · **เฉพาะตอนงานอยู่ในสถานะเข้างาน** (DL85) · `ValidTo` ของแถวเดิมและ `ValidFrom` ของแถวใหม่เขียนด้วย `clock_timestamp()` (ไม่ใช่ `now()` — หลังรอ lock แล้ว `now()` ของ transaction อาจเก่ากว่า `ValidFrom` เดิมจน `CK_TeamMembers_Window` ล้ม)
| Column | Type | Null | หมายเหตุ |
|---|---|---|---|
| Id | bigint identity | PK | |
| TeamId | bigint | NN | FK → Teams |
| UserId | bigint | NN | FK → Users |
| Role | smallint | NN | 1 Leader · 2 Member |
| ValidFrom | timestamptz | NN | |
| ValidTo | timestamptz | | null = ยัง active |
| AssignedBy | bigint | | FK → Users (null = ระบบ — inbox processor) |
| Note | varchar(500) | | |
| CreatedAt | timestamptz | NN | |

Constraints: `CK_TeamMembers_Window` (`ValidTo IS NULL OR ValidTo > ValidFrom`) · `UQ_TeamMembers_ActiveLeader (TeamId) WHERE Role = 1 AND ValidTo IS NULL` · `UQ_TeamMembers_ActiveUser (UserId) WHERE ValidTo IS NULL` · `EX_TeamMembers_LeaderNoOverlap` EXCLUDE gist (`TeamId =`, `tstzrange(ValidFrom, ValidTo) &&`) WHERE Role = 1 · IX `(TeamId, ValidFrom DESC)`

### C. Devices

**Devices** — master ของ bodycam · **สร้าง/อัปเดตโดย job `DeviceSync` ใน worker เท่านั้น** (DSS device list + `server/src/modules/devices/device-sync.plan.ts` · ไม่มีหน้าแก้ไข / sync ด้วยมือ / ปลดระวาง — DL53) · สร้างเฉพาะชนิดที่เป็น bodycam (ชนิด / รุ่น / ชื่อเข้ากับ body cam หรือ `MPT`) ด้วย `Kind` = 1, `Status` = 1 · ค่าจาก DSS เติมเฉพาะช่องที่ยังว่าง · ไม่ลบ (DL71)
| Column | Type | Null | หมายเหตุ |
|---|---|---|---|
| Id | bigint identity | PK | |
| DeviceCode | varchar(30) | NN | = DSS `deviceCode` (เท่ากับ `VendorDeviceId` — DL71) · รหัสยาวเกิน 30 ตัว หรือซ้ำกับกล้องอื่น ⇒ `DeviceSync` ข้ามเครื่องนั้น · `UQ_Devices_Code` partial |
| VendorDeviceId | varchar(64) | NN | = DSS `deviceCode` · `UQ_Devices_VendorId` **ไม่ filter IsDeleted** (เหมือน reference — vendor id ต้องไม่ซ้ำตลอดกาล) |
| Name | varchar(200) | | |
| Model / SerialNo / Firmware | varchar(100) | | |
| SimNumber | varchar(30) | | |
| Kind | smallint | NN | 1 Primary · 2 Spare |
| Status | smallint | NN | default 1 |
| StreamingEnabled | boolean | NN | default true (toggle ต่ออุปกรณ์จาก reference · ระยะแรกไม่มีหน้าแก้ไข — คงค่า default · DL53) |
| VendorSeenAt / VendorMissingSince | timestamptz | | จาก `DeviceSync` · DSS ไม่ส่งเครื่องนี้มา ⇒ ตั้ง `VendorMissingSince` (ไม่ลบ) + alert `DEVICE_VENDOR_MISSING` · ตั้งได้เฉพาะเมื่อ device list ครบ (`totalCount` ≤ จำนวนแถวที่ได้) — list ที่แบ่งหน้า / ไม่ครบไม่ตั้งให้ใคร · กล้องกลับมาใน list ⇒ ล้างค่า + resolve alert · มีค่า ⇒ กล้องซ่อนจากผู้ที่ไม่ใช่ผู้ดูแล (เห็นเฉพาะ `SUPER_ADMIN` และ role scope `all` ที่มี `org:manage`) ทุก endpoint ที่อ่าน / ใช้กล้อง และแดชบอร์ดตัดออกสำหรับทุกคน (DL114) |
| AUDIT, SOFT | | | IX `(Status)` |

**DeviceState** — hot row 1:1 · **1 แถวต่อกล้อง สร้างโดย `DeviceSync` ใน transaction เดียวกับการ insert `Devices`** · ทุกรอบ `DeviceSync` สร้างแถวที่หายไปของกล้องที่ยังไม่ถูกลบคืนให้ (แถวว่าง + log เตือน) · observation ใช้ `UPDATE` อย่างเดียว (ไม่ upsert) — transaction สั้น 1 ต่อกล้อง เรียงตาม `DeviceId` · ไม่เขียน null · `StateSince` เปลี่ยนเฉพาะเมื่อสถานะเปลี่ยน · เวลาสถานะใช้ DB `now()` (DL67)
| Column | Type | Null | หมายเหตุ |
|---|---|---|---|
| DeviceId | bigint | PK | FK → Devices |
| PlatformState | smallint | | 1 Online · 2 Offline · null = ยังไม่เคยเห็น |
| StateSince | timestamptz | | เวลา observation แรกของสถานะปัจจุบัน (เปลี่ยนเฉพาะตอน state เปลี่ยน) |
| LastObservedAt | timestamptz | | DB `now()` ตอนได้รับ observation ล่าสุด (ใช้คำนวณ UNKNOWN) |
| LastOnlineObservedAt | timestamptz | | observation ล่าสุดที่บอกว่า Online (ใช้เป็น EndedAt เมื่อ UNKNOWN นาน) |
| LastSource | smallint | | source ของ observation ล่าสุด |
| StateSource | smallint | | source ที่ตั้ง `PlatformState` ปัจจุบัน |
| StateSourceObservedAt | timestamptz | | observation ล่าสุดจาก `StateSource` — source ลำดับต่ำกว่าเปลี่ยน state ไม่ได้ขณะค่านี้ยังสด |
| LastFixAt | timestamptz | | |
| LastLat / LastLng | double precision | | |
| LastSpeedKph | real | | |
| LastHeading | smallint | | |
| LastFixValid | boolean | | |
| LastBatteryPercent | smallint | | ถ้า vendor ส่ง (DSS `/location` ปัจจุบันไม่ส่ง) |
| ObservationGapFrom / ObservationGapUntil | timestamptz | | ช่วงล่าสุดที่ระบบไม่ได้ observation ของกล้องเลย (เพิ่มใน `0016_p2_tracking_sessions` · DL89): `applyObservations` เขียนทั้งคู่ใน UPDATE เดียวกันเมื่อ `LastObservedAt` เดิมเก่ากว่า `status.unknown-after-seconds` (`From` = `LastObservedAt` เดิม · `Until` = DB `now()`) · เก็บเฉพาะช่วงล่าสุด · session engine ใช้ตรวจ session ที่คร่อมช่วงนี้ (กฎ 5a ใน §3.4.3) |
| UpdatedAt | timestamptz | NN | |

IX `IX_DeviceState_PlatformState (PlatformState)`

**DeviceStatusHistory** — append-only, เขียนเฉพาะตอน transition
`Id`, `DeviceId NN`, `FromState smallint`, `ToState smallint NN`, `ObservedAt timestamptz NN`, `Source smallint NN`, `CreatedAt` · IX `(DeviceId, ObservedAt DESC)` · retention 3 เดือน (§4.5 · ลบโดย job `Retention` — DL72, DL92)

**DeviceAssignments** — ประวัติผูกกล้อง → ทีม (ไม่มี DELETE) · **projection ของข้อมูลจาก Booking** ถ้า Booking มีข้อมูลกล้องประจำทีม — ถ้าไม่มี ตารางนี้ว่างและการจับคู่ใช้ `BookingJobs.DeviceRefs` อย่างเดียว
| Column | Type | Null | หมายเหตุ |
|---|---|---|---|
| Id | bigint identity | PK | |
| DeviceId | bigint | NN | FK → Devices |
| TeamId | bigint | NN | FK → Teams |
| Kind | smallint | NN | 1 Primary · 2 Temporary (สำรอง — SessionSweep ปิดเมื่อ offline ≥ merge gap และไม่มี open session · safety cut 04:00 Asia/Bangkok วันถัดไป) |
| ValidFrom | timestamptz | NN | |
| ValidTo | timestamptz | | null = active |
| Source | smallint | NN | 2 BookingSync เท่านั้น — **การผูกกล้องมาจาก Booking เท่านั้น (Q20)** ระบบเราไม่มีการผูกเอง (ค่า 1 สงวนไว้) |
| AssignedBy | bigint | | FK → Users (null = ระบบ) |
| Reason | varchar(500) | | |
| CreatedAt | timestamptz | NN | |

Constraints: `CK_DevAsg_Window` · `EX_DevAsg_NoOverlap` EXCLUDE gist (`DeviceId =`, `tstzrange(ValidFrom, ValidTo) &&`) · `UQ_DevAsg_DeviceActive (DeviceId) WHERE ValidTo IS NULL` (fallback ถ้าไม่มี gist) · `UQ_DevAsg_TeamActivePrimary (TeamId) WHERE Kind = 1 AND ValidTo IS NULL` · IX `(TeamId, ValidFrom DESC)`

### D. Tracking

**GpsLocations** — partitioned `RANGE (RecordedAt)` รายเดือน (UTC boundary)
| Column | Type | Null | หมายเหตุ |
|---|---|---|---|
| DeviceId | bigint | NN | **ไม่มี FK** (volume — เหมือน reference) |
| RecordedAt | timestamptz | NN | เวลาจากอุปกรณ์ · partition key |
| ReceivedAt | timestamptz | NN | default now() |
| Lat / Lng | double precision | NN | |
| SpeedKph | real | | |
| Heading | smallint | | |
| AltitudeM | real | | |
| SatelliteCount | smallint | | |
| IsValidFix | boolean | NN | drift filter >200 km/h ⇒ false (ไม่ทิ้ง) |
| BatteryPercent | smallint | | |

PK `PK_GpsLocations (DeviceId, RecordedAt)` (รวม partition key ⇒ `ON CONFLICT DO NOTHING` ใช้ได้, แทน unique + index ซ้ำซ้อนของ reference) · BRIN `(RecordedAt)` ต่อ partition · ไม่มี surrogate Id

**TrackingSessions** — ช่วงที่กล้องเปิดต่อเนื่องและสังกัด WO เดียวกัน · **สร้างแล้ว** ใน `0016_p2_tracking_sessions` (DL89) · ตัวเขียน lifecycle เดียวคือ `SessionSweep` (`server/src/modules/sessions/`) · รอบนี้ `TeamId` / `WorkOrderId` เป็น null เสมอ (matching รอ P3b)
| Column | Type | Null | หมายเหตุ |
|---|---|---|---|
| Id | bigint identity | PK | |
| DeviceId | bigint | NN | FK → Devices |
| TeamId | bigint | | FK → Teams (ทีม ณ เวลาเริ่ม · null = กล้องไม่ผูกทีม) |
| WorkOrderId | bigint | | FK → WorkOrders · null = ยังไม่มีใบงาน (รอข้อมูล Booking — วิดีโอดูย้อนหลังได้ที่หน้า วิดีโอย้อนหลัง รายกล้อง · DL59) |
| StartedAt | timestamptz | NN | |
| EndedAt | timestamptz | | null = เปิดอยู่ |
| StartInferred | smallint | NN | |
| EndReason | smallint | | |
| MatchState | smallint | NN | attach โดย matching อัตโนมัติเท่านั้น (DL33) |
| Classification | smallint | | ไม่ใช้แล้ว (null เสมอ — DL131) |
| ClassifiedAt | timestamptz | | ไม่ใช้แล้ว (null เสมอ — DL131) |
| PrevSessionId | bigint | | FK self (session ก่อนหน้าที่ถูก split) |
| RecordedSeconds | integer | | รวมความยาว recording ที่ index ได้ |
| RecordingIndexedAt | timestamptz | | |
| CreatedAt / UpdatedAt | timestamptz | NN | |

Constraints: `CK_TS_Window` (`EndedAt IS NULL OR EndedAt > StartedAt`) · `CK_TS_Attached` (`(MatchState = 1) = (WorkOrderId IS NOT NULL)`) · **`UQ_TS_OpenPerDevice (DeviceId) WHERE EndedAt IS NULL`** · **`EX_TS_NoOverlap`** EXCLUDE gist (`DeviceId =`, `tstzrange(StartedAt, EndedAt, '[)') &&`) · IX ชื่อตาม code: `IX_TS_WorkOrder (WorkOrderId)`, `IX_TS_PrevSession (PrevSessionId) WHERE PrevSessionId IS NOT NULL` (`0017_fk_indexes`), `IX_TS_Device (DeviceId, StartedAt DESC)`, `IX_TS_Team (TeamId, StartedAt DESC)`, `IX_TS_Unresolved (StartedAt) WHERE MatchState IN (2,3)` (session ที่รอ re-match อัตโนมัติ)

**RecordingSegments** — cache รายการไฟล์บันทึกจาก DSS recording search (แทน `PlaybackRecords`) · **ยังไม่สร้าง** (DL87): หน้า วิดีโอย้อนหลัง ค้น DSS สด ๆ · ตารางนี้ + recording index มากับ P2 เพื่อติดป้ายใบงาน
`Id`, `DeviceId NN`, `Channel smallint NN default 1`, `VendorFileId varchar(128) NN`, `StartAt NN`, `EndAt NN`, `DurationSeconds integer`, `SourceType smallint`, `IndexedAt NN` · `UQ_RecSeg_File (DeviceId, Channel, VendorFileId)` (reference ลืม Channel) · IX `(DeviceId, StartAt)`

### E. Work Orders

**WorkOrders** — ใบงาน 1:1 กับ `BookingJobs` · **สร้าง/อัปเดตโดย inbox processor เท่านั้น** (worker role `integration`) ทันทีที่ได้รับงานจาก Smart Booking (DL46) — ไม่มี code path อื่นสร้างใบงาน · ไม่มีการผูก/ยกเลิกผูก/รวม/void ด้วยมือ (DL33)
| Column | Type | Null | หมายเหตุ |
|---|---|---|---|
| Id | bigint identity | PK | |
| WorkOrderNo | varchar(30) | NN | `WO-YYYYMM-NNNNN` · `UQ_WO_No` |
| Title | varchar(300) | NN | จาก Booking job · อัปเดตทุกครั้งที่ได้รับงาน |
| Status | smallint | NN | default 6 Planned · ตาม Booking เท่านั้น (DL37) |
| CloseReason | smallint | | |
| BookingJobId | bigint | NN | FK → BookingJobs · `UQ_WO_BookingJob` (1 Booking ↔ 1 WO) |
| TeamId | bigint | | FK → Teams · ทีมจาก Booking job (`BookingJobs.TeamId`) · ว่างได้เมื่อ ref ทีมยัง map ไม่ได้ (matching ผ่าน `DeviceRefs` ไม่ต้องรู้ทีม) |
| LeaderUserId | bigint | | FK → Users (จาก Booking job — `BookingJobs.LeaderUserId`) |
| OpenedAt | timestamptz | | เวลา check-in ตาม Booking · null ขณะ `Planned` (DL37) · ใช้นับ `workorder.stale-open-hours` / `workorder.force-close-after-hours` |
| LastActivityAt | timestamptz | | session ล่าสุดใน WO ยังเปิด = now / ปิด = EndedAt (แสดงผล/เรียงลำดับ) · null = ยังไม่มี session |
| ClosedAt | timestamptz | | ปิดโดยระบบเท่านั้น (Booking check-out/cancel หรือ `SafetyTimeout`) |
| NeedsReview | boolean | NN | default false · **badge ข้อมูล** แสดงในหน้าใบงาน (ไม่มี alert — DL58) — ไม่มีคิวตรวจสอบ / ปุ่มล้าง / SLA (DL33) |
| ReviewReasons | smallint[] | | เหตุผลของ badge: 1 BookingChangedAfterClose · 2 CancelledWithEvidence · 3 NoCheckout (ไม่มี check-out เกิน 36 ชม.) · 4 AutoSwitched · 5 SourceMissing (งานหายจาก Booking) · 6 SafetyTimeout · 7 *(สงวน — เดิม NoBookingData · เลิกใช้ DL33)* · ห้ามใช้เลขที่สงวนซ้ำ |
| Note | varchar(2000) | | หมายเหตุจากผู้ใช้ |
| RowVersion | integer | NN | default 1 · optimistic concurrency (`If-Match`) |
| CreatedAt / UpdatedAt | timestamptz | NN | |

Constraints:
- `CK_WO_Closed` — `(Status IN (2,3)) = (ClosedAt IS NOT NULL)` (Closed / Cancelled ต้องมี `ClosedAt` และสถานะอื่นต้องไม่มี — ตรงกับ migration `0012_p3a_booking`)
- **`UQ_WO_BookingJob (BookingJobId)`** — unique ธรรมดา (ไม่มี `WHERE`) — 1 Booking ↔ 1 WO
- IX `IX_WO_Status_Opened (Status, OpenedAt DESC)`, `IX_WO_Team_Opened (TeamId, OpenedAt DESC)` · `UQ_WO_No (WorkOrderNo)` · `IX_WO_LeaderUser (LeaderUserId) WHERE LeaderUserId IS NOT NULL` (`0018_p5_mobile` — scope `team` ของแอป: ใบงานที่ `LeaderUserId` = ตัวเอง · DL105)

> ตัดออกตาม DL53 (ยังไม่มีโค้ด): `WorkOrders.DepartmentId` + `IX_WO_Dept_Opened` · `TrackingSessions.DepartmentId` · `Teams.DepartmentId` · `Devices.DepartmentId` · `Depots.DepartmentId` · `BookingJobs.BookingDepartmentRef` / `DepartmentId`

> ตัดออกตาม DL33 (ยังไม่มีโค้ด จึงไม่ต้อง migrate): คอลัมน์ `LinkStatus`, `LinkSource`, `LinkConfidence`, `SuggestedBookingJobId`, `LinkedAt`, `LinkedBy`, `SourceDeviceId`, `ClosedBy`, `CloseNote`, `MergedIntoWorkOrderId`, `ReviewSince`, `ReviewOverdueAlertedAt` · constraint `CK_WO_LinkConsistency`, `CK_WO_Merged`, `CK_WO_LinkedHasTeam`, `UQ_WO_OpenUnlinkedPerTeam`, `UQ_WO_OpenUnlinkedPerDevice` · index `IX_WO_ReviewQueue` · `TrackingSessions.LinkSource`, `TrackingSessions.ClassifiedBy`

**WorkOrderEvents** — timeline/audit ของใบงาน (append-only)
`Id`, `WorkOrderId NN`, `EventType NN`, `FromStatus`, `ToStatus`, `Source NN`, `ActorUserId`, `TrackingSessionId`, `BookingJobId`, `Reason varchar(500)`, `Detail jsonb`, `OccurredAt NN` · IX `IX_WOEvents_WO_Time (WorkOrderId, OccurredAt)`, `IX_WOEvents_BookingJob (BookingJobId) WHERE BookingJobId IS NOT NULL` (`0017_fk_indexes`)

**WorkOrderCounters** — `Period char(6) PK` (`YYYYMM` Asia/Bangkok), `LastValue integer NN`
```sql
INSERT INTO "WorkOrderCounters" ("Period","LastValue") VALUES ($1, 1)
ON CONFLICT ("Period") DO UPDATE SET "LastValue" = "WorkOrderCounters"."LastValue" + 1
RETURNING "LastValue";
```

### F. Booking Integration

**BookingJobs** — local projection ของใบงานที่ Smart Booking POST เข้ามา (DL46) — upsert โดย inbox processor (**ทุก field ฝั่ง Booking = [Assumption]** จนกว่าจะได้ spec)
| Column | Type | Null | หมายเหตุ |
|---|---|---|---|
| Id | bigint identity | PK | |
| SourceSystem | varchar(30) | NN | default `'BOOKING'` (รองรับหลายระบบในอนาคต) |
| ExternalJobId | varchar(100) | NN | `UQ_BookingJobs_External (SourceSystem, ExternalJobId)` |
| ExternalJobNo | varchar(50) | | เลขที่แสดงต่อผู้ใช้ |
| DoNo | varchar(50) | | เลข DO จาก Smart Booking (`job.doNo`) — มีใน job **[Confirmed — DL46]** · ความหมาย (คาดว่า Delivery Order) **[Assumption]** · แสดงผล + ค้นหาเท่านั้น ไม่ใช่ matching key |
| ShNo | varchar(50) | | เลข SH จาก Smart Booking (`job.shNo`) — มีใน job **[Confirmed — DL46]** · ความหมาย (คาดว่า Shipment) **[Assumption]** · แสดงผล + ค้นหาเท่านั้น ไม่ใช่ matching key |
| ExternalVersion | varchar(100) | | version/etag ถ้ามี |
| ExternalUpdatedAt | timestamptz | | ใช้ version guard (ข้อมูลเก่ากว่าห้ามทับ) |
| Status | smallint | NN | canonical |
| RawStatus | varchar(50) | | ค่าดิบจาก Booking |
| Title | varchar(300) | | |
| BookingTeamRef | varchar(64) | | **matching key** |
| TeamId | bigint | | FK → Teams · **cache** ที่ resolve จาก `Teams.BookingTeamRef` · ไม่พบทีม ⇒ inbox processor สร้างทีมจาก `teamRef` ก่อน (DL53) |
| BookingLeaderRef | varchar(64) | | **matching key** |
| LeaderUserId | bigint | | FK → Users · **cache** ที่ resolve จาก `Users.BookingEmployeeRef` |
| ScheduledDate | date | | วันที่ของงาน (Asia/Bangkok) — fallback เมื่อไม่มีเวลาตามแผน |
| PlannedStartAt / PlannedEndAt | timestamptz | | `CK_BookingJobs_Window` |
| BookingCheckInAt / BookingCheckOutAt | timestamptz | | **เวลา check-in / check-out ใน Booking — กำหนดสถานะใบงาน** **[Assumption ด้านรูปแบบ]** |
| DeviceRefs | varchar(64)[] | | รหัสกล้องที่ Booking ระบุให้งานนี้ (รวมกล้องสำรอง) — matching key อันดับ 1 **[Assumption]** · GIN index |
| SiteName | varchar(300) | | |
| SiteAddress | varchar(1000) | | |
| SiteLat / SiteLng | double precision | | ใช้เป็น tie-breaker เท่านั้น |
| Raw | jsonb | NN | payload ล่าสุด (redact ข้อมูลส่วนบุคคลที่ไม่จำเป็นก่อนเก็บ) |
| PayloadHash | char(64) | NN | SHA-256 — ไม่เปลี่ยน = ไม่ต้อง re-match |
| MappingIssues | smallint[] | | 1 *(สงวน — เดิม UnknownTeamRef · เลิกใช้ DL53: ไม่พบทีม ⇒ สร้างจาก `teamRef`)* · 2 UnknownLeaderRef (ไม่มีพนักงานที่ `BookingEmployeeRef` ตรง ⇒ ไม่ตั้งหัวหน้าทีม) · 3 UnmappedStatus · 4 MissingWindow · 5 UnknownDeviceRef · 6 *(สงวน — เดิม UnknownDepartmentRef · เลิกใช้ DL53)* · ห้ามใช้เลขที่สงวนซ้ำ |
| FirstSyncedAt / LastSyncedAt | timestamptz | NN | ครั้งแรก / ครั้งล่าสุดที่ได้รับข้อมูลงานนี้ (POST / reconcile / CSV) · ชื่อคอลัมน์คงเดิม |
| SourceMissingSince | timestamptz | | หายจาก reconcile ตอนกลางคืน (ไม่ลบ) — ตั้งได้เฉพาะเมื่อมี read API (`BOOKING_PROVIDER_DRIVER` ≠ `none` — DL46) |

IX `IX_BookingJobs_DeviceRefs` GIN `(DeviceRefs)`, `IX_BookingJobs_TeamRef_Start (BookingTeamRef, PlannedStartAt)`, `IX_BookingJobs_LeaderRef_Start (BookingLeaderRef, PlannedStartAt)`, `IX_BookingJobs_Team_Start (TeamId, PlannedStartAt)`, `IX_BookingJobs_Status_Start (Status, PlannedStartAt)`, `IX_BookingJobs_ScheduledDate (ScheduledDate)`, `IX_BookingJobs_LastSyncedAt (LastSyncedAt)`, `IX_BookingJobs_DoNo (DoNo) WHERE "DoNo" IS NOT NULL`, `IX_BookingJobs_ShNo (ShNo) WHERE "ShNo" IS NOT NULL` (ค้นหาด้วยเลข DO / SH — DL46), GIN ไม่จำเป็นในเฟสแรก

**MatchAttempts** — บันทึกการตัดสินใจ matching (เขียนเฉพาะเมื่อ `InputHash` เปลี่ยน)
`Id`, `TrackingSessionId NN`, `WorkOrderId`, `Trigger NN`, `Result NN`, `Confidence`, `ChosenBookingJobId`, `Candidates jsonb` (`[{bookingJobId, tier, score, reasons[]}]`), `InputHash char(64) NN`, `AlgoVersion smallint NN`, `ProjectionSyncedAt`, `AttemptedAt NN` · IX `(TrackingSessionId, AttemptedAt DESC)`, `(WorkOrderId, AttemptedAt DESC)` · retention 180 วัน

**IntegrationInbox** — ข้อมูลที่ Smart Booking POST เข้ามา + ที่ดึงจาก read API (ถ้ามี) + CSV import (DL46) — dedupe + process แบบ async · process `api` เขียนแถว `Channel = 1 Push` แล้ว enqueue `booking-inbox` หลัง commit · inbox processor (worker `integration`) map + upsert
`Id`, `Source varchar(30) NN`, `ExternalEventId varchar(200) NN` (body `eventId` ถ้ามี ไม่งั้น `{jobId}:{version ?? updatedAt}`), `EventType varchar(50)` (`job.created` / `job.updated` / `job.checked-in` / `job.checked-out` / `job.cancelled` — ข้อมูลประกอบเท่านั้น), `Channel smallint NN default 1` (1 Push · 2 Reconcile · 3 CsvImport · 4 Refresh — DL46), `Payload jsonb NN` (raw body — field ที่ไม่รู้จักเก็บไว้และไม่ใช้), `ReceivedAt NN`, `Status NN`, `Attempts smallint NN default 0`, `LastError text`, `ProcessedAt` · `UQ_Inbox_Event (Source, ExternalEventId)` · IX `IX_Inbox_Pending (Status, ReceivedAt) WHERE Status IN (1,3)` (ใช้ทั้ง retry sweep — `Pending` เก่ากว่า 1 นาที + `Failed` — และวัดอายุ backlog สำหรับ `booking.stale-after-minutes`)

**IntegrationSyncState** — สถานะรับข้อมูลขาเข้า + read API (optional) + circuit breaker snapshot
PK `(Source, Resource)` · `LastReceivedAt` (POST ขาเข้าล่าสุดที่รับได้ — ใช้ alert `BOOKING_INBOUND_SILENT` · DL46), `LastAttemptAt`, `LastSuccessAt` (เรียก read API ล่าสุด — outbound), `LastFullSyncAt` (reconcile ล่าสุด), `LastErrorAt`, `LastError text`, `ConsecutiveFailures integer NN default 0`, `BreakerOpenUntil` · ตัด `Cursor` แล้ว (ไม่มี change feed — DL46 · ยังไม่มีโค้ด จึงลบได้เลย)

**IntegrationCallLogs** — log ทุก request ไป/มาจาก Booking (redacted, ตัดที่ 4 KB) · **ทุก POST ขาเข้าเขียน 1 แถว** `Direction = 2 Inbound`, `Operation = 'inbound.job'` (รวมที่ตอบ 400 / 401 — ใช้นับ inbound failure ใน metrics / dashboard · ไม่มีหน้า Integration — DL53) · ห้ามเก็บ secret / signature / body เต็ม (DL46)
`Id`, `Source NN`, `Direction smallint NN` (1 Outbound · 2 Inbound), `Operation varchar(50) NN`, `HttpMethod varchar(10)`, `Url varchar(500)` (ไม่มี secret/query token), `HttpStatus smallint`, `LatencyMs integer`, `CorrelationId varchar(64)`, `Outcome NN`, `ErrorMessage varchar(1000)`, `RequestExcerpt text`, `ResponseExcerpt text`, `OccurredAt NN` · IX `IX_CallLogs_Source_Time (Source, OccurredAt DESC)`, `IX_CallLogs_Outcome_Time (Outcome, OccurredAt DESC)` · retention 30 วัน

### G. Media (port จาก reference)

- **StreamingSessions** — `Id`, `DeviceId NN`, `Channel`, `UserId NN`, `UserDeviceId` (FK `UserDevices` · เครื่องที่เปิดจอนี้ null = เปิดจากเว็บ · media proxy ปิดจอเมื่อเครื่องไม่ผูกแล้ว — DL127), `SessionToken varchar(64) UQ`, `Protocol`, `SessionType`, `PlaybackStartAt`, `PlaybackEndAt`, `Status`, `VendorSessionId`, `StartedAt`, `LastAccessAt`, `EndedAt`, `EndReason` (5 = session เว็บของบัญชีถูกตัด: เปลี่ยน / ตั้งรหัสผ่าน ปิด SSO ระงับ ลบ — DL132) · IX `(UserId, Status)`, `(DeviceId, StartedAt DESC)`, `IX_Stream_UserDevice (UserDeviceId) WHERE UserDeviceId IS NOT NULL` (`0024_stream_user_device`)
- **TalkSessions** — คงโครงสร้าง reference: `StreamingSessionId NN`, `DeviceId NN`, `VendorTalkId`, `TicketHash varchar(64) UQ`, `Status`, `EndReason`, … · สร้างใน migration `0014_p4_talk` · index `IX_Talk_Device`, `IX_Talk_User`, `IX_Talk_StreamingSession (StreamingSessionId)` (`0017_fk_indexes`), `UX_Talk_Ticket` · `UX_Talk_Device_Open (DeviceId) WHERE Status IN (1,2)` (กล้องหนึ่งตัวมีสายเปิดได้สายเดียว) + `UX_Talk_User_Open (UserId) WHERE Status IN (1,2)` (ผู้ใช้หนึ่งคนมีสายเปิดได้สายเดียว — DL86) · Setting ใหม่ `streaming.talk-max-seconds` (เริ่มต้น 600, ช่วง 60–3600)
- **EvidenceExports** — **สร้างแล้ว** ใน `0015_p4_evidence_exports` (DL88): `Id`, `DeviceId NN → Devices`, `Channel smallint NN default 1`, `WorkOrderId → WorkOrders` (null จนกว่าจะมี matching — P3b), `StartAt`/`EndAt NN`, `Status smallint NN default 1` (1 Queued · 2 Processing · 3 Ready · 4 Failed · 5 Expired — เลขห้าม renumber), `Progress smallint NN default 0`, `MediaSeconds` (ความยาวจริงของไฟล์ · สั้นกว่าที่ขอเกิน 10 วินาทีหรือเกิน 10% แล้วแต่ค่าไหนน้อยกว่า = ได้ภาพไม่ครบ ไม่ถูกใช้ซ้ำ — DL132), `FilePath varchar(500)` (relative กับ `STORAGE_LOCAL_DIR`), `FileName varchar(200)`, `FileSizeBytes bigint`, `Checksum varchar(64)` (SHA-256), `ErrorMessage varchar(500)` (ไทยสั้น ๆ), `RequestedBy NN → Users`, `RequestedAt`, `StartedAt`, `CompletedAt`, `ExpiresAt` (= `CompletedAt` + 24 ชม.), `CreatedAt`, `UpdatedAt` · index `IX_EvidenceExport_Range (DeviceId, Channel, StartAt, EndAt)`, `IX_EvidenceExport_Status (Status, ExpiresAt)`, `IX_EvidenceExport_User (RequestedBy, RequestedAt)`, `IX_EvidenceExport_WorkOrder (WorkOrderId) WHERE WorkOrderId IS NOT NULL` (`0017_fk_indexes`) · migration `0015` เดียวกันเพิ่ม setting `streaming.download-max-minutes` · **ยังไม่มี `TrackingSessionId FK`** — ตาราง `TrackingSessions` สร้างแล้วใน `0016` (P2 ฝั่งกล้อง) แต่คอลัมน์นี้เพิ่มพร้อม matching / ป้ายใบงาน (P3b) · `FilePath` = path บน **Local disk PVC** (`STORAGE_DRIVER=local`) ที่ `worker-media` เขียนและ `api` stream ให้ดาวน์โหลด (DL34) · ไฟล์ลบหลัง 24 ชม. (`EvidenceCleanup`) · แถวเก็บ 12 เดือนเป็นหลักฐานว่าใครดึงอะไร
- **GpsExports** — **สร้างแล้ว** ใน `0019_gps_exports` (DL106): คิวงาน export พิกัด GPS เป็นไฟล์ Excel ของผู้ใช้ที่มี `tracking:export` · `Id`, `Status smallint NN default 1` (1 Queued · 2 Processing · 3 Ready · 4 Failed · 5 Expired — เลขเดียวกับ `EvidenceExports` ห้าม renumber · `CK_GpsExport_Status` = 1–5), `Progress smallint NN default 0`, `DeviceIds bigint[] NN` (1–30 ตัว เรียงตาม `DeviceCode` ตอนสร้าง · **ไม่มี FK** เพราะ `Devices` ลบแบบ soft เท่านั้น), `FromDate`/`ToDate date NN` (วันตามเวลาไทยที่ผู้ใช้ขอ), `StartAt`/`EndAt NN` (ช่วงจริงที่อ่าน · `EndAt` ถูกตัดที่เวลาเริ่มประมวลผลเมื่อ `ToDate` เป็นวันนี้), `RowCount bigint` (นับจากแถวที่เขียนจริง), `FilePath varchar(500)` (relative กับ `STORAGE_LOCAL_DIR` · `gps-exports/…`), `FileName varchar(200)`, `FileSizeBytes bigint`, `Checksum varchar(64)` (SHA-256), `ErrorMessage varchar(500)` (ไทยสั้น ๆ), `RequestedBy NN → Users`, `RequestedAt`, `StartedAt`, `CompletedAt`, `ExpiresAt` (= `CompletedAt` + 24 ชม.), `CreatedAt`, `UpdatedAt` · index `IX_GpsExport_User (RequestedBy, RequestedAt)`, `IX_GpsExport_Status (Status, ExpiresAt)` (FK `RequestedBy` ขึ้นต้น index แรกจึงผ่าน test FK-index) · `CK_GpsExport_Range (FromDate <= ToDate)`, `CK_GpsExport_Devices (cardinality(DeviceIds) between 1 and 30)` · migration `0019` เดียวกันเพิ่ม permission `tracking:export` + grant `SUPER_ADMIN` / `ADMIN` / `OPERATOR` (`ON CONFLICT DO NOTHING`) · ไฟล์อยู่บน Local disk PVC ใต้ `gps-exports/` (worker `media` เขียน · `api` stream ให้ดาวน์โหลดด้วย ticket · ลบหลัง 24 ชม. โดย cleanup ตัวเดียวกับ MP4) · ผู้ใช้หนึ่งคนเก็บไฟล์ Ready ได้ 3 ไฟล์ล่าสุด · ไม่ใช้ไฟล์ร่วมข้ามผู้ใช้ · แถวเก็บ 12 เดือนเป็นหลักฐานว่าใครดึงพิกัดของกล้องใด

### H. Notifications & System

- **Alerts** — `Id`, `AlertType NN`, `Severity NN`, `Status NN`, `DeviceId`, `TeamId`, `WorkOrderId`, `TrackingSessionId`, `BookingJobId`, `Title`, `Message`, `Data jsonb`, `DedupeKey varchar(150)`, `OccurredAt NN`, `AcknowledgedAt/By`, `ResolvedAt/By` · **`UQ_Alerts_OpenDedupe (DedupeKey) WHERE Status IN (1,2)`** (กัน alert ซ้ำ — reference ใช้ logic ในโค้ด) · IX `IX_Alerts_Status (Status, Severity, OccurredAt DESC)`, `IX_Alerts_WorkOrder (WorkOrderId) WHERE WorkOrderId IS NOT NULL`, `IX_Alerts_BookingJob (BookingJobId) WHERE BookingJobId IS NOT NULL` (`0017_fk_indexes`) · **สร้างใน P1** (`server/drizzle/0005_p1_devices.sql` — DL66) เพื่อเขียน alert 13: FK `DeviceId`, `TeamId`, `AcknowledgedBy`, `ResolvedBy` · FK `WorkOrderId` / `BookingJobId` เพิ่มใน `0012_p3a_booking` · `TrackingSessionId` เป็น bigint **ไม่มี FK** (soft reference)
- **Notifications** — กล่องข้อความของแอปมือถือ + สถานะ push · **สร้างแล้ว** ใน `0018_p5_mobile` (DL105 · DL101 แก้ DL66 ข้อ 3) · หน้า แจ้งเตือน บน web อ่าน `Alerts` ตรง ไม่ใช้ตารางนี้ (DL101)

| Column | Type | Null | หมายเหตุ |
|---|---|---|---|
| Id | bigint identity | PK | |
| UserId | bigint | NN | FK → Users (ผู้รับ) |
| NotificationType | smallint | NN | 1 TeamJobCreated (§4.3) |
| Title | varchar(200) | NN | เช่น "ใบงานใหม่ของทีม" |
| Body | varchar(500) | NN | `{workOrderNo} · {title}` + " · เริ่ม dd/MM/yyyy HH:mm" (Bangkok) เมื่อมีเวลาเริ่มตามแผน |
| Data | jsonb | NN | default `'{}'` · เช่น `{ "workOrderId": "1042" }` — **ไม่มี FK** ไปใบงาน (retention ลบใบงานก่อนครบ 90 วันได้) |
| PushStatus | smallint | NN | default 1 Pending · `CK_Notif_PushStatus` (`IN (1,2,3,4)`) |
| PushAttempts | smallint | NN | default 0 · นับทุกครั้งที่เรียก provider · ครบ 5 ⇒ Failed |
| SentAt | timestamptz | | เวลาที่ส่งสำเร็จ |
| ReadAt | timestamptz | | อ่านแล้ว (อ่านซ้ำคงค่าแรก) |
| CreatedAt | timestamptz | NN | default `now()` |

Index: `IX_Notif_Unread (UserId) WHERE ReadAt IS NULL` · `IX_Notif_User_Created (UserId, CreatedAt DESC)` · `IX_Notif_PushPending (CreatedAt) WHERE PushStatus = 1` (`PushSweep`) · **`UQ_Notif_TeamJob (UserId, (Data->>'workOrderId')) WHERE NotificationType = 1`** (กันแจ้งซ้ำเมื่อ inbox ประมวลผลซ้ำ) · ตัด `AlertId` / `Channel` / `Status` ของแบบ reference (ไม่มี alert เข้ามือถือ — DL47) · เขียนโดย `TeamJobNotifier` ใน transaction ของ inbox processor · retention 90 วันตาม `CreatedAt` (§4.5)

- **AuditLogs** — partitioned รายเดือนตาม `OccurredAt` · คอลัมน์ตาม reference (`UserId`, `ActorUsername`, `ActorRole`, `Action`, `ResourceType`, `ResourceId`, `Changes jsonb`, `HttpMethod`, `RequestPath`, `Result`, `Ip`, `UserAgent`, `OccurredAt`) + `CorrelationId` · PK `(OccurredAt, Id)`
- **Settings** — port ตรง (`SettingKey UQ`, `SettingValue text`, `ValueType`, `Category`, `IsSystem`) · bounds อยู่ในโค้ด (`setting-spec.ts`)

รวม **33 ตาราง** (reference 33 · เพิ่ม `GpsExports` — DL106 · ตัด `Depots` — DL131) — ตัดตารางที่ผูก dashcam/approval/company/site/แผนก (`Departments` — DL53) และเพิ่มตารางสำหรับ team, session, Booking integration · ไม่มี `IntegrationOutbox` (ไม่มี write-back ไป Booking — DL31, DL46) · ไม่มีตารางใหม่จาก DL46/DL47 (เพิ่มแค่คอลัมน์) · รายการครบอยู่ใน README (Recommended Database Schema)

### I. DSS middleware (schema `dss` — ไม่ใช่ของ NestJS)

- **`dss."RequestLogs"`** — ประวัติ request หลักที่เข้า DSS middleware (`psd-bwc-dss-services`) สำหรับดูสถิติการใช้งานและ monitor · DSS middleware เป็นผู้สร้างและเขียนเองผ่าน `REQUEST_LOG_DATABASE_URL` (ว่าง = ไม่เก็บ) · NestJS ไม่อ่าน/ไม่เขียน และ**ไม่นับรวมใน 33 ตารางข้างบน**
- คอลัมน์: `Id bigint identity PK`, `OccurredAt timestamptz NN`, `Client varchar(50)` (ชื่อผู้เรียกจาก JWT `kid` เช่น `smart-booking`), `Method varchar(10) NN` (`WS` = WebSocket), `Path varchar(300) NN`, `DeviceCode varchar(64)`, `StatusCode smallint NN`, `ResultCode integer` (`code` ของ DSS — DSS ตอบ HTTP 200 แม้ล้มเหลว), `DurationMs integer NN`, `ClientIp varchar(45)`, `UserAgent varchar(300)`, `Detail varchar(300)` · IX `IX_RequestLogs_Occurred (OccurredAt DESC)`, `IX_RequestLogs_Device (DeviceCode, OccurredAt DESC)`
- ไม่เก็บ polling / request ที่ถี่มาก: `/health`, `/body-camera/proxy` (HLS), `/api/v1/location` (GpsPoll ทุก 15s) — ตั้งได้ที่ `REQUEST_LOG_EXCLUDE_PATHS` · DDL อยู่ที่ `psd-bwc-dss-services/deploy/request-logs.sql`

---

## 4.5 Data Lifecycle, Retention & Archiving

Retention ตามที่ผู้ใช้ยืนยัน **[Confirmed — Q12]**: GPS 3 เดือน · ใบงาน 3 เดือน · audit log 12 เดือน · วิดีโอบน DSS 3 เดือน (infra จัดการ) — **ไม่มี archive** (ลบตามกำหนด ลดภาระ PDPA)

| ข้อมูล | เก็บใน DB | วิธีลบ | หมายเหตุ |
|---|---|---|---|
| GpsLocations | 3 เดือน (เดือนปัจจุบัน + 3 partition ก่อนหน้า) | `DROP PARTITION` | job `PartitionMaintenance` (P1) สร้างเดือนปัจจุบัน + 2 เดือนถัดไปล่วงหน้า · ลบโดย job `Retention` (ทำแล้ว — DL92) |
| DeviceStatusHistory | 3 เดือน (DL72) | DELETE batch รายวัน | ลบโดย job `Retention` (ทำแล้ว — DL92) |
| WorkOrders + WorkOrderEvents + TrackingSessions + MatchAttempts | 3 เดือนนับจาก `ClosedAt` (ใบที่ยัง Open ไม่ลบ) | job `Retention` รายวัน (ทำแล้ว — DL92) ลบเป็นชุดตามลำดับ FK: sessions → events → WO → BookingJobs (`MatchAttempts` เพิ่มกฎตอนสร้างตาราง) | session ที่ไม่มี WO ลบเมื่อ `EndedAt` เกิน 3 เดือน · ใบที่มี session เปิดอยู่ไม่ลบ · session ที่ปิดล่าสุดของกล้องแต่ละตัวไม่ลบ (และใบงานที่ผูกมันเก็บต่อ — ดูข้อด้านล่าง) |
| BookingJobs | 3 เดือนหลังงานจบ (และไม่มี WO ที่ยังเก็บอยู่อ้างถึง) | DELETE batch | |
| RecordingSegments (ยังไม่สร้าง — DL91) | 30 วัน (ตรงกับที่หน้า วิดีโอย้อนหลัง ค้นได้ — DL87) | DELETE batch | เพิ่มกฎตอนสร้างตาราง · วิดีโอจริงอยู่ที่ DSS — infra จัดการ retention |
| AuditLogs | 12 เดือน | `DROP PARTITION` | partition ล่วงหน้าสร้างโดย `PartitionMaintenance` เหมือน `GpsLocations` (P1) · ลบโดย job `Retention` (ทำแล้ว — DL92) |
| StreamingSessions / TalkSessions / EvidenceExports / GpsExports (แถว) | 12 เดือน (ตาม audit) | DELETE batch | ลบเฉพาะที่จบแล้ว (`EndedAt` ไม่ null · export สถานะ Failed / Expired) · ใครดู/ดึงอะไรเมื่อไร · ไฟล์ MP4 และไฟล์ Excel (`gps-exports/`) บน Local disk PVC ลบหลัง 24 ชม. (`EvidenceCleanup` — DL34 · `GpsExportCleanup` — DL106) · `GpsExports` ลบตาม `RequestedAt` (DL106) |
| Alerts (ทำแล้ว — DL92) · Notifications (ทำแล้ว — DL105) | 90 วัน | DELETE batch | `Alerts` ลบทุกสถานะ · `Notifications` ลบตาม `CreatedAt` ทุกสถานะ (อ่าน / ไม่อ่าน · push สถานะใดก็ได้) · `UserDevices` / `PushTokens` ไม่มีกฎลบ |
| IntegrationInbox | 30 วัน เฉพาะแถวที่จบแล้ว (Dead เก็บจนกว่าจะ resolve — ประมวลผลใหม่จาก `Payload` ได้ DL54) | DELETE batch | ลบโดย job `Retention` เฉพาะ `Processed` (2) / `Ignored` (4) — `Pending` / `Failed` / `Dead` ไม่ลบไม่ว่าจะเก่าแค่ไหน (POST ที่รับแล้วไม่หาย แม้ worker `integration` หยุดไปหลายสัปดาห์) (DL92) |
| IntegrationCallLogs | 30 วัน | DELETE batch | ลบโดย job `Retention` (DL92) |
| AuthCodeRequests | 30 วัน | DELETE batch | ลบตาม `CreatedAt` ทุกสถานะ โดย job `Retention` (DL116) |
| RefreshTokens | 30 วันหลัง `ExpiresAt` | DELETE batch | แถวที่ยังเก็บและอ้าง token ที่ถูกลบ ให้ `ReplacedByTokenId` เป็น null · index `IX_RefreshTokens_ReplacedBy` (DL132) |
| `dss."RequestLogs"` | 90 วัน (`REQUEST_LOG_RETENTION_DAYS`) | DELETE batch รายวัน (ชุดละ 5000) โดย DSS middleware | ไม่ใช่ job ของ NestJS · `0` = ไม่ลบ |

**สถานะ: ทำแล้ว (DL92)** — job `Retention` (worker `tracking` · `server/src/modules/retention/` · ทุกวัน 03:30 Asia/Bangkok · **ไม่รันตอน worker start** · lock `retention:daily` TTL 1800 วินาที · ปิดด้วย `RETENTION_ENABLED=false`) ระยะเวลาเก็บเป็นค่าคงที่ในโค้ด ไม่ใช่ setting (นโยบายที่ยืนยันแล้ว — Q12) เวลาเทียบกับ DB `now()` อ่านครั้งเดียวต่อรอบ

- ลำดับต่อรอบ: `IntegrationCallLogs` → `IntegrationInbox` → `Alerts` → `Notifications` → `AuthCodeRequests` → `DeviceStatusHistory` → `TalkSessions` → `StreamingSessions` (ลบเมื่อไม่เหลือแถว talk) → `EvidenceExports` → `GpsExports` → ใบงาน (+ `WorkOrderEvents`, `BookingJobs`, `TrackingSessions` ที่ผูก) → `TrackingSessions` ที่ไม่มีใบงาน → `GpsLocations` → `AuditLogs`
- ลบเป็นชุดละ 5,000 แถว ไม่เกิน 200 ชุดต่อตารางต่อรอบ แต่ละชุดเป็น transaction ของตัวเอง · ใบงาน: ลำดับล็อก `BookingJobs` → `WorkOrders` → `TrackingSessions` ตรวจซ้ำใต้ล็อก (`FOR UPDATE`): ใบที่กลับมาเปิดระหว่างทางถูกข้าม ใบอื่นในชุดลบต่อ · ใบที่ปิดแล้วแต่ยังมี session เปิดไม่ถูกลบ
- session ที่ปิดล่าสุด (ตาม `StartedAt`) ของกล้องแต่ละตัวไม่ถูกลบไม่ว่าจะเก่าแค่ไหน (ทั้ง session ที่ไม่มีใบงานและที่ผูกใบงาน): `SessionSweep` ใช้ `EndedAt` ของมันเป็นจุดเริ่มต่ำสุดของ session ถัดไป (`lastEndedAt` ใน `onlineFromOf`) ถ้าลบไป กล้องที่กลับมาใช้งานอาจได้ session ที่เริ่มย้อนหลัง · ใบงานที่ผูก session นั้นจึงยังไม่ถูกลบ (พร้อม `BookingJobs` / events) จนกว่ากล้องจะปิด session ที่ใหม่กว่า — ค้างได้ไม่เกินหนึ่งใบต่อกล้อง
- null-out แทนการลบ (ข้อมูลที่เก็บนานกว่า): `Alerts.WorkOrderId` / `BookingJobId` · `EvidenceExports.WorkOrderId` · `WorkOrderEvents.BookingJobId` · `Alerts.TrackingSessionId` / `WorkOrderEvents.TrackingSessionId` (ไม่มี FK) · `TrackingSessions.PrevSessionId` ของ session ที่เก็บต่อ เมื่อ session ก่อนหน้าถูกลบ
- partition (`GpsLocations`, `AuditLogs`): DETACH + DROP ทีละ partition ใน transaction ของตัวเองด้วย `lock_timeout` 3 วินาที ถ้าล็อกไม่ได้ error ระบุชื่อ partition แล้วลองใหม่วันถัดไป · ก่อน drop ตรวจขอบบนจริงของ partition (`pg_get_expr(relpartbound)`) ต้องไม่เกิน cutoff: partition ที่ชื่อบอกเดือนเก่าแต่ช่วงจริงเลย cutoff ไม่ถูก drop และ log warning · `_default` ไม่ถูก drop แต่แถวเก่าถูกลบเป็นชุดด้วย PK ประกอบ (`GpsLocations`: `DeviceId`, `RecordedAt` · `AuditLogs`: `OccurredAt`, `Id`)
- error ของตารางหนึ่งถูกจับแล้วทำตารางถัดไปต่อ · `RetentionService.plan()` นับตรงกับที่ `apply()` จะลบ (เพดาน 1,000,000 ต่อตาราง) · ใบงานรายงาน `cascaded` = `BookingJobs` / `WorkOrderEvents` / `TrackingSessions` ที่ลบตามไปด้วย (plan กับ apply ตรงกัน) · partition รายงาน `partitionRows` = จำนวนแถวโดยประมาณของ partition ที่ drop (จาก `pg_class.reltuples`, 0 ถ้ายังไม่เคย analyze) · CLI `npm run retention:report` (อ่านอย่างเดียว) / `-- --apply` แสดงทั้งสองค่า โดยระบุว่า partition rows เป็นค่าประมาณ
- integration test อ่าน FK ทุกตัวที่ชี้มายังตารางที่ retention ดูแลจาก `pg_constraint` แล้วเทียบกับรายการคงที่ ⇒ FK ใหม่ทำให้ CI fail จนกว่าจะเพิ่มการจัดการใน retention
- ยังไม่มีตาราง ⇒ **เพิ่มกฎตอนสร้างตาราง**: `RecordingSegments`, `MatchAttempts` · `Notifications` ทำแล้ว (DL105 · อยู่ในรายการ FK ที่ integration test ตรึงไว้ด้วย แม้ยังไม่มี FK ชี้มา)
- **index บน FK (ทำแล้ว 2026-12-02 · `0017_fk_indexes`)**: `IX_TS_PrevSession`, `IX_WOEvents_BookingJob`, `IX_Talk_StreamingSession`, `IX_Alerts_WorkOrder`, `IX_Alerts_BookingJob`, `IX_EvidenceExport_WorkOrder` ⇒ การเช็ก FK ตอนลบ และการ null-out ไม่ต้อง scan ตารางลูกทั้งตาราง (เป็น partial index `WHERE … IS NOT NULL` ยกเว้น `TalkSessions.StreamingSessionId` ที่ NOT NULL) · integration test ตรวจว่า FK ทุกตัวที่ชี้มายังตารางที่ retention ดูแลมี index ที่ขึ้นต้นด้วยคอลัมน์ FK ⇒ FK ใหม่ที่ไม่มี index ทำให้ CI fail

> หลักฐานที่ต้องเก็บนานกว่า 3 เดือน ให้ export MP4 ออกไปเก็บนอกระบบก่อนครบกำหนด — การแสดงวันที่ข้อมูลจะถูกลบในหน้าใบงาน: ยังไม่ทำ

ประมาณปริมาณ GPS: 100 กล้อง (DL56) × poll ทุก 15s ⇒ สูงสุด ~0.58M แถว/วัน ถ้าทุกตัวมี fix ตลอด 24 ชม. · ใช้งานจริง (≈30% มี fix ~10 ชม./วัน) ≈ 72k แถว/วัน ≈ 2.2M แถว/เดือน — partition รายเดือนเหมาะสม

---

## 4.6 Index & Constraint Strategy

1. **ทุก query ของ list page มี index นำด้วยคอลัมน์ filter หลัก + เวลา DESC** (`(TeamId, OpenedAt DESC)` ฯลฯ) — pagination แบบ offset ได้ในเฟสแรก, เปลี่ยนเป็น keyset เมื่อเกิน 100k แถว
2. **Partial index สำหรับงานค้างของ worker** (`IX_TS_Unresolved` — session รอ re-match, inbox pending) — เล็กและเร็ว
3. **Exclusion constraint ต้องใช้ `btree_gist`** · Fallback ถ้าไม่ได้: คง partial unique "active ≤ 1" (`UQ_DevAsg_DeviceActive`, `UQ_TS_OpenPerDevice`) + ตรวจ overlap ใน service ภายใต้ `SELECT … FOR UPDATE` ของ `DeviceState` (lock order เดียวกันทั้งระบบ)
4. **GpsLocations**: PK `(DeviceId, RecordedAt)` ตอบ query history ต่ออุปกรณ์ · BRIN `(RecordedAt)` สำหรับ scan ข้ามอุปกรณ์ · ไม่สร้าง index อื่น · วัดบนเครื่อง dev (P1): ประวัติ 24 ชม. ของกล้อง 1 ตัวบนข้อมูล 10,000,000 แถว ตอบ 34–84 ms (เป้า < 2 วินาที) — query ใช้ `PK_GpsLocations` ของ partition เดือนนั้นเท่านั้น
5. **ไม่สร้าง FK จาก `GpsLocations`** (insert volume) — ความถูกต้องของ `DeviceId` มาจาก ingestion pipeline

---

## 4.7 Migration Strategy

1. **Baseline** `0000_baseline` จาก `drizzle-kit generate` — ตารางของ P0 ใน `schema.ts` (Roles, Users, Permissions, RolePermissions, UserDevices, RefreshTokens, PushTokens, Settings + `Departments` เดิม) · **`0002_drop_departments`** (DL53): ลบ FK / index / คอลัมน์ `Users.DepartmentId`, `Employees.DepartmentId` แล้ว `DROP TABLE "Departments"` (ไม่ใช้ `CASCADE` — มี object อื่นอ้างถึงให้ migration fail แทนการลบเงียบ) · **ช่วง dev (ก่อน go-live production ครั้งแรก) ข้อมูลใน DB ทิ้งได้** — แก้ / รวม / generate migration ใหม่ทั้งชุด และ drop-recreate DB ได้ (DL50) · **หลัง go-live: append-only** ไม่แก้ไฟล์ที่ apply แล้ว เพิ่มไฟล์ใหม่ต่อท้ายเท่านั้น
2. **`0001_extensions_partitions` (custom SQL — P0)**: `CREATE EXTENSION btree_gist` · `AuditLogs` แบบ `PARTITION BY RANGE ("OccurredAt")` (PK `(OccurredAt, Id)`, `Id` ใช้ sequence `AuditLogs_Id_seq`) + partition `AuditLogs_default` + block `DO $$` สร้าง `AuditLogs_YYYYMM` ของเดือนปัจจุบันและ 2 เดือนถัดไป (ขอบเดือน UTC) + index `IX_AuditLogs_Occurred (OccurredAt DESC)`, `IX_AuditLogs_User (UserId, OccurredAt DESC)` บนตารางแม่
3. **Migration ของ P2 (มีแล้ว)**: `0016_p2_tracking_sessions` (`TrackingSessions` + index / CHECK ตามชื่อใน code + `EX_TS_NoOverlap` EXCLUDE gist + คอลัมน์ `DeviceState.ObservationGapFrom` / `ObservationGapUntil` + settings 4 ตัว Category `session` — DL89)
3. **Migration index บน FK (มีแล้ว)**: `0017_fk_indexes` (drizzle-kit generate — 6 index บน FK ที่ retention ใช้ตอนลบ / null-out ดู §4.5)
3. **Migration ของ P5 (มีแล้ว)**: `0018_p5_mobile` (`Notifications` + `CK_Notif_PushStatus` + 4 index · `IX_WO_LeaderUser` · data: grant `TEAM_LEADER` = `work-orders:read`, `booking:read`, `devices:read`, `streaming:view-live`, `notifications:read` แบบ `ON CONFLICT DO NOTHING` — DL105) · `0020_team_leader_gps` (data อย่างเดียว: grant `TEAM_LEADER` = `tracking:view` แบบ `ON CONFLICT DO NOTHING` — DL107)
3. **Migration ผูกเครื่อง + PIN (มีแล้ว)**: `0021_mobile_pin_binding` (drizzle-kit generate — `AuthCodeRequests` + 3 CHECK + 5 index + FK `UserId` / `DecidedBy` · คอลัมน์ใหม่ของ `Users` (`EmployeeCode` + `UQ_Users_EmployeeCode`, `PinHash`, `PinSetAt`, `SelfServiceFailedCount`, `SelfServiceLockedAt`, `LastSelfResetAt`) และ `UserDevices` (`PublicKey`, `RecoveryPublicKey`, `BoundAt`, `PinFailedCount`, `PinLockedAt`, `LastNonce` + `CK_UserDevices_Keys`) · ไม่มี data — DL116)
3. **Migration คำขอรหัสตั้งค่า (มีแล้ว)**: `0023_setup_code_request` (drizzle-kit generate — คอลัมน์ `Users.SetupCodeRequestedAt` · ไม่มี data — DL124)
3. **Migration ภาพสดผูกกับเครื่อง (มีแล้ว)**: `0024_stream_user_device` (drizzle-kit generate — คอลัมน์ `StreamingSessions.UserDeviceId` + FK `UserDevices` + `IX_Stream_UserDevice` partial `WHERE "UserDeviceId" IS NOT NULL` · ไม่มี data — DL127)
3. **Migration ตัด `Depots` (มีแล้ว)**: `0030_drop_depots` (drizzle-kit generate + data — ลบตาราง `Depots`, คอลัมน์ `DeviceState.IsAtDepot`, setting `depot.fix-max-age-minutes` · session ที่เคยเป็น `Classified` กลับเป็น `AwaitingMatch` — DL131)
3. **Migration ลบ refresh token เก่า (มีแล้ว)**: `0031_refresh_token_retention` (drizzle-kit generate — `IX_RefreshTokens_ReplacedBy` · ไม่มี data — DL132)
3. **Migration รหัสตั้งค่ารหัสผ่านของผู้ใช้เว็บ (มีแล้ว)**: `0022_web_setup_code` (drizzle-kit generate — คอลัมน์ `Users.SetupCodeHash`, `SetupCodeExpiresAt`, `SetupCodeAttempts` + `CK_Users_SetupCode` · ไม่มี data — DL117)
3. **Migration ของ GPS export (มีแล้ว)**: `0019_gps_exports` (`GpsExports` + 2 index + 3 CHECK + FK `RequestedBy` · data: permission `tracking:export` + grant `SUPER_ADMIN` / `ADMIN` / `OPERATOR` แบบ `ON CONFLICT DO NOTHING` — DL106)
3. **Migration ของ P4 (มีแล้ว)**: `0015_p4_evidence_exports` (`EvidenceExports` + index + setting `streaming.download-max-minutes` — DL88) ต่อจาก `0013_p4_live_streaming` / `0014_p4_talk`
3. **Migration ของ P1 (มีแล้ว)**: `0005_p1_devices` (drizzle-kit generate — `Devices`, `DeviceState`, `DeviceStatusHistory`, `Teams`, `TeamMembers`, `Depots` (ลบแล้วใน `0030`), `Alerts`) + `0006_p1_tracking_custom` (custom SQL — `GpsLocations` partitioned + BRIN แบบเดียวกับ `AuditLogs`, `EX_TeamMembers_LeaderNoOverlap` และ settings ของ P1 Category `tracking`) · **Custom SQL ของ phase ถัดไป** (ช่วง dev แก้ไฟล์เดิมแล้ว reset DB หรือแยกไฟล์ใหม่ก็ได้ — DL50): exclusion constraints ใส่ใน migration ของ phase ที่สร้างตารางนั้น เพราะ drizzle-kit generate `EXCLUDE` ไม่ได้: `EX_TS_NoOverlap` (P2) · `EX_DevAsg_NoOverlap` (phase ที่สร้าง `DeviceAssignments`) — ตัวอย่างใน §4.9
4. **Reference data ผ่าน custom data migration** (`npm run db:generate -- --custom`, ทุก statement `ON CONFLICT DO NOTHING`): roles, permissions, role-permissions, settings defaults — ของ P0 คือ **`0003_reference_data`** (5 role, catalog 24 ตัว + สิทธิ์ตั้งต้นของแต่ละ role, `auth.max-failed-logins` / `auth.lockout-minutes`) สร้างจาก `server/src/common/auth/permission-catalog.ts` และมี `reference-data.int-test.ts` กันไม่ให้ SQL กับ catalog เพี้ยนกัน · **seed ใช้เฉพาะ dev** (`npm run db:seed` — ผู้ใช้ทดสอบ 1 บัญชีต่อ role โดยรหัสอ้างอิงหัวหน้าทีมเก็บใน Users · ปฏิเสธเมื่อ `NODE_ENV=production`) (แก้กับดัก "ห้ามรัน seed ใน production" ของ reference)
5. **Partitioned tables** ประกาศ `pgTable` ใน `server/src/db/schema.partitioned.ts` ซึ่ง **ไม่อยู่ใน `schema` path ของ `drizzle.config.ts`** ⇒ drizzle-kit ไม่ generate DDL ให้ แต่ query แบบ typed ได้ · มี `AuditLogs` (P0) และ `GpsLocations` (P1)
6. **Drift gate**: port `guardMigrationsOrExit()` (`server/src/db/migration-status.ts`, `assert-migrations.ts`) + advisory lock ตอน migrate · production รัน migrate เป็น step แยกก่อน deploy (reference ยังไม่มีใน Dockerfile — ต้องทำ)
7. **ไม่ย้ายข้อมูลจากระบบเดิม** **[Confirmed — Q13]** — เป็นระบบใหม่ทั้งหมด ระบบเดิมใช้เป็น reference เท่านั้น · master data ตั้งใหม่ในระบบนี้: ผู้ใช้ (รวมสร้างจาก Entra) ตั้งผ่านหน้าจอ · อุปกรณ์ sync จาก DSS อัตโนมัติ · ทีม / หัวหน้าทีมเกิดจากใบงาน Booking · ฐานยังไม่มีหน้าจัดการ (DL53)
   - **ใช้ database ใหม่ ไม่ migrate ทับ DB ของระบบเดิม** (DL60 — ระบบนี้ deploy ทับระบบเดิม `psd-bwc-web-backend`): ทั้งสองใช้ตาราง `drizzle.__drizzle_migrations` ตัวเดียวกัน (ระบบเดิม apply ไว้แล้ว 0000–0031) และชื่อตารางชนกันครบทุกตารางของ P0 (`Users`, `Roles`, `Users`, `Settings`, `RefreshTokens` ฯลฯ) ⇒ migrate จะหยุดเพราะ migration ถูกข้าม หรือ `0000_baseline` ล้มกลางทาง · production ใช้ database ใหม่บน PostgreSQL เดิม (DL97 · แทน DL94) โดยให้ user ของแอปเป็น owner (`docs/runbooks/deploy-azure.md` §2) · DB ของระบบเดิมเก็บไว้ใช้ rollback แล้วค่อย drop
8. **Schema `dss` อยู่นอก drizzle** — `drizzle.config.ts` ไม่ได้ตั้ง `schemaFilter` ⇒ drizzle-kit ดูแค่ `public` จึงไม่ยุ่งกับ `dss."RequestLogs"` · **อย่าเพิ่ม `dss` ใน `schemaFilter`** (drizzle-kit จะเห็นตารางนี้เป็นส่วนเกินและเสนอให้ลบ) · DSS middleware สร้าง schema + ตารางเองตอนเขียนครั้งแรก (`CREATE SCHEMA/TABLE IF NOT EXISTS`) และสร้างใหม่เองถ้าตารางหายระหว่างรัน ⇒ drop-recreate DB ช่วง dev (DL50) ไม่ต้อง restart DSS middleware · ถ้า DB user ไม่มีสิทธิ์ `CREATE` ให้ DBA รัน `deploy/request-logs.sql` ของ `psd-bwc-dss-services` และ GRANT ก่อน
9. **ลบตารางหรือคอลัมน์ช้ากว่าโค้ดหนึ่งรุ่น** (DL132): รุ่นแรกเลิกอ่านและเขียน รุ่นถัดไปค่อยมี migration `DROP` ⇒ ถอย image ได้หนึ่งรุ่นเสมอ · `0030_drop_depots` ลบในรุ่นเดียวกับที่เลิกใช้ จึงถอยข้ามไม่ได้ (runbook `deploy-azure.md` §7.1)

---

## 4.8 ตัวอย่าง Drizzle Schema

```ts
// server/src/db/schema.ts (ตัดตอน · ตารางของ phase หลัง P0 — เขียนตาม convention ของ code จริง:
// export ชื่อ PascalCase ตรงกับชื่อตาราง + helper จาก ./columns)
import { sql } from 'drizzle-orm';
import {
  pgTable, varchar, smallint, boolean, integer, jsonb, char,
  doublePrecision, date, unique, uniqueIndex, index, check, type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import {
  pkId, ref, tstz, createdAt, updatedAt, auditActor, softDelete, notDeleted,
} from './columns';
// pkId() = bigint identity PK · ref(name, () => T.Id) = bigint FK · tstz(name) = timestamptz

export const Teams = pgTable('Teams', {
  Id: pkId(),
  Code: varchar('Code', { length: 30 }).notNull(),
  Name: varchar('Name', { length: 200 }).notNull(),
  BookingTeamRef: varchar('BookingTeamRef', { length: 64 }), // inbox processor สร้างทีมจาก teamRef (DL53)
  IsActive: boolean('IsActive').notNull().default(true),
  CreatedAt: createdAt(),
  UpdatedAt: updatedAt(),
  ...auditActor(),
  ...softDelete(),
}, (t) => [
  uniqueIndex('UQ_Teams_Code').on(t.Code).where(notDeleted(t)),
  uniqueIndex('UQ_Teams_BookingRef').on(t.BookingTeamRef)
    .where(sql`"BookingTeamRef" IS NOT NULL AND "IsDeleted" = false`),
]);

export const BookingJobs = pgTable('BookingJobs', {
  Id: pkId(),
  SourceSystem: varchar('SourceSystem', { length: 30 }).notNull().default('BOOKING'),
  ExternalJobId: varchar('ExternalJobId', { length: 100 }).notNull(),
  ExternalJobNo: varchar('ExternalJobNo', { length: 50 }),
  DoNo: varchar('DoNo', { length: 50 }), // DL46 — แสดงผล + ค้นหา ไม่ใช่ matching key
  ShNo: varchar('ShNo', { length: 50 }), // DL46
  ExternalUpdatedAt: tstz('ExternalUpdatedAt'),
  Status: smallint('Status').notNull(),
  RawStatus: varchar('RawStatus', { length: 50 }),
  Title: varchar('Title', { length: 300 }),
  BookingTeamRef: varchar('BookingTeamRef', { length: 64 }),
  TeamId: ref('TeamId', () => Teams.Id),
  BookingLeaderRef: varchar('BookingLeaderRef', { length: 64 }),
  LeaderUserId: ref('LeaderUserId', () => Users.Id),
  ScheduledDate: date('ScheduledDate', { mode: 'string' }),
  PlannedStartAt: tstz('PlannedStartAt'),
  PlannedEndAt: tstz('PlannedEndAt'),
  SiteLat: doublePrecision('SiteLat'),
  SiteLng: doublePrecision('SiteLng'),
  Raw: jsonb('Raw').notNull(),
  PayloadHash: char('PayloadHash', { length: 64 }).notNull(),
  MappingIssues: smallint('MappingIssues').array(),
  FirstSyncedAt: tstz('FirstSyncedAt').notNull().defaultNow(), // ได้รับข้อมูลครั้งแรก
  LastSyncedAt: tstz('LastSyncedAt').notNull().defaultNow(),   // ได้รับข้อมูลครั้งล่าสุด
  SourceMissingSince: tstz('SourceMissingSince'),              // เฉพาะ reconcile (read API — optional)
}, (t) => [
  uniqueIndex('UQ_BookingJobs_External').on(t.SourceSystem, t.ExternalJobId),
  index('IX_BookingJobs_TeamRef_Start').on(t.BookingTeamRef, t.PlannedStartAt),
  index('IX_BookingJobs_LeaderRef_Start').on(t.BookingLeaderRef, t.PlannedStartAt),
  index('IX_BookingJobs_Team_Start').on(t.TeamId, t.PlannedStartAt),
  index('IX_BookingJobs_DoNo').on(t.DoNo).where(sql`"DoNo" IS NOT NULL`),
  index('IX_BookingJobs_ShNo').on(t.ShNo).where(sql`"ShNo" IS NOT NULL`),
  check('CK_BookingJobs_Window',
    sql`"PlannedEndAt" IS NULL OR "PlannedStartAt" IS NULL OR "PlannedEndAt" >= "PlannedStartAt"`),
]);

export const WorkOrders = pgTable('WorkOrders', {
  Id: pkId(),
  WorkOrderNo: varchar('WorkOrderNo', { length: 30 }).notNull(),
  Title: varchar('Title', { length: 300 }).notNull(),
  Status: smallint('Status').notNull().default(6), // 6 Planned (DL37)
  CloseReason: smallint('CloseReason'),
  BookingJobId: ref('BookingJobId', () => BookingJobs.Id).notNull(),
  TeamId: ref('TeamId', () => Teams.Id),
  LeaderUserId: ref('LeaderUserId', () => Users.Id),
  OpenedAt: tstz('OpenedAt'),
  LastActivityAt: tstz('LastActivityAt'),
  ClosedAt: tstz('ClosedAt'),
  NeedsReview: boolean('NeedsReview').notNull().default(false),
  ReviewReasons: smallint('ReviewReasons').array(),
  Note: varchar('Note', { length: 2000 }),
  RowVersion: integer('RowVersion').notNull().default(1),
  CreatedAt: createdAt(),
  UpdatedAt: updatedAt(),
}, (t) => [
  uniqueIndex('UQ_WO_No').on(t.WorkOrderNo),
  unique('UQ_WO_BookingJob').on(t.BookingJobId),
  index('IX_WO_Status_Opened').on(t.Status, t.OpenedAt.desc()),
  index('IX_WO_Team_Opened').on(t.TeamId, t.OpenedAt.desc()),
  check('CK_WO_Closed', sql`("Status" IN (2, 3)) = ("ClosedAt" IS NOT NULL)`),
]);

export const TrackingSessions = pgTable('TrackingSessions', {
  Id: pkId(),
  DeviceId: ref('DeviceId', () => Devices.Id).notNull(),
  TeamId: ref('TeamId', () => Teams.Id),
  WorkOrderId: ref('WorkOrderId', () => WorkOrders.Id),
  StartedAt: tstz('StartedAt').notNull(),
  EndedAt: tstz('EndedAt'),
  StartInferred: smallint('StartInferred').notNull().default(1),
  EndReason: smallint('EndReason'),
  MatchState: smallint('MatchState').notNull().default(2),
  Classification: smallint('Classification'),
  ClassifiedAt: tstz('ClassifiedAt'),
  PrevSessionId: ref('PrevSessionId', (): AnyPgColumn => TrackingSessions.Id),
  RecordedSeconds: integer('RecordedSeconds'),
  RecordingIndexedAt: tstz('RecordingIndexedAt'),
  CreatedAt: createdAt(),
  UpdatedAt: updatedAt(),
}, (t) => [
  uniqueIndex('UQ_TS_OpenPerDevice').on(t.DeviceId).where(sql`"EndedAt" IS NULL`),
  index('IX_TS_WorkOrder').on(t.WorkOrderId),
  index('IX_TS_PrevSession').on(t.PrevSessionId).where(sql`"PrevSessionId" IS NOT NULL`),
  index('IX_TS_Device').on(t.DeviceId, t.StartedAt.desc()),
  index('IX_TS_Team').on(t.TeamId, t.StartedAt.desc()),
  index('IX_TS_Unresolved').on(t.StartedAt).where(sql`"MatchState" IN (2,3)`),
  check('CK_TS_Window', sql`"EndedAt" IS NULL OR "EndedAt" > "StartedAt"`),
  check('CK_TS_Attached', sql`("MatchState" = 1) = ("WorkOrderId" IS NOT NULL)`),
]);
```

## 4.9 ตัวอย่าง Custom Migration SQL

**P0 (มีแล้ว)** — `server/drizzle/0001_extensions_partitions.sql` (ตัดตอน · ดูไฟล์จริงสำหรับคอลัมน์ครบ)

```sql
CREATE EXTENSION IF NOT EXISTS btree_gist;
--> statement-breakpoint
CREATE SEQUENCE IF NOT EXISTS "AuditLogs_Id_seq" AS bigint;
--> statement-breakpoint
CREATE TABLE "AuditLogs" (
  "Id"         bigint      NOT NULL DEFAULT nextval('"AuditLogs_Id_seq"'),
  -- ... คอลัมน์ตาม §4.4 ...
  "OccurredAt" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "PK_AuditLogs" PRIMARY KEY ("OccurredAt", "Id")
) PARTITION BY RANGE ("OccurredAt");
--> statement-breakpoint
ALTER SEQUENCE "AuditLogs_Id_seq" OWNED BY "AuditLogs"."Id";
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "AuditLogs_default" PARTITION OF "AuditLogs" DEFAULT;
--> statement-breakpoint
DO $$
DECLARE
  month_start timestamp := date_trunc('month', now() AT TIME ZONE 'UTC');
  i int;
  from_ts timestamptz;
  to_ts timestamptz;
BEGIN
  FOR i IN 0..2 LOOP
    from_ts := (month_start + make_interval(months => i)) AT TIME ZONE 'UTC';
    to_ts := (month_start + make_interval(months => i + 1)) AT TIME ZONE 'UTC';
    EXECUTE format(
      'CREATE TABLE IF NOT EXISTS %I PARTITION OF "AuditLogs" FOR VALUES FROM (%L) TO (%L)',
      'AuditLogs_' || to_char(month_start + make_interval(months => i), 'YYYYMM'),
      from_ts,
      to_ts
    );
  END LOOP;
END
$$;
--> statement-breakpoint
CREATE INDEX "IX_AuditLogs_Occurred" ON "AuditLogs" ("OccurredAt" DESC);
--> statement-breakpoint
CREATE INDEX "IX_AuditLogs_User" ON "AuditLogs" ("UserId", "OccurredAt" DESC);
```

**P1 (มีแล้ว)** — `server/drizzle/0006_p1_tracking_custom.sql` (ตัดตอน · ตาราง P1 ที่เหลืออยู่ใน `0005_p1_devices` ที่ drizzle-kit generate)

```sql
-- GpsLocations partitioned (pattern เดียวกับ AuditLogs)
CREATE TABLE "GpsLocations" (
  "DeviceId"       bigint           NOT NULL,
  "RecordedAt"     timestamptz      NOT NULL,
  "ReceivedAt"     timestamptz      NOT NULL DEFAULT now(),
  "Lat"            double precision NOT NULL,
  "Lng"            double precision NOT NULL,
  "SpeedKph"       real,
  "Heading"        smallint,
  "AltitudeM"      real,
  "SatelliteCount" smallint,
  "IsValidFix"     boolean          NOT NULL DEFAULT true,
  "BatteryPercent" smallint,
  CONSTRAINT "PK_GpsLocations" PRIMARY KEY ("DeviceId", "RecordedAt")
) PARTITION BY RANGE ("RecordedAt");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "GpsLocations_default" PARTITION OF "GpsLocations" DEFAULT;
--> statement-breakpoint
-- ละไว้: block DO $$ แบบเดียวกับ AuditLogs สร้าง GpsLocations_YYYYMM เดือนปัจจุบัน + 2 เดือนถัดไป
-- (ขอบเดือน UTC) เป็น statement แยกของตัวเอง
CREATE INDEX "IX_GpsLocations_RecordedAt_brin"
  ON "GpsLocations" USING brin ("RecordedAt"); -- สร้างบนตารางแม่ ⇒ ทุก partition ได้ index อัตโนมัติ
--> statement-breakpoint
-- exclusion constraint ของ TeamMembers (ตารางสร้างใน 0005_p1_devices)
ALTER TABLE "TeamMembers" ADD CONSTRAINT "EX_TeamMembers_LeaderNoOverlap"
  EXCLUDE USING gist ("TeamId" WITH =, tstzrange("ValidFrom", "ValidTo", '[)') WITH &&)
  WHERE ("Role" = 1);
--> statement-breakpoint
-- settings ของ P1 (Part 3 §3.11 · bounds อยู่ใน src/common/settings/setting-spec.ts)
INSERT INTO "Settings" ("SettingKey", "SettingValue", "ValueType", "Category", "Description") VALUES
  ('gps.poll-interval-seconds', '15', 2, 'tracking', '…'),
  ('status.unknown-after-seconds', '120', 2, 'tracking', '…'),
  ('status.display-cache-seconds', '10', 2, 'tracking', '…'),
  ('tracking.stop-min-minutes', '5', 2, 'tracking', '…'),
  ('tracking.stop-radius-meters', '50', 2, 'tracking', '…')
ON CONFLICT ("SettingKey") DO NOTHING;
```

**P2 / phase ถัดไป (แผน — ยังไม่มีใน code)** — custom SQL ของแต่ละ phase · ช่วง dev แก้ไฟล์เดิมหรือแยกไฟล์ใหม่ (`npm run db:generate -- --custom --name=<ชื่อ>`) ก็ได้ (DL50)

```sql
-- P2: exclusion constraint ของ TrackingSessions
ALTER TABLE "TrackingSessions" ADD CONSTRAINT "EX_TS_NoOverlap"
  EXCLUDE USING gist ("DeviceId" WITH =, tstzrange("StartedAt", "EndedAt", '[)') WITH &&);
--> statement-breakpoint
-- phase ที่สร้าง DeviceAssignments
ALTER TABLE "DeviceAssignments" ADD CONSTRAINT "EX_DevAsg_NoOverlap"
  EXCLUDE USING gist ("DeviceId" WITH =, tstzrange("ValidFrom", "ValidTo", '[)') WITH &&);
```

> หมายเหตุ: `tstzrange(a, NULL)` = ช่วงไม่มีขอบบน จึงไม่ต้อง `COALESCE(EndedAt, 'infinity')` · partition ถัดไปสร้างโดย job `PartitionMaintenance` (worker role `tracking` · `server/src/modules/tracking/partition-maintenance.job.ts` · lock `partition:maintenance` TTL 300 วินาที · ตอน worker start แล้วทุก 24 ชม.) ทั้ง `GpsLocations` และ `AuditLogs`: เดือนปัจจุบัน + 2 เดือนถัดไป (ขอบเดือน UTC) idempotent ด้วย `CREATE TABLE IF NOT EXISTS … PARTITION OF` · index บนตารางแม่ถูกสร้างให้ partition ใหม่เอง job จึงไม่ต้องสร้าง index · partition `_default` รับแถวที่ไม่มี partition เดือนนั้นรองรับ: แถวใน `_default` **ไม่ถูกลบด้วย `DROP PARTITION`** และถ้า `_default` มีแถวในช่วงเดือนที่จะสร้าง `CREATE TABLE … PARTITION OF` จะ error ⇒ job ตรวจก่อน: `_default` มีแถวของเดือนนั้นแล้ว ⇒ ไม่สร้างเดือนนั้นและ log error (ต้องย้ายแถวออกก่อน) · รันทุกวันเพื่อให้ `_default` ว่างอยู่เสมอ · การ `DROP PARTITION` เก่าตาม retention ทำโดย job `Retention` (DL92 — Part 4 §4.5)
