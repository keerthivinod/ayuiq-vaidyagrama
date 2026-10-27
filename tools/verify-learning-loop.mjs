/**
 * The learning loop, driven the way a coordinator would drive it.
 *
 * Click Edit Draft, change the greeting, click Edit Draft again to accept
 * the change, then Approve & Send — and check the lesson that follows.
 */
import { chromium } from 'playwright';

const errs = [];
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1440, height: 1000 } });
p.on('pageerror', e => errs.push('PAGE: ' + e.message));
p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });

// Start from the seeded data every time, so the run is repeatable.
await fetch('http://localhost:4817/api/v1/demo/reset', { method: 'POST' });

await p.goto('http://localhost:4817', { waitUntil: 'networkidle' });
await p.locator('input[type="email"]').first().fill('admin@vaidyagrama.com');
await p.locator('input[type="password"]').first().fill('demo1234');
await p.locator('button[type="submit"]').first().click();
await p.waitForSelector('.nav-item'); await p.waitForTimeout(2500);

await p.click('#nav-approvals'); await p.waitForTimeout(900);
const card = p.locator('[id^="approval-"]').filter({ hasText: 'Margaret' }).first();
const draftId = (await card.getAttribute('id')).replace('approval-', '');
console.log('draft:', draftId);

// Edit Draft -> textarea appears
await card.locator('[data-action="editReply"]').click();
await p.waitForTimeout(400);
const ta = p.locator(`#draft-edit-${draftId}`);
console.log('editor visible after Edit Draft:', await ta.isVisible());

const original = await ta.inputValue();
await ta.fill(original.replace('Dear Margaret,', 'Dear Margaret ji,'));

// Edit Draft again -> accepts the change
await card.locator('[data-action="editReply"]').click();
await p.waitForTimeout(500);

// Approve & Send
await card.locator('[data-action="approveReply"]').click();
await p.waitForTimeout(3000);
const toasts = await p.locator('.toast').allInnerTexts();
console.log('\ntoasts after approve:');
toasts.forEach(t => console.log('   ' + t.replace(/\s+/g, ' ').trim()));

// ── The lesson should be waiting for review ─────────────────
await p.click('#nav-lessons'); await p.waitForTimeout(1500);
const ji = p.locator('.lesson-card.proposed').filter({ hasText: 'Margaret ji' }).first();
console.log('\nlesson proposed  :', await ji.count() > 0);
console.log('  instruction    :', (await ji.locator('.lesson-instruction').innerText()).trim());
console.log('  scope          :', (await ji.locator('.lesson-scope').innerText()).trim());
console.log('  evidence shown :', await ji.locator('.lesson-evidence').count() > 0);

await ji.locator('[data-lesson-approve]').click();
await p.waitForTimeout(2200);
console.log('\nafter approval:');
console.log('  in force       :', await p.locator('.lesson-card.active').count());
console.log('  superseded     :', await p.locator('.lesson-card.superseded').count());
const active = await p.locator('.lesson-card.active .lesson-instruction').allInnerTexts();
active.forEach(a => console.log('     · ' + a.replace(/\s+/g, ' ').trim()));

await p.screenshot({ path: 'tools/verify-learning-loop.png' });
console.log('\nerrors:', errs.length); errs.slice(0, 5).forEach(e => console.log('  ' + e));
await b.close();
