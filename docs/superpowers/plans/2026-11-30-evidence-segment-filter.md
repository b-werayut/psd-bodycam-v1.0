# Evidence segment filter implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Current goal (December 1 revision):** Camera → inclusive date range within the last 30 Bangkok dates → choose a work order or a full recording → Watch. The recorded-file list always shows all date-range segments, with informational work-order titles/numbers and overlaps. MP4 confirms a bounded subrange.

**Current architecture:** Applied camera/dates own metadata queries and list bounds. A full-segment/work-order choice owns playback/export bounds independently. Work-order playback intersects the work period, applied dates and available recording bounds across files, with a 36-hour Watch limit. Retain explicit Watch/trim-confirmation actions and clear the choice on camera/date changes.

**Tech stack:** React 18, TypeScript, TanStack Query, the existing shadcn/Radix calendar, Vitest, NestJS, Playwright.

**Spec:** `docs/superpowers/specs/2026-11-30-evidence-segment-filter-design.md`

## Constraints

- Search only the last 30 Bangkok calendar dates; no future times.
- Every playback request is at most 36 hours; preserve the MP4 export policy.
- Reuse existing components and dependencies. Preserve concurrent changes outside this feature. Do not commit or publish without a request.

## Review focus

Camera/day selection must load recordings immediately. Work-order annotations use half-open interval intersection; cards remain informational while the top picker selects a work period for playback. Work-order choices never filter the recording list or imply no overlap while labels are unavailable. Camera/date changes clear playback/download state; work-order choices and label retries preserve opened playback. Older/future dates remain disabled.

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

## December 1 revision: multiple dates, segment presentation and work-order search

Ruling: the latest user requests supersede single-day selection and annotation-only work orders. Allow an inclusive date range, then optionally filter/search/play by actual work-order time. Keep playback gated by Watch and downloads gated by the trim dialog.

- [x] Add range calendar draft/apply/cancel, retention-boundary and legacy/new URL tests; retain Bangkok midnight/snapshot regressions.
- [x] Use a shared date/seconds interval presentation for cards, selection and export bounds. Show full work-order titles and numbers; keep the selected summary concise with a count.
- [x] Add optional work-order title/number search with date/camera filtering and exact work-period intersection for metadata, segments, Watch and export.
- [x] Test filtered playback, clearing/date reset, return to original dates, late selection of an open work order, and trimmed export within the filtered interval.
- [x] Correct dense timeline pointer overlap with scroll scale/dated ticks and remove forced minimum target width. Keep selection label within viewport.
- [x] Record final local checks and final scoped review.

Earlier Chrome fixture verification for the multiple-date presentation passed a three-day query with 144 segments and the complete 30-date window with1416segments, disabled older/future dates, long Thai/unbroken titles, exact seconds/dash formatting with noถึง, explicit Watch, 36-hour splitting/playback, exact subrange export and seven widths 320/390/768/1024/1280/1440/1890. The later review proved dense timeline 2 px targets selected neighboring recordings; scroll scale was then added. A separate test for returning to the old context proved a stale work-order filter reactivated; stored filter normalization corrected it.

Final Chrome rerun for the timeline correction and the added work-order search was blocked: automatic approval review could not execute the local browser command because its usage quota was exhausted. Do not bypass that review or claim the final UI was verified in Chrome. Continue with runnable local interaction tests, source review, lint and build, and state the remaining visual-verification limit.

Final local verification: Evidence feature tests plus the router regression suite passed (11 files / 94 tests, including 81 Evidence tests). Final lint and production build (including TypeScript) passed, and git diff --check was clean. A broad run had 1010 passing tests and one router permission assertion failure under load; rerunning the complete router suite with the feature tests passed. This is not reported as a fully green broad run. The final source review found no remaining actionable issues after the stored-filter normalization correction. The final browser check remains unrun for the stated approval-quota reason.

## December 1 revision: choose a work period inside a long recording

Ruling: work-order time labels also need a direct selection action when no global work-order filter is active. Add a separate button for each overlapping order, keep the full-segment header as a separate sibling control, and retain explicit Watch confirmation. Do not create nested buttons or trigger video requests while browsing work periods.

The page stores source identity plus a full/work-order selection variant, then derives exact playable bounds from the source/order intersection. Watch, timeline selection and export use those bounds. A separate selection key resets export feedback when changing periods inside the same source; opened playback remains unchanged until Watch. Source files already obey the 36-hour cap, so their work-order portions also obey it.

- [x] Watch a new long-recording work-period interaction fail before implementation.
- [x] Implement direct work-period choice, exact timeline selection, full-recording restoration and bounded download.
- [x] Update existing card assertions for sibling controls; test keyboard selection, both clipping boundaries, multiple periods and export reset within one recording.
- [x] Record final verification and source review.

Final verification for inline work periods: all 113 client test files / 1012 tests passed with two workers. Lint, TypeScript/production build and git diff --check passed. The interaction tests cover a 09:00–18:00 source, morning/afternoon/evening work periods, clipping both endpoints, keyboard selection without playback, explicit Watch, restoration of full source bounds, and reset of export feedback when switching selection inside the same source. Source review found no actionable issues. No new browser or live-DSS check was performed; the previously recorded browser approval limitation remains.

## December 1 correction: work-order playback with the complete recording list

Ruling: the user's clarification supersedes both metadata filtering by work order and per-card work-period actions. The top picker selects playback of the work period. The list and timeline always show every segment for the applied camera/dates. Card work-order details are informational. Retain explicit Watch and trim confirmation.

Ruling: keep the camera/date search snapshot unchanged while choosing work orders, including open orders chosen later. This prevents selection-driven metadata requests and preserves the loaded list. Work-order playback is bounded by that snapshot and the available recording endpoints. Choosing a recording clears the work-order choice and restores full-segment bounds. A work period may span several source files; intervals above 36 hours show the limit and require choosing a file rather than submitting an oversized request. Existing playback stays open until Watch.

- [x] Prove the old behavior fails the new list/action/query and direct work-order Watch expectations (four failing page interactions before implementation).
- [x] Separate playback choice from the camera/date metadata query; remove inline work-period controls and their unused translations.
- [x] Cover complete-list preservation, direct work-period playback across source files, clipping to actual recording endpoints, no recordings, the exact/over-36-hour boundary, restoring full files and bounded export.
- [x] Run feature tests (10 files / 85 tests), TypeScript, lint and production build; scoped independent source review reported no findings.
- [x] Record the final full-suite result and diff check: all 113 client test files / 1015 tests passed with two workers; git diff --check is clean. Lint, TypeScript and production build passed. Scoped independent source review found no actionable issues.

No new browser or live-DSS check was performed. The prior automatic approval quota rejection still prevents the requested local browser fallback; do not bypass it or claim browser verification for this correction.
