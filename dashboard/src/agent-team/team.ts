/**
 * The AI team: who is on it, what each job is, and what the hospital calls
 * them. Jobs are fixed — five are the real stages a message passes through,
 * the sixth is the outreach agent. Only names, taglines and colours change,
 * and they are saved for the whole hospital (PUT /agent/team).
 */

import { api } from '../api';

export type RoleId = 'front' | 'sorter' | 'librarian' | 'writer' | 'manager' | 'outreach';
export type How = 'ai' | 'rules' | 'lookup' | 'fixed' | 'paced';
export type Display = 'both' | 'title';
export type Pace = 'relaxed' | 'normal' | 'brisk';
export type TimeOfDay = 'auto' | 'day' | 'night';

export interface Role {
  id: RoleId;
  title: string;
  how: How;
  job: string;
  name: string;
  tagline: string;
  colour: string;
  origin: string;
}

export interface Member { name: string; tagline: string; colour: string }

export interface Team {
  display: Display;
  pace: Pace;
  time: TimeOfDay;
  members: Record<RoleId, Member>;
}

export const NAME_MAX = 18;
export const TAGLINE_MAX = 40;

export const SWATCHES = [
  { id: 'leaf', hex: '#3f8f4e', label: 'Leaf' },
  { id: 'teal', hex: '#1f7f7a', label: 'Teal' },
  { id: 'indigo', hex: '#4757b0', label: 'Indigo' },
  { id: 'saffron', hex: '#d17a22', label: 'Saffron' },
  { id: 'plum', hex: '#7d3a62', label: 'Plum' },
  { id: 'terracotta', hex: '#b5532f', label: 'Terracotta' },
  { id: 'turmeric', hex: '#b8901a', label: 'Turmeric' },
  { id: 'peacock', hex: '#1d6fa3', label: 'Peacock' },
] as const;

// `how` is shown on screen, so it must stay true: two of the five message
// helpers use a model; the rest cannot be talked into anything.
export const ROLES: readonly Role[] = [
  {
    id: 'front', title: 'Front Desk', how: 'ai',
    job: 'Reads every message first: language, mood, urgency — and emergencies.',
    name: 'Tulsi', tagline: 'First to say Namaskar', colour: 'leaf',
    origin: 'Holy basil — grown at the doorstep of Indian homes.',
  },
  {
    id: 'sorter', title: 'Sorter', how: 'rules',
    job: 'Files each message by a fixed rulebook: topic, priority, payments.',
    name: 'Neem', tagline: 'Goes strictly by the rulebook', colour: 'teal',
    origin: 'The bitter, protective tree. Not easily talked round.',
  },
  {
    id: 'librarian', title: 'Librarian', how: 'lookup',
    job: 'Finds only approved facts in your Knowledge Base.',
    name: 'Brahmi', tagline: 'Never forgets an approved fact', colour: 'indigo',
    origin: 'The memory herb.',
  },
  {
    id: 'writer', title: 'Writer', how: 'ai',
    job: "Writes the reply in Vaidyagrama's own voice.",
    name: 'Madhu', tagline: 'Words as warm as honey', colour: 'saffron',
    origin: 'Honey — sweet, and used to carry medicine.',
  },
  {
    id: 'manager', title: 'Booking Manager', how: 'rules',
    job: 'Scores how sure the team is, and decides where the reply goes.',
    name: 'Chandan', tagline: 'Keeps a cool head', colour: 'plum',
    origin: 'Sandalwood, which cools the mind.',
  },
  {
    id: 'outreach', title: 'Outreach', how: 'paced',
    job: 'Writes to the people you give it, and to patients after they go home — a few notes a day, in their daytime.',
    name: 'Elaichi', tagline: 'Writes the way your team would', colour: 'turmeric',
    origin: 'Cardamom — offered to every guest who comes to the door.',
  },
];

export const HOW_LABEL: Record<How, { label: string; cls: string }> = {
  ai: { label: 'Uses AI', cls: 'how-ai' },
  rules: { label: 'Fixed rules · no AI', cls: 'how-rules' },
  lookup: { label: 'Looks up approved facts · no AI', cls: 'how-lookup' },
  fixed: { label: 'Pre-approved letter · no AI', cls: 'how-rules' },
  paced: { label: 'Fixed notes · daily limits', cls: 'how-rules' },
};

const HERB_NAMES = [
  'Tulsi', 'Neem', 'Brahmi', 'Madhu', 'Chandan', 'Elaichi', 'Haldi', 'Amla', 'Kesar',
  'Jeera', 'Pudina', 'Mulethi', 'Giloy', 'Ajwain', 'Methi', 'Saunf', 'Lavang',
  'Shatavari', 'Pippali', 'Dalchini', 'Kokum', 'Arjuna', 'Triphala', 'Bhringraj', 'Punarnava',
];

export const PACE_FACTOR: Record<Pace, number> = { relaxed: 1.4, normal: 1, brisk: 0.6 };

const IDS = ROLES.map((r) => r.id);

export function roleById(id: RoleId): Role {
  return ROLES.find((r) => r.id === id) || ROLES[0];
}

function swatchHex(id: string): string {
  return (SWATCHES.find((s) => s.id === id) || SWATCHES[0]).hex;
}

function clean(value: unknown, max: number): string {
  // eslint-disable-next-line no-control-regex
  return String(value ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback;
}

/** A valid team from anything. Mirrors normaliseTeam() on the server. */
export function normalise(raw: unknown): Team {
  const source = (raw && typeof raw === 'object' ? raw : {}) as Partial<Team> & { members?: Record<string, Partial<Member>> };
  const members: Record<string, Partial<Member>> =
    source.members && typeof source.members === 'object' ? source.members : {};
  return {
    display: oneOf(source.display, ['both', 'title'] as const, 'both'),
    pace: oneOf(source.pace, ['relaxed', 'normal', 'brisk'] as const, 'normal'),
    time: oneOf(source.time, ['auto', 'day', 'night'] as const, 'auto'),
    members: Object.fromEntries(ROLES.map((r) => {
      const m = members[r.id] || {};
      return [r.id, {
        name: m.name === undefined ? r.name : clean(m.name, NAME_MAX),
        tagline: m.tagline === undefined ? r.tagline : clean(m.tagline, TAGLINE_MAX),
        colour: oneOf(m.colour, SWATCHES.map((s) => s.id), r.colour),
      }];
    })) as Record<RoleId, Member>,
  };
}

export function withMember(team: Team, id: RoleId, changes: Partial<Member>): Team {
  return normalise({ ...team, members: { ...team.members, [id]: { ...team.members[id], ...changes } } });
}

export function withOption<K extends 'display' | 'pace' | 'time'>(team: Team, key: K, value: Team[K]): Team {
  return normalise({ ...team, [key]: value });
}

/** Six different herb names, none the same as a helper's current name. */
export function surprise(team: Team): Team {
  const current = new Set(IDS.map((id) => team.members[id].name));
  const pool = HERB_NAMES.filter((n) => !current.has(n));
  const picks: string[] = [];
  while (picks.length < IDS.length && pool.length) {
    picks.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
  }
  return normalise({
    ...team,
    members: Object.fromEntries(IDS.map((id, i) => [id, { ...team.members[id], name: picks[i] || team.members[id].name }])),
  });
}

/** What a helper is called on screen: their name, or the job if blank. */
export function nameOf(team: Team, id: RoleId): string {
  return team.members[id].name || roleById(id).title;
}

/** "Tulsi" with names on; "the Front Desk" with job titles only. */
export function who(team: Team, id: RoleId, atStart = false): string {
  if (team.display === 'both' && team.members[id].name) return team.members[id].name;
  return `${atStart ? 'The' : 'the'} ${roleById(id).title}`;
}

/** "Tulsi, Front Desk" or "Front Desk", for caption labels. */
export function label(team: Team, id: RoleId): string {
  const title = roleById(id).title;
  return team.display === 'both' && team.members[id].name ? `${team.members[id].name}, ${title}` : title;
}

export function colourOf(team: Team, id: RoleId): string {
  return swatchHex(team.members[id].colour);
}

// ── Shared state ──────────────────────────────────────────────
// The console and the settings section read and write the same team, so a
// rename in settings shows on the picture without a reload.

let current: Team = normalise(null);
const listeners = new Set<(team: Team) => void>();

export function getTeam(): Team {
  return current;
}

export function onTeamChange(fn: (team: Team) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function publish(team: Team): void {
  current = team;
  listeners.forEach((fn) => fn(team));
}

// The last team the server confirmed, to fall back to if a save is refused.
let confirmed: Team = current;

export async function loadTeam(): Promise<Team> {
  confirmed = normalise(await api.get<unknown>('/agent/team'));
  publish(confirmed);
  return current;
}

/**
 * Shows the change at once; the server's cleaned copy then replaces it. If
 * the save is refused, the picture goes back to what is really saved.
 */
export async function saveTeam(team: Team): Promise<Team> {
  publish(team);
  try {
    const saved = await api.put<{ team: unknown }>('/agent/team', team);
    confirmed = normalise(saved.team);
    publish(confirmed);
    return current;
  } catch (err) {
    publish(confirmed);
    throw err;
  }
}

/** For a person without permission to save: the picture still updates. */
export function previewTeam(team: Team): void {
  publish(team);
}
