/**
 * HeaderVane — Safe Streaming GET Fetcher
 * Implements SSRF-safe fetching with manual redirect handling (max 6 hops),
 * streaming HTML head parsing (max 64KB), and zero-log privacy.
 */

import type { SafeFetchResult, RedirectHop } from './types';
import { validateUrlForSsrf, normalizeTargetUrl } from './ssrf';

// ============================================================================
// Constants
// ============================================================================

const MAX_REDIRECT_HOPS = 6;
const MAX_HTML_READ_BYTES = 65536; // 64KB
const FETCH_TIMEOUT_MS = 8000;
const USER_AGENT = 'HeaderVane/1.0 (+security-header-debugger)';

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

// ============================================================================
// Helpers
// ============================================================================

function headersToArray(headers: Headers): Array<[string, string]> {
  const result: Array<[string, string]> = [];
  for (const [key, value] of headers.entries()) {
    result.push([key.toLowerCase(), value]);
  }
  return result;
}

function getSetCookieHeaders(headers: Headers): string[] {
  // getSetCookie() is not universally available, fall back to iteration
  if (typeof headers.getSetCookie === 'function') {
    return headers.getSetCookie();
  }
  const cookies: string[] = [];
  for (const [key, value] of headers.entries()) {
    if (key.toLowerCase() === 'set-cookie') {
      cookies.push(value);
    }
  }
  return cookies;
}

function hasHstsHeader(headers: Headers): boolean {
  return headers.has('strict-transport-security');
}

function setsCookieOverHttp(headers: Headers): boolean {
  const cookies = getSetCookieHeaders(headers);
  return cookies.some((cookie) => {
    const lower = cookie.toLowerCase();
    return !lower.includes('secure') || !lower.includes('httponly');
  });
}

function resolveLocation(currentUrl: string, location: string): string {
  try {
    return new URL(location, currentUrl).toString();
  } catch {
    return location;
  }
}

function isHtmlContentType(contentType: string | null): boolean {
  if (!contentType) return false;
  const lower = contentType.toLowerCase();
  return lower.includes('text/html') || lower.includes('application/xhtml+xml');
}

async function readHtmlHeadSnippet(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  maxBytes: number
): Promise<string> {
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  let combinedText = '';
  const decoder = new TextDecoder('utf-8', { fatal: false });
  
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    
    // Check if adding this chunk would exceed maxBytes
    if (totalBytes + value.length > maxBytes) {
      const remaining = maxBytes - totalBytes;
      if (remaining > 0) {
        const truncatedValue = value.slice(0, remaining);
        chunks.push(truncatedValue);
        totalBytes += truncatedValue.length;
        combinedText += decoder.decode(truncatedValue, { stream: true });
      }
      break;
    }
    
    chunks.push(value);
    totalBytes += value.length;
    
    // Decode incrementally
    const decodedChunk = decoder.decode(value, { stream: true });
    combinedText += decodedChunk;
    
    // Check for </head> but only when not in comment, script, or style
    // We need to track state across chunks
    const searchText = combinedText;
    let match;
    const headEndRegex = /<\/head>/gi;
    
    while ((match = headEndRegex.exec(searchText)) !== null) {
      const matchIndex = match.index;
      // Check if this position is inside a comment, script, or style
      const beforeMatch = searchText.slice(0, matchIndex);
      
      // Count comment delimiters before match
      const commentOpens = (beforeMatch.match(/<!--/g) || []).length;
      const commentCloses = (beforeMatch.match(/-->/g) || []).length;
      const inCommentAtMatch = commentOpens > commentCloses;
      
      // Count script tags before match
      const scriptOpens = (beforeMatch.match(/<script[^>]*>/gi) || []).length;
      const scriptCloses = (beforeMatch.match(/<\/script>/gi) || []).length;
      const inScriptAtMatch = scriptOpens > scriptCloses;
      
      // Count style tags before match
      const styleOpens = (beforeMatch.match(/<style[^>]*>/gi) || []).length;
      const styleCloses = (beforeMatch.match(/<\/style>/gi) || []).length;
      const inStyleAtMatch = styleOpens > styleCloses;
      
      if (!inCommentAtMatch && !inScriptAtMatch && !inStyleAtMatch) {
        // Found valid </head> outside of comments/scripts/styles
        await reader.cancel();
        combinedText = searchText.slice(0, matchIndex + match[0].length);
        // Flush decoder
        combinedText += decoder.decode();
        if (combinedText.length > maxBytes) {
          combinedText = combinedText.slice(0, maxBytes);
        }
        return combinedText;
      }
    }
  }
  
  await reader.cancel();
  
  // Flush any remaining decoder state
  combinedText += decoder.decode();
  
  // Ensure we don't exceed maxBytes in the final string (UTF-8 chars may be multi-byte)
  if (combinedText.length > maxBytes) {
    combinedText = combinedText.slice(0, maxBytes);
  }
  
  // If we found </head> at the end, include it (fallback for when state tracking missed it)
  const headEndMatch = combinedText.match(/<\/head>/i);
  if (headEndMatch && headEndMatch.index !== undefined) {
    combinedText = combinedText.slice(0, headEndMatch.index + headEndMatch[0].length);
  }
  
  return combinedText;
}

// ============================================================================
// Public API
// ============================================================================

export interface FetchOptions {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  maxRedirectHops?: number;
  maxHtmlBytes?: number;
}

export async function fetchTargetSafely(
  rawUrl: string,
  options: FetchOptions = {}
): Promise<SafeFetchResult> {
  const {
    fetchImpl = fetch,
    timeoutMs = FETCH_TIMEOUT_MS,
    maxRedirectHops = MAX_REDIRECT_HOPS,
    maxHtmlBytes = MAX_HTML_READ_BYTES,
  } = options;
  
  const startTime = Date.now();
  
  // Validate initial URL
  const normalizedUrl = normalizeTargetUrl(rawUrl);
  const validation = validateUrlForSsrf(normalizedUrl);
  
  if (!validation.ok) {
    return createErrorResult(validation.code, startTime);
  }
  
  let currentUrl = validation.url.toString();
  const hops: RedirectHop[] = [];
  let finalResponse: Response | null = null;
  
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  
  try {
    for (let hopCount = 0; hopCount <= maxRedirectHops; hopCount++) {
      const response = await fetchImpl(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        headers: {
          'User-Agent': USER_AGENT,
        },
        signal: controller.signal,
        credentials: 'omit',
      });
      
      const responseHeaders = headersToArray(response.headers);
      const location = response.headers.get('location');
      const hasHsts = hasHstsHeader(response.headers);
      const cookieOverHttp = setsCookieOverHttp(response.headers);
      
      // Record this hop
      hops.push({
        url: currentUrl,
        status: response.status,
        location,
        headers: responseHeaders,
        hasHsts,
        setsCookieOverHttp: cookieOverHttp,
      });
      
      // Check for redirect
      if (REDIRECT_STATUSES.has(response.status) && location && hopCount < maxRedirectHops) {
        // Cancel body to avoid memory leak
        response.body?.cancel();
        
        // Resolve and validate redirect target
        const redirectUrl = resolveLocation(currentUrl, location);
        if (process.env.NODE_ENV === 'test') {
          console.log('[DEBUG fetcher] Redirect to:', redirectUrl);
        }
        const redirectValidation = validateUrlForSsrf(redirectUrl);
        if (process.env.NODE_ENV === 'test') {
          console.log('[DEBUG fetcher] SSRF validation:', redirectValidation);
        }
        
        if (!redirectValidation.ok) {
          // SSRF blocked on redirect
          if (process.env.NODE_ENV === 'test') {
            console.log('[DEBUG fetcher] SSRF blocked, returning error');
          }
          return createErrorResult('SSRF_BLOCKED', startTime, hops);
        }
        
        currentUrl = redirectValidation.url.toString();
        continue;
      }
      
      // Final response (non-redirect or max hops reached)
      finalResponse = response;
      break;
    }
    
    // Check if we exceeded max redirects (final response is still a redirect)
    if (!finalResponse || (finalResponse && REDIRECT_STATUSES.has(finalResponse.status))) {
      // Max redirects exceeded
      return createErrorResult('TOO_MANY_REDIRECTS', startTime, hops);
    }
    
    const contentType = finalResponse.headers.get('content-type');
    const finalHeaders = headersToArray(finalResponse.headers);
    // Use currentUrl which is the actual URL we fetched (final URL after redirects)
    // finalResponse.url may not be reliable in test mocks
    const finalUrl = currentUrl;
    const finalStatus = finalResponse.status;
    
    let htmlHeadSnippet: string | null = null;
    
    if (isHtmlContentType(contentType)) {
      // HTML: stream-read up to maxHtmlBytes or until </head>
      const reader = finalResponse.body?.getReader();
      if (reader) {
        htmlHeadSnippet = await readHtmlHeadSnippet(reader, maxHtmlBytes);
      }
    } else {
      // Non-HTML: cancel immediately, no body read
      finalResponse.body?.cancel();
    }
    
    return {
      finalUrl,
      finalStatus,
      finalHeaders,
      hops,
      htmlHeadSnippet,
      contentType,
      durationMs: Date.now() - startTime,
    };
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      return createErrorResult('TIMEOUT', startTime, hops);
    }
    return createErrorResult('UPSTREAM_ERROR', startTime, hops);
  } finally {
    clearTimeout(timeoutId);
  }
}

function createErrorResult(
  code: 'SSRF_BLOCKED' | 'TOO_MANY_REDIRECTS' | 'TIMEOUT' | 'UPSTREAM_ERROR' | 'INVALID_URL',
  startTime: number,
  hops: RedirectHop[] = []
): SafeFetchResult {
  return {
    finalUrl: '',
    finalStatus: 0,
    finalHeaders: [],
    hops,
    htmlHeadSnippet: null,
    contentType: null,
    durationMs: Date.now() - startTime,
    errorCode: code,
  };
}

// Export for testing
export { readHtmlHeadSnippet };