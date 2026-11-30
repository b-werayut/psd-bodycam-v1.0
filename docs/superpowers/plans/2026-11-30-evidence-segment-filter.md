# Evidence segment filter implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Implement camera → date/time range → work order → directly playable segments, with an explicit all-segments action.

**Architecture:** A discriminated scope owns pending, work-order, and all-recordings states. Derive one effective request window from that scope. Project recording metadata into clipped segments of at most 24 hours before rendering or playback; one selected segment owns playback and export bounds.

**Tech stack:** React 18, TypeScript, TanStack Query, the existing shadcn/Radix calendar, Vitest, NestJS, Playwright.

**Spec:** `docs/superpowers/specs/2026-11-30-evidence-segment-filter-design.md`

## Constraints

- Search only the last 30 Bangkok calendar dates; no future times.
- Every playback request is at most 24 hours; preserve the MP4 export policy.
- Reuse existing components and dependencies. Preserve concurrent changes outside this feature. Do not commit or publish without a request.

## Review focus

Pending scope must not fetch recordings. Job filters must use interval intersection. All mode must include unlinked recordings. Segment clipping and splitting must preserve bounds. Context changes must clear playback and download state.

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

Completed December 1, 2026. Client: 972 tests, typecheck, lint, and production build passed. Server: 861 unit tests, typecheck, lint, and 20 targeted recording/playback API integration tests passed.

Chrome/Playwright exercised the complete workflow with 134 segments and a locally generated HLS test video that decoded in the real player. Verified matching work orders, clipped search/playback/export bounds, pending-scope request suppression, scope resets, keyboard activation, retry and empty states, scrolling, and widths 320, 390, 768, 1024, 1280, 1440, and 1890 pixels. No unexpected browser errors; the deliberate 502 retry test produced its expected network error. Temporary script, screenshots, media fixture, and JSON evidence are in `%TEMP%/bodycam-segment-qa*`.

A loading overlay initially covered 988 px of a 1022 px video stage. The browser assertion failed before the CSS selector fix and passed afterward. A fresh scoped review found no actionable issues and passed 58 focused client tests.

Verification ruling: use the normal log level for the complete server suite. `LOG_LEVEL=silent` suppresses log entries that three logging tests deliberately assert; restoring the normal test environment made the full suite pass without code changes.

Live DSS and physical-camera playback were not exercised. Browser API responses were fixtures; the API integration tests used the guarded test database and mock recording provider.
