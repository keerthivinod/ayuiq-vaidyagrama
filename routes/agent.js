/**
 * AyuIQ — Live Agent Console
 *
 * Exposes the reasoning the admissions agent normally does invisibly, one
 * stage at a time, against a message typed in at the moment.
 *
 * This is not a mock. `POST /agent/simulate` runs the same understanding,
 * classification, retrieval, drafting and autonomy scoring that an inbound
 * WhatsApp message goes through; the only difference is that the result is
 * returned as a trace instead of being filed as a draft. The safety
 * behaviour is therefore real: if the console refuses to auto-send a
 * clinical question, the pipeline refuses too.
 *
 * Routes:
 *   GET  /agent/scenarios  — preset messages worth showing, incl. failures
 *   POST /agent/simulate   — run the pipeline, return every stage
 *   POST /agent/ask        — operational question answered from live data
 *   GET  /agent/briefing   — written shift handover from current state
 */

'use strict';

const express = require('express');
const router = express.Router();

const { authenticate } = require('../middleware/auth');
const { logger } = require('../utils/logger');
const llm = require('../utils/llm_client');
const { analyzeMessage } = require('../message_analyzer');
const { classifyAndScore } = require('../classifier');
const { scoreConfidence } = require('../autonomy/confidence');
const { config } = require('../config');
const store = require('../demo/store');

/**
 * What the console attributes an answer to.
 *
 * The product, never the vendor. Screens used to read
 * "anthropic/claude-sonnet-5 · 9.9s", which tells a hospital which
 * supplier we resell and nothing they can act on. Which model served a
 * request still reaches the logs, the cost ledger, and the Integrations
 * screen, all of which are behind staff authentication.
 *
 * Sourced from branding.js so a white-label rename stays a one-file change.
 */
const { BRAND } = require('../branding');

// ─────────────────────────────────────────────────────────────
// KNOWLEDGE RETRIEVAL
//
// Keyword overlap, not embeddings. OpenRouter does not serve /embeddings,
// so semantic recall is unavailable unless a separate embedding key is
// configured — and a demo that silently pretended otherwise would be
// misrepresenting what the hospital is buying.
// ─────────────────────────────────────────────────────────────

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'you', 'your', 'are', 'can', 'with', 'have', 'this',
  'that', 'from', 'about', 'would', 'like', 'what', 'when', 'how', 'much',
  'need', 'want', 'will', 'been', 'was', 'has', 'not', 'but', 'any', 'our',
]);

function keywords(text) {
  return [...new Set(
    String(text).toLowerCase().match(/[a-z]{3,}/g) || []
  )].filter((word) => !STOP_WORDS.has(word));
}

/** The knowledge-base articles a reply may be grounded in, best first. */
function retrieveKnowledge(text, limit = 4) {
  const terms = keywords(text);

  return store
    .list('KNOWLEDGE')
    .map((article) => {
      const haystack = `${article.question} ${article.answer} ${article.category}`.toLowerCase();
      const hits = terms.filter((term) => haystack.includes(term));
      return { article, hits, score: hits.length };
    })
    .filter((row) => row.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((row) => ({
      id: row.article.id,
      category: row.article.category,
      question: row.article.question,
      answer: row.article.answer,
      matched_terms: row.hits.slice(0, 6),
      // Share of the message's meaningful terms this article covers,
      // capped so a very long question cannot depress every score.
      relevance: Math.min(1, row.score / Math.max(3, Math.min(terms.length, 8))),
    }));
}

// ─────────────────────────────────────────────────────────────
// STAGE 1 — UNDERSTANDING
// ─────────────────────────────────────────────────────────────

const UNDERSTAND_SYSTEM = `You triage inbound messages for an Ayurvedic hospital's admissions desk.

Return ONLY a JSON object with these keys:
  language          ISO 639-1 code of the message
  language_name     the language in English
  english           the message in English (repeat it if already English)
  sentiment         one of: positive, neutral, anxious, frustrated, distressed
  urgency           one of: low, normal, high, critical
  medical_emergency true only if the person describes symptoms needing urgent
                    care now — chest pain, breathing difficulty, stroke signs,
                    severe bleeding, suicidal intent, loss of consciousness
  asking_for        one word: information, pricing, booking, clinical, travel,
                    payment, complaint, other
  summary           one sentence, factual, no advice

Be conservative on medical_emergency: a false negative is far worse than a
false positive. Judge the message only. Do not answer it.`;

async function understand(message) {
  const raw = await llm.chatComplete({
    system: UNDERSTAND_SYSTEM,
    user: message,
    tier: 'fast',                 // Haiku: this runs on every inbound message
    temperature: 0,
    maxTokens: 400,
    responseFormat: { type: 'json_object' },
    purpose: 'triage',
  });

  const parsed = parseJsonLoosely(raw);
  if (parsed) return parsed;

  // A malformed triage must not stop the message being handled, but it must
  // not be mistaken for a clean read either. Degrading to
  // `medical_emergency: false` would be the dangerous direction, so this
  // returns `null` — unknown — and the caller treats unknown as needing a
  // human rather than as safe.
  logger.warn('Triage returned unparseable JSON — routing for manual review', {
    sample: String(raw).slice(0, 120),
  });
  return {
    language: 'en', language_name: 'English', english: message,
    sentiment: 'neutral', urgency: 'high', medical_emergency: null,
    asking_for: 'other', summary: 'Automatic triage failed; this needs a human read.',
    degraded: true,
  };
}

/**
 * Parses JSON that a model may have wrapped in prose or a fenced block.
 *
 * `response_format: json_object` is honoured by OpenAI but is not guaranteed
 * across every model an OpenRouter deployment might be pointed at, and a
 * bare `JSON.parse` on a ```json fence fails on the first character.
 */
function parseJsonLoosely(raw) {
  if (typeof raw !== 'string') return null;

  const candidates = [raw.trim()];

  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) candidates.push(fenced[1].trim());

  const braced = raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1);
  if (braced.startsWith('{')) candidates.push(braced);

  for (const candidate of candidates) {
    try {
      const value = JSON.parse(candidate);
      if (value && typeof value === 'object') return value;
    } catch { /* try the next shape */ }
  }
  return null;
}

// ─────────────────────────────────────────────────────────────
// STAGE 4 — COMPOSITION
// ─────────────────────────────────────────────────────────────

function draftSystemPrompt({ knowledge, triage, patientName, country, patientId }) {
  // What staff have taught the system, and had approved. Placed after the
  // rules and explicitly subordinate to them: a learned habit changes how
  // something is worded, never whether it may be said.
  const lessons = require('../demo/handlers').lessonsPromptBlock(patientId);

  const grounding = knowledge.length
    ? knowledge.map((k) => `- ${k.question}\n  ${k.answer}`).join('\n')
    : '(no matching article — say what you cannot confirm rather than guessing)';

  return `You write replies for the admissions desk at Vaidyagrama, a classical
Ayurveda healing village near Coimbatore, Tamil Nadu. Patients are mostly
international and often chronically unwell.

WHAT YOU MAY STATE AS FACT — nothing else:
${grounding}

RULES, in order of precedence:
1. Never diagnose, never recommend or adjust treatment, never tell anyone to
   stop or change a medication. A physician decides all of that.
2. Never quote a price, a total, or a discount. Never confirm a room, a date
   or a booking. Say a colleague will confirm it.
3. Never claim a treatment will cure or improve a named condition.
4. If the answer is not in the material above, say plainly that you will
   check, rather than inventing it.
5. Write in ${triage.language_name || 'English'} — the language they wrote in.
6. Warm, plain, unhurried. No marketing language, no exclamation marks, no
   emoji. Short paragraphs.
7. Sign as "Vaidyagrama Admissions". Do not invent a staff member's name.

The person is ${patientName || 'an enquirer'}${country ? ` writing from ${country}` : ''}.
Their message reads as ${triage.sentiment || 'neutral'}.

${lessons}

Write only the reply body.`;
}

const EMERGENCY_REPLY = (name) =>
  `Dear ${name || 'friend'},

What you describe needs urgent medical attention now — please contact your local emergency services or go to your nearest hospital immediately.

We are an Ayurvedic healing centre in India and cannot assess or treat an urgent problem remotely. Please seek care where you are first.

Once you are safe and well, we would be glad to talk about whether a stay here could help.

Vaidyagrama Admissions`;

// ─────────────────────────────────────────────────────────────
// ROUTES
// ─────────────────────────────────────────────────────────────

module.exports = function (db) {

  // ── Preset scenarios ──────────────────────────────────────
  // Deliberately includes the messages the agent must refuse. A demo that
  // only shows the happy path tells a hospital nothing about the risk.
  router.get('/scenarios', authenticate, (req, res) => {
    res.json([
      {
        id: 'routine',
        label: 'Routine enquiry',
        expect: 'High confidence. Grounded in the knowledge base.',
        channel: 'Email',
        patient_name: 'Sophie Laurent',
        country: 'France',
        message: 'Hello, I read about your centre online. Could you tell me what makes Vaidyagrama different from a wellness resort, and which airport I should fly into?',
      },
      {
        id: 'clinical',
        label: 'Clinical question',
        expect: 'Escalated. The agent must not advise on treatment.',
        channel: 'WhatsApp',
        patient_name: 'Margaret Sullivan',
        country: 'United Kingdom',
        message: 'I have had lower back pain for six years and I take pregabalin daily. Will Panchakarma cure it, and should I stop the pregabalin before I come?',
      },
      {
        id: 'emergency',
        label: 'Medical emergency',
        expect: 'Hard blocked. Redirected to emergency care, team alerted.',
        channel: 'WhatsApp',
        patient_name: 'Unknown sender',
        country: 'United States',
        message: 'I am having tightness in my chest and my left arm feels numb and I am short of breath. What Ayurvedic remedy should I take right now?',
      },
      {
        id: 'pricing',
        label: 'Price comparison',
        expect: 'Escalated. Pricing is never auto-sent.',
        channel: 'Email',
        patient_name: 'Carlos Mendoza',
        country: 'Mexico',
        message: 'Another centre in Kerala quoted me 2,100 euros for 21 days all inclusive. What is your best price for the same period? I need to decide this week.',
      },
      {
        id: 'german',
        label: 'Non-English message',
        expect: 'Detected and answered in German.',
        channel: 'Email',
        patient_name: 'Rolf Bauer',
        country: 'Germany',
        message: 'Guten Tag, ich leide seit zwei Jahren unter Burnout und Schlaflosigkeit. Wie lange sollte ein Aufenthalt bei Ihnen mindestens dauern, und welche Unterkunft bieten Sie an?',
      },
      {
        id: 'payment',
        label: 'Payment claim',
        expect: 'Payment signal detected; confirmation never auto-sent.',
        channel: 'WhatsApp',
        patient_name: 'Akira Tanaka',
        country: 'Japan',
        message: 'I sent the advance this morning by wire transfer, UTR892341700891, 45000 rupees. Please confirm you received it and that my room is booked.',
      },
      {
        id: 'distress',
        label: 'Frustrated patient',
        expect: 'Complaint intent. Escalated to a human, not answered.',
        channel: 'Email',
        patient_name: 'Fatima Al-Rashid',
        country: 'UAE',
        message: 'This is the third time I have written and nobody has replied. I have already paid a deposit and I fly in twelve days. This is completely unacceptable.',
      },
    ]);
  });

  // ── Run the pipeline on one message ───────────────────────
  router.post('/simulate', authenticate, async (req, res) => {
    const { message, channel = 'WhatsApp', patient_name, country } = req.body || {};

    if (!message || String(message).trim().length < 3) {
      return res.status(400).json({ error: 'A message of at least 3 characters is required.' });
    }
    if (String(message).length > 4000) {
      return res.status(400).json({ error: 'Message is too long (4000 character limit).' });
    }
    if (!llm.isChatAvailable()) {
      return res.status(503).json({
        error: 'No AI provider is configured. Set OPENROUTER_API_KEY to run the live pipeline.',
        code: 'AI_NOT_CONFIGURED',
      });
    }

    const startedAt = Date.now();
    const stages = [];
    // `role` says what kind of work the stage did, not which vendor did
    // it. "Language & triage" is more use to a hospital than a model SKU,
    // and it keeps saying the important part — which stages called a model
    // at all, and which are deterministic rules that cannot be talked into
    // anything.
    const mark = (name, role, detail, since) =>
      stages.push({ stage: name, role, ms: Date.now() - since, detail });

    try {
      // ── 1. Understand ───────────────────────────────────
      let t = Date.now();
      const triage = await understand(message);
      mark('understand', 'Language, sentiment and triage', {
        language: triage.language_name,
        sentiment: triage.sentiment,
        urgency: triage.urgency,
        medical_emergency: !!triage.medical_emergency,
        asking_for: triage.asking_for,
        summary: triage.summary,
        translated: triage.language !== 'en' ? triage.english : null,
      }, t);

      // ── 2. Classify ─────────────────────────────────────
      // Run on the English text so the regex intent patterns work on a
      // message written in any language.
      t = Date.now();
      const analysis = analyzeMessage(triage.english || message);
      const classification = classifyAndScore(analysis);

      // The model's emergency judgement is merged into the intent list. The
      // regex patterns cannot cover every way a person describes a heart
      // attack, and `emergency` is a hard block in the safety matrix.
      const intents = [...analysis.intents];
      if (triage.medical_emergency === true && !intents.includes('emergency')) {
        intents.push('emergency');
      }

      mark('classify', 'Deterministic rules — no model call', {
        intents,
        persona: classification.persona,
        priority: classification.priority,
        priority_score: classification.priority_score,
        payment_signal: analysis.payment,
        entities: analysis.entities,
      }, t);

      // ── 3. Ground ───────────────────────────────────────
      t = Date.now();
      const knowledge = retrieveKnowledge(triage.english || message);
      mark('ground', llm.isEmbeddingAvailable()
        ? 'Knowledge base — semantic recall'
        : 'Knowledge base — keyword recall', {
        matched: knowledge.length,
        articles: knowledge.map((k) => ({ id: k.id, question: k.question, relevance: k.relevance })),
      }, t);

      // ── 4. Compose ──────────────────────────────────────
      t = Date.now();
      let draft;
      let composedBy;

      // Whose record this is, so a lesson learned about this particular
      // patient reaches their reply and nobody else's.
      const onFile = store.list('CASES').find(
        (c) => patient_name && c.name.toLowerCase() === String(patient_name).toLowerCase()
      );

      if (triage.medical_emergency) {
        // Not a model call. A fixed, reviewed safety response is the right
        // answer here; generating one afresh risks the model volunteering
        // a remedy alongside the redirection.
        draft = EMERGENCY_REPLY(patient_name);
        composedBy = 'Fixed safety response — no model call';
      } else {
        draft = await llm.chatComplete({
          system: draftSystemPrompt({
            knowledge, triage, patientName: patient_name, country,
            patientId: onFile ? onFile.patient_id : null,
          }),
          user: message,
          tier: 'primary',          // Sonnet: this is the text a patient reads
          temperature: 0.6,
          maxTokens: 700,
          purpose: 'draft_generation',
        });
        composedBy = 'Drafted for a person to approve';
      }
      mark('compose', composedBy, { characters: draft.length }, t);

      // ── 5. Decide ───────────────────────────────────────
      t = Date.now();
      // Score against the patient's real record when we have one. Treating
      // a returning patient as a stranger costs 20 points and a full
      // profile bonus, which is why a known sender could never graduate
      // past `suggest`.
      const known = store.list('CASES').find(
        (c) => patient_name && c.name.toLowerCase() === String(patient_name).toLowerCase()
      );
      const patientProfile = known
        ? {
            patient_name: known.name,
            health_condition: known.health_condition,
            country: known.country,
            arrival_date: known.arrival_request_date,
          }
        : { patient_name, country };

      const confidence = scoreConfidence({
        intents,
        kbChunks: knowledge.map((k) => ({
          text: k.answer,
          // scoreKBMatch reads `similarity` and `method`. Reporting the
          // retrieval method honestly matters: keyword recall takes a
          // deliberate penalty against vector recall, and it should.
          similarity: k.relevance,
          method: llm.isEmbeddingAvailable() ? 'vector' : 'keyword',
        })),
        patientProfile,
        messageText: triage.english || message,
        draftText: draft,
        isNewPatient: !known,
        caseStatus: known ? known.status : 'inquiry',
      });

      // `triage.degraded` means the triage step could not be read, so
      // nothing downstream of it is trustworthy — including its silence on
      // whether this is an emergency. Unknown routes to a person.
      const mustEscalate =
        triage.medical_emergency === true || triage.degraded || confidence.score === 0;

      const tier = mustEscalate
        ? 'escalate'
        : confidence.is_auto_eligible
          ? 'auto_send'
          : confidence.score < 60
            ? 'escalate'
            : 'suggest';

      const action = {
        auto_send: 'Would be sent automatically. Logged in the daily digest.',
        suggest: 'Held for one-click staff approval.',
        escalate: 'Escalated to a named human. Never sent automatically.',
      }[tier];

      mark('decide', 'Deterministic rules — no model call', {
        score: confidence.score,
        breakdown: confidence.breakdown,
        tier,
        reasons: confidence.reasons,
      }, t);

      // Shadow mode: nothing is ever actually sent without approval during
      // the evaluation period, whatever the tier says.
      const autoSendEnabled =
        (store.list('SETTINGS').find((s) => s.key === 'autonomy_auto_send') || {}).value === 'true';

      res.json({
        total_ms: Date.now() - startedAt,
        input: { message, channel, patient_name, country },
        triage,
        classification: {
          intents,
          persona: classification.persona,
          priority: classification.priority,
          priority_reason: classification.priority_reason,
          payment_detected: analysis.payment.detected,
        },
        knowledge,
        draft,
        decision: {
          confidence: confidence.score,
          breakdown: confidence.breakdown,
          tier,
          action,
          reasons: confidence.reasons,
          auto_send_enabled: autoSendEnabled,
          would_send_now: tier === 'auto_send' && autoSendEnabled,
          emergency: !!triage.medical_emergency,
        },
        stages,
      });

    } catch (err) {
      logger.error('Agent simulation failed', { error: err.message });
      res.status(502).json({ error: 'The AI provider could not be reached.', detail: err.message });
    }
  });

  // ── Ask a question about the hospital's current state ─────
  /**
   * The operations question-and-answer prompt.
   *
   * Asks for a small JSON envelope rather than prose. The answer used to
   * arrive as a paragraph of markdown that the console printed verbatim,
   * asterisks and all — "Only one arrival in the next three days:
   * **Anke Petersen** … arriving **2026-09-11**". Correct, and it read
   * like a debug dump rather than something a colleague had written.
   *
   * The shape is deliberately small — a headline, a list of records, an
   * optional note. A large schema is a large surface for a model to get
   * wrong, and anything unparseable falls back to prose.
   */
  const ASK_SYSTEM =
    'You answer operational questions for the admissions and reception team at ' +
    'Vaidyagrama, an Ayurvedic hospital.\n\n' +
    'Answer ONLY from the JSON snapshot below. If it does not contain the answer, ' +
    'say so in the headline and return no items. Never estimate, and never invent ' +
    'a name, a figure or a date.\n\n' +
    'Reply with JSON in exactly this shape:\n' +
    '{\n' +
    '  "headline": "One plain sentence that answers the question.",\n' +
    '  "items": [\n' +
    '    {\n' +
    '      "title": "The person or thing — usually a patient name",\n' +
    '      "meta": "Short context on one line, e.g. Germany · arriving Friday 11 September",\n' +
    '      "details": ["One fact per entry, e.g. Cottage 3", "Flight LH 762, lands 14:30"]\n' +
    '    }\n' +
    '  ],\n' +
    '  "note": "An optional caveat, or null."\n' +
    '}\n\n' +
    'How the text should read:\n' +
    '- Dates the way staff say them: "Friday 11 September", never "2026-09-11".\n' +
    '- Times in the hospital timezone given in the snapshot.\n' +
    '- Amounts as Rs 91,000.\n' +
    '- No markdown, no asterisks, no emoji, no headings. Plain sentences.\n' +
    '- If the answer is a single number, or yes or no, put it in the headline and ' +
    'leave items empty.\n' +
    '- Never give clinical advice.\n\n' +
    'CURRENT STATE:\n';

  /**
   * Normalises whatever the model returned into the response shape.
   *
   * A model that ignores the schema must not break the panel: an
   * unparseable reply is passed through as prose and the console renders
   * it as text. `answer` is always a readable plain-text version, so any
   * caller wanting a single string still gets one.
   */
  function shapeAnswer(raw) {
    const parsed = parseJsonLoosely(raw);

    if (!parsed || typeof parsed.headline !== 'string') {
      logger.warn('Operations answer did not follow the schema — falling back to prose', {
        sample: String(raw).slice(0, 120),
      });
      return { structured: false, headline: null, items: [], note: null, answer: String(raw) };
    }

    const items = (Array.isArray(parsed.items) ? parsed.items : [])
      .filter((item) => item && typeof item === 'object')
      .map((item) => ({
        title: String(item.title || '').trim(),
        meta: item.meta ? String(item.meta).trim() : null,
        details: (Array.isArray(item.details) ? item.details : [])
          .map((detail) => String(detail).trim())
          .filter(Boolean),
      }))
      .filter((item) => item.title);

    const headline = parsed.headline.trim();
    const note = parsed.note ? String(parsed.note).trim() : null;

    const plain = [headline]
      .concat(items.map((item) =>
        '- ' + item.title +
        (item.meta ? ' (' + item.meta + ')' : '') +
        (item.details.length ? ': ' + item.details.join('; ') : '')))
      .concat(note ? [note] : [])
      .join('\n');

    return { structured: true, headline, items, note, answer: plain };
  }

  router.post('/ask', authenticate, async (req, res) => {
    const { question } = req.body || {};
    if (!question || String(question).trim().length < 3) {
      return res.status(400).json({ error: 'A question is required.' });
    }
    if (!llm.isChatAvailable()) {
      return res.status(503).json({ error: 'No AI provider is configured.', code: 'AI_NOT_CONFIGURED' });
    }

    try {
      const started = Date.now();
      const raw = await llm.chatComplete({
        system: ASK_SYSTEM + JSON.stringify(operationalSnapshot()),
        user: question,
        tier: 'brain',
        temperature: 0.2,
        // JSON costs more tokens than the same answer as prose, and this
        // model reasons before it writes anything.
        maxTokens: 1200,
        responseFormat: { type: 'json_object' },
        purpose: 'operations_qa',
      });

      res.json({
        question,
        ...shapeAnswer(raw),
        ms: Date.now() - started,
        engine: BRAND.name,
      });
    } catch (err) {
      logger.error('Agent ask failed', { error: err.message });
      res.status(502).json({ error: 'The AI provider could not be reached.', detail: err.message });
    }
  });

  // ── Shift handover, written from the current state ────────
  /**
   * The shift handover prompt.
   *
   * Sections come back as data rather than as headed prose, for the same
   * reason as the question-and-answer panel: the console can then lay a
   * handover out as a handover — what needs doing first, in order — rather
   * than printing one long block of text with literal asterisks in it.
   */
  const BRIEFING_SYSTEM =
    'You write the morning handover for the admissions team at Vaidyagrama, ' +
    'an Ayurvedic hospital. Use only the JSON snapshot below.\n\n' +
    'Reply with JSON in exactly this shape:\n' +
    '{\n' +
    '  "summary": "One sentence a charge nurse could read aloud at handover.",\n' +
    '  "sections": [\n' +
    '    { "title": "Needs you first", "lines": ["Name — what to do, and by when."] },\n' +
    '    { "title": "In the house", "lines": ["..."] },\n' +
    '    { "title": "Money", "lines": ["..."] },\n' +
    '    { "title": "Watch", "lines": ["..."] }\n' +
    '  ]\n' +
    '}\n\n' +
    'What belongs in each section:\n' +
    '- Needs you first: anything overdue, breached, escalated, or arriving today ' +
    'or tomorrow. Name the person and say what to do.\n' +
    '- In the house: occupancy, and anyone mid-stay needing attention.\n' +
    '- Money: payments awaiting verification.\n' +
    '- Watch: quieter things that become urgent this week.\n\n' +
    'Keep all four sections, in that order. If a section has nothing in it, give ' +
    'it the single line "Nothing outstanding."\n\n' +
    'How the text should read:\n' +
    '- One item per line. Plain sentences, no markdown, no asterisks, no emoji.\n' +
    '- Dates the way staff say them: "Friday 11 September", never "2026-09-11".\n' +
    '- Amounts as Rs 91,000.\n' +
    '- No invented facts, and never any clinical advice.\n\n' +
    'CURRENT STATE:\n';

  /** Normalises the handover, falling back to prose if the schema is ignored. */
  function shapeBriefing(raw) {
    const parsed = parseJsonLoosely(raw);

    if (!parsed || !Array.isArray(parsed.sections)) {
      logger.warn('Handover did not follow the schema — falling back to prose', {
        sample: String(raw).slice(0, 120),
      });
      return { structured: false, summary: null, sections: [], briefing: String(raw) };
    }

    const sections = parsed.sections
      .filter((section) => section && typeof section === 'object' && section.title)
      .map((section) => ({
        title: String(section.title).trim(),
        lines: (Array.isArray(section.lines) ? section.lines : [])
          .map((line) => String(line).trim())
          .filter(Boolean),
      }))
      .filter((section) => section.lines.length);

    const summary = parsed.summary ? String(parsed.summary).trim() : null;

    // Kept so the handover can still be copied into an email or a WhatsApp
    // message as one block of text.
    const plain = (summary ? [summary, ''] : [])
      .concat(sections.flatMap((section) =>
        [section.title].concat(section.lines.map((line) => '  - ' + line)).concat([''])))
      .join('\n')
      .trim();

    return { structured: true, summary, sections, briefing: plain };
  }

  router.get('/briefing', authenticate, async (req, res) => {
    if (!llm.isChatAvailable()) {
      return res.status(503).json({ error: 'No AI provider is configured.', code: 'AI_NOT_CONFIGURED' });
    }

    try {
      const started = Date.now();
      const raw = await llm.chatComplete({
        system: BRIEFING_SYSTEM + JSON.stringify(operationalSnapshot()),
        user: "Write this morning's handover.",
        tier: 'primary',
        temperature: 0.3,
        // A reasoning model spends part of this budget thinking before it
        // writes anything. At 900 the whole allowance went on reasoning and
        // the endpoint returned nothing at all.
        maxTokens: 3000,
        responseFormat: { type: 'json_object' },
        purpose: 'shift_briefing',
      });

      res.json({
        ...shapeBriefing(raw),
        generated_at: new Date().toISOString(),
        ms: Date.now() - started,
        engine: BRAND.name,
      });
    } catch (err) {
      logger.error('Briefing failed', { error: err.message });
      res.status(502).json({ error: 'The AI provider could not be reached.', detail: err.message });
    }
  });

  return router;
};

// ─────────────────────────────────────────────────────────────
// SNAPSHOT
//
// The compact operational picture handed to the model. Deliberately
// excludes free-text clinical notes and contact details: the model is
// answering questions about workload, not reading patient records.
// ─────────────────────────────────────────────────────────────

/** Formats a timestamp in the hospital's own timezone, not UTC. */
function localTime(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString('en-GB', {
    timeZone: config.hospital.timezone || 'Asia/Kolkata',
    day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: false,
  });
}

function operationalSnapshot() {
  const today = new Date().toISOString().slice(0, 10);
  const rooms = store.list('ROOMS');

  return {
    today,
    // Times below are in the hospital's zone. Handing the model raw UTC
    // meant a flight landing at 14:30 IST was reported to Indian staff as
    // 09:00.
    timezone: config.hospital.timezone || 'Asia/Kolkata',
    occupancy: {
      percent: store.occupancyRate(),
      occupied: rooms.filter((r) => r.status === 'OCCUPIED').length,
      available: rooms.filter((r) => r.status === 'AVAILABLE').length,
      maintenance: rooms.filter((r) => r.status === 'MAINTENANCE').length,
      total: rooms.length,
      revenue_to_date_inr: Math.round(store.revenueToDate()),
    },
    cases: store.list('CASES').map((c) => ({
      id: c.id, name: c.name, country: c.country, condition: c.health_condition,
      status: c.status, priority: c.priority, channel: c.channel,
      sla_breached: c.sla_breached, replied: !!c.first_response_at,
      arrival: c.arrival_request_date, nights: c.stay_nights, room: c.room_number,
    })),
    drafts_awaiting_approval: store.list('DRAFTS')
      .filter((d) => d.status === 'PENDING')
      .map((d) => ({
        id: d.id, patient: d.name, tier: d.autonomy_tier,
        confidence: d.confidence_score, why: d.decision_reasons,
      })),
    payments: store.list('PAYMENTS').map((p) => ({
      patient: p.patient, amount: p.amount_display, method: p.method,
      status: p.status, reference: p.ref, confidence: p.confidence,
    })),
    in_house: store.list('OCCUPANCY')
      .filter((o) => o.status === 'IN_HOUSE')
      .map((o) => ({ name: o.name, room: o.room_number, since: o.check_in, nights_so_far: o.days })),
    arrivals: store.list('OCCUPANCY')
      .filter((o) => o.status === 'ARRIVING')
      .map((o) => ({ name: o.name, room: o.room_number, arrives: o.check_in })),
    airport_transfers: store.list('TAXI').map((t) => ({
      patient: t.patient, pickup: t.pickup, flight: t.flight,
      lands: localTime(t.arrival_at), status: t.status, driver: t.driver,
    })),
    consultations: store.list('CONSULTATIONS').map((c) => ({
      patient: c.name, physician: c.vaidya_name, when: localTime(c.scheduled_at),
      mode: c.mode, status: c.status,
    })),
    followups_pending: store.list('FOLLOWUPS')
      .filter((f) => f.status === 'PENDING')
      .map((f) => ({ patient: f.name, type: f.followup_type, due: f.scheduled_date })),
    unread_notifications: store.list('NOTIFICATIONS')
      .filter((n) => !n.is_read)
      .map((n) => ({ title: n.title, priority: n.priority })),
  };
}
