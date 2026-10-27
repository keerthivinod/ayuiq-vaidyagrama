/**
 * AyuIQ — Outreach: how likely is this person to come?
 *
 * A number on its own is a guess wearing a lab coat. Every score here
 * carries the reasons that produced it, in the words a coordinator would
 * use, so the team can see why someone sits at the top of the list — and
 * overrule it when they know better.
 *
 * The weights follow what the admissions team already knows: someone who
 * has stayed before is the likeliest guest there is; asking to speak with
 * a vaidya is the strongest single signal; dates and a duration mean the
 * plan is real; silence after every note means it is not, for now.
 */

'use strict';

const BANDS = [
  { min: 70, band: 'likely',   label: 'Likely to come' },
  { min: 40, band: 'warm',     label: 'Interested' },
  { min: 15, band: 'early',    label: 'Early days' },
  { min: 0,  band: 'unlikely', label: 'Unlikely for now' },
];

const SOURCE_POINTS = {
  past_patient: [25, 'Has stayed with us before'],
  referral:     [15, 'Came through a referral'],
  past_enquiry: [10, 'Enquired before'],
  event:        [5,  'Met us at an event'],
};

const REPLY_POINTS = {
  ready_to_book:      [35, 'Talking about dates or booking'],
  wants_consultation: [30, 'Asked to speak with a vaidya'],
  question:           [15, 'Asking practical questions'],
  positive:           [8,  'Replied warmly'],
  unclear:            [3,  'Replied'],
  not_now:            [-10, 'Said it is not the right time yet'],
};

function bandFor(score) {
  return BANDS.find((b) => score >= b.min);
}

/**
 * @param contact  the outreach contact (track, source_kind, touches, details)
 * @param latest   the latest reply analysis, if any
 * @returns {{ score: number, band: string, label: string, reasons: string[] }}
 */
function scoreLikelihood(contact, latest = null) {
  if (contact.stage === 'opted_out' || latest?.stop_contact) {
    return { score: 0, ...strip(bandFor(0)), reasons: ['Asked us not to write'] };
  }

  let score = 5;
  const reasons = [];
  const add = ([points, why]) => { score += points; reasons.push(why); };

  if (contact.track === 'post_discharge') add([25, 'Has stayed with us before']);
  else if (SOURCE_POINTS[contact.source_kind]) add(SOURCE_POINTS[contact.source_kind]);

  const replied = Boolean(contact.last_reply_at || latest);
  if (replied) add([15, 'Wrote back to us']);

  const category = latest?.category || contact.last_reply_category;
  if (REPLY_POINTS[category]) add(REPLY_POINTS[category]);

  const details = contact.details || {};
  if (details.condition) add([8, `Told us about their health (${details.condition})`]);
  if (details.timeframe) add([10, `Has a time in mind (${details.timeframe})`]);
  if (details.duration_days) add([7, `Thinking of ${details.duration_days} days`]);
  if (details.companions) add([3, 'Planning who will come with them']);

  const unanswered = replied ? 0 : (contact.touches || 0);
  if (unanswered > 0) {
    score -= unanswered * 4;
    reasons.push(`${unanswered} note${unanswered > 1 ? 's' : ''} without a reply`);
  }
  if (contact.stage === 'completed' && !replied) {
    score = Math.min(score, 10);
    reasons.push('No reply to any note');
  }

  score = Math.max(0, Math.min(100, Math.round(score)));
  return { score, ...strip(bandFor(score)), reasons };
}

function strip({ band, label }) {
  return { band, label };
}

module.exports = { scoreLikelihood, BANDS };
