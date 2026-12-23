import type { Context } from "hono";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { secureHeaders } from "hono/secure-headers";
import { z } from "zod";
import { fetchTargetSafely } from "./fetcher";
import { checkRateLimit, clearRateLimitStore } from "./rateLimit";
import { analyzeAndScore } from "./scorer";
import { normalizeTargetUrl, validateUrlForSsrf } from "./ssrf";
import type { Env, ScanErrorCode, ScanRequest, SafeFetchResult } from "./types";

type AppContext = Context<{ Bindings: Env }>;

const app = new Hono<{ Bindings: Env }>();

// ============================================================================
// Security Headers Middleware - HeaderVane must score A+ on its own rubric
// ============================================================================
app.use(
	"*",
	secureHeaders({
		contentSecurityPolicy: {
			defaultSrc: ["'self'"],
			scriptSrc: ["'self'", "https://static.cloudflareinsights.com"],
			styleSrc: ["'self'", "'unsafe-inline'"],
			imgSrc: ["'self'", "data:"],
			fontSrc: ["'self'"],
			connectSrc: ["'self'", "https://cloudflareinsights.com"],
			frameAncestors: ["'none'"],
			baseUri: ["'self'"],
			formAction: ["'self'"],
		},
		strictTransportSecurity: "max-age=31536000; includeSubDomains; preload",
		xFrameOptions: "DENY",
		xContentTypeOptions: "nosniff",
		referrerPolicy: "no-referrer",
		permissionsPolicy: {
			camera: [],
			microphone: [],
			geolocation: [],
			payment: [],
		},
		crossOriginEmbedderPolicy: "credentialless",
		crossOriginOpenerPolicy: "same-origin",
		crossOriginResourcePolicy: "same-origin",
	}),
);

// CORS for API routes - restrict to known origins, allow local dev
const ALLOWED_ORIGINS = [
	"https://headervane.loklabs.workers.dev",
	"http://localhost:5173", // Vite dev server
	"http://localhost:3000", // Alternative dev port
	"http://127.0.0.1:5173",
	"http://127.0.0.1:3000",
];

app.use(
	"/api/*",
	cors({
		origin: (origin) => {
			if (!origin) return origin; // Same-origin or non-browser
			if (ALLOWED_ORIGINS.includes(origin)) return origin;
			// Allow any localhost/127.0.0.1 port for local dev flexibility
			if (
				origin.startsWith("http://localhost:") ||
				origin.startsWith("http://127.0.0.1:")
			)
				return origin;
			return null; // Reject
		},
		allowHeaders: ["Content-Type"],
		allowMethods: ["GET", "POST", "OPTIONS"],
		maxAge: 86400,
	}),
);

// ============================================================================
// Zod Schemas
// ============================================================================
const ScanRequestSchema = z.object({
	url: z.string().min(1, "URL is required").max(2048, "URL too long"),
});

const ScanQuerySchema = z.object({
	url: z.string().min(1, "URL is required").max(2048, "URL too long"),
});

// ============================================================================
// Rate Limit Helper
// ============================================================================
function getClientIp(c: AppContext): string {
	// Cloudflare provides CF-Connecting-IP header (trusted, set by edge)
	// In production, ONLY trust CF-Connecting-IP. X-Forwarded-For is spoofable.
	// In local dev/test, fall back to 'unknown' (localhost) for testing.
	const cfIp = c.req.header("CF-Connecting-IP");
	if (cfIp) return cfIp;

	const isLocalDev = process.env.NODE_ENV !== "production";
	if (isLocalDev) {
		const forwarded = c.req.header("X-Forwarded-For")?.split(",")[0]?.trim();
		if (forwarded) return forwarded;
		return "unknown";
	}

	// Production without CF-Connecting-IP: treat as unknown
	return "unknown";
}

async function enforceRateLimit(
	c: AppContext,
): Promise<{ allowed: boolean; remaining: number; resetAt: number } | null> {
	const clientIp = getClientIp(c);
	const windowMs = parseInt(c.env.RATE_LIMIT_WINDOW_MS || "60000", 10);
	const maxRequests = parseInt(c.env.RATE_LIMIT_MAX_REQUESTS || "10", 10);

	// Debug logging for tests
	if (process.env.NODE_ENV === "test") {
		console.log(
			"[DEBUG enforceRateLimit] RATE_LIMIT_MAX_REQUESTS:",
			c.env.RATE_LIMIT_MAX_REQUESTS,
			"RATE_LIMIT_WINDOW_MS:",
			c.env.RATE_LIMIT_WINDOW_MS,
			"maxRequests:",
			maxRequests,
			"windowMs:",
			windowMs,
		);
	}

	const result = await checkRateLimit(clientIp, {
		limit: maxRequests,
		windowMs,
		env: c.env.RATE_LIMIT_SALT
			? { RATE_LIMIT_SALT: c.env.RATE_LIMIT_SALT }
			: undefined,
	});

	// Set rate limit headers
	c.header("X-RateLimit-Limit", maxRequests.toString());
	c.header("X-RateLimit-Remaining", result.remaining.toString());
	c.header("X-RateLimit-Reset", Math.ceil(result.resetAt / 1000).toString());

	if (!result.allowed) {
		const retryAfter = Math.ceil((result.resetAt - Date.now()) / 1000);
		c.header("Retry-After", retryAfter.toString());
		return null;
	}

	return result;
}

// ============================================================================
// Error Response Helper (Zero-Log Privacy)
// ============================================================================
function createErrorResponse(
	c: AppContext,
	code: ScanErrorCode,
	message: string,
	status: 400 | 429 | 502 = 400,
) {
	// Zero-log: never log URLs, domains, IPs, headers
	// Only log error code (in real deployment, use structured logging)
	// console.log(`[${new Date().toISOString()}] ${code}`);

	return c.json(
		{
			ok: false,
			code,
			message,
		},
		status,
	);
}

// ============================================================================
// Health Check
// ============================================================================
app.get("/api/health", (c) => {
	return c.json({
		status: "ok",
		app: "HeaderVane",
		version: "1.0.0",
	});
});

// ============================================================================
// POST /api/scan
// ============================================================================
app.post("/api/scan", async (c) => {
	// Rate limiting
	const rateLimitResult = await enforceRateLimit(c);
	if (!rateLimitResult) {
		return createErrorResponse(
			c,
			"RATE_LIMITED",
			"Rate limit exceeded. Please wait before scanning again.",
			429,
		);
	}

	// Parse and validate JSON body
	let body: ScanRequest;
	try {
		body = await c.req.json();
	} catch {
		return createErrorResponse(c, "INVALID_URL", "Invalid JSON body", 400);
	}

	const parseResult = ScanRequestSchema.safeParse(body);
	if (!parseResult.success) {
		const errorMessage = parseResult.error.errors[0]?.message || "Invalid URL";
		return createErrorResponse(c, "INVALID_URL", errorMessage, 400);
	}

	const { url } = parseResult.data;

	// Normalize and validate URL (SSRF protection)
	const normalizedUrl = normalizeTargetUrl(url);
	const validation = validateUrlForSsrf(normalizedUrl);

	if (!validation.ok) {
		// Zero-log: return generic error, don't expose validation details
		return createErrorResponse(
			c,
			validation.code,
			"Invalid or blocked URL",
			400,
		);
	}

	// Fetch target safely with streaming
	let fetchResult: SafeFetchResult;
	try {
		if (process.env.NODE_ENV === "test") {
			console.log(
				"[DEBUG scan-endpoint] FETCH_IMPL:",
				typeof c.env.FETCH_IMPL,
				c.env.FETCH_IMPL === fetch ? "global fetch" : "custom",
			);
		}
		const fetchOptions: Parameters<typeof fetchTargetSafely>[1] = {
			timeoutMs: parseInt(c.env.FETCH_TIMEOUT_MS || "8000", 10),
			maxRedirectHops: parseInt(c.env.MAX_REDIRECT_HOPS || "6", 10),
			maxHtmlBytes: parseInt(c.env.MAX_HTML_READ_BYTES || "65536", 10),
		};
		if (c.env.FETCH_IMPL) {
			fetchOptions.fetchImpl = c.env.FETCH_IMPL;
		}
		fetchResult = await fetchTargetSafely(
			validation.url.toString(),
			fetchOptions,
		);
	} catch {
		return createErrorResponse(
			c,
			"UPSTREAM_ERROR",
			"Failed to fetch target",
			502,
		);
	}

	// Check for fetch errors
	if (fetchResult.finalStatus === 0) {
		// Use the error code from the fetcher if available
		const errorCode = fetchResult.errorCode || "UPSTREAM_ERROR";
		const status =
			errorCode === "TOO_MANY_REDIRECTS"
				? 400
				: errorCode === "SSRF_BLOCKED"
					? 400
					: 502;
		return createErrorResponse(
			c,
			errorCode,
			errorCode === "TOO_MANY_REDIRECTS"
				? "Too many redirects (max 6)"
				: "Failed to fetch target",
			status,
		);
	}

	// Analyze and score
	const report = analyzeAndScore(fetchResult);
	report.scannedUrl = url; // Original user input for reference

	// Set Cache-Control: no-store for freshness guarantee
	c.header("Cache-Control", "no-store");

	return c.json({
		ok: true,
		report,
	});
});

// ============================================================================
// GET /api/scan?url=... (for shareable deep-links)
// ============================================================================
app.get("/api/scan", async (c) => {
	// Rate limiting
	const rateLimitResult = await enforceRateLimit(c);
	if (!rateLimitResult) {
		return createErrorResponse(
			c,
			"RATE_LIMITED",
			"Rate limit exceeded. Please wait before scanning again.",
			429,
		);
	}

	// Parse and validate query params
	const query = c.req.query();
	const parseResult = ScanQuerySchema.safeParse(query);
	if (!parseResult.success) {
		const errorMessage = parseResult.error.errors[0]?.message || "Invalid URL";
		return createErrorResponse(c, "INVALID_URL", errorMessage, 400);
	}

	const { url } = parseResult.data;

	// Normalize and validate URL (SSRF protection)
	const normalizedUrl = normalizeTargetUrl(url);
	const validation = validateUrlForSsrf(normalizedUrl);

	if (!validation.ok) {
		return createErrorResponse(
			c,
			validation.code,
			"Invalid or blocked URL",
			400,
		);
	}

	// Fetch target safely with streaming
	let fetchResult: SafeFetchResult;
	try {
		if (process.env.NODE_ENV === "test") {
			console.log(
				"[DEBUG scan-endpoint] FETCH_IMPL:",
				typeof c.env.FETCH_IMPL,
				c.env.FETCH_IMPL === fetch ? "global fetch" : "custom",
			);
		}
		const fetchOptions: Parameters<typeof fetchTargetSafely>[1] = {
			timeoutMs: parseInt(c.env.FETCH_TIMEOUT_MS || "8000", 10),
			maxRedirectHops: parseInt(c.env.MAX_REDIRECT_HOPS || "6", 10),
			maxHtmlBytes: parseInt(c.env.MAX_HTML_READ_BYTES || "65536", 10),
		};
		if (c.env.FETCH_IMPL) {
			fetchOptions.fetchImpl = c.env.FETCH_IMPL;
		}
		fetchResult = await fetchTargetSafely(
			validation.url.toString(),
			fetchOptions,
		);
	} catch {
		return createErrorResponse(
			c,
			"UPSTREAM_ERROR",
			"Failed to fetch target",
			502,
		);
	}

	// Check for fetch errors
	if (fetchResult.finalStatus === 0) {
		const lastHop = fetchResult.hops[fetchResult.hops.length - 1];
		if (
			fetchResult.hops.length > 0 &&
			lastHop &&
			lastHop.status >= 300 &&
			lastHop.status < 400
		) {
			return createErrorResponse(
				c,
				"TOO_MANY_REDIRECTS",
				"Too many redirects (max 6)",
				400,
			);
		}
		return createErrorResponse(
			c,
			"UPSTREAM_ERROR",
			"Failed to fetch target",
			502,
		);
	}

	// Analyze and score
	const report = analyzeAndScore(fetchResult);
	report.scannedUrl = url;

	// Set Cache-Control: no-store for freshness guarantee
	c.header("Cache-Control", "no-store");

	return c.json({
		ok: true,
		report,
	});
});

// ============================================================================
// Test helper endpoints (only in development/test)
// ============================================================================
if (process.env.NODE_ENV === "test") {
	app.post("/api/__test__/reset-rate-limit", async (c) => {
		await c.req.json().catch(() => ({}));
		await clearRateLimitStore();
		return c.json({ ok: true });
	});

	app.get("/api/__test__/rate-limit-store-size", (c) => {
		// This would need to be exposed from rateLimit.ts
		return c.json({ ok: true, size: 0 });
	});
}

// ============================================================================
// Serve Static Assets (React app)
// ============================================================================
app.get("*", async (c) => {
	// Under `vite dev` the Worker has no ASSETS binding (Vite serves the SPA
	// itself), so an unmatched path would otherwise throw a TypeError -> 500.
	// Production always binds ASSETS, so this guard changes nothing there.
	if (!c.env.ASSETS) {
		return c.notFound();
	}

	// Fetch from ASSETS and clone the response so we can mutate headers.
	// This guarantees all 9 A+ security headers are attached even for
	// HTML assets served via Static Assets (which otherwise have immutable headers).
	const assetResponse = await c.env.ASSETS.fetch(c.req.raw);
	const response = new Response(assetResponse.body, assetResponse);

	// Ensure all 9 A+ security headers are present on the cloned response
	const headers = response.headers;

	// Content-Security-Policy (allow Cloudflare Web Analytics)
	if (!headers.has("Content-Security-Policy")) {
		headers.set(
			"Content-Security-Policy",
			"default-src 'self'; script-src 'self' https://static.cloudflareinsights.com; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self' https://cloudflareinsights.com; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
		);
	}

	// Strict-Transport-Security
	if (!headers.has("Strict-Transport-Security")) {
		headers.set(
			"Strict-Transport-Security",
			"max-age=31536000; includeSubDomains; preload",
		);
	}

	// X-Frame-Options
	if (!headers.has("X-Frame-Options")) {
		headers.set("X-Frame-Options", "DENY");
	}

	// X-Content-Type-Options
	if (!headers.has("X-Content-Type-Options")) {
		headers.set("X-Content-Type-Options", "nosniff");
	}

	// Referrer-Policy
	if (!headers.has("Referrer-Policy")) {
		headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
	}

	// Permissions-Policy
	if (!headers.has("Permissions-Policy")) {
		headers.set(
			"Permissions-Policy",
			"camera=(), microphone=(), geolocation=(), payment=()",
		);
	}

	// Cross-Origin-Opener-Policy
	if (!headers.has("Cross-Origin-Opener-Policy")) {
		headers.set("Cross-Origin-Opener-Policy", "same-origin");
	}

	// Cross-Origin-Resource-Policy
	if (!headers.has("Cross-Origin-Resource-Policy")) {
		headers.set("Cross-Origin-Resource-Policy", "same-origin");
	}

	// Cross-Origin-Embedder-Policy: credentialless (allows Cloudflare Web Analytics)
	if (!headers.has("Cross-Origin-Embedder-Policy")) {
		headers.set("Cross-Origin-Embedder-Policy", "credentialless");
	}

	return response;
});

export default app;

export { analyzeCsp } from "./cspAnalyzer";
// ============================================================================
// Export factory for testing with mock fetch
// ============================================================================
export { fetchTargetSafely } from "./fetcher";
export { parseHtmlHead } from "./metaParser";
export { checkRateLimit, clearRateLimitStore } from "./rateLimit";
export { analyzeAndScore } from "./scorer";
export { normalizeTargetUrl, validateUrlForSsrf } from "./ssrf";
export type { ScanErrorCode, ScanReport, ScanRequest } from "./types";
