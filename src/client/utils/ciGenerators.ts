/**
 * HeaderVane — Pure CI & API Snippet Generators (v1.2)
 *
 * Zero-dependency, pure TypeScript functions for generating:
 * - curl + jq CLI gate command
 * - GitHub Actions workflow YAML
 * - Node/TypeScript fetch() snippet for POST /api/scan
 *
 * All user-supplied values are validated, URL-encoded, and shell/YAML-escaped
 * to prevent command injection and broken output.
 */

import { parseUserUrl } from './url';

/** Supported minimum score thresholds with their grade labels. */
export const MIN_SCORE_OPTIONS = [
  { score: 75, grade: 'B', label: 'B: 75+' },
  { score: 85, grade: 'A', label: 'A: 85+' },
  { score: 95, grade: 'A+', label: 'A+: 95+' },
] as const;

export type MinScoreOption = (typeof MIN_SCORE_OPTIONS)[number];

/** Configuration options for all generators. */
export interface CiGeneratorOptions {
  /** Target URL to scan (will be validated and encoded). */
  targetUrl: string;
  /** Minimum score threshold (75, 85, or 95). Default: 85. */
  minScore: number;
  /** Fail CI if WAF challenge results in HOLD grade. Default: false. */
  failOnWafHold: boolean;
  /** Base URL of the HeaderVane API (e.g., "https://headervane.example.com"). */
  apiBaseUrl: string;
}

/** Result of a generator function. */
export interface GeneratorResult {
  /** The generated snippet/content. */
  content: string;
  /** Human-readable label for the snippet. */
  label: string;
  /** Suggested filename for download. */
  filename: string;
}

/**
 * Shell-escape a string for safe use in a POSIX shell command.
 * Wraps in single quotes and escapes any embedded single quotes.
 */
function shellEscape(value: string): string {
  // Replace ' with '"'"' (end quote, escaped quote, start quote)
  return `'${value.replace(/'/g, "'\"'\"'")}'`;
}

/**
 * Escape a string for safe use in a YAML double-quoted scalar.
 * Handles backslashes, double quotes, newlines, and other YAML special chars.
 */
function yamlEscape(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/\t/g, '\\t')
    .replace(/\f/g, '\\f')
    .replace(/\b/g, '\\b');
}

/**
 * Escape ${ and $ for use inside a TypeScript template literal that will be
 * embedded in another template literal.
 */
function tsTemplateEscape(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/`/g, '\\`')
    .replace(/\$/g, '\\$')
    .replace(/\{/g, '\\{');
}

/**
 * Validate and sanitize the target URL using the same logic as the scan input.
 * Returns the normalized URL href or throws if invalid.
 */
function validateTargetUrl(rawUrl: string): string {
  const parsed = parseUserUrl(rawUrl);
  if (parsed === null) {
    throw new Error('Invalid target URL: must be a valid http(s) URL without credentials or whitespace');
  }
  return parsed.href;
}

/**
 * Build the full API scan URL with the encoded target URL as query parameter.
 */
function buildApiScanUrl(apiBaseUrl: string, targetUrl: string): string {
  const base = apiBaseUrl.replace(/\/$/, '');
  const encodedTarget = encodeURIComponent(targetUrl);
  return `${base}/api/scan?url=${encodedTarget}`;
}

/**
 * Generate a clean `curl -fsS` + `jq` one-liner that:
 * - Hits the HeaderVane API
 * - Prints Grade & Score
 * - Exits 1 if score < minScore (respecting failOnWafHold)
 */
export function generateCurlCommand(options: CiGeneratorOptions): GeneratorResult {
  const { targetUrl, minScore, failOnWafHold, apiBaseUrl } = options;

  const validatedTarget = validateTargetUrl(targetUrl);
  const apiUrl = buildApiScanUrl(apiBaseUrl, validatedTarget);
  const escapedApiUrl = shellEscape(apiUrl);

  // Build the jq filter
  // If failOnWafHold is true, also fail on grade === "HOLD"
  const holdCheck = failOnWafHold ? ' or .grade == "HOLD"' : '';
  const jqFilter = `. | "Grade: \\(.grade)  Score: \\(.score)/100", if (.score < ${minScore}${holdCheck}) then exit 1 else empty end`;

  const escapedJqFilter = shellEscape(jqFilter);

  const command = `curl -fsS ${escapedApiUrl} | jq -r ${escapedJqFilter}`;

  return {
    content: command,
    label: 'curl + jq CLI Gate',
    filename: 'headervane-curl-gate.sh',
  };
}

/**
 * Generate a ready-to-paste GitHub Actions workflow YAML.
 * Includes workflow_dispatch, pull_request, and weekly schedule triggers.
 * Writes a clean Markdown summary to $GITHUB_STEP_SUMMARY.
 * Enforces minScore threshold.
 */
export function generateGithubActionsYaml(options: CiGeneratorOptions): GeneratorResult {
  const { targetUrl, minScore, failOnWafHold, apiBaseUrl } = options;

  const validatedTarget = validateTargetUrl(targetUrl);
  const apiUrl = buildApiScanUrl(apiBaseUrl, validatedTarget);
  const escapedApiUrl = yamlEscape(apiUrl);
  const escapedTargetUrl = yamlEscape(validatedTarget);

  const gradeLabel = MIN_SCORE_OPTIONS.find((o) => o.score === minScore)?.grade ?? 'A';

  // Build YAML using array of lines to avoid template literal escaping issues
  const lines: string[] = [
    '# HeaderVane Security Header Check',
    '# Generated by HeaderVane CI / API Workbench',
    '# Add to: .github/workflows/headervane-check.yml',
    '',
    'name: HeaderVane Security Headers',
    '',
    'on:',
    '  workflow_dispatch:',
    '  pull_request:',
    '  schedule:',
    "    - cron: '0 6 * * 1'  # Weekly on Mondays at 06:00 UTC",
    '',
    'permissions:',
    '  contents: read',
    '',
    'jobs:',
    '  header-scan:',
    `    name: Scan ${escapedTargetUrl}`,
    '    runs-on: ubuntu-latest',
    '    timeout-minutes: 5',
    '    steps:',
    '      - name: Run HeaderVane scan',
    '        id: headervane',
    '        run: |',
    '          response=$(curl -fsS "${{ env.API_URL }}" || exit 1)',
    '          echo "response<<EOF" >> $GITHUB_OUTPUT',
    '          echo "$response" >> $GITHUB_OUTPUT',
    '          echo "EOF" >> $GITHUB_OUTPUT',
    '        env:',
    `          API_URL: ${escapedApiUrl}`,
    '',
    '      - name: Extract grade & score',
    '        id: extract',
    '        run: |',
    "          grade=$(echo \"${{ steps.headervane.outputs.response }}\" | jq -r '.grade // \"UNKNOWN\"')",
    "          score=$(echo \"${{ steps.headervane.outputs.response }}\" | jq -r '.score // 0')",
    '          echo "grade=$grade" >> $GITHUB_OUTPUT',
    '          echo "score=$score" >> $GITHUB_OUTPUT',
    '',
    '      - name: Post summary to GitHub Actions',
    '        if: always()',
    '        run: |',
    '          grade="${{ steps.extract.outputs.grade }}"',
    '          score="${{ steps.extract.outputs.score }}"',
    '          {',
    '            echo "## HeaderVane Security Header Scan"',
    '            echo ""',
    '            echo "| Metric | Value |"',
    '            echo "|--------|-------|"',
    `            echo "| Target | ${escapedTargetUrl} |"`,
    '            echo "| Grade  | $grade |"',
    '            echo "| Score  | $score / 100 |"',
    `            echo "| Threshold | ${minScore} (${gradeLabel}) |"`,
    '            if [ "${{ env.FAIL_ON_WAF_HOLD }}" = "true" ]; then',
    '              echo "| Fail on WAF HOLD | Yes |"',
    '            else',
    '              echo "| Fail on WAF HOLD | No |"',
    '            fi',
    '            echo ""',
    '            if [ "$grade" = "HOLD" ]; then',
    '              echo "⚠️ **WAF Challenge Detected** — Scan placed on hold. The target returned a bot challenge (Cloudflare, etc.)."',
    '            elif [ "$score" -ge "${minScore}" ]; then',
    '              echo "✅ **Pass** — Score meets or exceeds threshold."',
    '            else',
    '              echo "❌ **Fail** — Score below threshold."',
    '            fi',
    '          } >> $GITHUB_STEP_SUMMARY',
    '        env:',
    `          FAIL_ON_WAF_HOLD: ${failOnWafHold ? 'true' : 'false'}`,
    '',
    '      - name: Fail if below threshold or WAF hold',
    '        if: always()',
    '        run: |',
    '          grade="${{ steps.extract.outputs.grade }}"',
    '          score="${{ steps.extract.outputs.score }}"',
    '          if [ "$grade" = "HOLD" ] && [ "${{ env.FAIL_ON_WAF_HOLD }}" = "true" ]; then',
    '            echo "::error::WAF challenge detected (HOLD grade) — failing per configuration"',
    '            exit 1',
    '          fi',
    `          if [ "$score" -lt "${minScore}" ]; then`,
    `            echo "::error::Score $score is below threshold ${minScore} (${gradeLabel})"`,
    '            exit 1',
    '          fi',
    '        env:',
    `          FAIL_ON_WAF_HOLD: ${failOnWafHold ? 'true' : 'false'}`,
  ];

  return {
    content: lines.join('\n'),
    label: 'GitHub Actions Workflow',
    filename: 'headervane-check.yml',
  };
}

/**
 * Generate a minimal Node/TypeScript fetch() snippet for POST /api/scan.
 */
export function generateFetchSnippet(options: CiGeneratorOptions): GeneratorResult {
  const { targetUrl, apiBaseUrl } = options;

  const validatedTarget = validateTargetUrl(targetUrl);
  const base = apiBaseUrl.replace(/\/$/, '');
  const scanEndpoint = `${base}/api/scan`;

  // Escape for TypeScript template literal
  const escapedEndpoint = tsTemplateEscape(scanEndpoint);
  const escapedTarget = tsTemplateEscape(validatedTarget);

  const snippet = `// HeaderVane API — POST /api/scan example
// Generated by HeaderVane CI / API Workbench

async function scanHeaders(targetUrl: string, apiBaseUrl: string) {
  const response = await fetch(\`\${apiBaseUrl}/api/scan\`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: targetUrl }),
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(\`Scan failed: \${response.status} \${error.message ?? response.statusText}\`);
  }

  const { report } = await response.json();
  return report;
}

// Usage
const report = await scanHeaders(
  '${escapedTarget}',
  '${escapedEndpoint.replace(/\/api\/scan$/, '')}'
);

console.log(\`Grade: \${report.grade}  Score: \${report.score}/100\`);

// Exit with non-zero if below threshold (e.g., in CI)
if (report.score < 85) {
  process.exit(1);
}
`;

  return {
    content: snippet,
    label: 'Node / TypeScript fetch()',
    filename: 'headervane-scan.ts',
  };
}

/**
 * Generate all three snippets at once.
 */
export function generateAllSnippets(options: CiGeneratorOptions): GeneratorResult[] {
  return [
    generateGithubActionsYaml(options),
    generateCurlCommand(options),
    generateFetchSnippet(options),
  ];
}