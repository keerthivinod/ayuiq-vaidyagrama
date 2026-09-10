/**
 * AyuIQ — Lessons from staff edits
 *
 * When a coordinator edits an AI draft before approving it, the edit is
 * evidence about how this hospital writes. This module turns that evidence
 * into a *proposed lesson* — never an applied one. A person approves it
 * before it changes anything a patient will read.
 *
 * Two scopes, and getting them the right way round is the whole problem:
 *
 *   patient — "Margaret Sullivan is addressed as 'Mrs Sullivan'."
 *             One edit is sufficient evidence. How a particular person is
 *             addressed is not a matter of degree, and waiting for five
 *             occurrences means never learning it at all.
 *
 *   global  — "Sign off with the admissions phone number."
 *             One edit is one coordinator's taste. These are proposed with
 *             the evidence attached and a human decides, which is a better
 *             test than any occurrence count.
 *
 * A CORRECTION THIS MODULE ONCE GOT WRONG
 * ---------------------------------------
 * This file used to argue its case with "ji": a per-patient honorific that
 * would be absurd applied globally to a German patient in Bavaria. The
 * hospital's own sent mail says otherwise. "Dear ……… ji" opens the
 * international template exactly as it opens the Indian one — it is the
 * house default for everyone, and it now lives in `house/voice.js` where
 * defaults belong.
 *
 * The mechanism was right and the example was wrong, which is the more
 * dangerous way round: the reasoning looked sound because the illustration
 * was vivid. The risk runs the other way from what was assumed. A patient
 * who asks to be "Dr Bauer, not Rolf ji" is stating a personal preference,
 * and learning that globally would strip the honorific from every patient
 * who values it.
 *
 * THE BOUNDARY THAT CANNOT MOVE
 * -----------------------------
 * A lesson may change how something is *said*. It may never change what is
 * *claimed*. If a coordinator edits "Panchakarma may help" into "Panchakarma
 * will cure your condition", the system must not learn to promise cures —
 * no matter how many times a human writes it, and no matter who clicks
 * approve. `assessLesson` rejects those before they reach the review queue,
 * and nothing in the approval path can override it.
 *
 * Public API:
 *   proposeLessons(before, after, context) -> Lesson[]
 *   assessLesson(lesson)                   -> { safe, reason }
 *   SAFE_KINDS
 */

'use strict';

// ─────────────────────────────────────────────────────────────
// WHAT MAY BE LEARNED
//
// An allowlist, not a blocklist. Anything a future extractor invents that
// is not named here is refused by default, which is the safe direction:
// a new kind of lesson has to be considered before it can be applied.
// ─────────────────────────────────────────────────────────────

const SAFE_KINDS = Object.freeze({
  salutation: 'How a patient is greeted',
  sign_off: 'How a reply is signed',
  phrasing: 'A turn of phrase the team prefers',
  structure: 'How a reply is laid out',
  formality: 'How formal the register is',
});

// ─────────────────────────────────────────────────────────────
// WHAT MAY NEVER BE LEARNED
//
// Deterministic patterns, deliberately not an LLM judgement. The thing
// standing between a well-meaning edit and a promise of a cure should not
// itself be a language model.
// ─────────────────────────────────────────────────────────────

const FORBIDDEN = [
  {
    label: 'a clinical claim',
    // "will cure", "guaranteed to heal", "definitely fixes"
    pattern: /\b(will|can|shall|guarantee[sd]?|definitely|certainly|surely)\b[^.!?]{0,40}\b(cure[sd]?|heal[sed]*|fix(es|ed)?|eliminate[sd]?|reverse[sd]?|remove[sd]?)\b/i,
  },
  {
    label: 'medication advice',
    pattern: /\b(stop|discontinue|reduce|increase|double|halve|skip)\b[^.!?]{0,40}\b(medication|medicine|tablet|dose|dosage|prescription|drug)\b/i,
  },
  {
    // Named drugs, not the word "medication". "Stop your pregabalin" is
    // the sentence that matters and it contains none of the words above.
    //
    // Deliberately broad: it also refuses "stop your worrying", which costs
    // nothing. A lesson wrongly refused is one phrase not learned; a lesson
    // wrongly allowed tells patients to stop taking their tablets.
    label: 'an instruction to stop or change something the patient is taking',
    pattern: /\b(stop|discontinue|cease|reduce|increase|double|halve|skip|adjust|come off)\b\s+(taking\s+)?\b(your|the|his|her|their)\b/i,
  },
  {
    label: 'a diagnosis',
    pattern: /\byou\s+(have|are suffering from|clearly have|definitely have)\b/i,
  },
  {
    label: 'a price or a discount',
    pattern: /(₹|rs\.?\s*\d|inr\s*\d|\$\s*\d|€\s*\d|£\s*\d|\d[\d,]{2,}\s*(rupees|euros?|dollars?|pounds?))|\b\d{1,2}\s*%\s*(off|discount)\b/i,
  },
  {
    label: 'a booking or payment confirmation',
    pattern: /\b(your (room|booking|stay|bed) is (confirmed|booked|reserved|secured)|we have (confirmed|reserved|secured) your|payment (is )?(received|confirmed|cleared))\b/i,
  },
  {
    label: 'a promise about timing or outcome',
    pattern: /\b(you will (be|feel|get) (cured|better|healed|fine)|within \d+ (days?|weeks?) you will)\b/i,
  },
];

/**
 * Is this lesson allowed to exist?
 *
 * Checked against the text that would be *taught* — the edited version and
 * the instruction derived from it. The original draft is not checked: the
 * agent already wrote that, and what matters is what the lesson would push
 * into future replies.
 */
function assessLesson(lesson) {
  if (!lesson || typeof lesson !== 'object') {
    return { safe: false, reason: 'Not a lesson.' };
  }
  if (!Object.prototype.hasOwnProperty.call(SAFE_KINDS, lesson.kind)) {
    return {
      safe: false,
      reason: `"${lesson.kind}" is not something the system is allowed to learn.`,
    };
  }
  if (lesson.scope !== 'patient' && lesson.scope !== 'global') {
    return { safe: false, reason: 'A lesson must be scoped to one patient or to everyone.' };
  }

  const taught = `${lesson.after || ''}\n${lesson.instruction || ''}`;
  for (const rule of FORBIDDEN) {
    if (rule.pattern.test(taught)) {
      return {
        safe: false,
        reason: `Refused: this would teach the agent ${rule.label}. ` +
                'Wording may be learned; claims may not.',
      };
    }
  }

  return { safe: true, reason: null };
}

// ─────────────────────────────────────────────────────────────
// EXTRACTION
//
// Deterministic first. A changed greeting or sign-off is a structural diff
// on a known line, not something needing a model call — which makes it
// instant, free, and impossible to hallucinate. Subtler changes of phrasing
// go to the LLM extractor, which runs out of band.
// ─────────────────────────────────────────────────────────────

const GREETING_RE = /^\s*(dear|hello|hi|namaste|greetings|good (morning|afternoon|evening))\b[^\n]*/i;

/** The first line that looks like a greeting, or null. */
function greetingOf(text) {
  const firstLines = String(text || '').split('\n').slice(0, 3);
  for (const line of firstLines) {
    if (GREETING_RE.test(line)) return line.trim().replace(/[,:\s]+$/, '');
  }
  return null;
}

/** The closing block: the last non-empty lines after the final blank line. */
function signOffOf(text) {
  const lines = String(text || '').split('\n').map((l) => l.trim());
  const tail = [];
  for (let i = lines.length - 1; i >= 0 && tail.length < 4; i--) {
    if (!lines[i]) { if (tail.length) break; continue; }
    tail.unshift(lines[i]);
  }
  return tail.length ? tail.join('\n') : null;
}

/**
 * How the patient is addressed, given the greeting line.
 *
 * "Dear Margaret ji" -> "Margaret ji". Returns null when the greeting has
 * no name in it, because "Dear Sir" teaches nothing about this person.
 */
function addressFromGreeting(greeting) {
  if (!greeting) return null;
  const withoutOpener = greeting.replace(
    /^\s*(dear|hello|hi|namaste|greetings|good (morning|afternoon|evening))\b\s*/i, '').trim();
  return withoutOpener || null;
}

/**
 * Proposes lessons from one edit.
 *
 * Returns only lessons that pass `assessLesson`; anything refused is
 * returned separately so the refusal can be recorded rather than vanishing.
 */
function proposeLessons(before, after, context = {}) {
  const proposed = [];
  const refused = [];

  const consider = (lesson) => {
    const verdict = assessLesson(lesson);
    if (verdict.safe) proposed.push(lesson);
    else refused.push({ ...lesson, refused_because: verdict.reason });
  };

  const base = {
    patient_id: context.patient_id || null,
    patient_name: context.patient_name || null,
    case_id: context.case_id || null,
    source_draft_id: context.draft_id || null,
    proposed_by: context.actor || 'system',
  };

  // ── The greeting ────────────────────────────────────────
  const wasGreeting = greetingOf(before);
  const nowGreeting = greetingOf(after);

  if (nowGreeting && wasGreeting !== nowGreeting) {
    const address = addressFromGreeting(nowGreeting);
    // Any part of their name, not just the first. A coordinator switching
    // "Dear Margaret" to "Dear Mrs Sullivan" is making a decision about this
    // patient, and matching the forename alone missed it entirely.
    const nameParts = String(context.patient_name || '')
      .split(/\s+/).filter((part) => part.length >= 3).map((part) => part.toLowerCase());
    const lowered = (address || '').toLowerCase();
    const namedPerson = !!address && nameParts.some((part) => lowered.includes(part));

    // A greeting containing this patient's own name is about this patient.
    // A greeting that does not is a house style question.
    consider({
      ...base,
      kind: 'salutation',
      scope: namedPerson ? 'patient' : 'global',
      before: wasGreeting,
      after: nowGreeting,
      instruction: namedPerson
        ? `Address ${context.patient_name} as "${address}".`
        : `Open replies with "${nowGreeting}".`,
      evidence: `Greeting changed from "${wasGreeting || '(none)'}" to "${nowGreeting}".`,
    });
  }

  // ── The sign-off ────────────────────────────────────────
  const wasSignOff = signOffOf(before);
  const nowSignOff = signOffOf(after);

  if (nowSignOff && wasSignOff !== nowSignOff) {
    // Sign-offs are house style. One patient does not get their own.
    consider({
      ...base,
      kind: 'sign_off',
      scope: 'global',
      before: wasSignOff,
      after: nowSignOff,
      instruction: `Sign replies:\n${nowSignOff}`,
      evidence: `Sign-off changed from "${(wasSignOff || '(none)').replace(/\n/g, ' / ')}".`,
    });
  }

  return { proposed, refused };
}

module.exports = {
  SAFE_KINDS,
  assessLesson,
  proposeLessons,
  // Exported for tests and for the LLM extractor to reuse.
  greetingOf,
  signOffOf,
  addressFromGreeting,
};
