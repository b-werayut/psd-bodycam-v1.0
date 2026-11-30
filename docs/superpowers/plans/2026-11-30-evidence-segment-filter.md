# Evidence segment filter implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Current goal (December 1 revision):** Implement camera → one calendar day → select a daily segment → Watch. Show overlapping work-order numbers/times per segment; MP4 opens a dialog for a confirmed subrange within that segment. The range/scope tasks below record the earlier implementation and are superseded by this revision.

**Current architecture:** Camera and Bangkok date own the search window. Load daily recordings independently from work orders; intersect each segment with all matching camera work periods for labels. Selection and opened playback are separate. Watch owns full-segment playback; a validated, confirmed subrange owns export bounds. Remove pending/all/work-order scopes and date-filter time inputs; preserve the 36-hour playback policy.

**Tech stack:** React 18, TypeScript, TanStack Query, the existing shadcn/Radix calendar, Vitest, NestJS, Playwright.

**Spec:** `docs/superpowers/specs/2026-11-30-evidence-segment-filter-design.md`

## Constraints

- Search only the last 30 Bangkok calendar dates; no future times.
- Every playback request is at most 36 hours; preserve the MP4 export policy.
- Reuse existing components and dependencies. Preserve concurrent changes outside this feature. Do not commit or publish without a request.

## Review focus

Camera/day selection must load recordings immediately. Work-order annotations use half-open interval intersection and cannot trim playback or imply no overlap while labels are unavailable. Context changes clear playback/download state; label retries do not. Older/future dates remain disabled.

## Task 1: Scope and segment behavior

- [x] Add failing tests for pending scope, all mode, work-order intersection, direct playback, and long-segment splitting.
- [x] Implement `playableRecordingSegments(files, range)` in `client/src/features/evidence/evidenceRange.ts` and migrate page selection to one segment plus a replay nonce.
- [x] Update `EvidencePage`, `RecordingFileList`, `RecordingSegmentsPanel`, range picker layout, and Thai/English copy.
- [x] Update existing page and download tests to exercise the approved flow; run the complete client suite, typecheck, lint, and build.

## Task 2: Verify and document

- [x] Verify multi-day recording search and the unchanged playback cap with server unit and targeted integration tests.
- [x] Exercise the calendar, job/all switching, clipping, direct playback, scrolling, and desktop/mobile layouts in a browser. Save temporary evidence outside source.
- [x] Update affected API/frontend documentation and inspect the final scoped diff. Report any checks that could not run.

## Verification results

Completed December 1, 2026. Client: 973 tests, typecheck, lint, and production build passed. Server: 861 unit tests, typecheck, lint, and 21 targeted recording/playback API integration tests passed.

Chrome/Playwright exercised the complete workflow with 134 segments and a locally generated HLS test video that decoded in the real player. Verified matching work orders, clipped search/playback/export bounds, pending-scope request suppression, scope resets, keyboard activation, retry and empty states, scrolling, and widths 320, 390, 768, 1024, 1280, 1440, and 1890 pixels. No unexpected browser errors; the deliberate 502 retry test produced its expected network error. Temporary script, screenshots, media fixture, and JSON evidence are in `%TEMP%/bodycam-segment-qa*`.

A loading overlay initially covered 988 px of a 1022 px video stage. The browser assertion failed before the CSS selector fix and passed afterward. A fresh scoped review found no actionable issues and passed 58 focused client tests.

Verification ruling: use the normal log level for the complete server suite. `LOG_LEVEL=silent` suppresses log entries that three logging tests deliberately assert; restoring the normal test environment made the full suite pass without code changes.

Live DSS and physical-camera playback were not exercised. Browser API responses were fixtures; the API integration tests used the guarded test database and mock recording provider.

## December 1 playback limit update

The user confirmed that segments must be retrieved from the selected work order's time window. Keep that interval intersected with the datepicker filter. Increase the application playback and segment-splitting cap to 36 hours on both client and server. Segment cards show start and end timestamps on separate lines, and the page description states the 30-day history and 36-hour per-segment limits.

The executable backend bundle was still enforcing the earlier 24-hour search rule. Rebuilt with the existing Nest Swagger plugin, using temporary configuration with output-directory deletion disabled because Windows held the output directory open. Verified the compiled functions accept the pictured multi-day search and exact 36-hour playback. Refreshed the local API on port 3000 and confirmed its health endpoint.

Regression proof: the old code failed the exact-36-hour server test and the 36-hour client split test before the change. Updated tests pass, including a real HTTP API integration test for 36-hour playback. Chrome QA retrieved a selected 60-hour work order, rendered contiguous 36+24-hour segments, checked each timestamp, and decoded the local HLS test video after clicking the first segment. Evidence: `%TEMP%/bodycam-segment-36h-qa.cjs` and `%TEMP%/bodycam-segment-qa/job-segments-36h*.png`. Live DSS playback for a 36-hour interval remains unverified.

## December 1 revision: single-day selection and segment work periods

Ruling: the user's latest request supersedes the earlier range/filter workflow. Remove both time inputs, the work-order selector, pending scope, and the all-segments action. Show every daily segment automatically and annotate its actual overlap with each camera work period. Preserve whole-segment playback/export and the existing 36-hour playback ceiling.

- [x] Replace range tests with single-day auto-search, calendar retention, multiple/partial/midnight work-period annotation, permission/loading/error states, and camera/day reset checks.
- [x] Implement the single-day picker, daily URL/query ownership, and per-segment work periods. Remove obsolete range form helpers and translations; preserve shared history-page translation keys.
- [x] Run full client tests, typecheck, lint, production build, and real Chrome verification.
- [x] Update the current spec and frontend blueprint. No backend policy change is needed for this revision.
- [x] Complete final review and record final verification.

Evidence before the final timeline-label correction: 110 client files / 972 tests passed; typecheck, lint and build passed. Chrome rendered 48 daily recordings, multiple work periods on one segment, partial-overlap times, and a decoded HLS video. Assertions verified full-segment playback/export, immediate camera/day reload, state resets, keyboard activation, empty/error retry, scrolling and no horizontal overflow at 320/390/768/1024/1280/1440/1890 px. Player and inspector heights matched at desktop widths. Local fixtures mock API responses; real DSS playback was not exercised. Script: `%TEMP%/bodycam-daily-qa.cjs`; report and screenshots: `%TEMP%/bodycam-segment-qa/daily-*`.

Final review corrections: query identity and reset context now include the real search bounds, allowing an explicitly selected current date to load its completed day at Bangkok midnight. Camera identity participates in the snapshot memo so choosing a camera after leaving the page open captures the current time. Regression tests cover both. Overlap labels retain seconds when needed, with a full datetime tooltip; the formatter regression failed before the correction and passed afterward. Past-day timeline ticks end at 24:00.

Final verification: 111 client files / 976 tests passed after all corrections. Lint and production build (including TypeScript) passed. Chrome QA reran successfully with a 36-second work-period overlap, full-segment playback/export, completed-day timeline, and all seven viewport widths. Fresh review rechecked all three corrections and passed 29 focused tests with no remaining findings. No real DSS playback claim is made.

## December 1 revision: explicit playback and trimmed export

Ruling: the user's latest instruction replaces automatic playback. List/timeline clicks only select; Watch opens the selected full segment. Keep the opened video intact while browsing other segments, and show its interval separately. MP4 opens a confirmation dialog with a bounded start/end interval. Long recordings must remain selectable for export so the user can choose an allowed portion.

- [x] Prove selection no longer opens playback; prove opening/cancelling the dialog does not export and confirmation sends the chosen ISO interval.
- [x] Separate selected/opened recording state, add the primary Watch action and selection checkmarks, preserve keyboard timeline selection and context resets.
- [x] Add bounded Bangkok datetime inputs and explicit confirmation; enforce ordering, segment bounds, server maxMinutes, successful policy loading, and preserve confirmed trim on retry.
- [x] Verify full client tests, lint, typecheck, production build, and Chrome at seven widths using local HLS fixtures.
- [x] Correct recovery and focus issues found during review: toast playback errors/expired sessions now expose retry/replay; closing the trim dialog restores focus to its trigger/footer.
- [x] Record final verification and complete the final review.

Before recovery/focus corrections, 112 client files / 1002 tests passed. Chrome verified 12 segment selections with zero playback calls, two explicit Watch starts, preservation of the opened video while selecting, exact trimmed export at 10:02:12–10:02:48, invalid bounds/cancel/max policy/next-midnight cases, focus trap, scrolling, equal desktop panels and widths 320/390/768/1024/1280/1440/1890. Browser plugin not available; fallback used installed Chrome/Playwright. Test media decoded in the real player. No real DSS video/export was requested. Temporary script/report/screenshots: `%TEMP%/bodycam-watch-trim-qa.cjs`, `%TEMP%/bodycam-segment-qa/watch-trim-qa.json`, and `watch-*.png` / `download-trim-*.png`.

Review reproduced startup failure with Watch disabled and zero retry controls; new retry/replay tests failed before the stage-action correction. Chrome also failed the cancel-focus assertion before explicit focus restoration. These are required recovery paths, not changes to playback/search/export API contracts.

Final verification after recovery/focus fixes: 112 client files / 1003 tests passed. Typecheck (via production build), lint and build passed. Fresh scoped review passed 72 tests across 4 files with no remaining findings. Chrome reran the complete Watch/trim workflow at seven widths and verified cancel focus restoration, startup-failure retry for the same interval, and expired-session replay with decoded HLS media. The deliberate 502 was the only browser console error. The realtime fixture initially sent a root-namespace event; switching the fixture to the app's actual `/realtime` namespace made the expired/replay assertion pass without application changes. Final report: `%TEMP%/bodycam-segment-qa/watch-trim-qa.json`.
