/** Small helpers shared by the AI team picture. */

export { escapeHtml as esc } from '../auth-ui';

/** Mixes a #rrggbb colour towards black (amount < 0) or white (amount > 0). */
export function shade(hex: string, amount: number): string {
  const n = parseInt(hex.slice(1), 16);
  const channels = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  const target = amount < 0 ? 0 : 255;
  return `#${channels
    .map((c) => Math.round(c + (target - c) * Math.abs(amount)).toString(16).padStart(2, '0'))
    .join('')}`;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** "14.6 s", "0.2 s", or "under 1 ms". */
export function duration(ms: number): string {
  if (ms < 1) return 'under 1 ms';
  if (ms < 100) return `${ms} ms`;
  return `${(ms / 1000).toFixed(1)} s`;
}

export function titleCase(text: string | null | undefined): string {
  return String(text || '').toLowerCase().replace(/_/g, ' ').replace(/\b[a-z]/g, (c) => c.toUpperCase());
}

export function sentenceCase(text: string | null | undefined): string {
  const s = String(text || '').replace(/_/g, ' ').toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function prefersReducedMotion(): boolean {
  return !!window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Viewbox point → percentage of the 1600 × 900 scene box. */
export function toPercent(x: number, y: number): { left: number; top: number } {
  return { left: (x / 1600) * 100, top: (y / 900) * 100 };
}
