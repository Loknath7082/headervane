# AGENTS.md — HeaderVane Agent Constitution & Guardrails

## Mandatory Reading Order
Before writing code in any session, read in order:
1. `AGENTS.md`
2. `context/spec.md`
3. `context/architecture.md`
4. `context/design.md`
5. `context/tasks.md`

## Human-Locked Files (STRICTLY READ-ONLY)
The following files are **Human-Locked**. NEVER edit, rewrite, or weaken them on your own:
- `AGENTS.md`
- `context/spec.md`
- `context/design.md`
- `context/architecture.md`

If a requirement conflicts with reality or you hit a blocker, **STOP and ask the user**.

## Only `context/tasks.md` Is Editable by Agent
You may ONLY update milestone checkboxes/status, completion dates, version notes, and append to the **Mistakes & Gotchas Log** in `context/tasks.md` — and ONLY AFTER all verification gates pass.

## Append-Only Mistakes Log (NEVER DELETE)
NEVER delete, overwrite, or hide previous entries in the "Mistakes, Gotchas & Fixes Log" inside `context/tasks.md`. Always append new entries with:
- Date
- Issue
- Root Cause
- Fix
- Prevention Rule

## No Test Cheating
NEVER delete, `.skip`, comment out, or weaken test assertions to make tests pass. Fix the underlying implementation instead.

## 6-Point Production Verification Gate
**Required before marking any milestone `[x]`:**

1. `npx tsc --noEmit` (0 errors, strict TypeScript)
2. `npm run lint` (0 errors)
3. `npm test` (Vitest unit + integration + SSRF red-team tests passing)
4. `npm run build` (clean production Vite + Worker build)
5. `npx wrangler deploy --dry-run` (valid Worker bundle + Static Assets config)
6. Live/local smoke check when applicable (including dogfooding HeaderVane's own security headers for A+)

## Hard Security & Privacy Law

### Zero-Log Privacy
NEVER log scanned URLs, target domains, headers, or client IPs in plaintext. Log only anonymized error codes:
- `SSRF_BLOCKED`
- `TIMEOUT`
- `RATE_LIMITED`
- `UPSTREAM_ERROR`

### SSRF Protection
Enforce strict protocol (`http:`/`https:`) & port (`80`/`443`) allowlist + private/loopback/link-local/metadata/IPv6-mapped/obfuscated IP blocklist on the **initial URL AND every redirect hop** (`redirect: "manual"`, max 6 hops).

## Scoped Execution
Implement only the requested milestone/batch. No unrequested packages, no unrelated refactors, no silent scope changes.