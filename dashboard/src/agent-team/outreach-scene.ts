/**
 * The Outreach room: one helper who writes full time, and everything that
 * paces them. Every number on these walls is set from the outreach
 * engine's own state (GET /agent/outreach-room) — nothing here counts or
 * decides anything itself.
 *
 *   chalkboard   who is due which note, on each track
 *   cabinet      everyone, by where they are in their sequence
 *   clocks       local time where those people live; sun = may be written to now
 *   pigeonholes  where replies were sent
 *   jars         today's notes against the hard daily limits
 *   mode board   review mode (a person presses Send) or automatic
 */

import { G, defs, sky, landscape, ground, interior, shell, roofs, lamp, desk, postBox } from './scene-art';
import { annex, setClock } from './annex';
import { person } from './people';
import { type Team, colourOf, roleById } from './team';
import { nameplate } from './backoffice-scene';
import { shade } from './util';

export const ELAICHI_X = 850;
const CELL_W = 118;
const CELL_X0 = 190;
// Two each side of Elaichi's head and inside the pillars, so neither a
// face nor a post covers a clock's label.
const CLOCK_X = [738, 790, 910, 962];
export const CUBBIES = ['doctors', 'admissions', 'later', 'never'] as const;
export type Cubby = typeof CUBBIES[number];
export const CUBBY_X: Record<Cubby, number> = { doctors: 1051, admissions: 1127, later: 1203, never: 1279 };
// Right of where Elaichi's speech bubble reaches.
const JAR_X = [1100, 1188, 1276];
// One drawer per group the server reports (agent_team/outreach_room.js).
const DRAWER_KEYS = ['to_start', 'in_sequence', 'needs_help', 'checking_back', 'with_team', 'paused', 'finished', 'opted_out'];

/** Splits a label over two lines when it is too long for its box. */
function twoLines(text: string, max: number): [string, string] {
  if (text.length <= max) return [text, ''];
  const words = text.split(' ');
  let first = '';
  while (words.length && (first + ' ' + words[0]).trim().length <= max) first = `${first} ${words.shift()}`.trim();
  return [first || text.slice(0, max), words.join(' ')];
}

function cell(track: string, index: number, y: number): string {
  const x = CELL_X0 + index * (CELL_W + 6);
  return `
    <g class="board-cell" id="at-cell-${track}-${index}" transform="translate(${x} ${y})">
      <rect width="${CELL_W}" height="60" rx="6" class="chalk-box"/>
      <text x="10" y="21" class="chalk-day" data-cell-day></text>
      <text x="10" y="38" class="chalk-label" data-cell-l1></text>
      <text x="10" y="51" class="chalk-label" data-cell-l2></text>
      <g class="cell-count" transform="translate(${CELL_W - 18} 18)">
        <circle r="14" class="count-dot"/>
        <text y="5" text-anchor="middle" class="count-num" data-cell-count>0</text>
      </g>
    </g>`;
}

function board(): string {
  const arrows = (y: number) => [0, 1, 2].map((i) => {
    const x = CELL_X0 + (i + 1) * (CELL_W + 6) - 6;
    return `<path d="M${x - 2} ${y} l6 0 m-3 -3 l3 3 l-3 3" class="chalk-arrow"/>`;
  }).join('');
  return `
    <g class="board">
      <rect x="56" y="324" width="636" height="206" rx="6" class="wood-dark"/>
      <rect x="64" y="332" width="620" height="190" rx="3" class="chalkboard"/>
      <text x="76" y="356" class="chalk-title">WHO IS DUE WHICH NOTE</text>
      <text id="at-checking-back" x="672" y="356" text-anchor="end" class="chalk-note"></text>
      <text x="76" y="396" class="chalk-row">New guests</text>
      <text x="76" y="411" class="chalk-sub">from your list</text>
      <text x="76" y="468" class="chalk-row">After-care</text>
      <text x="76" y="483" class="chalk-sub">after they go home</text>
      ${[0, 1, 2, 3].map((i) => cell('prospect', i, 368)).join('')}
      ${[0, 1, 2, 3].map((i) => cell('post_discharge', i, 440)).join('')}
      ${arrows(398)}${arrows(470)}
      <rect x="560" y="524" width="40" height="8" rx="2" fill="#e9e3d3"/>
    </g>`;
}

function cabinet(): string {
  const w = 72;
  const n = DRAWER_KEYS.length;
  const drawers = DRAWER_KEYS.map((key, i) => {
    const x = 74 + i * (w + 4);
    return `
      <g class="drawer" id="at-drawer-${key}" transform="translate(${x} 600)">
        <rect width="${w}" height="104" rx="4" class="drawer-front"/>
        <text x="${w / 2}" y="34" text-anchor="middle" class="drawer-num" data-drawer-count>0</text>
        <rect x="9" y="46" width="${w - 18}" height="30" rx="2" fill="#fbf4e2"/>
        <text x="${w / 2}" y="58" text-anchor="middle" class="drawer-label" data-drawer-l1></text>
        <text x="${w / 2}" y="70" text-anchor="middle" class="drawer-label" data-drawer-l2></text>
        <rect x="${w / 2 - 14}" y="86" width="28" height="6" rx="3" fill="url(#at-g-brass)"/>
      </g>`;
  }).join('');
  return `
    <g class="cabinet">
      <rect x="66" y="590" width="${n * (w + 4) + 12}" height="124" rx="6" class="wood-dark"/>
      ${drawers}
      <rect x="74" y="714" width="10" height="62" class="wood-dark"/>
      <rect x="${66 + n * (w + 4)}" y="714" width="10" height="62" class="wood-dark"/>
      <text x="${66 + (n * (w + 4) + 12) / 2}" y="582" text-anchor="middle" class="tiny-label strong">EVERYONE ON THE LIST</text>
    </g>`;
}

function clocks(): string {
  const ticks = Array.from({ length: 12 }, (_, i) => {
    const a = (i * Math.PI) / 6;
    return `<line x1="${(Math.sin(a) * 14).toFixed(1)}" y1="${(-Math.cos(a) * 14).toFixed(1)}" x2="${(Math.sin(a) * 17).toFixed(1)}" y2="${(-Math.cos(a) * 17).toFixed(1)}" stroke="#5a361e" stroke-width="${i % 3 === 0 ? 2 : 1}"/>`;
  }).join('');
  return `
    <text x="${ELAICHI_X}" y="356" text-anchor="middle" class="tiny-label strong">THEIR TIME, NOW</text>
    ${CLOCK_X.map((x, i) => `
      <g class="world-clock" id="at-clock-${i}" transform="translate(${x} 394)">
        <circle r="20" class="clock-face" stroke="#5a361e" stroke-width="3.5"/>${ticks}
        <line data-hand-h x1="0" y1="0" x2="0" y2="-9" stroke="#2a1a10" stroke-width="3" stroke-linecap="round"/>
        <line data-hand-m x1="0" y1="0" x2="0" y2="-14" stroke="#2a1a10" stroke-width="1.8" stroke-linecap="round"/>
        <circle r="2.2" fill="#2a1a10"/>
        <g class="sky-badge" transform="translate(16 -16)">
          <circle r="7.5" class="sky-badge-bg"/>
          <circle r="3.6" class="sun-dot"/>
          <path d="M1.6 -4 A4 4 0 1 0 1.6 4 A3.2 3.2 0 1 1 1.6 -4 Z" class="moon-dot"/>
        </g>
        <text y="36" text-anchor="middle" class="clock-place" data-clock-place></text>
        <text y="47" text-anchor="middle" class="clock-time" data-clock-time></text>
      </g>`).join('')}`;
}

function cubbies(): string {
  const icon: Record<Cubby, string> = {
    doctors: '<rect x="-12" y="-12" width="24" height="24" rx="4" fill="#fff"/><path d="M-3 -8 H3 V-3 H8 V3 H3 V8 H-3 V3 H-8 V-3 H-3 Z" fill="#c0392b"/>',
    admissions: '<rect x="-12" y="-11" width="24" height="22" rx="2" fill="#fff"/><rect x="-12" y="-11" width="24" height="7" fill="#2e8b57"/><path d="M-6 0 l4 4 l8 -8" stroke="#2e8b57" stroke-width="2.6" fill="none"/>',
    later: '<path d="M-9 -12 H9 M-9 12 H9 M-7 -12 Q-7 -2 0 0 Q-7 2 -7 12 M7 -12 Q7 -2 0 0 Q7 2 7 12" stroke="#fff" stroke-width="2.4" fill="none"/><path d="M-4 9 Q0 4 4 9 Z" fill="#e3b341"/>',
    never: '<rect x="-11" y="-12" width="22" height="24" rx="2" fill="#fff"/><path d="M-11 -2 H11" stroke="#7a7a7a" stroke-width="3"/><path d="M4 -12 V4 l3 -3 l3 3 V-12" fill="#c0392b"/>',
  };
  const label: Record<Cubby, string> = { doctors: 'Doctors', admissions: 'Admissions', later: 'Later', never: 'Never again' };
  return `
    <text x="1165" y="336" text-anchor="middle" class="tiny-label strong">REPLIES GO TO</text>
    <rect x="1010" y="344" width="310" height="104" rx="4" class="wood-dark"/>
    ${CUBBIES.map((c) => `
      <g class="cubby cubby-${c}" id="at-cubby-${c}" transform="translate(${CUBBY_X[c]} 396)">
        <rect x="-34" y="-46" width="68" height="94" rx="3" class="cubby-back"/>
        <g transform="translate(0 -18)">${icon[c]}</g>
        <text y="14" text-anchor="middle" class="cubby-label">${label[c]}</text>
        <g class="cubby-count" transform="translate(0 33)">
          <rect x="-16" y="-10" width="32" height="18" rx="9" class="cubby-pill"/>
          <text y="3.5" text-anchor="middle" class="cubby-num" data-cubby-count>0</text>
        </g>
      </g>`).join('')}`;
}

function jars(): string {
  return `
    <rect x="1010" y="552" width="310" height="9" rx="2" class="wood"/>
    ${JAR_X.map((x, i) => `
      <g class="jar" id="at-jar-${i}" transform="translate(${x} 551)">
        <rect x="-22" y="-62" width="44" height="7" rx="2" fill="#8a5a2b"/>
        <path d="M-24 -55 Q-26 -48 -24 -40 V-4 Q-24 0 -20 0 H20 Q24 0 24 -4 V-40 Q26 -48 24 -55 Z" class="jar-glass"/>
        <g data-jar-fill></g>
        <path d="M-24 -55 Q-26 -48 -24 -40 V-4 Q-24 0 -20 0 H20 Q24 0 24 -4 V-40 Q26 -48 24 -55 Z" fill="none" stroke="#8fbccc" stroke-width="2"/>
        <rect x="-16" y="-50" width="5" height="40" rx="2.5" fill="#fff" opacity="0.35"/>
        <text y="22" text-anchor="middle" class="jar-label" data-jar-label></text>
        <text y="36" text-anchor="middle" class="jar-count" data-jar-count></text>
      </g>`).join('')}`;
}

function modeBoard(): string {
  return `
    <g id="at-mode" transform="translate(1165 640)">
      <path d="M-60 -38 L-70 -14 M60 -38 L70 -14" stroke="#6b4a2a" stroke-width="1.5"/>
      <rect x="-122" y="-16" width="244" height="58" rx="6" class="mode-board"/>
      <text y="7" text-anchor="middle" class="mode-title" data-mode-title></text>
      <text y="27" text-anchor="middle" class="mode-sub" data-mode-sub></text>
    </g>`;
}

function elaichiDesk(): string {
  const cx = ELAICHI_X;
  return `
    <g class="bay" id="at-bay-outreach">
      <g class="wall-props">${clocks()}</g>
      ${lamp(cx)}
      <g transform="translate(${cx} ${G.DESK})">${person('outreach', true)}</g>
      ${desk(cx, 240, 'outreach')}
      <g class="desk-items">
        <g transform="translate(${cx - 96} ${G.DESK})">
          ${[0, 1, 2, 3].map((i) => `<rect x="-20" y="${-6 - i * 4}" width="40" height="5" rx="1" fill="#fffdf6" stroke="#d8cdb8"/>`).join('')}
          <text y="-26" text-anchor="middle" class="tiny-label">notes</text>
        </g>
        <g transform="translate(${cx + 62} ${G.DESK})">
          <path d="M-8 0 L-10 -14 Q0 -20 10 -14 L8 0 Z" fill="#2a3a5a"/>
          <path d="M2 -16 L18 -46" stroke="#5a361e" stroke-width="2.5" stroke-linecap="round"/>
          <path d="M18 -46 Q26 -58 22 -64 Q12 -56 18 -46 Z" fill="#f3eccf" stroke="#c9c2b5"/>
        </g>
        <g id="at-basket" transform="translate(${cx + 100} ${G.DESK})">
          <path d="M-22 0 L-26 -18 H26 L22 0 Z" fill="#c9a26b" stroke="#8a6a3a" stroke-width="2"/>
          <path d="M-24 -10 H24 M-12 -18 L-10 0 M0 -18 V0 M12 -18 L10 0" stroke="#8a6a3a" stroke-width="1.5"/>
          <text y="-24" text-anchor="middle" class="tiny-label">replies</text>
        </g>
      </g>
    </g>`;
}

function markup(): string {
  return `
    <svg class="at-scene at-outreach" viewBox="0 0 ${G.W} ${G.H}" role="img"
         aria-label="An illustrated room where one AI helper writes outreach notes at a human pace, sorts the replies, and hands every note to the hospital's own team.">
      ${defs()}${sky()}${landscape()}
      ${ground({ postBox: postBox(1296, 'OUT', 'at-outbox'), marigolds: [330, 600, 1064], catX: 880 })}
      ${interior([700, 1000])}
      <g class="wall-zone">${board()}${cabinet()}${cubbies()}${jars()}${modeBoard()}</g>
      ${elaichiDesk()}
      ${annex('outreach')}
      ${shell()}
      <g id="at-fly-layer"></g>
      ${roofs({ title: 'THE OUTREACH ROOM', sub: 'one helper, full time · a few notes a day, in their daytime' })}
    </svg>`;
}

// ── State from the server ──────────────────────────────────────

export interface RoomState {
  generated_at: string;
  demo: boolean;
  enabled: boolean;
  mode: 'review' | 'auto';
  window: { start_hour: number; end_hour: number };
  today: Record<'notes' | 'first_notes' | 'whatsapp', { used: number; limit: number }>;
  waiting_for_review: number;
  sent_today: number;
  drawers: { key: string; label: string; people: number }[];
  tracks: Record<'prospect' | 'post_discharge', { key: string; day: number; label: string; people: number }[]>;
  checking_back: number;
  clocks: { zone: string; place: string; people: number; time: string; weekday: string; daytime: boolean }[];
  replies: { id: string; at: string; first_name: string; track: string; category: string; label: string; urgent: boolean; destinations: Cubby[] }[];
  likely: { first_name: string; country: string | null; score: number; band: string | null; label: string | null }[];
  channels: { email: boolean; whatsapp: boolean };
}

export interface OutreachScene {
  svg: SVGSVGElement;
  el: (id: string) => SVGElement;
  render: (state: RoomState) => void;
  applyTeam: (team: Team) => void;
  setNight: (night: boolean) => void;
  tick: (now: Date) => void;
}

function set(root: Element, selector: string, text: string) {
  const node = root.querySelector(selector);
  if (node) node.textContent = text;
}

/** A clock face from "HH:MM". */
function setHands(group: Element, time: string) {
  const [h, m] = time.split(':').map((n) => parseInt(n, 10));
  group.querySelector('[data-hand-h]')?.setAttribute('transform', `rotate(${((h % 12) + m / 60) * 30})`);
  group.querySelector('[data-hand-m]')?.setAttribute('transform', `rotate(${m * 6})`);
}

/** Letters stacked in a jar, as many as have gone today (up to its limit). */
function jarFill(used: number, limit: number): string {
  const shown = Math.min(used, limit, 12);
  return Array.from({ length: shown }, (_, i) =>
    `<rect x="${-17 + (i % 2) * 6}" y="${-8 - i * 4}" width="28" height="9" rx="1.5" fill="#fffdf6" stroke="#cfc4ad" transform="rotate(${(i % 3) * 4 - 4} 0 ${-4 - i * 4})"/>`,
  ).join('');
}

export function mountOutreach(container: HTMLElement, team: Team): OutreachScene {
  container.insertAdjacentHTML('afterbegin', markup());
  const svg = container.querySelector('svg.at-scene') as SVGSVGElement;
  const el = (id: string) => svg.querySelector(`#at-${id}`) as SVGElement;

  const scene: OutreachScene = {
    svg,
    el,
    render(state) {
      (['prospect', 'post_discharge'] as const).forEach((track) => {
        state.tracks[track].forEach((step, i) => {
          const node = el(`cell-${track}-${i}`);
          if (!node) return;
          const [l1, l2] = twoLines(step.label, 17);
          set(node, '[data-cell-day]', `Day ${step.day}`);
          set(node, '[data-cell-l1]', l1);
          set(node, '[data-cell-l2]', l2);
          set(node, '[data-cell-count]', String(step.people));
          node.classList.toggle('empty', step.people === 0);
        });
      });
      el('checking-back').textContent = state.checking_back ? `↺ ${state.checking_back} checking back later` : '';

      state.drawers.forEach((d) => {
        const node = el(`drawer-${d.key}`);
        if (!node) return;
        const [l1, l2] = twoLines(d.label, 11);
        set(node, '[data-drawer-count]', String(d.people));
        set(node, '[data-drawer-l1]', l1);
        set(node, '[data-drawer-l2]', l2);
        node.classList.toggle('empty', d.people === 0);
      });

      CLOCK_X.forEach((_, i) => {
        const node = el(`clock-${i}`);
        const c = state.clocks[i];
        node.style.display = c ? '' : 'none';
        if (!c) return;
        setHands(node, c.time);
        set(node, '[data-clock-place]', c.place.length > 10 ? `${c.place.slice(0, 9)}…` : c.place);
        set(node, '[data-clock-time]', `${c.weekday} ${c.time}`);
        node.classList.toggle('daytime', c.daytime);
      });

      const counts: Record<string, number> = { doctors: 0, admissions: 0, later: 0, never: 0 };
      state.replies.forEach((r) => r.destinations.forEach((d) => { counts[d] = (counts[d] || 0) + 1; }));
      CUBBIES.forEach((c) => {
        set(el(`cubby-${c}`), '[data-cubby-count]', String(counts[c]));
        el(`cubby-${c}`).classList.toggle('empty', counts[c] === 0);
      });

      const limits = [['Written today', state.today.notes], ['First notes', state.today.first_notes], ['WhatsApp', state.today.whatsapp]] as const;
      limits.forEach(([label, { used, limit }], i) => {
        const jar = el(`jar-${i}`);
        const fill = jar.querySelector('[data-jar-fill]');
        if (fill) fill.innerHTML = jarFill(used, limit);
        set(jar, '[data-jar-label]', label);
        set(jar, '[data-jar-count]', `${used} of ${limit}`);
        jar.classList.toggle('full', used >= limit);
      });

      const mode = el('mode');
      set(mode, '[data-mode-title]', !state.enabled ? 'PAUSED' : state.mode === 'review' ? 'REVIEW MODE' : 'AUTOMATIC');
      set(mode, '[data-mode-sub]', !state.enabled
        ? 'nothing is written while paused'
        : state.mode === 'review' ? 'every note waits for a person to press Send' : 'sends by itself, within the limits');
      mode.classList.toggle('auto', state.mode === 'auto' && state.enabled);

      el('tray-count-text').textContent = String(state.waiting_for_review);
      el('tray-count').classList.toggle('empty', state.waiting_for_review === 0);
      el('tray-review').classList.toggle('lit', state.waiting_for_review > 0);
    },
    applyTeam(next) {
      const colour = colourOf(next, 'outreach');
      const node = el('bay-outreach');
      node.style.setProperty('--role', colour);
      node.style.setProperty('--role-dark', shade(colour, -0.35));
      const role = roleById('outreach');
      const named = next.display === 'both' && next.members.outreach.name;
      nameplate(svg, 'outreach', named ? next.members.outreach.name : role.title, named ? 'OUTREACH · AI' : 'AI HELPER');
    },
    setNight(night) { svg.classList.toggle('night', night); },
    tick(now) { setClock(svg, now); },
  };
  scene.applyTeam(team);
  scene.tick(new Date());
  return scene;
}
