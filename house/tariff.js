/**
 * AyuIQ — the published tariff bands
 *
 * THE TENSION THIS FILE RESOLVES
 * ------------------------------
 * The draft prompt has always said "never quote a price". The house's own
 * templates quote a price in the very first reply, to every enquirer, on
 * both tracks. One of those is wrong, and it is the prompt: a first reply
 * that withholds the daily band is not being careful, it is being evasive,
 * and the patient just asks again.
 *
 * So the agent may state the band — but only the band that is written down
 * here, only while it is current, and never as a total, a quote or a
 * discount. What it may never do is arithmetic: "21 nights at $150 is
 * $3,150" is a quotation, and quotations come from a person.
 *
 * WHY THE DATE MATTERS MORE THAN THE NUMBER
 * -----------------------------------------
 * The templates carry their own date — "Here are the general details for
 * March 2025". Staff know to update it. An agent does not, and a model
 * asked to write warmly about a number will state it with total confidence
 * however old it is. So the band expires. Past `STALE_AFTER_MONTHS` the
 * agent stops quoting and says a colleague will confirm the current rate,
 * which is the truthful thing to say about a number nobody has refreshed.
 */

'use strict';

const STALE_AFTER_MONTHS = 6;

/**
 * The bands as last published by patient relations.
 *
 * `as_of` is the month the templates themselves carry. Update both together
 * or the freshness check is measuring nothing.
 */
const TARIFF = Object.freeze({
  as_of: '2025-03-01',
  international: Object.freeze({
    band: 'about USD 140-150 per person per day',
    advance: 'USD 1000',
    advance_methods: 'bank transfer or PayPal',
  }),
  india: Object.freeze({
    band: 'about Rs 9000-11000 per person per day',
    advance: 'Rs 75000',
    advance_methods: 'bank transfer',
  }),
  covers:
    'accommodation and diet food, treatments, medicines while in treatment, ' +
    'and consultations',
  excludes:
    'internet, taxi, laundry and take-home medicines, which are extra if any',
});

/** Whole months between two dates, floored. */
function monthsBetween(from, to) {
  return (to.getFullYear() - from.getFullYear()) * 12
    + (to.getMonth() - from.getMonth());
}

/**
 * How old the published band is.
 *
 * `now` is injectable so the tests do not drift into failure as the real
 * clock passes the threshold.
 */
function tariffAge(now = new Date()) {
  const published = new Date(`${TARIFF.as_of}T00:00:00Z`);
  const months = monthsBetween(published, now);
  return { months, stale: months >= STALE_AFTER_MONTHS, as_of: TARIFF.as_of };
}

/**
 * The costs paragraph for a draft prompt, or the instruction not to quote.
 *
 * Returns `{ block, stale, months }` rather than a bare string so the caller
 * can surface the staleness to staff instead of it being visible only to
 * the model.
 */
function tariffPromptBlock({ residency = 'international', now = new Date() } = {}) {
  const age = tariffAge(now);
  const track = residency === 'india' ? TARIFF.india : TARIFF.international;

  if (age.stale) {
    return {
      ...age,
      block: `COSTS — DO NOT STATE A FIGURE. The published band was last set in
${TARIFF.as_of} and is ${age.months} months old, so it can no longer be relied
on. Say that costs depend on the medical condition and the treatments the
physicians decide on, and that a colleague will confirm the current daily
rate. Do not guess, and do not repeat a figure from anywhere else.`,
    };
  }

  return {
    ...age,
    block: `COSTS — you may state this band and nothing beyond it:
- For ${TARIFF.covers}, it can be ${track.band}. Always add that it depends on
  the individual medical condition and on the treatments and medicines the
  physicians decide after observation and examination.
- ${TARIFF.excludes}.
- The advance to complete a booking is ${track.advance} by ${track.advance_methods}.

NEVER multiply the band by a number of days. Never give a total, a quote, an
estimate for their stay, or any discount. A total comes from a person.`,
  };
}

module.exports = {
  TARIFF,
  STALE_AFTER_MONTHS,
  tariffAge,
  tariffPromptBlock,
  monthsBetween,
};
