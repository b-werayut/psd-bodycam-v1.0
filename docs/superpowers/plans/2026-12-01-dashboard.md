# Dashboard `/` Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the link launcher on `/` with a dashboard showing the current situation (camera status, cameras in use, today's work orders) plus a 7-day camera usage summary.

**Architecture:** One read-only endpoint `GET /api/dashboard/overview` computes every number on the server from `Devices` + the DSS display-status cache, `TrackingSessions` and `WorkOrders`, using a pure `usageByDay` for the 7-day math. The client page polls it every 60 s, refetches on `session:*` / `workorder:changed`, and renders panels from the existing design system with plain SVG/CSS bars (no chart dependency).

**Tech Stack:** NestJS + Drizzle (server), React 18 + TanStack Query + react-router (client), Vitest.

**Spec:** `docs/superpowers/specs/2026-12-01-dashboard-design.md` (Thai). Read it with this plan; §4 is the API, §5 the page.

## Global Constraints

- No comments in code (CLAUDE.md "Code comments: banned"); English server logs; no git writes ("Commit" steps = stop there).
- Endpoint `GET /api/dashboard/overview`, `@RequirePermission('dashboard:view')`, no `@Audit` (designer call in spec §4); `TEAM_LEADER` has no `dashboard:view`.
- Days are Asia/Bangkok calendar days; time from the DB `now()`; ids serialized as strings; times ISO.
- Cameras counted: not deleted and `Status ≠ 4`; status via `DeviceStatusDisplayService.statuses` (fail-open), states `online` / `offline` / `unknown`.
- Usage excludes `IdleOrCharging` sessions (`MatchState 4` + `Classification 1`); open sessions count up to `now`; 7 days including today, oldest first; top cameras = 5.
- Work orders: `planned` = Status 6 with `PlannedStartAt` today · `open` = Status 1 · `closedToday` / `cancelledToday` = Status 2 / 3 with `ClosedAt` today.
- UI text Thai + English parity, never names the data source (DL64); no echarts or new dependency.
- Refresh: every 60 s, refresh button, and on `session:opened` / `session:closed` / `workorder:changed` debounced 2 s.

## Review Focus

1. A session spanning Bangkok midnight must split its seconds between the two days, not land on the UTC day — test in Task 1.
2. An empty system (no cameras, no sessions, no work orders) must render every panel's empty state without errors — test in Task 3.
3. DSS / Redis unavailable: the overview still answers, with cameras counted as `unknown`, never a 500 — test in Task 2.
4. A camera that went offline while its session is still open must show in "in use" with its real offline badge and no live button — test in Task 3.
5. A user without `streaming:view-live` or `tracking:view` / `work-orders:read` sees no live button and no links to pages they cannot open — test in Task 3.

---

### Task 1: `usageByDay` (pure) + Bangkok day helpers

**Files:**
- Create: `server/src/modules/dashboard/usage-by-day.ts`
- Test: `server/src/modules/dashboard/usage-by-day.test.ts`

**Interfaces:**
- Produces:
```ts
export type UsageSession = { deviceId: bigint; startedAt: Date; endedAt: Date | null; idleOrCharging: boolean };
export type UsageDay = { date: string; usageSeconds: number; camerasUsed: number; sessions: number };
export type DeviceUsage = { deviceId: bigint; usageSeconds: number; sessions: number };
export function bangkokDayStart(at: Date): Date;
export function lastBangkokDays(now: Date, count: number): { date: string; from: Date; to: Date }[];
export function usageByDay(sessions: UsageSession[], now: Date, dayCount: number): { days: UsageDay[]; perDevice: DeviceUsage[] };
```
- `perDevice` sorted by `usageSeconds` desc then `deviceId` asc, all devices with usage > 0 (the service cuts to 5).

- [ ] **Step 1: Write failing tests** `usage-by-day.test.ts`:
  - `bangkokDayStart: 2026-11-30T16:59:59Z is 2026-11-30 Bangkok, 2026-11-30T17:00:00Z is 2026-12-01`
  - `lastBangkokDays returns 7 days oldest first ending today, each 24 h`
  - `a session 23:30–00:30 Bangkok gives 1800 s to each day and counts in both days' sessions`
  - `an open session counts up to now`
  - `idle-or-charging sessions are ignored`
  - `a session entirely before the window is ignored; days with nothing are 0 / 0 / 0`
  - `camerasUsed counts distinct devices with usage > 0 per day`
  - `perDevice sums the 7 days and sorts desc, ties by deviceId`
- [ ] **Step 2: Run** `npx vitest run src/modules/dashboard` (from server/) → FAIL.
- [ ] **Step 3: Implement** with fixed +7 h Bangkok offset (no DST), clipping each session to each day window.
- [ ] **Step 4: Run** Step 2 → PASS; `npm run typecheck`, `npm run lint`.
- [ ] **Step 5: Commit** — leave uncommitted.

---

### Task 2: `GET /api/dashboard/overview`

**Files:**
- Create: `server/src/modules/dashboard/dashboard.service.ts`, `dashboard.controller.ts`, `dashboard.module.ts`
- Modify: `server/src/app.module.ts` (import `DashboardModule`)
- Test: `server/src/modules/dashboard/dashboard.int-test.ts`

**Interfaces:**
- Consumes: Task 1 (`usageByDay`, `lastBangkokDays`, `bangkokDayStart`); `DeviceStatusDisplayService.statuses(devices: { id: bigint; vendorDeviceId: string }[]): Promise<Map<string, { platformState: 'online' | 'offline' | 'unknown' }>>` from `DevicesModule` (exported).
- Produces (JSON, camelCase):
```ts
export type DashboardOverview = {
  generatedAt: string;
  cameras: { total: number; online: number; offline: number; unknown: number };
  activeSessions: { sessionId: string; deviceId: string; deviceCode: string; deviceName: string | null; platformState: 'online' | 'offline' | 'unknown'; startedAt: string; idleOrCharging: boolean }[];
  workOrders: { planned: number; open: number; closedToday: number; cancelledToday: number };
  usage: {
    days: { date: string; usageSeconds: number; camerasUsed: number; sessions: number }[];
    topCameras: { deviceId: string; deviceCode: string; deviceName: string | null; usageSeconds: number; sessions: number }[];
  };
};
```
- Sessions loaded for usage: those with `EndedAt IS NULL OR EndedAt > <first day start>` and `StartedAt < now` (one query); active sessions ordered `StartedAt` asc.

- [ ] **Step 1: Write failing int tests** (after `resetDevices`; delete `TrackingSessions` / work orders created by the test; `createTestUsers` for roles):
  - `counts cameras by display state, excluding deleted and retired`
  - `lists open sessions oldest first with device code, name, platform state and idleOrCharging`
  - `counts work orders: planned today, open, closed today, cancelled today (yesterday's closed not counted)`
  - `usage: 7 days oldest first, today last, excludes idle-or-charging, top cameras max 5`
  - `Review Focus 3: when the display-status lookup fails, cameras count as unknown and the endpoint still returns 200`
  - `403 for a user without dashboard:view and for TEAM_LEADER`
  - `does not write an audit row`
- [ ] **Step 2: Run** `npx vitest run --config vitest.integration.config.ts src/modules/dashboard` → FAIL.
- [ ] **Step 3: Implement** service + controller (`@Controller('dashboard')`, `@Get('overview')`) + module (imports `DevicesModule`).
- [ ] **Step 4: Run** Step 2 → PASS; then `npm run ci` → PASS.
- [ ] **Step 5: Commit** — leave uncommitted.

---

### Task 3: Dashboard page on `/`

**Files:**
- Create: `client/src/features/dashboard/dashboard.api.ts`, `useDashboardOverview.ts`, `DashboardPage.tsx`, `components/CameraStatusSummary.tsx`, `components/ActiveSessionsPanel.tsx`, `components/WorkOrdersTodayPanel.tsx`, `components/UsageHistoryPanel.tsx`, `components/TopCamerasPanel.tsx` (+ tests)
- Create: `client/src/i18n/locales/{th,en}/dashboard.ts`; Modify: the locale `index.ts` files to register `dashboard`
- Modify: `client/src/features/auth/HomeRoute.tsx` (users with `dashboard:view` get `DashboardPage`; others keep the redirect), `HomeRoute.test.tsx`

**Interfaces:**
- Consumes: Task 2 `DashboardOverview` (copy the type into `dashboard.api.ts`); `useRealtime().subscribe(event, handler) => () => void` (`client/src/providers/RealtimeProvider.tsx`); `LiveStreamDialog({ device: { deviceCode, deviceName, onlineStatus }, onClose })`; `usePermission(code)`; design-system `PageHeader`, `MetricSummary`, `DataPanel`, `AsyncState`, `DeviceStateBadge`; work-order tabs are `/work-orders?status=6|1|2|3`; camera cards link to `/tracking`.
- Produces: `dashboardApi.overview(): Promise<DashboardOverview>`; `useDashboardOverview()` = TanStack Query key `['dashboard', 'overview']`, `refetchInterval: 60_000`, invalidated 2 s after the last `session:opened` / `session:closed` / `workorder:changed`.

- [ ] **Step 1: Write failing tests**:
  - `DashboardPage renders camera counts, in-use rows with a ticking duration, work-order counts, 7 bars and top cameras from a mocked overview`
  - `Review Focus 2: empty overview renders every panel's empty state ("ยังไม่มีกล้องที่กำลังใช้งาน" and zero bars)`
  - `loading and error states use AsyncState with a retry`
  - `Review Focus 4: an offline camera in use shows its offline badge and no live button; an online one shows ดูสด which opens LiveStreamDialog`
  - `Review Focus 5: without streaming:view-live no live button; without tracking:view the camera cards are not links; without work-orders:read the work-order counts are not links`
  - `idle-or-charging rows show the ชาร์จที่ฐาน badge`
  - `refetches 2 s after session:closed (fake timers + mocked subscribe)`
  - `refresh button refetches and "อัปเดตล่าสุด" shows generatedAt in Bangkok time`
  - `HomeRoute: dashboard:view ⇒ DashboardPage; without ⇒ redirect as before`
  - i18n parity test passes with the new `dashboard` namespace
- [ ] **Step 2: Run** `npx vitest run src/features/dashboard src/features/auth src/i18n` (from client/) → FAIL.
- [ ] **Step 3: Implement** the page and panels per spec §5 (layout sketch, Thai copy, bars as SVG/CSS with `aria-label` per bar, single column on mobile).
- [ ] **Step 4: Run** Step 2 → PASS; then `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` → PASS.
- [ ] **Step 5: Commit** — leave uncommitted.

---

### Task 4: Docs

**Files:** `docs/blueprint/09-risks-open-questions.md` (**DL90 (Q66)**: user asked to start from the blueprint minus matching-dependent parts, current situation first + 7-day usage second; designer calls: no audit, no echarts, no integration-status or alerts panel, usage excludes IdleOrCharging, Bangkok days, 60 s refresh + realtime), `05-api-design.md` (`/dashboard/overview` real response, no audit), `06-frontend-architecture.md` (dashboard row: built panels vs P3b panels, no echarts), `08-implementation-roadmap.md`, `README.md` if affected, `CLAUDE.md` (Current state bullet, English).

- [ ] **Step 1: Edit** in Thai (CLAUDE.md English); re-read each file right before editing (another session edits docs concurrently).
- [ ] **Step 2: Verify** `grep -n "DL90" docs/blueprint/*.md`; no Mermaid block edited.
- [ ] **Step 3: Commit** — leave uncommitted.

---

## Final verification (prove it works)

- `server/`: `npm run ci`; `client/`: `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` → PASS.
- Live: open `/` in the browser pane against the dev DB ⇒ camera counts match `/tracking`, the in-use list matches open `TrackingSessions`, and the 7-day hours for camera `1000027` match the session timeline printed by `npm run sessions:verify -- --device 1000027` (sum of session lengths per Bangkok day).
