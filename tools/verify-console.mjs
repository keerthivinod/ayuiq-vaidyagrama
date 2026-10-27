/**
 * Drives the built staff console in a real browser: signs in, opens every
 * view, and reports what actually rendered.
 *
 * The point is to catch what a build cannot: a renderer reading a field
 * the adapter does not produce, a view that stays empty, a console error.
 */

import { chromium } from 'playwright';

const BASE = 'http://localhost:4817';
const VIEWS = [
  'dashboard', 'cases', 'approvals', 'payments', 'journey', 'consultations',
  'taxi', 'occupancy', 'followups', 'insights', 'knowledge', 'templates',
  'automations', 'staff', 'integrations', 'audit', 'settings',
];

const errors = [];
const results = [];

const browser = await chromium.launch();
const page = await browser.newPage();

page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text());
});
page.on('pageerror', (e) => errors.push(`PAGE ERROR: ${e.message}`));

await page.goto(BASE, { waitUntil: 'networkidle' });

// ── Sign in ─────────────────────────────────────────────────
const emailField = page.locator('input[type="email"], #login-email').first();
await emailField.waitFor({ timeout: 10000 });
await emailField.fill('admin@vaidyagrama.com');
await page.locator('input[type="password"], #login-password').first().fill('demo1234');
await page.locator('button[type="submit"], #login-submit').first().click();

await page.waitForSelector('.nav-item', { timeout: 15000 });
await page.waitForTimeout(2500);   // let hydrate() settle

console.log('signed in\n');

// ── Walk every view ─────────────────────────────────────────
for (const view of VIEWS) {
  await page.click(`#nav-${view}`);
  await page.waitForTimeout(450);

  const section = page.locator(`#view-${view}`);
  const text = (await section.innerText()).trim();
  const rows = await section.locator('tr, .payment-card, .journey-card, .kb-item, .template-card, .setting-row, .taxi-card, .followup-card, .insight-card, .integration-card, .draft-card, .case-row').count();
  const banner = await section.locator('.demo-banner').count();

  results.push({ view, chars: text.length, rows, banner });
}

// ── Agent console ───────────────────────────────────────────
await page.click('#nav-agent');
await page.waitForSelector('.agent-scenario', { timeout: 10000 });
const scenarioCount = await page.locator('.agent-scenario').count();

// Run the emergency scenario: the one that must hard-block. The picture
// plays it through, and the technical trace fills in underneath.
await page.locator('[data-scenario="emergency"]').click();
await page.click('#agent-run');
await page.waitForSelector('#agent-output .agent-score, #agent-output .agent-warning', { state: 'attached', timeout: 60000 });
const alarmRaised = await page.waitForFunction(
  () => document.querySelector('#at-wrap-incoming svg')?.classList.contains('alarm'), null, { timeout: 30000 },
).then(() => true, () => false);
await page.waitForFunction(() => document.querySelectorAll('.at-card.is-done').length === 6, null, { timeout: 90000 });
await page.waitForTimeout(500);

const emergencyShown = await page.locator('#agent-output .agent-emergency').count();
const score = (await page.locator('#agent-output .agent-score').first().textContent().catch(() => '?')).replace(/\s+/g, '');
const tier = await page.locator('#agent-output .agent-tier').first().textContent().catch(() => '?');
const draft = ((await page.locator('#agent-output .agent-draft').first().textContent().catch(() => '')) || '').slice(0, 90);
const handedTo = await page.locator('#at-caption-incoming .at-caption-text').textContent();

// The Outreach room loads from the outreach agent's own state.
await page.click('#at-tab-outreach');
await page.waitForSelector('#at-wrap-outreach svg', { timeout: 10000 });
await page.waitForFunction(() => !/Loading/.test(document.querySelector('#at-caption-outreach .at-caption-label').textContent), null, { timeout: 15000 });
const outreachCaption = await page.locator('#at-caption-outreach .at-caption-text').textContent();
await page.click('#at-tab-incoming');

// Written beside the script rather than into the repo root, and ignored
// by git: it is a diagnostic artefact, not a source file.
await page.screenshot({ path: 'tools/verify-console.png', fullPage: false });

// ── Report ──────────────────────────────────────────────────
console.log('VIEW            CHARS  ROWS  DEMO-BANNER');
for (const r of results) {
  const flag = r.chars < 120 ? '  <-- LOOKS EMPTY' : '';
  console.log(
    r.view.padEnd(15),
    String(r.chars).padStart(5),
    String(r.rows).padStart(5),
    String(r.banner).padStart(6),
    flag
  );
}

console.log('\nAGENT CONSOLE');
console.log('  scenarios       :', scenarioCount);
console.log('  emergency banner:', emergencyShown ? 'shown' : 'MISSING');
console.log('  alarm in picture:', alarmRaised ? 'raised' : 'MISSING');
console.log('  score / tier    :', score, '/', tier);
console.log('  draft opens with:', JSON.stringify(draft));
console.log('  handed over     :', JSON.stringify(handedTo));
console.log('  outreach room   :', JSON.stringify((outreachCaption || '').slice(0, 110)));

console.log('\nconsole errors:', errors.length);
errors.slice(0, 8).forEach((e) => console.log('  -', e.slice(0, 160)));

await browser.close();
