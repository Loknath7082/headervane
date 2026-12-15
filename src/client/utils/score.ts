/**
 * Presentation helpers for scores, grades, and status tones.
 * Pure functions only — safe to unit-test in a Node environment.
 */

import type { Finding, ScanReport } from '../../worker/types';

/** Semantic tones map to the locked status palette (never the brand rose). */
export type Tone = 'pass' | 'warn' | 'critical';

export type Grade = ScanReport['grade'];

export function gradeTone(grade: Grade): Tone {
  switch (grade) {
    case 'A+':
    case 'A':
      return 'pass';
    case 'B':
    case 'C':
    case 'HOLD':
      return 'warn';
    case 'D':
    case 'F':
      return 'critical';
    default:
      return 'warn';
  }
}

export function gradeLabel(grade: Grade): string {
  switch (grade) {
    case 'A+':
      return 'Excellent';
    case 'A':
      return 'Strong';
    case 'B':
      return 'Decent';
    case 'C':
      return 'Needs work';
    case 'D':
      return 'Weak';
    case 'F':
      return 'Critical';
    case 'HOLD':
      return 'On hold';
    default:
      return 'Unknown';
  }
}

export function severityTone(severity: Finding['severity']): Tone {
  return severity;
}

/** Clamp a value into [0, max] and return a whole percentage. */
export function percent(value: number, max: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(max) || max <= 0) return 0;
  const ratio = (value / max) * 100;
  return Math.min(100, Math.max(0, Math.round(ratio)));
}

/** Compact, human-readable response time. */
export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '—';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

/** ISO timestamp -> local `YYYY-MM-DD HH:mm:ss`-ish label. */
export function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

/** Signed points label, e.g. `+10 / 10`, `0 / 25`, `-10`. */
export function formatPoints(points: number, maxPoints: number): string {
  if (maxPoints <= 0) return `${points > 0 ? '+' : ''}${points} penalty`;
  const sign = points > 0 ? '+' : '';
  return `${sign}${points} / ${maxPoints}`;
}
