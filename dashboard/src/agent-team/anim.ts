/**
 * The animation kit both rooms share: waits, tweens and flights that all
 * belong to a run token. Cancelling the token settles every pending wait
 * with CANCELLED at once, so a run that is stopped — by a new message, a
 * restart, or leaving the tab — never hangs half-way or keeps animating.
 */

import { clamp, prefersReducedMotion } from './util';

export const CANCELLED = Symbol('cancelled');

export interface Token {
  cancelled: boolean;
  /** Rejects every promise still waiting on this run. */
  pending: Set<(reason: unknown) => void>;
}

export function newToken(): Token {
  return { cancelled: false, pending: new Set() };
}

export function cancel(tok: Token): void {
  if (tok.cancelled) return;
  tok.cancelled = true;
  tok.pending.forEach((reject) => reject(CANCELLED));
  tok.pending.clear();
}

export const ease = {
  linear: (t: number) => t,
  out: (t: number) => 1 - Math.pow(1 - t, 3),
  inOut: (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  back: (t: number) => { const c1 = 1.70158; const c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); },
};

/** Settles with `promise`, or rejects with CANCELLED if the run ends first. */
export function bound<T>(promise: Promise<T>, tok: Token): Promise<T> {
  if (tok.cancelled) return Promise.reject(CANCELLED);
  return new Promise<T>((resolve, reject) => {
    tok.pending.add(reject);
    promise.then(
      (value) => { tok.pending.delete(reject); if (tok.cancelled) reject(CANCELLED); else resolve(value); },
      (err) => { tok.pending.delete(reject); reject(err); },
    );
  });
}

export function wait(ms: number, tok: Token): Promise<void> {
  let timer = 0;
  const done = new Promise<void>((resolve) => { timer = window.setTimeout(resolve, ms); });
  return bound(done, tok).finally(() => window.clearTimeout(timer));
}

export function tween(ms: number, onUpdate: (e: number, raw: number) => void, tok: Token, curve = ease.inOut): Promise<void> {
  const total = prefersReducedMotion() ? 1 : ms;
  return bound(new Promise<void>((resolve) => {
    const start = performance.now();
    const frame = (now: number) => {
      if (tok.cancelled) { resolve(); return; }
      const raw = clamp((now - start) / total, 0, 1);
      onUpdate(curve(raw), raw);
      if (raw < 1) requestAnimationFrame(frame); else resolve();
    };
    requestAnimationFrame(frame);
  }), tok);
}

export interface Point { x: number; y: number }

/** Flies a piece of SVG along an arc, then removes it. */
export function fly(layer: Element, markup: string, from: Point, to: Point, ms: number, arc: number, tok: Token, spin = 0): Promise<void> {
  const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  g.innerHTML = markup;
  layer.appendChild(g);
  return tween(ms, (e) => {
    const x = from.x + (to.x - from.x) * e;
    const y = from.y + (to.y - from.y) * e - Math.sin(Math.PI * e) * arc;
    g.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)})${spin ? ` rotate(${((1 - e) * spin).toFixed(1)})` : ''}`);
  }, tok).finally(() => g.remove());
}

export function fade(node: Element, to: number, ms: number, tok: Token): Promise<void> {
  const from = parseFloat(node.getAttribute('opacity') || '0');
  return tween(ms, (e) => node.setAttribute('opacity', (from + (to - from) * e).toFixed(3)), tok);
}
