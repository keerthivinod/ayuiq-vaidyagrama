/**
 * Drives the built console in both colour themes.
 *
 * Two things a build cannot catch and a screenshot only hints at:
 *   1. text that survived the theme switch as a literal colour and is now
 *      sitting on a background it cannot be read against;
 *   2. the theme failing to persist, or arriving after first paint.
 *
 * So this measures real computed colours against their real effective
 * backgrounds and applies the WCAG 2.1 contrast formula, per view.
 */

import { chromium } from 'playwright';

const BASE = 'http://localhost:3000';
const VIEWS = [
  'dashboard', 'cases', 'approvals', 'payments', 'journey', 'consultations',
  'taxi', 'occupancy', 'followups', 'insights', 'knowledge', 'templates',
  'automations', 'staff', 'integrations', 'audit', 'settings',
];

const consoleErrors = [];

/** Runs in the page: contrast of every visible text node against its ground. */
const AUDIT = `(() => {
  const parse = (c) => {
    const m = c.match(/rgba?\(([^)]+)\)/);
    if (!m) return null;
    const p = m[1].split(',').map(s => parseFloat(s.trim()));
    return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
  };
  const over = (fg, bg) => ({
    r: fg.r * fg.a + bg.r * (1 - fg.a),
    g: fg.g * fg.a + bg.g * (1 - fg.a),
    b: fg.b * fg.a + bg.b * (1 - fg.a),
    a: 1,
  });
  const lum = (c) => {
    const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
  };
  const ratio = (a, b) => {
    const l1 = lum(a), l2 = lum(b);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  };

  // Effective background: composite every translucent layer up to the root.
  const ground = (el) => {
    let stack = [];
    let node = el;
    while (node && node !== document.documentElement) {
      const bg = parse(getComputedStyle(node).backgroundColor);
      if (bg && bg.a > 0) { stack.push(bg); if (bg.a === 1) break; }
      node = node.parentElement;
    }
    const root = parse(getComputedStyle(document.documentElement).backgroundColor)
      || { r: 255, g: 255, b: 255, a: 1 };
    let base = stack.length && stack[stack.length - 1].a === 1 ? stack.pop() : root;
    for (let i = stack.length - 1; i >= 0; i--) base = over(stack[i], base);
    return base;
  };

  const findings = [];
  const section = document.querySelector('.view.active');
  if (!section) return findings;

  for (const el of section.querySelectorAll('*')) {
    // Only elements that render their own text.
    const own = Array.from(el.childNodes)
      .filter(n => n.nodeType === 3 && n.textContent.trim().length > 1)
      .map(n => n.textContent.trim()).join(' ');
    if (!own) continue;

    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none' || parseFloat(cs.opacity) < 0.3) continue;
    const box = el.getBoundingClientRect();
    if (box.width < 2 || box.height < 2) continue;

    const fg = parse(cs.color);
    if (!fg || fg.a === 0) continue;
    const bg = ground(el);
    const r = ratio(over(fg, bg), bg);

    const px = parseFloat(cs.fontSize);
    const bold = parseInt(cs.fontWeight, 10) >= 700;
    const large = px >= 24 || (px >= 18.66 && bold);
    const need = large ? 3.0 : 4.5;

    if (r < need) {
      findings.push({
        text: own.slice(0, 44),
        selector: el.tagName.toLowerCase() + (el.className && typeof el.className === 'string'
          ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : ''),
        colour: cs.color, on: 'rgb(' + [bg.r, bg.g, bg.b].map(Math.round).join(',') + ')',
        ratio: Math.round(r * 100) / 100, need,
      });
    }
  }
  return findings;
})()`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
page.on('pageerror', (e) => consoleErrors.push(`PAGE ERROR: ${e.message}`));

await page.goto(BASE, { waitUntil: 'networkidle' });

// ── The default must still be dark ──────────────────────────
const initial = await page.getAttribute('html', 'data-theme');
console.log(`default theme (no stored choice): ${initial}`);

await page.locator('input[type="email"], #login-email').first().fill('admin@vaidyagrama.com');
await page.locator('input[type="password"], #login-password').first().fill('demo1234');
await page.locator('button[type="submit"], #login-submit').first().click();
await page.waitForSelector('.nav-item', { timeout: 15000 });
await page.waitForTimeout(2500);

const report = {};

for (const theme of ['dark', 'light']) {
  await page.click(`[data-theme-choice="${theme}"]`);
  await page.waitForTimeout(250);
  const applied = await page.getAttribute('html', 'data-theme');
  if (applied !== theme) throw new Error(`clicked ${theme}, got ${applied}`);

  const findings = [];
  for (const view of VIEWS) {
    await page.click(`#nav-${view}`);
    await page.waitForTimeout(300);
    const bad = await page.evaluate(AUDIT);
    for (const f of bad) findings.push({ view, ...f });
  }

  // The agent console, including a hard-blocked scenario.
  await page.click('#nav-agent');
  await page.waitForSelector('.agent-scenario', { timeout: 10000 });
  await page.waitForTimeout(400);
  for (const f of await page.evaluate(AUDIT)) findings.push({ view: 'agent', ...f });

  report[theme] = findings;
  await page.click('#nav-dashboard');
  await page.waitForTimeout(300);
  await page.screenshot({ path: `tools/verify-theme-${theme}.png`, fullPage: false });
}

// ── Persistence, and arrival before first paint ─────────────
await page.click('[data-theme-choice="light"]');
await page.waitForTimeout(150);
await page.reload({ waitUntil: 'commit' });
const atCommit = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
await page.waitForLoadState('networkidle');
const afterLoad = await page.getAttribute('html', 'data-theme');
console.log(`after reload: at commit=${atCommit}, settled=${afterLoad}`);

await page.click('[data-theme-choice="dark"]');
await page.waitForTimeout(150);

for (const theme of ['dark', 'light']) {
  const f = report[theme];
  console.log(`\n=== ${theme.toUpperCase()}: ${f.length} contrast failures ===`);
  const seen = new Map();
  for (const x of f) {
    const key = `${x.selector}|${x.colour}|${x.on}`;
    if (!seen.has(key)) seen.set(key, { ...x, views: new Set() });
    seen.get(key).views.add(x.view);
  }
  for (const x of [...seen.values()].sort((a, b) => a.ratio - b.ratio)) {
    console.log(`  ${String(x.ratio).padStart(5)}:1 (need ${x.need})  ${x.selector}  ${x.colour} on ${x.on}  [${[...x.views].slice(0, 4).join(', ')}]  "${x.text}"`);
  }
}

console.log(`\n=== console errors: ${consoleErrors.length} ===`);
consoleErrors.slice(0, 12).forEach(e => console.log('  ' + e));

await browser.close();
