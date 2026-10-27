/**
 * The journey view: collapsed by default, expands on click, and searches
 * by name, email, phone and date range.
 */
import { chromium } from 'playwright';

const errs = [];
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
p.on('pageerror', e => errs.push('PAGE: ' + e.message));

await p.goto('http://localhost:4817', { waitUntil: 'networkidle' });
await p.locator('input[type="email"]').first().fill('admin@vaidyagrama.com');
await p.locator('input[type="password"]').first().fill('demo1234');
await p.locator('button[type="submit"]').first().click();
await p.waitForSelector('.nav-item'); await p.waitForTimeout(2500);
await p.click('#nav-journey'); await p.waitForTimeout(800);

const rows = await p.locator('.journey-row').count();
const height = await p.evaluate(() => document.querySelector('#journey-content').scrollHeight);
const rowH = await p.evaluate(() => Math.round(document.querySelector('.journey-row').getBoundingClientRect().height));
const openAtStart = await p.locator('.journey-detail').count();
console.log(`collapsed    : ${rows} journeys, row ${rowH}px, total ${height}px (was 10099px for 8)`);
console.log(`open at start: ${openAtStart}  (must be 0)`);

// ── Expand / collapse one ───────────────────────────────────
await p.locator('.journey-head').first().click();
await p.waitForTimeout(300);
const afterOpen = await p.locator('.journey-detail').count();
const stagesShown = await p.locator('.journey-detail .jstage').count();
const detailH = await p.evaluate(() => Math.round(document.querySelector('.journey-detail').getBoundingClientRect().height));
const aria = await p.locator('.journey-head').first().getAttribute('aria-expanded');
console.log(`after click  : ${afterOpen} open, ${stagesShown} stages, detail ${detailH}px tall, aria-expanded=${aria}`);
const dates = await p.locator('.journey-detail .jstage-when').allInnerTexts();
console.log(`  stage dates: ${dates.slice(0,3).map(d=>d.trim()).join('  |  ')}`);
console.log(`  "not reached"/real split: ${dates.filter(d=>d.includes('not reached')).length} pending, ${dates.filter(d=>!d.includes('not reached')).length} dated`);

await p.locator('.journey-head').first().click();
await p.waitForTimeout(300);
console.log(`after 2nd    : ${await p.locator('.journey-detail').count()} open (must be 0)`);

// ── Search: name ────────────────────────────────────────────
const total = rows;
await p.fill('#journey-search', 'margaret');
await p.waitForTimeout(400);
console.log(`\nsearch name  : "margaret" -> ${await p.locator('.journey-row').count()} of ${total}  |  ${(await p.locator('.journey-name').first().innerText()).trim()}`);

// ── Search: email ───────────────────────────────────────────
await p.fill('#journey-search', 'example.co.uk');
await p.waitForTimeout(400);
console.log(`search email : "example.co.uk" -> ${await p.locator('.journey-row').count()}  |  ${(await p.locator('.journey-name').first().innerText()).trim()}`);

// ── Search: phone, typed without the spacing ────────────────
await p.fill('#journey-search', '7700900123');
await p.waitForTimeout(400);
const phoneHits = await p.locator('.journey-row').count();
console.log(`search phone : "7700900123" (no spaces) -> ${phoneHits}  |  ${phoneHits ? (await p.locator('.journey-name').first().innerText()).trim() : '-'}`);

// ── Search: nothing matches ─────────────────────────────────
await p.fill('#journey-search', 'zzzznobody');
await p.waitForTimeout(400);
console.log(`no match     : rows=${await p.locator('.journey-row').count()}, message shown=${await p.locator('.journey-empty').count() > 0}`);
await p.fill('#journey-search', '');
await p.waitForTimeout(400);

// ── Date range: arrivals in a window ────────────────────────
const arrivals = await p.evaluate(() =>
  [...document.querySelectorAll('.journey-arrival')].map(e => e.textContent.trim()));
await p.selectOption('#journey-date-field', 'arrivalOn');
const from = new Date(); from.setDate(from.getDate() + 1);
const to = new Date();   to.setDate(to.getDate() + 30);
const iso = d => d.toISOString().slice(0,10);
await p.fill('#journey-from', iso(from));
await p.fill('#journey-to', iso(to));
await p.waitForTimeout(500);
const inWindow = await p.locator('.journey-row').count();
console.log(`\ndate range   : arrivals ${iso(from)} .. ${iso(to)} -> ${inWindow} of ${total}`);
console.log(`  badge shown: ${await p.locator('.journey-summary-filtered').count() > 0}`);
console.log(`  summary    : ${(await p.locator('.journey-summary').innerText()).replace(/\s+/g,' ').trim()}`);

// ── Clear ───────────────────────────────────────────────────
await p.click('#journey-clear');
await p.waitForTimeout(400);
console.log(`clear        : back to ${await p.locator('.journey-row').count()} of ${total}`);

// ── Expand all / collapse all ───────────────────────────────
await p.click('#journey-expand-all');
await p.waitForTimeout(500);
console.log(`expand all   : ${await p.locator('.journey-detail').count()} open, button now "${(await p.locator('#journey-expand-all').innerText()).trim()}"`);
await p.click('#journey-expand-all');
await p.waitForTimeout(500);
console.log(`collapse all : ${await p.locator('.journey-detail').count()} open`);

await p.screenshot({ path: 'tools/verify-journey-collapsed.png' });
await p.locator('.journey-head').nth(1).click();
await p.waitForTimeout(400);
await p.screenshot({ path: 'tools/verify-journey-expanded.png' });

console.log(`\nconsole errors: ${errs.length}`);
errs.slice(0,8).forEach(e => console.log('  ' + e));
await b.close();
