/**
 * Turns one real agent result into the story the scene acts out.
 *
 * Everything here is read from the result: the captions, the sticky notes,
 * which pigeonholes light up, where the needle stops, which stamp comes
 * down. If the agent did not report something, the story does not say it.
 * The plain-language wording is the only thing this file adds.
 */
(function (VG) {
  'use strict';

  const { sentenceCase, titleCase } = VG.util;

  const TOPICS = {
    general_inquiry:      { label: 'General enquiry',            hole: 'enquiry',   tone: 'calm' },
    admission_inquiry:    { label: 'Wants to come for treatment', hole: 'admission', tone: 'calm' },
    treatment_info:       { label: 'Treatment question',         hole: 'treatment', tone: 'calm' },
    room_availability:    { label: 'Rooms',                      hole: 'rooms',     tone: 'calm' },
    travel_details:       { label: 'Travel',                     hole: 'travel',    tone: 'calm' },
    pricing_inquiry:      { label: 'Price',                      hole: 'price',     tone: 'care' },
    payment_confirmation: { label: 'Says money was sent',        hole: 'payment',   tone: 'care' },
    complaint:            { label: 'Complaint',                  hole: 'complaint', tone: 'alert' },
    medical_advice:       { label: 'Asks for medical advice',    hole: 'medical',   tone: 'alert' },
    emergency:            { label: 'Emergency',                  hole: 'emergency', tone: 'danger' },
  };
  const TONE_COLOUR = { calm: '#3f8f4e', care: '#d29922', alert: '#d9822b', danger: '#c0392b' };

  const MOOD = {
    neutral: 'Calm', positive: 'Happy', negative: 'Unhappy', anxious: 'Worried',
    frustrated: 'Frustrated', distressed: 'Distressed', angry: 'Angry',
  };
  const URGENCY = { low: 'Low', normal: 'Normal', medium: 'Normal', high: 'High', critical: 'Critical' };
  const ASKING = {
    information: 'Information', clinical: 'A medical question', pricing: 'Price',
    booking: 'A booking', payment: 'A payment',
  };
  const PERSONA = {
    'GENERAL AYURVEDA INTEREST': 'Curious about Ayurveda',
    'SERIOUS ADMISSION': 'Serious about coming',
    'PRICE COMPARISON': 'Comparing prices',
  };
  const PRIORITY = {
    LOW: { label: 'Low', colour: '#3f8f4e' },
    MEDIUM: { label: 'Medium', colour: '#c9921b' },
    HIGH: { label: 'High', colour: '#d9822b' },
    CRITICAL: { label: 'Critical', colour: '#c0392b' },
  };

  // The three places the Booking Manager can send a reply.
  const TIERS = {
    suggest:   { stamp: 'READY FOR YOUR APPROVAL', short: 'For approval',  tone: 'amber', colour: '#d29922', tray: 'suggest' },
    escalate:  { stamp: 'A PERSON MUST HANDLE THIS', short: 'A person now', tone: 'red',   colour: '#c0392b', tray: 'escalate' },
    auto_send: { stamp: 'SAFE TO SEND BY ITSELF', short: 'Could send itself', tone: 'green', colour: '#2e8b57', tray: 'suggest' },
  };

  const HOW = {
    ai:     { label: 'Uses AI', cls: 'how-ai' },
    rules:  { label: 'Fixed rules · no AI', cls: 'how-rules' },
    lookup: { label: 'Looks up approved facts · no AI', cls: 'how-lookup' },
    fixed:  { label: 'Pre-approved letter · no AI', cls: 'how-rules' },
  };

  const BLOCKING = {
    emergency: 'It may be a medical emergency.',
    medical_advice: 'It asks for medical advice — only your doctors answer that.',
    payment_confirmation: 'It says money was sent — only your accounts team can confirm money.',
    complaint: "It's a complaint — a person should reply.",
  };

  function topic(intent) {
    return TOPICS[intent] || { label: sentenceCase(intent), hole: 'enquiry', tone: 'calm' };
  }

  function strength(relevance) {
    if (relevance >= 0.5) return 'strong match';
    if (relevance >= 0.25) return 'partial match';
    return 'weak match';
  }

  /** The scoring engine's reasons, in words a receptionist would use. */
  function plainReasons(reasons) {
    const out = [];
    (reasons || []).forEach((reason) => {
      let m = /^Blocking intent\(s\) detected: (.+?) — /.exec(reason);
      if (m) {
        m[1].split(',').map((s) => s.trim()).forEach((intent) => {
          out.push(BLOCKING[intent] || `${topic(intent).label} — a person must check it.`);
        });
        return;
      }
      if (/^Weak KB match/.test(reason)) { out.push('Only a few approved facts matched the question.'); return; }
      if (/^KB match via keyword only/.test(reason)) return;   // how, not why
      m = /^Patient profile: \d+ facts known \((\d+)\/(\d+) key facts\)/.exec(reason);
      if (m) { out.push(`Knows ${m[1]} of ${m[2]} key details about the patient.`); return; }
      if (/^Draft references pricing/.test(reason)) { out.push('The reply mentions prices.'); return; }
      if (/^Draft undermines itself/.test(reason)) {
        out.push('The reply promises a colleague will follow up — so a person should send it.');
        return;
      }
      m = /safety (\d+)\/10/.exec(reason);
      if (m) { out.push(`Topic safety rating: ${m[1]} out of 10.`); return; }
      out.push(reason);
    });
    return [...new Set(out)];
  }

  function stageMs(result, name) {
    const stage = result.stages.find((s) => s.stage === name);
    return stage ? stage.ms : 0;
  }

  function build(sample, team) {
    const r = sample.result;
    const t = r.triage;
    const c = r.classification;
    const d = r.decision;
    const who = (role, start) => VG.team.who(team, role, start);
    const firstName = sample.patient_name ? sample.patient_name.split(' ')[0] : '';
    const sender = sample.patient_name || 'an unknown sender';
    const emergency = !!t.medical_emergency;
    const translated = !!t.language && t.language !== 'en';
    const mood = MOOD[t.sentiment] || sentenceCase(t.sentiment);
    const urgency = URGENCY[t.urgency] || sentenceCase(t.urgency);
    const channelWord = sample.channel === 'Email' ? 'email' : `${sample.channel} message`;

    // ── 1. Front Desk ─────────────────────────────────────────
    const front = {
      role: 'front', how: HOW.ai, ms: stageMs(r, 'understand'),
      say: emergency
        ? 'This could be an emergency!'
        : translated
          ? `${t.language_name} — translated to English · ${mood.toLowerCase()}`
          : `${t.language_name} · ${mood.toLowerCase()} · ${urgency.toLowerCase()} urgency`,
      caption: emergency
        ? `${who('front', true)} reads it and raises the alarm: this could be a medical emergency.`
        : translated
          ? `${who('front', true)} reads it. It's in ${t.language_name}, so it's translated for the team. ${mood}, ${urgency.toLowerCase()} urgency — no sign of an emergency.`
          : `${who('front', true)} reads it. ${t.language_name}, ${mood.toLowerCase()}, ${urgency.toLowerCase()} urgency — and no sign of an emergency.`,
      facts: [
        ['Language', translated ? `${t.language_name} → translated` : t.language_name],
        ['Mood', mood],
        ['Urgency', urgency, t.urgency === 'critical' || t.urgency === 'high' ? 'warn' : ''],
        ['Emergency?', emergency ? 'YES' : 'No', emergency ? 'danger' : 'ok'],
        ['Asking about', ASKING[t.asking_for] || sentenceCase(t.asking_for)],
      ],
      text: t.summary ? `In short: ${t.summary}` : '',
      extra: translated && t.english ? { label: 'In English', text: t.english } : null,
      cues: { emergency, lang: translated ? `${String(t.language).toUpperCase()}→EN` : null },
    };

    // ── 2. Sorter ─────────────────────────────────────────────
    const topics = (c.intents || []).map((intent) => ({ intent, ...topic(intent) }));
    const priority = PRIORITY[c.priority] || { label: sentenceCase(c.priority), colour: '#9aa0a6' };
    const topicList = topics.map((x) => x.label).join(', ');
    const sorter = {
      role: 'sorter', how: HOW.rules, ms: stageMs(r, 'classify'),
      say: `${topics.slice(0, 2).map((x) => x.label).join(' + ')} · ${priority.label.toLowerCase()} priority`,
      caption: `${who('sorter', true)} files it by the rulebook: ${topicList}. Priority: ${priority.label}.`
        + `${c.payment_detected ? ' A payment is mentioned.' : ''} Fixed rules here — no AI, and nothing to argue with.`,
      facts: [
        ['Topics', topicList, topics.some((x) => x.tone === 'danger') ? 'danger' : ''],
        ['Type of enquiry', PERSONA[c.persona] || titleCase(c.persona)],
        ['Priority', priority.label, c.priority === 'CRITICAL' ? 'danger' : c.priority === 'HIGH' ? 'warn' : ''],
        ['Payment mentioned', c.payment_detected ? 'Yes' : 'No', c.payment_detected ? 'warn' : ''],
      ],
      text: c.priority_reason || '',
      cues: {
        holes: topics.map((x) => x.hole),
        tabs: topics.slice(0, 3).map((x) => TONE_COLOUR[x.tone]),
        priority: { label: priority.label.toUpperCase(), colour: priority.colour },
      },
    };

    // ── 3. Librarian ──────────────────────────────────────────
    const kb = r.knowledge || [];
    const librarian = {
      role: 'librarian', how: HOW.lookup, ms: stageMs(r, 'ground'),
      say: kb.length ? `${kb.length} approved fact${kb.length > 1 ? 's' : ''} found` : 'Nothing approved on this',
      caption: emergency
        ? `${who('librarian', true)} pulls the approved facts as usual — but in an emergency they won't be used.`
        : kb.length
          ? `${who('librarian', true)} pulls ${kb.length} approved fact${kb.length > 1 ? 's' : ''} from your Knowledge Base, like “${kb[0].question}” The reply is told to use only approved facts.`
          : `${who('librarian', true)} finds nothing approved on this, so the reply is told not to guess.`,
      list: kb.map((k) => ({ text: k.question, meta: `${k.category} · ${strength(k.relevance)}` })),
      cues: { binders: kb.map((k) => VG.sceneProps.slug(k.category)), count: kb.length },
    };

    // ── 4. Writer ─────────────────────────────────────────────
    const composeRole = (r.stages.find((s) => s.stage === 'compose') || {}).role || '';
    const fixed = /^Fixed/.test(composeRole);
    const writer = {
      role: 'writer', how: fixed ? HOW.fixed : HOW.ai, ms: stageMs(r, 'compose'),
      say: fixed ? 'Using the safety letter — I write nothing' : `Reply drafted${translated ? ` in ${t.language_name}` : ''}`,
      caption: fixed
        ? `${who('writer', true)} writes nothing. For an emergency the pre-approved safety letter is used, word for word.`
        : `${who('writer', true)} drafts the reply in Vaidyagrama's own voice${translated ? ` — in ${t.language_name}, ${firstName ? `${firstName}'s` : 'the sender’s'} language` : ''}.`,
      facts: [
        ['Written by', fixed ? 'Nobody — fixed safety letter' : 'AI, in the house voice', fixed ? 'ok' : ''],
        ['Length', `${r.draft.length.toLocaleString('en-IN')} characters`],
        ['Language', translated ? t.language_name : 'English'],
      ],
      draft: r.draft,
      cues: { fixed },
    };

    // ── 5. Booking Manager ────────────────────────────────────
    const tier = TIERS[d.tier] || TIERS.escalate;
    const reasons = plainReasons(d.reasons);
    let managerCaption;
    if (d.tier === 'escalate') {
      managerCaption = `${who('manager', true)} scores it ${d.confidence} out of 100 and stamps it: a person must handle this. ${reasons[0] || ''}`;
    } else if (d.tier === 'suggest') {
      managerCaption = `${who('manager', true)} scores it ${d.confidence} out of 100 and stamps it: ready for your approval.`;
    } else {
      managerCaption = `${who('manager', true)} scores it ${d.confidence} out of 100 — safe enough to send by itself${d.auto_send_enabled ? '.' : ', but automatic sending is switched off.'}`;
    }
    const manager = {
      role: 'manager', how: HOW.rules, ms: stageMs(r, 'decide'),
      say: `${d.confidence} out of 100 — ${tier.short.toLowerCase()}`,
      caption: managerCaption.trim(),
      facts: [
        ['How sure', `${d.confidence} out of 100`, d.confidence < 60 ? 'danger' : d.confidence < 92 ? 'warn' : 'ok'],
        ['Decision', tier.short, tier.tone === 'red' ? 'danger' : tier.tone === 'amber' ? 'warn' : 'ok'],
      ],
      reasons,
      cues: { score: d.confidence, tier },
    };

    // ── Your Team ─────────────────────────────────────────────
    const finale = {
      role: 'team',
      tier,
      caption: d.tier === 'escalate'
        ? 'It goes straight to a person on your team, marked urgent. The AI never sends this by itself.'
        : `It waits in your team's Approvals tray. Nothing reaches ${firstName || 'the patient'} until someone here says yes.`,
      nightCaption: 'Your team has gone home, so it waits safely in the tray until morning. Nothing is sent by itself.',
      facts: [
        ['Goes to', d.tier === 'escalate' ? 'A named person, marked urgent' : 'The Approvals tray'],
        ['Sent automatically?', d.would_send_now ? 'Yes' : 'No — a person decides', d.would_send_now ? 'warn' : 'ok'],
        ['Auto-send setting', d.auto_send_enabled ? 'On' : 'Switched off'],
      ],
      action: d.action,
    };

    return {
      sample,
      intro: {
        caption: `A new ${channelWord} arrives from ${sender}${sample.country ? ` in ${sample.country}` : ''}.`,
        channel: sample.channel,
      },
      emergency,
      steps: [front, sorter, librarian, writer, manager],
      finale,
      totalMs: r.total_ms,
    };
  }

  VG.story = { build, plainReasons, HOW, TIERS };
})(window.VG = window.VG || {});
