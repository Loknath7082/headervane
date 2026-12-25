/**
 * HeaderVane — Export Utilities (AI Prompt, VAPT Markdown, JSON)
 * Pure functions only — safe to unit-test in a Node environment.
 */

import type { ScanReport } from "../../worker/types";
import { formatTimestamp, gradeLabel } from "./score";

/**
 * Sanitize a string for safe inclusion in AI prompts and markdown code blocks.
 * Escapes triple backticks (```) and template literal markers (${) to prevent
 * injection/confusion in generated prompts.
 */
function sanitizeForPrompt(value: string): string {
	return value.replace(/```/g, "\\`\\`\\`").replace(/\$\{/g, "\\${");
}

/** Escape Markdown table pipe characters so a cell value never breaks table columns. */
function escapeTableCell(value: string): string {
	return String(value).replace(/\|/g, "\\|");
}

export interface AiPromptOptions {
	/** Target stack for the fix */
	stack: "cloudflare" | "nextjs" | "vercel" | "nginx" | "apache" | "caddy";
	/** CSP mode: 'report-only' (default) or 'enforce' */
	cspMode: "report-only" | "enforce";
	/** HSTS stage: 1=300s, 2=604800s, 3=31536000s */
	hstsStage: 1 | 2 | 3;
}

const STACK_DISPLAY: Record<string, string> = {
	cloudflare: "Cloudflare (_headers)",
	nextjs: "Next.js (next.config.ts)",
	vercel: "Vercel (vercel.json)",
	nginx: "Nginx (nginx.conf)",
	apache: "Apache (.htaccess)",
	caddy: "Caddy (Caddyfile)",
};

const HSTS_STAGE_LABELS: Record<number, string> = {
	1: "Stage 1 — 300s (5 min, Safe Test)",
	2: "Stage 2 — 604800s (7 days, Staging/Canary)",
	3: "Stage 3 — 31536000s (1 year + includeSubDomains + preload, Production)",
};

/** Generate "Copy for AI / Agent" structured prompt */
export function generateAiPrompt(
	report: ScanReport,
	options: AiPromptOptions,
): string {
	const { stack, cspMode, hstsStage } = options;
	const stackName = STACK_DISPLAY[stack];
	const hstsLabel = HSTS_STAGE_LABELS[hstsStage];
	const cspModeLabel =
		cspMode === "report-only"
			? "Report-Only (Safe Default)"
			: "Enforce (Production)";

	const failingHeaders = report.findings
		.filter((f) => f.category === "critical" && f.severity === "critical")
		.map(
			(f) => `- **${f.title}**: ${f.summary} (${f.points}/${f.maxPoints} pts)`,
		);

	const weakHeaders = report.findings
		.filter((f) => f.category === "critical" && f.severity === "warn")
		.map(
			(f) => `- **${f.title}**: ${f.summary} (${f.points}/${f.maxPoints} pts)`,
		);

	const metaTraps = report.metaTraps.map(
		(t) => `- **${t.header}**: ${t.reason} — \`${sanitizeForPrompt(t.value)}\``,
	);

	const cspIssues = report.csp.issues.map((i) => `- ${i}`);

	const duplicateHeaders = report.duplicateHeaders.map(
		(d) => `- **${d.header}**: ${d.count} copies (conflict penalty applied)`,
	);

	const cookieIssues = report.cookies
		.flatMap((c) => c.issues.map((i) => `- **${c.name}**: ${i}`))
		.filter(Boolean);

	// Build the Cookie / Referrer-Policy section so an unsafe or missing
	// Referrer-Policy is never silently reported as "safe" (fixes A6). The
	// combined finding's observed text now carries the Referrer-Policy value.
	const cookieReferrerFinding = report.findings.find(
		(f) => f.title === "Cookies + Referrer-Policy",
	);
	const referrerObserved = cookieReferrerFinding?.observed ?? null;
	const cookieReferrerSection: string[] = [];
	if (cookieIssues.length > 0) {
		cookieReferrerSection.push(cookieIssues.join("\n"));
	}
	if (referrerObserved) {
		const rpMatch = referrerObserved.match(/Referrer-Policy:\s*(\S.*)/);
		if (rpMatch) {
			const rpValue = rpMatch[1]?.toLowerCase().trim();
			const safeRp = [
				"strict-origin",
				"strict-origin-when-cross-origin",
				"no-referrer",
			];
			if (!rpValue || rpValue === "missing" || !safeRp.includes(rpValue)) {
				cookieReferrerSection.push(
					`- Referrer-Policy: ${rpValue ?? "missing"} (unsafe or missing)`,
				);
			}
		}
	}

	const wafNote =
		report.grade === "HOLD"
			? `\n⚠️ **WAF/Bot Challenge Detected (Grade: HOLD)**\nProvider: ${report.waf.provider ?? "Unknown"}\nStatus: ${report.waf.status ?? "—"}\nSignal: ${report.waf.reason ?? "—"}\n\nThe target returned a challenge/block page. Any header score would describe the WAF, not your site. Fix the WAF configuration or scan a non-WAF endpoint first.`
			: "";

	const lines = [
		"# HeaderVane — AI Agent Fix Prompt",
		"",
		`**Target URL:** ${report.scannedUrl}`,
		`**Final URL:** ${report.finalUrl}`,
		`**Grade & Score:** ${report.grade} / ${report.score} (Critical: ${report.criticalScore}/85, Hardening: ${report.hardeningScore}/15, Penalties: -${report.penalties})`,
		`**Scanned At:** ${formatTimestamp(report.scannedAt)}`,
		`**Response Time:** ${report.durationMs} ms`,
		`**Redirect Hops:** ${Math.max(0, report.redirects.length - 1)}${wafNote}`,
		"",
		"---",
		"",
		"## 🔴 Failing / Weak Critical Headers (85 pts)",
		failingHeaders.length > 0
			? failingHeaders.join("\n")
			: "None — all critical headers passing.",
		"",
		"## 🟡 Weak Critical Headers (Needs Work)",
		weakHeaders.length > 0 ? weakHeaders.join("\n") : "None.",
		"",
		"## 🛑 <meta http-equiv> Traps (Ignored by Browsers)",
		metaTraps.length > 0 ? metaTraps.join("\n") : "None detected.",
		"",
		"## 📋 CSP Quality Issues",
		cspIssues.length > 0 ? cspIssues.join("\n") : "No CSP issues detected.",
		`CSP Status: ${report.csp.present ? (report.csp.reportOnlyOnly ? "Report-Only only" : report.csp.isDecorative ? "Decorative (unsafe-inline/eval/*)" : "Enforced & clean") : "Missing"} (${report.csp.score}/25)`,
		"",
		"## ⚠️ Duplicate / Conflicting Headers",
		duplicateHeaders.length > 0
			? duplicateHeaders.join("\n")
			: "None detected.",
		"",
		"## 🍪 Cookie / Referrer-Policy Issues",
		cookieReferrerSection.length > 0
			? cookieReferrerSection.join("\n")
			: "All cookies have HttpOnly, Secure, SameSite; Referrer-Policy is safe.",
		"",
		"---",
		"",
		"## 🎯 Selected Stack & Safe Rollout Constraints",
		`**Stack:** ${stackName}`,
		`**CSP Mode:** ${cspModeLabel} (header: \`${cspMode === "report-only" ? "Content-Security-Policy-Report-Only" : "Content-Security-Policy"}\`)`,
		`**HSTS Rollout:** ${hstsLabel}`,
		"",
		"---",
		"",
		"## ✅ Verification Checklist for the Coding Agent",
		"When implementing these fixes, verify:",
		"",
		"1. **CSP does not break existing functionality** — Test in `Report-Only` mode first, check browser console for violations before switching to `Enforce`.",
		"2. **All inline scripts/styles have nonces or hashes** — If the site uses inline `<script>` or `<style>`, either refactor to external files or add `nonce-`/`sha256-` to CSP.",
		"3. **Third-party resources are allowed** — Add required origins to `script-src`, `style-src`, `img-src`, `font-src`, `connect-src`, `frame-src` as needed.",
		"4. **HSTS staging is respected** — Do not jump to Stage 3 (preload) without confirming all subdomains serve HTTPS.",
		"5. **No duplicate headers** — Ensure only one source (CDN, framework, web server) sets each security header.",
		"6. **Remove deprecated headers** — Delete `X-XSS-Protection: 1; mode=block` if present.",
		"7. **<meta http-equiv> traps are moved to HTTP headers** — Browsers ignore security directives in `<meta>` tags.",
		"8. **Test on staging first** — Deploy to a staging/canary environment and run a full HeaderVane scan before production.",
		"9. **Verify HeaderVane self-scan still scores A+** — After changes, re-scan to confirm no regressions.",
		"10. **Document the rollout** — Note the date, stage, and any CSP violations discovered during testing.",
		"",
		"---",
		"",
		"*Generated by HeaderVane — Privacy-first HTTP Security Header Debugger*",
		`*https://headervane.loklabs.workers.dev/?url=${encodeURIComponent(report.scannedUrl)}*`,
	];

	return lines.join("\n");
}

/** Generate VAPT / Pentest Markdown Export */
export function generateVaptMarkdown(report: ScanReport): string {
	const isHold = report.grade === "HOLD";
	const redirectCount = Math.max(0, report.redirects.length - 1);
	const host = new URL(report.finalUrl).hostname;

	const lines = [
		`# HeaderVane VAPT Report — ${host}`,
		"",
		`**Scan Date:** ${formatTimestamp(report.scannedAt)}`,
		`**Target URL:** ${report.scannedUrl}`,
		`**Final URL:** ${report.finalUrl}`,
		`**Grade:** ${isHold ? "HOLD (WAF Challenge)" : report.grade} (${gradeLabel(report.grade)})`,
		`**Score:** ${report.score} / 100`,
		`  - Critical Security: ${report.criticalScore} / 85`,
		`  - Hardening Bonus: ${report.hardeningScore} / 15`,
		`  - Penalties: -${report.penalties}`,
		`**Response Time:** ${report.durationMs} ms`,
		`**Redirect Hops:** ${redirectCount}`,
		"",
		"---",
		"",
		"## Executive Summary",
		"",
		isHold
			? `⚠️ **GRADING ON HOLD** — The target returned a WAF/bot challenge (${report.waf.provider ?? "Unknown"}, HTTP ${report.waf.status ?? "—"}). The observed headers describe the WAF, not the origin application. This report reflects the challenge response only. Resolve the WAF configuration or scan a non-WAF endpoint for an accurate application-grade assessment.`
			: `The target **${host}** achieves a **${report.grade}** grade (${report.score}/100) on the HeaderVane 100-point rubric. ${report.criticalScore}/85 critical security points and ${report.hardeningScore}/15 hardening bonus points were earned, with ${report.penalties} penalty points applied.`,
		"",
		"### Key Findings",
		"",
		...report.findings
			.filter((f) => f.severity === "critical" && f.points < f.maxPoints)
			.map(
				(f) => `- **${f.title}** (${f.points}/${f.maxPoints}): ${f.summary}`,
			),
		...report.findings
			.filter((f) => f.severity === "warn")
			.map(
				(f) => `- **${f.title}** (${f.points}/${f.maxPoints}): ${f.summary}`,
			),
		...(report.metaTraps.length > 0
			? report.metaTraps.map(
					(t) => `- **<meta http-equiv="${t.header}"> Trap**: ${t.reason}`,
				)
			: []),
		...(report.duplicateHeaders.length > 0
			? report.duplicateHeaders.map(
					(d) => `- **Duplicate Header**: ${d.header} (${d.count} copies)`,
				)
			: []),
		"",
		"---",
		"",
		"## Scope & Timestamp",
		"",
		"- **Tool:** HeaderVane v1.2.4 (Privacy-first, SSRF-safe, Zero-log)",
		`- **Scan ID:** ${report.scannedAt.replace(/[-:]/g, "").replace("T", "-").split(".")[0]}-${host}`,
		"- **Methodology:** Live GET request from Cloudflare edge, manual redirect following (max 6 hops), 64KB HTML head parse for `<meta http-equiv>` trap detection, CSP quality analysis, cookie flag audit, fingerprint reconnaissance.",
		"- **No logs stored:** Scanned URLs, domains, headers, and client IPs are never logged in plaintext.",
		"",
		"---",
		"",
		"## Redirect Chain",
		"",
		report.redirects.length > 0
			? report.redirects
					.map((hop, i) => {
						const flags: string[] = [];
						if (hop.hasHsts) flags.push("HSTS");
						if (hop.setsCookieOverHttp) flags.push("⚠️ Cookie over HTTP");
						const flagStr = flags.length > 0 ? ` [${flags.join(", ")}]` : "";
						return `${i + 1}. **HTTP ${hop.status}** ${hop.url}${flagStr}${hop.location ? `\n   → Location: ${hop.location}` : ""}`;
					})
					.join("\n\n")
			: "No redirects (single request).",
		"",
		"---",
		"",
		"## Findings Table",
		"",
		"| Header | Status | Severity | Details |",
		"|--------|--------|----------|---------|",
		...report.findings.map((f) => {
			const status =
				f.points === f.maxPoints
					? "✅ Pass"
					: f.points > 0
						? "⚠️ Partial"
						: "❌ Fail";
			const severity =
				f.severity === "pass"
					? "Pass"
					: f.severity === "warn"
						? "Warning"
						: "Critical";
			const details = f.observed ? f.observed.replace(/\|/g, "\\|") : f.summary;
			return `| ${f.title} | ${status} | ${severity} | ${details} |`;
		}),
		"",
		"---",
		"",
		"## CSP Quality & Bypass Analysis",
		"",
		`- **Present:** ${report.csp.present ? "Yes" : "No"}`,
		`- **Mode:** ${report.csp.reportOnlyOnly ? "Report-Only only" : report.csp.present ? "Enforce" : "Missing"}`,
		`- **Decorative CSP:** ${report.csp.isDecorative ? "Yes (unsafe-inline/eval/*)" : "No"}`,
		`- **Score:** ${report.csp.score} / 25`,
		"",
		report.csp.directives && Object.keys(report.csp.directives).length > 0
			? [
					"### Parsed Directives",
					"",
					"| Directive | Values |",
					"|-----------|--------|",
					...Object.entries(report.csp.directives).map(
						([d, v]) => `| ${d} | ${v.join(" ") || "(no value)"} |`,
					),
					"",
				].join("\n")
			: "",
		report.csp.issues.length > 0
			? [
					"### Analyzer Notes",
					"",
					...report.csp.issues.map((i) => `- ${i}`),
					"",
				].join("\n")
			: "",
		"---",
		"",
		"## <meta http-equiv> Traps",
		"",
		report.metaTraps.length > 0
			? report.metaTraps
					.map((t) => {
						return `### ${t.header}\n\n- **Severity:** ${t.severity}\n- **Reason:** ${t.reason}\n- **Value:** \`${t.value}\`\n`;
					})
					.join("\n")
			: "No <meta http-equiv> security header traps detected. Browsers ignore security directives in `<meta>` tags — they must be delivered as HTTP response headers.",
		"",
		"---",
		"",
		"## Cookie Security & Referrer-Policy",
		"",
		report.cookies.length > 0
			? [
					"| Cookie | HttpOnly | Secure | SameSite | Issues |",
					"|--------|----------|--------|----------|--------|",
					...report.cookies.map((c) => {
						const issues = c.issues.length > 0 ? c.issues.join("; ") : "None";
						return `| ${escapeTableCell(c.name)} | ${c.httpOnly ? "✅" : "❌"} | ${c.secure ? "✅" : "❌"} | ${c.sameSite} | ${escapeTableCell(issues)} |`;
					}),
					"",
				].join("\n")
			: "No Set-Cookie headers on final response.",
		"",
		`**Referrer-Policy:** ${report.findings.find((f) => f.title === "Cookies + Referrer-Policy")?.observed ?? "Not explicitly set (browser default: strict-origin-when-cross-origin)"}`,
		"",
		"---",
		"",
		"## Reconnaissance Highlights",
		"",
		"### Info-Leak Headers",
		"",
		report.fingerprints.infoLeaks.length > 0
			? report.fingerprints.infoLeaks
					.map((l) => `- **${l.header}**: ${l.value}`)
					.join("\n")
			: "None detected.",
		"",
		"### Proxy / CDN Fingerprints",
		"",
		report.fingerprints.proxyClues.length > 0
			? report.fingerprints.proxyClues
					.map((c) => `- **${c.header}**: ${c.value}`)
					.join("\n")
			: "None detected.",
		"",
		report.fingerprints.cacheControlHint
			? [
					`**Cache-Control Hint:** ${report.fingerprints.cacheControlHint}`,
					"",
				].join("\n")
			: "",
		report.fingerprints.corsWarning
			? [`**CORS Warning:** ${report.fingerprints.corsWarning}`, ""].join("\n")
			: "",
		"---",
		"",
		"## Recommended Safe Rollout Configuration",
		"",
		"Apply fixes in this staged order:",
		"",
		"### Stage 1 — Safe Test (Default)",
		"- CSP: `Content-Security-Policy-Report-Only` (monitor violations in browser console)",
		"- HSTS: `max-age=300` (5 minutes — easy to rollback)",
		"- All other headers: Enforce immediately",
		"",
		"### Stage 2 — Staging / Canary",
		"- CSP: Keep `Report-Only` until zero violations for 7 days, then switch to `Enforce`",
		"- HSTS: `max-age=604800; includeSubDomains` (7 days)",
		"",
		"### Stage 3 — Production",
		"- CSP: `Content-Security-Policy` (Enforce)",
		"- HSTS: `max-age=31536000; includeSubDomains; preload` (1 year, preload list)",
		"- ⚠️ **Irreversible without browser vendor intervention**",
		"",
		"---",
		"",
		"## Raw Response Headers",
		"",
		"```",
		report.rawHeaders
			.map(([name, value]) => `${name}: ${sanitizeForPrompt(value)}`)
			.join("\n"),
		"```",
		"",
		"---",
		"",
		"*Generated by HeaderVane — Privacy-first HTTP Security Header Debugger*",
		`*Shareable scan: https://headervane.loklabs.workers.dev/?url=${encodeURIComponent(report.scannedUrl)}*`,
		`*Responsible use: Only scan domains you own or have written permission to test.*`,
	];

	return lines.join("\n");
}

/** Generate JSON export (client-side Blob download) */
export function generateJsonExport(report: ScanReport): string {
	// Create a clean, serializable copy without any non-serializable fields
	const exportReport = {
		...report,
		// Ensure dates are ISO strings
		scannedAt: report.scannedAt,
		// Remove any circular references or non-serializable data
	};
	return JSON.stringify(exportReport, null, 2);
}

/** Generate filename for exports */
export function generateExportFilename(
	report: ScanReport,
	extension: "md" | "json",
): string {
	const host = new URL(report.finalUrl).hostname.replace(
		/[^a-zA-Z0-9.-]/g,
		"_",
	);
	const dateStr = new Date(report.scannedAt).toISOString().split("T")[0];
	return `headervane-${host}-${dateStr}.${extension}`;
}

/** Download a blob as a file (client-side) */
export function downloadBlob(
	content: string,
	filename: string,
	mimeType: string,
): void {
	if (typeof window === "undefined") return;
	const blob = new Blob([content], { type: mimeType });
	const url = URL.createObjectURL(blob);
	const a = document.createElement("a");
	a.href = url;
	a.download = filename;
	a.style.display = "none";
	document.body.appendChild(a);
	a.click();
	document.body.removeChild(a);
	URL.revokeObjectURL(url);
}

/** Copy text to clipboard with fallback for environments where navigator.clipboard is unavailable */
export async function copyToClipboard(text: string): Promise<boolean> {
	if (typeof window === "undefined") return false;
	// Primary: modern Clipboard API
	if (navigator.clipboard && window.isSecureContext) {
		try {
			await navigator.clipboard.writeText(text);
			return true;
		} catch {
			// Fall through to fallback
		}
	}
	// Fallback: document.execCommand (works in non-secure contexts)
	try {
		const textarea = document.createElement("textarea");
		textarea.value = text;
		textarea.style.position = "fixed";
		textarea.style.left = "-9999px";
		textarea.style.top = "-9999px";
		document.body.appendChild(textarea);
		textarea.focus();
		textarea.select();
		const success = document.execCommand("copy");
		document.body.removeChild(textarea);
		return success;
	} catch {
		return false;
	}
}

/** Generate shareable deep-link URL */
export function generateShareUrl(report: ScanReport, baseUrl?: string): string {
	const base =
		baseUrl ?? (typeof window !== "undefined" ? window.location.origin : "");
	const params = new URLSearchParams({ url: report.scannedUrl });
	return `${base}/?${params.toString()}`;
}
