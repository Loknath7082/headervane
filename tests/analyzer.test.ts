/**
 * HeaderVane — Analyzer Unit Tests
 * Tests every scoring path: A+ hardened site, decorative CSP, Report-Only CSP,
 * AI <meta> traps, CSP clashes, duplicate headers, X-XSS-Protection, WAF,
 * cookie flags, info leaks, CORS warnings.
 */

import { describe, expect, it } from "vitest";
import { analyzeCsp } from "../src/worker/cspAnalyzer";
import { parseHtmlHead } from "../src/worker/metaParser";
import { analyzeAndScore } from "../src/worker/scorer";
import type {
	CookieAudit,
	Finding,
	MetaTrap,
	RedirectHop,
	SafeFetchResult,
} from "../src/worker/types";

// ============================================================================
// Test Helpers
// ============================================================================

function createMockFetchResult(
	overrides: Partial<SafeFetchResult> = {},
): SafeFetchResult {
	const baseHeaders: Array<[string, string]> = [
		["content-type", "text/html; charset=utf-8"],
		[
			"content-security-policy",
			"default-src 'self'; script-src 'self'; style-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'",
		],
		[
			"strict-transport-security",
			"max-age=31536000; includeSubDomains; preload",
		],
		["x-frame-options", "DENY"],
		["x-content-type-options", "nosniff"],
		["referrer-policy", "strict-origin-when-cross-origin"],
		[
			"permissions-policy",
			"camera=(), microphone=(), geolocation=(), payment=()",
		],
		["cross-origin-opener-policy", "same-origin"],
		["cross-origin-resource-policy", "same-origin"],
		["cross-origin-embedder-policy", "require-corp"],
		["server", "nginx"],
	];

	const baseHops: RedirectHop[] = [
		{
			url: "https://example.com/",
			status: 200,
			location: null,
			headers: baseHeaders,
			hasHsts: true,
			setsCookieOverHttp: false,
		},
	];

	const baseHtml = `
    <!DOCTYPE html>
    <html>
    <head>
      <title>Test Page</title>
      <meta charset="utf-8">
    </head>
    <body>Test</body>
    </html>
  `;

	return {
		finalUrl: "https://example.com/",
		finalStatus: 200,
		finalHeaders: baseHeaders,
		hops: baseHops,
		htmlHeadSnippet: baseHtml,
		contentType: "text/html; charset=utf-8",
		durationMs: 100,
		...overrides,
	};
}

function createHeaders(
	headers: Record<string, string | string[]>,
): Array<[string, string]> {
	const result: Array<[string, string]> = [];
	for (const [key, value] of Object.entries(headers)) {
		if (Array.isArray(value)) {
			for (const v of value) {
				result.push([key, v]);
			}
		} else {
			result.push([key, value]);
		}
	}
	return result;
}

// ============================================================================
// parseHtmlHead Tests
// ============================================================================

describe("parseHtmlHead — Meta Parser", () => {
	it("extracts title and detects WAF challenge title", () => {
		const html =
			"<html><head><title>Just a moment...</title></head><body></body></html>";
		const result = parseHtmlHead(html);
		expect(result.title).toBe("Just a moment...");
		expect(result.wafChallengeDetected).toBe(true);
		expect(result.wafTitle).toBe("Just a moment...");
	});

	it("detects various WAF challenge title patterns", () => {
		const patterns = [
			"Attention Required | Cloudflare",
			"Access Denied",
			"Bot Verification",
			"Checking your browser",
			"Please wait... | Cloudflare",
			"DDoS protection by Cloudflare",
		];

		for (const title of patterns) {
			const html = `<html><head><title>${title}</title></head><body></body></html>`;
			const result = parseHtmlHead(html);
			expect(result.wafChallengeDetected).toBe(true);
		}
	});

	it("extracts meta http-equiv tags (http-equiv first)", () => {
		const html = `
      <html><head>
        <meta http-equiv="Content-Security-Policy" content="default-src 'self'">
        <meta http-equiv="X-Frame-Options" content="DENY">
        <meta http-equiv="Strict-Transport-Security" content="max-age=31536000">
      </head><body></body></html>
    `;
		const result = parseHtmlHead(html);
		expect(result.metaHttpEquiv).toHaveLength(3);
		expect(result.metaHttpEquiv.map((m) => m.header)).toEqual(
			expect.arrayContaining([
				"content-security-policy",
				"x-frame-options",
				"strict-transport-security",
			]),
		);
	});

	it("extracts meta http-equiv tags (content first)", () => {
		const html = `
      <html><head>
        <meta content="default-src 'self'" http-equiv="Content-Security-Policy">
      </head><body></body></html>
    `;
		const result = parseHtmlHead(html);
		expect(result.metaHttpEquiv).toHaveLength(1);
		expect(result.metaHttpEquiv[0]?.header).toBe("content-security-policy");
	});

	it("detects HSTS in meta as critical trap", () => {
		const html =
			'<html><head><meta http-equiv="Strict-Transport-Security" content="max-age=31536000"></head><body></body></html>';
		const result = parseHtmlHead(html);
		const trap = result.metaTraps.find(
			(t: MetaTrap) => t.header === "strict-transport-security",
		);
		expect(trap).toBeDefined();
		expect(trap!.severity).toBe("critical");
		expect(trap!.reason).toContain("ignored by browsers");
	});

	it("detects X-Frame-Options in meta as critical trap", () => {
		const html =
			'<html><head><meta http-equiv="X-Frame-Options" content="DENY"></head><body></body></html>';
		const result = parseHtmlHead(html);
		const trap = result.metaTraps.find(
			(t: MetaTrap) => t.header === "x-frame-options",
		);
		expect(trap).toBeDefined();
		expect(trap!.severity).toBe("critical");
	});

	it("detects CSP frame-ancestors in meta as critical trap", () => {
		const html =
			'<html><head><meta http-equiv="Content-Security-Policy" content="frame-ancestors \'none\'"></head><body></body></html>';
		const result = parseHtmlHead(html);
		const trap = result.metaTraps.find(
			(t: MetaTrap) =>
				t.header === "content-security-policy" &&
				t.reason.includes("frame-ancestors"),
		);
		expect(trap).toBeDefined();
		expect(trap!.severity).toBe("critical");
	});

	it("detects CSP report-uri in meta as warn trap", () => {
		const html =
			'<html><head><meta http-equiv="Content-Security-Policy" content="report-uri /csp-report"></head><body></body></html>';
		const result = parseHtmlHead(html);
		const trap = result.metaTraps.find(
			(t: MetaTrap) =>
				t.header === "content-security-policy" &&
				t.reason.includes("report-uri"),
		);
		expect(trap).toBeDefined();
		expect(trap!.severity).toBe("warn");
	});

	it("stores meta CSP values for clash detection", () => {
		const html =
			'<html><head><meta http-equiv="Content-Security-Policy" content="default-src \'self\'"></head><body></body></html>';
		const result = parseHtmlHead(html);
		expect(result.metaCspValues).toHaveLength(1);
		expect(result.metaCspValues[0]).toBe("default-src 'self'");
	});

	it("handles single quotes and double quotes in attributes", () => {
		const html1 =
			"<html><head><meta http-equiv='X-Frame-Options' content='DENY'></head><body></body></html>";
		const html2 =
			'<html><head><meta http-equiv="X-Frame-Options" content="DENY"></head><body></body></html>';

		const result1 = parseHtmlHead(html1);
		const result2 = parseHtmlHead(html2);

		expect(result1.metaHttpEquiv.length).toBe(1);
		expect(result2.metaHttpEquiv.length).toBe(1);
	});

	it("returns empty result for null/empty input", () => {
		expect(parseHtmlHead(null)).toEqual({
			title: null,
			metaHttpEquiv: [],
			metaTraps: [],
			wafChallengeDetected: false,
			wafTitle: null,
			metaCspValues: [],
		});
		expect(parseHtmlHead("")).toEqual({
			title: null,
			metaHttpEquiv: [],
			metaTraps: [],
			wafChallengeDetected: false,
			wafTitle: null,
			metaCspValues: [],
		});
	});
});

// ============================================================================
// analyzeCsp Tests
// ============================================================================

describe("analyzeCsp — CSP Analyzer", () => {
	it("scores 25 for strong enforced CSP", () => {
		const headers = createHeaders({
			"content-security-policy":
				"default-src 'self'; script-src 'self'; style-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'",
		});
		const result = analyzeCsp(headers);
		expect(result.score).toBe(25);
		expect(result.present).toBe(true);
		expect(result.isDecorative).toBe(false);
		expect(result.reportOnlyOnly).toBe(false);
	});

	it("scores 12 for Report-Only only", () => {
		const headers = createHeaders({
			"content-security-policy-report-only":
				"default-src 'self'; script-src 'self'",
		});
		const result = analyzeCsp(headers);
		expect(result.score).toBe(12);
		expect(result.reportOnlyOnly).toBe(true);
		expect(result.present).toBe(true);
	});

	it("scores 8 for decorative CSP (unsafe-inline in script-src)", () => {
		const headers = createHeaders({
			"content-security-policy":
				"default-src 'self'; script-src 'self' 'unsafe-inline'",
		});
		const result = analyzeCsp(headers);
		expect(result.score).toBe(8);
		expect(result.isDecorative).toBe(true);
		expect(result.issues.some((i) => i.includes("unsafe-inline"))).toBe(true);
	});

	it("scores 8 for decorative CSP (unsafe-eval in script-src)", () => {
		const headers = createHeaders({
			"content-security-policy":
				"default-src 'self'; script-src 'self' 'unsafe-eval'",
		});
		const result = analyzeCsp(headers);
		expect(result.score).toBe(8);
		expect(result.isDecorative).toBe(true);
	});

	it("scores 8 for decorative CSP (wildcard in script-src)", () => {
		const headers = createHeaders({
			"content-security-policy": "default-src 'self'; script-src *",
		});
		const result = analyzeCsp(headers);
		expect(result.score).toBe(8);
		expect(result.isDecorative).toBe(true);
	});

	it("scores 8 for decorative CSP (unsafe in default-src fallback)", () => {
		const headers = createHeaders({
			"content-security-policy": "default-src 'self' 'unsafe-inline'",
		});
		const result = analyzeCsp(headers);
		expect(result.score).toBe(8);
		expect(result.isDecorative).toBe(true);
	});

	it("scores 0 for missing CSP", () => {
		const headers = createHeaders({});
		const result = analyzeCsp(headers);
		expect(result.score).toBe(0);
		expect(result.present).toBe(false);
	});

	it("detects multiple enforced CSP headers as issue", () => {
		const headers = createHeaders({
			"content-security-policy": ["default-src 'self'", "script-src 'self'"],
		});
		const result = analyzeCsp(headers);
		expect(
			result.issues.some((i) => i.includes("Multiple Content-Security-Policy")),
		).toBe(true);
	});

	it("detects HTTP header vs meta CSP clash", () => {
		const headers = createHeaders({
			"content-security-policy": "default-src 'self'",
		});
		const result = analyzeCsp(headers, [
			"default-src 'self'; script-src 'unsafe-inline'",
		]);
		expect(
			result.issues.some((i) =>
				i.includes("both HTTP header and <meta http-equiv>"),
			),
		).toBe(true);
	});

	it("flags missing hardening directives", () => {
		const headers = createHeaders({
			"content-security-policy": "default-src 'self'; script-src 'self'",
		});
		const result = analyzeCsp(headers);
		expect(result.issues.some((i) => i.includes("object-src"))).toBe(true);
		expect(result.issues.some((i) => i.includes("base-uri"))).toBe(true);
		expect(result.issues.some((i) => i.includes("frame-ancestors"))).toBe(true);
	});

	it("flags unsafe style tokens", () => {
		const headers = createHeaders({
			"content-security-policy":
				"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'",
		});
		const result = analyzeCsp(headers);
		expect(
			result.issues.some(
				(i) => i.includes("style-src") && i.includes("unsafe-inline"),
			),
		).toBe(true);
	});

	it("flags missing upgrade-insecure-requests", () => {
		const headers = createHeaders({
			"content-security-policy": "default-src 'self'; script-src 'self'",
		});
		const result = analyzeCsp(headers);
		expect(
			result.issues.some((i) => i.includes("upgrade-insecure-requests")),
		).toBe(true);
	});

	it("does not treat data: or blob: as restrictive for default-src fallback to script-src (CSP hardening)", () => {
		// CSP with data: in default-src (which is fallback for script-src) should NOT count as restrictive
		// for hardening directives that fall back to default-src
		// Note: object-src is explicitly set to 'none', so we need to remove it to test fallback
		const headers = createHeaders({
			"content-security-policy":
				"default-src 'self' data:; script-src 'self'; base-uri 'self'; frame-ancestors 'none'",
		});
		const result = analyzeCsp(headers);
		// object-src falls back to default-src, which has data: - but data: should NOT count as restrictive
		// So object-src should be flagged as missing/weak hardening
		expect(result.issues.some((i) => i.includes("object-src"))).toBe(true);
	});

	it("does not treat blob: as restrictive for default-src fallback (CSP hardening)", () => {
		// CSP with blob: in default-src should NOT pass hardening check for script execution fallback
		const headers = createHeaders({
			"content-security-policy":
				"default-src 'self' blob:; script-src 'self'; base-uri 'self'; frame-ancestors 'none'",
		});
		const result = analyzeCsp(headers);
		// object-src falls back to default-src, which has blob: - but blob: should NOT count as restrictive
		expect(result.issues.some((i) => i.includes("object-src"))).toBe(true);
	});

	it("still treats data: and blob: as restrictive for non-script directives like style-src", () => {
		// For style-src, img-src etc., data: and blob: are legitimate and should count as restrictive
		const headers = createHeaders({
			"content-security-policy":
				"default-src 'self'; script-src 'self'; style-src 'self' data:; img-src 'self' blob:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'",
		});
		const result = analyzeCsp(headers);
		// Should NOT flag style-src or img-src as missing hardening
		const styleIssue = result.issues.find((i) => i.includes("style-src"));
		const imgIssue = result.issues.find((i) => i.includes("img-src"));
		expect(styleIssue).toBeUndefined();
		expect(imgIssue).toBeUndefined();
	});

	it("parses directives correctly", () => {
		const headers = createHeaders({
			"content-security-policy":
				"default-src 'self'; script-src 'self' https://apis.example.com; style-src 'self'; object-src 'none'",
		});
		const result = analyzeCsp(headers);
		expect(result.directives["default-src"]).toEqual(["'self'"]);
		expect(result.directives["script-src"]).toEqual([
			"'self'",
			"https://apis.example.com",
		]);
		expect(result.directives["style-src"]).toEqual(["'self'"]);
		expect(result.directives["object-src"]).toEqual(["'none'"]);
	});
});

// ============================================================================
// analyzeAndScore — Full Scoring Tests
// ============================================================================

describe("analyzeAndScore — Full Scoring Engine", () => {
	it("scores A+ (95-100) for fully hardened site", () => {
		const fetchResult = createMockFetchResult({
			finalHeaders: createHeaders({
				"content-type": "text/html; charset=utf-8",
				"content-security-policy":
					"default-src 'self'; script-src 'self'; style-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; upgrade-insecure-requests",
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
				server: "nginx", // No version
				"set-cookie": "session=abc; HttpOnly; Secure; SameSite=Lax",
			}),
			htmlHeadSnippet:
				"<html><head><title>Test</title></head><body>Test</body></html>",
		});

		const report = analyzeAndScore(fetchResult);
		expect(report.score).toBeGreaterThanOrEqual(95);
		expect(report.grade).toBe("A+");
		expect(report.criticalScore).toBe(85);
		expect(report.hardeningScore).toBe(15);
		expect(report.penalties).toBe(0);
		expect(report.waf.detected).toBe(false);
	});

	it("scores A (85-94) for strong site missing some hardening", () => {
		const fetchResult = createMockFetchResult({
			finalHeaders: createHeaders({
				"content-type": "text/html; charset=utf-8",
				"content-security-policy":
					"default-src 'self'; script-src 'self'; style-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'",
				"strict-transport-security":
					"max-age=31536000; includeSubDomains; preload",
				"x-frame-options": "DENY",
				"x-content-type-options": "nosniff",
				"referrer-policy": "strict-origin-when-cross-origin",
				server: "nginx",
			}),
			htmlHeadSnippet:
				"<html><head><title>Test</title></head><body>Test</body></html>",
		});

		const report = analyzeAndScore(fetchResult);
		expect(report.score).toBeGreaterThanOrEqual(85);
		expect(report.score).toBeLessThan(95);
		expect(report.grade).toBe("A");
	});

	it("scores 8/25 for decorative CSP (unsafe-inline in script-src)", () => {
		const fetchResult = createMockFetchResult({
			finalHeaders: createHeaders({
				"content-type": "text/html; charset=utf-8",
				"content-security-policy":
					"default-src 'self'; script-src 'self' 'unsafe-inline'",
				"strict-transport-security":
					"max-age=31536000; includeSubDomains; preload",
				"x-frame-options": "DENY",
				"x-content-type-options": "nosniff",
				"referrer-policy": "strict-origin-when-cross-origin",
				server: "nginx",
			}),
			htmlHeadSnippet:
				"<html><head><title>Test</title></head><body>Test</body></html>",
		});

		const report = analyzeAndScore(fetchResult);
		const cspFinding = report.findings.find(
			(f: Finding) => f.title === "Content-Security-Policy Quality",
		);
		expect(cspFinding).toBeDefined();
		expect(cspFinding!.points).toBe(8);
		expect(cspFinding!.maxPoints).toBe(25);
		expect(report.csp.isDecorative).toBe(true);
	});

	it("scores 12/25 for Report-Only CSP only", () => {
		const fetchResult = createMockFetchResult({
			finalHeaders: createHeaders({
				"content-type": "text/html; charset=utf-8",
				"content-security-policy-report-only":
					"default-src 'self'; script-src 'self'",
				"strict-transport-security":
					"max-age=31536000; includeSubDomains; preload",
				"x-frame-options": "DENY",
				"x-content-type-options": "nosniff",
				"referrer-policy": "strict-origin-when-cross-origin",
				server: "nginx",
			}),
			htmlHeadSnippet:
				"<html><head><title>Test</title></head><body>Test</body></html>",
		});

		const report = analyzeAndScore(fetchResult);
		const cspFinding = report.findings.find(
			(f: Finding) => f.title === "Content-Security-Policy Quality",
		);
		expect(cspFinding!.points).toBe(12);
		expect(report.csp.reportOnlyOnly).toBe(true);
	});

	it("keeps HTTP HSTS score and meta trap when valid HTTP HSTS and meta coexist (M-1 Regression)", () => {
		const fetchResult = createMockFetchResult({
			finalHeaders: createHeaders({
				"content-type": "text/html; charset=utf-8",
				"content-security-policy":
					"default-src 'self'; script-src 'self'; style-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'",
				"strict-transport-security":
					"max-age=31536000; includeSubDomains; preload",
				"x-frame-options": "DENY",
				"x-content-type-options": "nosniff",
				"referrer-policy": "strict-origin-when-cross-origin",
				server: "nginx",
			}),
			htmlHeadSnippet:
				'<html><head><title>Test</title><meta http-equiv="Strict-Transport-Security" content="max-age=31536000"></head><body>Test</body></html>',
		});

		const report = analyzeAndScore(fetchResult);
		const hstsFinding = report.findings.find(
			(f: Finding) => f.title === "HSTS (Strict-Transport-Security)",
		);
		expect(hstsFinding).toBeDefined();
		expect(hstsFinding!.points).toBe(15);
		expect(hstsFinding!.observed).toContain("max-age=31536000");
		expect(hstsFinding!.observed).not.toContain("meta");
		expect(
			report.metaTraps.some(
				(t: MetaTrap) => t.header === "strict-transport-security",
			),
		).toBe(true);
	});

	it("treats Referrer-Policy strict-origin as safe (L-1 Regression)", () => {
		const fetchResult = createMockFetchResult({
			finalHeaders: createHeaders({
				"content-type": "text/html; charset=utf-8",
				"referrer-policy": "strict-origin",
			}),
			htmlHeadSnippet:
				"<html><head><title>Test</title></head><body>Test</body></html>",
		});

		const report = analyzeAndScore(fetchResult);
		const finding = report.findings.find(
			(f: Finding) => f.title === "Cookies + Referrer-Policy",
		);
		expect(finding).toBeDefined();
		expect(finding!.points).toBe(10);
	});

	it("gives 0 for HSTS in meta only + trap finding", () => {
		const fetchResult = createMockFetchResult({
			finalHeaders: createHeaders({
				"content-type": "text/html; charset=utf-8",
				"content-security-policy": "default-src 'self'; script-src 'self'",
				"x-frame-options": "DENY",
				"x-content-type-options": "nosniff",
				"referrer-policy": "strict-origin-when-cross-origin",
				server: "nginx",
			}),
			htmlHeadSnippet:
				'<html><head><title>Test</title><meta http-equiv="Strict-Transport-Security" content="max-age=31536000"></head><body>Test</body></html>',
		});

		const report = analyzeAndScore(fetchResult);
		const hstsFinding = report.findings.find(
			(f: Finding) => f.title === "HSTS (Strict-Transport-Security)",
		);
		expect(hstsFinding!.points).toBe(0);
		expect(
			report.metaTraps.some(
				(t: MetaTrap) => t.header === "strict-transport-security",
			),
		).toBe(true);
	});

	it("gives 0 for X-Frame-Options in meta only + trap finding", () => {
		const fetchResult = createMockFetchResult({
			finalHeaders: createHeaders({
				"content-type": "text/html; charset=utf-8",
				"content-security-policy": "default-src 'self'; script-src 'self'",
				"strict-transport-security":
					"max-age=31536000; includeSubDomains; preload",
				"x-content-type-options": "nosniff",
				"referrer-policy": "strict-origin-when-cross-origin",
				server: "nginx",
			}),
			htmlHeadSnippet:
				'<html><head><title>Test</title><meta http-equiv="X-Frame-Options" content="DENY"></head><body>Test</body></html>',
		});

		const report = analyzeAndScore(fetchResult);
		const clickjackingFinding = report.findings.find(
			(f: Finding) => f.title === "Clickjacking Protection",
		);
		expect(clickjackingFinding!.points).toBe(0);
		expect(
			report.metaTraps.some((t: MetaTrap) => t.header === "x-frame-options"),
		).toBe(true);
	});

	it("penalizes -10 for HTTP CSP vs meta CSP clash", () => {
		const fetchResult = createMockFetchResult({
			finalHeaders: createHeaders({
				"content-type": "text/html; charset=utf-8",
				"content-security-policy": "default-src 'self'; script-src 'self'",
				"strict-transport-security":
					"max-age=31536000; includeSubDomains; preload",
				"x-frame-options": "DENY",
				"x-content-type-options": "nosniff",
				"referrer-policy": "strict-origin-when-cross-origin",
				server: "nginx",
			}),
			htmlHeadSnippet:
				"<html><head><title>Test</title><meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'self'; script-src 'unsafe-inline'\"></head><body>Test</body></html>",
		});

		const report = analyzeAndScore(fetchResult);
		expect(report.penalties).toBeGreaterThanOrEqual(10);
		const clashFinding = report.findings.find(
			(f: Finding) =>
				f.title.includes("CSP Clash") || f.title.includes("HTTP Header vs"),
		);
		expect(clashFinding).toBeDefined();
		expect(clashFinding!.points).toBe(-10);
	});

	it("penalizes -10 for duplicate CSP headers", () => {
		const fetchResult = createMockFetchResult({
			finalHeaders: createHeaders({
				"content-type": "text/html; charset=utf-8",
				"content-security-policy": ["default-src 'self'", "script-src 'self'"],
				"strict-transport-security":
					"max-age=31536000; includeSubDomains; preload",
				"x-frame-options": "DENY",
				"x-content-type-options": "nosniff",
				"referrer-policy": "strict-origin-when-cross-origin",
				server: "nginx",
			}),
			htmlHeadSnippet:
				"<html><head><title>Test</title></head><body>Test</body></html>",
		});

		const report = analyzeAndScore(fetchResult);
		expect(report.penalties).toBeGreaterThanOrEqual(10);
		const dupFinding = report.findings.find((f: Finding) =>
			f.title.includes("Duplicate Content-Security-Policy"),
		);
		expect(dupFinding).toBeDefined();
		expect(dupFinding!.points).toBe(-10);
	});

	it("penalizes -5 for deprecated X-XSS-Protection: 1", () => {
		const fetchResult = createMockFetchResult({
			finalHeaders: createHeaders({
				"content-type": "text/html; charset=utf-8",
				"content-security-policy": "default-src 'self'; script-src 'self'",
				"strict-transport-security":
					"max-age=31536000; includeSubDomains; preload",
				"x-frame-options": "DENY",
				"x-content-type-options": "nosniff",
				"referrer-policy": "strict-origin-when-cross-origin",
				"x-xss-protection": "1; mode=block",
				server: "nginx",
			}),
			htmlHeadSnippet:
				"<html><head><title>Test</title></head><body>Test</body></html>",
		});

		const report = analyzeAndScore(fetchResult);
		expect(report.penalties).toBeGreaterThanOrEqual(5);
		const xxssFinding = report.findings.find((f: Finding) =>
			f.title.includes("X-XSS-Protection"),
		);
		expect(xxssFinding).toBeDefined();
		expect(xxssFinding!.points).toBe(-5);
	});

	it("detects WAF challenge (cf-mitigated) and sets HOLD grade", () => {
		const fetchResult = createMockFetchResult({
			finalHeaders: createHeaders({
				"content-type": "text/html; charset=utf-8",
				"content-security-policy": "default-src 'self'; script-src 'self'",
				"strict-transport-security":
					"max-age=31536000; includeSubDomains; preload",
				"x-frame-options": "DENY",
				"x-content-type-options": "nosniff",
				"referrer-policy": "strict-origin-when-cross-origin",
				"cf-mitigated": "challenge",
				server: "cloudflare",
			}),
			htmlHeadSnippet:
				"<html><head><title>Just a moment...</title></head><body>Test</body></html>",
			finalStatus: 403,
		});

		const report = analyzeAndScore(fetchResult);
		expect(report.waf.detected).toBe(true);
		expect(report.waf.provider).toBe("Cloudflare");
		expect(report.grade).toBe("HOLD");
	});

	it("detects WAF challenge from title + 403/503 status", () => {
		const fetchResult = createMockFetchResult({
			finalHeaders: createHeaders({
				"content-type": "text/html; charset=utf-8",
				"content-security-policy": "default-src 'self'; script-src 'self'",
				"strict-transport-security":
					"max-age=31536000; includeSubDomains; preload",
				"x-frame-options": "DENY",
				"x-content-type-options": "nosniff",
				"referrer-policy": "strict-origin-when-cross-origin",
				server: "akamai",
			}),
			htmlHeadSnippet:
				"<html><head><title>Access Denied</title></head><body>Test</body></html>",
			finalStatus: 403,
		});

		const report = analyzeAndScore(fetchResult);
		expect(report.waf.detected).toBe(true);
		expect(report.grade).toBe("HOLD");
	});

	it("audits cookie flags (HttpOnly, Secure, SameSite)", () => {
		const fetchResult = createMockFetchResult({
			finalHeaders: createHeaders({
				"content-type": "text/html; charset=utf-8",
				"content-security-policy": "default-src 'self'; script-src 'self'",
				"strict-transport-security":
					"max-age=31536000; includeSubDomains; preload",
				"x-frame-options": "DENY",
				"x-content-type-options": "nosniff",
				"referrer-policy": "strict-origin-when-cross-origin",
				"set-cookie": [
					"session=abc; HttpOnly; Secure; SameSite=Lax",
					"pref=dark; Secure; SameSite=Strict",
					"tracking=xyz", // Missing all flags
				],
				server: "nginx",
			}),
			htmlHeadSnippet:
				"<html><head><title>Test</title></head><body>Test</body></html>",
		});

		const report = analyzeAndScore(fetchResult);
		expect(report.cookies).toHaveLength(3);

		const sessionCookie = report.cookies.find(
			(c: CookieAudit) => c.name === "session",
		);
		expect(sessionCookie!.httpOnly).toBe(true);
		expect(sessionCookie!.secure).toBe(true);
		expect(sessionCookie!.sameSite).toBe("lax");
		expect(sessionCookie!.issues).toHaveLength(0);

		const trackingCookie = report.cookies.find(
			(c: CookieAudit) => c.name === "tracking",
		);
		expect(trackingCookie!.httpOnly).toBe(false);
		expect(trackingCookie!.secure).toBe(false);
		expect(trackingCookie!.sameSite).toBe("missing");
		expect(trackingCookie!.issues.length).toBeGreaterThan(0);
	});

	it("detects info leak headers", () => {
		const fetchResult = createMockFetchResult({
			finalHeaders: createHeaders({
				"content-type": "text/html; charset=utf-8",
				"content-security-policy": "default-src 'self'; script-src 'self'",
				"strict-transport-security":
					"max-age=31536000; includeSubDomains; preload",
				"x-frame-options": "DENY",
				"x-content-type-options": "nosniff",
				"referrer-policy": "strict-origin-when-cross-origin",
				"x-powered-by": "Express",
				"x-aspnet-version": "4.0.30319",
				server: "nginx/1.24.0",
				"x-generator": "WordPress 6.0",
			}),
			htmlHeadSnippet:
				"<html><head><title>Test</title></head><body>Test</body></html>",
		});

		const report = analyzeAndScore(fetchResult);
		expect(report.fingerprints.infoLeaks.length).toBeGreaterThanOrEqual(4);
		const leakHeaders = report.fingerprints.infoLeaks.map((l) =>
			l.header.toLowerCase(),
		);
		expect(leakHeaders).toContain("x-powered-by");
		expect(leakHeaders).toContain("x-aspnet-version");
		expect(leakHeaders).toContain("server");
		expect(leakHeaders).toContain("x-generator");
	});

	it("detects proxy/CDN fingerprint clues", () => {
		const fetchResult = createMockFetchResult({
			finalHeaders: createHeaders({
				"content-type": "text/html; charset=utf-8",
				"content-security-policy": "default-src 'self'; script-src 'self'",
				"strict-transport-security":
					"max-age=31536000; includeSubDomains; preload",
				"x-frame-options": "DENY",
				"x-content-type-options": "nosniff",
				"referrer-policy": "strict-origin-when-cross-origin",
				"cf-ray": "1234567890abcdef",
				"x-vercel-id": "vercel-123",
				"x-nf-request-id": "netlify-123",
				via: "1.1 vegur",
				"x-cache": "HIT",
				"x-served-by": "cache-123",
			}),
			htmlHeadSnippet:
				"<html><head><title>Test</title></head><body>Test</body></html>",
		});

		const report = analyzeAndScore(fetchResult);
		expect(report.fingerprints.proxyClues.length).toBeGreaterThanOrEqual(5);
		const clueHeaders = report.fingerprints.proxyClues.map((c) =>
			c.header.toLowerCase(),
		);
		expect(clueHeaders).toContain("cf-ray");
		expect(clueHeaders).toContain("x-vercel-id");
		expect(clueHeaders).toContain("x-nf-request-id");
		expect(clueHeaders).toContain("via");
		expect(clueHeaders).toContain("x-cache");
	});

	it("flags Cache-Control hint when cookies set without no-store", () => {
		const fetchResult = createMockFetchResult({
			finalHeaders: createHeaders({
				"content-type": "text/html; charset=utf-8",
				"content-security-policy": "default-src 'self'; script-src 'self'",
				"strict-transport-security":
					"max-age=31536000; includeSubDomains; preload",
				"x-frame-options": "DENY",
				"x-content-type-options": "nosniff",
				"referrer-policy": "strict-origin-when-cross-origin",
				"set-cookie": "session=abc; HttpOnly; Secure; SameSite=Lax",
				"cache-control": "public, max-age=3600",
				server: "nginx",
			}),
			htmlHeadSnippet:
				"<html><head><title>Test</title></head><body>Test</body></html>",
		});

		const report = analyzeAndScore(fetchResult);
		expect(report.fingerprints.cacheControlHint).toBeDefined();
		expect(report.fingerprints.cacheControlHint).toContain("no-store");
	});

	it("flags dangerous CORS (ACAO: * + ACAC: true)", () => {
		const fetchResult = createMockFetchResult({
			finalHeaders: createHeaders({
				"content-type": "text/html; charset=utf-8",
				"content-security-policy": "default-src 'self'; script-src 'self'",
				"strict-transport-security":
					"max-age=31536000; includeSubDomains; preload",
				"x-frame-options": "DENY",
				"x-content-type-options": "nosniff",
				"referrer-policy": "strict-origin-when-cross-origin",
				"access-control-allow-origin": "*",
				"access-control-allow-credentials": "true",
				server: "nginx",
			}),
			htmlHeadSnippet:
				"<html><head><title>Test</title></head><body>Test</body></html>",
		});

		const report = analyzeAndScore(fetchResult);
		expect(report.fingerprints.corsWarning).toBeDefined();
		expect(report.fingerprints.corsWarning).toContain("Dangerous CORS");
	});

	it("handles HTTP served (0 HTTPS score)", () => {
		const fetchResult = createMockFetchResult({
			finalUrl: "http://example.com/",
			finalHeaders: createHeaders({
				"content-type": "text/html; charset=utf-8",
				"content-security-policy": "default-src 'self'; script-src 'self'",
				"x-frame-options": "DENY",
				"x-content-type-options": "nosniff",
				"referrer-policy": "strict-origin-when-cross-origin",
				server: "nginx",
			}),
			hops: [
				{
					url: "http://example.com/",
					status: 200,
					location: null,
					headers: createHeaders({
						"content-type": "text/html; charset=utf-8",
						"content-security-policy": "default-src 'self'; script-src 'self'",
						"x-frame-options": "DENY",
						"x-content-type-options": "nosniff",
						"referrer-policy": "strict-origin-when-cross-origin",
						server: "nginx",
					}),
					hasHsts: false,
					setsCookieOverHttp: false,
				},
			],
			htmlHeadSnippet:
				"<html><head><title>Test</title></head><body>Test</body></html>",
		});

		const report = analyzeAndScore(fetchResult);
		const httpsFinding = report.findings.find(
			(f: Finding) => f.title === "HTTPS & Redirect Hygiene",
		);
		expect(httpsFinding!.points).toBe(0);
		expect(report.score).toBeLessThan(85); // Can't be A+ without HTTPS
	});

	it("penalizes -5 for redirect hop leaking cookies over HTTP", () => {
		const fetchResult = createMockFetchResult({
			finalHeaders: createHeaders({
				"content-type": "text/html; charset=utf-8",
				"content-security-policy": "default-src 'self'; script-src 'self'",
				"strict-transport-security":
					"max-age=31536000; includeSubDomains; preload",
				"x-frame-options": "DENY",
				"x-content-type-options": "nosniff",
				"referrer-policy": "strict-origin-when-cross-origin",
				server: "nginx",
			}),
			hops: [
				{
					url: "http://example.com/", // HTTP hop
					status: 301,
					location: "https://example.com/",
					headers: createHeaders({
						"set-cookie": "session=abc", // No Secure flag
					}),
					hasHsts: false,
					setsCookieOverHttp: true, // Leaks cookie over HTTP
				},
				{
					url: "https://example.com/",
					status: 200,
					location: null,
					headers: createHeaders({
						"content-type": "text/html; charset=utf-8",
						"content-security-policy": "default-src 'self'; script-src 'self'",
						"strict-transport-security":
							"max-age=31536000; includeSubDomains; preload",
						"x-frame-options": "DENY",
						"x-content-type-options": "nosniff",
						"referrer-policy": "strict-origin-when-cross-origin",
						server: "nginx",
					}),
					hasHsts: true,
					setsCookieOverHttp: false,
				},
			],
			htmlHeadSnippet:
				"<html><head><title>Test</title></head><body>Test</body></html>",
		});

		const report = analyzeAndScore(fetchResult);
		const httpsFinding = report.findings.find(
			(f: Finding) => f.title === "HTTPS & Redirect Hygiene",
		);
		expect(httpsFinding!.points).toBe(10); // 15 - 5 = 10
	});

	it("generates safeNextStep with prioritized guidance", () => {
		// Test meta trap priority
		const fetchResult1 = createMockFetchResult({
			finalHeaders: createHeaders({
				"content-type": "text/html; charset=utf-8",
				"content-security-policy": "default-src 'self'; script-src 'self'",
				"x-frame-options": "DENY",
				"x-content-type-options": "nosniff",
				"referrer-policy": "strict-origin-when-cross-origin",
				server: "nginx",
			}),
			htmlHeadSnippet:
				'<html><head><title>Test</title><meta http-equiv="Strict-Transport-Security" content="max-age=31536000"></head><body>Test</body></html>',
		});

		const report1 = analyzeAndScore(fetchResult1);
		expect(report1.safeNextStep).toContain("Critical: Remove HSTS");
		expect(report1.safeNextStep).toContain("<meta http-equiv>");

		// Test zero-breakage headers priority
		const fetchResult2 = createMockFetchResult({
			finalHeaders: createHeaders({
				"content-type": "text/html; charset=utf-8",
				"content-security-policy": "default-src 'self'; script-src 'self'",
				server: "nginx",
			}),
			htmlHeadSnippet:
				"<html><head><title>Test</title></head><body>Test</body></html>",
		});

		const report2 = analyzeAndScore(fetchResult2);
		expect(report2.safeNextStep).toContain("zero-breakage");
	});

	it("clamps final score to 0-100", () => {
		// Create a scenario with many penalties
		const fetchResult = createMockFetchResult({
			finalHeaders: createHeaders({
				"content-type": "text/html; charset=utf-8",
				"content-security-policy":
					"default-src 'self'; script-src 'unsafe-inline'", // Decorative
				"x-xss-protection": "1; mode=block", // -5
				server: "nginx/1.24", // Version leak
			}),
			hops: [
				{
					url: "http://example.com/",
					status: 301,
					location: "https://example.com/",
					headers: createHeaders({
						"set-cookie": "session=abc", // Leaks over HTTP
					}),
					hasHsts: false,
					setsCookieOverHttp: true,
				},
				{
					url: "https://example.com/",
					status: 200,
					location: null,
					headers: createHeaders({
						"content-type": "text/html; charset=utf-8",
						"content-security-policy":
							"default-src 'self'; script-src 'unsafe-inline'",
						"x-xss-protection": "1; mode=block",
						server: "nginx/1.24",
					}),
					hasHsts: false,
					setsCookieOverHttp: false,
				},
			],
			htmlHeadSnippet:
				'<html><head><title>Test</title><meta http-equiv="Strict-Transport-Security" content="max-age=31536000"><meta http-equiv="X-Frame-Options" content="DENY"><meta http-equiv="Content-Security-Policy" content="default-src \'self\'"></head><body>Test</body></html>',
		});

		const report = analyzeAndScore(fetchResult);
		expect(report.score).toBeGreaterThanOrEqual(0);
		expect(report.score).toBeLessThanOrEqual(100);
	});
});

// ============================================================================
// Batch A regression tests — CSP analyzer (tab/case/first-wins parsing)
// ============================================================================

describe("Batch A — CSP analyzer token & directive parsing", () => {
	it("treats tab-separated unsafe tokens as decorative (script-src\\t'unsafe-inline')", () => {
		const headers = createHeaders({
			"content-security-policy":
				"default-src 'self'; script-src\t'unsafe-inline'",
		});
		const result = analyzeCsp(headers);
		expect(result.isDecorative).toBe(true);
		expect(result.score).toBe(8);
	});

	it("treats uppercase 'Unsafe-Eval' as unsafe (case-insensitive token match)", () => {
		const headers = createHeaders({
			"content-security-policy":
				"default-src 'self'; script-src 'self' 'Unsafe-Eval'",
		});
		const result = analyzeCsp(headers);
		expect(result.isDecorative).toBe(true);
		expect(result.score).toBe(8);
	});

	it("applies browser first-wins for duplicate script-src directives", () => {
		// First script-src is strong ('self'), second is unsafe. Browsers use
		// the first directive, so the CSP must score 25 (strong), not 8.
		const headers = createHeaders({
			"content-security-policy": ["script-src 'self'", "script-src 'unsafe-inline'"],
		});
		const result = analyzeCsp(headers);
		expect(result.isDecorative).toBe(false);
		expect(result.score).toBe(25);
	});
});

// ============================================================================
// Batch A regression tests — scoring (XCTO, cookie flags, referrer policy, penalties)
// ============================================================================

function strongHeaders(xcto?: string, referrerPolicy?: string, setCookie?: string | string[]) {
	return createHeaders({
		"content-type": "text/html; charset=utf-8",
		"content-security-policy":
			"default-src 'self'; script-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'",
		"strict-transport-security": "max-age=31536000; includeSubDomains; preload",
		"x-frame-options": "DENY",
		...(xcto === undefined ? {} : { "x-content-type-options": xcto }),
		...(referrerPolicy === undefined ? {} : { "referrer-policy": referrerPolicy }),
		...(setCookie === undefined ? {} : { "set-cookie": setCookie }),
		server: "nginx",
	});
}

describe("Batch A — X-Content-Type-Options exact nosniff", () => {
	it("awards 10 for exact nosniff (any case)", () => {
		const report = analyzeAndScore(
			createMockFetchResult({ finalHeaders: strongHeaders("NOSNIFF") }),
		);
		const finding = report.findings.find(
			(f) => f.title === "X-Content-Type-Options: nosniff",
		);
		expect(finding!.points).toBe(10);
	});

	it("awards 0 for malformed nosniff! (substring match must NOT pass)", () => {
		const report = analyzeAndScore(
			createMockFetchResult({ finalHeaders: strongHeaders("nosniff!") }),
		);
		const finding = report.findings.find(
			(f) => f.title === "X-Content-Type-Options: nosniff",
		);
		expect(finding!.points).toBe(0);
		expect(finding!.observed).toContain('Present but not "nosniff"');
	});

	it("awards 0 when X-Content-Type-Options is missing", () => {
		const report = analyzeAndScore(
			createMockFetchResult({ finalHeaders: strongHeaders(undefined) }),
		);
		const finding = report.findings.find(
			(f) => f.title === "X-Content-Type-Options: nosniff",
		);
		expect(finding!.points).toBe(0);
		expect(finding!.observed).toBe("Missing");
	});
});

describe("Batch A — cookie flag parsing (value substring false positives)", () => {
	it("does not treat cookie value 'secure=1' as the Secure attribute", () => {
		const report = analyzeAndScore(
			createMockFetchResult({
				finalHeaders: strongHeaders(
					"nosniff",
					"strict-origin-when-cross-origin",
					"secure=1; SameSite=Lax; Path=/",
				),
			}),
		);
		const cookie = report.cookies.find((c) => c.name === "secure");
		expect(cookie).toBeDefined();
		expect(cookie!.secure).toBe(false);
		expect(cookie!.httpOnly).toBe(false);
		expect(cookie!.sameSite).toBe("lax");
	});

	it("does not treat cookie value 'sid=httponly' as the HttpOnly attribute", () => {
		const report = analyzeAndScore(
			createMockFetchResult({
				finalHeaders: strongHeaders(
					"nosniff",
					"strict-origin-when-cross-origin",
					"sid=httponly; SameSite=Lax; Path=/",
				),
			}),
		);
		const cookie = report.cookies.find((c) => c.name === "sid");
		expect(cookie).toBeDefined();
		expect(cookie!.httpOnly).toBe(false);
		expect(cookie!.secure).toBe(false);
	});
});

describe("Batch A — Referrer-Policy parsing & penalty", () => {
	it("penalizes empty Referrer-Policy (score 5/10, no cookies)", () => {
		const report = analyzeAndScore(
			createMockFetchResult({
				finalHeaders: strongHeaders("nosniff", ""),
			}),
		);
		const finding = report.findings.find(
			(f) => f.title === "Cookies + Referrer-Policy",
		);
		expect(finding!.points).toBe(5);
		expect(finding!.observed).toContain("Referrer-Policy:");
	});

	it("penalizes unknown/bogus Referrer-Policy (score 5/10, no cookies)", () => {
		const report = analyzeAndScore(
			createMockFetchResult({
				finalHeaders: strongHeaders("nosniff", "bogus-policy"),
			}),
		);
		const finding = report.findings.find(
			(f) => f.title === "Cookies + Referrer-Policy",
		);
		expect(finding!.points).toBe(5);
		expect(finding!.observed).toContain("Referrer-Policy: bogus-policy");
	});

	it("awards 10 for safe Referrer-Policy strict-origin (no cookies)", () => {
		const report = analyzeAndScore(
			createMockFetchResult({
				finalHeaders: strongHeaders("nosniff", "strict-origin"),
			}),
		);
		const finding = report.findings.find(
			(f) => f.title === "Cookies + Referrer-Policy",
		);
		expect(finding!.points).toBe(10);
	});

	it("unsafe Referrer-Policy with safe cookie scores 5/10 and shows RP in observed", () => {
		const report = analyzeAndScore(
			createMockFetchResult({
				finalHeaders: strongHeaders(
					"nosniff",
					"unsafe-url",
					"session=abc; HttpOnly; Secure; SameSite=Lax",
				),
			}),
		);
		const finding = report.findings.find(
			(f) => f.title === "Cookies + Referrer-Policy",
		);
		expect(finding!.points).toBe(5);
		expect(finding!.observed).toContain("Referrer-Policy: unsafe-url");
		expect(finding!.observed).toContain("session");
	});
});

describe("Batch A — final score penalty math (scorer.ts:782)", () => {
	it("subtracts duplicate-header penalties from the final score (does not add them)", () => {
		const clean = createMockFetchResult({
			finalHeaders: strongHeaders("nosniff", "strict-origin-when-cross-origin"),
		});
		const cleanReport = analyzeAndScore(clean);

		const dupedHeaders = strongHeaders(
			"nosniff",
			"strict-origin-when-cross-origin",
		);
		// Add a duplicate Content-Security-Policy header → -10 penalty.
		dupedHeaders.push([
			"content-security-policy",
			"script-src 'self'",
		]);
		const duped = createMockFetchResult({ finalHeaders: dupedHeaders });
		const dupedReport = analyzeAndScore(duped);

		expect(dupedReport.penalties).toBeGreaterThan(cleanReport.penalties);
		expect(dupedReport.score).toBeLessThan(cleanReport.score);
		// Penalties must reduce, never increase, the final score.
		expect(dupedReport.score).toBeLessThanOrEqual(cleanReport.score);
	});
});
