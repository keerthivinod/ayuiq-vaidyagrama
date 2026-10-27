/**
 * The two "ask the record" panels.
 *
 * They used to print the model's markdown verbatim — asterisks around
 * every name, ISO dates mid-sentence, one unbroken block. This checks
 * both that the structure arrives and that none of that syntax survives
 * to the screen.
 */
import { chromium } from 'playwright';

const errs = [];
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1440, height: 1000 } });
p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
p.on('pageerror', e => errs.push('PAGE: ' + e.message));

await p.goto('http://localhost:4817', { waitUntil: 'networkidle' });
await p.locator('input[type="email"]').first().fill('admin@vaidyagrama.com');
await p.locator('input[type="password"]').first().fill('demo1234');
await p.locator('button[type="submit"]').first().click();
await p.waitForSelector('.nav-item'); await p.waitForTimeout(2500);
await p.click('#nav-agent');
await p.waitForSelector('.agent-scenario', { timeout: 15000 });

const clean = (t) => ({
  asterisks: /\*\*/.test(t),
  isoDates: /\d{4}-\d{2}-\d{2}/.test(t),
  bulletChars: /^\s*[-*]\s/m.test(t),
});

// ── Ask, submitted with Enter ───────────────────────────────
await p.fill('#agent-question', 'Which patients are waiting on us right now?');
await p.press('#agent-question', 'Enter');
await p.waitForSelector('.agent-waiting', { timeout: 5000 });
console.log('waiting state   :', (await p.locator('.agent-waiting').innerText()).trim());
await p.waitForSelector('.agent-answer-card', { timeout: 90000 });
await p.waitForTimeout(500);

let text = await p.locator('#agent-answer').innerText();
console.log('enter submits   : yes');
console.log('structured      :', await p.locator('#agent-answer .agent-answer-headline').count() > 0);
console.log('headline        :', (await p.locator('#agent-answer .agent-answer-headline').innerText()).trim().slice(0, 100));
console.log('records         :', await p.locator('#agent-answer .agent-record').count());
console.log('raw syntax      :', JSON.stringify(clean(text)));

// ── A question the record cannot answer ─────────────────────
await p.fill('#agent-question', 'What was our revenue in 2019?');
await p.press('#agent-question', 'Enter');
await p.waitForSelector('.agent-answer-card', { timeout: 90000 });
await p.waitForTimeout(2000);
console.log('\nunanswerable    :', (await p.locator('#agent-answer .agent-answer-headline').innerText()).trim().slice(0, 130));

// ── Handover ────────────────────────────────────────────────
await p.click('#agent-brief');
await p.waitForSelector('#agent-briefing .agent-waiting', { timeout: 5000 });
await p.waitForSelector('#agent-briefing .agent-answer-card', { timeout: 120000 });
await p.waitForTimeout(600);

const sections = await p.locator('#agent-briefing .agent-handover-section h4').allInnerTexts();
console.log('\nhandover sections:', sections.map(s => s.trim()).join(' | '));
console.log('handover lines   :', await p.locator('#agent-briefing .agent-handover-section li').count());
const bText = await p.locator('#agent-briefing').innerText();
console.log('summary          :', (await p.locator('#agent-briefing .agent-answer-headline').innerText()).trim().slice(0, 110));
console.log('raw syntax       :', JSON.stringify(clean(bText)));

await p.locator('#agent-briefing').scrollIntoViewIfNeeded();
await p.screenshot({ path: 'tools/verify-ask-panels.png' });
console.log('\nconsole errors:', errs.length);
errs.slice(0, 5).forEach(e => console.log('  ' + e));
await b.close();
