/**
 * Booking validation.
 *
 * These rules sit in front of money and clinical scheduling. The booking
 * endpoint previously accepted any input at all: reversed dates produced a
 * negative night count and therefore a negative invoice, and a booking
 * against a non-existent room silently succeeded at a hardcoded rate.
 */

'use strict';

const {
  isIsoDate,
  nightsBetween,
  validateStayWindow,
  cleanString,
  BLOCKING_BOOKING_STATUSES,
  MAX_STAY_NIGHTS,
  EMAIL_RE,
} = require('../routes/room_management')._internals;

// A date safely in the future relative to whenever the suite runs, so
// these tests do not start failing on a particular calendar day.
function daysFromNow(n) {
  return new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
}

describe('isIsoDate', () => {
  test('accepts a well-formed date', () => {
    expect(isIsoDate('2027-05-01')).toBe(true);
  });

  test('rejects malformed or impossible dates', () => {
    // '2027-02-30' parses in JavaScript by rolling over into March, which
    // is exactly the class of silent corruption this guards against.
    expect(isIsoDate('2027-02-30')).toBe(false);
    expect(isIsoDate('2027-13-01')).toBe(false);
    expect(isIsoDate('01-05-2027')).toBe(false);
    expect(isIsoDate('2027-5-1')).toBe(false);
    expect(isIsoDate('not a date')).toBe(false);
    expect(isIsoDate('')).toBe(false);
    expect(isIsoDate(null)).toBe(false);
    expect(isIsoDate(20270501)).toBe(false);
  });

  test('accepts a leap day in a leap year and rejects it otherwise', () => {
    expect(isIsoDate('2028-02-29')).toBe(true);
    expect(isIsoDate('2027-02-29')).toBe(false);
  });
});

describe('nightsBetween', () => {
  test('counts nights, not calendar days', () => {
    expect(nightsBetween('2027-05-01', '2027-05-02')).toBe(1);
    expect(nightsBetween('2027-05-01', '2027-05-10')).toBe(9);
  });

  test('is unaffected by daylight saving transitions', () => {
    // Computed in UTC; a local-time implementation would return 30 or 32.
    expect(nightsBetween('2027-03-15', '2027-04-15')).toBe(31);
  });
});

describe('validateStayWindow', () => {
  test('accepts a normal future stay', () => {
    expect(validateStayWindow(daysFromNow(30), daysFromNow(44))).toBeNull();
  });

  test('accepts a stay starting today', () => {
    expect(validateStayWindow(daysFromNow(0), daysFromNow(3))).toBeNull();
  });

  test('rejects a check-in in the past', () => {
    expect(validateStayWindow(daysFromNow(-1), daysFromNow(5))).toMatch(/past/);
  });

  test('rejects reversed dates', () => {
    // Regression: this produced a negative night count and a negative
    // invoice total.
    expect(validateStayWindow(daysFromNow(30), daysFromNow(20))).toMatch(/at least one night/);
  });

  test('rejects a zero-night stay', () => {
    const d = daysFromNow(30);
    expect(validateStayWindow(d, d)).toMatch(/at least one night/);
  });

  test('rejects an implausibly long stay', () => {
    expect(validateStayWindow(daysFromNow(10), daysFromNow(10 + MAX_STAY_NIGHTS + 1)))
      .toMatch(/cannot exceed/);
  });

  test('accepts a stay of exactly the maximum length', () => {
    expect(validateStayWindow(daysFromNow(10), daysFromNow(10 + MAX_STAY_NIGHTS))).toBeNull();
  });

  test('rejects a booking too far in the future', () => {
    expect(validateStayWindow(daysFromNow(2000), daysFromNow(2010))).toMatch(/days ahead/);
  });

  test('rejects malformed dates before any arithmetic', () => {
    expect(validateStayWindow('garbage', daysFromNow(10))).toMatch(/valid YYYY-MM-DD/);
    expect(validateStayWindow(undefined, undefined)).toMatch(/valid YYYY-MM-DD/);
  });
});

describe('cleanString', () => {
  test('trims and truncates', () => {
    expect(cleanString('  Anna Brown  ', 200)).toBe('Anna Brown');
    expect(cleanString('x'.repeat(500), 10)).toHaveLength(10);
  });

  test('normalises empty input to null', () => {
    expect(cleanString('', 10)).toBeNull();
    expect(cleanString('   ', 10)).toBeNull();
    expect(cleanString(null, 10)).toBeNull();
    expect(cleanString(undefined, 10)).toBeNull();
  });

  test('coerces non-strings rather than throwing', () => {
    expect(cleanString(42, 10)).toBe('42');
  });
});

describe('email validation', () => {
  test('accepts realistic patient addresses', () => {
    expect(EMAIL_RE.test('anna.brown@example.com')).toBe(true);
    expect(EMAIL_RE.test('sophie+ayurveda@sub.domain.de')).toBe(true);
  });

  test('rejects malformed addresses', () => {
    expect(EMAIL_RE.test('notanemail')).toBe(false);
    expect(EMAIL_RE.test('missing@tld')).toBe(false);
    expect(EMAIL_RE.test('@nolocal.com')).toBe(false);
    expect(EMAIL_RE.test('spaces in@email.com')).toBe(false);
    expect(EMAIL_RE.test('')).toBe(false);
  });
});

describe('inventory-holding statuses', () => {
  test('provisional requests hold the room', () => {
    // A provisional booking is a real hold: a public request must not be
    // able to be silently overwritten while awaiting clinical screening.
    expect(BLOCKING_BOOKING_STATUSES).toContain('provisional');
    expect(BLOCKING_BOOKING_STATUSES).toContain('confirmed');
    expect(BLOCKING_BOOKING_STATUSES).toContain('checked_in');
  });

  test('released statuses do not hold the room', () => {
    expect(BLOCKING_BOOKING_STATUSES).not.toContain('cancelled');
    expect(BLOCKING_BOOKING_STATUSES).not.toContain('no_show');
    expect(BLOCKING_BOOKING_STATUSES).not.toContain('checked_out');
  });

  test('every blocking status is a valid booking_status enum member', () => {
    // Mirrors CREATE TYPE booking_status in schema_room_management.sql.
    // A typo here would silently stop the overlap check from matching.
    const enumValues = [
      'provisional', 'confirmed', 'checked_in', 'checked_out',
      'cancelled', 'no_show', 'transferred', 'extended',
    ];
    for (const status of BLOCKING_BOOKING_STATUSES) {
      expect(enumValues).toContain(status);
    }
  });
});
