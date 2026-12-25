/**
 * HeaderVane — CSP Studio Tests (v1.2)
 * Covers: 6 presets, deduplication, strength meter, console error parsing,
 * extension noise filtering, inline violation handling.
 */

import { describe, expect, it } from "vitest";
import {
	addCustomOrigin,
	applyPreset,
	CSP_PRESETS,
	type CspDirective,
	createInitialPolicy,
	evaluateStrength,
	getHeaderName,
	getOriginsForDirective,
	removeCustomOrigin,
	serializeCsp,
	validateOrigin,
} from "../src/client/utils/cspBuilder";
import {
	generatePatches,
	parseConsoleCspErrors,
	SAMPLE_CONSOLE_ERRORS,
} from "../src/client/utils/cspPatcher";

// ============================================================================
// CSP Builder Tests
// ============================================================================

describe("cspBuilder — Initial Policy", () => {
	it("creates policy with strict baseline", () => {
		const policy = createInitialPolicy();
		expect(policy.directives.get("default-src")).toEqual(new Set(["'self'"]));
		expect(policy.directives.get("script-src")).toEqual(new Set(["'self'"]));
		expect(policy.directives.get("object-src")).toEqual(new Set(["'none'"]));
		expect(policy.directives.get("frame-ancestors")).toEqual(
			new Set(["'none'"]),
		);
		expect(policy.mode).toBe("report-only");
		expect(policy.presets.has("strict-static")).toBe(true);
	});

	it("get returns defined sets for baseline directives", () => {
		const policy = createInitialPolicy();
		expect(policy.directives.get("default-src")).toBeDefined();
		expect(policy.directives.get("script-src")).toBeDefined();
		expect(policy.directives.get("style-src")).toBeDefined();
		expect(policy.directives.get("img-src")).toBeDefined();
		expect(policy.directives.get("connect-src")).toBeDefined();
		expect(policy.directives.get("font-src")).toBeDefined();
		expect(policy.directives.get("frame-src")).toBeDefined();
		expect(policy.directives.get("object-src")).toBeDefined();
		expect(policy.directives.get("base-uri")).toBeDefined();
		expect(policy.directives.get("frame-ancestors")).toBeDefined();
		expect(policy.directives.get("form-action")).toBeDefined();
	});

	it("serializes baseline correctly", () => {
		const policy = createInitialPolicy();
		const csp = serializeCsp(policy);
		expect(csp).toContain("default-src 'self'");
		expect(csp).toContain("script-src 'self'");
		expect(csp).toContain("object-src 'none'");
		expect(csp).toContain("frame-ancestors 'none'");
		expect(getHeaderName(policy)).toBe("Content-Security-Policy-Report-Only");
	});
});

describe("cspBuilder — 6 Curated Presets", () => {
	it("has exactly 6 presets with required fields", () => {
		expect(CSP_PRESETS).toHaveLength(6);
		for (const preset of CSP_PRESETS) {
			expect(preset.id).toBeTruthy();
			expect(preset.name).toBeTruthy();
			expect(preset.description).toBeTruthy();
			expect(preset.lastVerified).toBe("Dec 2026");
			expect(preset.adds).toBeDefined();
		}
	});

	it("preset IDs are unique", () => {
		const ids = CSP_PRESETS.map((p) => p.id);
		expect(new Set(ids).size).toBe(6);
	});

	it("applies Stripe preset correctly", () => {
		let policy = createInitialPolicy();
		policy = applyPreset(policy, "stripe", true);

		expect(policy.presets.has("stripe")).toBe(true);
		expect(policy.directives.get("script-src")).toContain(
			"https://js.stripe.com",
		);
		expect(policy.directives.get("script-src")).toContain(
			"https://hooks.stripe.com",
		);
		expect(policy.directives.get("connect-src")).toContain(
			"https://api.stripe.com",
		);
		expect(policy.directives.get("connect-src")).toContain(
			"https://m.stripe.network",
		);
		expect(policy.directives.get("frame-src")).toContain(
			"https://js.stripe.com",
		);
	});

	it("applies Google Analytics preset correctly", () => {
		let policy = createInitialPolicy();
		policy = applyPreset(policy, "google-analytics", true);

		expect(policy.directives.get("script-src")).toContain(
			"https://www.googletagmanager.com",
		);
		expect(policy.directives.get("script-src")).toContain(
			"https://www.google-analytics.com",
		);
		expect(policy.directives.get("img-src")).toContain(
			"https://www.google-analytics.com",
		);
		expect(policy.directives.get("img-src")).toContain(
			"https://stats.g.doubleclick.net",
		);
		expect(policy.directives.get("connect-src")).toContain(
			"https://www.google-analytics.com",
		);
		expect(policy.directives.get("connect-src")).toContain(
			"https://region1.google-analytics.com",
		);
	});

	it("applies Cloudflare Turnstile preset correctly", () => {
		let policy = createInitialPolicy();
		policy = applyPreset(policy, "cloudflare-turnstile", true);

		expect(policy.directives.get("script-src")).toContain(
			"https://challenges.cloudflare.com",
		);
		expect(policy.directives.get("frame-src")).toContain(
			"https://challenges.cloudflare.com",
		);
		expect(policy.directives.get("connect-src")).toContain(
			"https://challenges.cloudflare.com",
		);
	});

	it("applies YouTube Embed preset correctly", () => {
		let policy = createInitialPolicy();
		policy = applyPreset(policy, "youtube-embed", true);

		expect(policy.directives.get("script-src")).toContain(
			"https://www.youtube-nocookie.com",
		);
		expect(policy.directives.get("img-src")).toContain("https://i.ytimg.com");
		expect(policy.directives.get("frame-src")).toContain(
			"https://www.youtube-nocookie.com",
		);
	});

	it("applies Next.js preset with unsafe-inline/eval", () => {
		let policy = createInitialPolicy();
		policy = applyPreset(policy, "nextjs-react", true);

		expect(policy.directives.get("script-src")!).toContain("'unsafe-eval'");
		expect(policy.directives.get("style-src")!).toContain("'unsafe-inline'");
	});

	it("removes preset and rebuilds correctly", () => {
		let policy = createInitialPolicy();
		policy = applyPreset(policy, "stripe", true);
		policy = applyPreset(policy, "google-analytics", true);
		expect(policy.directives.get("script-src")!.size).toBeGreaterThan(2);

		policy = applyPreset(policy, "stripe", false);
		// Stripe origins should be gone, GA should remain
		expect(policy.directives.get("script-src")!).not.toContain(
			"https://js.stripe.com",
		);
		expect(policy.directives.get("script-src")!).toContain(
			"https://www.googletagmanager.com",
		);
	});

	it("does not duplicate origins when applying multiple presets with overlap", () => {
		let policy = createInitialPolicy();
		policy = applyPreset(policy, "stripe", true);
		policy = applyPreset(policy, "google-analytics", true);

		// Both presets might add to connect-src, but should not duplicate
		const connectSrc = policy.directives.get("connect-src");
		expect(connectSrc).toBeDefined();
		const uniqueConnectSrc = new Set(connectSrc!);
		expect(connectSrc!.size).toBe(uniqueConnectSrc.size);
	});
});

describe("cspBuilder — Custom Origin Editor", () => {
	it("adds valid https origin", () => {
		let policy = createInitialPolicy();
		policy = addCustomOrigin(policy, "script-src", "https://cdn.example.com");

		expect(policy.directives.get("script-src")!).toContain(
			"https://cdn.example.com",
		);
		expect(policy.customOrigins.get("script-src")!).toContain(
			"https://cdn.example.com",
		);
	});

	it("adds valid nonce", () => {
		let policy = createInitialPolicy();
		policy = addCustomOrigin(policy, "script-src", "'nonce-abc123'");

		expect(policy.directives.get("script-src")!).toContain("'nonce-abc123'");
	});

	it("adds valid hash", () => {
		let policy = createInitialPolicy();
		policy = addCustomOrigin(policy, "script-src", "'sha256-abc123'");

		expect(policy.directives.get("script-src")!).toContain("'sha256-abc123'");
	});

	it("rejects http:// origin (non-localhost)", () => {
		const policy = createInitialPolicy();
		const result = addCustomOrigin(policy, "script-src", "http://example.com");
		// Should not modify policy
		expect(result.directives.get("script-src")!).not.toContain(
			"http://example.com",
		);
	});

	it("allows http://localhost for dev", () => {
		let policy = createInitialPolicy();
		policy = addCustomOrigin(policy, "script-src", "http://localhost:3000");

		expect(policy.directives.get("script-src")!).toContain(
			"http://localhost:3000",
		);
	});

	it("validates origin correctly", () => {
		expect(validateOrigin("script-src", "https://example.com").valid).toBe(
			true,
		);
		expect(validateOrigin("script-src", "http://example.com").valid).toBe(
			false,
		);
		expect(validateOrigin("script-src", "'unsafe-inline'").valid).toBe(true);
		expect(validateOrigin("script-src", "'unsafe-inline'").warning).toContain(
			"defeats CSP",
		);
		expect(validateOrigin("script-src", "'unsafe-eval'").warning).toContain(
			"code execution",
		);
		expect(validateOrigin("script-src", "*").warning).toContain("Wildcard");
		expect(validateOrigin("script-src", "invalid").valid).toBe(false);
		expect(validateOrigin("script-src", "'nonce-abc'").valid).toBe(true);
		expect(validateOrigin("script-src", "'sha256-abc'").valid).toBe(true);
	});

	it("removes custom origin and rebuilds", () => {
		let policy = createInitialPolicy();
		policy = addCustomOrigin(policy, "script-src", "https://cdn.example.com");
		expect(policy.directives.get("script-src")!).toContain(
			"https://cdn.example.com",
		);

		policy = removeCustomOrigin(
			policy,
			"script-src",
			"https://cdn.example.com",
		);
		expect(policy.directives.get("script-src")!).not.toContain(
			"https://cdn.example.com",
		);
		expect(policy.customOrigins.get("script-src")).toBeUndefined();
	});
});

describe("cspBuilder — Deduplication", () => {
	it("does not duplicate baseline values when adding preset", () => {
		let policy = createInitialPolicy();
		// Baseline already has 'self' for script-src
		policy = applyPreset(policy, "strict-static", true); // no adds
		const scriptSrc = policy.directives.get("script-src")!;
		expect([...scriptSrc].filter((v) => v === "'self'")).toHaveLength(1);
	});

	it("does not duplicate when same origin from multiple presets", () => {
		let policy = createInitialPolicy();
		policy = applyPreset(policy, "stripe", true);
		policy = applyPreset(policy, "google-analytics", true);

		const scriptSrc = policy.directives.get("script-src")!;
		const unique = new Set(scriptSrc);
		expect(scriptSrc.size).toBe(unique.size);
	});

	it("getOriginsForDirective marks sources correctly", () => {
		let policy = createInitialPolicy();
		policy = applyPreset(policy, "stripe", true);
		policy = addCustomOrigin(policy, "script-src", "https://custom.com");

		const origins = getOriginsForDirective(policy, "script-src");
		const sources = origins.map((o) => o.source);
		expect(sources).toContain("baseline"); // 'self'
		expect(sources).toContain("preset"); // stripe origins
		expect(sources).toContain("custom"); // custom origin
	});
});

describe("cspBuilder — Strength Meter", () => {
	it("rates strict baseline as Strong", () => {
		const policy = createInitialPolicy();
		const strength = evaluateStrength(policy);
		expect(strength.level).toBe("strong");
		expect(strength.label).toBe("Strong");
		expect(strength.color).toBe("pass");
	});

	it("rates unsafe-inline in script-src as Weak", () => {
		let policy = createInitialPolicy();
		policy = addCustomOrigin(policy, "script-src", "'unsafe-inline'");
		const strength = evaluateStrength(policy);
		expect(strength.level).toBe("weak");
		expect(strength.label).toBe("Decorative / Weak");
		expect(strength.color).toBe("critical");
		expect(strength.reasons.some((r) => r.includes("unsafe-inline"))).toBe(
			true,
		);
	});

	it("rates unsafe-eval as Weak", () => {
		let policy = createInitialPolicy();
		policy = addCustomOrigin(policy, "script-src", "'unsafe-eval'");
		const strength = evaluateStrength(policy);
		expect(strength.level).toBe("weak");
		expect(strength.reasons.some((r) => r.includes("unsafe-eval"))).toBe(true);
	});

	it("rates wildcard * as Weak", () => {
		let policy = createInitialPolicy();
		policy = addCustomOrigin(policy, "script-src", "*");
		const strength = evaluateStrength(policy);
		expect(strength.level).toBe("weak");
		expect(strength.reasons.some((r) => r.includes("Wildcard"))).toBe(true);
	});

	it("rates http:// origin as Moderate or Weak", () => {
		const policy = createInitialPolicy();
		// Directly add http:// origin to bypass validation (testing strength meter, not validation)
		const set = new Set(policy.directives.get("script-src")!);
		set.add("http://insecure.com");
		policy.directives.set("script-src", set);
		const strength = evaluateStrength(policy);
		expect(strength.level).not.toBe("strong");
		expect(strength.reasons.some((r) => r.includes("Insecure http"))).toBe(
			true,
		);
	});

	it("penalizes missing frame-ancestors none", () => {
		const policy = createInitialPolicy();
		// Remove frame-ancestors
		policy.directives.set("frame-ancestors", new Set(["'self'"]));
		const strength = evaluateStrength(policy);
		expect(strength.reasons.some((r) => r.includes("frame-ancestors"))).toBe(
			true,
		);
	});

	it("penalizes missing object-src none", () => {
		const policy = createInitialPolicy();
		policy.directives.set("object-src", new Set(["'self'"]));
		const strength = evaluateStrength(policy);
		expect(strength.reasons.some((r) => r.includes("object-src"))).toBe(true);
	});

	it("penalizes many external origins", () => {
		let policy = createInitialPolicy();
		for (let i = 0; i < 12; i++) {
			policy = addCustomOrigin(
				policy,
				"script-src",
				`https://cdn${i}.example.com`,
			);
		}
		const strength = evaluateStrength(policy);
		expect(strength.reasons.some((r) => r.includes("external origins"))).toBe(
			true,
		);
	});
});

describe("cspBuilder — Mode Toggle", () => {
	it("defaults to report-only", () => {
		const policy = createInitialPolicy();
		expect(policy.mode).toBe("report-only");
		expect(getHeaderName(policy)).toBe("Content-Security-Policy-Report-Only");
	});

	it("switches to enforce", () => {
		const policy = { ...createInitialPolicy(), mode: "enforce" as const };
		expect(getHeaderName(policy)).toBe("Content-Security-Policy");
	});
});

// ============================================================================
// CSP Patcher Tests
// ============================================================================

describe("cspPatcher — Chrome Console Error Parsing", () => {
	it("parses script-src violation", () => {
		const input = `Refused to load the script 'https://apis.google.com/js/platform.js' because it violates the following Content Security Policy directive: "script-src 'self'".`;
		const result = parseConsoleCspErrors(input);

		expect(result.violations).toHaveLength(1);
		expect(result.violations[0]!.directive).toBe("script-src");
		expect(result.violations[0]!.blockedOrigin).toBe("https://apis.google.com");
		expect(result.violations[0]!.browser).toBe("chrome");
		expect(result.violations[0]!.isInline).toBe(false);
	});

	it("parses style-src inline violation", () => {
		const input = `Refused to apply inline style because it violates the following Content Security Policy directive: "style-src 'self'". Either the 'unsafe-inline' keyword, a hash ('sha256-...'), or a nonce ('nonce-...') is required to enable inline execution.`;
		const result = parseConsoleCspErrors(input);

		expect(result.violations).toHaveLength(1);
		expect(result.violations[0]!.directive).toBe("style-src");
		expect(result.violations[0]!.isInline).toBe(true);
		expect(result.violations[0]!.inlineType).toBe("style");
		expect(result.violations[0]!.inlineAdvice).toContain("nonce");
	});

	it("parses script-src inline violation", () => {
		const input = `Refused to execute inline script because it violates the following Content Security Policy directive: "script-src 'self'". Either the 'unsafe-inline' keyword, a hash ('sha256-abc123'), or a nonce ('nonce-xyz') is required to enable inline execution.`;
		const result = parseConsoleCspErrors(input);

		expect(result.violations).toHaveLength(1);
		expect(result.violations[0]!.directive).toBe("script-src");
		expect(result.violations[0]!.isInline).toBe(true);
		expect(result.violations[0]!.inlineType).toBe("script");
		expect(result.violations[0]!.inlineAdvice).toContain("nonce");
	});

	it("parses connect-src violation", () => {
		const input = `[Report Only] Refused to connect to 'https://www.google-analytics.com/collect' because it violates the following Content Security Policy directive: "connect-src 'self'".`;
		const result = parseConsoleCspErrors(input);

		expect(result.violations).toHaveLength(1);
		expect(result.violations[0]!.directive).toBe("connect-src");
		expect(result.violations[0]!.blockedOrigin).toBe(
			"https://www.google-analytics.com",
		);
		expect(result.violations[0]!.browser).toBe("safari");
	});

	it("parses frame-src violation", () => {
		const input = `Refused to frame 'https://www.youtube.com/embed/xyz' because it violates the following Content Security Policy directive: "frame-src 'self'".`;
		const result = parseConsoleCspErrors(input);

		expect(result.violations).toHaveLength(1);
		expect(result.violations[0]!.directive).toBe("frame-src");
		expect(result.violations[0]!.blockedOrigin).toBe("https://www.youtube.com");
	});

	it("parses multi-line paste", () => {
		const input = `Refused to load the script 'https://a.com/script.js' because it violates the following Content Security Policy directive: "script-src 'self'".
Refused to connect to 'https://b.com/api' because it violates the following Content Security Policy directive: "connect-src 'self'".`;
		const result = parseConsoleCspErrors(input);

		expect(result.violations).toHaveLength(2);
		expect(result.violations[0]!.directive).toBe("script-src");
		expect(result.violations[1]!.directive).toBe("connect-src");
	});
});

describe("cspPatcher — Firefox Console Error Parsing", () => {
	it("parses Firefox format", () => {
		const input = `Content Security Policy: The page's settings blocked the loading of a resource at "https://cdn.example.com/script.js" ("script-src")`;
		const result = parseConsoleCspErrors(input);

		expect(result.violations).toHaveLength(1);
		expect(result.violations[0]!.directive).toBe("script-src");
		expect(result.violations[0]!.blockedOrigin).toBe("https://cdn.example.com");
		expect(result.violations[0]!.browser).toBe("firefox");
	});
});

describe("cspPatcher — Safari Console Error Parsing", () => {
	it("parses Safari Report Only format", () => {
		const input = `[Report Only] Refused to load the script 'https://cdn.example.com/script.js' because it violates the following Content Security Policy directive: "script-src 'self'".`;
		const result = parseConsoleCspErrors(input);

		expect(result.violations).toHaveLength(1);
		expect(result.violations[0]!.browser).toBe("safari");
	});
});

describe("cspPatcher — Extension Noise Filtering", () => {
	it("filters chrome-extension:// URLs", () => {
		const input = `Refused to load the script 'chrome-extension://abcdefghijklmnop/extension.js' because it violates the following Content Security Policy directive: "script-src 'self'".`;
		const result = parseConsoleCspErrors(input);

		expect(result.violations).toHaveLength(0);
		expect(result.extensionNoise).toHaveLength(1);
		expect(result.filteredCount).toBe(1);
		expect(result.summary).toContain("extension noise");
	});

	it("filters moz-extension:// URLs", () => {
		const input = `Refused to apply inline style because it violates the following Content Security Policy directive: "style-src 'self'". moz-extension://xyz123/content.css`;
		const result = parseConsoleCspErrors(input);

		expect(result.violations).toHaveLength(0);
		expect(result.extensionNoise).toHaveLength(1);
	});

	it("filters safari-extension:// URLs", () => {
		const input = `[Report Only] Refused to execute inline script because it violates the following Content Security Policy directive: "script-src 'self'". safari-web-extension://com.example.extension/script.js`;
		const result = parseConsoleCspErrors(input);

		expect(result.violations).toHaveLength(0);
		expect(result.extensionNoise).toHaveLength(1);
	});

	it("filters multiple extension types", () => {
		const input = `Refused to load the script 'chrome-extension://aaa/script.js' because it violates the following Content Security Policy directive: "script-src 'self'".
Refused to load the script 'moz-extension://bbb/script.js' because it violates the following Content Security Policy directive: "script-src 'self'".
Refused to load the script 'safari-extension://ccc/script.js' because it violates the following Content Security Policy directive: "script-src 'self'".`;
		const result = parseConsoleCspErrors(input);

		expect(result.violations).toHaveLength(0);
		expect(result.extensionNoise).toHaveLength(3);
		expect(result.filteredCount).toBe(3);
	});

	it("does NOT filter legitimate origins that look similar", () => {
		const input = `Refused to load the script 'https://chrome-extension.example.com/script.js' because it violates the following Content Security Policy directive: "script-src 'self'".`;
		const result = parseConsoleCspErrors(input);

		expect(result.violations).toHaveLength(1);
		expect(result.extensionNoise).toHaveLength(0);
	});
});

describe("cspPatcher — Deduplication", () => {
	it("deduplicates same directive + origin", () => {
		const input = `Refused to load the script 'https://cdn.example.com/script.js' because it violates the following Content Security Policy directive: "script-src 'self'".
Refused to load the script 'https://cdn.example.com/other.js' because it violates the following Content Security Policy directive: "script-src 'self'".`;
		const result = parseConsoleCspErrors(input);

		expect(result.violations).toHaveLength(1);
	});

	it("keeps different directives separate", () => {
		const input = `Refused to load the script 'https://cdn.example.com/script.js' because it violates the following Content Security Policy directive: "script-src 'self'".
Refused to connect to 'https://cdn.example.com/api' because it violates the following Content Security Policy directive: "connect-src 'self'".`;
		const result = parseConsoleCspErrors(input);

		expect(result.violations).toHaveLength(2);
	});
});

describe("cspPatcher — Patch Generation", () => {
	it("generates patches for external origins", () => {
		const input = `Refused to load the script 'https://cdn.example.com/script.js' because it violates the following Content Security Policy directive: "script-src 'self'".
Refused to connect to 'https://api.example.com/data' because it violates the following Content Security Policy directive: "connect-src 'self'".`;
		const result = parseConsoleCspErrors(input);
		const patches = generatePatches(result.violations);

		expect(patches).toHaveLength(2);
		expect(patches[0]!.directive).toBe("script-src");
		expect(patches[0]!.origin).toBe("https://cdn.example.com");
		expect(patches[0]!.isInline).toBe(false);
		expect(patches[1]!.directive).toBe("connect-src");
		expect(patches[1]!.origin).toBe("https://api.example.com");
	});

	it("generates inline advice for inline violations (not unsafe-inline)", () => {
		const input = `Refused to execute inline script because it violates the following Content Security Policy directive: "script-src 'self'". Either the 'unsafe-inline' keyword, a hash ('sha256-abc123'), or a nonce ('nonce-xyz') is required to enable inline execution.`;
		const result = parseConsoleCspErrors(input);
		const patches = generatePatches(result.violations);

		expect(patches).toHaveLength(1);
		expect(patches[0]!.isInline).toBe(true);
		expect(patches[0]!.inlineAdvice).toContain("nonce");
		expect(patches[0]!.reason).toContain("nonce/hash instead");
	});

	it("deduplicates patches by directive+origin", () => {
		const input = `Refused to load the script 'https://cdn.example.com/script.js' because it violates the following Content Security Policy directive: "script-src 'self'".
Refused to load the script 'https://cdn.example.com/other.js' because it violates the following Content Security Policy directive: "script-src 'self'".`;
		const result = parseConsoleCspErrors(input);
		const patches = generatePatches(result.violations);

		expect(patches).toHaveLength(1);
	});
});

describe("cspPatcher — Sample Errors", () => {
	it("parses the built-in sample errors", () => {
		const result = parseConsoleCspErrors(SAMPLE_CONSOLE_ERRORS);

		// Should have actionable violations
		expect(result.violations.length).toBeGreaterThan(0);
		// Should have filtered extension noise
		expect(result.filteredCount).toBeGreaterThan(0);
		// Should have summary
		expect(result.summary).toBeTruthy();
	});
});

// ============================================================================
// Integration Tests
// ============================================================================

describe("cspStudio — Integration", () => {
	it("applies patches from patcher to builder", () => {
		// Simulate patcher finding violations
		const input = `Refused to load the script 'https://cdn.example.com/script.js' because it violates the following Content Security Policy directive: "script-src 'self'".`;
		const result = parseConsoleCspErrors(input);
		const patches = generatePatches(result.violations);

		// Apply to builder
		let policy = createInitialPolicy();
		for (const patch of patches) {
			if (!patch.isInline) {
				policy = addCustomOrigin(
					policy,
					patch.directive as CspDirective,
					patch.origin,
				);
			}
		}

		expect(policy.directives.get("script-src")!).toContain(
			"https://cdn.example.com",
		);
	});

	it("builder + patcher round-trip: preset + patch", () => {
		let policy = createInitialPolicy();
		policy = applyPreset(policy, "stripe", true);

		// Patcher finds additional origin
		const input = `Refused to connect to 'https://api.newservice.com/v1' because it violates the following Content Security Policy directive: "connect-src 'self'".`;
		const result = parseConsoleCspErrors(input);
		const patches = generatePatches(result.violations);

		for (const patch of patches) {
			if (!patch.isInline) {
				policy = addCustomOrigin(
					policy,
					patch.directive as CspDirective,
					patch.origin,
				);
			}
		}

		// Should have Stripe origins + new service
		expect(policy.directives.get("connect-src")!).toContain(
			"https://api.stripe.com",
		);
		expect(policy.directives.get("connect-src")!).toContain(
			"https://api.newservice.com",
		);
	});
});

// ============================================================================
// Batch A regression tests — cspBuilder security fixes
// ============================================================================

describe("Batch A — cspBuilder origin validation", () => {
	it("rejects http://localhost.evil.com (prefix match must not allow subdomains)", () => {
		expect(validateOrigin("script-src", "http://localhost.evil.com").valid).toBe(false);
		expect(validateOrigin("script-src", "http://localhost.evil.com").error).toContain("Insecure http");
	});

	it("allows exact http://localhost for dev", () => {
		expect(validateOrigin("script-src", "http://localhost").valid).toBe(true);
		expect(validateOrigin("script-src", "http://localhost:3000").valid).toBe(true);
	});

	it("rejects semicolon/directive injection in origin value", () => {
		expect(
			validateOrigin("script-src", "https://example.com/; script-src *").valid,
		).toBe(false);
		expect(
			validateOrigin("script-src", "https://example.com/; script-src *").error,
		).toContain("semicolon");
	});

	it("rejects newline injection in origin value", () => {
		expect(
			validateOrigin("script-src", "https://example.com\nscript-src *").valid,
		).toBe(false);
	});
});

describe("Batch A — cspBuilder custom-origin survival", () => {
	it("custom origins survive disabling a preset (applyPreset enable=false)", () => {
		let policy = createInitialPolicy();
		policy = addCustomOrigin(policy, "script-src", "https://custom.example.com");
		policy = applyPreset(policy, "stripe", true);
		policy = applyPreset(policy, "google-analytics", true);
		expect(policy.directives.get("script-src")!).toContain("https://custom.example.com");

		policy = applyPreset(policy, "stripe", false);
		// Disabling stripe must NOT wipe the custom origin
		expect(policy.directives.get("script-src")!).toContain("https://custom.example.com");
		// Stripe origins should be gone
		expect(policy.directives.get("script-src")!).not.toContain("https://js.stripe.com");
	});

	it("removing one custom origin does not wipe other custom origins", () => {
		let policy = createInitialPolicy();
		policy = addCustomOrigin(policy, "script-src", "https://custom-a.example.com");
		policy = addCustomOrigin(policy, "script-src", "https://custom-b.example.com");
		policy = addCustomOrigin(policy, "connect-src", "https://api.custom.example.com");

		policy = removeCustomOrigin(policy, "script-src", "https://custom-a.example.com");
		// custom-b must survive; custom-a removed
		expect(policy.directives.get("script-src")!).toContain("https://custom-b.example.com");
		expect(policy.directives.get("script-src")!).not.toContain("https://custom-a.example.com");
		// connect-src custom origin must survive too
		expect(policy.directives.get("connect-src")!).toContain("https://api.custom.example.com");
	});
});
