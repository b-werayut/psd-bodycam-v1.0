# Retention Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Delete data older than the confirmed retention periods (Q12) every day, in FK-safe order, with a dry-run report.

**Architecture:** Pure rules compute cutoffs and pick old monthly partitions. `RetentionService` turns them into batched, per-transaction deletes (plus DETACH/DROP of old partitions and null-out of longer-lived references) with a `plan()` that counts the same rows without deleting. `RetentionJob` in worker `tracking` runs `apply()` daily at 03:30 Asia/Bangkok under a Redis lock; a CLI prints the plan or applies once.

**Tech Stack:** NestJS + Drizzle + PostgreSQL (declarative partitions), Redis lock (`RedisLockService`), Vitest, ts-node scripts.

**Spec:** `docs/superpowers/specs/2026-12-01-retention-design.md` (Thai). §2 is the table of rules, §4 the FK order.

## Global Constraints

- No comments in code; English logs and CLI output; no git writes ("Commit" steps = stop there).
- Time from the DB `now()`; never `new Date()` for cutoffs inside the service.
- Periods: GPS 3 months (partitions: keep current month + 3 previous, UTC months), AuditLogs 12 months (keep current + 12 previous), DeviceStatusHistory 3 months, WorkOrders / WorkOrderEvents / BookingJobs 3 months after `ClosedAt`, TrackingSessions 3 months after `EndedAt`, StreamingSessions + TalkSessions 12 months after `RequestedAt` (ended only), EvidenceExports rows 12 months after `RequestedAt` (Status 4 / 5 only), Alerts 90 days after `OccurredAt`, IntegrationInbox 30 days after `ReceivedAt` (never Status 5 Dead), IntegrationCallLogs 30 days after `OccurredAt`.
- Never delete: open sessions, Open (1) / Planned (6) work orders, inbox Dead (5), unfinished streams, exports not Failed / Expired.
- Batches of 5,000 rows, each batch its own transaction, at most 200 batches per table per run.
- Partition names `<Table>_YYYYMM` (UTC month, `server/src/db/partitions.ts`); `<Table>_default` is never dropped (its old rows are deleted).
- Job: worker `tracking`, daily 03:30 Asia/Bangkok, lock `retention:daily` TTL 1800 s, env `RETENTION_ENABLED` (default on), never runs at startup.

## Review Focus

1. A `PrevSessionId` chain that crosses the cutoff (old row deleted, newer row kept) must not raise an FK error — test in Task 2.
2. A work order that is old but still referenced by a kept alert or evidence export must have those references set to null, not block the delete — test in Task 2.
3. A partition name that does not match `<Table>_YYYYMM` (or the `_default` partition) must never be dropped — test in Task 1.
4. A run interrupted mid-way (error on one table) must leave every other table processed and be safe to rerun — test in Task 2.
5. December → January and a month with a leap day must give the right partition cutoffs — test in Task 1.

---

### Task 1: Retention rules (pure)

**Files:**
- Create: `server/src/modules/retention/retention-rules.ts`
- Test: `server/src/modules/retention/retention-rules.test.ts`

**Interfaces:**
- Produces:
```ts
export type RetentionCutoffs = {
  gpsPartitionBefore: Date; auditPartitionBefore: Date;
  statusHistory: Date; workOrders: Date; sessions: Date;
  streams: Date; evidenceExports: Date; alerts: Date; inbox: Date; callLogs: Date;
};
export function retentionCutoffs(now: Date): RetentionCutoffs;
export function partitionsToDrop(existing: string[], table: 'GpsLocations' | 'AuditLogs', before: Date): string[];
export function nextRunAt(now: Date): Date;
export const RETENTION_BATCH_SIZE = 5000;
export const RETENTION_MAX_BATCHES = 200;
```
- `gpsPartitionBefore` = first day 00:00 UTC of (current UTC month − 3); `auditPartitionBefore` = same with 12; the others are `now` minus 3 calendar months (UTC), 12 months, 90 days, 30 days.
- `partitionsToDrop` returns names `<table>_YYYYMM` whose month start < `before`, sorted oldest first; ignores anything else.
- `nextRunAt(now)` = next 03:30 Asia/Bangkok (fixed +07:00) strictly after `now`.

- [ ] **Step 1: Write failing tests**:
  - `cutoffs for 2026-12-01T05:00Z: gps before 2026-09-01, audit before 2025-12-01, statusHistory 2026-09-01T05:00Z, alerts 2026-09-02T05:00Z, inbox 2026-11-01T05:00Z`
  - `Review Focus 5: 2027-01-15 gives gps before 2026-10-01; 2028-03-31 minus 3 months lands on 2027-12-31 (no overflow into March)`
  - `partitionsToDrop keeps the current month and the 3 previous, drops older, sorted oldest first`
  - `Review Focus 3: ignores GpsLocations_default, GpsLocations_2026, AuditLogs_202611 for the gps table, and other tables`
  - `nextRunAt: 2026-12-01T20:00Z (03:00 Bangkok) → 2026-12-01T20:30Z; 2026-12-01T20:30Z → next day 20:30Z`
- [ ] **Step 2: Run** `npx vitest run src/modules/retention` (from server/) → FAIL.
- [ ] **Step 3: Implement** with UTC calendar math (clamp the day when the target month is shorter).
- [ ] **Step 4: Run** Step 2 → PASS; `npm run typecheck`, `npm run lint`.
- [ ] **Step 5: Commit** — leave uncommitted.

---

### Task 2: `RetentionService` (plan + apply)

**Files:**
- Create: `server/src/modules/retention/retention.service.ts`, `server/src/modules/retention/retention.module.ts`
- Modify: `server/src/test/int-helpers.ts` only if a cleanup helper is needed
- Test: `server/src/modules/retention/retention.int-test.ts`

**Interfaces:**
- Consumes: Task 1.
- Produces:
```ts
export type RetentionTableResult = { table: string; rows: number; partitions: string[]; error?: string };
export type RetentionReport = { now: string; cutoffs: Record<string, string>; tables: RetentionTableResult[] };
export class RetentionService {
  plan(): Promise<RetentionReport>;
  apply(): Promise<RetentionReport>;
}
```
- Table names in the report exactly: `IntegrationCallLogs`, `IntegrationInbox`, `Alerts`, `DeviceStatusHistory`, `TalkSessions`, `StreamingSessions`, `EvidenceExports`, `WorkOrders`, `TrackingSessions`, `GpsLocations`, `AuditLogs` (in that order, spec §4). `WorkOrders.rows` counts work orders; their events / sessions / booking jobs are deleted with them.
- `plan()` counts with the same predicates `apply()` uses (shared predicate builders); `rows` for partitioned tables = old rows in `_default`, `partitions` = names to drop.
- Each table runs in its own try/catch: an error is logged in English, recorded in `error`, and the next table continues.

- [ ] **Step 1: Write failing int tests** (seed rows relative to DB `now()`; clean up what you create):
  - `deletes only rows past their cutoff in each table and keeps the rest` (one old + one new row per table)
  - `keeps open sessions, Open and Planned work orders, Dead inbox rows, Ready exports and unfinished streams even when old`
  - `old work order: deletes its events, sessions and booking job; sets Alerts.WorkOrderId / BookingJobId and EvidenceExports.WorkOrderId to null on kept rows` (Review Focus 2)
  - `Review Focus 1: old session whose successor is kept: successor PrevSessionId becomes null, no FK error`
  - `drops GpsLocations / AuditLogs partitions older than the cutoff, keeps newer ones and _default, deletes old rows inside _default`
  - `batches: 12,000 old DeviceStatusHistory rows are all deleted in one apply (3 batches)`
  - `plan() reports the same counts apply() then deletes, and a second apply() deletes nothing`
  - `Review Focus 4: an error on one table (forced via a spy) is reported and the other tables still run`
- [ ] **Step 2: Run** `npx vitest run --config vitest.integration.config.ts src/modules/retention` → FAIL.
- [ ] **Step 3: Implement** per spec §4 (DETACH then DROP each old partition; `select now()` once per run).
- [ ] **Step 4: Run** Step 2 → PASS; then `npm run ci` → PASS.
- [ ] **Step 5: Commit** — leave uncommitted.

---

### Task 3: `RetentionJob` + CLI

**Files:**
- Create: `server/src/modules/retention/retention.job.ts`, `server/scripts/retention-report.ts`
- Modify: `server/src/modules/tracking/tracking-worker.module.ts` (import `RetentionModule`, provide `RetentionJob`), `server/package.json` (`"retention:report": "ts-node scripts/retention-report.ts"`), `server/.env.example` (`# RETENTION_ENABLED=true` with a short Thai line in the surrounding style)
- Test: `server/src/modules/retention/retention.job.test.ts`

**Interfaces:**
- Consumes: Task 1 `nextRunAt`, Task 2 `RetentionService`.
- Produces: `retentionOptions(env?): { enabled: boolean }` (parsed like `GPS_POLL_ENABLED`); `RetentionJob` with `start()`, `stop()`, `tick(): Promise<RetentionReport | null>` (lock `retention:daily` TTL 1800 via `RedisLockService.withLock`), scheduling the next run with `setTimeout(nextRunAt(now) − now)` after each run and never running in `onApplicationBootstrap` itself.
- CLI: prints `plan()` as an English table (table, rows, partitions, cutoff) and exits 0; `--apply` runs `apply()` once and prints the result; any table `error` ⇒ exit 1; unknown argument ⇒ exit 2.

- [ ] **Step 1: Write failing tests**:
  - `retentionOptions: false / 0 / no disable, anything else enables`
  - `bootstrap schedules the first run at the next 03:30 Bangkok and does not run apply immediately (fake timers)`
  - `after a run it schedules the next one 24 h later`
  - `tick returns null when the lock is not acquired`
  - `disabled: bootstrap schedules nothing`
- [ ] **Step 2: Run** `npx vitest run src/modules/retention` → FAIL.
- [ ] **Step 3: Implement** job, module wiring (worker `tracking` only, never `AppModule`), CLI and npm script.
- [ ] **Step 4: Run** Step 2 → PASS; `npm run ci` → PASS; `npm run retention:report` against the dev DB prints the plan (expected zero rows) and exits 0.
- [ ] **Step 5: Commit** — leave uncommitted.

---

### Task 4: Docs

**Files:** `docs/blueprint/09-risks-open-questions.md` (**DL92 (Q68)**: user approved the design; designer calls: constants not settings, 03:30 Bangkok, never at startup, null-out of longer-lived references, alerts deleted regardless of status, batch 5,000 × 200, `retention:report` CLI), `04-database-design.md` (§4.5 built, FK order, null-out, `_default` handling), `02-system-architecture.md` (job row), `08-implementation-roadmap.md` (P6 status), `docs/runbooks/local-dev.md` (`retention:report`, never `--apply` on a dev DB with real camera test data), `CLAUDE.md` (Current state bullet + Retention line, English).

- [ ] **Step 1: Edit** in Thai (CLAUDE.md English); re-read each file right before editing (another session edits docs concurrently).
- [ ] **Step 2: Verify** `grep -n "DL92" docs/blueprint/*.md`; no Mermaid block edited.
- [ ] **Step 3: Commit** — leave uncommitted.

---

## Final verification

- `server/`: `npm run ci` → PASS.
- `npm run retention:report` on the dev DB: prints the cutoffs and counts, exits 0, deletes nothing.
