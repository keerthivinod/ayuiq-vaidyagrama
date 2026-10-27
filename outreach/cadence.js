/**
 * AyuIQ — Outreach: the rhythm a person would keep
 *
 * The difference between a member of staff following up and a mailing
 * tool is mostly rhythm. Staff write once, wait the better part of a
 * week, write again more briefly, offer one useful thing, and then let
 * the person be. They do not write on Sundays, they do not write at
 * night, and they never write twice in a day. Everything in this file is
 * that rhythm, written down so the agent keeps it too.
 *
 * Two tracks:
 *
 *   prospect        — people the house gives us: past enquirers, event
 *                     contacts, referrals. Four notes over ~3½ weeks, then
 *                     silence. Days are counted from the first note.
 *
 *   post_discharge  — patients who have gone home. Days are counted from
 *                     discharge, so the welfare check lands on day 3
 *                     whenever the patient was enrolled.
 *
 * The moment anyone replies, the track stops (see engine.js). A reply is a
 * conversation, and a conversation belongs to a person and the agent's
 * normal drafting path — not to a sequence.
 *
 * Pure: no I/O, no clock. `now` and `random` are passed in, so every rule
 * here is tested exactly.
 */

'use strict';

const { zoneFor, localClock } = require('./timezones');

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

// How far ahead to look for an open slot before giving up. Eight days
// covers a Sunday plus a week of narrow windows.
const SLOT_SEARCH_HOURS = 8 * 24;

const SUNDAY = 0;

const TRACKS = {
  prospect: [
    { key: 'introduction',     day: 0,  label: 'First note' },
    { key: 'gentle_follow_up', day: 4,  label: 'Gentle follow-up' },
    { key: 'helpful_note',     day: 11, label: 'Something useful' },
    { key: 'door_open',        day: 25, label: 'Last note — door left open' },
  ],
  post_discharge: [
    { key: 'welfare_check',  day: 3,   label: 'Welfare check' },
    { key: 'regimen_check',  day: 14,  label: 'Routine & medicines' },
    { key: 'progress_check', day: 45,  label: 'How are you now?' },
    { key: 'annual_return',  day: 180, label: 'Planning a return stay' },
  ],
};

// Sent once when a "not now" snooze ends. Outside the main sequence: the
// person told us when to come back, so this is keeping a promise.
const CHECKING_BACK = { key: 'checking_back', day: 0, label: 'Checking back, as promised' };

function stepsFor(track) {
  return TRACKS[track] || TRACKS.prospect;
}

/** The step a contact is on, or null when the track is finished. */
function currentStep(contact) {
  if (contact.stage === 'snoozed') return CHECKING_BACK;
  return stepsFor(contact.track)[contact.step_index || 0] || null;
}

function isLastStep(contact) {
  return (contact.step_index || 0) >= stepsFor(contact.track).length - 1;
}

/** True when an instant falls inside the recipient's sending window. */
function isWithinWindow(date, contact, settings) {
  const { weekday, hour } = localClock(date, zoneFor(contact));
  if (weekday === SUNDAY) return false;
  return hour >= settings.window_start_hour && hour < settings.window_end_hour;
}

/**
 * The first moment at or after `from` that is inside the recipient's
 * window, with a jitter of up to 50 minutes so a day's notes do not all
 * leave on the hour like a cron job. Null if no slot exists within the
 * search horizon (a zero-width window in settings).
 */
function nextOpenSlot(from, contact, settings, random = Math.random) {
  const start = new Date(Math.ceil(from.getTime() / HOUR_MS) * HOUR_MS);
  if (isWithinWindow(from, contact, settings)) return new Date(from.getTime());

  for (let h = 0; h < SLOT_SEARCH_HOURS; h += 1) {
    const candidate = new Date(start.getTime() + h * HOUR_MS);
    if (isWithinWindow(candidate, contact, settings)) {
      return new Date(candidate.getTime() + Math.floor(random() * 50) * 60 * 1000);
    }
  }
  return null;
}

/**
 * When the step after the one just sent should go.
 *
 * Measured from the track's anchor (first note, or discharge) so a note
 * that went a day late does not push every later note a day late too —
 * but never sooner than `min_days_between` after the last touch, so two
 * steps that fall due together are still spread out.
 */
function scheduleNext(contact, settings, now, random = Math.random) {
  const steps = stepsFor(contact.track);
  const nextIndex = (contact.step_index || 0) + 1;
  const next = steps[nextIndex];
  if (!next) return null;

  const anchor = new Date(contact.anchor_at || now);
  const byPlan = anchor.getTime() + next.day * DAY_MS;
  const byGap = now.getTime() + settings.min_days_between * DAY_MS;

  return nextOpenSlot(new Date(Math.max(byPlan, byGap)), contact, settings, random);
}

// How late an after-care note may still go. A welfare check a week late
// is still kind; the same note two months late reads as a form letter.
const AFTER_CARE_GRACE_DAYS = 7;

/**
 * Where a newly enrolled patient joins the after-care track.
 *
 * Patients discharged before this feature existed — or before the last
 * scheduler run — join at the first step that is still timely, rather
 * than all receiving "Trust you reached home well" months after the fact.
 * Null when every step has passed.
 *
 * @returns {{ index: number, due: Date } | null}
 */
function afterCareEntry(dischargedOn, now) {
  const anchor = new Date(dischargedOn).getTime();
  const daysSince = (now.getTime() - anchor) / DAY_MS;
  const index = TRACKS.post_discharge.findIndex((s) => s.day + AFTER_CARE_GRACE_DAYS >= daysSince);
  if (index === -1) return null;
  const planned = anchor + TRACKS.post_discharge[index].day * DAY_MS;
  return { index, due: new Date(Math.max(planned, now.getTime())) };
}

module.exports = {
  TRACKS,
  CHECKING_BACK,
  DAY_MS,
  stepsFor,
  currentStep,
  isLastStep,
  isWithinWindow,
  nextOpenSlot,
  scheduleNext,
  afterCareEntry,
};
