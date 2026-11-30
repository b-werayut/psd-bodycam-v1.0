# P2 Session Engine (camera side) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Record when each camera is really in use as `TrackingSessions` rows, opened / closed / split by a 30 s level-triggered sweep, with no work-order matching yet.

**Architecture:** `DeviceStatusService` (ingest) additionally records the latest observation gap on `DeviceState`. A pure `decide()` turns one camera's facts (state, gap, offline history, open session) into actions. `SessionSweepService` in worker role `tracking` locks each `DeviceState` row in `Id` order, runs `decide()`, writes rows, then pushes `session:*` after commit. A CLI checker replays the rules against `DeviceStatusHistory` to prove the result on real data.

**Tech Stack:** NestJS 10, Drizzle ORM + PostgreSQL (`btree_gist`), Redis lock (`RedisLockService`), Vitest (unit + integration), ts-node scripts.

**Spec:** `docs/superpowers/specs/2026-11-30-p2-session-engine-design.md` (Thai, approved 2026-11-30). Read it with this plan; §4.4 is the rule table.

## Global Constraints

- No comments in code (CLAUDE.md "Code comments: banned"): only tool directives; names and tests carry meaning.
- Server log / console / CLI output English only; nothing user-facing is added.
- No git writes (user rule): never add / commit / stash / reset / checkout / restore. "Commit" steps = stop there.
- Time always from the DB (`now()`), never `new Date()` inside the sweep or `decide()`.
- The sweep never inserts or updates `WorkOrders` (DL33). `TeamId` and `WorkOrderId` stay null.
- Enums are smallint and append-only: `StartInferred` 1 Observed · 2 SplitBoundary · 3 PlannedBoundary; `MatchState` 1 Attached · 2 AwaitingMatch · 3 NoTeam · 4 Classified; `Classification` 1 IdleOrCharging; `EndReason` 1 DeviceOffline · 2 StatusUnknown · 3 WorkOrderClosed · 4 JobSwitched · 5 MaxSegment · 6 DeviceReassigned · 7 AdminSplit · 9 AtBaseChanged · 10 DeviceDeactivated (8 reserved, never used).
- Settings (key · default · bounds): `camera.activation-debounce-minutes` 15 · 1–60; `session.merge-gap-minutes` 15 · 0–240; `session.unknown-max-minutes` 30 · 5–240; `session.max-segment-hours` 12 · 1–24.
- Realtime only after commit, room `tracking` (`TRACKING_ROOM`): `session:opened` `{ sessionId, deviceId, teamId: null, workOrderId: null, startedAt }`, `session:closed` `{ sessionId, deviceId, workOrderId: null, endedAt, endReason }`; ids as strings, times ISO.
- Lock order: `DeviceState` (by `DeviceId` ascending) → `TrackingSessions`.
- Migration name `0016_p2_tracking_sessions`; dev phase, so the generated SQL file may be extended by hand.

## Review Focus

1. A setting lowered while a session is open (e.g. `session.max-segment-hours` 12 → 1 on a 5 h old session) must produce a clean chain of 1 h segments in one round, no overlap — test in Task 3.
2. A camera that was never observed (`PlatformState`, `StateSince`, `LastObservedAt` all null) must be held without error — tests in Task 3 and Task 4.
3. A soft-deleted or retired camera with an open session is no longer polled by GpsPoll; the sweep must still visit it and close it `DeviceDeactivated` — test in Task 4.
4. History with repeated or unexpected transitions (ONLINE→ONLINE, two OFFLINE in a row, transitions before `StartedAt`) must still give correct offline spans — test in Task 3.
5. A device row without a `DeviceState` row must be skipped without failing the round — test in Task 4.

---

### Task 1: Schema, migration, settings, enums

**Files:**
- Modify: `server/src/db/schema.ts` (add `TrackingSessions`; add `ObservationGapFrom`, `ObservationGapUntil` to `DeviceState`)
- Create: `server/drizzle/0016_p2_tracking_sessions.sql` (generated, then extended) + its `drizzle/meta` files
- Modify: `server/src/common/settings/setting-spec.ts` (+ `setting-spec.test.ts`)
- Create: `server/src/modules/sessions/session-enums.ts`
- Modify: `server/src/test/int-helpers.ts` (`resetDevices` deletes `TrackingSessions` first)
- Test: `server/src/modules/sessions/tracking-sessions-schema.int-test.ts`

**Interfaces:**
- Produces: table `TrackingSessions` with columns exactly as Part 4 (`Id`, `DeviceId`, `TeamId`, `WorkOrderId`, `StartedAt`, `EndedAt`, `StartInferred`, `EndReason`, `MatchState`, `Classification`, `ClassifiedAt`, `PrevSessionId`, `RecordedSeconds`, `RecordingIndexedAt`, `CreatedAt`, `UpdatedAt`) and constraints `CK_TS_Window`, `CK_TS_Attached`, `UQ_TS_OpenPerDevice`, `EX_TS_NoOverlap`, indexes on `(WorkOrderId)`, `(DeviceId, StartedAt DESC)`, `(TeamId, StartedAt DESC)`, `IX_TS_Unresolved (StartedAt) WHERE MatchState IN (2,3)`.
- Produces: `DeviceState.ObservationGapFrom`, `DeviceState.ObservationGapUntil` (timestamptz, null).
- Produces `session-enums.ts`: `START_INFERRED = { OBSERVED: 1, SPLIT_BOUNDARY: 2, PLANNED_BOUNDARY: 3 } as const`, `MATCH_STATE = { ATTACHED: 1, AWAITING_MATCH: 2, NO_TEAM: 3, CLASSIFIED: 4 } as const`, `CLASSIFICATION = { IDLE_OR_CHARGING: 1 } as const`, `END_REASON = { DEVICE_OFFLINE: 1, STATUS_UNKNOWN: 2, WORK_ORDER_CLOSED: 3, JOB_SWITCHED: 4, MAX_SEGMENT: 5, DEVICE_REASSIGNED: 6, ADMIN_SPLIT: 7, AT_BASE_CHANGED: 9, DEVICE_DEACTIVATED: 10 } as const`.
- Produces: the 4 setting keys in `SETTING_DEFAULTS` / `SETTING_BOUNDS` and seeded by the migration.

- [ ] **Step 1: Write failing tests**
  - `setting-spec.test.ts`: the 4 keys have the defaults and bounds of Global Constraints.
  - `tracking-sessions-schema.int-test.ts` (after `resetDevices`, one device):
    - `rejects EndedAt <= StartedAt (CK_TS_Window)`
    - `rejects MatchState 1 without WorkOrderId and MatchState 2 with one (CK_TS_Attached)`
    - `rejects a second open session for the same device (UQ_TS_OpenPerDevice)`
    - `rejects overlapping ranges for the same device (EX_TS_NoOverlap) but accepts touching ranges [a,b) [b,c)`
    - `accepts overlapping ranges on different devices`
    - `seeds the 4 session settings rows with their defaults`
    - `DeviceState has nullable ObservationGapFrom / ObservationGapUntil`
- [ ] **Step 2: Run** `npx vitest run src/common/settings` and `npx vitest run --config vitest.integration.config.ts src/modules/sessions` → FAIL.
- [ ] **Step 3: Implement.** Schema in `schema.ts` (partial unique index via `uniqueIndex(...).where(...)`). Run `npm run db:generate -- --name=p2_tracking_sessions`, then append to the generated SQL: `ALTER TABLE "TrackingSessions" ADD CONSTRAINT "EX_TS_NoOverlap" EXCLUDE USING gist ("DeviceId" WITH =, tstzrange("StartedAt", "EndedAt", '[)') WITH &&);` and the 4 `INSERT INTO "Settings" … ON CONFLICT ("SettingKey") DO NOTHING` rows (Thai `Description`, `Category` `session` / `camera`, `ValueType` 2) in the style of `0014_p4_talk.sql`. `npm run db:migrate` and `npm run db:prepare:test`.
- [ ] **Step 4: Run** Step 2 → PASS; `npm run typecheck`, `npm run lint`.
- [ ] **Step 5: Commit** — leave uncommitted.

---

### Task 2: Observation gap on the ingest path

**Files:**
- Modify: `server/src/modules/device-status/device-status.service.ts`
- Test: `server/src/modules/device-status/device-status.int-test.ts`

**Interfaces:**
- Consumes: Task 1 columns.
- Produces: `applyObservations` sets, in the same single `UPDATE`, `ObservationGapFrom = <old LastObservedAt>` and `ObservationGapUntil = now()` when the old `LastObservedAt` is not null and older than `status.unknown-after-seconds` (read once per call through `SettingsService.getInt`); otherwise both keep their values. `StateSince` rules unchanged.

- [ ] **Step 1: Write failing tests**
  - `records the gap when an observation arrives after LastObservedAt went stale` (set `LastObservedAt = now() - 10 min`, observe ONLINE with `PlatformState` already 1 ⇒ `ObservationGapFrom` = the old value, `ObservationGapUntil` ≈ now, `StateSince` unchanged, no history row)
  - `does not touch the gap when observations are fresh` (old gap values kept)
  - `does not record a gap for a device never observed before` (`LastObservedAt` null)
  - `uses status.unknown-after-seconds for the threshold` (setting 300: 4 min old ⇒ no gap, 6 min old ⇒ gap)
- [ ] **Step 2: Run** `npx vitest run --config vitest.integration.config.ts src/modules/device-status` → FAIL.
- [ ] **Step 3: Implement** with a SQL `CASE WHEN "LastObservedAt" < now() - make_interval(secs => $threshold) THEN … ELSE … END` for both columns, inject `SettingsService` (global module).
- [ ] **Step 4: Run** Step 2 + `npx vitest run src/modules/device-status src/modules/tracking` and the tracking int tests → PASS (existing Part 8 tests still pass).
- [ ] **Step 5: Commit** — leave uncommitted.

---

### Task 3: `decide()` and snapshot helpers (pure)

**Files:**
- Create: `server/src/modules/sessions/decide.ts`, `server/src/modules/sessions/session-snapshot.ts`
- Test: `server/src/modules/sessions/decide.test.ts`, `server/src/modules/sessions/session-snapshot.test.ts`

**Interfaces:**
- Consumes: `session-enums.ts` (Task 1); `displayStateOf` from `modules/device-status/observation.ts` for the effective state.
- Produces (`decide.ts`):
```ts
export type EffectiveState = 'online' | 'offline' | 'unknown';
export type SessionSettings = { debounceMinutes: number; mergeGapMinutes: number; unknownMaxMinutes: number; maxSegmentHours: number };
export type SessionShape = { matchState: number; classification: number | null };
export type DecideInput = {
  now: Date;
  device: {
    active: boolean; effective: EffectiveState; stateSince: Date | null;
    lastObservedAt: Date | null; lastOnlineObservedAt: Date | null;
    atBase: boolean | null; gap: { from: Date; until: Date } | null;
  };
  open: { startedAt: Date; shape: SessionShape } | null;
  offlineSpans: { from: Date; until: Date | null }[];
  lastEndedAt: Date | null;
};
export type SessionAction =
  | { kind: 'open'; startedAt: Date; startInferred: number; shape: SessionShape }
  | { kind: 'split'; at: Date; endReason: number; successor: { startInferred: number; shape: SessionShape } }
  | { kind: 'close'; endedAt: Date; endReason: number }
  | { kind: 'discard'; endReason: number };
export function decide(input: DecideInput, settings: SessionSettings): SessionAction[];
```
- Produces (`session-snapshot.ts`):
```ts
export function atBaseOf(row: { isAtDepot: boolean | null; lastFixAt: Date | null; lastFixValid: boolean | null }, now: Date, fixMaxAgeMinutes: number): boolean | null;
export function offlineSpansFrom(history: { toState: number; observedAt: Date }[], since: Date): { from: Date; until: Date | null }[];
export function isActiveDevice(row: { status: number; isDeleted: boolean }): boolean;
```

Algorithm `decide()` derives exactly from spec §4.4; the order that tests pin:
1. No open session: inactive ⇒ `[]`; effective `online` and `now − onlineFrom ≥ debounce` ⇒ one `open` at `onlineFrom = max(stateSince, gap.until when gap.until − gap.from ≥ unknownMax and gap.until > (lastEndedAt ?? −∞), lastEndedAt)`; shape `{4, 1}` when `atBase === true`, else `{2, null}`; else `[]`.
2. Open session: candidate close times = rule 1 (`now`, DeviceDeactivated), 4a (first span with `from > startedAt` and length ≥ mergeGap, using `now` for an open span), 5a (gap with `from > startedAt` and length ≥ unknownMax, at `gap.from`), 4 (effective offline and `now − stateSince ≥ mergeGap`, at `stateSince`), 5 (effective unknown and `now − lastObservedAt ≥ unknownMax`, at `lastOnlineObservedAt`). The earliest wins (ties: lower rule number).
3. With a close time T: emit `split` (MaxSegment, successor same shape, SplitBoundary) at `startedAt + k·cap` for every boundary `< T`, then `close` at T, or `discard` when T ≤ the start of the last segment.
4. Without a close and effective `online`: `split` at each `startedAt + k·cap ≤ now`; then if `atBase !== null` and `atBase` differs from the last segment's shape (`classification === 1`), `split` at `now` (AtBaseChanged, successor shape from `atBase`).
5. Otherwise `[]`.

- [ ] **Step 1: Write failing tests** — one `describe` per row of spec §4.4 plus:
  - `opens after debounce at StateSince` / `does not open before debounce` / `opens no earlier than lastEndedAt`
  - `opens Classified IdleOrCharging at base, AwaitingMatch elsewhere, AwaitingMatch when atBase is null`
  - `holds a short offline (< merge gap) and a short unknown (< unknown max)`
  - `closes at StateSince after merge gap (DeviceOffline)` / `closes at LastOnlineObservedAt after unknown max (StatusUnknown)`
  - `rule 4a: offline span ≥ merge gap already ended (device online again) closes at span.from`
  - `rule 5a: gap ≥ unknown max after StartedAt closes at gap.from; next open starts at gap.until after debounce`
  - `gap shorter than unknown max is ignored`
  - `earliest candidate wins when 4a and 5 both apply`
  - `splits at the cap while online (MaxSegment, same shape, SplitBoundary)` / `catches up several caps in one call` / `Review Focus 1: cap lowered 12 → 1 on a 5 h session gives 5 splits`
  - `does not split at the cap while offline or unknown is pending`
  - `splits caps before a late close (offline after cap)` / `discards when the close time ≤ the last segment start`
  - `at-base change splits at now; stale fix (atBase null) never splits`
  - `deactivated device: closes at now, caps applied first`
  - `Review Focus 2: never-observed device holds without throwing`
  - `session-snapshot.test.ts`: `atBaseOf` (fresh valid fix ⇒ IsAtDepot, stale or invalid ⇒ null); `offlineSpansFrom` incl. `Review Focus 4` (repeated states, transitions before `since` ignored except that a span open at `since` is not invented, open trailing span `until: null`); `isActiveDevice` (Status 2 / 4 or deleted ⇒ false; 1 / 3 ⇒ true).
- [ ] **Step 2: Run** `npx vitest run src/modules/sessions` → FAIL.
- [ ] **Step 3: Implement** `decide.ts` and `session-snapshot.ts` (no I/O, no `Date.now()`).
- [ ] **Step 4: Run** Step 2 → PASS; `npm run typecheck`, `npm run lint`.
- [ ] **Step 5: Commit** — leave uncommitted.

---

### Task 4: `SessionSweepService` (worker `tracking`)

**Files:**
- Create: `server/src/modules/sessions/session-sweep.service.ts`, `server/src/modules/sessions/sessions.module.ts`
- Modify: `server/src/modules/tracking/tracking-worker.module.ts` (import `SessionsModule`), `server/.env.example` (`# SESSION_SWEEP_ENABLED=true` with a Thai line in the existing style)
- Test: `server/src/modules/sessions/session-sweep.int-test.ts`, `server/src/modules/sessions/session-sweep.test.ts` (options parsing)

**Interfaces:**
- Consumes: Task 1 schema + enums, Task 2 gap columns, Task 3 `decide` / `atBaseOf` / `offlineSpansFrom` / `isActiveDevice`, `displayStateOf`, `RedisLockService.withLock`, `SettingsService.getInt`, `RealtimeGateway.bus`, `TRACKING_ROOM`.
- Produces:
```ts
export function sessionSweepOptions(env?: Record<string, string | undefined>): { enabled: boolean };
export type SweepResult = { devices: number; opened: number; closed: number; split: number; discarded: number; failed: number; elapsedMs: number };
export class SessionSweepService implements OnApplicationBootstrap, OnApplicationShutdown {
  tick(): Promise<SweepResult | null>;
  sweepOnce(): Promise<SweepResult>;
  sweepDevice(deviceId: bigint): Promise<{ opened: number; closed: number; split: number; discarded: number }>;
  start(): void;
  stop(): void;
}
```
- Lock key `session:sweep`, TTL 120 s, interval 30 s between rounds (next round starts 30 s after the previous one ends), env `SESSION_SWEEP_ENABLED` parsed like `GPS_POLL_ENABLED`.
- One transaction per device: `SELECT … FROM "DeviceState" … FOR UPDATE` + `select now()`; open session; latest `EndedAt`; `DeviceStatusHistory` since the open session's `StartedAt`; apply actions in order (`split` = update current `EndedAt`/`EndReason` + insert successor with `PrevSessionId`; `close`; `discard` = delete the open row); events collected and emitted after commit. A failing device is logged in English and counted in `failed`.
- `ClassifiedAt` = DB `now()` of the round that writes a row with shape `{4, 1}` (spec §4.4 rule 2), null otherwise.

- [ ] **Step 1: Write failing tests** (`SESSION_SWEEP_ENABLED=false` in the test env; drive `sweepDevice` / `sweepOnce` directly; arrange times relative to DB `now()`; `recordingGateway()` for emits)
  - `opens a session for a camera online longer than debounce, StartedAt = StateSince, emits session:opened after commit`
  - `closes at the offline StateSince after merge gap and emits session:closed`
  - `splits at the cap with PrevSessionId set and emits closed then opened`
  - `rule 4a end to end: history shows offline 20 min then online; one sweep closes at the offline time`
  - `rule 5a end to end: gap columns ≥ unknown max close at gap.from regardless of GpsPoll-before-sweep or sweep-before-GpsPoll`
  - `Review Focus 3: soft-deleted / retired camera with an open session is closed DeviceDeactivated`
  - `Review Focus 2: never-observed camera is held`
  - `Review Focus 5: a Devices row without DeviceState is skipped and failed stays 0`
  - `never writes WorkOrders (count unchanged across rounds)`
  - `restart: a fresh service instance on unchanged state changes no rows`
  - `two sweeps in parallel for 1,000 rounds over 3 cameras with states flipping between rounds: no constraint error, no overlap, at most one open session per camera`
  - `tick() returns null and changes nothing when Redis is not ready`
  - `session-sweep.test.ts`: `sessionSweepOptions` (`false`/`0`/`no` ⇒ disabled, anything else ⇒ enabled)
- [ ] **Step 2: Run** `npx vitest run --config vitest.integration.config.ts src/modules/sessions` and `npx vitest run src/modules/sessions` → FAIL.
- [ ] **Step 3: Implement** the service, module and wiring (worker `tracking` only; never loaded by `api`).
- [ ] **Step 4: Run** Step 2 → PASS; then full `npm run ci` → PASS.
- [ ] **Step 5: Commit** — leave uncommitted.

---

### Task 5: Verification checker + `npm run sessions:verify`

**Files:**
- Create: `server/src/modules/sessions/verify-sessions.ts`, `server/scripts/sessions-verify.ts`
- Modify: `server/package.json` (`"sessions:verify": "ts-node scripts/sessions-verify.ts"`)
- Test: `server/src/modules/sessions/verify-sessions.test.ts`

**Interfaces:**
- Consumes: Task 3 types (`SessionSettings`), enums.
- Produces:
```ts
export type VerifyInput = {
  now: Date; settings: SessionSettings; sweepSlackSeconds: number;
  device: { code: string; active: boolean };
  history: { toState: number; observedAt: Date }[];
  sessions: { id: bigint; startedAt: Date; endedAt: Date | null; startInferred: number; endReason: number | null }[];
  gap: { from: Date; until: Date } | null;
  current: { effective: 'online' | 'offline' | 'unknown'; stateSince: Date | null; lastObservedAt: Date | null };
};
export type Violation = { rule: 'V1' | 'V2' | 'V3' | 'V4' | 'V5' | 'V6' | 'V7'; sessionId: bigint | null; detail: string };
export function verifySessions(input: VerifyInput): Violation[];
export function formatTimeline(input: VerifyInput, timeZone: string): string[];
```
- Rules V1–V7 exactly as spec §4.7. `sweepSlackSeconds` = 60 (one sweep interval + one poll interval) is the tolerance for V7 and for "ended" in V4.
- CLI: `--device <code>` (repeatable) or `--all`, optional `--from` / `--to` (ISO, default last 24 h); reads `DATABASE_URL`; prints `formatTimeline` in `Asia/Bangkok`, then `PASS` or one `FAIL <rule> session=<id> <detail>` line per violation, plus a warning line when a session setting's `UpdatedAt` falls inside the range; exit code 1 on any violation, 2 on bad arguments.

- [ ] **Step 1: Write failing tests**: one correct timeline per rule that yields `[]`, and one deliberately broken timeline per rule that yields exactly that rule (V1 overlap, V2 start not on a transition / previous end / gap.until, V3 DeviceOffline end not on an OFFLINE transition, V4 long online stretch uncovered, V5 long offline stretch covered, V6 session longer than the cap, V7 open session while offline beyond merge gap + slack); `formatTimeline` prints Bangkok times and English labels.
- [ ] **Step 2: Run** `npx vitest run src/modules/sessions/verify-sessions.test.ts` → FAIL.
- [ ] **Step 3: Implement** checker and CLI (the CLI only loads rows and prints; all logic lives in `verify-sessions.ts`).
- [ ] **Step 4: Run** Step 2 → PASS; `npm run sessions:verify -- --all` against the dev DB runs and exits 0 or prints readable FAIL lines; `npm run typecheck`, `npm run lint`.
- [ ] **Step 5: Commit** — leave uncommitted.

---

### Task 6: Docs

**Files:** `docs/blueprint/09-risks-open-questions.md` (**DL89 (Q65)**: scope A chosen by the user; prove-it-works requirement; designer calls of spec §4.3–§4.5: `atBase` with stale fix, observation gap columns, rules 4a / 5a, rules 7 / 9 only while online, cap on every close, discard of empty successors, `EndReason` 10, Maintenance counts as active, `SESSION_SWEEP_ENABLED`, sweep pauses with Redis), `04-database-design.md` (`TrackingSessions` created in `0016`; `EndReason` 10; `DeviceState.ObservationGapFrom` / `Until`), `03-business-workflows.md` (§3.1 gap write; §3.4.3 implemented rows vs P3b rows, 4a / 5a, cap and online-only notes; §3.11 the 4 settings with "มีใน code แล้ว"), `02-system-architecture.md` (`SessionSweep` live in worker `tracking`, env), `05-api-design.md` (`session:opened` / `session:closed` emitted, `teamId` / `workOrderId` null until P3b), `08-implementation-roadmap.md` (P2 status), `README.md` if affected, `docs/runbooks/local-dev.md` (`sessions:verify`, the live camera test steps of spec §5 with dev settings 1 / 1 / 5 and restoring them), `CLAUDE.md` (Current state P2 bullet + migration `0016`, English).

- [ ] **Step 1: Edit** in Thai (CLAUDE.md English), Part 4 names, every Part that mentions a changed name; mark nothing about Booking as fact without [Assumption]/[Confirmed].
- [ ] **Step 2: Verify** `grep -n "DL89" docs/blueprint/*.md`; no Mermaid block edited.
- [ ] **Step 3: Commit** — leave uncommitted.

---

## Final verification (prove it works)

- `server/`: `npm run ci` → PASS.
- Live (dev DB, VPN, `DSS_DRIVER=dss`, api + worker running): set `camera.activation-debounce-minutes` 1, `session.merge-gap-minutes` 1, `session.unknown-max-minutes` 5 on ตั้งค่าระบบ; camera `1000027` on ≥ 2 min ⇒ open row at the real online time; off < 1 min and on ⇒ same row; off ≥ 2 min ⇒ closed at the real off time; restart the worker with a session open ⇒ no row changes; optional VPN cut ≥ 5 min ⇒ `StatusUnknown` at the last online time and a new session only after the camera is seen again + debounce; `npm run sessions:verify -- --device 1000027 --from … --to …` ⇒ timeline matches what was done and `PASS`; restore the 3 settings.
