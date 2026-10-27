/**
 * AyuIQ — Outreach: taking in the list the house provides
 *
 * The list arrives as a spreadsheet export: columns in any order, headers
 * in any case, phone numbers written five different ways, the same person
 * twice. This module turns it into clean contacts and says exactly which
 * rows it could not use and why, so nobody is silently dropped or
 * silently written to.
 *
 * CONSENT IS PER ROW, NOT A CHECKBOX
 * ----------------------------------
 * Every contact carries the reason we may write to them (`source_kind`)
 * and, separately, whether they agreed to WhatsApp. Email to a past
 * enquirer is ordinary correspondence; WhatsApp to someone who never
 * agreed to it is how a hospital's business number gets suspended, and
 * in the EU and under India's DPDP Act it is not ours to assume.
 *
 * OPT-OUTS OUTLIVE THE CONTACT
 * ----------------------------
 * Suppression is keyed on a hash of the email and phone, not on a row id.
 * A person who said "stop" and whose record was later deleted must not be
 * written to again just because their address reappears in next year's
 * spreadsheet. Hashing means the suppression list itself holds no
 * readable personal data.
 */

'use strict';

const crypto = require('crypto');

const MAX_ROWS = 2000;
const SOURCE_KINDS = ['past_enquiry', 'past_patient', 'event', 'referral'];

const HEADER_ALIASES = {
  name: ['name', 'full name', 'fullname', 'patient name', 'guest name', 'contact name'],
  email: ['email', 'e-mail', 'email address', 'mail'],
  phone: ['phone', 'mobile', 'whatsapp', 'phone number', 'mobile number', 'contact number', 'whatsapp number'],
  country: ['country', 'nationality', 'country of residence'],
  city: ['city', 'town'],
  condition_hint: ['condition', 'health condition', 'interest', 'health concern', 'concern', 'notes about health'],
  source: ['source', 'event', 'how we met', 'referred by', 'campaign'],
  source_kind: ['source kind', 'consent', 'consent basis', 'relationship', 'type'],
  whatsapp_opt_in: ['whatsapp opt in', 'whatsapp opt-in', 'whatsapp_opt_in', 'whatsapp consent', 'ok to whatsapp'],
  timezone: ['timezone', 'time zone'],
  notes: ['notes', 'remarks', 'comment', 'comments'],
};

// ── CSV ─────────────────────────────────────────────────────

/** RFC-4180-ish: quoted fields, doubled quotes, CRLF, commas or semicolons. */
function parseCsv(text) {
  const source = String(text || '').replace(/^﻿/, '');
  const firstLine = source.split(/\r?\n/, 1)[0] || '';
  const delimiter = (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ';' : ',';

  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;

  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    if (quoted) {
      if (ch === '"' && source[i + 1] === '"') { field += '"'; i += 1; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === delimiter) {
      row.push(field); field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && source[i + 1] === '\n') i += 1;
      row.push(field); field = '';
      if (row.some((cell) => cell.trim() !== '')) rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }
  row.push(field);
  if (row.some((cell) => cell.trim() !== '')) rows.push(row);
  return rows;
}

function canonicalHeader(header) {
  const h = String(header || '').trim().toLowerCase().replace(/[_]+/g, ' ');
  return Object.keys(HEADER_ALIASES).find((key) => HEADER_ALIASES[key].includes(h)) || null;
}

/** CSV text -> array of plain objects keyed by canonical field names. */
function rowsFromCsv(text) {
  const [header, ...body] = parseCsv(text);
  if (!header) return [];
  const keys = header.map(canonicalHeader);
  return body.map((cells) => {
    const obj = {};
    keys.forEach((key, i) => { if (key && cells[i] !== undefined) obj[key] = cells[i].trim(); });
    return obj;
  });
}

// ── Normalisation ───────────────────────────────────────────

function normaliseEmail(email) {
  const e = String(email || '').trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/.test(e) ? e : null;
}

/**
 * Digits with a leading +. A ten-digit number with no country code is
 * assumed Indian, since that is how the house's own records are written.
 */
function normalisePhone(phone) {
  const raw = String(phone || '').trim();
  if (!raw) return null;
  let digits = raw.replace(/[^\d]/g, '');
  if (raw.startsWith('00')) digits = digits.slice(2);
  else if (!raw.startsWith('+') && digits.length === 10) digits = `91${digits}`;
  if (digits.length < 8 || digits.length > 15) return null;
  return `+${digits}`;
}

function truthy(value) {
  return /^(y|yes|true|1|ok|agreed|opted in)$/i.test(String(value || '').trim());
}

function normaliseSourceKind(value, fallback) {
  const v = String(value || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (SOURCE_KINDS.includes(v)) return v;
  if (/patient|stayed|guest/.test(v)) return 'past_patient';
  if (/enquir|inquir|lead/.test(v)) return 'past_enquiry';
  if (/event|expo|fair|talk|workshop/.test(v)) return 'event';
  if (/refer/.test(v)) return 'referral';
  return fallback;
}

// Keyed, because a plain SHA-256 of a phone number is reversible by brute
// force — there are only ~10^10 of them. The key must NEVER change once
// set: every opt-out on record is stored under it, and a new key would
// silently release everyone who asked us to stop. Hence its own variable
// rather than JWT_SECRET, which gets rotated.
const IDENTIFIER_KEY = process.env.OUTREACH_IDENTIFIER_KEY || 'vaidyagrama-outreach-identifiers';

/** Hashes used for de-duplication and the suppression list. */
function identifierHashes({ email, phone }) {
  const hash = (v) => crypto.createHmac('sha256', IDENTIFIER_KEY).update(v).digest('hex');
  return [email && hash(`e:${email}`), phone && hash(`p:${phone}`)].filter(Boolean);
}

/**
 * Validates and normalises import rows.
 *
 * @param rows      plain objects (from rowsFromCsv or a JSON body)
 * @param defaults  { source_kind, source } applied where a row has none
 * @returns {{ contacts: object[], invalid: {row: number, reason: string}[] }}
 */
function prepareContacts(rows, defaults = {}) {
  const contacts = [];
  const invalid = [];
  const seen = new Set();

  if (!Array.isArray(rows)) return { contacts, invalid: [{ row: 0, reason: 'No rows found' }] };
  if (rows.length > MAX_ROWS) {
    return { contacts, invalid: [{ row: 0, reason: `At most ${MAX_ROWS} contacts per import — split the file.` }] };
  }

  rows.forEach((raw, index) => {
    const rowNumber = index + 2; // header is row 1 in the spreadsheet
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      invalid.push({ row: rowNumber, reason: 'Not a contact row' });
      return;
    }
    const email = normaliseEmail(raw.email);
    const phone = normalisePhone(raw.phone);
    const name = String(raw.name || '').trim().slice(0, 120);

    if (!email && !phone) {
      invalid.push({ row: rowNumber, reason: raw.email || raw.phone ? 'Email and phone are both unreadable' : 'No email or phone' });
      return;
    }

    const sourceKind = normaliseSourceKind(raw.source_kind, defaults.source_kind || null);
    if (!sourceKind) {
      invalid.push({ row: rowNumber, reason: 'No reason on record that we may write to them (past enquiry, past patient, event or referral)' });
      return;
    }

    const hashes = identifierHashes({ email, phone });
    if (hashes.some((h) => seen.has(h))) {
      invalid.push({ row: rowNumber, reason: 'Same person appears earlier in this file' });
      return;
    }
    hashes.forEach((h) => seen.add(h));

    contacts.push({
      name,
      email,
      phone,
      country: String(raw.country || '').trim().slice(0, 60) || null,
      city: String(raw.city || '').trim().slice(0, 60) || null,
      timezone: String(raw.timezone || '').trim() || null,
      condition_hint: String(raw.condition_hint || '').trim().slice(0, 120) || null,
      source: String(raw.source || defaults.source || '').trim().slice(0, 120) || null,
      source_kind: sourceKind,
      whatsapp_opt_in: Boolean(phone) && truthy(raw.whatsapp_opt_in),
      notes: String(raw.notes || '').trim().slice(0, 500) || null,
      identifier_hashes: hashes,
    });
  });

  return { contacts, invalid };
}

module.exports = {
  MAX_ROWS,
  SOURCE_KINDS,
  parseCsv,
  rowsFromCsv,
  normaliseEmail,
  normalisePhone,
  identifierHashes,
  prepareContacts,
};
