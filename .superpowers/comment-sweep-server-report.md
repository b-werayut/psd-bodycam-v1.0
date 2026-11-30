# Comment sweep: server

Status: done.

- Files changed: 235 (of 373 scanned: server/src, server/scripts, 4 root config files).
- Comment ranges removed: about 823 (comment blocks and lines; roughly 1,200 source lines deleted).
- Method: a TypeScript-compiler-based script located comment ranges from the AST token trivia (so `//` in strings, templates and regexes was never touched), removed whole-line comments and trailing comments, and tidied adjacent blank lines locally. Each file was re-parsed after editing.
- Comments deliberately kept: server/src/common/redis/redis-connect.ts:68 `// eslint-disable-next-line no-empty` (behaviour directive; the catch must stay silent because the call is a best-effort destroy). No other directives or external-fact comments existed or were kept.
- Code changes beyond deletion (to keep lint-rejected empty blocks behaviour-identical):
  - redis-connect.ts `closeRedis`: `try { await Promise.race(...) } catch {}` became `await Promise.race(...).catch(() => undefined)`; `try { await client.disconnect() } catch {}` became `await client.disconnect().catch(() => undefined)`; the sync `destroy` try/catch stays with the eslint directive above.
  - evidence-cleanup.job.ts `removeStaleParts`: empty `catch {}` in the loop now `catch { continue; }`.
- drizzle/, .env.example, *.md, client/: not touched by this sweep.

Verify (from server/):
- npm run lint: pass
- npm run typecheck: pass
- npm test: 83 files, 685 tests pass
- npm run test:int: 54 files, 417 tests pass
- grep -rnE "^\s*(//|/\*|\*)|[^:'\"]//\s" src scripts --include=*.ts output:
  src/common/redis/redis-connect.ts:68:    // eslint-disable-next-line no-empty
  (only this allowed directive)
