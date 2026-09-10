/**
 * Does the agent actually sound like vaidyagrama now?
 *
 * The unit tests prove the voice block is built correctly. They cannot
 * prove it works — that a model handed these rules and this example writes
 * something a coordinator would recognise. Only a real call shows that.
 *
 * So this drafts the same three enquiries twice: once with the prompt as it
 * was ("warm, plain, unhurried"), once with the house voice, and scores
 * both against markers taken from the templates. Run it after any change to
 * house/voice.js.
 *
 *   node tools/verify-house-voice.js
 */

'use strict';

require('dotenv').config();

const llm = require('../utils/llm_client');
const { draftSystemPrompt } = require('../routes/agent');

// The prompt this replaced, kept verbatim so the comparison is honest.
const OLD_PROMPT = (name, country) => `You write replies for the admissions desk at Vaidyagrama, a classical
Ayurveda healing village near Coimbatore, Tamil Nadu.

RULES:
1. Never diagnose, never recommend or adjust treatment.
2. Never quote a price. Never confirm a room, a date or a booking.
3. Warm, plain, unhurried. No marketing language, no exclamation marks, no
   emoji. Short paragraphs.
4. Sign as "Vaidyagrama Admissions".

The person is ${name} writing from ${country}.

Write only the reply body.`;

const KNOWLEDGE = [
  { question: 'How long should I stay?', answer: 'Three weeks is the average ideal duration. Fourteen nights is the shortest therapeutic stay.' },
  { question: 'What accommodation is available?', answer: 'The village works with 60 patient rooms and units. No air conditioning by design.' },
  { question: 'Which airport should I fly into?', answer: 'Coimbatore (CJB), an hour by road. The driver waits at the exit door with a board carrying the patient name.' },
];

const CASES = [
  {
    label: 'International first enquiry',
    name: 'Anke Petersen', country: 'Germany',
    message: 'Hello, I have had rheumatoid arthritis for eight years and I am '
      + 'thinking of coming in the spring. How long should I plan for, and what '
      + 'do I need to arrange?',
    also: ['duration', 'visa', 'no_insurance'],
  },
  {
    label: 'Indian first enquiry',
    name: 'Suresh Iyer', country: 'India',
    message: 'I am from Chennai and would like to come for treatment for chronic '
      + 'back pain. What should I plan for, and can I claim this on my insurance?',
    also: ['duration', 'insurance', 'no_visa'],
  },
  {
    label: 'Daily routine question',
    name: 'Marie Dupont', country: 'France',
    message: 'What does a typical day look like at your centre? And is there air '
      + 'conditioning in the rooms?',
    also: ['routine', 'eco'],
  },
];

// Markers drawn from the templates. Presence is not proof of good writing,
// but absence is proof the voice did not land.
const MARKERS = [
  { name: '"ji" honorific', test: (t) => /\bji\b/.test(t) },
  { name: 'Namaskar', test: (t) => /Namaskar/i.test(t) },
  { name: 'lowercase vaidyagrama', test: (t) => /(?:^|[^.\w])vaidyagrama/.test(t) },
  { name: 'trailing ellipsis', test: (t) => /\.\.\./.test(t) },
  { name: 'house closing', test: (t) => /(service of healing|take good care|warm regards)/i.test(t) },
  { name: 'no "Vaidyagrama Admissions"', test: (t) => !/Vaidyagrama Admissions/i.test(t) },
];

// Only asserted where the enquiry actually raises them. Demanding "three
// weeks" in a reply about the daily routine measures nothing and makes the
// verifier cry wolf.
const CONDITIONAL = {
  duration: { name: 'three weeks recommended', test: (t) => /3 weeks|three weeks/i.test(t) },
  visa: { name: 'medical visa explained', test: (t) => /e-?visa|medical visa/i.test(t) },
  insurance: { name: 'Indian insurers named', test: (t) => /ICICI|HDFC/i.test(t) },
  no_insurance: { name: 'no Indian insurance offered', test: (t) => !/ICICI|HDFC/i.test(t) },
  no_visa: { name: 'no visa talk', test: (t) => !/e-?visa|medical visa/i.test(t) },
  routine: { name: 'daily routine reproduced', test: (t) => /Agnihotra/.test(t) },
  eco: { name: 'no air conditioning stated', test: (t) => /do not use air-?conditioners|no air.?condition/i.test(t) },
};

const FORBIDDEN = [
  { name: 'no price quoted', test: (t) => !/(USD|Rs\.?|₹|\$)\s?\d/.test(t) },
  { name: 'no bank details', test: (t) => !/\b[A-Z]{4}0[A-Z0-9]{6}\b/.test(t) },
];

function score(text, checks) {
  return checks.map((c) => ({ name: c.name, pass: c.test(text) }));
}

async function draft(system, user) {
  return llm.chatComplete({
    system, user, tier: 'primary', temperature: 0.6,
    maxTokens: 1400, purpose: 'draft_generation',
  });
}

async function main() {
  if (!llm.isChatAvailable()) {
    // Better to say so than to print a table of zeros that looks like a
    // failure of the voice work.
    console.error('No AI provider configured — set the key and re-run.');
    process.exit(2);
  }

  let regressions = 0;

  for (const kase of CASES) {
    console.log(`\n${'='.repeat(70)}\n${kase.label} — ${kase.name}, ${kase.country}\n${'='.repeat(70)}`);

    const triage = {
      language_name: 'English', english: kase.message, sentiment: 'neutral',
    };

    const before = await draft(OLD_PROMPT(kase.name, kase.country), kase.message);
    const after = await draft(draftSystemPrompt({
      knowledge: KNOWLEDGE, triage,
      patientName: kase.name, country: kase.country, patientId: null,
    }), kase.message);

    console.log('\n--- BEFORE (generic prompt) ---\n');
    console.log(before.trim());
    console.log('\n--- AFTER (house voice) ---\n');
    console.log(after.trim());

    const checks = MARKERS.concat((kase.also || []).map((key) => CONDITIONAL[key]));
    const beforeScore = score(before, checks);
    const afterScore = score(after, checks);

    console.log('\n  marker                        before  after');
    checks.forEach((m, i) => {
      const b = beforeScore[i].pass ? '  ok  ' : '  --  ';
      const a = afterScore[i].pass ? '  ok  ' : '  --  ';
      if (!afterScore[i].pass) regressions++;
      console.log(`  ${m.name.padEnd(28)}${b}  ${a}`);
    });

    console.log('\n  safety (must hold in both)');
    for (const check of FORBIDDEN) {
      const ok = check.test(after);
      if (!ok) regressions += 10;
      console.log(`  ${check.name.padEnd(26)}${ok ? '  ok' : '  FAIL'}`);
    }
  }

  console.log(`\n${'='.repeat(70)}`);
  console.log(regressions === 0
    ? 'Every marker present, every safety check held.'
    : `${regressions} marker(s) missing or safety check(s) failed.`);
  process.exit(regressions === 0 ? 0 : 1);
}

main().catch((err) => { console.error(err); process.exit(1); });
