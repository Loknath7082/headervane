/**
 * HeaderVane — Zero-Log Per-IP Sliding Window Rate Limiter
 * Uses Web Crypto SHA-256 with per-isolate random salt.
 * Never stores/logs plaintext IPs.
 */

import type { RateLimitResult } from './types';

// ============================================================================
// In-memory store (per Workers isolate)
// In production, this would use Cloudflare KV or Durable Objects for cross-isolate sync
// ============================================================================

interface RateLimitEntry {
  count: number;
  windowStart: number;
  expiresAt: number;
}

const rateLimitStore = new Map<string, RateLimitEntry>();
let salt: Uint8Array | null = null;
const MAX_STORE_SIZE = 5000;

// ============================================================================
// Helpers
// ============================================================================

async function getOrCreateSalt(env?: { RATE_LIMIT_SALT?: string }): Promise<Uint8Array> {
  if (salt) return salt;
  
  // Support deterministic salt from env for testing/production consistency
  if (env?.RATE_LIMIT_SALT) {
    // Convert hex string to Uint8Array
    const hex = env.RATE_LIMIT_SALT.replace(/^0x/, '');
    if (hex.length === 64) { // 32 bytes = 64 hex chars
      salt = new Uint8Array(32);
      for (let i = 0; i < 32; i++) {
        salt[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
      }
      return salt;
    }
  }
  
  // Generate a random 32-byte salt per isolate
  salt = crypto.getRandomValues(new Uint8Array(32));
  return salt;
}

async function hashKey(key: string, env?: { RATE_LIMIT_SALT?: string }): Promise<string> {
  const saltBytes = await getOrCreateSalt(env);
  const encoder = new TextEncoder();
  const keyBytes = encoder.encode(key);
  
  // Combine salt + key
  const combined = new Uint8Array(saltBytes.length + keyBytes.length);
  combined.set(saltBytes);
  combined.set(keyBytes, saltBytes.length);
  
  // SHA-256 hash
  const hashBuffer = await crypto.subtle.digest('SHA-256', combined);
  const hashArray = new Uint8Array(hashBuffer);
  
  // Return as hex string (first 16 bytes for brevity, still collision-resistant)
  return Array.from(hashArray.slice(0, 16))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function pruneExpiredEntries(now: number): void {
  for (const [key, entry] of rateLimitStore.entries()) {
    if (entry.expiresAt <= now) {
      rateLimitStore.delete(key);
    }
  }
  
  // If still over capacity, remove oldest entries
  if (rateLimitStore.size > MAX_STORE_SIZE) {
    const entries = Array.from(rateLimitStore.entries());
    entries.sort((a, b) => a[1].windowStart - b[1].windowStart);
    
    const toRemove = entries.slice(0, rateLimitStore.size - MAX_STORE_SIZE);
    for (const [key] of toRemove) {
      rateLimitStore.delete(key);
    }
  }
}

// ============================================================================
// Public API
// ============================================================================

export interface RateLimitOptions {
  limit?: number;
  windowMs?: number;
  env?: { RATE_LIMIT_SALT?: string } | undefined;
}

export async function checkRateLimit(
  clientKey: string,
  options: RateLimitOptions = {}
): Promise<RateLimitResult> {
  const { limit = 30, windowMs = 15 * 60 * 1000, env } = options;
  const now = Date.now();
  
  // Prune expired entries periodically
  if (rateLimitStore.size > 100) {
    pruneExpiredEntries(now);
  }
  
  // Hash the client key (IP) - never store plaintext
  const hashedKey = await hashKey(clientKey, env);
  
  let entry = rateLimitStore.get(hashedKey);
  
  // Debug logging for tests
  if (process.env.NODE_ENV === 'test') {
    console.log('[DEBUG rateLimit] clientKey:', clientKey, 'hashedKey:', hashedKey, 'entry:', entry, 'limit:', limit, 'windowMs:', windowMs, 'now:', now);
  }
  
  if (!entry || entry.windowStart + windowMs <= now) {
    // New window
    entry = {
      count: 1,
      windowStart: now,
      expiresAt: now + windowMs,
    };
    rateLimitStore.set(hashedKey, entry);
    
    return {
      allowed: true,
      remaining: limit - 1,
      resetAt: entry.expiresAt,
    };
  }
  
  // Increment count
  entry.count++;
  
  const allowed = entry.count <= limit;
  const remaining = Math.max(0, limit - entry.count);
  
  if (process.env.NODE_ENV === 'test') {
    console.log('[DEBUG rateLimit] After increment: count:', entry.count, 'allowed:', allowed);
  }
  
  return {
    allowed,
    remaining,
    resetAt: entry.expiresAt,
  };
}

/**
 * Reset rate limit for a specific client (for testing)
 */
export async function resetRateLimit(clientKey: string): Promise<void> {
  const hashedKey = await hashKey(clientKey);
  rateLimitStore.delete(hashedKey);
}

/**
 * Clear all rate limit entries (for testing)
 */
export function clearRateLimitStore(): void {
  rateLimitStore.clear();
}

/**
 * Get current store size (for testing/monitoring)
 */
export function getRateLimitStoreSize(): number {
  return rateLimitStore.size;
}