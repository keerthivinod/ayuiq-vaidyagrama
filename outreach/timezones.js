/**
 * AyuIQ — Outreach: where the recipient is, and what time it is there
 *
 * A note that lands at 3 a.m. reads as a machine, however warm its
 * wording. The team writes in office hours, and the agent must too — in
 * the RECIPIENT's office hours, not the village's. A German enquirer
 * written to at 10 a.m. in Coimbatore receives it at 6:30 in the morning.
 *
 * Countries arrive in every shape the rest of the system uses: "India",
 * "🇯🇵 JP", "united kingdom", "US". Each resolves to one IANA zone. Large
 * countries get their most populous zone; a contact can carry an explicit
 * `timezone` that overrides this when the team knows better.
 *
 * Unknown countries fall back to India time. That is the safe direction:
 * the house's own working day is the one the team would have used anyway.
 */

'use strict';

const DEFAULT_ZONE = 'Asia/Kolkata';

const ZONES = {
  india: 'Asia/Kolkata', in: 'Asia/Kolkata', ind: 'Asia/Kolkata', bharat: 'Asia/Kolkata',
  'united kingdom': 'Europe/London', uk: 'Europe/London', gb: 'Europe/London', england: 'Europe/London',
  ireland: 'Europe/Dublin', ie: 'Europe/Dublin',
  germany: 'Europe/Berlin', de: 'Europe/Berlin',
  france: 'Europe/Paris', fr: 'Europe/Paris',
  netherlands: 'Europe/Amsterdam', nl: 'Europe/Amsterdam',
  belgium: 'Europe/Brussels', be: 'Europe/Brussels',
  switzerland: 'Europe/Zurich', ch: 'Europe/Zurich',
  austria: 'Europe/Vienna', at: 'Europe/Vienna',
  italy: 'Europe/Rome', it: 'Europe/Rome',
  spain: 'Europe/Madrid', es: 'Europe/Madrid',
  portugal: 'Europe/Lisbon', pt: 'Europe/Lisbon',
  sweden: 'Europe/Stockholm', se: 'Europe/Stockholm',
  norway: 'Europe/Oslo', no: 'Europe/Oslo',
  denmark: 'Europe/Copenhagen', dk: 'Europe/Copenhagen',
  finland: 'Europe/Helsinki', fi: 'Europe/Helsinki',
  poland: 'Europe/Warsaw', pl: 'Europe/Warsaw',
  russia: 'Europe/Moscow', ru: 'Europe/Moscow',
  israel: 'Asia/Jerusalem', il: 'Asia/Jerusalem',
  'united states': 'America/New_York', usa: 'America/New_York', us: 'America/New_York',
  canada: 'America/Toronto', ca: 'America/Toronto',
  brazil: 'America/Sao_Paulo', br: 'America/Sao_Paulo',
  mexico: 'America/Mexico_City', mx: 'America/Mexico_City',
  australia: 'Australia/Sydney', au: 'Australia/Sydney',
  'new zealand': 'Pacific/Auckland', nz: 'Pacific/Auckland',
  japan: 'Asia/Tokyo', jp: 'Asia/Tokyo',
  singapore: 'Asia/Singapore', sg: 'Asia/Singapore',
  malaysia: 'Asia/Kuala_Lumpur', my: 'Asia/Kuala_Lumpur',
  'sri lanka': 'Asia/Colombo', lk: 'Asia/Colombo',
  nepal: 'Asia/Kathmandu', np: 'Asia/Kathmandu',
  uae: 'Asia/Dubai', ae: 'Asia/Dubai', 'united arab emirates': 'Asia/Dubai', dubai: 'Asia/Dubai',
  qatar: 'Asia/Qatar', qa: 'Asia/Qatar',
  oman: 'Asia/Muscat', om: 'Asia/Muscat',
  'saudi arabia': 'Asia/Riyadh', sa: 'Asia/Riyadh',
  kuwait: 'Asia/Kuwait', kw: 'Asia/Kuwait',
  bahrain: 'Asia/Bahrain', bh: 'Asia/Bahrain',
  'south africa': 'Africa/Johannesburg', za: 'Africa/Johannesburg',
  kenya: 'Africa/Nairobi', ke: 'Africa/Nairobi',
  'south korea': 'Asia/Seoul', kr: 'Asia/Seoul',
  china: 'Asia/Shanghai', cn: 'Asia/Shanghai',
  thailand: 'Asia/Bangkok', th: 'Asia/Bangkok',
};

const WEEKDAYS = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

/** Strips flag emoji and punctuation: "🇯🇵 JP" -> "jp". */
function normaliseCountry(country) {
  return String(country || '')
    .replace(/[\u{1F1E6}-\u{1F1FF}]/gu, '')
    .replace(/[^a-z\s]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function isValidZone(zone) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/** The IANA zone for a contact: their own `timezone` if valid, else by country. */
function zoneFor({ country, timezone } = {}) {
  if (timezone && isValidZone(timezone)) return timezone;
  return ZONES[normaliseCountry(country)] || DEFAULT_ZONE;
}

/** Local weekday (0 = Sunday) and hour for an instant in a zone. */
function localClock(date, zone) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    weekday: 'short',
    hour: 'numeric',
    hourCycle: 'h23',
  }).formatToParts(date);

  const pick = (type) => parts.find((p) => p.type === type)?.value;
  return { weekday: WEEKDAYS[pick('weekday')], hour: parseInt(pick('hour'), 10) };
}

module.exports = { DEFAULT_ZONE, zoneFor, localClock, normaliseCountry };
