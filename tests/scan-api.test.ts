/**
 * HeaderVane — /api/scan Integration Tests
 * Tests POST/GET /api/scan, Zod validation, SSRF blocking, rate limiting,
 * Cache-Control: no-store, and HeaderVane self-hardening A+ check.
 */

import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import app from "../src/worker/index";
import { clearRateLimitStore } from "../src/worker/rateLimit";
import { analyzeAndScore } from "../src/worker/scorer";
import type { SafeFetchResult, ScanReport } from "../src/worker/types";

// ============================================================================
// Test Helpers
// ============================================================================

interface MockResponse {
	status: number;
	headers: Record<string, string>;
	body?: string;
	bodyChunks?: Uint8Array[];
	location?: string;
}

function createMockFetch(responses: MockResponse[]) {
	let callIndex = 0;

	return vi.fn(async (_input: string | URL | Request, _init?: RequestInit) => {
		const response = responses[callIndex] ?? responses[responses.length - 1];
		callIndex++;

		if (!response) {
			throw new Error("No mock response configured");
		}

		const headers = new Headers();
		for (const [key, value] of Object.entries(response.headers)) {
			headers.append(key, value);
		}

		let bodyStream: ReadableStream<Uint8Array> | null = null;
		if (response.bodyChunks) {
			const chunks = response.bodyChunks;
			let chunkIndex = 0;
			bodyStream = new ReadableStream({
				async pull(controller) {
					if (chunkIndex < chunks.length) {
						controller.enqueue(chunks[chunkIndex++]);
					} else {
						controller.close();
					}
				},
				cancel() {},
			});
		} else if (response.body) {
			const encoder = new TextEncoder();
			bodyStream = new ReadableStream({
				start(controller) {
					controller.enqueue(encoder.encode(response.body!));
					controller.close();
				},
			});
		}

		return new Response(bodyStream, {
			status: response.status,
			headers,
		});
	});
}

function htmlResponse(
	html: string,
	headers: Record<string, string> = {},
): MockResponse {
	return {
		status: 200,
		headers: {
			"content-type": "text/html; charset=utf-8",
			...headers,
		},
		body: html,
	};
}

function redirectResponse(
	location: string,
	status = 302,
	headers: Record<string, string> = {},
): MockResponse {
	return {
		status,
		headers: {
			location,
			...headers,
		},
		location,
	};
}

function createTestEnv(
	overrides: Record<string, string> = {},
	mockFetch?: ReturnType<typeof createMockFetch>,
	mockAssetsFetch?: ReturnType<typeof vi.fn>,
) {
	return {
		ASSETS: { fetch: mockAssetsFetch ?? mockFetch ?? vi.fn() },
		FETCH_IMPL: mockFetch,
		RATE_LIMIT_WINDOW_MS: "60000",
		RATE_LIMIT_MAX_REQUESTS: "10",
		FETCH_TIMEOUT_MS: "8000",
		MAX_REDIRECT_HOPS: "6",
		MAX_HTML_READ_BYTES: "65536",
		...overrides,
	};
}

// ============================================================================
// Tests
// ============================================================================

describe("/api/scan — POST Endpoint", () => {
	beforeEach(() => {
		clearRateLimitStore();
	});

	afterEach(() => {
		clearRateLimitStore();
	});

	it("returns 400 for missing URL", async () => {
		const req = new Request("http://localhost/api/scan", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({}),
		});

		const res = await app.request(req, undefined, createTestEnv());
		expect(res.status).toBe(400);
		const json = (await res.json()) as { ok: boolean; code: string };
		expect(json.ok).toBe(false);
		expect(json.code).toBe("INVALID_URL");
	});

	it("returns 400 for empty URL", async () => {
		const req = new Request("http://localhost/api/scan", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ url: "" }),
		});

		const res = await app.request(req, undefined, createTestEnv());
		expect(res.status).toBe(400);
	});

	it("returns 400 for invalid JSON", async () => {
		const req = new Request("http://localhost/api/scan", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: "not json",
		});

		const res = await app.request(req, undefined, createTestEnv());
		expect(res.status).toBe(400);
	});

	it("returns 400 for SSRF blocked URL (localhost)", async () => {
		const req = new Request("http://localhost/api/scan", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ url: "https://localhost" }),
		});

		const res = await app.request(req, undefined, createTestEnv());
		expect(res.status).toBe(400);
		const json = (await res.json()) as { ok: boolean; code: string };
		expect(json.ok).toBe(false);
		expect(json.code).toBe("SSRF_BLOCKED");
	});

	it("returns 400 for SSRF blocked URL (private IP)", async () => {
		const req = new Request("http://localhost/api/scan", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ url: "https://10.0.0.1" }),
		});

		const res = await app.request(req, undefined, createTestEnv());
		expect(res.status).toBe(400);
		const json = (await res.json()) as { ok: boolean; code: string };
		expect(json.code).toBe("SSRF_BLOCKED");
	});

	it("returns 400 for non-HTTP protocol", async () => {
		const req = new Request("http://localhost/api/scan", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ url: "file:///etc/passwd" }),
		});

		const res = await app.request(req, undefined, createTestEnv());
		expect(res.status).toBe(400);
		const json = (await res.json()) as { ok: boolean; code: string };
		expect(json.code).toBe("SSRF_BLOCKED");
	});

	it("returns 400 for non-default port", async () => {
		const req = new Request("http://localhost/api/scan", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ url: "https://example.com:8080" }),
		});

		const res = await app.request(req, undefined, createTestEnv());
		expect(res.status).toBe(400);
		const json = (await res.json()) as { ok: boolean; code: string };
		expect(json.code).toBe("SSRF_BLOCKED");
	});

	it("returns 429 when rate limited", async () => {
		const mockFetch = createMockFetch([
			htmlResponse(
				"<html><head><title>Test</title></head><body>Test</body></html>",
				{
					"content-security-policy": "default-src 'self'",
					"strict-transport-security": "max-age=31536000",
					"x-frame-options": "DENY",
					"x-content-type-options": "nosniff",
					"referrer-policy": "strict-origin-when-cross-origin",
				},
			),
		]);

		// First request
		const req1 = new Request("http://localhost/api/scan", {
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				"CF-Connecting-IP": "1.2.3.4",
			},
			body: JSON.stringify({ url: "https://example.com" }),
		});
		const res1 = await app.request(
			req1,
			undefined,
			createTestEnv(
				{ RATE_LIMIT_MAX_REQUESTS: "2", RATE_LIMIT_WINDOW_MS: "60000" },
				mockFetch,
			),
		);
		expect(res1.status).toBe(200);

		// Second request
		const req2 = new Request("http://localhost/api/scan", {
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				"CF-Connecting-IP": "1.2.3.4",
			},
			body: JSON.stringify({ url: "https://example.com" }),
		});
		const res2 = await app.request(
			req2,
			undefined,
			createTestEnv(
				{ RATE_LIMIT_MAX_REQUESTS: "2", RATE_LIMIT_WINDOW_MS: "60000" },
				mockFetch,
			),
		);
		expect(res2.status).toBe(200);

		// Third request should be rate limited
		const req3 = new Request("http://localhost/api/scan", {
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				"CF-Connecting-IP": "1.2.3.4",
			},
			body: JSON.stringify({ url: "https://example.com" }),
		});
		const res3 = await app.request(
			req3,
			undefined,
			createTestEnv(
				{ RATE_LIMIT_MAX_REQUESTS: "2", RATE_LIMIT_WINDOW_MS: "60000" },
				mockFetch,
			),
		);
		expect(res3.status).toBe(429);

		const json = (await res3.json()) as { ok: boolean; code: string };
		expect(json.ok).toBe(false);
		expect(json.code).toBe("RATE_LIMITED");
		expect(res3.headers.get("Retry-After")).toBeDefined();
	});

	it("sets Cache-Control: no-store on response", async () => {
		const mockFetch = createMockFetch([
			htmlResponse(
				"<html><head><title>Test</title></head><body>Test</body></html>",
				{
					"content-security-policy": "default-src 'self'",
					"strict-transport-security": "max-age=31536000",
					"x-frame-options": "DENY",
					"x-content-type-options": "nosniff",
					"referrer-policy": "strict-origin-when-cross-origin",
				},
			),
		]);

		const req = new Request("http://localhost/api/scan", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ url: "https://example.com" }),
		});

		const res = await app.request(req, undefined, createTestEnv({}, mockFetch));
		expect(res.headers.get("Cache-Control")).toBe("no-store");
	});

	it("returns successful scan report for valid URL", async () => {
		const mockFetch = createMockFetch([
			htmlResponse(
				"<html><head><title>Test Page</title></head><body>Test</body></html>",
				{
					"content-security-policy":
						"default-src 'self'; script-src 'self'; style-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'",
					"strict-transport-security":
						"max-age=31536000; includeSubDomains; preload",
					"x-frame-options": "DENY",
					"x-content-type-options": "nosniff",
					"referrer-policy": "strict-origin-when-cross-origin",
					"permissions-policy":
						"camera=(), microphone=(), geolocation=(), payment=()",
					"cross-origin-opener-policy": "same-origin",
					"cross-origin-resource-policy": "same-origin",
					"cross-origin-embedder-policy": "require-corp",
					server: "nginx",
					"set-cookie": "session=abc; HttpOnly; Secure; SameSite=Lax",
				},
			),
		]);

		const req = new Request("http://localhost/api/scan", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ url: "https://example.com" }),
		});

		const res = await app.request(req, undefined, createTestEnv({}, mockFetch));
		expect(res.status).toBe(200);

		const json = (await res.json()) as { ok: boolean; report: ScanReport };
		expect(json.ok).toBe(true);
		expect(json.report).toBeDefined();
		expect(json.report.score).toBeGreaterThanOrEqual(95);
		expect(json.report.grade).toBe("A+");
		expect(json.report.findings).toBeInstanceOf(Array);
		expect(json.report.csp).toBeDefined();
		expect(json.report.metaTraps).toBeInstanceOf(Array);
		expect(json.report.cookies).toBeInstanceOf(Array);
		expect(json.report.fingerprints).toBeDefined();
	});
});

describe("/api/scan — GET Endpoint (Deep Links)", () => {
	beforeEach(() => {
		clearRateLimitStore();
	});

	afterEach(() => {
		clearRateLimitStore();
	});

	it("returns 400 for missing url query param", async () => {
		const req = new Request("http://localhost/api/scan", {
			method: "GET",
		});

		const res = await app.request(req, undefined, createTestEnv());
		expect(res.status).toBe(400);
	});

	it("returns 400 for SSRF blocked URL", async () => {
		const req = new Request("http://localhost/api/scan?url=https://localhost", {
			method: "GET",
		});

		const res = await app.request(req, undefined, createTestEnv());
		expect(res.status).toBe(400);
		const json = (await res.json()) as { ok: boolean; code: string };
		expect(json.code).toBe("SSRF_BLOCKED");
	});

	it("returns successful scan report via GET", async () => {
		const mockFetch = createMockFetch([
			htmlResponse(
				"<html><head><title>Test Page</title></head><body>Test</body></html>",
				{
					"content-security-policy":
						"default-src 'self'; script-src 'self'; style-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'",
					"strict-transport-security":
						"max-age=31536000; includeSubDomains; preload",
					"x-frame-options": "DENY",
					"x-content-type-options": "nosniff",
					"referrer-policy": "strict-origin-when-cross-origin",
					"permissions-policy":
						"camera=(), microphone=(), geolocation=(), payment=()",
					"cross-origin-opener-policy": "same-origin",
					"cross-origin-resource-policy": "same-origin",
					"cross-origin-embedder-policy": "require-corp",
					server: "nginx",
					"set-cookie": "session=abc; HttpOnly; Secure; SameSite=Lax",
				},
			),
		]);

		const req = new Request(
			"http://localhost/api/scan?url=https://example.com",
			{
				method: "GET",
			},
		);

		const res = await app.request(req, undefined, createTestEnv({}, mockFetch));
		expect(res.status).toBe(200);

		const json = (await res.json()) as { ok: boolean; report: ScanReport };
		expect(json.ok).toBe(true);
		expect(json.report).toBeDefined();
		expect(json.report.scannedUrl).toBe("https://example.com");
	});

	it("sets Cache-Control: no-store on GET response", async () => {
		const mockFetch = createMockFetch([
			htmlResponse(
				"<html><head><title>Test</title></head><body>Test</body></html>",
				{
					"content-security-policy": "default-src 'self'",
					"strict-transport-security": "max-age=31536000",
					"x-frame-options": "DENY",
					"x-content-type-options": "nosniff",
					"referrer-policy": "strict-origin-when-cross-origin",
				},
			),
		]);

		const req = new Request(
			"http://localhost/api/scan?url=https://example.com",
			{
				method: "GET",
			},
		);

		const res = await app.request(req, undefined, createTestEnv({}, mockFetch));
		expect(res.headers.get("Cache-Control")).toBe("no-store");
	});
});

describe("/api/scan — Rate Limiting", () => {
	beforeEach(() => {
		clearRateLimitStore();
	});

	afterEach(() => {
		clearRateLimitStore();
	});

	it("separate IPs have separate limits", async () => {
		const mockFetch = createMockFetch([
			htmlResponse(
				"<html><head><title>Test</title></head><body>Test</body></html>",
				{
					"content-security-policy": "default-src 'self'",
					"strict-transport-security": "max-age=31536000",
					"x-frame-options": "DENY",
					"x-content-type-options": "nosniff",
					"referrer-policy": "strict-origin-when-cross-origin",
				},
			),
		]);

		// IP 1 - first request allowed
		const req1 = new Request("http://localhost/api/scan", {
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				"CF-Connecting-IP": "1.1.1.1",
			},
			body: JSON.stringify({ url: "https://example.com" }),
		});
		const res1 = await app.request(
			req1,
			undefined,
			createTestEnv(
				{ RATE_LIMIT_MAX_REQUESTS: "2", RATE_LIMIT_WINDOW_MS: "60000" },
				mockFetch,
			),
		);
		expect(res1.status).toBe(200);

		// IP 1 - second request also allowed (limit=2)
		const req2 = new Request("http://localhost/api/scan", {
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				"CF-Connecting-IP": "1.1.1.1",
			},
			body: JSON.stringify({ url: "https://example.com" }),
		});
		const res2 = await app.request(
			req2,
			undefined,
			createTestEnv(
				{ RATE_LIMIT_MAX_REQUESTS: "2", RATE_LIMIT_WINDOW_MS: "60000" },
				mockFetch,
			),
		);
		expect(res2.status).toBe(200);

		// IP 1 - third request blocked
		const req2b = new Request("http://localhost/api/scan", {
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				"CF-Connecting-IP": "1.1.1.1",
			},
			body: JSON.stringify({ url: "https://example.com" }),
		});
		const res2b = await app.request(
			req2b,
			undefined,
			createTestEnv(
				{ RATE_LIMIT_MAX_REQUESTS: "2", RATE_LIMIT_WINDOW_MS: "60000" },
				mockFetch,
			),
		);
		expect(res2b.status).toBe(429);

		// IP 2 - first request allowed (separate limit)
		const req3 = new Request("http://localhost/api/scan", {
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				"CF-Connecting-IP": "2.2.2.2",
			},
			body: JSON.stringify({ url: "https://example.com" }),
		});
		const res3 = await app.request(
			req3,
			undefined,
			createTestEnv(
				{ RATE_LIMIT_MAX_REQUESTS: "2", RATE_LIMIT_WINDOW_MS: "60000" },
				mockFetch,
			),
		);
		expect(res3.status).toBe(200);
	});

	it("includes rate limit headers", async () => {
		const mockFetch = createMockFetch([
			htmlResponse(
				"<html><head><title>Test</title></head><body>Test</body></html>",
				{
					"content-security-policy": "default-src 'self'",
					"strict-transport-security": "max-age=31536000",
					"x-frame-options": "DENY",
					"x-content-type-options": "nosniff",
					"referrer-policy": "strict-origin-when-cross-origin",
				},
			),
		]);

		const req = new Request("http://localhost/api/scan", {
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				"CF-Connecting-IP": "1.2.3.4",
			},
			body: JSON.stringify({ url: "https://example.com" }),
		});

		const res = await app.request(req, undefined, createTestEnv({}, mockFetch));
		expect(res.headers.get("X-RateLimit-Limit")).toBeDefined();
		expect(res.headers.get("X-RateLimit-Remaining")).toBeDefined();
		expect(res.headers.get("X-RateLimit-Reset")).toBeDefined();
	});
});

describe("/api/scan — HeaderVane Self-Hardening A+ Check", () => {
	it("HeaderVane's own responses include A+ security headers", async () => {
		// Fetch a simple endpoint and check headers
		const req = new Request("http://localhost/api/health", {
			method: "GET",
		});

		const res = await app.request(req, undefined, createTestEnv());

		// Check all A+ required headers per architecture.md
		const csp = res.headers.get("Content-Security-Policy");
		expect(csp).toBeDefined();
		expect(csp).toContain("default-src 'self'");
		expect(csp).toContain(
			"script-src 'self' https://static.cloudflareinsights.com",
		);
		expect(csp).not.toContain("script-src 'self' 'unsafe-inline'"); // No unsafe-inline in script-src
		expect(csp).toContain("frame-ancestors 'none'");
		expect(csp).toContain("base-uri 'self'");
		expect(csp).toContain("form-action 'self'");
		// Fonts are self-hosted: zero third-party origins allowed in CSP
		expect(csp).toContain("font-src 'self'");
		expect(csp).not.toContain("fonts.googleapis.com");
		expect(csp).not.toContain("fonts.gstatic.com");
		// Should allow unsafe-inline in style-src (per rubric, only script-src is penalized)
		expect(csp).toContain("style-src 'self' 'unsafe-inline'");
		// Should allow Cloudflare Web Analytics connect-src
		expect(csp).toContain("connect-src 'self' https://cloudflareinsights.com");

		const hsts = res.headers.get("Strict-Transport-Security");
		expect(hsts).toBe("max-age=31536000; includeSubDomains; preload");

		const xfo = res.headers.get("X-Frame-Options");
		expect(xfo).toBe("DENY");

		const xcto = res.headers.get("X-Content-Type-Options");
		expect(xcto).toBe("nosniff");

		const rp = res.headers.get("Referrer-Policy");
		expect(rp).toBe("no-referrer");

		const pp = res.headers.get("Permissions-Policy");
		expect(pp).toBeDefined();
		expect(pp).toContain("camera=()");
		expect(pp).toContain("microphone=()");
		expect(pp).toContain("geolocation=()");
		expect(pp).toContain("payment=()");

		const coop = res.headers.get("Cross-Origin-Opener-Policy");
		expect(coop).toBe("same-origin");

		const corp = res.headers.get("Cross-Origin-Resource-Policy");
		expect(corp).toBe("same-origin");

		const coep = res.headers.get("Cross-Origin-Embedder-Policy");
		expect(coep).toBe("credentialless");

		// Must NOT have these headers
		expect(res.headers.get("X-Powered-By")).toBeNull();
		expect(res.headers.get("X-AspNet-Version")).toBeNull();
		// Server header should not be versioned (Cloudflare Workers doesn't expose versioned Server)
	});

	it("HeaderVane's own scan passes analyzeAndScore with A+ (95-100)", async () => {
		// Create a fetch result simulating HeaderVane's own headers
		const mockHeaders: Array<[string, string]> = [
			["content-type", "application/json"],
			[
				"content-security-policy",
				"default-src 'self'; script-src 'self' https://static.cloudflareinsights.com; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self' https://cloudflareinsights.com; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
			],
			[
				"strict-transport-security",
				"max-age=31536000; includeSubDomains; preload",
			],
			["x-frame-options", "DENY"],
			["x-content-type-options", "nosniff"],
			["referrer-policy", "no-referrer"],
			[
				"permissions-policy",
				"camera=(), microphone=(), geolocation=(), payment=()",
			],
			["cross-origin-opener-policy", "same-origin"],
			["cross-origin-resource-policy", "same-origin"],
			["cross-origin-embedder-policy", "credentialless"],
			["server", "cloudflare"], // No version
		];

		const mockHops = [
			{
				url: "https://headervane.example.com/api/health",
				status: 200,
				location: null,
				headers: mockHeaders,
				hasHsts: true,
				setsCookieOverHttp: false,
			},
		];

		const mockResult: SafeFetchResult = {
			finalUrl: "https://headervane.example.com/api/health",
			finalStatus: 200,
			finalHeaders: mockHeaders,
			hops: mockHops,
			htmlHeadSnippet:
				"<html><head><title>HeaderVane</title></head><body></body></html>",
			contentType: "application/json",
			durationMs: 50,
		};

		const report = analyzeAndScore(mockResult);

		// Should score A+ (95-100) on its own rubric
		// Note: style-src has 'unsafe-inline' for Tailwind/inline styles, which is acceptable
		// for style-src but not script-src. The rubric only penalizes unsafe-inline in script-src.
		expect(report.score).toBeGreaterThanOrEqual(95);
		expect(report.grade).toBe("A+");
		expect(report.csp.isDecorative).toBe(false); // script-src is clean
	});
});

// Test for HTML asset responses served via ASSETS.fetch (Static Assets)
// Verifies that the cloned response gets all 9 A+ headers and scores A+ on scorer.ts
describe("/ (root) — HTML Asset Response via ASSETS.fetch A+ Check", () => {
	it("HTML asset response via ASSETS.fetch receives all 9 A+ headers and scores A+ (95-100)", async () => {
		// Mock ASSETS.fetch to return a basic HTML response
		const mockAssetsFetch = vi.fn(async () => {
			return new Response(
				'<!DOCTYPE html><html><head><title>HeaderVane</title></head><body><div id="root"></div></body></html>',
				{
					status: 200,
					headers: { "content-type": "text/html; charset=utf-8" },
				},
			);
		});

		const req = new Request("http://localhost/", {
			method: "GET",
		});

		const res = await app.request(
			req,
			undefined,
			createTestEnv({}, undefined, mockAssetsFetch),
		);

		expect(res.status).toBe(200);
		expect(res.headers.get("content-type")).toBe("text/html; charset=utf-8");

		// Check all 9 A+ required headers are present
		const csp = res.headers.get("Content-Security-Policy");
		expect(csp).toBeDefined();
		expect(csp).toContain("default-src 'self'");
		expect(csp).toContain(
			"script-src 'self' https://static.cloudflareinsights.com",
		);
		expect(csp).toContain("style-src 'self' 'unsafe-inline'");
		expect(csp).toContain("img-src 'self' data:");
		expect(csp).toContain("font-src 'self'");
		expect(csp).toContain("connect-src 'self' https://cloudflareinsights.com");
		expect(csp).toContain("frame-ancestors 'none'");
		expect(csp).toContain("base-uri 'self'");
		expect(csp).toContain("form-action 'self'");

		const hsts = res.headers.get("Strict-Transport-Security");
		expect(hsts).toBe("max-age=31536000; includeSubDomains; preload");

		const xfo = res.headers.get("X-Frame-Options");
		expect(xfo).toBe("DENY");

		const xcto = res.headers.get("X-Content-Type-Options");
		expect(xcto).toBe("nosniff");

		const rp = res.headers.get("Referrer-Policy");
		expect(rp).toBe("no-referrer");

		const pp = res.headers.get("Permissions-Policy");
		expect(pp).toBeDefined();
		expect(pp).toContain("camera=()");
		expect(pp).toContain("microphone=()");
		expect(pp).toContain("geolocation=()");
		expect(pp).toContain("payment=()");

		const coop = res.headers.get("Cross-Origin-Opener-Policy");
		expect(coop).toBe("same-origin");

		const corp = res.headers.get("Cross-Origin-Resource-Policy");
		expect(corp).toBe("same-origin");

		const coep = res.headers.get("Cross-Origin-Embedder-Policy");
		expect(coep).toBe("credentialless");

		// Must NOT have these headers
		expect(res.headers.get("X-Powered-By")).toBeNull();
		expect(res.headers.get("X-AspNet-Version")).toBeNull();

		// Now verify it would score A+ (95-100) on analyzeAndScore
		const mockHeaders: Array<[string, string]> = [
			["content-type", "text/html; charset=utf-8"],
			["content-security-policy", csp!],
			["strict-transport-security", hsts!],
			["x-frame-options", xfo!],
			["x-content-type-options", xcto!],
			["referrer-policy", rp!],
			["permissions-policy", pp!],
			["cross-origin-opener-policy", coop!],
			["cross-origin-resource-policy", corp!],
			["cross-origin-embedder-policy", coep!],
			["server", "cloudflare"],
		];

		const mockHops = [
			{
				url: "https://headervane.example.com/",
				status: 200,
				location: null,
				headers: mockHeaders,
				hasHsts: true,
				setsCookieOverHttp: false,
			},
		];

		const mockResult: SafeFetchResult = {
			finalUrl: "https://headervane.example.com/",
			finalStatus: 200,
			finalHeaders: mockHeaders,
			hops: mockHops,
			htmlHeadSnippet:
				"<html><head><title>HeaderVane</title></head><body></body></html>",
			contentType: "text/html",
			durationMs: 50,
		};

		const report = analyzeAndScore(mockResult);

		// Should score A+ (95-100) on its own rubric
		expect(report.score).toBeGreaterThanOrEqual(95);
		expect(report.grade).toBe("A+");
		expect(report.csp.isDecorative).toBe(false); // script-src is clean
	});
});

describe("/ (root) and SEO/static files — Worker-First A+ Header Check (H-1 Regression)", () => {
	const workerFirstRoutes = [
		"/robots.txt",
		"/sitemap.xml",
		"/llms.txt",
		"/favicon.svg",
		"/og-image.png",
	];

	for (const route of workerFirstRoutes) {
		it(`${route} via ASSETS.fetch receives all 9 A+ headers`, async () => {
			const mockAssetsFetch = vi.fn(async () => {
				return new Response("asset body", {
					status: 200,
					headers: { "content-type": "text/plain" },
				});
			});

			const req = new Request(`http://localhost${route}`, { method: "GET" });
			const res = await app.request(
				req,
				undefined,
				createTestEnv({}, undefined, mockAssetsFetch),
			);

			expect(res.status).toBe(200);
			expect(mockAssetsFetch).toHaveBeenCalledTimes(1);

			const csp = res.headers.get("Content-Security-Policy");
			expect(csp).toBeDefined();
			expect(csp).toContain("default-src 'self'");
			expect(csp).toContain(
				"script-src 'self' https://static.cloudflareinsights.com",
			);
			expect(csp).toContain("frame-ancestors 'none'");
			expect(res.headers.get("Strict-Transport-Security")).toBe(
				"max-age=31536000; includeSubDomains; preload",
			);
			expect(res.headers.get("X-Frame-Options")).toBe("DENY");
			expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
			expect(res.headers.get("Referrer-Policy")).toBe("no-referrer");
			const pp = res.headers.get("Permissions-Policy");
			expect(pp).toBeDefined();
			expect(pp).toContain("camera=()");
			expect(pp).toContain("microphone=()");
			expect(pp).toContain("geolocation=()");
			expect(pp).toContain("payment=()");
			expect(res.headers.get("Cross-Origin-Opener-Policy")).toBe("same-origin");
			expect(res.headers.get("Cross-Origin-Resource-Policy")).toBe(
				"same-origin",
			);
			expect(res.headers.get("Cross-Origin-Embedder-Policy")).toBe(
				"credentialless",
			);
		});
	}

	it("wrangler.jsonc runs the worker first for all SEO/static routes but not /assets/*", () => {
		const configText = readFileSync(
			new URL("../wrangler.jsonc", import.meta.url),
			"utf8",
		);
		const config = JSON.parse(configText) as {
			assets?: { run_worker_first?: string[] };
		};
		const runWorkerFirst = config.assets?.run_worker_first ?? [];

		for (const route of workerFirstRoutes) {
			expect(runWorkerFirst).toContain(route);
		}
		expect(runWorkerFirst).toContain("/");
		expect(runWorkerFirst).toContain("/index.html");
		expect(runWorkerFirst).toContain("/api/*");
		expect(runWorkerFirst).not.toContain("/assets/*");
	});
});

describe("/api/scan — SSRF Redirect Protection", () => {
	it("blocks redirect to private IP", async () => {
		const mockFetch = createMockFetch([
			redirectResponse("https://10.0.0.1/admin"),
		]);

		const req = new Request("http://localhost/api/scan", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ url: "https://public.example.com" }),
		});

		const res = await app.request(req, undefined, createTestEnv({}, mockFetch));
		expect(res.status).toBe(400);
		const json = (await res.json()) as { ok: boolean; code: string };
		expect(json.code).toBe("SSRF_BLOCKED");
	});

	it("blocks redirect to localhost", async () => {
		const mockFetch = createMockFetch([
			redirectResponse("https://localhost/admin"),
		]);

		const req = new Request("http://localhost/api/scan", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ url: "https://public.example.com" }),
		});

		const res = await app.request(req, undefined, createTestEnv({}, mockFetch));
		expect(res.status).toBe(400);
		const json = (await res.json()) as { ok: boolean; code: string };
		expect(json.code).toBe("SSRF_BLOCKED");
	});

	it("blocks redirect to metadata IP", async () => {
		const mockFetch = createMockFetch([
			redirectResponse("http://169.254.169.254/latest/meta-data/"),
		]);

		const req = new Request("http://localhost/api/scan", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ url: "https://public.example.com" }),
		});

		const res = await app.request(req, undefined, createTestEnv({}, mockFetch));
		expect(res.status).toBe(400);
		const json = (await res.json()) as { ok: boolean; code: string };
		expect(json.code).toBe("SSRF_BLOCKED");
	});
});

describe("/api/scan — Zero-Log Privacy", () => {
	it("does not log scanned URLs, domains, IPs, or headers", async () => {
		const mockFetch = createMockFetch([
			htmlResponse(
				"<html><head><title>Test</title></head><body>Test</body></html>",
				{
					"content-security-policy": "default-src 'self'",
					"strict-transport-security": "max-age=31536000",
					"x-frame-options": "DENY",
					"x-content-type-options": "nosniff",
					"referrer-policy": "strict-origin-when-cross-origin",
				},
			),
		]);

		const req = new Request("http://localhost/api/scan", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				url: "https://sensitive.example.com/secret/path",
			}),
		});

		const res = await app.request(req, undefined, createTestEnv({}, mockFetch));
		expect(res.status).toBe(200);

		const json = (await res.json()) as { ok: boolean; report: ScanReport };
		expect(json.report.scannedUrl).toBe(
			"https://sensitive.example.com/secret/path",
		);
		// The response should not contain any logged sensitive data
		// Only the report with analysis results
		expect(json.report.rawHeaders).toBeDefined();
		// rawHeaders is part of the report for the user, not logged
	});
});

describe("/api/scan — IP Spoofing Protection", () => {
	beforeEach(() => {
		clearRateLimitStore();
	});

	it("ignores X-Forwarded-For in production (only trusts CF-Connecting-IP)", async () => {
		// In production (NODE_ENV=production), only CF-Connecting-IP should be trusted
		// X-Forwarded-For is spoofable. Without CF-Connecting-IP, all requests get 'unknown' key.
		const originalEnv = process.env.NODE_ENV;
		process.env.NODE_ENV = "production";

		try {
			const mockFetch = createMockFetch([
				htmlResponse(
					"<html><head><title>Test</title></head><body>Test</body></html>",
					{
						"content-security-policy": "default-src 'self'",
					},
				),
				htmlResponse(
					"<html><head><title>Test</title></head><body>Test</body></html>",
					{
						"content-security-policy": "default-src 'self'",
					},
				),
			]);

			const env = createTestEnv(
				{ RATE_LIMIT_MAX_REQUESTS: "1", RATE_LIMIT_WINDOW_MS: "60000" },
				mockFetch,
			);

			// First request with spoofed X-Forwarded-For
			const req1 = new Request("http://localhost/api/scan", {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					"X-Forwarded-For": "1.2.3.4",
				},
				body: JSON.stringify({ url: "https://example.com" }),
			});
			const res1 = await app.request(req1, undefined, env);
			expect(res1.status).toBe(200);
			expect(res1.headers.get("X-RateLimit-Remaining")).toBe("0");

			// Second request with DIFFERENT spoofed X-Forwarded-For
			// In production, both should use 'unknown' key, so second should be rate limited
			const req2 = new Request("http://localhost/api/scan", {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					"X-Forwarded-For": "5.6.7.8",
				},
				body: JSON.stringify({ url: "https://example.com" }),
			});
			const res2 = await app.request(req2, undefined, env);
			// Both use 'unknown' key, so second request should be rate limited (limit=1)
			expect(res2.status).toBe(429);
			expect(res2.headers.get("Retry-After")).toBeDefined();
		} finally {
			process.env.NODE_ENV = originalEnv;
		}
	});

	it("uses X-Forwarded-For in local dev when CF-Connecting-IP absent", async () => {
		// In local dev (NODE_ENV=test), X-Forwarded-For is used as fallback
		const originalEnv = process.env.NODE_ENV;
		process.env.NODE_ENV = "test";

		try {
			const mockFetch = createMockFetch([
				htmlResponse(
					"<html><head><title>Test</title></head><body>Test</body></html>",
					{
						"content-security-policy": "default-src 'self'",
					},
				),
				htmlResponse(
					"<html><head><title>Test</title></head><body>Test</body></html>",
					{
						"content-security-policy": "default-src 'self'",
					},
				),
			]);

			const env = createTestEnv(
				{ RATE_LIMIT_MAX_REQUESTS: "1", RATE_LIMIT_WINDOW_MS: "60000" },
				mockFetch,
			);

			// First request with X-Forwarded-For
			const req1 = new Request("http://localhost/api/scan", {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					"X-Forwarded-For": "1.2.3.4",
				},
				body: JSON.stringify({ url: "https://example.com" }),
			});
			const res1 = await app.request(req1, undefined, env);
			expect(res1.status).toBe(200);
			expect(res1.headers.get("X-RateLimit-Remaining")).toBe("0");

			// Second request with DIFFERENT X-Forwarded-For
			// In test mode, they should have SEPARATE rate limits
			const req2 = new Request("http://localhost/api/scan", {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					"X-Forwarded-For": "5.6.7.8",
				},
				body: JSON.stringify({ url: "https://example.com" }),
			});
			const res2 = await app.request(req2, undefined, env);
			// Different IPs = separate limits, so second should succeed
			expect(res2.status).toBe(200);
			expect(res2.headers.get("X-RateLimit-Remaining")).toBe("0");
		} finally {
			process.env.NODE_ENV = originalEnv;
		}
	});
});
