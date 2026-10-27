/**
 * Outreach & after-care, driven through the console like a coordinator:
 * read the pace strip, edit and send a note, read the replies split
 * between doctors and admissions, filter to after-care, open a person,
 * record a "stop", add a list, change the pace — in both themes.
 *
 *   BASE=http://localhost:4817 node tools/verify-outreach.mjs
 */
import { chromium } from 'playwright';
import path from 'node:path';

const BASE = process.env.BASE || 'http://localhost:4817';
const SHOTS = process.env.SHOTS || 'tools';
const errs = [];
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1440, height: 1000 } });
p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
p.on('pageerror', (e) => errs.push('PAGE: ' + e.message));

const text = async (sel) => (await p.locator(sel).first().innerText()).replace(/\s+/g, ' ').trim();
const shot = (name) => p.screenshot({ path: path.join(SHOTS, `verify-outreach-${name}.png`), fullPage: false });

await p.goto(BASE, { waitUntil: 'networkidle' });
await p.locator('input[type="email"]').first().fill('admin@vaidyagrama.com');
await p.locator('input[type="password"]').first().fill('demo1234');
await p.locator('button[type="submit"]').first().click();
await p.waitForSelector('.nav-item');
await p.waitForTimeout(1500);

await p.click('#nav-outreach');
await p.waitForSelector('.or-pace');
console.log(`title        : ${await text('#page-title')}`);
console.log(`pace         : ${await text('.or-pace-mode')}`);
console.log(`gauges       : ${(await p.locator('.or-gauge-figure').allInnerTexts()).map((t) => t.replace(/\s+/g, '')).join(' | ')}`);
console.log(`badge        : ${await text('#badge-outreach')}`);

const cards = await p.locator('.or-card').count();
console.log(`waiting      : ${cards} notes`);
console.log(`first note   : ${await text('.or-card .or-step')}  —  ${await text('.or-card .or-who span')}`);
await shot('waiting');

// ── Edit, then send ─────────────────────────────────────────
const note = p.locator('.or-card .or-note').first();
await note.fill(`${await note.inputValue()}\n`.replace(/\n$/, ' (edited)'));
console.log(`edited flag  : ${await p.locator('.or-card .or-edited').first().isVisible()}`);
await p.locator('.or-card [data-or="send"]').first().click();
await p.waitForTimeout(800);
console.log(`after send   : ${await p.locator('.or-card').count()} notes waiting (was ${cards})  toast="${await text('.toast:last-child').catch(() => '-')}"`);

// ── Skip one ────────────────────────────────────────────────
await p.locator('.or-card [data-or="skip"]').first().click();
await p.waitForTimeout(800);
console.log(`after skip   : ${await p.locator('.or-card').count()} notes waiting`);

// ── Run a round ─────────────────────────────────────────────
await p.click('[data-or="run"]');
await p.waitForTimeout(1000);
console.log(`round        : ${await text('.toast:last-child').catch(() => '-')}`);

// ── Replies ─────────────────────────────────────────────────
await p.click('[data-tab="replies"]');
await p.waitForTimeout(400);
const cols = await p.locator('.or-columns > section').all();
console.log(`doctors col  : ${await cols[0].locator('.or-reply').count()} replies — ${(await cols[0].locator('.or-reply .or-pill').allInnerTexts()).filter((t) => /concern|emergency|well/i.test(t)).join(' / ')}`);
console.log(`admissions   : ${await cols[1].locator('.or-reply').count()} replies — ${(await cols[1].locator('.or-reply .or-reply-read .or-pill:first-child').allInnerTexts()).join(' / ')}`);
await shot('replies');

// ── Everyone, filtered ──────────────────────────────────────
await p.click('[data-tab="everyone"]');
await p.waitForTimeout(400);
const everyone = await p.locator('.or-row').count();
await p.click('[data-track="post_discharge"]');
await p.waitForTimeout(500);
console.log(`everyone     : ${everyone} people; after-care filter -> ${await p.locator('.or-row').count()}`);
await p.click('[data-track=""]');
await p.waitForTimeout(400);
await p.fill('#or-search', 'yuki');
await p.waitForTimeout(700);
console.log(`search yuki  : ${await p.locator('.or-row').count()} — ${await text('.or-row strong')}`);
await shot('everyone');

// ── One person: record a reply that came by phone ───────────
await p.locator('.or-row').first().click();
await p.waitForSelector('#or-modal .or-panel-head');
console.log(`panel        : ${await text('#or-modal h3')} — timeline items ${await p.locator('#or-modal .or-tl-item').count()}`);
await p.fill('#or-reply-text', 'Please stop writing to me.');
await p.click('[data-panel="reply"]');
await p.waitForTimeout(800);
console.log(`routed       : ${await text('#or-reply-result')}`);
await p.keyboard.press('Escape');
await p.fill('#or-search', '');
await p.waitForTimeout(700);

// ── Add a list ──────────────────────────────────────────────
await p.click('[data-or="import"]');
await p.fill('#or-csv', 'name,email,phone,country,whatsapp_opt_in\nAsha Rao,asha@example.in,98450 11111,India,yes\nNo Contact,,,India,\nlaura bianchi,laura.bianchi@example.it,,Italy,');
await p.click('[data-import]');
await p.waitForTimeout(500);
console.log(`no consent   : modal still open=${await p.locator('#or-modal').count() > 0}, result="${await text('#or-import-result').catch(() => '')}"`);
await p.check('#or-consent');
await p.click('[data-import]');
await p.waitForTimeout(800);
console.log(`import       : ${await text('#or-import-result')}`);
await shot('import');
await p.keyboard.press('Escape');

// ── Pace & limits ───────────────────────────────────────────
await p.click('[data-or="settings"]');
await p.fill('input[data-key="daily_new_limit"]', '5');
await p.check('input[name="or-mode"][value="auto"]');
await p.click('[data-save]');
await p.waitForTimeout(800);
console.log(`settings     : ${await text('.or-pace-mode')} | first-note limit -> ${(await p.locator('.or-gauge-figure').nth(1).innerText()).replace(/\s+/g, '')}`);
await p.click('[data-or="settings"]');
await p.check('input[name="or-mode"][value="review"]');
await p.click('[data-save]');
await p.waitForTimeout(600);

// ── Both themes, and a phone ────────────────────────────────
await p.click('[data-tab="waiting"]');
await p.click('[data-theme-choice="light"]');
await p.waitForTimeout(400);
await shot('light');
await p.click('[data-tab="replies"]');
await p.waitForTimeout(300);
await shot('replies-light');
await p.click('[data-theme-choice="dark"]');
await p.setViewportSize({ width: 390, height: 860 });
await p.waitForTimeout(400);
const overflow = await p.evaluate(() => document.querySelector('#outreach-content').scrollWidth - document.querySelector('#outreach-content').clientWidth);
console.log(`phone width  : horizontal overflow ${overflow}px`);
await shot('phone');

console.log(`\nconsole errors: ${errs.length ? errs.join('\n  ') : 'none'}`);
await b.close();
