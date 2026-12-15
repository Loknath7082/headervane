# context/spec.md — HeaderVane Product Spec, Rubric & Batched Roadmap

## Brand & Positioning
**HeaderVane** — a privacy-first, AI-native HTTP Security Header Debugger & Safe Rollout Workbench. Independent personal project hosted on a dedicated Cloudflare account.

## Cost Philosophy
All zero-infra-cost features (`v1.0` & `v1.2`) stay **100% free**. Heavy/costly infra features (`v2.0+`: DB, auth, continuous monitoring, live CSP report collector) are built last after trust & traction.

---

## Exact 100-Point Scoring Rubric (A+ to F)

### Critical Security (85 pts)

| Category | Points | Criteria |
|----------|--------|----------|
| **HTTPS & Redirect Hygiene** | 15 | HTTPS served + clean HTTP→HTTPS redirect; 0 if HTTP open; -5 for redirect hop leaks |
| **Content-Security-Policy (CSP) Quality** | 25 | Enforced without `'unsafe-inline'`, `'unsafe-eval'`, or `*` = 25; `Report-Only` only = 12; `'unsafe-inline'`/`*` "Decorative CSP" = 8; missing = 0 |
| **HSTS (`Strict-Transport-Security`)** | 15 | `max-age >= 15552000` = 15; short `max-age` = 8; placed in `<meta>` tag = 0 + Trap Warning; missing = 0 |
| **Clickjacking Protection** | 10 | CSP `frame-ancestors` or `X-Frame-Options: DENY/SAMEORIGIN` = 10; placed in `<meta>` tag = 0 + Trap Warning; missing = 0 |
| **MIME Sniffing (`X-Content-Type-Options: nosniff`)** | 10 | Present = 10; missing = 0 |
| **Cookies + `Referrer-Policy`** | 10 | Safe `Referrer-Policy` + all cookies have `HttpOnly`, `Secure`, `SameSite`; -5 per category failure, floor 0 |

### Hardening Bonus (15 pts — never unfairly penalize static sites)

| Bonus | Points | Criteria |
|-------|--------|----------|
| `Permissions-Policy` present & restrictive | +5 | |
| Cross-Origin Isolation (`COOP` / `CORP` / `COEP`, at least 1–2 valid) | +5 | |
| Clean Server Footprint (no `X-Powered-By`, `X-AspNet-Version`, or versioned `Server` leak) | +5 | |

### Special Penalties & Overrides

| Penalty | Impact |
|---------|--------|
| Deprecated `X-XSS-Protection: 1; mode=block` | -5 (with deprecation warning) |
| Duplicate/Conflicting CSP headers OR HTTP Header vs. `<meta>` clash | -10 |
| WAF / Bot-Challenge detected (`cf-mitigated: challenge`, `403`/`503` challenge title) | Place grade on hold + show prominent warning banner |

### Grade Scale

| Score | Grade |
|-------|-------|
| 95–100 | A+ |
| 85–94 | A |
| 75–84 | B |
| 60–74 | C |
| 40–59 | D |
| 0–39 | F |

---

## Batched Release Roadmap

### v1.0 Launch (Current Build Scope — 100% Free)

**Core Engine:**
- SSRF-safe `GET` fetcher + per-IP rate limiting + Zero-Log privacy (no public "Recent Scans" wall) + explicit Re-scan freshness (no stale cache)

**Analysis & Scoring:**
- Full 100-pt rubric
- Deep CSP quality/bypass check ("Decorative CSP" detection)
- Duplicate/conflicting headers + HTML `<head>` `<meta http-equiv>` trap detection (`HSTS`, `X-Frame-Options`, `frame-ancestors`)
- WAF/challenge detection
- Manual redirect chain trace
- `Set-Cookie` flag breakdown
- Info-leak headers
- Proxy/CDN fingerprint clues (`cf-ray`, `x-vercel-id`, `x-nf-request-id`, `via`)
- Basic `Cache-Control` & CORS hints

**UI (Dual-Mode):**
- **Dev / Fix View (Default)** — actionable fix guidance
- **Security / Recon View (1-click toggle)** — raw headers, recon details

**Stack-Specific Safe Fixes:**
- Cloudflare `_headers`
- Next.js (`next.config.js` headers)
- Vercel (`vercel.json` headers)
- Nginx
- Apache `.htaccess`
- Caddy
- Default CSP to `Content-Security-Policy-Report-Only` (with Enforce toggle)
- Staged HSTS selector (`300s` → `604800s` → `31536000s` + `includeSubDomains; preload` warning)
- "Safe Next Step" priority callout

**Export & Sharing:**
- **"Copy for AI / Agent"** structured prompt button (for Cursor/Claude/OpenCode with live edge reality + safety guardrails)
- 1-click **VAPT / Pentest Markdown Export**
- Local **JSON Export**
- Shareable Scan URL (`/?url=example.com`)
- Responsible Use footer: *"Only scan domains you own or have permission to test. Zero logs stored."*

---

### v1.2 Batch (Future — 100% Free)
- Interactive Safe CSP Builder (curated presets with Last Verified dates + strength meter)
- Client-Side Console CSP Violation Patcher (filters extension noise)
- Side-by-Side Diff (Header Drift)
- Multi-Route scan (3–5 paths)
- Tightly rate-limited free JSON API + `curl`/GitHub Actions example

---

### v2.0+ Paid Track (Built Last)
- High-limit CI API
- Scheduled monitoring & drift alerts
- Scan history/trends
- Live browser CSP violation collector
- Team/agency features