/**
 * A request made on the public site must land in the staff console.
 *
 * Both of these used to return a reference number from demo mode and
 * store nothing: the patient saw a confirmation, and no queue, case or
 * audit line ever knew about it.
 */
import { chromium } from 'playwright';

const errs = [];
const b = await chromium.launch();
const site = await b.newPage({ viewport: { width: 1280, height: 900 } });
site.on('pageerror', e => errs.push('SITE: ' + e.message));

const iso = d => d.toISOString().slice(0, 10);
const soon = iso(new Date(Date.now() + 12 * 864e5));

// ── Consultation, from the patient site ─────────────────────
await site.goto('http://localhost:3000/book', { waitUntil: 'networkidle' });
await site.locator('#tab-consultation').click();
await site.waitForTimeout(1200);
await site.selectOption('#doctorSelect', { index: 1 });
await site.waitForTimeout(400);
await site.fill('#consultDate', soon);
await site.waitForTimeout(1200);
await site.locator('.slot').first().click();
await site.fill('#healthConcern', 'Persistent insomnia and anxiety for two years.');
await site.fill('#guestName', 'Lars Andersen');
await site.fill('#guestEmail', 'lars.andersen@example.dk');
await site.fill('#guestPhone', '+45 20 11 22 33');
await site.selectOption('#guestCountry', 'Denmark');
await site.click('#consultationForm button[type="submit"]');
await site.waitForTimeout(2500);
console.log('consultation submitted :', (await site.locator('#results h2').innerText()).trim());

// ── Free chat, from the patient site ────────────────────────
await site.locator('#tab-free').click();
await site.waitForTimeout(300);
await site.fill('#freeName', 'Meera Krishnan');
await site.fill('#freeEmail', 'meera.k@example.in');
await site.fill('#freePhone', '+91 98450 11223');
await site.selectOption('#freeCountry', 'India');
await site.fill('#freeHealth', 'Recurring digestive trouble; not sure if this is the right place.');
await site.click('#freeForm button[type="submit"]');
await site.waitForTimeout(2500);
console.log('free chat submitted    :', (await site.locator('#results h2').innerText()).trim());

// ── Now look for both in the staff console ──────────────────
const console_ = await b.newPage({ viewport: { width: 1440, height: 900 } });
console_.on('pageerror', e => errs.push('CONSOLE: ' + e.message));
await console_.goto('http://localhost:3000', { waitUntil: 'networkidle' });
await console_.locator('input[type="email"]').first().fill('admin@vaidyagrama.com');
await console_.locator('input[type="password"]').first().fill('demo1234');
await console_.locator('button[type="submit"]').first().click();
await console_.waitForSelector('.nav-item');
await console_.waitForTimeout(2500);

const seenIn = async (view, needle) => {
  await console_.click(`#nav-${view}`);
  await console_.waitForTimeout(700);
  const text = await console_.locator(`#view-${view}`).innerText();
  return text.includes(needle);
};

console.log('\nLars Andersen (consultation)');
console.log('  in Cases         :', await seenIn('cases', 'Lars Andersen'));
console.log('  in Consultations :', await seenIn('consultations', 'Lars Andersen'));
console.log('  in Audit log     :', await seenIn('audit', 'Lars Andersen'));

console.log('\nMeera Krishnan (free chat)');
console.log('  in Cases         :', await seenIn('cases', 'Meera Krishnan'));
console.log('  in Follow-ups    :', await seenIn('followups', 'Meera Krishnan'));
console.log('  in Audit log     :', await seenIn('audit', 'Meera Krishnan'));

await console_.click('#notification-bell');
await console_.waitForTimeout(900);
const notifs = await console_.locator('#notif-list').innerText();
console.log('\nNotifications raised for both:',
  notifs.includes('Lars Andersen') && notifs.includes('Meera Krishnan'));

console.log(`\npage errors: ${errs.length}`);
errs.slice(0, 6).forEach(e => console.log('  ' + e));
await b.close();
