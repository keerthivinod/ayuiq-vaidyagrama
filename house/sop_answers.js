/**
 * AyuIQ — the house's standing answers
 *
 * Some questions have an answer this hospital has already settled on, word
 * for word: the daily routine, the position on vaccination, why there is no
 * air conditioning, what the intake form asks. Patient relations sends these
 * as written.
 *
 * WHY THESE ARE REPRODUCED, NOT GENERATED
 * ---------------------------------------
 * A model asked to "explain the vaidyagrama position on immunisation in a
 * warm tone" will produce something plausible, fluent, and subtly not what
 * the physicians said. That answer is a considered clinical-ethical
 * position, arrived at over years and phrased carefully — "The decision has
 * to be that of the patient." Paraphrasing it is a change of meaning
 * dressed as a change of wording.
 *
 * So these carry `verbatim: true`, and the draft prompt instructs the model
 * to reproduce them exactly rather than rewrite them. The house voice
 * applies to the sentences around them, not to them.
 */

'use strict';

const DAILY_ROUTINE = `Usually there is only one external treatment in the treatment room daily.
There are medicines and other routine to follow through the day, but there is
usually only one treatment.

0545        intake of herbal decoction (as decided by physicians)
0615-0715   chanting of mantras, Agnihotra fire ceremony, meditation, OM chanting
0730-1230   consultation with physicians / treatments as scheduled / rest
0800-0900   breakfast
1100-1130   soup / herbal tea
1230-1330   lunch followed by herbs (where applicable)
1400-1430   yoga nidra or deep relaxation
1445-1600   consultation with physicians / treatments as scheduled / rest
1545-1615   herbal tea / coconut water
1730-1800   intake of herbal decoction (as decided by physicians)
1730-1815   satsang or group discussion with the physicians
1815-1900   chanting of mantras, Agnihotra fire ceremony, meditation, OM chanting
1900-2000   dinner followed by herbs (where applicable)
2100        bedtime

This is the tentative daily routine; however, it is subject to change based on
individual recommendation, season etc. As the physicians keep repeating, the
primary daily routine is only consultations, treatments, medicines, food, sleep
and REST; everything else is secondary.

Apart from the above, the following additional activities are conducted on
certain days of the week (subject to change) -

Monday 1600        Rudra Abhishekam Pooja
Tuesday 1630       Cooking demonstration
Wednesday 1230     Group lunch
Thursday 1700      Garden walk
Friday 1600        Cow puja
Saturday 1630      Kashayam preparation demonstration`;

const VACCINATION = `Our physicians do not generally encourage immunization/vaccination. They have
been asked this question many times by inbound patients and the standard reply
is as follows -

"The decision has to be that of the patient. If you feel that your physical
system cannot take the rigors of travel (or if you have some serious health
problems), then it is good to go in for a standard immunization package. If you
feel that your mind can let you down during your travels, then again it is good
to go in for a standard immunization package. On the other hand, if you feel
that your body and mind can stand upto the rigors of travel and that you will
not feel guilty about not having been immunized (in case you fall sick which can
happen even if are immunized), then you should not go in for immunization."

Thus while they themselves are not in favour of immunisation, they choose to
leave the decision to the inbound patient since what is most important is for
the patient to feel relaxed and not stressed about these decisions.`;

const ECO_AND_COMFORT = `Ours is a natural construction with mud blocks etc, and hence we can manage the
temperature well with that, and we do not use air-conditioners, it being an
eco-friendly campus....

There are nets on the doors, windows and beds, to keep the insects away.... You
can bring a natural repellent if you are overly sensitive to insects.

You can also get ayurveda equivalents of toothpaste, soaps, shampoos etc here,
which will all enhance your healing experience.`;

const INTAKE_FORM = `The medical info of patients can be sent to vaidyagrama in this form -

prefix, first name, last name, gender, age, email address, city & country,
current medical problems, current medication (if any), past medical problems
(if any), past medication (if any), surgical history (if any), reproductive
history (if any), habits (if any), diet, exercise, sleep pattern, emotional
state, laboratory investigations, intended date of arrival (dd/mm/yyyy),
intended duration of stay (no. of days), and any other information.`;

/**
 * Standing answers, keyed for retrieval.
 *
 * `triggers` are matched against the enquiry. They are deliberately plain
 * substrings rather than a model call: deciding to reproduce a fixed answer
 * should not itself be a judgement that can hallucinate.
 */
const SOP_ANSWERS = Object.freeze([
  {
    id: 'SOP-ROUTINE',
    topic: 'The daily routine',
    verbatim: true,
    triggers: ['daily routine', 'daily activities', 'typical day', 'schedule',
      'what do you do all day', 'timetable', 'activities'],
    text: DAILY_ROUTINE,
  },
  {
    id: 'SOP-VACCINATION',
    topic: 'Vaccination and immunisation',
    verbatim: true,
    triggers: ['vaccin', 'immunis', 'immuniz', 'jab', 'shots before travel'],
    text: VACCINATION,
  },
  {
    id: 'SOP-ECO',
    topic: 'Air conditioning, insects and the eco campus',
    verbatim: true,
    triggers: ['air condition', 'air-condition', 'aircon', 'a/c', ' ac ',
      'mosquito', 'insect', 'eco-friendly', 'eco friendly', 'heat', 'hot'],
    text: ECO_AND_COMFORT,
  },
  {
    id: 'SOP-INTAKE',
    topic: 'The medical information form',
    verbatim: true,
    triggers: ['intake form', 'medical form', 'what information do you need',
      'what details do you need', 'medical history form'],
    text: INTAKE_FORM,
  },
]);

/**
 * The standing answers an enquiry asks for, if any.
 *
 * Case-insensitive substring match, padded so ' ac ' cannot fire inside
 * "contact" or "back".
 */
function matchSopAnswers(text) {
  const haystack = ` ${String(text || '').toLowerCase().replace(/\s+/g, ' ')} `;
  return SOP_ANSWERS.filter((entry) =>
    entry.triggers.some((trigger) => haystack.includes(trigger.toLowerCase())));
}

/**
 * The prompt block instructing reproduction rather than rewriting.
 *
 * Empty when nothing matched, so an unrelated enquiry does not carry four
 * standing answers it will feel obliged to use.
 */
function sopPromptBlock(text) {
  const matched = matchSopAnswers(text);
  if (!matched.length) return '';

  const blocks = matched.map((entry) =>
    `[${entry.topic}] — reproduce EXACTLY as written, do not paraphrase,\nreorder or "improve" it:\n${entry.text}`);

  return `STANDING ANSWERS THIS HOUSE HAS ALREADY SETTLED ON.
Where the enquiry asks for one of these, include it word for word inside your
reply. Your own writing is the warm sentence before it and after it — never a
rewrite of the answer itself.

${blocks.join('\n\n')}`;
}

module.exports = {
  SOP_ANSWERS,
  matchSopAnswers,
  sopPromptBlock,
  DAILY_ROUTINE,
  VACCINATION,
  ECO_AND_COMFORT,
  INTAKE_FORM,
};
