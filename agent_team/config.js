/**
 * AyuIQ — The AI team's names
 *
 * The Live Agent Console draws the agent as a small team: five helpers who
 * handle each incoming message in turn, and one who writes outreach and
 * after-care notes full time. Each job is a real stage of the pipeline, so
 * the jobs are fixed here in code. What a hospital may change, from System
 * Settings, is what each helper is called: a name, a one-line tagline and a
 * colour.
 *
 * Renaming the Writer cannot change what the Writer is allowed to do — the
 * config holds display text only, and nothing in the pipeline reads it.
 */

'use strict';

// Order matters: it is the order a message passes the desks, with the
// outreach helper last because it works apart from the others.
const ROLES = Object.freeze([
  { id: 'front',     title: 'Front Desk',      name: 'Tulsi',   tagline: 'First to say Namaskar',          colour: 'leaf' },
  { id: 'sorter',    title: 'Sorter',          name: 'Neem',    tagline: 'Goes strictly by the rulebook',  colour: 'teal' },
  { id: 'librarian', title: 'Librarian',       name: 'Brahmi',  tagline: 'Never forgets an approved fact', colour: 'indigo' },
  { id: 'writer',    title: 'Writer',          name: 'Madhu',   tagline: 'Words as warm as honey',         colour: 'saffron' },
  { id: 'manager',   title: 'Booking Manager', name: 'Chandan', tagline: 'Keeps a cool head',              colour: 'plum' },
  { id: 'outreach',  title: 'Outreach',        name: 'Elaichi', tagline: 'Writes the way your team would', colour: 'turmeric' },
]);

const COLOURS = Object.freeze(['leaf', 'teal', 'indigo', 'saffron', 'plum', 'terracotta', 'turmeric', 'peacock']);
const DISPLAY = Object.freeze(['both', 'title']);
const PACE = Object.freeze(['relaxed', 'normal', 'brisk']);
const TIME_OF_DAY = Object.freeze(['auto', 'day', 'night']);

const NAME_MAX = 18;
const TAGLINE_MAX = 40;

/**
 * Display text only: control characters and angle brackets are removed and
 * whitespace collapsed. The console escapes on output as well; this keeps
 * the stored value clean for anything else that reads it.
 */
function clean(value, max) {
  return String(value == null ? '' : value)
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function oneOf(value, allowed, fallback) {
  return allowed.includes(value) ? value : fallback;
}

/**
 * A valid team from anything: a saved row, a request body, or nothing.
 *
 * A field that was never set gets its default. A name someone deliberately
 * cleared stays blank, and the console shows the job title instead.
 */
function normaliseTeam(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const members = source.members && typeof source.members === 'object' ? source.members : {};
  return {
    display: oneOf(source.display, DISPLAY, 'both'),
    pace: oneOf(source.pace, PACE, 'normal'),
    time: oneOf(source.time, TIME_OF_DAY, 'auto'),
    members: Object.fromEntries(ROLES.map((role) => {
      const m = members[role.id] && typeof members[role.id] === 'object' ? members[role.id] : {};
      return [role.id, {
        name: m.name === undefined ? role.name : clean(m.name, NAME_MAX),
        tagline: m.tagline === undefined ? role.tagline : clean(m.tagline, TAGLINE_MAX),
        colour: oneOf(m.colour, COLOURS, role.colour),
      }];
    })),
  };
}

// Demo mode keeps the team in memory, like the rest of the demo dataset.
const memory = new Map();

async function loadTeam(db, tenantId = 'default') {
  if (!db) return normaliseTeam(memory.get(tenantId));
  const { rows } = await db.query('SELECT config FROM agent_team_config WHERE tenant_id = $1', [tenantId]);
  return normaliseTeam(rows[0] ? rows[0].config : null);
}

async function saveTeam(db, tenantId, raw, actor) {
  const team = normaliseTeam(raw);
  if (!db) {
    memory.set(tenantId, team);
    return team;
  }
  await db.query(
    `INSERT INTO agent_team_config (tenant_id, config, updated_by, updated_at)
     VALUES ($1, $2, $3, NOW())
     ON CONFLICT (tenant_id) DO UPDATE
       SET config = EXCLUDED.config, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
    [tenantId, JSON.stringify(team), actor || null],
  );
  return team;
}

module.exports = { ROLES, NAME_MAX, TAGLINE_MAX, normaliseTeam, loadTeam, saveTeam };
