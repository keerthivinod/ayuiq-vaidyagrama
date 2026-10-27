/**
 * Airport transfers: collapsed, ordered by landing time, and searchable.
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
await p.click('#nav-taxi'); await p.waitForTimeout(800);

const rows = await p.locator('.taxi-row').count();
const h = await p.evaluate(() => document.querySelector('#taxi-content').scrollHeight);
const rowH = await p.evaluate(() => Math.round(document.querySelector('.taxi-row').getBoundingClientRect().height));
console.log(`collapsed     : ${rows} transfers, row ${rowH}px, total ${h}px (was 4 cards, 308px each, 587px)`);
console.log(`open at start : ${await p.locator('.journey-detail').count()} (must be 0)`);
console.log(`summary       : ${(await p.locator('.journey-summary').innerText()).replace(/\s+/g,' ').trim()}`);

console.log('\nrow order (soonest landing first):');
for (const t of await p.locator('.taxi-head').allInnerTexts()) {
  console.log('   ' + t.replace(/\s+/g, ' ').trim());
}

// ── Expand ──────────────────────────────────────────────────
await p.locator('.taxi-head').first().click();
await p.waitForTimeout(300);
console.log(`\nafter click   : ${await p.locator('.journey-detail').count()} open, aria-expanded=${await p.locator('.taxi-head').first().getAttribute('aria-expanded')}`);
console.log(`  facts       : ${(await p.locator('.journey-detail-facts').innerText()).replace(/\s+/g,' ').trim()}`);
console.log(`  actions     : ${(await p.locator('.taxi-actions-row').innerText()).replace(/\s+/g,' ').trim()}`);
await p.locator('.taxi-head').first().click();
await p.waitForTimeout(300);
console.log(`after 2nd     : ${await p.locator('.journey-detail').count()} open`);

// ── Filters ─────────────────────────────────────────────────
await p.selectOption('#taxi-status', 'requested');
await p.waitForTimeout(400);
console.log(`\nstatus=requested : ${await p.locator('.taxi-row').count()} of ${rows}`);
await p.selectOption('#taxi-status', '');
await p.fill('#taxi-search', 'EK 528');
await p.waitForTimeout(400);
console.log(`flight "EK 528"  : ${await p.locator('.taxi-row').count()} — ${(await p.locator('.journey-name').first().innerText()).trim()}`);
await p.fill('#taxi-search', 'Rajesh');
await p.waitForTimeout(400);
console.log(`driver "Rajesh"  : ${await p.locator('.taxi-row').count()} — ${(await p.locator('.journey-name').first().innerText()).trim()}`);
await p.fill('#taxi-search', 'zzz');
await p.waitForTimeout(400);
console.log(`no match         : rows=${await p.locator('.taxi-row').count()}, message=${await p.locator('.journey-empty').count() > 0}`);
await p.click('#taxi-clear');
await p.waitForTimeout(400);
console.log(`clear            : back to ${await p.locator('.taxi-row').count()}`);

await p.click('#taxi-expand-all');
await p.waitForTimeout(400);
console.log(`expand all       : ${await p.locator('.journey-detail').count()} open, button "${(await p.locator('#taxi-expand-all').innerText()).trim()}"`);
await p.click('#taxi-expand-all');
await p.waitForTimeout(400);
console.log(`collapse all     : ${await p.locator('.journey-detail').count()} open`);

await p.screenshot({ path: 'tools/verify-taxi.png' });
console.log(`\nconsole errors: ${errs.length}`);
errs.slice(0,6).forEach(e => console.log('  ' + e));
await b.close();
