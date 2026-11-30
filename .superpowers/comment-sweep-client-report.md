# Client comment sweep report

- Files changed: 158 (client/src plus vite.config.ts and eslint.config.mjs where they had comments)
- Comment lines removed: about 840
- Method: TypeScript AST token walk for ts/tsx/js/mjs (no regex over code; strings, templates, regexes and JSX text untouched), quote-aware scanner for CSS.

## Kept (tool directives only)
- client/src/features/auth/RequireAuth.tsx:41, client/src/features/evidence/EvidencePage.tsx:56, client/src/features/streaming/components/StreamPlayer.tsx:125 and :144: eslint-disable-next-line react-hooks/exhaustive-deps (behaviour-changing directive)
- client/src/vite-env.d.ts:1 and client/vite.config.ts:1: triple-slash reference directives
- client/src/features/talk/talk.api.ts:67: eslint-disable-next-line no-empty (new, see below)

## Changes beyond deletion
- Comment-only catch blocks rejected by no-empty now contain `return undefined;`: components/layout/branchedNavRules.ts, features/streaming/streamStops.ts, i18n/LanguageProvider.tsx, theme/theme-storage.ts (all void functions, behaviour identical).
- features/talk/talk.api.ts: catch in a string-returning function cannot take `return undefined`, so `} catch {}` with an eslint-disable-next-line no-empty directive (last resort per brief).
- Line endings: files that were CRLF stay CRLF (talk.api.ts reports mixed endings after the manual edit).

## Verify (from client/)
- npm run lint: pass
- npm run typecheck: pass
- npm test: 108 files, 963 tests pass
- npm run build: pass (chunk-size warning only)

## Final grep (src, ts/tsx/css)
Only the directives listed above, plus CSS selectors in src/styles/global.css lines 23, 28, 33, 86-88 (`*`, `*::before` ... are selectors, not comments) and string/regex hits like '//evil.test', `path="/*"`, 'https://' regexes.
