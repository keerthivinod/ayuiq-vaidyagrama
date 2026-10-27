/**
 * AyuIQ — Outreach: what the notes say
 *
 * Every note is written in the house voice described in house/voice.js —
 * "Dear <name> ji", "Namaskar!" on its own line, lower-case vaidyagrama,
 * "&", the trailing ellipsis, and one of the house's own closing lines
 * with nothing after it.
 *
 * WHY THESE ARE WRITTEN OUT RATHER THAN GENERATED
 * -----------------------------------------------
 * These are the notes that go to people who did not just write to us:
 * strangers on a list, and patients recovering at home. A model asked to
 * "write a gentle follow-up" will, some fraction of the time, promise an
 * outcome, mention a price, or sound like a newsletter. A fixed text can
 * be read once by the medical director and then trusted every time.
 *
 * The model still writes — once a person replies, the conversation moves
 * to the agent's normal drafting path, with its grounding, its clinical
 * hard-blocks and its approval queue. That is where judgement is needed.
 *
 * WHAT NEVER APPEARS
 * ------------------
 * Prices, discounts, outcomes, "book now", deadlines, and any claim about
 * what a treatment will do. The test suite holds every note to that.
 */

'use strict';

const { residencyOf } = require('../house/voice');

const SUBJECT = 'Ayurveda care at vaidyagrama';

function firstName(name) {
  const first = String(name || '').trim().split(/\s+/)[0] || '';
  // A single initial or an email-like token is not a name to greet.
  return /^[A-Za-zÀ-ɏ'-]{2,}$/.test(first) ? first : '';
}

function greeting(contact) {
  const name = firstName(contact.name);
  return name ? `Dear ${name} ji\n\nNamaskar!` : 'Namaskar!';
}

/** How we came to know them, in the house's words. */
function connectionLine(contact) {
  const condition = contact.condition_hint ? ` for ${String(contact.condition_hint).toLowerCase()}` : '';
  switch (contact.source_kind) {
    case 'past_patient':
      return `It has been some time since your stay with us at vaidyagrama, & you have been in our thoughts...`;
    case 'event':
      return `Thank you for connecting with us${contact.source ? ` at ${contact.source}` : ''}...`;
    case 'referral':
      return `${contact.source ? `${contact.source} shared` : 'A friend of vaidyagrama shared'} that you may be looking at Ayurveda care${condition}, & so we thought to write to you...`;
    case 'past_enquiry':
    default:
      return `Thank you for connecting with us some time ago about Ayurveda care${condition}...`;
  }
}

function firstNoteClosing(contact) {
  return residencyOf(contact.country) === 'india' ? 'Thank you & take good care.' : 'Yours in the service of healing,';
}

function practicalLine(contact) {
  return residencyOf(contact.country) === 'india'
    ? 'We are about an hour\'s drive from Coimbatore airport, & our regular taxi can meet you there.'
    : 'For guests travelling from outside India, we give a treatment recommendation letter for the medical e-visa, & our regular taxi can meet you at Coimbatore airport.';
}

const OPT_OUT_LINE = 'If you would rather we did not write again, simply reply "stop" & we shall respect that.';

const BODIES = {
  // ── Prospect track ─────────────────────────────────────────
  introduction: (c) => [
    greeting(c),
    connectionLine(c),
    'We are writing simply to ask how you are keeping, & whether Ayurveda care is still something you are considering, for yourself or for someone close to you.',
    'If it would help, one of our vaidyas can speak with you online first, to understand your health & suggest whether a stay at vaidyagrama would be suitable. There is no obligation in this.',
    'We are here to help you with the info and processes.',
    OPT_OUT_LINE,
    firstNoteClosing(c),
  ],

  gentle_follow_up: (c) => [
    greeting(c),
    'Trust all is well with you & all with you. Best regards!',
    'We hope that our earlier note reached you... Please let us know if you may need any more info or assistance at this point of time, to take your Ayurveda plans forward.',
    'We are here and shall wait to hear from you. Thanks.',
    'Take care',
  ],

  helpful_note: (c) => [
    greeting(c),
    'Trust all is well with you & all with you.',
    'A few things people often ask us, in case they are useful...',
    'It is good to plan for at least 3 weeks of ayurveda care here, as it is the average ideal duration. Before anything is decided, our physicians like to understand your health through a short online consultation, along with any medical reports you may have.',
    practicalLine(c),
    'If any of this raises a question, do write back & we shall be happy to help.',
    'Take care',
  ],

  door_open: (c) => [
    greeting(c),
    'We have written a couple of times & do not wish to crowd your inbox, so this will be our last note for now.',
    'Whenever the time is right for you, we are here, & shall be happy to offer all suitable Ayurveda care here for you at vaidyagrama. Our best regards!',
    'Take care',
  ],

  checking_back: (c) => [
    greeting(c),
    'Trust all is well with you & all with you.',
    'When we last wrote, you had mentioned it was not quite the right time, & we said we would check back... So here we are, simply to ask whether your plans have moved at all.',
    'If they have, we are here to help you with the info and processes. If not, there is no need to reply, & we shall not write again unless you ask us to.',
    'Take care',
  ],

  // ── After-care track ───────────────────────────────────────
  welfare_check: (c) => [
    greeting(c),
    'Trust you reached home well & are settling back in...',
    'We wanted to ask how you have been feeling since your stay at vaidyagrama, & how you are finding the food & the medicines at home.',
    `If anything has changed, or anything worries you, please do tell us. Your message will go to ${c.vaidya_name || 'your vaidya'}.`,
    'Take care',
  ],

  regimen_check: (c) => [
    greeting(c),
    'Trust all is well with you & all with you.',
    'It has been about two weeks since you returned home. How are you keeping up with the routine your vaidya suggested — the food, the rest & the medicines?',
    'If the medicines are running low, or you have any question about them, do let us know & we shall arrange it with your vaidya.',
    'Take care',
  ],

  progress_check: (c) => [
    greeting(c),
    'Trust all is well with you & all with you.',
    'It has been some weeks now since your stay with us, & we would be glad to hear how you are.',
    `If it would help, a follow-up online consultation with ${c.vaidya_name || 'your vaidya'} can be arranged, to review how things are. Just reply & we shall set it up.`,
    'Take care',
  ],

  annual_return: (c) => [
    greeting(c),
    'Trust all is well with you & all with you.',
    'Some of our patients choose to come back for a stay each year. If that is something you are considering, it will be good to plan a little ahead, so that we are able to offer you space in your preferred dates.',
    'We are here for any further assistance as well.',
    'Take care',
  ],
};

const SUBJECTS = {
  introduction: SUBJECT,
  gentle_follow_up: `Re: ${SUBJECT}`,
  helpful_note: `Re: ${SUBJECT}`,
  door_open: `Re: ${SUBJECT}`,
  checking_back: SUBJECT,
  welfare_check: 'How are you keeping?',
  regimen_check: 'Your routine at home',
  progress_check: 'How are you now?',
  annual_return: 'Looking ahead',
};

/** { subject, body } for a contact at a step. Throws on an unknown step. */
function composeMessage(contact, stepKey) {
  const build = BODIES[stepKey];
  if (!build) throw new Error(`No outreach note for step "${stepKey}"`);
  return {
    subject: SUBJECTS[stepKey],
    body: build(contact).filter(Boolean).join('\n\n'),
  };
}

module.exports = { composeMessage, firstName, STEP_KEYS: Object.keys(BODIES) };
