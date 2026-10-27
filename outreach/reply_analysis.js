/**
 * AyuIQ — Outreach: reading a reply
 *
 * When someone answers a note, three questions have to be settled before
 * anything else happens, and settled the same way every time:
 *
 *   1. Have they asked us to stop?          -> we stop, permanently.
 *   2. Is there something a doctor must see? -> a doctor sees it, now.
 *   3. How close are they to coming?        -> admissions knows who to call.
 *
 * WHY THIS IS RULES AND NOT A MODEL
 * ---------------------------------
 * Questions 1 and 2 are safety questions. "Stop" must be honoured whether
 * or not a model is configured, reachable, or in a good mood. A patient
 * writing "the pain is back" must reach a vaidya even in demo mode with no
 * API key. Rules can be read, tested, and argued with; a missed opt-out or
 * a missed relapse is not something to leave to sampling.
 *
 * The conversation itself — the actual reply — still goes through the
 * agent's normal drafting path. This module only decides where it goes.
 *
 * ERRING
 * ------
 * Clinical matching errs towards the doctor. A false alarm costs a vaidya
 * thirty seconds; a missed one costs a patient. Negation is recognised
 * only in its plainest forms ("no pain", "pain has gone").
 */

'use strict';

const { extractEntities } = require('../message_analyzer');

// Only a short message that is essentially "stop" counts on that word
// alone: "I had to stop the medicines" is a clinical message, not an
// unsubscribe.
const BARE_STOP = /^\s*(please\s+)?(stop|unsubscribe|remove|opt[\s-]?out)(\s+(please|now|it|this|thanks|thank you))?[\s.!]*$/i;
const OPT_OUT = [
  /\bunsubscribe\b/i,
  /\bremove me\b/i,
  /\b(don'?t|do not|please don'?t)\s+(contact|write|message|email|e-mail|text)\b/i,
  /\bno more (messages|emails|mails|notes)\b/i,
  /\bnot interested\b/i,
  /\bstop (writing|messaging|emailing|sending|contacting)\b/i,
  /\bleave me alone\b/i,
  /\bopt(ed)?[\s-]?out\b/i,
  /\b(don'?t|do not)\s+(send|call|bother|disturb)\b/i,
  /\bstop (texting|calling|bothering)\b/i,
  /\btake me off\b/i,
  /\bremove (my|this) (email|number|address|name)\b/i,
];

// "No thanks" ends a conversation only when it is the whole message.
const SHORT_DECLINE = /^\s*(no,?\s*(thanks|thank you)|not for me|not interested)[\s,.!]*$/i;

const WRONG_PERSON = [
  /\bwrong (number|person|email|address)\b/i,
  /\bwho is this\b/i,
  /\bi (don'?t|do not) know (you|who)\b/i,
  /\bnever (enquired|inquired|contacted|written)\b/i,
];

// Needs care in the next hours, not the next working day.
const EMERGENCY = [
  /\bchest pain\b/i,
  /\b(can'?t|cannot|unable to|difficulty|trouble) breath/i,
  /\bshort(ness)? of breath\b/i,
  /\bunconscious\b|\bfaint(ed|ing)\b|\bpassed out\b/i,
  /\bseizures?\b|\bconvuls/i,
  /\bvomiting blood\b|\bblood in (my )?(vomit|stool|urine)\b|\bheavy bleeding\b/i,
  /\b(suicid|kill myself|end my life|self[- ]harm)/i,
  /\bstroke\b|\bnumb(ness)? (in|on) (my )?(face|arm|leg)\b/i,
  /\bsevere allergic\b|\bswollen (throat|tongue)\b/i,
];

const CLINICAL = [
  /\bpain\b/i, /\bache\b|\baching\b/i, /\bfever\b/i, /\bbleed/i, /\brash\b/i,
  /\bitch/i, /\bswell/i, /\bside[- ]?effects?\b/i, /\bvomit/i, /\bnause/i,
  /\bdiarrh/i, /\bloose motion/i, /\bconstipat/i, /\bdizz/i, /\bbreathless/i,
  /\bflare/i, /\brelaps/i, /\bworse\b|\bworsen/i, /\bnot improv/i,
  /\bcame back\b|\bcoming back\b|\bis back\b|\bhas returned\b/i,
  /\ballerg/i, /\binfection\b/i, /\bburning\b/i, /\bweak(ness)?\b/i,
  /\bcan'?t sleep\b|\binsomnia\b/i, /\b(stopped|stop|stopping) (the |my )?(medicine|medicines|tablets|kashayam|oil)/i,
  /\bunwell\b|\bnot (feeling )?well\b|\bsick\b/i,
];

// Running low, or asking for more. Not a symptom — but it is the vaidya's
// prescription, so it goes to the vaidya rather than to admissions.
const REMEDIES = '(medicine|medicines|tablets|kashayam|oil|oils|ghee|churna|powder|lehyam)';
const MEDICINE_REQUEST = [
  new RegExp(`\\b(more|refill|repeat|re-?order|another (bottle|course|batch))\\b.{0,30}\\b${REMEDIES}\\b`, 'i'),
  new RegExp(`\\b${REMEDIES}\\b.{0,25}\\b(run|runs|running|ran) out\\b`, 'i'),
  new RegExp(`\\b${REMEDIES}\\b.{0,25}\\b(finish|finished|finishing|almost done)\\b`, 'i'),
  new RegExp(`\\bout of (my |the )?${REMEDIES}\\b`, 'i'),
];

// "no pain", "pain has gone", "without any itching"
// Negation is only trusted when it is tied to the very word it negates:
// "no pain", or "pain has gone". An earlier version cancelled any symptom
// within thirty characters of "gone", so "the fever is gone but the pain
// is back" read as good news — exactly the relapse a doctor must see.
const NEGATED_BEFORE = /\b(no|without|zero|hardly any|free of|free from)\s+(\w+\s+){0,2}$/i;
const NEGATED_AFTER = /^\S*\s+((is|has|have|are|was|got)\s+)?((much|completely|almost|now|all)\s+)?(gone|vanished|disappeared|resolved|reduced|less|better|cleared|healed)\b/i;

const CONSULTATION = [
  /\bconsult(ation)?\b/i, /\b(talk|speak|chat) (to|with) (a |the |your )?(doctor|vaidya|physician)/i,
  /\bvideo call\b|\bzoom\b|\bonline (session|call|meeting)\b/i, /\bcall me\b|\bcan we (talk|speak)\b/i,
];

const READY_TO_BOOK = [
  /\bbook(ing)?\b/i, /\breserve\b|\breservation\b/i, /\bavailab(le|ility)\b/i,
  /\b(want|would like|planning|plan|hope|hoping) to (come|visit|stay)\b/i,
  /\b(arrive|arriving|come|coming) (in|on|by|around|next)\b/i,
  /\badvance\b|\bdeposit\b/i, /\bvisa\b/i, /\bflight\b/i, /\bwhich dates\b|\bwhat dates\b/i,
];

const NOT_NOW = [
  /\bnot (right )?now\b/i, /\bmaybe later\b/i, /\blater this year\b/i, /\bnext year\b/i,
  /\bnot (at )?this time\b/i, /\bbusy (right )?now\b/i, /\bin a few months\b/i,
  /\bget back to you\b/i, /\bnot (quite )?the right time\b/i, /\bnot yet\b/i,
];

const QUESTION = [
  /\?/, /\bhow (much|long|many)\b/i, /\bcost\b|\bprice\b|\bfees?\b|\btariff\b|\bcharges?\b/i,
  /\bwhat (is|are|does|do)\b/i, /\bdetails\b|\bmore info/i, /\bbrochure\b/i,
];

const POSITIVE = [
  /\bthank(s| you)\b/i, /\binterested\b/i, /\byes\b/i, /\bsounds good\b/i, /\bkind of you\b/i,
  /\bdoing (well|fine|good|better)\b/i, /\bfeeling (well|fine|good|better)\b/i, /\ball (is )?well\b/i,
];

const MONTHS = /\b(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)\b/i;
const TIMEFRAME = /\b(next (week|month|year|spring|summer|autumn|winter)|this (month|year|winter|summer)|in \d+ (weeks?|months?)|after (the )?(monsoon|diwali|christmas|new year))\b/i;

const any = (patterns, text) => patterns.some((re) => re.test(text));

/** Clinical words present in the text, ignoring the plainly negated ones. */
function clinicalMentions(text) {
  const hits = [];
  for (const re of CLINICAL) {
    const flags = re.flags.includes('g') ? re.flags : `${re.flags}g`;
    const global = new RegExp(re.source, flags);
    let m;
    while ((m = global.exec(text))) {
      const before = text.slice(Math.max(0, m.index - 30), m.index);
      const after = text.slice(m.index + m[0].length);
      if (!NEGATED_BEFORE.test(before) && !NEGATED_AFTER.test(after)) {
        hits.push(m[0].toLowerCase());
      }
    }
  }
  return [...new Set(hits)];
}

/** Details worth carrying into the case, so nobody has to ask twice. */
function collectDetails(text, { track = 'prospect' } = {}) {
  const entities = extractEntities(text);
  const details = {};
  if (entities.health_condition) details.condition = entities.health_condition;
  if (any(CONSULTATION, text)) details.consultation_wanted = true;

  // Travel plans belong to prospects. A patient at home writing "the
  // medicines run out next week" is not planning a stay next week.
  if (track === 'post_discharge') return details;

  if (entities.stay_duration_days) details.duration_days = entities.stay_duration_days;
  if (entities.travel_companions) details.companions = entities.travel_companions;
  if (entities.country) details.country = entities.country;

  const month = text.match(MONTHS);
  const frame = text.match(TIMEFRAME);
  if (entities.arrival_date_raw) details.timeframe = entities.arrival_date_raw;
  else if (frame) details.timeframe = frame[0];
  else if (month && /\b(in|by|around|during|this|next|from)\s+\w*\s*$/i.test(text.slice(0, month.index))) {
    details.timeframe = month[0];
  }
  return details;
}

/**
 * @param {string} text   the reply
 * @param {{track?: string}} context
 * @returns {{
 *   category: string, label: string, needs_doctor: boolean,
 *   urgency: 'urgent'|'high'|'normal', stop_contact: boolean,
 *   signals: string[], details: object
 * }}
 */
function analyseReply(text, { track = 'prospect' } = {}) {
  const body = String(text || '').trim();
  const details = collectDetails(body, { track });
  const result = (category, label, extra = {}) => ({
    category, label, needs_doctor: false, urgency: 'normal', stop_contact: false,
    signals: [], details, ...extra,
  });

  if (!body) return result('unclear', 'Empty reply');

  // Safety first: an emergency outranks an opt-out in the same message.
  if (any(EMERGENCY, body)) {
    return result('emergency', 'Possible emergency — doctor alerted now', {
      needs_doctor: true, urgency: 'urgent', signals: ['emergency wording'],
    });
  }

  const clinical = clinicalMentions(body);
  const isAfterCare = track === 'post_discharge';

  const declines = BARE_STOP.test(body) || (!isAfterCare && SHORT_DECLINE.test(body));
  if (declines || (any(OPT_OUT, body) && !(isAfterCare && clinical.length))) {
    return result('opt_out', 'Asked us not to write again', { stop_contact: true });
  }
  if (any(WRONG_PERSON, body)) {
    return result('wrong_person', 'Not the right person', { stop_contact: true });
  }

  // After discharge, any health complaint goes to the doctor, and so does
  // a prospect who describes a worsening condition.
  if (clinical.length && (isAfterCare || /\bworse|worsen|severe|unbearable|getting bad/i.test(body))) {
    return result('clinical_concern', 'Health concern — doctor alerted', {
      needs_doctor: true, urgency: 'high', signals: clinical,
    });
  }
  if (any(MEDICINE_REQUEST, body)) {
    return result('medicine_request', 'Asking about medicines — for their vaidya', {
      needs_doctor: true, signals: ['medicine request'],
    });
  }
  if (any(CONSULTATION, body)) {
    return result('wants_consultation', 'Wants to speak with a vaidya', {
      needs_doctor: isAfterCare, signals: ['consultation request'],
    });
  }
  if (any(READY_TO_BOOK, body) && !any(NOT_NOW, body)) {
    return result('ready_to_book', 'Planning to come', { signals: ['booking / travel wording'] });
  }
  if (any(NOT_NOW, body)) {
    return result('not_now', 'Not the right time yet', { signals: ['timing'] });
  }
  if (any(QUESTION, body)) {
    return result('question', 'Has questions', { signals: ['question'] });
  }
  if (any(POSITIVE, body)) {
    return result('positive', isAfterCare ? 'Doing well' : 'Warm reply', { signals: ['positive'] });
  }
  return result('unclear', 'Replied — needs a person to read it');
}

module.exports = { analyseReply, clinicalMentions, collectDetails };
