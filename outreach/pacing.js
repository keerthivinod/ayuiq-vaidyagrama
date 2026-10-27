/**
 * AyuIQ — Outreach: how much, and by which channel
 *
 * "Not as spam" is mostly a number. A house that answers its own enquiries
 * by hand sends a handful of unprompted notes a day, not a batch of
 * hundreds. These limits keep the agent there — and they also keep the
 * hospital's email domain and WhatsApp number in good standing, since a
 * sudden burst from a new sender is what gets both blocked.
 *
 * The limits are hard: a contact who falls due on a busy day waits for
 * tomorrow. Nobody is dropped; the queue simply moves at a human pace.
 *
 * Pure: counts and settings in, decisions out.
 */

'use strict';

const DEFAULT_SETTINGS = Object.freeze({
  enabled: true,
  // 'review': every note waits for a person to press Send.
  // 'auto':   notes go by themselves, within the same limits.
  mode: 'review',
  daily_total_limit: 25,
  daily_new_limit: 10,       // first notes to people never written to before
  whatsapp_daily_limit: 10,
  min_days_between: 3,       // never two notes to one person inside this
  window_start_hour: 10,     // recipient's local time
  window_end_hour: 18,
});

const LIMITS = {
  daily_total_limit: [1, 200],
  daily_new_limit: [0, 100],
  whatsapp_daily_limit: [0, 100],
  min_days_between: [1, 30],
  window_start_hour: [6, 20],
  window_end_hour: [8, 22],
};

/**
 * Applies a settings change, clamping every number to a sane range.
 * Returns { settings } or { error } — a window that ends before it starts
 * would silently stop all outreach, so it is refused rather than saved.
 */
function applySettingsPatch(current, patch = {}) {
  const next = { ...DEFAULT_SETTINGS, ...current };

  if (patch.enabled !== undefined) next.enabled = Boolean(patch.enabled);
  if (patch.mode !== undefined) {
    if (!['review', 'auto'].includes(patch.mode)) return { error: 'mode must be "review" or "auto"' };
    next.mode = patch.mode;
  }
  for (const [key, [min, max]] of Object.entries(LIMITS)) {
    if (patch[key] === undefined) continue;
    const value = parseInt(patch[key], 10);
    if (Number.isNaN(value)) return { error: `${key} must be a number` };
    next[key] = Math.min(max, Math.max(min, value));
  }
  if (next.window_end_hour - next.window_start_hour < 2) {
    return { error: 'The sending window must be at least two hours long.' };
  }
  return { settings: next };
}

/**
 * Which channel a note should use, or why it cannot be sent.
 *
 * WhatsApp needs two things email does not. The person must have agreed
 * to hear from us there — Meta suspends business numbers that message
 * people cold — and a business may only open a conversation with a
 * pre-approved template, so free text is possible only within 24 hours
 * of the person last writing to us.
 */
function chooseChannel(contact, { whatsappTemplateReady = false, now = new Date() } = {}) {
  const lastInbound = contact.last_reply_at ? new Date(contact.last_reply_at).getTime() : 0;
  const inSession = now.getTime() - lastInbound < 24 * 60 * 60 * 1000;

  const whatsappOk = Boolean(contact.phone && contact.whatsapp_opt_in && (inSession || whatsappTemplateReady));
  const emailOk = Boolean(contact.email);

  // Patients who have stayed with us mostly talk on WhatsApp; someone who
  // has not yet been in touch is less intruded upon by an email.
  const prefer = contact.preferred_channel
    || (contact.track === 'post_discharge' ? 'whatsapp' : 'email');

  if (prefer === 'whatsapp' && whatsappOk) return { channel: 'whatsapp' };
  if (emailOk) return { channel: 'email' };
  if (whatsappOk) return { channel: 'whatsapp' };

  if (contact.phone && !contact.whatsapp_opt_in) {
    return { channel: null, reason: 'No email address, and they have not agreed to hear from us on WhatsApp.' };
  }
  if (contact.phone && contact.whatsapp_opt_in) {
    return { channel: null, reason: 'WhatsApp needs an approved template for a first message. Add WHATSAPP_OUTREACH_TEMPLATE or an email address.' };
  }
  return { channel: null, reason: 'No email address or phone number on file.' };
}

/**
 * Orders the day's candidates and cuts them to the limits.
 *
 * Patients who have gone home come first: a welfare check is a duty, a
 * prospect is an opportunity. Then the warmest prospects, then whoever
 * has waited longest.
 *
 * @param candidates [{ contact, channel, isFirstTouch }]
 * @param usedToday  { total, first_touch, whatsapp } already sent or reserved today
 * @returns { selected: [...], deferred: [{ ...candidate, reason }] }
 */
function selectBatch(candidates, usedToday, settings) {
  const ordered = [...candidates].sort((a, b) => {
    const care = (c) => (c.contact.track === 'post_discharge' ? 0 : 1);
    if (care(a) !== care(b)) return care(a) - care(b);
    const warmth = (b.contact.likelihood || 0) - (a.contact.likelihood || 0);
    if (warmth !== 0) return warmth;
    return new Date(a.contact.next_due_at) - new Date(b.contact.next_due_at);
  });

  const used = { total: 0, first_touch: 0, whatsapp: 0, ...usedToday };
  const selected = [];
  const deferred = [];

  for (const candidate of ordered) {
    if (used.total >= settings.daily_total_limit) {
      deferred.push({ ...candidate, reason: 'daily_limit' });
    } else if (candidate.isFirstTouch && used.first_touch >= settings.daily_new_limit) {
      deferred.push({ ...candidate, reason: 'new_contact_limit' });
    } else if (candidate.channel === 'whatsapp' && used.whatsapp >= settings.whatsapp_daily_limit) {
      deferred.push({ ...candidate, reason: 'whatsapp_limit' });
    } else {
      selected.push(candidate);
      used.total += 1;
      if (candidate.isFirstTouch) used.first_touch += 1;
      if (candidate.channel === 'whatsapp') used.whatsapp += 1;
    }
  }
  return { selected, deferred };
}

module.exports = { DEFAULT_SETTINGS, applySettingsPatch, chooseChannel, selectBatch };
