/**
 * HeaderVane — Multi-Route Scanner Tests
 * Tests the pure utilities for multi-route scanning and drift analysis.
 */

import { describe, expect, it } from "vitest";
import {
	analyzeMultiRoute,
	buildHeaderConsistencyMatrix,
	buildMultiRouteAiPrompt,
	buildMultiRouteMarkdown,
	CORE_SECURITY_HEADERS_MULTI,
	DEFAULT_ROUTES,
	detectRouteDriftAlerts,
	generateMultiRouteFilename,
	normalizeRoutePath,
	QUICK_ADD_ROUTES,
	type RouteScanOutcome,
	validateRoutePaths,
} from "../src/client/utils/multiRoute";
import type { ScanReport } from "../src/worker/types";

// ============================================================================
// Test Helpers
// ============================================================================

function createMockReport(overrides: Partial<ScanReport> = {}): ScanReport {
	const baseReport: ScanReport = {
		scannedUrl: "https://prod.example.com",
		finalUrl: "https://prod.example.com",
		scannedAt: new Date("2026-12-14T10:30:00Z").toISOString(),
		durationMs: 150,
		grade: "B",
		score: 72,
		criticalScore: 58,
		hardeningScore: 10,
		penalties: 5,
		waf: { detected: false, provider: null, reason: null, status: null },
		safeNextStep: "Add missing HSTS header with max-age=300 (Stage 1).",
		findings: [
			{
				id: "hsts",
				title: "HSTS (Strict-Transport-Security)",
				category: "critical",
				severity: "critical",
				points: 0,
				maxPoints: 15,
				summary: "Missing HSTS header",
				observed: null,
			},
			{
				id: "csp",
				title: "Content-Security-Policy Quality",
				category: "critical",
				severity: "warn",
				points: 8,
				maxPoints: 25,
				summary: "Decorative CSP: script-src allows unsafe-inline",
				observed: "script-src 'self' 'unsafe-inline'",
			},
			{
				id: "x-frame-options",
				title: "Clickjacking Protection (X-Frame-Options)",
				category: "critical",
				severity: "pass",
				points: 10,
				maxPoints: 10,
				summary: "X-Frame-Options: DENY present",
				observed: "DENY",
			},
			{
				id: "x-content-type-options",
				title: "MIME Sniffing Protection (X-Content-Type-Options)",
				category: "critical",
				severity: "pass",
				points: 10,
				maxPoints: 10,
				summary: "X-Content-Type-Options: nosniff present",
				observed: "nosniff",
			},
			{
				id: "referrer-policy",
				title: "Referrer-Policy",
				category: "critical",
				severity: "pass",
				points: 10,
				maxPoints: 10,
				summary: "Referrer-Policy: strict-origin-when-cross-origin",
				observed: "strict-origin-when-cross-origin",
			},
			{
				id: "cookies",
				title: "Cookie Security Flags",
				category: "critical",
				severity: "warn",
				points: 5,
				maxPoints: 10,
				summary: "1 cookie missing Secure flag",
				observed: "session=abc; HttpOnly; SameSite=Lax",
			},
			{
				id: "permissions-policy",
				title: "Permissions-Policy",
				category: "hardening",
				severity: "critical",
				points: 0,
				maxPoints: 5,
				summary: "Missing Permissions-Policy header",
				observed: null,
			},
			{
				id: "coop",
				title: "Cross-Origin-Opener-Policy",
				category: "hardening",
				severity: "critical",
				points: 0,
				maxPoints: 5,
				summary: "Missing COOP header",
				observed: null,
			},
			{
				id: "corp",
				title: "Cross-Origin-Resource-Policy",
				category: "hardening",
				severity: "critical",
				points: 0,
				maxPoints: 5,
				summary: "Missing CORP header",
				observed: null,
			},
			{
				id: "coep",
				title: "Cross-Origin-Embedder-Policy",
				category: "hardening",
				severity: "critical",
				points: 0,
				maxPoints: 5,
				summary: "Missing COEP header",
				observed: null,
			},
			{
				id: "x-powered-by",
				title: "Clean Server Footprint (X-Powered-By)",
				category: "hardening",
				severity: "pass",
				points: 5,
				maxPoints: 5,
				summary: "No X-Powered-By header",
				observed: null,
			},
		],
		csp: {
			present: true,
			reportOnlyOnly: false,
			isDecorative: true,
			directives: {
				"script-src": ["'self'", "'unsafe-inline'"],
				"style-src": ["'self'"],
			},
			issues: ["script-src allows unsafe-inline (decorative CSP)"],
			score: 8,
			maxScore: 25,
		},
		metaTraps: [
			{
				header: "Content-Security-Policy",
				value: "default-src 'self'",
				reason: "Browsers ignore CSP in <meta> tags — move to HTTP header",
				severity: "critical",
			},
		],
		duplicateHeaders: [{ header: "X-Frame-Options", count: 2 }],
		redirects: [
			{
				url: "https://prod.example.com",
				status: 200,
				location: null,
				headers: [],
				hasHsts: false,
				setsCookieOverHttp: false,
			},
		],
		cookies: [
			{
				name: "session",
				httpOnly: true,
				secure: false,
				sameSite: "lax",
				hasSecurePrefix: false,
				issues: ["Missing Secure flag"],
			},
		],
		fingerprints: {
			infoLeaks: [{ header: "X-Powered-By", value: "Express" }],
			proxyClues: [{ header: "Server", value: "nginx" }],
			cacheControlHint: "Cache-Control: max-age=3600",
			corsWarning: null,
		},
		rawHeaders: [
			["content-type", "text/html"],
			["x-frame-options", "DENY"],
			["x-content-type-options", "nosniff"],
			["referrer-policy", "strict-origin-when-cross-origin"],
			["x-powered-by", "Express"],
			["server", "nginx"],
		],
	};

	return { ...baseReport, ...overrides };
}

function createReportWithHeaders(
	headers: Array<[string, string]>,
	overrides: Partial<ScanReport> = {},
): ScanReport {
	return createMockReport({
		rawHeaders: headers,
		...overrides,
	});
}

function createSuccessfulOutcome(
	path: string,
	report: ScanReport,
): RouteScanOutcome {
	return { ok: true, path, report };
}

function createFailedOutcome(
	path: string,
	code: string,
	message: string,
	retryAfterSeconds?: number,
): RouteScanOutcome {
	const error: { code: string; message: string; retryAfterSeconds?: number } = {
		code,
		message,
	};
	if (retryAfterSeconds !== undefined) {
		error.retryAfterSeconds = retryAfterSeconds;
	}
	return { ok: false, path, error };
}

// ============================================================================
// Tests
// ============================================================================

describe("Multi-Route — normalizeRoutePath", () => {
	it("auto-prepends / when missing", () => {
		expect(normalizeRoutePath("login")).toBe("/login");
		expect(normalizeRoutePath("api/health")).toBe("/api/health");
		expect(normalizeRoutePath("dashboard")).toBe("/dashboard");
	});

	it("keeps leading / intact", () => {
		expect(normalizeRoutePath("/login")).toBe("/login");
		expect(normalizeRoutePath("/api/health")).toBe("/api/health");
	});

	it("trims whitespace", () => {
		expect(normalizeRoutePath("  /login  ")).toBe("/login");
		expect(normalizeRoutePath(" login ")).toBe("/login");
	});

	it("returns empty string for empty input", () => {
		expect(normalizeRoutePath("")).toBe("");
		expect(normalizeRoutePath("   ")).toBe("");
	});
});

describe("Multi-Route — validateRoutePaths", () => {
	const baseUrl = "https://example.com";

	it("accepts valid relative paths", () => {
		const { valid, errors } = validateRoutePaths(baseUrl, [
			"/login",
			"/api/health",
			"/dashboard",
		]);
		expect(valid).toEqual(["/login", "/api/health", "/dashboard"]);
		expect(errors).toHaveLength(0);
	});

	it("auto-prepends / to paths without it", () => {
		const { valid, errors } = validateRoutePaths(baseUrl, [
			"login",
			"api/health",
		]);
		expect(valid).toEqual(["/login", "/api/health"]);
		expect(errors).toHaveLength(0);
	});

	it("deduplicates identical paths", () => {
		const { valid, errors } = validateRoutePaths(baseUrl, [
			"/login",
			"/login",
			"/api/health",
		]);
		expect(valid).toEqual(["/login", "/api/health"]);
		expect(errors).toHaveLength(0);
	});

	it("rejects full URLs in path inputs", () => {
		const { valid, errors } = validateRoutePaths(baseUrl, [
			"https://other.com/login",
			"/api/health",
		]);
		expect(valid).toEqual(["/api/health"]);
		expect(errors).toContain(
			'"https://other.com/login" appears to be a full URL — enter only a relative path (e.g., /login)',
		);
	});

	it("rejects URLs with scheme", () => {
		const { valid, errors } = validateRoutePaths(baseUrl, [
			"http://example.com/login",
			"ftp://files.com",
		]);
		expect(valid).toHaveLength(0);
		expect(errors.length).toBeGreaterThan(0);
	});

	it("rejects protocol-relative URLs (//)", () => {
		const { valid, errors } = validateRoutePaths(baseUrl, [
			"//example.com/login",
			"/api/health",
		]);
		expect(valid).toEqual(["/api/health"]);
		expect(errors).toContain(
			'"//example.com/login" appears to be a protocol-relative URL — enter only a relative path (e.g., /login)',
		);
	});

	it("rejects protocol-relative URLs with path", () => {
		const { valid, errors } = validateRoutePaths(baseUrl, [
			"//cdn.example.com/assets/app.js",
		]);
		expect(valid).toHaveLength(0);
		expect(errors).toContain(
			'"//cdn.example.com/assets/app.js" appears to be a protocol-relative URL — enter only a relative path (e.g., /login)',
		);
	});

	it("rejects protocol-relative URLs without leading slash in path", () => {
		const { valid, errors } = validateRoutePaths(baseUrl, ["//example.com"]);
		expect(valid).toHaveLength(0);
		expect(errors).toContain(
			'"//example.com" appears to be a protocol-relative URL — enter only a relative path (e.g., /login)',
		);
	});

	it("enforces max 5 routes", () => {
		const paths = ["/1", "/2", "/3", "/4", "/5", "/6"];
		const { valid, errors } = validateRoutePaths(baseUrl, paths);
		expect(valid).toHaveLength(5);
		expect(errors).toContain(
			"Maximum 5 routes allowed (got 6). Remove some paths.",
		);
	});

	it("enforces minimum 2 routes", () => {
		const { valid, errors } = validateRoutePaths(baseUrl, ["/login"]);
		expect(valid).toEqual(["/login"]);
		expect(errors).toContain(
			"At least 2 routes are required for multi-route scan.",
		);
	});

	it("returns error for invalid base URL", () => {
		const { valid, errors } = validateRoutePaths("not-a-url", ["/login"]);
		expect(valid).toHaveLength(0);
		expect(errors).toContain("Invalid base URL — cannot validate routes.");
	});

	it("trims whitespace from paths", () => {
		const { valid, errors } = validateRoutePaths(baseUrl, [
			"  /login  ",
			"/api/health ",
		]);
		expect(valid).toEqual(["/login", "/api/health"]);
		expect(errors).toHaveLength(0);
	});
});

describe("Multi-Route — DEFAULT_ROUTES and QUICK_ADD_ROUTES", () => {
	it("has correct default routes", () => {
		expect(DEFAULT_ROUTES).toEqual(["/", "/login", "/api/health"]);
	});

	it("has correct quick-add routes", () => {
		expect(QUICK_ADD_ROUTES).toEqual([
			"/dashboard",
			"/admin",
			"/pricing",
			"/docs",
		]);
	});

	it("has 5 quick-add routes available", () => {
		expect(QUICK_ADD_ROUTES.length).toBe(4);
	});
});

describe("Multi-Route — analyzeMultiRoute", () => {
	it("computes average score correctly", () => {
		const baseUrl = "https://example.com";
		const outcomes: RouteScanOutcome[] = [
			createSuccessfulOutcome("/", createMockReport({ score: 80, grade: "B" })),
			createSuccessfulOutcome(
				"/login",
				createMockReport({ score: 70, grade: "C" }),
			),
			createSuccessfulOutcome(
				"/api/health",
				createMockReport({ score: 90, grade: "A" }),
			),
		];

		const summary = analyzeMultiRoute(baseUrl, outcomes);

		expect(summary.averageScore).toBe(80); // (80+70+90)/3 = 80
		expect(summary.successfulReports).toHaveLength(3);
		expect(summary.failedRoutes).toHaveLength(0);
	});

	it("identifies worst and best routes", () => {
		const baseUrl = "https://example.com";
		const outcomes: RouteScanOutcome[] = [
			createSuccessfulOutcome("/", createMockReport({ score: 80, grade: "B" })),
			createSuccessfulOutcome(
				"/login",
				createMockReport({ score: 70, grade: "C" }),
			),
			createSuccessfulOutcome(
				"/api/health",
				createMockReport({ score: 90, grade: "A" }),
			),
		];

		const summary = analyzeMultiRoute(baseUrl, outcomes);

		expect(summary.worstRoute?.path).toBe("/login");
		expect(summary.worstRoute?.score).toBe(70);
		expect(summary.bestRoute?.path).toBe("/api/health");
		expect(summary.bestRoute?.score).toBe(90);
	});

	it("counts HOLD grades correctly", () => {
		const baseUrl = "https://example.com";
		const outcomes: RouteScanOutcome[] = [
			createSuccessfulOutcome("/", createMockReport({ grade: "B", score: 80 })),
			createSuccessfulOutcome(
				"/login",
				createMockReport({
					grade: "HOLD",
					score: 0,
					waf: {
						detected: true,
						provider: "Cloudflare",
						reason: "challenge",
						status: 403,
					},
				}),
			),
			createSuccessfulOutcome(
				"/api/health",
				createMockReport({
					grade: "HOLD",
					score: 0,
					waf: {
						detected: true,
						provider: "Akamai",
						reason: "challenge",
						status: 403,
					},
				}),
			),
		];

		const summary = analyzeMultiRoute(baseUrl, outcomes);

		expect(summary.holdCount).toBe(2);
	});

	it("handles failed routes gracefully", () => {
		const baseUrl = "https://example.com";
		const outcomes: RouteScanOutcome[] = [
			createSuccessfulOutcome("/", createMockReport({ score: 80, grade: "B" })),
			createFailedOutcome("/login", "RATE_LIMITED", "Rate limit reached", 30),
			createSuccessfulOutcome(
				"/api/health",
				createMockReport({ score: 90, grade: "A" }),
			),
		];

		const summary = analyzeMultiRoute(baseUrl, outcomes);

		expect(summary.successfulReports).toHaveLength(2);
		expect(summary.failedRoutes).toHaveLength(1);
		expect(summary.failedCount).toBe(1);
		const failedRoute = summary.failedRoutes[0];
		expect(failedRoute).toBeDefined();
		if (failedRoute) {
			expect(failedRoute.error.code).toBe("RATE_LIMITED");
			expect(failedRoute.error.retryAfterSeconds).toBeDefined();
			expect(failedRoute.error.retryAfterSeconds).toBe(30);
		}
	});

	it("returns null for worst/best when no successful routes", () => {
		const baseUrl = "https://example.com";
		const outcomes: RouteScanOutcome[] = [
			createFailedOutcome("/login", "RATE_LIMITED", "Rate limit reached"),
			createFailedOutcome("/api/health", "TIMEOUT", "Target timed out"),
		];

		const summary = analyzeMultiRoute(baseUrl, outcomes);

		expect(summary.worstRoute).toBeNull();
		expect(summary.bestRoute).toBeNull();
		expect(summary.averageScore).toBe(0);
	});

	it("includes scannedAt timestamp", () => {
		const baseUrl = "https://example.com";
		const outcomes: RouteScanOutcome[] = [
			createSuccessfulOutcome("/", createMockReport({ score: 80 })),
		];

		const summary = analyzeMultiRoute(baseUrl, outcomes);

		expect(summary.scannedAt).toBeDefined();
		expect(new Date(summary.scannedAt).getTime()).not.toBeNaN();
	});
});

describe("Multi-Route — buildHeaderConsistencyMatrix", () => {
	it("detects consistent headers across routes", () => {
		const reports = [
			{
				path: "/",
				report: createReportWithHeaders([
					["x-frame-options", "DENY"],
					["x-content-type-options", "nosniff"],
				]),
			},
			{
				path: "/login",
				report: createReportWithHeaders([
					["x-frame-options", "DENY"],
					["x-content-type-options", "nosniff"],
				]),
			},
		];

		const matrix = buildHeaderConsistencyMatrix(reports);

		const xfo = matrix.find((r) => r.header === "X-Frame-Options");
		expect(xfo?.status).toBe("consistent");
		expect(xfo?.passingPaths).toEqual(["/", "/login"]);
		expect(xfo?.failingPaths).toHaveLength(0);
	});

	it("detects missing headers", () => {
		const reports = [
			{
				path: "/",
				report: createReportWithHeaders([["x-frame-options", "DENY"]]),
			},
			{
				path: "/login",
				report: createReportWithHeaders([
					["x-content-type-options", "nosniff"],
				]),
			},
		];

		const matrix = buildHeaderConsistencyMatrix(reports);

		const xfo = matrix.find((r) => r.header === "X-Frame-Options");
		expect(xfo?.status).toBe("partial");
		expect(xfo?.passingPaths).toEqual(["/"]);
		expect(xfo?.failingPaths).toContain("/login");
	});

	it("detects drifting (weak) headers", () => {
		const reports = [
			{
				path: "/",
				report: createReportWithHeaders([
					["content-security-policy", "script-src 'self'"],
				]),
			},
			{
				path: "/login",
				report: createReportWithHeaders([
					["content-security-policy", "script-src 'self' 'unsafe-inline'"],
				]),
			},
		];

		const matrix = buildHeaderConsistencyMatrix(reports);

		const csp = matrix.find((r) => r.header === "Content-Security-Policy");
		expect(csp?.status).toBe("partial"); // One strong, one weak
		expect(csp?.passingPaths).toEqual(["/"]);
		expect(csp?.failingPaths).toContain("/login");
	});

	it("handles all missing headers", () => {
		const reports = [
			{
				path: "/",
				report: createReportWithHeaders([["content-type", "text/html"]]),
			},
			{
				path: "/login",
				report: createReportWithHeaders([["content-type", "text/html"]]),
			},
		];

		const matrix = buildHeaderConsistencyMatrix(reports);

		const csp = matrix.find((r) => r.header === "Content-Security-Policy");
		expect(csp?.status).toBe("missing");
		expect(csp?.passingPaths).toHaveLength(0);
		expect(csp?.failingPaths).toEqual(["/", "/login"]);
	});

	it("includes all core security headers", () => {
		const reports = [
			{
				path: "/",
				report: createReportWithHeaders([["content-type", "text/html"]]),
			},
		];

		const matrix = buildHeaderConsistencyMatrix(reports);

		expect(matrix).toHaveLength(CORE_SECURITY_HEADERS_MULTI.length);
		for (const header of CORE_SECURITY_HEADERS_MULTI) {
			const found = matrix.find((r) => r.header === header);
			expect(found).toBeDefined();
		}
	});
});

describe("Multi-Route — detectRouteDriftAlerts", () => {
	it("detects drift when header strong on one route but missing on another", () => {
		const reports = [
			{
				path: "/",
				report: createReportWithHeaders([
					["strict-transport-security", "max-age=31536000"],
				]),
			},
			{
				path: "/login",
				report: createReportWithHeaders([["content-type", "text/html"]]),
			}, // No HSTS
		];

		const alerts = detectRouteDriftAlerts(reports);

		const hstsAlert = alerts.find(
			(a) => a.header === "Strict-Transport-Security",
		);
		expect(hstsAlert).toBeDefined();
		expect(hstsAlert?.strongPath).toBe("/");
		expect(hstsAlert?.weakPaths).toContain("/login");
		expect(hstsAlert?.severity).toBe("critical");
	});

	it("detects drift when header strong on one but weak on another", () => {
		const reports = [
			{
				path: "/",
				report: createReportWithHeaders([
					["content-security-policy", "script-src 'self'"],
				]),
			},
			{
				path: "/login",
				report: createReportWithHeaders([
					["content-security-policy", "script-src 'self' 'unsafe-inline'"],
				]),
			},
		];

		const alerts = detectRouteDriftAlerts(reports);

		const cspAlert = alerts.find((a) => a.header === "Content-Security-Policy");
		expect(cspAlert).toBeDefined();
		expect(cspAlert?.strongPath).toBe("/");
		expect(cspAlert?.weakPaths).toContain("/login");
		expect(cspAlert?.severity).toBe("critical");
	});

	it("does not alert when all routes consistent", () => {
		const reports = [
			{
				path: "/",
				report: createReportWithHeaders([["x-frame-options", "DENY"]]),
			},
			{
				path: "/login",
				report: createReportWithHeaders([["x-frame-options", "DENY"]]),
			},
		];

		const alerts = detectRouteDriftAlerts(reports);

		const xfoAlert = alerts.find((a) => a.header === "X-Frame-Options");
		expect(xfoAlert).toBeUndefined();
	});

	it("does not alert when header missing on all routes", () => {
		const reports = [
			{
				path: "/",
				report: createReportWithHeaders([["content-type", "text/html"]]),
			},
			{
				path: "/login",
				report: createReportWithHeaders([["content-type", "text/html"]]),
			},
		];

		const alerts = detectRouteDriftAlerts(reports);

		const cspAlert = alerts.find((a) => a.header === "Content-Security-Policy");
		expect(cspAlert).toBeUndefined();
	});

	it("sets correct severity for different headers", () => {
		const reports = [
			{
				path: "/",
				report: createReportWithHeaders([["permissions-policy", "camera=()"]]),
			},
			{
				path: "/login",
				report: createReportWithHeaders([["content-type", "text/html"]]),
			},
		];

		const alerts = detectRouteDriftAlerts(reports);

		const ppAlert = alerts.find((a) => a.header === "Permissions-Policy");
		expect(ppAlert?.severity).toBe("warn"); // Hardening header = warn
	});
});

describe("Multi-Route — buildMultiRouteAiPrompt", () => {
	it("generates structured AI prompt with all sections", () => {
		const baseUrl = "https://example.com";
		const outcomes: RouteScanOutcome[] = [
			createSuccessfulOutcome(
				"/",
				createMockReport({
					score: 80,
					grade: "B",
					criticalScore: 60,
					hardeningScore: 10,
				}),
			),
			createSuccessfulOutcome(
				"/login",
				createMockReport({
					score: 70,
					grade: "C",
					criticalScore: 50,
					hardeningScore: 5,
				}),
			),
			createSuccessfulOutcome(
				"/api/health",
				createMockReport({
					score: 90,
					grade: "A",
					criticalScore: 75,
					hardeningScore: 15,
				}),
			),
		];
		const summary = analyzeMultiRoute(baseUrl, outcomes);

		const prompt = buildMultiRouteAiPrompt(summary);

		expect(prompt).toContain(
			"# HeaderVane — Multi-Route Header Drift Fix Prompt",
		);
		expect(prompt).toContain("**Base Domain:** https://example.com");
		expect(prompt).toContain("**Routes Scanned:** /, /login, /api/health");
		expect(prompt).toContain("**Average Score:** 80/100");
		expect(prompt).toContain("## Route Score Summary");
		expect(prompt).toContain("## Header Consistency Matrix");
		expect(prompt).toContain("## 🔴 Route Drift Alerts (Action Required)");
		expect(prompt).toContain("## 🎯 Recommended Fix Strategy");
		expect(prompt).toContain("golden route");
		expect(prompt).toContain("Unify edge/server rules");
	});

	it("includes failed routes in prompt", () => {
		const baseUrl = "https://example.com";
		const outcomes: RouteScanOutcome[] = [
			createSuccessfulOutcome("/", createMockReport({ score: 80, grade: "B" })),
			createFailedOutcome("/login", "RATE_LIMITED", "Rate limit reached", 30),
		];
		const summary = analyzeMultiRoute(baseUrl, outcomes);

		const prompt = buildMultiRouteAiPrompt(summary);

		expect(prompt).toContain("## Failed Routes");
		expect(prompt).toContain("RATE_LIMITED");
		expect(prompt).toContain("Rate limit reached");
		expect(prompt).toContain("retry after 30s");
	});

	it("includes WAF hold notice", () => {
		const baseUrl = "https://example.com";
		const outcomes: RouteScanOutcome[] = [
			createSuccessfulOutcome("/", createMockReport({ score: 80, grade: "B" })),
			createSuccessfulOutcome(
				"/login",
				createMockReport({
					grade: "HOLD",
					score: 0,
					waf: {
						detected: true,
						provider: "Cloudflare",
						reason: "challenge",
						status: 403,
					},
				}),
			),
		];
		const summary = analyzeMultiRoute(baseUrl, outcomes);

		const prompt = buildMultiRouteAiPrompt(summary);

		expect(prompt).toContain("**WAF Holds:** 1");
	});

	it('shows "No drift detected" when consistent', () => {
		const baseUrl = "https://example.com";
		const outcomes: RouteScanOutcome[] = [
			createSuccessfulOutcome(
				"/",
				createReportWithHeaders([["x-frame-options", "DENY"]]),
			),
			createSuccessfulOutcome(
				"/login",
				createReportWithHeaders([["x-frame-options", "DENY"]]),
			),
		];
		const summary = analyzeMultiRoute(baseUrl, outcomes);

		const prompt = buildMultiRouteAiPrompt(summary);

		expect(prompt).toContain("No drift detected");
	});
});

describe("Multi-Route — buildMultiRouteMarkdown", () => {
	it("generates complete markdown report", () => {
		const baseUrl = "https://example.com";
		const outcomes: RouteScanOutcome[] = [
			createSuccessfulOutcome(
				"/",
				createMockReport({
					score: 80,
					grade: "B",
					criticalScore: 60,
					hardeningScore: 10,
				}),
			),
			createSuccessfulOutcome(
				"/login",
				createMockReport({
					score: 70,
					grade: "C",
					criticalScore: 50,
					hardeningScore: 5,
				}),
			),
		];
		const summary = analyzeMultiRoute(baseUrl, outcomes);

		const markdown = buildMultiRouteMarkdown(summary);

		expect(markdown).toContain("# HeaderVane Multi-Route Scan Report");
		expect(markdown).toContain("example.com");
		expect(markdown).toContain("Executive Summary");
		expect(markdown).toContain("Route Score Table");
		expect(markdown).toContain("| Route | Grade | Score |");
		expect(markdown).toContain("/");
		expect(markdown).toContain("/login");
		expect(markdown).toContain("Header Consistency Matrix");
		expect(markdown).toContain("Drift Alerts");
		expect(markdown).toContain("Recommendations");
		expect(markdown).toContain("golden route");
	});

	it("includes failed routes table in markdown", () => {
		const baseUrl = "https://example.com";
		const outcomes: RouteScanOutcome[] = [
			createSuccessfulOutcome("/", createMockReport({ score: 80, grade: "B" })),
			createFailedOutcome("/login", "RATE_LIMITED", "Rate limit reached", 30),
		];
		const summary = analyzeMultiRoute(baseUrl, outcomes);

		const markdown = buildMultiRouteMarkdown(summary);

		expect(markdown).toContain("Failed Routes");
		expect(markdown).toContain(
			"| Route | Error Code | Message | Retry After |",
		);
		expect(markdown).toContain("/login");
		expect(markdown).toContain("RATE_LIMITED");
		expect(markdown).toContain("30");
	});

	it("includes drift alerts with severity", () => {
		const baseUrl = "https://example.com";
		const outcomes: RouteScanOutcome[] = [
			createSuccessfulOutcome(
				"/",
				createReportWithHeaders([
					["strict-transport-security", "max-age=31536000"],
				]),
			),
			createSuccessfulOutcome(
				"/login",
				createReportWithHeaders([["content-type", "text/html"]]),
			),
		];
		const summary = analyzeMultiRoute(baseUrl, outcomes);

		const markdown = buildMultiRouteMarkdown(summary);

		expect(markdown).toContain("## 🔴 Route Drift Alerts");
		expect(markdown).toContain("Strict-Transport-Security");
		expect(markdown).toContain("- **Strong on:** /");
		expect(markdown).toContain("- **Weak/Missing on:** /login");
	});

	it('shows "No drift detected" when consistent', () => {
		const baseUrl = "https://example.com";
		const outcomes: RouteScanOutcome[] = [
			createSuccessfulOutcome(
				"/",
				createReportWithHeaders([["x-frame-options", "DENY"]]),
			),
			createSuccessfulOutcome(
				"/login",
				createReportWithHeaders([["x-frame-options", "DENY"]]),
			),
		];
		const summary = analyzeMultiRoute(baseUrl, outcomes);

		const markdown = buildMultiRouteMarkdown(summary);

		expect(markdown).toContain(
			"No drift detected — all routes have consistent security headers.",
		);
	});
});

describe("Multi-Route — generateMultiRouteFilename", () => {
	it("generates filename with host and date", () => {
		const filename = generateMultiRouteFilename(
			"https://example.com/path",
			"md",
		);
		expect(filename).toMatch(
			/^headervane-routes-example\.com-\d{4}-\d{2}-\d{2}\.md$/,
		);
	});

	it("sanitizes special characters in hostname", () => {
		const filename = generateMultiRouteFilename(
			"https://sub_example.com",
			"md",
		);
		expect(filename).toMatch(
			/^headervane-routes-sub_example\.com-\d{4}-\d{2}-\d{2}\.md$/,
		);
	});
});

describe("Multi-Route — CORE_SECURITY_HEADERS_MULTI", () => {
	it("includes all expected core security headers", () => {
		expect(CORE_SECURITY_HEADERS_MULTI).toContain("Content-Security-Policy");
		expect(CORE_SECURITY_HEADERS_MULTI).toContain(
			"Content-Security-Policy-Report-Only",
		);
		expect(CORE_SECURITY_HEADERS_MULTI).toContain("Strict-Transport-Security");
		expect(CORE_SECURITY_HEADERS_MULTI).toContain("X-Frame-Options");
		expect(CORE_SECURITY_HEADERS_MULTI).toContain("X-Content-Type-Options");
		expect(CORE_SECURITY_HEADERS_MULTI).toContain("Referrer-Policy");
		expect(CORE_SECURITY_HEADERS_MULTI).toContain("Permissions-Policy");
		expect(CORE_SECURITY_HEADERS_MULTI).toContain("Cross-Origin-Opener-Policy");
		expect(CORE_SECURITY_HEADERS_MULTI).toContain(
			"Cross-Origin-Resource-Policy",
		);
		expect(CORE_SECURITY_HEADERS_MULTI).toContain(
			"Cross-Origin-Embedder-Policy",
		);
	});

	it("has exactly 10 headers", () => {
		expect(CORE_SECURITY_HEADERS_MULTI.length).toBe(10);
	});
});

describe("Multi-Route — Integration: analyzeMultiRoute with full flow", () => {
	it("produces complete summary with all fields", () => {
		const baseUrl = "https://example.com";
		const outcomes: RouteScanOutcome[] = [
			createSuccessfulOutcome(
				"/",
				createMockReport({
					score: 85,
					grade: "A",
					criticalScore: 70,
					hardeningScore: 10,
					rawHeaders: [
						["content-type", "text/html"],
						["strict-transport-security", "max-age=31536000"],
						["x-frame-options", "DENY"],
						["x-content-type-options", "nosniff"],
						["referrer-policy", "strict-origin-when-cross-origin"],
						["permissions-policy", "camera=()"],
						["cross-origin-opener-policy", "same-origin"],
						["cross-origin-resource-policy", "same-origin"],
						["cross-origin-embedder-policy", "require-corp"],
					],
				}),
			),
			createSuccessfulOutcome(
				"/login",
				createMockReport({
					score: 70,
					grade: "C",
					criticalScore: 55,
					hardeningScore: 5,
					rawHeaders: [
						["content-type", "text/html"],
						["x-frame-options", "DENY"],
						["x-content-type-options", "nosniff"],
						["referrer-policy", "strict-origin-when-cross-origin"],
					],
				}),
			),
			createSuccessfulOutcome(
				"/api/health",
				createMockReport({
					score: 90,
					grade: "A",
					criticalScore: 75,
					hardeningScore: 15,
					rawHeaders: [
						["content-type", "application/json"],
						["strict-transport-security", "max-age=31536000"],
						["x-frame-options", "DENY"],
						["x-content-type-options", "nosniff"],
						["referrer-policy", "strict-origin-when-cross-origin"],
						["permissions-policy", "camera=()"],
						["cross-origin-opener-policy", "same-origin"],
						["cross-origin-resource-policy", "same-origin"],
						["cross-origin-embedder-policy", "require-corp"],
					],
				}),
			),
		];

		const summary = analyzeMultiRoute(baseUrl, outcomes);

		expect(summary.baseUrl).toBe(baseUrl);
		expect(summary.routes).toHaveLength(3);
		expect(summary.successfulReports).toHaveLength(3);
		expect(summary.failedRoutes).toHaveLength(0);
		expect(summary.averageScore).toBe(82); // (85+70+90)/3 = 81.66... -> 82
		expect(summary.worstRoute?.path).toBe("/login");
		expect(summary.bestRoute?.path).toBe("/api/health");
		expect(summary.holdCount).toBe(0);
		expect(summary.failedCount).toBe(0);
		expect(summary.headerConsistency).toHaveLength(10);
		expect(summary.driftAlerts.length).toBeGreaterThan(0); // HSTS missing on /login, etc.
		expect(summary.scannedAt).toBeDefined();

		// Check that HSTS drift is detected
		const hstsDrift = summary.driftAlerts.find(
			(a) => a.header === "Strict-Transport-Security",
		);
		expect(hstsDrift).toBeDefined();
		expect(hstsDrift?.weakPaths).toContain("/login");
	});

	it("handles mixed success/failure correctly", () => {
		const baseUrl = "https://example.com";
		const outcomes: RouteScanOutcome[] = [
			createSuccessfulOutcome("/", createMockReport({ score: 85, grade: "A" })),
			createFailedOutcome("/login", "RATE_LIMITED", "Rate limit", 30),
			createSuccessfulOutcome(
				"/api/health",
				createMockReport({ score: 90, grade: "A" }),
			),
			createFailedOutcome("/admin", "TIMEOUT", "Timeout"),
		];

		const summary = analyzeMultiRoute(baseUrl, outcomes);

		expect(summary.successfulReports).toHaveLength(2);
		expect(summary.failedRoutes).toHaveLength(2);
		expect(summary.routes).toHaveLength(4);
		expect(summary.averageScore).toBe(88); // (85+90)/2 = 87.5 -> 88 (rounded)
	});
});
