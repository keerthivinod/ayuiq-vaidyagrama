/**
 * Exercises the controls that were dead: topbar Refresh, "+ New Case"
 * and its modal. Each was rendered, took a click, and did nothing.
 */
import { chromium } from 'playwright';

const BASE = 'http://localhost:3000';
const errors = [];
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', e => errors.push(`PAGE ERROR: ${e.message}`));

await page.goto(BASE, { waitUntil: 'networkidle' });
await page.locator('input[type="email"]').first().fill('admin@vaidyagrama.com');
await page.locator('input[type="password"]').first().fill('demo1234');
await page.locator('button[type="submit"]').first().click();
await page.waitForSelector('.nav-item');
await page.waitForTimeout(2500);

// ── Refresh ─────────────────────────────────────────────────
await page.click('#nav-cases');
await page.waitForTimeout(500);
const before = await page.locator('#cases-table-container tr').count();
await page.click('#refresh-btn');
await page.waitForSelector('.toast', { timeout: 8000 });
const refreshToast = (await page.locator('.toast').first().innerText()).trim();
await page.waitForTimeout(1200);
const after = await page.locator('#cases-table-container tr').count();
console.log(`Refresh      : toast="${refreshToast}"  rows ${before} -> ${after}`);

// ── New case ────────────────────────────────────────────────
await page.click('#new-case-btn');
await page.waitForSelector('#new-case-form input[name="name"]', { timeout: 5000 });
console.log('New Case     : modal opened, fields =',
  await page.locator('#new-case-form [name]').count());

const NAME = 'Ingrid Solberg';
await page.fill('#new-case-form input[name="name"]', NAME);
await page.fill('#new-case-form input[name="country"]', 'Norway');
await page.fill('#new-case-form input[name="health_condition"]', 'Post-viral fatigue, 14 months');
await page.selectOption('#new-case-form select[name="channel"]', 'VOICE_CALL');
await page.selectOption('#new-case-form select[name="priority"]', 'HIGH');
await page.click('#new-case-save');
await page.waitForTimeout(2000);

const modalOpen = await page.locator('#new-case-modal').isVisible();
const listed = await page.locator(`#cases-table-container:has-text("${NAME}")`).count();
console.log(`             : modal closed=${!modalOpen}  appears in queue=${listed > 0}`);

// It must survive a reload -- i.e. the server stored it, the DOM did not.
await page.reload({ waitUntil: 'networkidle' });
await page.waitForSelector('.nav-item');
await page.waitForTimeout(2500);
await page.click('#nav-cases');
await page.waitForTimeout(700);
const persisted = await page.locator(`#cases-table-container:has-text("${NAME}")`).count();
console.log(`             : still there after reload=${persisted > 0}`);

// And it must be in the audit trail.
await page.click('#nav-audit');
await page.waitForTimeout(700);
const audited = await page.locator(`#audit-content:has-text("${NAME}")`).count();
console.log(`             : audit line written=${audited > 0}`);

// ── Empty name is refused ───────────────────────────────────
await page.click('#nav-cases');
await page.waitForTimeout(400);
await page.click('#new-case-btn');
await page.waitForSelector('#new-case-save');
await page.click('#new-case-save');
await page.waitForTimeout(600);
console.log('Blank name   : modal stays open =', await page.locator('#new-case-modal').isVisible());
await page.click('#new-case-cancel');
await page.waitForTimeout(300);
console.log('Cancel       : modal closed =', !(await page.locator('#new-case-modal').isVisible()));

// ── Light theme, with the modal open, for a look ────────────
await page.click('[data-theme-choice="light"]');
await page.waitForTimeout(300);
await page.click('#new-case-btn');
await page.waitForTimeout(400);
await page.screenshot({ path: 'tools/verify-newcase-light.png' });
await page.click('#new-case-cancel');
await page.click('[data-theme-choice="dark"]');
await page.waitForTimeout(300);

console.log(`\nconsole errors: ${errors.length}`);
errors.slice(0, 10).forEach(e => console.log('  ' + e));
await browser.close();
