/**
 * HeaderVane — Exporter Tests
 * Tests AI Prompt, VAPT Markdown, and JSON exporters.
 */

import { describe, expect, it } from "vitest";
import {
	type AiPromptOptions,
	generateAiPrompt,
	generateExportFilename,
	generateJsonExport,
	generateShareUrl,
	generateVaptMarkdown,
} from "../src/client/utils/exporters";
import type { ScanReport } from "../src/worker/types";

function createMockReport(overrides: Partial<ScanReport> = {}): ScanReport {
	const baseReport: ScanReport = {
		scannedUrl: "https://example.com",
		finalUrl: "https://example.com",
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
				url: "https://example.com",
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

describe("Exporters — AI Prompt", () => {
	const report = createMockReport();
	const options: AiPromptOptions = {
		stack: "cloudflare",
		cspMode: "report-only",
		hstsStage: 1,
	};

	it("generates structured markdown prompt", () => {
		const prompt = generateAiPrompt(report, options);
		expect(prompt).toContain("# HeaderVane — AI Agent Fix Prompt");
		expect(prompt).toContain("Target URL:");
		expect(prompt).toContain("Grade & Score:");
		expect(prompt).toContain("Failing / Weak Critical Headers");
		expect(prompt).toContain("<meta http-equiv> Traps");
		expect(prompt).toContain("CSP Quality Issues");
		expect(prompt).toContain("Duplicate / Conflicting Headers");
		expect(prompt).toContain("Cookie / Referrer-Policy Issues");
		expect(prompt).toContain("Selected Stack & Safe Rollout Constraints");
		expect(prompt).toContain("Verification Checklist");
	});

	it("includes target URL and grade", () => {
		const prompt = generateAiPrompt(report, options);
		expect(prompt).toContain("https://example.com");
		expect(prompt).toContain("B / 72");
		expect(prompt).toContain("Critical: 58/85");
		expect(prompt).toContain("Hardening: 10/15");
	});

	it("includes stack and safe rollout constraints", () => {
		const prompt = generateAiPrompt(report, {
			stack: "nextjs",
			cspMode: "enforce",
			hstsStage: 3,
		});
		expect(prompt).toContain("Next.js (next.config.ts)");
		expect(prompt).toContain("Enforce (Production)");
		expect(prompt).toContain(
			"Stage 3 — 31536000s (1 year + includeSubDomains + preload, Production)",
		);
	});

	it("includes failing headers with points", () => {
		const prompt = generateAiPrompt(report, options);
		expect(prompt).toContain("HSTS (Strict-Transport-Security)");
		expect(prompt).toContain("0/15");
		expect(prompt).toContain("Content-Security-Policy Quality");
		expect(prompt).toContain("8/25");
	});

	it("includes meta traps", () => {
		const prompt = generateAiPrompt(report, options);
		expect(prompt).toContain("Content-Security-Policy");
		expect(prompt).toContain("Browsers ignore CSP in <meta> tags");
	});

	it("includes CSP issues", () => {
		const prompt = generateAiPrompt(report, options);
		expect(prompt).toContain(
			"script-src allows unsafe-inline (decorative CSP)",
		);
	});

	it("includes duplicate headers", () => {
		const prompt = generateAiPrompt(report, options);
		expect(prompt).toContain("X-Frame-Options");
		expect(prompt).toContain("2 copies");
	});

	it("includes cookie issues", () => {
		const prompt = generateAiPrompt(report, options);
		expect(prompt).toContain("session");
		expect(prompt).toContain("Missing Secure flag");
	});

	it("includes verification checklist with 10 items", () => {
		const prompt = generateAiPrompt(report, options);
		const checklistItems = prompt.match(/\d+\.\s\*\*[^*]+\*\*/g) || [];
		expect(checklistItems.length).toBeGreaterThanOrEqual(10);
	});

	it("includes WAF hold notice when grade is HOLD", () => {
		const wafReport = createMockReport({
			grade: "HOLD",
			waf: {
				detected: true,
				provider: "Cloudflare",
				reason: "cf-mitigated: challenge",
				status: 403,
			},
		});
		const prompt = generateAiPrompt(wafReport, options);
		expect(prompt).toContain("WAF/Bot Challenge Detected (Grade: HOLD)");
		expect(prompt).toContain("Cloudflare");
		expect(prompt).toContain("403");
	});

	it("no WAF notice when grade is not HOLD", () => {
		const prompt = generateAiPrompt(report, options);
		expect(prompt).not.toContain("WAF/Bot Challenge Detected");
	});

	it("report-only CSP mode shows Report-Only in constraints", () => {
		const prompt = generateAiPrompt(report, {
			...options,
			cspMode: "report-only",
		});
		expect(prompt).toContain("Report-Only (Safe Default)");
		expect(prompt).toContain("Content-Security-Policy-Report-Only");
	});

	it("enforce CSP mode shows Enforce in constraints", () => {
		const prompt = generateAiPrompt(report, { ...options, cspMode: "enforce" });
		expect(prompt).toContain("Enforce (Production)");
		expect(prompt).toContain("Content-Security-Policy");
		expect(prompt).not.toContain("Content-Security-Policy-Report-Only");
	});
});

describe("Exporters — VAPT Markdown", () => {
	const report = createMockReport();

	it("generates complete VAPT markdown report", () => {
		const markdown = generateVaptMarkdown(report);
		expect(markdown).toContain("# HeaderVane VAPT Report");
		expect(markdown).toContain("Executive Summary");
		expect(markdown).toContain("Scope & Timestamp");
		expect(markdown).toContain("Redirect Chain");
		expect(markdown).toContain("Findings Table");
		expect(markdown).toContain("CSP Quality & Bypass Analysis");
		expect(markdown).toContain("<meta http-equiv> Traps");
		expect(markdown).toContain("Cookie Security & Referrer-Policy");
		expect(markdown).toContain("Reconnaissance Highlights");
		expect(markdown).toContain("Recommended Safe Rollout Configuration");
		expect(markdown).toContain("Raw Response Headers");
	});

	it("includes grade, score, and breakdown", () => {
		const markdown = generateVaptMarkdown(report);
		expect(markdown).toContain("**Grade:** B (Decent)");
		expect(markdown).toContain("**Score:** 72 / 100");
		expect(markdown).toContain("Critical Security: 58 / 85");
		expect(markdown).toContain("Hardening Bonus: 10 / 15");
		expect(markdown).toContain("Penalties: -5");
	});

	it("includes findings table with status and severity", () => {
		const markdown = generateVaptMarkdown(report);
		expect(markdown).toContain("| Header | Status | Severity | Details |");
		expect(markdown).toContain("HSTS (Strict-Transport-Security)");
		expect(markdown).toContain("❌ Fail");
		expect(markdown).toContain("Critical");
	});

	it("includes CSP analysis details", () => {
		const markdown = generateVaptMarkdown(report);
		expect(markdown).toContain("**Present:** Yes");
		expect(markdown).toContain("**Mode:** Enforce");
		expect(markdown).toContain("**Decorative CSP:** Yes");
		expect(markdown).toContain("**Score:** 8 / 25");
		expect(markdown).toContain("script-src");
		expect(markdown).toContain("'unsafe-inline'");
	});

	it("includes meta traps section", () => {
		const markdown = generateVaptMarkdown(report);
		expect(markdown).toContain("Content-Security-Policy");
		expect(markdown).toContain("Browsers ignore CSP in <meta> tags");
		expect(markdown).toContain("default-src 'self'");
	});

	it("includes cookie table", () => {
		const markdown = generateVaptMarkdown(report);
		expect(markdown).toContain(
			"| Cookie | HttpOnly | Secure | SameSite | Issues |",
		);
		expect(markdown).toContain("session");
		expect(markdown).toContain("❌");
		expect(markdown).toContain("Missing Secure flag");
	});

	it("includes recon highlights", () => {
		const markdown = generateVaptMarkdown(report);
		expect(markdown).toContain("X-Powered-By");
		expect(markdown).toContain("Express");
		expect(markdown).toContain("Server");
		expect(markdown).toContain("nginx");
		expect(markdown).toContain("Cache-Control: max-age=3600");
	});

	it("includes safe rollout stages", () => {
		const markdown = generateVaptMarkdown(report);
		expect(markdown).toContain("Stage 1 — Safe Test");
		expect(markdown).toContain("max-age=300");
		expect(markdown).toContain("Stage 2 — Staging");
		expect(markdown).toContain("max-age=604800");
		expect(markdown).toContain("Stage 3 — Production");
		expect(markdown).toContain("max-age=31536000");
		expect(markdown).toContain("preload");
		expect(markdown).toContain("Irreversible");
	});

	it("includes raw headers in code block", () => {
		const markdown = generateVaptMarkdown(report);
		expect(markdown).toContain("```");
		expect(markdown).toContain("content-type: text/html");
		expect(markdown).toContain("x-frame-options: DENY");
	});

	it("HOLD grade shows WAF notice in executive summary", () => {
		const wafReport = createMockReport({
			grade: "HOLD",
			waf: {
				detected: true,
				provider: "Cloudflare",
				reason: "cf-mitigated: challenge",
				status: 403,
			},
		});
		const markdown = generateVaptMarkdown(wafReport);
		expect(markdown).toContain("GRADING ON HOLD");
		expect(markdown).toContain("WAF/bot challenge");
		expect(markdown).toContain("Cloudflare");
	});
});

describe("Exporters — JSON Export", () => {
	const report = createMockReport();

	it("generates valid JSON", () => {
		const json = generateJsonExport(report);
		const parsed = JSON.parse(json);
		expect(parsed).toBeDefined();
		expect(parsed.scannedUrl).toBe("https://example.com");
		expect(parsed.grade).toBe("B");
		expect(parsed.score).toBe(72);
		expect(parsed.findings).toBeInstanceOf(Array);
		expect(parsed.csp).toBeDefined();
		expect(parsed.metaTraps).toBeInstanceOf(Array);
	});

	it("includes all report fields", () => {
		const json = generateJsonExport(report);
		const parsed = JSON.parse(json);
		expect(parsed.scannedUrl).toBeDefined();
		expect(parsed.finalUrl).toBeDefined();
		expect(parsed.scannedAt).toBeDefined();
		expect(parsed.durationMs).toBeDefined();
		expect(parsed.grade).toBeDefined();
		expect(parsed.score).toBeDefined();
		expect(parsed.criticalScore).toBeDefined();
		expect(parsed.hardeningScore).toBeDefined();
		expect(parsed.penalties).toBeDefined();
		expect(parsed.waf).toBeDefined();
		expect(parsed.safeNextStep).toBeDefined();
		expect(parsed.findings).toBeDefined();
		expect(parsed.csp).toBeDefined();
		expect(parsed.metaTraps).toBeDefined();
		expect(parsed.duplicateHeaders).toBeDefined();
		expect(parsed.redirects).toBeDefined();
		expect(parsed.cookies).toBeDefined();
		expect(parsed.fingerprints).toBeDefined();
		expect(parsed.rawHeaders).toBeDefined();
	});

	it("serializes dates as ISO strings", () => {
		const json = generateJsonExport(report);
		const parsed = JSON.parse(json);
		expect(typeof parsed.scannedAt).toBe("string");
		expect(parsed.scannedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);
	});
});

describe("Exporters — Filename Generation", () => {
	it("generates markdown filename with host and date", () => {
		const report = createMockReport({
			finalUrl: "https://example.com/path",
			scannedAt: "2026-12-14T10:30:00Z",
		});
		const filename = generateExportFilename(report, "md");
		expect(filename).toBe("headervane-example.com-2026-12-14.md");
	});

	it("generates json filename with host and date", () => {
		const report = createMockReport({
			finalUrl: "https://sub.example.co.uk/path",
			scannedAt: "2026-12-14T10:30:00Z",
		});
		const filename = generateExportFilename(report, "json");
		expect(filename).toBe("headervane-sub.example.co.uk-2026-12-14.json");
	});

	it("sanitizes special characters in hostname", () => {
		const report = createMockReport({
			finalUrl: "https://ex_ample.com",
			scannedAt: "2026-12-14T10:30:00Z",
		});
		const filename = generateExportFilename(report, "md");
		expect(filename).toBe("headervane-ex_ample.com-2026-12-14.md");
	});
});

describe("Exporters — Share URL", () => {
	it("generates shareable deep-link URL", () => {
		const report = createMockReport({
			scannedUrl: "https://example.com/path?query=1",
		});
		const url = generateShareUrl(report, "https://headervane.example.com");
		expect(url).toBe(
			"https://headervane.example.com/?url=https%3A%2F%2Fexample.com%2Fpath%3Fquery%3D1",
		);
	});

	it("uses window.location.origin when baseUrl not provided (in browser)", () => {
		// This test just verifies the function signature works
		const report = createMockReport({ scannedUrl: "https://example.com" });
		const url = generateShareUrl(report);
		expect(url).toContain("url=https%3A%2F%2Fexample.com");
	});
});

describe("Exporters — Edge Cases", () => {
	it("handles report with no findings gracefully", () => {
		const report = createMockReport({
			findings: [],
			metaTraps: [],
			duplicateHeaders: [],
			cookies: [],
			fingerprints: {
				infoLeaks: [],
				proxyClues: [],
				cacheControlHint: null,
				corsWarning: null,
			},
			csp: {
				present: false,
				reportOnlyOnly: false,
				isDecorative: false,
				directives: {},
				issues: [],
				score: 0,
				maxScore: 25,
			},
		});

		const aiPrompt = generateAiPrompt(report, {
			stack: "cloudflare",
			cspMode: "report-only",
			hstsStage: 1,
		});
		expect(aiPrompt).toContain("None — all critical headers passing.");

		const markdown = generateVaptMarkdown(report);
		expect(markdown).toContain("Findings Table");
	});

	it("handles report with no cookies gracefully", () => {
		const report = createMockReport({ cookies: [] });
		const markdown = generateVaptMarkdown(report);
		expect(markdown).toContain("No Set-Cookie headers on final response.");
	});

	it("handles report with no meta traps gracefully", () => {
		const report = createMockReport({ metaTraps: [] });
		const aiPrompt = generateAiPrompt(report, {
			stack: "cloudflare",
			cspMode: "report-only",
			hstsStage: 1,
		});
		expect(aiPrompt).toContain("None detected.");
	});

	it("handles report with no duplicate headers gracefully", () => {
		const report = createMockReport({ duplicateHeaders: [] });
		const aiPrompt = generateAiPrompt(report, {
			stack: "cloudflare",
			cspMode: "report-only",
			hstsStage: 1,
		});
		expect(aiPrompt).toContain("None detected.");
	});
});

describe("Exporters — Sanitization", () => {
	it("sanitizes triple backticks in raw header values in VAPT markdown", () => {
		const report = createMockReport({
			rawHeaders: [
				["content-type", "text/html"],
				["x-custom-header", "value with ```backticks``` inside"],
			],
		});
		const markdown = generateVaptMarkdown(report);
		// The backticks should be escaped in the code block
		expect(markdown).toContain("value with \\`\\`\\`backticks\\`\\`\\` inside");
		// Should not contain raw triple backticks that would break the code block
		const codeBlockMatch = markdown.match(/```([\s\S]*?)```/);
		expect(codeBlockMatch).toBeTruthy();
		if (codeBlockMatch && codeBlockMatch[1] !== undefined) {
			const codeBlockContent = codeBlockMatch[1];
			// The content should have escaped backticks
			expect(codeBlockContent).toContain("\\`\\`\\`");
			// Should not have unescaped triple backticks (which would end the code block prematurely)
			const unescapedBackticks = codeBlockContent.match(/```/g);
			expect(unescapedBackticks).toBeNull();
		}
	});

	it("sanitizes template literal markers in raw header values", () => {
		const report = createMockReport({
			rawHeaders: [
				["content-type", "text/html"],
				["x-custom-header", "value with ${template} literal"],
			],
		});
		const markdown = generateVaptMarkdown(report);
		const codeBlockMatch = markdown.match(/```([\s\S]*?)```/);
		expect(codeBlockMatch).toBeTruthy();
		if (codeBlockMatch) {
			const codeBlockContent = codeBlockMatch[1];
			expect(codeBlockContent).toContain("\\${template}");
		}
	});

	it("sanitizes meta trap values in AI prompt", () => {
		const report = createMockReport({
			metaTraps: [
				{
					header: "Content-Security-Policy",
					value: "default-src 'self' ```malicious```",
					reason: "Browsers ignore CSP in <meta> tags",
					severity: "critical",
				},
			],
		});
		const prompt = generateAiPrompt(report, {
			stack: "cloudflare",
			cspMode: "report-only",
			hstsStage: 1,
		});
		// The meta trap value should be sanitized - check for escaped backticks
		expect(prompt).toContain("malicious");
		expect(prompt).not.toContain("```malicious```");
	});

	it("sanitizes template literals in meta trap values", () => {
		const report = createMockReport({
			metaTraps: [
				{
					header: "X-Frame-Options",
					value: "DENY ${alert(1)}",
					reason: "Test",
					severity: "critical",
				},
			],
		});
		const prompt = generateAiPrompt(report, {
			stack: "cloudflare",
			cspMode: "report-only",
			hstsStage: 1,
		});
		expect(prompt).toContain("DENY");
		expect(prompt).toContain("alert(1)");
		// The ${ should be escaped to \${ in the output
		expect(prompt).toContain("\\${alert(1)}");
		// The raw template literal ${...} should not appear UNSANITIZED (without preceding backslash)
		// Check that every occurrence of ${alert(1)} is preceded by a backslash
		const rawTemplate = "$" + "{alert(1)}";
		let idx = prompt.indexOf(rawTemplate);
		while (idx !== -1) {
			// Each occurrence should be preceded by a backslash (escaped)
			expect(idx).toBeGreaterThan(0);
			expect(prompt[idx - 1]).toBe("\\");
			idx = prompt.indexOf(rawTemplate, idx + 1);
		}
	});
});

// ============================================================================
// Batch A regression tests � exporter fixes
// ============================================================================

describe("Batch A � exporters: domain, version, duplicate CSP, referrer-policy, pipe escape", () => {
	const options: AiPromptOptions = {
		stack: "cloudflare",
		cspMode: "report-only",
		hstsStage: 1,
	};

	it("uses canonical headervane.loklabs.workers.dev domain (not headervane.example.com) in AI prompt", () => {
		const prompt = generateAiPrompt(createMockReport(), options);
		expect(prompt).toContain("https://headervane.loklabs.workers.dev/");
		expect(prompt).not.toContain("headervane.example.com");
	});

	it("uses canonical headervane.loklabs.workers.dev domain in VAPT markdown", () => {
		const markdown = generateVaptMarkdown(createMockReport());
		expect(markdown).toContain("https://headervane.loklabs.workers.dev/");
		expect(markdown).not.toContain("headervane.example.com");
	});

	it("reports HeaderVane v1.2.4 tool version in VAPT markdown (not v1.0)", () => {
		const markdown = generateVaptMarkdown(createMockReport());
		expect(markdown).toContain("HeaderVane v1.2.4");
		expect(markdown).not.toContain("HeaderVane v1.0");
	});

	it("does not list Content-Security-Policy Quality under both failing and weak sections (AI prompt dedup)", () => {
		const warnCspReport = createMockReport({
			findings: [
				{
					id: "csp",
					title: "Content-Security-Policy Quality",
					category: "critical",
					severity: "warn",
					points: 8,
					maxPoints: 25,
					summary: "Decorative CSP",
					observed: "script-src 'self' 'unsafe-inline'",
				},
			],
		});
		const prompt = generateAiPrompt(warnCspReport, options);
		const cspCount = (prompt.match(/Content-Security-Policy Quality/g) || []).length;
		expect(cspCount).toBe(1);
	});

	it("VAPT shows the observed Referrer-Policy value from the Cookies + Referrer-Policy finding", () => {
		const rpReport = createMockReport({
			findings: [
				{
					id: "f6",
					title: "Cookies + Referrer-Policy",
					category: "critical",
					severity: "pass",
					points: 10,
					maxPoints: 10,
					summary: "Safe cookies + Referrer-Policy",
					observed:
						"1 cookie(s): session (HttpOnly:true, Secure:true, SameSite:lax); Referrer-Policy: strict-origin-when-cross-origin",
				},
			],
			cookies: [],
		});
		const markdown = generateVaptMarkdown(rpReport);
		expect(markdown).toContain("Referrer-Policy: strict-origin-when-cross-origin");
		expect(markdown).not.toContain(
			"Not explicitly set (browser default: strict-origin-when-cross-origin)",
		);
	});

	it("VAPT cookie table escapes pipe characters in cookie names so Markdown columns do not break", () => {
		const pipeReport = createMockReport({
			cookies: [
				{
					name: "a|b",
					httpOnly: true,
					secure: true,
					sameSite: "lax",
					hasSecurePrefix: false,
					issues: [],
				},
			],
		});
		const markdown = generateVaptMarkdown(pipeReport);
		expect(markdown).toContain("| a\\|b |");
		const dataRow = markdown
			.split("\n")
			.find((line) => line.startsWith("| a\\|b"));
		expect(dataRow).toBeDefined();
		// Structural (unescaped) pipes = 6 for a 5-column table row.
		const unescapedPipes = (dataRow!.match(/(?<!\\)\|/g) || []).length;
		expect(unescapedPipes).toBe(6);
	});

	it("AI prompt cookie section does not declare Referrer-Policy safe when it is unsafe (no cookie issues)", () => {
		const rpUnsafeReport = createMockReport({
			cookies: [
				{
					name: "session",
					httpOnly: true,
					secure: true,
					sameSite: "lax",
					hasSecurePrefix: false,
					issues: [],
				},
			],
			findings: [
				{
					id: "f6",
					title: "Cookies + Referrer-Policy",
					category: "critical",
					severity: "warn",
					points: 5,
					maxPoints: 10,
					summary: "Unsafe referrer policy",
					observed:
						"1 cookie(s): session (HttpOnly:true, Secure:true, SameSite:lax); Referrer-Policy: unsafe-url",
				},
			],
		});
		const prompt = generateAiPrompt(rpUnsafeReport, options);
		expect(prompt).toContain("Referrer-Policy: unsafe-url (unsafe or missing)");
		expect(prompt).not.toContain("Referrer-Policy is safe.");
	});
});
