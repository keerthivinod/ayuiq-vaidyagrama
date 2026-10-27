/**
 * Turns what the agent reported into the story the Back Office acts out.
 *
 * Everything is read from the agent's own output: the captions, the notes,
 * which pigeonholes light, where the needle stops, which stamp comes down.
 * If the agent did not report something, the story does not say it. The
 * plain-language wording is the only thing added here.
 */

import { type DeskRole } from './backoffice-scene';
import { type Team, type How, who } from './team';
import { sentenceCase, titleCase } from './util';
import { slug } from './backoffice-props';

export type StageName = 'understand' | 'classify' | 'ground' | 'compose' | 'decide';

export interface Triage {
  language?: string; language_name?: string; sentiment?: string; urgency?: string;
  medical_emergency?: boolean; asking_for?: string; summary?: string; english?: string; degraded?: boolean;
}
export interface Classification {
  intents: string[]; persona: string; priority: string; priority_reason?: string | null; payment_detected: boolean;
}
export interface Article { id?: string; question: string; category: string; relevance: number }
export type Tier = 'suggest' | 'escalate' | 'auto_send';
export interface Decision {
  confidence: number; breakdown: Record<string, number>; tier: Tier; action: string; reasons: string[];
  auto_send_enabled: boolean; would_send_now: boolean; emergency: boolean;
}
export interface RunInput { message: string; channel?: string; patient_name?: string; country?: string }

/** What is known about one run so far. Fills in as stages arrive. */
export interface Run {
  input: RunInput;
  triage?: Triage;
  classification?: Classification;
  knowledge?: Article[];
  draft?: string;
  fixed?: boolean;
  decision?: Decision;
  ms: Partial<Record<StageName, number>>;
  roles: Partial<Record<StageName, string>>;
  totalMs?: number;
}

export const STAGE_OF: Record<DeskRole, StageName> = {
  front: 'understand', sorter: 'classify', librarian: 'ground', writer: 'compose', manager: 'decide',
};

export type Fact = [label: string, value: string, tone?: 'ok' | 'warn' | 'danger' | ''];

export interface TierInfo { stamp: string; short: string; colour: string; tray: 'suggest' | 'escalate'; mark: string }

export const TIERS: Record<Tier, TierInfo> = {
  suggest: { stamp: 'READY FOR YOUR APPROVAL', short: 'For approval', colour: '#d29922', tray: 'suggest', mark: 'APPROVAL' },
  escalate: { stamp: 'A PERSON MUST HANDLE THIS', short: 'A person now', colour: '#c0392b', tray: 'escalate', mark: 'URGENT' },
  auto_send: { stamp: 'SAFE TO SEND BY ITSELF', short: 'Could send itself', colour: '#2e8b57', tray: 'suggest', mark: 'AUTO-OK' },
};

export interface Step {
  role: DeskRole;
  how: How;
  ms: number;
  say: string;
  caption: string;
  facts: Fact[];
  text?: string;
  extra?: { label: string; text: string };
  list?: { text: string; meta: string }[];
  draft?: string;
  reasons?: string[];
  cues: {
    emergency?: boolean; lang?: string | null;
    holes?: string[]; tabs?: string[]; priority?: { label: string; colour: string };
    binders?: string[]; count?: number;
    fixed?: boolean;
    score?: number; tier?: TierInfo; tierKey?: Tier;
  };
}

const TOPICS: Record<string, { label: string; hole: string; tone: 'calm' | 'care' | 'alert' | 'danger' }> = {
  general_inquiry: { label: 'General enquiry', hole: 'enquiry', tone: 'calm' },
  admission_inquiry: { label: 'Wants to come for treatment', hole: 'admission', tone: 'calm' },
  treatment_info: { label: 'Treatment question', hole: 'treatment', tone: 'calm' },
  room_availability: { label: 'Rooms', hole: 'rooms', tone: 'calm' },
  travel_details: { label: 'Travel', hole: 'travel', tone: 'calm' },
  pricing_inquiry: { label: 'Price', hole: 'price', tone: 'care' },
  payment_confirmation: { label: 'Says money was sent', hole: 'payment', tone: 'care' },
  complaint: { label: 'Complaint', hole: 'complaint', tone: 'alert' },
  medical_advice: { label: 'Asks for medical advice', hole: 'medical', tone: 'alert' },
  emergency: { label: 'Emergency', hole: 'emergency', tone: 'danger' },
};
const TONE_COLOUR = { calm: '#3f8f4e', care: '#d29922', alert: '#d9822b', danger: '#c0392b' };

const MOOD: Record<string, string> = {
  neutral: 'Calm', positive: 'Happy', negative: 'Unhappy', anxious: 'Worried',
  frustrated: 'Frustrated', distressed: 'Distressed', angry: 'Angry',
};
const URGENCY: Record<string, string> = { low: 'Low', normal: 'Normal', medium: 'Normal', high: 'High', critical: 'Critical' };
const ASKING: Record<string, string> = {
  information: 'Information', clinical: 'A medical question', pricing: 'Price', booking: 'A booking',
  payment: 'A payment', travel: 'Travel', complaint: 'A complaint',
};
const PERSONA: Record<string, string> = {
  'GENERAL AYURVEDA INTEREST': 'Curious about Ayurveda',
  'SERIOUS ADMISSION': 'Serious about coming',
  'PRICE COMPARISON': 'Comparing prices',
};
const PRIORITY: Record<string, { label: string; colour: string }> = {
  LOW: { label: 'Low', colour: '#3f8f4e' },
  MEDIUM: { label: 'Medium', colour: '#c9921b' },
  HIGH: { label: 'High', colour: '#d9822b' },
  CRITICAL: { label: 'Critical', colour: '#c0392b' },
};
const BLOCKING: Record<string, string> = {
  emergency: 'It may be a medical emergency.',
  medical_advice: 'It asks for medical advice — only your doctors answer that.',
  payment_confirmation: 'It says money was sent — only your accounts team can confirm money.',
  complaint: "It's a complaint — a person should reply.",
};

function topic(intent: string) {
  return TOPICS[intent] || { label: sentenceCase(intent), hole: 'enquiry', tone: 'calm' as const };
}

function strength(relevance: number): string {
  if (relevance >= 0.5) return 'strong match';
  if (relevance >= 0.25) return 'partial match';
  return 'weak match';
}

/** The scoring rules' reasons, in words a receptionist would use. */
export function plainReasons(reasons: string[]): string[] {
  const out: string[] = [];
  reasons.forEach((reason) => {
    let m = /^Blocking intent\(s\) detected: (.+?) — /.exec(reason);
    if (m) {
      m[1].split(',').map((s) => s.trim()).forEach((i) => out.push(BLOCKING[i] || `${topic(i).label} — a person must check it.`));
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

function isTranslated(t: Triage): boolean {
  return !!t.language && t.language !== 'en';
}

function frontStep(run: Run, team: Team): Step {
  const t = run.triage || {};
  const emergency = !!t.medical_emergency;
  const translated = isTranslated(t);
  const mood = MOOD[t.sentiment || ''] || sentenceCase(t.sentiment);
  const urgency = URGENCY[t.urgency || ''] || sentenceCase(t.urgency);
  const W = who(team, 'front', true);
  let caption = `${W} reads it. ${t.language_name}, ${mood.toLowerCase()}, ${urgency.toLowerCase()} urgency — and no sign of an emergency.`;
  if (emergency) caption = `${W} reads it and raises the alarm: this could be a medical emergency.`;
  else if (translated) caption = `${W} reads it. It's in ${t.language_name}, so it's translated for the team. ${mood}, ${urgency.toLowerCase()} urgency — no sign of an emergency.`;
  if (t.degraded) caption = `${W} could not read this message clearly, so everything after this goes to a person.`;
  return {
    role: 'front', how: 'ai', ms: run.ms.understand || 0,
    say: emergency ? 'This could be an emergency!'
      : translated ? `${t.language_name} — translated to English · ${mood.toLowerCase()}`
        : `${t.language_name} · ${mood.toLowerCase()} · ${urgency.toLowerCase()} urgency`,
    caption,
    facts: [
      ['Language', translated ? `${t.language_name} → translated` : String(t.language_name || '—')],
      ['Mood', mood],
      ['Urgency', urgency, t.urgency === 'critical' || t.urgency === 'high' ? 'warn' : ''],
      ['Emergency?', emergency ? 'YES' : 'No', emergency ? 'danger' : 'ok'],
      ['Asking about', ASKING[t.asking_for || ''] || sentenceCase(t.asking_for)],
    ],
    text: t.summary ? `In short: ${t.summary}` : undefined,
    extra: translated && t.english ? { label: 'In English', text: t.english } : undefined,
    cues: { emergency, lang: translated ? `${String(t.language).toUpperCase()}→EN` : null },
  };
}

function sorterStep(run: Run, team: Team): Step {
  const c = run.classification || { intents: [], persona: '', priority: '', payment_detected: false };
  const topics = c.intents.map((intent) => ({ intent, ...topic(intent) }));
  const priority = PRIORITY[c.priority] || { label: sentenceCase(c.priority), colour: '#9aa0a6' };
  const topicList = topics.map((x) => x.label).join(', ') || 'No topic matched';
  return {
    role: 'sorter', how: 'rules', ms: run.ms.classify || 0,
    say: `${topics.slice(0, 2).map((x) => x.label).join(' + ') || 'Filed'} · ${priority.label.toLowerCase()} priority`,
    caption: `${who(team, 'sorter', true)} files it by the rulebook: ${topicList}. Priority: ${priority.label}.`
      + `${c.payment_detected ? ' A payment is mentioned.' : ''} Fixed rules here — no AI, and nothing to argue with.`,
    facts: [
      ['Topics', topicList, topics.some((x) => x.tone === 'danger') ? 'danger' : ''],
      ['Type of enquiry', PERSONA[c.persona] || titleCase(c.persona)],
      ['Priority', priority.label, c.priority === 'CRITICAL' ? 'danger' : c.priority === 'HIGH' ? 'warn' : ''],
      ['Payment mentioned', c.payment_detected ? 'Yes' : 'No', c.payment_detected ? 'warn' : ''],
    ],
    text: c.priority_reason || undefined,
    cues: {
      holes: topics.map((x) => x.hole),
      tabs: topics.slice(0, 3).map((x) => TONE_COLOUR[x.tone]),
      priority: { label: priority.label.toUpperCase(), colour: priority.colour },
    },
  };
}

function librarianStep(run: Run, team: Team): Step {
  const kb = run.knowledge || [];
  const emergency = !!(run.triage && run.triage.medical_emergency);
  const W = who(team, 'librarian', true);
  let caption = `${W} finds nothing approved on this, so the reply is told not to guess.`;
  if (emergency) caption = `${W} pulls the approved facts as usual — but in an emergency they won't be used.`;
  else if (kb.length) caption = `${W} pulls ${kb.length} approved fact${kb.length > 1 ? 's' : ''} from your Knowledge Base, like “${kb[0].question}” The reply is told to use only approved facts.`;
  return {
    role: 'librarian', how: 'lookup', ms: run.ms.ground || 0,
    say: kb.length ? `${kb.length} approved fact${kb.length > 1 ? 's' : ''} found` : 'Nothing approved on this',
    caption,
    facts: [],
    list: kb.map((k) => ({ text: k.question, meta: `${k.category} · ${strength(k.relevance)}` })),
    cues: { binders: kb.map((k) => slug(k.category)), count: kb.length },
  };
}

function writerStep(run: Run, team: Team): Step {
  const t = run.triage || {};
  const translated = isTranslated(t);
  const fixed = !!run.fixed;
  const draft = run.draft || '';
  const firstName = run.input.patient_name ? run.input.patient_name.split(' ')[0] : '';
  const W = who(team, 'writer', true);
  return {
    role: 'writer', how: fixed ? 'fixed' : 'ai', ms: run.ms.compose || 0,
    say: fixed ? 'Using the safety letter — I write nothing' : `Reply drafted${translated ? ` in ${t.language_name}` : ''}`,
    caption: fixed
      ? `${W} writes nothing. For an emergency the pre-approved safety letter is used, word for word.`
      : `${W} drafts the reply in Vaidyagrama's own voice${translated ? ` — in ${t.language_name}, ${firstName ? `${firstName}'s` : 'the sender’s'} language` : ''}.`,
    facts: [
      ['Written by', fixed ? 'Nobody — fixed safety letter' : 'AI, in the house voice', fixed ? 'ok' : ''],
      ['Length', `${draft.length.toLocaleString('en-IN')} characters`],
      ['Language', translated ? String(t.language_name) : 'English'],
    ],
    draft,
    cues: { fixed },
  };
}

function managerStep(run: Run, team: Team): Step {
  const d = run.decision as Decision;
  const tier = TIERS[d.tier] || TIERS.escalate;
  const reasons = plainReasons(d.reasons || []);
  const W = who(team, 'manager', true);
  let caption = `${W} scores it ${d.confidence} out of 100 and stamps it: ready for your approval.`;
  if (d.tier === 'escalate') caption = `${W} scores it ${d.confidence} out of 100 and stamps it: a person must handle this. ${reasons[0] || ''}`.trim();
  if (d.tier === 'auto_send') caption = `${W} scores it ${d.confidence} out of 100 — safe enough to send by itself${d.auto_send_enabled ? '.' : ', but automatic sending is switched off.'}`;
  return {
    role: 'manager', how: 'rules', ms: run.ms.decide || 0,
    say: `${d.confidence} out of 100 — ${tier.short.toLowerCase()}`,
    caption,
    facts: [
      ['How sure', `${d.confidence} out of 100`, d.confidence < 60 ? 'danger' : d.confidence < 92 ? 'warn' : 'ok'],
      ['Decision', tier.short, d.tier === 'escalate' ? 'danger' : d.tier === 'suggest' ? 'warn' : 'ok'],
    ],
    reasons,
    cues: { score: d.confidence, tier, tierKey: d.tier },
  };
}

const BUILDERS: Record<DeskRole, (run: Run, team: Team) => Step> = {
  front: frontStep, sorter: sorterStep, librarian: librarianStep, writer: writerStep, manager: managerStep,
};

export function buildStep(role: DeskRole, run: Run, team: Team): Step {
  return BUILDERS[role](run, team);
}

/** What is said while a helper is still working — before the result is in. */
export function workingCaption(role: DeskRole, team: Team): string {
  const W = who(team, role, true);
  return {
    front: `${W} is reading the message…`,
    sorter: `${W} is checking the rulebook…`,
    librarian: `${W} is looking through the Knowledge Base…`,
    writer: `${W} is writing the reply in Vaidyagrama's own voice…`,
    manager: `${W} is weighing it up…`,
  }[role];
}

export function introCaption(input: RunInput): string {
  const channel = !input.channel || input.channel === 'Email' ? 'email' : `${input.channel} message`;
  const sender = input.patient_name || 'an unknown sender';
  return `A new ${channel} arrives from ${sender}${input.country ? ` in ${input.country}` : ''}.`;
}

export interface Finale { tier: TierInfo; caption: string; facts: Fact[]; action: string }

export function buildFinale(run: Run, night: boolean): Finale {
  const d = run.decision as Decision;
  const tier = TIERS[d.tier] || TIERS.escalate;
  const firstName = run.input.patient_name ? run.input.patient_name.split(' ')[0] : 'the patient';
  let caption = d.tier === 'escalate'
    ? 'It goes straight to a person on your team, marked urgent. The AI never sends this by itself.'
    : `It waits in your team's Approvals tray. Nothing reaches ${firstName} until someone here says yes.`;
  if (night) caption = 'Your team has gone home, so it waits safely in the tray until morning. Nothing is sent by itself.';
  return {
    tier,
    caption,
    facts: [
      ['Goes to', d.tier === 'escalate' ? 'A named person, marked urgent' : 'The Approvals tray'],
      ['Sent automatically?', d.would_send_now ? 'Yes' : 'No — a person decides', d.would_send_now ? 'warn' : 'ok'],
      ['Auto-send setting', d.auto_send_enabled ? 'On' : 'Switched off'],
    ],
    action: d.action,
  };
}

/** A finished result as the same stage-by-stage record a live run builds. */
export function runFromResult(result: {
  input: RunInput; triage: Triage; classification: Classification; knowledge: Article[]; draft: string;
  decision: Decision; stages: { stage: StageName; role: string; ms: number }[]; total_ms: number;
}): Run {
  const ms: Run['ms'] = {};
  const roles: Run['roles'] = {};
  result.stages.forEach((s) => { ms[s.stage] = s.ms; roles[s.stage] = s.role; });
  return {
    input: result.input,
    triage: result.triage,
    classification: result.classification,
    knowledge: result.knowledge.map((k) => ({ id: k.id, question: k.question, category: k.category, relevance: k.relevance })),
    draft: result.draft,
    fixed: /^Fixed/.test(roles.compose || ''),
    decision: result.decision,
    ms, roles, totalMs: result.total_ms,
  };
}
