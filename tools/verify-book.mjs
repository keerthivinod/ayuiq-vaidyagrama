/**
 * The public admissions page, end to end, under the strict CSP.
 *
 * A CSP violation surfaces as a console error and a page that renders but
 * does nothing, which is exactly how the previous version failed.
 */
import { chromium } from 'playwright';

const errs = [];
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
p.on('pageerror', e => errs.push('PAGE: ' + e.message));

await p.goto('http://localhost:4817/book', { waitUntil: 'networkidle' });
await p.waitForTimeout(700);

// ── The selects that were arbitrarily short ─────────────────
console.log('adults options  :', await p.locator('#adults option').count(), '(was 4)');
console.log('children options:', await p.locator('#children option').count(), '(was 3, max 2 children)');
console.log('adults default  :', await p.locator('#adults').inputValue(), '(was 2)');

// ── Tabs ────────────────────────────────────────────────────
console.log('tabs            :', await p.locator('[role="tab"]').count(),
  '| stay panel visible =', await p.locator('#panel-stay').isVisible());
await p.locator('#tab-free').click();
await p.waitForTimeout(200);
console.log('free tab click  : free visible =', await p.locator('#panel-free').isVisible(),
  '| stay hidden =', !(await p.locator('#panel-stay').isVisible()));
console.log('country options :', await p.locator('#freeCountry option').count(), '(was 15 incl. "Other")');
const hasUAE = await p.locator('#freeCountry option', { hasText: 'United Arab Emirates' }).count();
const hasMexico = await p.locator('#freeCountry option', { hasText: 'Mexico' }).count();
console.log('  UAE present   :', hasUAE > 0, '| Mexico present:', hasMexico > 0, '(both are in our own patient records)');

// ── Minimum-stay warning ────────────────────────────────────
await p.locator('#tab-stay').click();
await p.waitForTimeout(200);
const iso = d => d.toISOString().slice(0, 10);
const d1 = new Date(Date.now() + 30*864e5), dShort = new Date(Date.now() + 33*864e5);
await p.fill('#checkIn', iso(d1));
await p.fill('#checkOut', iso(dShort));
await p.waitForTimeout(300);
console.log('\n3-night stay    :', (await p.locator('#stayLength').innerText()).trim(),
  '| warning shown =', await p.locator('#stayWarning .notice').count() > 0);

const dLong = new Date(Date.now() + 51*864e5);
await p.fill('#checkOut', iso(dLong));
await p.waitForTimeout(300);
console.log('21-night stay   :', (await p.locator('#stayLength').innerText()).trim(),
  '| warning shown =', await p.locator('#stayWarning .notice').count() > 0);

// ── Search, grouped ─────────────────────────────────────────
await p.click('#searchForm button[type="submit"]');
await p.waitForTimeout(2500);
const cards = await p.locator('.room').count();
console.log('\nroom cards      :', cards, '(was 8 near-identical cards)');
for (const t of await p.locator('.room').allInnerTexts()) {
  console.log('  •', t.replace(/\s+/g, ' ').trim().slice(0, 95));
}

// ── Request flow ────────────────────────────────────────────
await p.locator('.room button', { hasText: 'Request this cottage' }).first().click();
await p.waitForSelector('#requestForm', { timeout: 5000 });
console.log('\nmodal opens     : yes | country options =', await p.locator('#rqCountry option').count());

// Consent gate.
await p.fill('#rqName', 'Elena Fischer');
await p.fill('#rqEmail', 'elena.fischer@example.de');
await p.fill('#rqPhone', '+49 170 5551234');
await p.selectOption('#rqCountry', 'Germany');
await p.fill('#rqCondition', 'Chronic migraine, eight years');
await p.fill('#rqMedication', 'Propranolol 40mg daily');
await p.click('#requestForm button[type="submit"]');
await p.waitForTimeout(500);
console.log('without consent : blocked =', await p.locator('#rqError .form-error').count() > 0,
  '|', (await p.locator('#rqError').innerText()).trim().slice(0, 60));

await p.check('#rqConsent');
await p.click('#requestForm button[type="submit"]');
await p.waitForTimeout(2500);
const received = await p.locator('.done h2').count() ? (await p.locator('.done h2').innerText()).trim() : '(none)';
const ref = await p.locator('.reference strong').count() ? (await p.locator('.reference strong').innerText()).trim() : '(none)';
console.log('with consent    :', received, '| reference =', ref);

// Escape closes.
await p.keyboard.press('Escape');
await p.waitForTimeout(300);
console.log('escape closes   :', !(await p.locator('#bookingModal').isVisible()));

console.log(`\nconsole errors (CSP violations appear here): ${errs.length}`);
errs.slice(0, 10).forEach(e => console.log('  ' + e));
await b.close();
