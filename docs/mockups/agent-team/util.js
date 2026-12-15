/** Small helpers shared by the mockup's scripts. */
(function (VG) {
  'use strict';

  const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

  /** Escapes text for HTML and SVG markup. Names come from a settings form. */
  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (c) => ENTITIES[c]);
  }

  /** Mixes a #rrggbb colour towards black (amount < 0) or white (amount > 0). */
  function shade(hex, amount) {
    const n = parseInt(hex.slice(1), 16);
    const channels = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    const target = amount < 0 ? 0 : 255;
    const mixed = channels.map((c) => Math.round(c + (target - c) * Math.abs(amount)));
    return `#${mixed.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  /** Human time for a stage: "14.6 s", "0.2 s", or "under 1 ms". */
  function duration(ms) {
    if (ms < 1) return 'under 1 ms';
    if (ms < 100) return `${ms} ms`;
    return `${(ms / 1000).toFixed(1)} s`;
  }

  function titleCase(text) {
    return String(text || '')
      .toLowerCase()
      .replace(/_/g, ' ')
      .replace(/\b[a-z]/g, (c) => c.toUpperCase());
  }

  function sentenceCase(text) {
    const s = String(text || '').replace(/_/g, ' ').toLowerCase();
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

  function prefersReducedMotion() {
    return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  VG.util = { esc, shade, clamp, duration, titleCase, sentenceCase, prefersReducedMotion };
})(window.VG = window.VG || {});
