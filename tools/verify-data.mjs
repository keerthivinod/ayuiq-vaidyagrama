/**
 * Checks the things a customer reads off the screen: the condition text,
 * the channel label, the pipeline counts, and whether the filters filter.
 */
import { chromium } from 'playwright';

const errors = [];
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', e => errors.push(`PAGE ERROR: ${e.message}`));

await page.goto('http://localhost:4817', { waitUntil: 'networkidle' });
await page.locator('input[type="email"]').first().fill('admin@vaidyagrama.com');
await page.locator('input[type="password"]').first().fill('demo1234');
await page.locator('button[type="submit"]').first().click();
await page.waitForSelector('.nav-item');
await page.waitForTimeout(2500);

// ── Live feed: conditions and channel labels ────────────────
const feed = await page.locator('#live-feed .feed-preview').allInnerTexts();
const placeholders = feed.filter(t => t.includes('No condition recorded')).length;
console.log(`Live feed    : ${feed.length} rows, ${placeholders} say "No condition recorded"`);
console.log(`  first row  : ${feed[0]}`);
console.log(`  raw enums shown: ${feed.filter(t => /[A-Z]{2,}_[A-Z]{2,}|WHATSAPP/.test(t)).length}`);

// ── Pipeline ───────────────────────────────────────────────
const stages = await page.locator('.pipeline-stage').allInnerTexts();
console.log(`Pipeline     : ${stages.map(s => s.replace(/\s+/g, ' ').trim()).join(' | ')}`);
const zeroes = stages.filter(s => /\b0$/.test(s.replace(/\s+/g, ' ').trim())).length;
console.log(`  stages reading zero: ${zeroes}/${stages.length}`);

// ── Approvals ──────────────────────────────────────────────
await page.click('#nav-approvals');
await page.waitForTimeout(700);
const approvalText = await page.locator('#approvals-list').innerText();
console.log(`Approvals    : "No condition recorded" occurrences = ${(approvalText.match(/No condition recorded/g) || []).length}`);

// ── Filters ────────────────────────────────────────────────
await page.click('#nav-cases');
await page.waitForTimeout(700);
const total = await page.locator('#cases-table-container tbody tr').count();

await page.selectOption('#filter-channel', 'WHATSAPP');
await page.waitForTimeout(900);
const whatsapp = await page.locator('#cases-table-container tbody tr').count();

await page.selectOption('#filter-channel', '');
await page.selectOption('#filter-priority', 'HIGH');
await page.waitForTimeout(900);
const high = await page.locator('#cases-table-container tbody tr').count();

await page.selectOption('#filter-priority', '');
await page.fill('#case-search', 'psoriasis');
await page.waitForTimeout(1100);
const searched = await page.locator('#cases-table-container tbody tr').count();
const searchedName = searched ? await page.locator('#cases-table-container tbody tr').first().innerText() : '';

await page.fill('#case-search', '');
await page.waitForTimeout(900);
const restored = await page.locator('#cases-table-container tbody tr').count();

console.log(`Filters      : all=${total}  channel=WHATSAPP -> ${whatsapp}  priority=HIGH -> ${high}`);
console.log(`  search "psoriasis" -> ${searched} (${searchedName.split('\n')[0]})   cleared -> ${restored}`);

console.log(`\nconsole errors: ${errors.length}`);
errors.slice(0, 8).forEach(e => console.log('  ' + e));
await page.screenshot({ path: 'tools/verify-data-dark.png' });
await browser.close();
