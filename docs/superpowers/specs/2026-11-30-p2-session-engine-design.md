# P2 — Session engine ฝั่งกล้อง (`TrackingSessions` + `decide()` + `SessionSweep`)

> สถานะ: อนุมัติแล้ว (2026-11-30) · Phase P2 ส่วนที่ 1
> อ้างอิง: Part 3 §3.0, §3.1, §3.4 (state diagram + decision table) · Part 4 `TrackingSessions` + enum · Part 2 §2.4 (lock order) · Part 5 (`session:opened` / `session:closed`)
> ต้นแบบใน reference: `scheduler/camera-session.service.ts` คือ **anti-pattern** ที่ระบบนี้มาแทน (ใบงานเทียม + แถว seed สงวน, `.limit(100)` ไม่มี `ORDER BY`, loop เปิดใหม่) — ห้าม port

## 1. เป้าหมายและเหตุผล

ให้ระบบบันทึกเองว่ากล้องแต่ละตัว **เปิดใช้งานจริงช่วงไหน** เป็นแถวใน `TrackingSessions` (1 แถว = กล้อง 1 ตัวเปิดต่อเนื่อง 1 ช่วง)
นี่คือแกนของฝั่งกล้องที่ยังขาด และเป็นฐานของงานถัดไป: ป้ายใบงานในวิดีโอย้อนหลัง, alert `CAMERA_ACTIVE_NO_TEAM` / `RECORDING_OUTSIDE_WORK`, หน้า แจ้งเตือน, matching กับใบงาน (P3b)

ผู้ใช้เลือก **แบบ A: session ฝั่งกล้องอย่างเดียว** — ยังไม่ผูกใบงาน เพราะรอ spec ข้อมูลใบงานจากทีม Booking (ตรงกับ DL86 ที่ให้เน้นฝั่งกล้องก่อน)
และกำหนดว่าต้อง **พิสูจน์ว่าใช้งานได้จริง** ด้วยการดูข้อมูลจริง (กล้องจริง + สคริปต์ตรวจที่รันซ้ำได้) ไม่ใช่แค่ test ผ่าน

**สำเร็จ** = เปิด/ปิดกล้อง 1000027 จริงแล้ว `TrackingSessions` ตรงกับช่วงที่กล้องออนไลน์จริงตามกฎ · restart worker กลางทางแล้วผลไม่เพี้ยน · สคริปต์ตรวจไม่ฟ้องผิดกฎ

## 2. ขอบเขต

**ทำ**
- ตาราง `TrackingSessions` ตาม Part 4 พร้อม constraint ครบ (migration `0016_p2_tracking_sessions`)
- 2 คอลัมน์ใหม่ใน `DeviceState`: `ObservationGapFrom` / `ObservationGapUntil` — ช่วงล่าสุดที่ระบบไม่ได้ข้อมูลกล้องเลย (§4.3)
- settings 4 ตัว: `camera.activation-debounce-minutes`, `session.merge-gap-minutes`, `session.unknown-max-minutes`, `session.max-segment-hours`
- `decide()` (pure) + `SessionSweep` ทุก 30 วินาทีใน worker role `tracking`
- กฎของ decision table ข้อ 1, 2 (ส่วนเปิด + ฐาน), 3, 4, 5, 7, 9, 12
- push `session:opened` / `session:closed` เข้า room `tracking` หลัง commit
- สคริปต์ตรวจ `npm run sessions:verify`
- เอกสาร + DL89 (Q65)

**ไม่ทำ (รอบนี้)**
- matching และกฎที่ผูกใบงาน: ข้อ 6 (WO ถูก check-out), 8 (ย้ายทีม — ต้องมี `DeviceAssignments`), 10 (attach เมื่อ match ได้), 11 (สลับงานอัตโนมัติ) · ตาราง `MatchAttempts` → P3b
- pass ระดับใบงาน (badge `NeedsReview` 36 ชม., ปิด `SafetyTimeout` 7 วัน) → ทำพร้อม matching
- recording index / `RecordingSegments` / ป้ายใบงาน, alerts, ตาราง `Notifications`, หน้า แจ้งเตือน
- หน้าจอหรือ API ของ session (DL53 ไม่มีหน้า tracking sessions) · retention ของ `TrackingSessions` (P6)

**ห้าม (anti-goals)**
- sweep สร้างหรือแก้ `WorkOrders` (DL33) — จำนวนใบงานต้องเท่าจำนวน `BookingJobs` เสมอ
- ใส่ session logic ใน GpsPoll / `DeviceStatusService` (ingest path ต้องไม่รู้จัก session — การบันทึกช่วงที่ขาดข้อมูลใน §4.3 เป็นข้อเท็จจริงของสถานะ ไม่ใช่ session logic)
- เขียน null ลง `DeviceState` ตอน worker restart / DSS หลุด
- comment ในโค้ด (กฎผู้ใช้ 2026-11-30 ใน CLAUDE.md)

## 3. แนวทาง (Approaches)

| แนวทาง | สรุป | ผล |
|---|---|---|
| **A. Sweep เป็นรอบ ดูสถานะปัจจุบัน (level-triggered)** | ทุก 30 วินาที ไล่ทุกกล้องตาม `Id` · lock `DeviceState` ของกล้อง · `decide()` จากข้อมูล ณ ตอนนั้น · บันทึก | **เลือก** — ตาม Part 2 / Part 3 · restart หรือรันซ้ำผลเหมือนเดิม · worker 2 ตัวพร้อมกันปลอดภัยด้วย row lock + constraint |
| B. เปิด/ปิดทันทีเมื่อ GpsPoll เห็นสถานะเปลี่ยน (event-triggered) | ผูกกับ transition ใน `DeviceStatusService` | ไม่ใช้ — blueprint ห้าม session logic ใน ingest path · event หายถ้า worker ตายกลางทาง · กฎที่ขึ้นกับเวลา (debounce, merge gap, cap) ยังต้องมี timer อยู่ดี |
| C. คำนวณ session ย้อนหลังจาก `DeviceStatusHistory` ตอนอ่าน | ไม่เก็บตาราง | ไม่ใช้ — constraint ใน DB (ไม่ซ้อน / เปิดได้ตัวเดียว) และ `WorkOrderId` ที่ matching จะเติมต้องอยู่บนแถวจริง |

ขอบเขตงาน: ผู้ใช้เลือก A (session ฝั่งกล้อง) แทน B (session + matching บนข้อมูล simulator) — matching รอ spec ของ Booking

## 4. Server

### 4.1 ตาราง `TrackingSessions` (migration `0016_p2_tracking_sessions`)

คอลัมน์ตาม Part 4: `Id`, `DeviceId NN` (FK `Devices`), `TeamId` (FK `Teams`, null รอบนี้), `WorkOrderId` (FK `WorkOrders`, null รอบนี้), `StartedAt NN`, `EndedAt`, `StartInferred NN`, `EndReason`, `MatchState NN`, `Classification`, `ClassifiedAt`, `PrevSessionId` (FK self), `RecordedSeconds`, `RecordingIndexedAt`, `CreatedAt` / `UpdatedAt`

Constraints / index (ชื่อตาม Part 4):
- `CK_TS_Window` (`EndedAt IS NULL OR EndedAt > StartedAt`)
- `CK_TS_Attached` (`(MatchState = 1) = (WorkOrderId IS NOT NULL)`)
- `UQ_TS_OpenPerDevice (DeviceId) WHERE EndedAt IS NULL`
- `EX_TS_NoOverlap` EXCLUDE USING gist (`DeviceId WITH =`, `tstzrange(StartedAt, EndedAt, '[)') WITH &&`) — ใช้ `btree_gist` ที่มีแล้ว (migration `0001`)
- IX `(WorkOrderId)`, `(DeviceId, StartedAt DESC)`, `(TeamId, StartedAt DESC)`, `IX_TS_Unresolved (StartedAt) WHERE MatchState IN (2,3)`

Enum ที่ใช้รอบนี้ (append-only ห้ามเปลี่ยนเลข):
- `StartInferred`: 1 Observed · 2 SplitBoundary
- `MatchState`: 2 AwaitingMatch · 4 Classified
- `Classification`: 1 IdleOrCharging
- `EndReason`: 1 DeviceOffline · 2 StatusUnknown · 5 MaxSegment · 9 AtBaseChanged · **10 DeviceDeactivated (ใหม่)** — กล้องถูก retire / ปิดใช้งาน / soft delete (ข้อ 1 ของ decision table ยังไม่มีเลขรองรับ — ผู้ออกแบบเพิ่ม · แก้ Part 4)

### 4.2 Settings (data migration ใน `0016` + `SETTING_DEFAULTS` + `SETTING_BOUNDS`)

| key | default | bounds |
|---|---|---|
| `camera.activation-debounce-minutes` | 15 | 1–60 |
| `session.merge-gap-minutes` | 15 | 0–240 |
| `session.unknown-max-minutes` | 30 | 5–240 |
| `session.max-segment-hours` | 12 | 1–24 (ผูกกับ playback ≤ 24 ชม. ของ DSS) |

ค่าใหม่มีผลในรอบ sweep ถัดไป (อ่าน settings ทุกรอบ)

กฎคู่ (fix wave M5): `session.unknown-max-minutes` × 60 ≥ `status.unknown-after-seconds` · PATCH ฝั่งใดที่ทำให้ผิด ⇒ 400 `SETTING_OUT_OF_RANGE` (`SETTING_PAIR_RULES`)

### 4.3 สถานะที่ `decide()` ใช้ (คำนวณจาก `DeviceState` + `now` ของ DB)

- **effective state**
  - `UNKNOWN` ⇔ `LastObservedAt` เป็น null หรือ `now − LastObservedAt > status.unknown-after-seconds`
  - ไม่งั้น `ONLINE` ถ้า `PlatformState = 1`, `OFFLINE` ถ้าเป็นค่าอื่น
- **อยู่ฐาน (`atBase`)**
  - มี fix ที่ valid อายุ ≤ `depot.fix-max-age-minutes` ⇒ ใช้ `DeviceState.IsAtDepot`
  - **ไม่มี fix สด ⇒ ถือว่าไม่รู้ตำแหน่ง และไม่เปลี่ยนการจัดประเภทเดิม**
    - session ที่เปิดอยู่คงค่าเดิม
    - session ใหม่ถือว่าไม่อยู่ฐาน
  - เหตุผล (ผู้ออกแบบ): กล้องชาร์จในอาคารมักไม่มี GPS ถ้าให้ fix ที่เก่าแปลว่า "ออกจากฐาน" session จะถูกตัดทุก 30 นาทีโดยกล้องไม่ได้ขยับ
  - production ยังไม่มี `Depots` ⇒ `atBase` เป็น false เสมอ
- **กล้องไม่ active** ⇔ `Devices.Status ∈ {2 Inactive, 4 Retired}` หรือ `IsDeleted = true`
  - `3 Maintenance` นับเป็น active ตาม decision table ข้อ 1 ที่ระบุแค่ Retired / Inactive
- **ช่วงที่ขาดข้อมูล (observation gap)** — ผู้ออกแบบ:
  - เขียนโดย `DeviceStatusService.applyObservation` ใน UPDATE เดิม (ยังเป็น UPDATE เดียว)
  - ถ้า observation ที่เข้ามามาหลัง `LastObservedAt` เดิมเกิน `status.unknown-after-seconds` ⇒ ตั้ง `ObservationGapFrom` = `LastObservedAt` เดิม และ `ObservationGapUntil` = `now()`
  - ไม่งั้นค่าเดิมคงอยู่ · เก็บเฉพาะ gap ล่าสุด
  - ไม่แตะ `StateSince` (Part 8)
  - เหตุผล: เมื่อ VPN / DSS / Redis / worker หยุด แล้วกลับมาโดยกล้องยัง online ค่า `StateSince` เดิมจะเก่า sweep รอบแรกหลังกลับมาจะไม่เห็นว่ามีช่วงที่มองไม่เห็นกล้อง และจะต่อ session ทับช่วงนั้น หรือเปิด session ย้อนหลังทับช่วงนั้น · ผลจะขึ้นกับว่า GpsPoll หรือ sweep รันก่อนกัน
  - blueprint (Part 3 §3.4.1) กำหนดว่า unknown ≥ 30 นาที = ปิดที่เวลาออนไลน์ล่าสุดและไม่มี session ต่อ ⇒ ช่วงที่มองไม่เห็นกล้อง **ไม่นับเป็นการใช้งาน**
- **ช่วงออฟไลน์ที่ sweep อาจพลาด**: sweep โหลด `DeviceStatusHistory` ของกล้องตั้งแต่ `StartedAt` ของ open session เพื่อหาช่วง OFFLINE ที่จบไปแล้ว (กรณี sweep หยุดไปแล้วกล้องกลับมา online ก่อน sweep เห็น)

### 4.4 `decide()` — pure function

```
decide(input, settings) → Action[]
input = { now, device: { active, effective, stateSince, lastObservedAt, lastOnlineObservedAt, atBase | null,
                         gap: { from, until } | null },
          open: { id, startedAt, matchState, classification } | null,
          offlineSpans: { from, until | null }[],
          lastEndedAt: Date | null }
Action = Open { startedAt, startInferred, matchState, classification }
       | Close { endedAt, endReason }
       | Split { at, endReason, successor: { startInferred, matchState, classification } }
```

ไม่มี I/O และไม่อ่านนาฬิกาเอง (`now` มาจาก DB) · ลำดับการประเมิน (กฎแรกที่เข้า + กฎ cap ด้านล่าง):

| # | เงื่อนไข | ผล |
|---|---|---|
| 1 | มี open session · กล้องไม่ active | Close `EndedAt = now` · `DeviceDeactivated` |
| 1b | ไม่มี open session · กล้องไม่ active | ไม่ทำอะไร |
| 2 | ไม่มี open session · effective = ONLINE · `now − onlineFrom ≥ debounce` โดย `onlineFrom = max(StateSince, gap.until ถ้า gap ยาว ≥ unknown max, lastEndedAt)` และถ้า `lastEndedAt > StateSince` (กล้อง ONLINE ต่อเนื่องข้ามเวลาปิดล่าสุด) กับ `gap.until > lastEndedAt` ให้นับ `gap.until` ด้วยไม่ว่า gap ยาวเท่าไร (fix wave I1) | Open `StartedAt = onlineFrom` · `Observed` · `atBase` ⇒ `Classified` + `IdleOrCharging` + `ClassifiedAt = now` · ไม่งั้น `AwaitingMatch` |
| 3 | ไม่มี open session · อื่น ๆ | ไม่ทำอะไร |
| 4a | มี open session · มี `offlineSpans` ที่เริ่มหลัง `StartedAt` และยาว ≥ merge gap (จบแล้ว หรือยังไม่จบแต่ `now − from ≥ merge gap`) | Close ที่ `from` ของช่วงแรกที่เข้าเงื่อนไข · `DeviceOffline` |
| 5a | มี open session · `gap.until` อยู่หลัง `StartedAt` และ `until − from ≥ unknown max` (fix wave I2: gap เริ่มก่อน / ตรง `StartedAt` ก็ได้) | Close ที่ `gap.from` · `StatusUnknown` · `gap.from` ≤ `StartedAt` ของ segment สุดท้าย ⇒ ลบ segment นั้น (กฎขอบเวลา) |
| 4 | มี open session · effective = OFFLINE · `now − StateSince ≥ merge gap` | Close `EndedAt = StateSince` · `DeviceOffline` |
| 5 | มี open session · effective = UNKNOWN · `now − LastObservedAt ≥ unknown max` | Close `EndedAt = LastOnlineObservedAt` · `StatusUnknown` |
| 7 | มี open session · effective = ONLINE · `now − StartedAt ≥ max segment` | Split ที่ `StartedAt + max segment` · `MaxSegment` · successor สถานะเดิม · `SplitBoundary` |
| 9 | มี open session · effective = ONLINE · `atBase` รู้ค่าและต่างจากการจัดประเภทของ session | Split ที่ `now` · `AtBaseChanged` · successor ตาม `atBase` ใหม่ · `SplitBoundary` |
| 12 | อื่น ๆ (รวม offline / unknown ที่ยังไม่ครบเวลา) | hold |

ข้อ 4a / 5a คือกฎข้อ 4 / 5 เดิม แต่ใช้กับข้อเท็จจริงที่บันทึกไว้ เพื่อให้ผลถูกเหมือนเดิมแม้ sweep หยุดไป (Redis ล่ม / worker restart / รอบช้า) แล้วกล้องกลับมาออนไลน์ก่อน sweep เห็น — ช่วงไหนเข้าเงื่อนไขก่อนให้ปิดที่ช่วงนั้น

ข้อ 7 / 9 ทำเฉพาะตอนกล้อง ONLINE (ผู้ออกแบบ): ถ้าออฟไลน์หรือ unknown ค้างอยู่ ให้รอ ถ้าครบเวลาตัด กฎ cap จะตัดให้ตรงเวลาเอง ส่วนถ้ากลับมาออนไลน์ ข้อ 7 / 9 ทำในรอบถัดไป · กันกรณี split ไปแล้วต้องลบ successor และกันไม่ให้ตัวก่อนหน้ายาวเลยเวลาที่กล้องดับจริง

กฎ cap (ผู้ออกแบบ — กัน session ยาวเกิน cap เมื่อ sweep หยุดไปนาน):
- **ใช้กับการปิดทุกแบบ** (ข้อ 1, 4, 4a, 5, 5a): ถ้าเวลาปิดอยู่หลัง `StartedAt + max segment` ⇒ Split ที่ cap ก่อน (ซ้ำได้หลายครั้ง) แล้วค่อยปิด successor ตัวสุดท้าย
- ข้อ 7 ที่ค้างหลาย cap (worker หยุดนาน) ⇒ Split ต่อเนื่องจนเหลือ session เปิดที่อายุ < cap ภายในรอบเดียว

กฎขอบเวลา (ผู้ออกแบบ):
- เวลาปิดต้อง > `StartedAt` (`CK_TS_Window`)
- ถ้าเวลาที่คำนวณได้ ≤ `StartedAt` ⇒ ลบ session นั้นทิ้ง เพราะไม่มีช่วงใช้งานจริง
  - กรณีนี้เกิดได้เมื่อ successor เพิ่งเริ่มที่ขอบ split แล้วสัญญาณล่าสุดเก่ากว่าขอบ
  - push `session:closed` ตามปกติ

### 4.5 `SessionSweep` (worker role `tracking`)

- รอบละ 30 วินาที ไม่ซ้อนกัน (รอบถัดไปเริ่มหลังรอบก่อนจบ) · lock รอบด้วย `RedisLockService.withLock` เหมือน GpsPoll (ผู้ออกแบบ)
  - Redis ล่ม ⇒ sweep หยุดพร้อม GpsPoll ไม่ปิด session ทุกตัวเป็น `StatusUnknown` แบบเหมา
  - เมื่อ Redis กลับมา ข้อ 4a / 5a จัดการช่วงที่ขาดให้ถูกเอง (gap ≥ unknown max ⇒ ปิดที่ต้น gap)
  - ความถูกต้อง (ไม่ซ้อน / เปิดได้ตัวเดียว) มาจาก row lock + constraint ใน DB ไม่ได้มาจาก Redis lock
- ปิดได้ด้วย env `SESSION_SWEEP_ENABLED=false` (เหมือน `GPS_POLL_ENABLED`) ใช้ตอน integration test ที่ไม่ต้องการ sweep อัตโนมัติ
- อ่านรายการกล้องทั้งหมด (รวมกล้อง inactive / retired / soft delete ที่ยังมี open session) เรียง `Id` จากน้อยไปมาก
- ทำทีละกล้อง แต่ละกล้องใช้ 1 transaction สั้น ๆ:
  1. `SELECT … FROM "DeviceState" WHERE "DeviceId" = $1 FOR UPDATE` และอ่าน `now()` ของ DB
  2. โหลด open session ของกล้อง, `EndedAt` ของ session ล่าสุด และ `DeviceStatusHistory` ของกล้องตั้งแต่ `StartedAt` ของ open session (สร้าง `offlineSpans`)
  3. `decide()` แล้วบันทึกผลตามลำดับ action: close ก่อน, insert successor (`PrevSessionId` = ตัวก่อนหน้า) และ insert ใหม่
  4. COMMIT แล้ว push event
- กล้องหนึ่งพัง (error) ⇒ log ภาษาอังกฤษ ข้ามไปกล้องถัดไป ไม่ล้มทั้งรอบ
- lock order ตาม Part 2 §2.4: `DeviceState` → (`WorkOrders` — ยังไม่แตะรอบนี้) → `TrackingSessions`
- รอบนานเกิน interval ⇒ log warn (แบบ GpsPoll)

### 4.6 Realtime (หลัง commit เท่านั้น) — room `tracking`

- `session:opened` `{ sessionId, deviceId, teamId: null, workOrderId: null, startedAt }`
- `session:closed` `{ sessionId, deviceId, workOrderId: null, endedAt, endReason }`
- split = `session:closed` ของตัวเดิม แล้วตามด้วย `session:opened` ของ successor
- ยังไม่มีหน้าจอไหนฟังสอง event นี้

### 4.7 สคริปต์ตรวจ `npm run sessions:verify`

```
npm run sessions:verify -- --device 1000027 [--from 2026-11-30T09:00:00Z] [--to 2026-11-30T12:00:00Z] [--all]
```

- อ่าน `DeviceStatusHistory` + `TrackingSessions` + settings ปัจจุบันจาก DB ตาม `DATABASE_URL`
- พิมพ์ timeline ภาษาอังกฤษเรียงตามเวลา (Asia/Bangkok) โดยวางช่วงสถานะของกล้องคู่กับ session
- ตรวจกฎแล้วพิมพ์ `PASS` / `FAIL <rule> <detail>` · มีข้อผิด ⇒ exit code 1
  - **V1** session ของกล้องเดียวกันไม่ซ้อนกัน และมี open session ไม่เกิน 1 ตัว
  - **V2** session ที่ `StartInferred = Observed` เริ่มที่เวลาเปลี่ยนเป็น ONLINE จริงตาม history, ที่ `EndedAt` ของ session ก่อนหน้า (ยกเว้นตัวที่จบ `StatusUnknown`) หรือที่ `ObservationGapUntil` (กลับมาเห็นกล้องหลังช่วงขาดข้อมูล) · ถ้า gap ที่เก็บใหม่กว่าจุดเริ่ม (gap ที่อธิบายจุดเริ่มถูกเขียนทับ — fix wave I3): ผ่านเมื่อ session ก่อนหน้าทันทีจบ `StatusUnknown`, จุดเริ่ม ≥ เวลาปิดนั้น + unknown max และไม่มีแถว ONLINE คั่น · ไม่มี session ก่อนหน้า ⇒ ผ่านเมื่อไม่มีแถวสถานะภายใน unknown max ก่อนจุดเริ่ม (V4 ใช้เงื่อนไขเดียวกัน)
  - **V3** session ที่จบด้วย `DeviceOffline` จบตรงเวลาเปลี่ยนเป็น OFFLINE ตาม history
  - **V4** ช่วง ONLINE ที่ยาว ≥ debounce และจบไปแล้ว ต้องมี session ครอบตั้งแต่ต้นช่วง (ยกเว้นกล้องไม่ active)
  - **V5** ช่วง OFFLINE ที่ยาว ≥ merge gap ต้องไม่มี session ครอบ
  - **V6** ทุก session ยาวไม่เกิน max segment
  - **V7** session ที่ยังเปิดอยู่ กล้องต้องยังออนไลน์ หรือออฟไลน์ / unknown ยังไม่ครบเวลาตัด (เผื่อ 1 รอบ sweep)
- ถ้าช่วงเวลาที่ตรวจคร่อมการเปลี่ยน setting ⇒ พิมพ์คำเตือนว่าผลตรวจใช้ค่าปัจจุบัน
- `--all` ตรวจทุกกล้อง ใช้ในการทดสอบกับ dev DB
- ข้อจำกัดที่รู้แล้ว (หลัง fix wave · ฟ้องเกิน ไม่ปล่อยผ่าน): เก็บเฉพาะ gap ล่าสุด ⇒ session ที่เปิดที่ปลาย gap ยาวที่ถูกเขียนทับภายหลัง และ session ก่อนหน้าไม่ได้จบ `StatusUnknown` (successor ของ cap / ฐานถูกลบ, หรือปิด `DeviceOffline` แล้วกล้องหลุดเกิน unknown max ระหว่าง debounce) ⇒ V2 ทั้งที่ถูก · ทางแก้ในอนาคต: ใช้กฎ "ไม่มี status row ภายใน unknown max ก่อนจุดเริ่ม" (แบบ M7) เมื่อ session ก่อนหน้าไม่ได้จบ `StatusUnknown`

## 5. การทดสอบ — พิสูจน์ว่าใช้งานได้จริง

**Unit (`decide()`)** — ครบทุกแถวของตาราง §4.4 + สถานการณ์:
- เปลี่ยนแบตเร็วกว่า merge gap (session เดิมไม่ปิด) และช้ากว่า (ปิดแล้วเปิดใหม่ เริ่มไม่ก่อน `EndedAt` เดิม)
- สถานะกระพริบ online ↔ offline ถี่ ๆ
- unknown สั้นแล้วกลับมา (hold) และ unknown ยาว (ปิดที่ `LastOnlineObservedAt`)
- ครบ cap 1 ครั้ง / ค้างหลาย cap / ออฟไลน์หลัง cap (split ก่อนปิด)
- เข้าฐาน / ออกฐาน / fix เก่าขณะอยู่ฐาน (ไม่ split)
- กล้องถูก retire ขณะเปิด (รวม retire หลัง cap)
- เวลาปิด ≤ `StartedAt` (ลบทิ้ง)
- sweep หยุดระหว่างกล้องออฟไลน์ ≥ merge gap แล้วกล้องกลับมาออนไลน์ก่อน sweep เห็น ⇒ ปิดที่เวลาออฟไลน์จริง (ข้อ 4a) แล้วเปิดใหม่ตาม debounce
- ช่วงขาดข้อมูล ≥ unknown max แล้วกล้องกลับมา online (`StateSince` เดิม) ⇒ ปิดที่ต้น gap (ข้อ 5a) และ session ใหม่เริ่มที่ `gap.until` หลัง debounce · gap สั้นกว่า unknown max ⇒ hold
- ออฟไลน์หรือ unknown ค้างตอนครบ cap ⇒ ไม่ split จนกว่าจะปิดหรือกลับมาออนไลน์

**Integration (DB จริง)**
- sweep เปิด / ปิด / split แถวจริงตาม `DeviceState` ที่ test จัดเวลาไว้
- `EX_TS_NoOverlap` / `UQ_TS_OpenPerDevice` ทำงาน
- sweep ไม่แตะ `WorkOrders`
- push `session:*` หลัง commit เท่านั้น
- **worker 2 ตัวพร้อมกัน**: เรียก sweep 2 ชุดขนานกัน 1,000 รอบบนกล้องหลายตัว ⇒ ไม่มี session ซ้อน ไม่มี error ค้าง
- **restart**: sweep รอบใหม่ (instance ใหม่) บนสถานะเดิม ⇒ ไม่มีแถวเปลี่ยน
- **worker หยุดนานกว่า unknown max แล้วกลับมา**: ลำดับ GpsPoll ก่อน sweep และ sweep ก่อน GpsPoll ให้ผลเหมือนกัน (ปิดที่ต้น gap)
- **Redis ล่ม**: sweep ข้ามรอบ ไม่มี session ถูกปิด
- `applyObservation` ตั้ง `ObservationGapFrom` / `Until` เฉพาะเมื่อ observation มาหลังข้อมูลเก่าเกิน `status.unknown-after-seconds` และไม่แตะ `StateSince` (test เดิมของ Part 8 ยังผ่าน)
- settings 4 ตัวมีใน DB หลัง migrate และ PATCH นอก bounds ⇒ 400

**สคริปต์ตรวจ** — test ของกฎ V1–V7 ด้วย timeline ที่ถูกและที่จงใจผิด (ต้องฟ้องตรงข้อ)

**ทดสอบกับกล้องจริง (dev + VPN · `DSS_DRIVER=dss`)**
1. ลด setting ใน dev ผ่านหน้า ตั้งค่าระบบ: debounce 1, merge gap 1, unknown max 5 นาที
2. เปิดกล้อง 1000027 ≥ 2 นาที ⇒ มี session เปิด และ `StartedAt` = เวลาออนไลน์จริง
3. ปิดกล้องไม่ถึง 1 นาทีแล้วเปิด ⇒ ยังเป็น session เดิม
4. ปิดกล้อง ≥ 2 นาที ⇒ session ปิดที่เวลาปิดกล้องจริง
5. restart worker ระหว่างมี session เปิด ⇒ แถวไม่เปลี่ยน
6. (ถ้าทำได้) ตัด VPN ≥ 5 นาทีขณะกล้องเปิด ⇒ ปิด `StatusUnknown` ที่เวลาออนไลน์ล่าสุดก่อนตัด · ต่อ VPN กลับ ⇒ session ใหม่เริ่มที่เวลากลับมาเห็นกล้องหลัง debounce (ช่วงที่ตัด VPN ไม่มี session ครอบ)
7. รัน `npm run sessions:verify -- --device 1000027 --from … --to …` ⇒ ทุกข้อ PASS และ timeline ตรงกับที่เปิด/ปิดจริง
8. คืนค่า setting เดิม

## 6. เอกสารที่ต้องอัปเดต

- Part 9 §9.5 **DL89 (Q65)**: ขอบเขตแบบ A + การตัดสินของผู้ออกแบบใน §4
- Part 4: `TrackingSessions` สร้างแล้วใน `0016` · `EndReason` 10 `DeviceDeactivated` · `DeviceState.ObservationGapFrom` / `ObservationGapUntil`
- Part 3: decision table ระบุกฎที่ทำแล้ว / รอ P3b, ข้อ 4a / 5a, ข้อ 7 / 9 เฉพาะตอน ONLINE, กฎ cap ใช้กับการปิดทุกแบบ, กฎ `atBase` เมื่อไม่มี fix สด, ลบ session ที่ไม่มีช่วงจริง · §3.1 `applyObservation` บันทึก observation gap · settings 4 ตัว
- Part 2: `SessionSweep` ทำงานแล้ว, env `SESSION_SWEEP_ENABLED`
- Part 5: `session:opened` / `session:closed` ส่งแล้ว (ค่า `teamId` / `workOrderId` เป็น null จนถึง P3b)
- Part 8: สถานะ P2 · README ถ้ากระทบ
- runbook: `sessions:verify` และวิธีทดสอบกับกล้องจริง · `.env.example`: `SESSION_SWEEP_ENABLED`
- CLAUDE.md: สถานะ P2 + migration `0016`

## 7. ความเสี่ยง

- **ความถี่ GpsPoll กับ unknown**: ถ้า DSS ตอบช้าหรือหลุดเป็นพัก ๆ กล้องจะเป็น UNKNOWN บ่อย แต่ตัดเฉพาะเมื่อครบ 30 นาที ⇒ hold ไว้ ไม่กระทบ
- **เก็บ gap ล่าสุดตัวเดียว**: gap ใหม่เขียนทับ gap เดิมทุกครั้งที่ observation มาช้ากว่า `status.unknown-after-seconds` ซึ่งเกิดได้ระหว่างที่ sweep ยังเดินปกติ ไม่ใช่เฉพาะตอน sweep หยุด
  - ช่วง debounce หลังปิด `StatusUnknown` (หรือหลัง successor ของ cap ถูกลบ): outage สั้นที่ตามมาจะเขียนทับ gap ยาวที่ทำให้ปิด · แก้แล้ว (fix wave I1): ถ้า `lastEndedAt > StateSince` ให้ session ใหม่เริ่มที่ปลาย gap ล่าสุดที่จบหลัง `lastEndedAt` ⇒ ไม่ย้อนไปครอบช่วงที่มองไม่เห็นกล้อง แต่เริ่มช้ากว่าความจริงได้: outage สั้นแต่ละครั้งเลื่อนจุดเริ่มไปที่ปลาย outage นั้นและนับ debounce ใหม่ ถ้า outage สั้นมาถี่กว่า debounce จะเลื่อนไปเรื่อย ๆ โดยไม่มีเพดาน (นับการใช้งานขาดได้ แต่ไม่นับช่วงที่มองไม่เห็นกล้อง)
  - sweep หยุดนานจนเกิด gap ยาว ≥ 2 ช่วงขณะ session เปิด จะเห็นเฉพาะช่วงล่าสุด ช่วงก่อนหน้าจะถูกนับเป็นการใช้งาน — sweep กับ GpsPoll อยู่ใน worker `tracking` เดียวกันและมักหยุดด้วยกัน
  - สคริปต์ตรวจเห็น gap เดียวเช่นกัน: เมื่อ gap ที่อธิบายจุดเริ่มถูกเขียนทับ V2 / V4 ใช้เงื่อนไขผ่อนผัน (§4.7) จึงจับการเปิดช้าหลัง gap ที่ถูกเขียนทับไม่ได้ทุกกรณี
- **ข้อ 1 ยังไม่มีทางเกิดจริง**: ยังไม่มีโค้ดใดตั้ง `Devices.Status` / `IsDeleted` (ไม่มีหน้าจัดการกล้อง — DL53) ทดสอบได้ทาง integration test เท่านั้น
- **กล้องเดียวใน DSS จริง**: ทดสอบกับกล้องจริงได้แค่ 1000027 ส่วนกรณีหลายกล้องพึ่ง integration test
- **ฐาน**: กฎ `atBase` ไม่ได้ทดสอบกับของจริงเพราะ production ไม่มี `Depots` · dev seed มี mock
- **matching ภายหลัง (P3b)**: session ที่สะสมเป็น `AwaitingMatch` จะต้องถูก re-match ย้อนหลังภายใน `booking.rematch-horizon-hours` — session เก่ากว่านั้นจะคงเป็น "รอข้อมูลใบงาน"

## 8. ปล่อยให้ builder ตัดสิน

- โครงไฟล์ใน module `sessions` (`decide.ts`, `session-sweep.job.ts`, repository) และการเลือกใช้ drizzle query / raw SQL
- รูปแบบ timeline ที่สคริปต์พิมพ์ (ภาษาอังกฤษ)
- วิธีจำลองเวลาใน integration test (จัด `StateSince` / `LastObservedAt` ให้ห่างจาก `now()` ของ DB)
- ห้าม comment ในโค้ด (CLAUDE.md) — ใช้ชื่อฟังก์ชัน / ค่าคงที่ / test สื่อความหมายแทน
