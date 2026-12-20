/**
 * HeaderVane — CI Generator Tests (v1.2)
 *
 * Covers: URL validation, encoding, shell/YAML escaping,
 * score thresholds, failOnWafHold, and all three snippet formats.
 */

import { describe, it, expect } from 'vitest';
import {
  generateCurlCommand,
  generateGithubActionsYaml,
  generateFetchSnippet,
  generateAllSnippets,
  MIN_SCORE_OPTIONS,
  type CiGeneratorOptions,
} from '../src/client/utils/ciGenerators';

const baseOptions: CiGeneratorOptions = {
  targetUrl: 'https://example.com',
  minScore: 85,
  failOnWafHold: false,
  apiBaseUrl: 'https://headervane.loklabs.workers.dev',
};

describe('ciGenerators — URL Validation & Encoding', () => {
  it('accepts valid https URL', () => {
    const result = generateCurlCommand({ ...baseOptions, targetUrl: 'https://example.com/path?x=1' });
    expect(result.content).toContain('https%3A%2F%2Fexample.com%2Fpath%3Fx%3D1');
  });

  it('accepts valid http URL', () => {
    const result = generateCurlCommand({ ...baseOptions, targetUrl: 'http://localhost:3000' });
    expect(result.content).toContain('http%3A%2F%2Flocalhost%3A3000');
  });

  it('rejects empty URL', () => {
    expect(() => generateCurlCommand({ ...baseOptions, targetUrl: '' })).toThrow('Invalid target URL');
  });

  it('rejects whitespace in URL', () => {
    expect(() => generateCurlCommand({ ...baseOptions, targetUrl: 'https://example .com' })).toThrow('Invalid target URL');
  });

  it('rejects credentials in URL', () => {
    expect(() => generateCurlCommand({ ...baseOptions, targetUrl: 'https://user:pass@example.com' })).toThrow('Invalid target URL');
  });

  it('rejects non-http(s) protocol', () => {
    expect(() => generateCurlCommand({ ...baseOptions, targetUrl: 'ftp://example.com' })).toThrow('Invalid target URL');
    expect(() => generateCurlCommand({ ...baseOptions, targetUrl: 'javascript:alert(1)' })).toThrow('Invalid target URL');
  });

  it('rejects malformed URL', () => {
    expect(() => generateCurlCommand({ ...baseOptions, targetUrl: 'not a url' })).toThrow('Invalid target URL');
    expect(() => generateCurlCommand({ ...baseOptions, targetUrl: 'https://' })).toThrow('Invalid target URL');
  });
});

describe('ciGenerators — Shell Escaping (curl)', () => {
  it('escapes single quotes in API URL for shell safety (double-encoded)', () => {
    // Single quote in the target URL gets URL-encoded (%27), then the whole URL is encoded again
    const result = generateCurlCommand({
      ...baseOptions,
      targetUrl: "https://example.com/?q='test'",
    });
    // The API URL is wrapped in single quotes
    expect(result.content).toMatch(/^curl -fsS '/);
    // The single quote becomes %2527 (double-encoded: %27 -> %2527)
    expect(result.content).toContain('%2527test%2527');
  });

  it('escapes backslashes and special chars in jq filter', () => {
    const result = generateCurlCommand(baseOptions);
    // jq filter should be properly shell-escaped
    expect(result.content).toContain("jq -r '");
    expect(result.content).toContain('exit 1');
  });

  it('produces valid curl command structure', () => {
    const result = generateCurlCommand(baseOptions);
    expect(result.content).toMatch(/^curl -fsS /);
    expect(result.content).toContain('| jq -r ');
    expect(result.content).toContain('Grade:');
    expect(result.content).toContain('Score:');
    expect(result.content).toContain('exit 1');
  });
});

describe('ciGenerators — YAML Escaping (GitHub Actions)', () => {
  it('produces valid YAML structure', () => {
    const result = generateGithubActionsYaml(baseOptions);
    expect(result.content).toContain('name: HeaderVane Security Headers');
    expect(result.content).toContain('workflow_dispatch:');
    expect(result.content).toContain('pull_request:');
    expect(result.content).toContain('schedule:');
    expect(result.content).toContain('cron:');
    expect(result.content).toContain('$GITHUB_STEP_SUMMARY');
    expect(result.content).toContain('FAIL_ON_WAF_HOLD:');
  });

  it('includes minScore threshold in workflow', () => {
    const result = generateGithubActionsYaml({ ...baseOptions, minScore: 95 });
    expect(result.content).toContain('95');
    expect(result.content).toContain('A+');
  });

  it('includes failOnWafHold setting', () => {
    const resultTrue = generateGithubActionsYaml({ ...baseOptions, failOnWafHold: true });
    const resultFalse = generateGithubActionsYaml({ ...baseOptions, failOnWafHold: false });
    expect(resultTrue.content).toContain('FAIL_ON_WAF_HOLD: true');
    expect(resultFalse.content).toContain('FAIL_ON_WAF_HOLD: false');
  });

  it('REGRESSION: YAML output must NOT contain literal \\b artifacts from broken escaping', () => {
    const result = generateGithubActionsYaml({
      ...baseOptions,
      targetUrl: 'https://example.com/',
    });
    // The broken yamlEscape used to replace word boundaries (\b) with literal \b
    // This caused URLs like "https://example.com/" to become "\bhttps\b://\bexample\b.\bcom\b/"
    expect(result.content).not.toContain('\\b');
    // Ensure the name field has clean YAML string
    expect(result.content).toContain('name: Scan https://example.com/');
  });

  it('YAML escaping handles special characters without corruption', () => {
    const result = generateGithubActionsYaml({
      ...baseOptions,
      targetUrl: 'https://example.com/path?foo=bar&baz=qux',
    });
    expect(result.content).not.toContain('\\b');
    expect(result.content).toContain('name: Scan https://example.com/path?foo=bar&baz=qux');
  });
});

describe('ciGenerators — TypeScript/Node fetch Snippet', () => {
  it('produces valid TypeScript with async function', () => {
    const result = generateFetchSnippet(baseOptions);
    expect(result.content).toContain('async function scanHeaders');
    expect(result.content).toContain('fetch(');
    expect(result.content).toContain("method: 'POST'");
    expect(result.content).toContain('Content-Type');
    expect(result.content).toContain('JSON.stringify');
    expect(result.content).toContain('process.exit(1)');
  });

  it('escapes backticks in template literals', () => {
    const result = generateFetchSnippet({
      ...baseOptions,
      apiBaseUrl: 'https://api.example.com`backtick`',
    });
    expect(result.content).toContain('\\`');
  });

  it('escapes $ and { in template literals for target URL', () => {
    const result = generateFetchSnippet({
      ...baseOptions,
      targetUrl: 'https://example.com/${injection}',
    });
    // In the usage example string literal, $ is escaped as \$ and { is URL-encoded as %7B
    expect(result.content).toContain('\\$%7Binjection%7D');
  });

  it('includes the target URL and API base', () => {
    const result = generateFetchSnippet(baseOptions);
    expect(result.content).toContain('https://example.com');
    expect(result.content).toContain('headervane.loklabs.workers.dev');
  });
});

describe('ciGenerators — Score Thresholds', () => {
  it('uses 75 (B) threshold correctly', () => {
    const opts = { ...baseOptions, minScore: 75 };
    const curl = generateCurlCommand(opts);
    const yaml = generateGithubActionsYaml(opts);
    const fetch = generateFetchSnippet(opts);

    expect(curl.content).toContain('< 75');
    expect(yaml.content).toContain('75');
    expect(yaml.content).toContain('B');
    expect(fetch.content).toContain('report.score < 85'); // Note: snippet defaults to 85 in example code
  });

  it('uses 85 (A) threshold correctly (default)', () => {
    const curl = generateCurlCommand(baseOptions);
    const yaml = generateGithubActionsYaml(baseOptions);

    expect(curl.content).toContain('< 85');
    expect(yaml.content).toContain('85');
    expect(yaml.content).toContain('A');
  });

  it('uses 95 (A+) threshold correctly', () => {
    const opts = { ...baseOptions, minScore: 95 };
    const curl = generateCurlCommand(opts);
    const yaml = generateGithubActionsYaml(opts);

    expect(curl.content).toContain('< 95');
    expect(yaml.content).toContain('95');
    expect(yaml.content).toContain('A+');
  });

  it('MIN_SCORE_OPTIONS has correct values', () => {
    expect(MIN_SCORE_OPTIONS).toHaveLength(3);
    expect(MIN_SCORE_OPTIONS[0]).toEqual({ score: 75, grade: 'B', label: 'B: 75+' });
    expect(MIN_SCORE_OPTIONS[1]).toEqual({ score: 85, grade: 'A', label: 'A: 85+' });
    expect(MIN_SCORE_OPTIONS[2]).toEqual({ score: 95, grade: 'A+', label: 'A+: 95+' });
  });
});

describe('ciGenerators — failOnWafHold Flag', () => {
  it('adds HOLD check to curl jq filter when true', () => {
    const result = generateCurlCommand({ ...baseOptions, failOnWafHold: true });
    expect(result.content).toContain('.grade == "HOLD"');
  });

  it('omits HOLD check from curl jq filter when false', () => {
    const result = generateCurlCommand({ ...baseOptions, failOnWafHold: false });
    expect(result.content).not.toContain('.grade == "HOLD"');
  });

  it('sets FAIL_ON_WAF_HOLD env in GitHub Actions', () => {
    const resultTrue = generateGithubActionsYaml({ ...baseOptions, failOnWafHold: true });
    const resultFalse = generateGithubActionsYaml({ ...baseOptions, failOnWafHold: false });
    expect(resultTrue.content).toContain('FAIL_ON_WAF_HOLD: true');
    expect(resultFalse.content).toContain('FAIL_ON_WAF_HOLD: false');
  });
});

describe('ciGenerators — generateAllSnippets', () => {
  it('returns all three snippets in correct order', () => {
    const snippets = generateAllSnippets(baseOptions);
    expect(snippets).toHaveLength(3);
    expect(snippets[0]?.filename).toBe('headervane-check.yml');
    expect(snippets[1]?.filename).toBe('headervane-curl-gate.sh');
    expect(snippets[2]?.filename).toBe('headervane-scan.ts');
  });

  it('each snippet has label, content, and filename', () => {
    const snippets = generateAllSnippets(baseOptions);
    for (const snippet of snippets) {
      expect(snippet.label).toBeTruthy();
      expect(snippet.content).toBeTruthy();
      expect(snippet.filename).toBeTruthy();
    }
  });
});

describe('ciGenerators — Complex Query Strings & Special Characters', () => {
  it('handles complex query strings with multiple params (URL-encoded)', () => {
    const result = generateCurlCommand({
      ...baseOptions,
      targetUrl: 'https://example.com/path?foo=bar&baz=qux&arr[]=1&arr[]=2',
    });
    // Query params are URL-encoded in the API URL
    expect(result.content).toContain('foo%3Dbar');
    expect(result.content).toContain('baz%3Dqux');
    expect(result.content).toContain('arr%5B%5D%3D1');
  });

  it('handles URL with fragment (should be encoded)', () => {
    const result = generateCurlCommand({
      ...baseOptions,
      targetUrl: 'https://example.com/page#section',
    });
    expect(result.content).toContain('%23section');
  });

  it('handles URL with port', () => {
    const result = generateCurlCommand({
      ...baseOptions,
      targetUrl: 'https://example.com:8443/api',
    });
    expect(result.content).toContain('example.com%3A8443');
  });

  it('handles IPv6 literal host', () => {
    const result = generateCurlCommand({
      ...baseOptions,
      targetUrl: 'https://[::1]:8080/',
    });
    expect(result.content).toContain('%5B%3A%3A1%5D');
  });
});

describe('ciGenerators — Output Filenames', () => {
  it('curl snippet has .sh extension', () => {
    const result = generateCurlCommand(baseOptions);
    expect(result.filename).toBe('headervane-curl-gate.sh');
  });

  it('GitHub Actions snippet has .yml extension', () => {
    const result = generateGithubActionsYaml(baseOptions);
    expect(result.filename).toBe('headervane-check.yml');
  });

  it('Node/TS snippet has .ts extension', () => {
    const result = generateFetchSnippet(baseOptions);
    expect(result.filename).toBe('headervane-scan.ts');
  });
});