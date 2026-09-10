/**
 * No screen a customer sees should name the AI vendor.
 *
 * The console used to attribute answers to "anthropic/claude-sonnet-5",
 * which tells a hospital which supplier we resell and nothing they can
 * act on. This walks every view, runs the agent, and fails on any
 * vendor string reaching the screen.
 */
import { chromium } from 'playwright';

const VENDOR = /claude|anthropic|openrouter|openai|gpt-[0-9]|sonnet|haiku|gemini/i;
const VIEWS = ['dashboard','cases','approvals','payments','journey','consultations','taxi',
  'occupancy','followups','insights','knowledge','templates','automations','staff',
  'integrations','audit','settings'];

const errs = [];
const hits = [];
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1440, height: 1000 } });
p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
p.on('pageerror', e => errs.push('PAGE: ' + e.message));

await p.goto('http://localhost:3000', { waitUntil: 'networkidle' });
await p.locator('input[type="email"]').first().fill('admin@vaidyagrama.com');
await p.locator('input[type="password"]').first().fill('demo1234');
await p.locator('button[type="submit"]').first().click();
await p.waitForSelector('.nav-item'); await p.waitForTimeout(2500);

for (const v of VIEWS) {
  await p.click(`#nav-${v}`);
  await p.waitForTimeout(320);
  const t = await p.locator(`#view-${v}`).innerText();
  const m = t.match(VENDOR);
  if (m) hits.push(`${v}: "${t.split('\n').find(l => VENDOR.test(l))?.trim().slice(0,70)}"`);
}
console.log('views walked        :', VIEWS.length);
console.log('vendor names on screen:', hits.length);
hits.forEach(h => console.log('   ✗ ' + h));

// ── The agent console, fully exercised ──────────────────────
await p.click('#nav-agent');
await p.waitForSelector('.agent-scenario', { timeout: 15000 });
await p.click('#agent-run');
await p.waitForSelector('.agent-stage', { timeout: 90000 });
await p.waitForTimeout(800);

const stages = await p.locator('.agent-stage').allInnerTexts();
console.log('\nstage trace:');
stages.forEach(s => console.log('   ' + s.replace(/\s+/g, ' ').trim()));

await p.fill('#agent-question', 'How full are we today?');
await p.press('#agent-question', 'Enter');
await p.waitForSelector('.agent-answer-card', { timeout: 90000 });
await p.waitForTimeout(500);
console.log('\nanswer footer :', (await p.locator('.agent-answer-meta').first().innerText()).replace(/\s+/g,' ').trim());

const agentText = await p.locator('#view-agent').innerText();
const agentHit = agentText.match(VENDOR);
console.log('vendor in agent view:', agentHit ? `✗ ${agentHit[0]}` : 'none');

await p.screenshot({ path: 'tools/verify-attribution.png' });
console.log('\nconsole errors:', errs.length);
errs.slice(0,5).forEach(e => console.log('  ' + e));
await b.close();
process.exit(hits.length || agentHit ? 1 : 0);
