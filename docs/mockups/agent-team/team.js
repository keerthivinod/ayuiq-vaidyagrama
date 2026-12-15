/**
 * The AI team: who is on it, what each job is, and the names staff give them.
 *
 * Jobs are fixed — they are the five real stages the agent runs. Only what
 * a hospital calls each helper is configurable, so renaming "Tulsi" can
 * never change what the Front Desk is allowed to do.
 */
(function (VG) {
  'use strict';

  const STORAGE_KEY = 'vg-agent-team-v1';
  const NAME_MAX = 18;
  const TAGLINE_MAX = 40;

  const SWATCHES = [
    { id: 'leaf',       hex: '#3f8f4e', label: 'Leaf' },
    { id: 'teal',       hex: '#1f7f7a', label: 'Teal' },
    { id: 'indigo',     hex: '#4757b0', label: 'Indigo' },
    { id: 'saffron',    hex: '#d17a22', label: 'Saffron' },
    { id: 'plum',       hex: '#7d3a62', label: 'Plum' },
    { id: 'terracotta', hex: '#b5532f', label: 'Terracotta' },
    { id: 'turmeric',   hex: '#c39a1b', label: 'Turmeric' },
    { id: 'peacock',    hex: '#1d6fa3', label: 'Peacock' },
  ];

  // `how` is what the stage really runs on. It is shown on screen, so it
  // must stay true: two of the five use a model, the rest cannot be talked
  // into anything.
  const ROLES = [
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
  ];

  const HERB_NAMES = [
    'Tulsi', 'Neem', 'Brahmi', 'Madhu', 'Chandan', 'Haldi', 'Amla', 'Kesar',
    'Elaichi', 'Jeera', 'Pudina', 'Mulethi', 'Giloy', 'Ajwain', 'Methi',
    'Saunf', 'Lavang', 'Shatavari', 'Pippali', 'Dalchini', 'Kokum', 'Arjuna',
    'Triphala', 'Bhringraj', 'Punarnava',
  ];

  const DEFAULTS = Object.freeze({
    display: 'both',   // 'both' = name and job title, 'title' = job title only
    pace: 'normal',    // 'relaxed' | 'normal' | 'brisk'
    time: 'auto',      // 'auto' follows the clock | 'day' | 'night'
    members: Object.freeze(Object.fromEntries(ROLES.map((r) => [
      r.id, Object.freeze({ name: r.name, tagline: r.tagline, colour: r.colour }),
    ]))),
  });

  const PACE = { relaxed: 1.4, normal: 1, brisk: 0.6 };

  function roleById(id) {
    return ROLES.find((r) => r.id === id);
  }

  function swatch(id) {
    return SWATCHES.find((s) => s.id === id) || SWATCHES[0];
  }

  function clean(value, max) {
    return String(value == null ? '' : value).replace(/\s+/g, ' ').trim().slice(0, max);
  }

  function oneOf(value, allowed, fallback) {
    return allowed.includes(value) ? value : fallback;
  }

  /** Builds a valid team from anything — saved JSON, a form, or nothing. */
  function normalise(raw) {
    const source = raw && typeof raw === 'object' ? raw : {};
    const members = source.members && typeof source.members === 'object' ? source.members : {};
    return {
      display: oneOf(source.display, ['both', 'title'], DEFAULTS.display),
      pace: oneOf(source.pace, Object.keys(PACE), DEFAULTS.pace),
      time: oneOf(source.time, ['auto', 'day', 'night'], DEFAULTS.time),
      // A field that was never saved gets the default; a name someone
      // deliberately cleared stays blank, and the job title shows instead.
      members: Object.fromEntries(ROLES.map((r) => {
        const m = members[r.id] || {};
        return [r.id, {
          name: m.name === undefined ? r.name : clean(m.name, NAME_MAX),
          tagline: m.tagline === undefined ? r.tagline : clean(m.tagline, TAGLINE_MAX),
          colour: SWATCHES.some((s) => s.id === m.colour) ? m.colour : r.colour,
        }];
      })),
    };
  }

  function load() {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      return saved ? normalise(JSON.parse(saved)) : normalise(DEFAULTS);
    } catch (err) {
      return normalise(DEFAULTS);
    }
  }

  function save(team) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(team));
      return true;
    } catch (err) {
      return false;   // private window or blocked storage: the page still works
    }
  }

  function withMember(team, roleId, changes) {
    return normalise({
      ...team,
      members: { ...team.members, [roleId]: { ...team.members[roleId], ...changes } },
    });
  }

  function withOption(team, key, value) {
    return normalise({ ...team, [key]: value });
  }

  /** Five different herb names, none the same as a helper's current name. */
  function surprise(team) {
    const current = new Set(ROLES.map((r) => team.members[r.id].name));
    const pool = HERB_NAMES.filter((n) => !current.has(n));
    const picks = [];
    while (picks.length < ROLES.length && pool.length) {
      picks.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
    }
    return normalise({
      ...team,
      members: Object.fromEntries(ROLES.map((r, i) => [
        r.id, { ...team.members[r.id], name: picks[i] || team.members[r.id].name },
      ])),
    });
  }

  /** What a helper is called on screen: their name, or the job if blank. */
  function nameOf(team, roleId) {
    return team.members[roleId].name || roleById(roleId).title;
  }

  /**
   * How a sentence refers to a helper. With names on: "Tulsi". With job
   * titles only: "the Front Desk" — capitalised at the start of a sentence.
   */
  function who(team, roleId, atStart) {
    const role = roleById(roleId);
    if (team.display === 'both' && team.members[roleId].name) return team.members[roleId].name;
    return `${atStart ? 'The' : 'the'} ${role.title}`;
  }

  function colourOf(team, roleId) {
    return swatch(team.members[roleId].colour).hex;
  }

  VG.team = {
    ROLES, SWATCHES, HERB_NAMES, DEFAULTS, PACE, NAME_MAX, TAGLINE_MAX,
    roleById, swatch, normalise, load, save, withMember, withOption, surprise,
    nameOf, who, colourOf,
  };
})(window.VG = window.VG || {});
