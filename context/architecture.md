# context/architecture.md — HeaderVane 2027 Tech Stack & Workers Architecture

## Stack
| Layer | Technology |
|-------|------------|
| **Runtime** | Cloudflare Workers (built-in Static Assets) |
| **API Router** | Hono |
| **Language** | TypeScript (strict mode) |
| **Validation** | Zod |
| **Frontend** | React 19 + Vite + Tailwind CSS v4 |
| **Testing** | Vitest (unit, integration, SSRF red-team) |
| **Linting** | ESLint |

---

## Zero-CORS Single-Origin Architecture
- Frontend built into `dist/` and served via **Workers Static Assets** (`assets` binding in `wrangler.jsonc`)
- API served at `/api/scan` on the **exact same Worker origin**
- No CORS configuration needed — same origin for everything

---

## Folder Structure

```
src/
├── worker/
│   ├── index.ts           # Hono app + security headers middleware (HeaderVane scores A+)
│   ├── ssrf.ts            # SSRF validation (initial URL + every redirect hop)
│   ├── fetcher.ts         # Safe streaming GET fetcher
│   ├── metaParser.ts      # HTML <head> <meta http-equiv> parser
│   ├── cspAnalyzer.ts     # CSP quality & bypass analysis
│   ├── scorer.ts          # 100-pt rubric implementation
│   ├── rateLimit.ts       # Per-IP rate limiting (Durable Object or KV)
│   └── types.ts           # Shared Zod schemas & TypeScript types
├── client/
│   ├── components/        # React 19 UI components
│   ├── generators/        # Stack-specific fix generators
│   ├── ai/                # AI prompt builder ("Copy for AI Agent")
│   ├── exporters/         # VAPT Markdown / JSON exporters
│   ├── hooks/             # Custom React hooks
│   ├── utils/             # Client utilities
│   └── styles/            # Tailwind v4 entry + design tokens
└── tests/
    ├── unit/              # Vitest unit tests
    ├── integration/       # Integration tests
    └── redteam/           # SSRF red-team test suites
```

---

## Fetcher & Streaming Contract

### Request Configuration
```typescript
{
  method: 'GET',
  redirect: 'manual',        // CRITICAL: manual redirect handling
  headers: {
    'User-Agent': 'HeaderVane/1.0 (+security-header-debugger)'
  },
  signal: AbortSignal.timeout(8000)  // 8-second total timeout
}
```

### Redirect Handling (Max 6 Hops)
1. Fetch with `redirect: "manual"`
2. On redirect response (3xx):
   - Extract `Location` header
   - **Re-run `validateUrlForSsrf()` on the redirect URL**
   - Increment hop counter
   - If hops > 6 → abort with `SSRF_BLOCKED`
   - Follow redirect manually
3. Repeat until final response or max hops

### Response Streaming
```typescript
// After receiving response headers:
const contentType = response.headers.get('content-type') || '';

if (!contentType.includes('text/html')) {
  // Non-HTML: cancel immediately, no body read
  response.body?.cancel();
  return { headers, body: null, truncated: false };
}

// HTML: stream-read at most 64KB
const reader = response.body?.getReader();
const chunks = [];
let totalBytes = 0;
const MAX_BYTES = 64 * 1024; // 64KB

while (true) {
  const { done, value } = await reader.read();
  if (done) break;
  
  chunks.push(value);
  totalBytes += value.length;
  
  if (totalBytes >= MAX_BYTES) {
    reader.cancel();
    break;
  }
}

// Decode and parse <head> for <meta http-equiv> tags + <title>
// Then cancel stream immediately
reader?.cancel();
```

### Extracted Data from HTML Stream
- `<meta http-equiv="Content-Security-Policy" content="...">` (trap detection)
- `<meta http-equiv="X-Frame-Options" content="...">` (trap detection)
- `<meta http-equiv="Strict-Transport-Security" content="...">` (trap detection)
- `<meta http-equiv="X-Content-Type-Options" content="...">` (trap detection)
- `<title>` (WAF/challenge detection: "Just a moment", "Access Denied", "Challenge", etc.)

---

## Security Headers Middleware (HeaderVane Self-Hardening)
The Worker **must** serve its own responses with headers that score **A+** on its own rubric:

```typescript
// Applied to ALL responses (API + Static Assets)
{
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains; preload',
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
  // NO X-Powered-By, NO X-AspNet-Version, NO versioned Server header
}
```

---

## Rate Limiting
- **Per-IP** using Cloudflare Workers KV or Durable Objects
- **Window:** 60 seconds
- **Limit:** 10 requests/window (configurable)
- **Response on limit:** `429 Too Many Requests` with `Retry-After` header
- **Logged error code:** `RATE_LIMITED` (zero-log privacy)

---

## Explicit Out-of-Scope Boundary
**Raw TLS cipher suites and certificate chain inspection are not available via Cloudflare Workers `fetch()` and are intentionally out of scope.**

Do not implement, stub, or document TLS/certificate analysis features.

---

## TypeScript Strict Mode Requirements
```json
{
  "compilerOptions": {
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "exactOptionalPropertyTypes": true,
    "noImplicitReturns": true,
    "noFallthroughCasesInSwitch": true,
    "noUnusedLocals": true,
    "noUnusedParameters": true
  }
}
```

---

## Environment Variables (wrangler.jsonc)
```jsonc
{
  "vars": {
    "RATE_LIMIT_WINDOW_MS": "60000",
    "RATE_LIMIT_MAX_REQUESTS": "10",
    "FETCH_TIMEOUT_MS": "8000",
    "MAX_REDIRECT_HOPS": "6",
    "MAX_HTML_READ_BYTES": "65536"
  }
}
```

---

## Build & Deploy Commands
```bash
# Development
npm run dev          # Vite dev server + Wrangler dev

# Type checking
npx tsc --noEmit

# Linting
npm run lint

# Testing
npm test             # All Vitest suites

# Production build
npm run build        # Vite build + Worker bundle

# Deploy validation
npx wrangler deploy --dry-run

# Deploy
npm run deploy       # wrangler deploy
```

---

## Error Code Enum (Zero-Log Privacy)
```typescript
enum ScanErrorCode {
  SSRF_BLOCKED = 'SSRF_BLOCKED',
  TIMEOUT = 'TIMEOUT',
  RATE_LIMITED = 'RATE_LIMITED',
  UPSTREAM_ERROR = 'UPSTREAM_ERROR'
}
```

**Never** log: URL, domain, IP, headers, redirect chain, response body.
**Only** log: `ScanErrorCode`, timestamp (optional), anonymous request ID (optional).