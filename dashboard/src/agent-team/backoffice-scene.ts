/**
 * The Back Office: five helpers who handle every incoming message, left
 * to right in the order the agent really runs, and Your Team behind glass.
 */

import { G, defs, sky, landscape, ground, interior, shell, roofs, lamp, desk, postBox } from './scene-art';
import { front, sorter, librarian, writer, manager, type Props } from './backoffice-props';
import { annex, setClock } from './annex';
import { person } from './people';
import { type RoleId, type Team, colourOf, roleById } from './team';
import { shade } from './util';

export type DeskRole = Exclude<RoleId, 'outreach'>;

export interface Bay { id: DeskRole; x0: number; x1: number; cx: number; deskW: number; draw: (cx: number) => Props }

export const BAYS: readonly Bay[] = [
  { id: 'front',     x0: 48,   x1: 300,  cx: 174,  deskW: 200, draw: front },
  { id: 'sorter',    x0: 300,  x1: 540,  cx: 420,  deskW: 196, draw: sorter },
  { id: 'librarian', x0: 540,  x1: 780,  cx: 660,  deskW: 196, draw: librarian },
  { id: 'writer',    x0: 780,  x1: 1020, cx: 900,  deskW: 196, draw: writer },
  { id: 'manager',   x0: 1020, x1: 1328, cx: 1174, deskW: 236, draw: manager },
];

function bay(b: Bay): string {
  const drawn = b.draw(b.cx);
  const scale = b.id === 'manager' ? ' scale(1.06)' : '';
  return `
    <g class="bay" id="at-bay-${b.id}">
      <g class="wall-props">${drawn.wall}</g>
      ${lamp(b.cx)}
      <g transform="translate(${b.cx} ${G.DESK})${scale}">${person(b.id, true)}</g>
      ${desk(b.cx, b.deskW, b.id)}
      <g class="desk-items">${drawn.desk}</g>
      <rect class="dim" x="${b.x0}" y="${G.CEIL}" width="${b.x1 - b.x0}" height="${G.FLOOR - G.CEIL}"/>
    </g>`;
}

function wire(): string {
  return `
    <g class="wire">
      <line x1="62" y1="${G.CEIL + 12}" x2="62" y2="${G.WIRE}" class="cord"/>
      <line x1="1300" y1="${G.CEIL + 12}" x2="1300" y2="${G.WIRE}" class="cord"/>
      <line x1="62" y1="${G.WIRE}" x2="1300" y2="${G.WIRE}" class="wire-line"/>
      <circle cx="62" cy="${G.WIRE}" r="7" fill="url(#at-g-brass)" stroke="#8a6a2a"/>
      <circle cx="1300" cy="${G.WIRE}" r="7" fill="url(#at-g-brass)" stroke="#8a6a2a"/>
    </g>
    <g id="at-carrier" transform="translate(${BAYS[0].cx} ${G.WIRE})">
      <circle r="7" fill="url(#at-g-brass)" stroke="#6b4a2a" stroke-width="1.5"/>
      <rect x="-9" y="5" width="18" height="15" rx="2" class="wood"/>
      <path d="M-5 20 L-5 30 M5 20 L5 30" stroke="#6b4a2a" stroke-width="2.5"/>
    </g>`;
}

/** The case file that travels desk to desk, collecting each helper's work. */
function caseFile(): string {
  return `
    <g id="at-file" class="file" transform="translate(-200 -200)" opacity="0">
      <rect x="-32" y="-7" width="24" height="9" rx="2" class="file-tab"/>
      <g id="at-file-tabs"></g>
      <rect x="-32" y="0" width="64" height="46" rx="3" class="file-body"/>
      <rect x="-24" y="9" width="32" height="6" rx="1.5" fill="#fff7e6"/>
      <rect x="-24" y="19" width="20" height="3" rx="1" fill="#b8914c" opacity="0.6"/>
      <g id="at-file-reply" opacity="0">
        <rect x="22" y="4" width="22" height="34" rx="1" fill="#fffdf6" stroke="#cfc4ad"/>
        <path d="M26 11 H40 M26 17 H38 M26 23 H40 M26 29 H35" stroke="#b9a98a" stroke-width="1.5"/>
      </g>
      <g id="at-file-cards" opacity="0">
        <rect x="-28" y="36" width="28" height="16" rx="1" fill="#fffdf6" stroke="#cfc4ad"/>
        <circle cx="-2" cy="50" r="9" fill="#4757b0" stroke="#fff" stroke-width="1.5"/>
        <text id="at-file-cards-count" x="-2" y="53.5" text-anchor="middle" class="badge-num small">0</text>
      </g>
      <g id="at-file-flag" opacity="0">
        <line x1="31" y1="4" x2="31" y2="-24" stroke="#5a361e" stroke-width="2"/>
        <path id="at-file-flag-cloth" d="M31 -24 L50 -18 L31 -12 Z" fill="#9aa0a6"/>
      </g>
      <g id="at-file-lang" opacity="0" transform="translate(-8 28)">
        <rect x="-17" y="-8" width="34" height="14" rx="3" fill="#fff" stroke="#4757b0" stroke-width="1.5"/>
        <text id="at-file-lang-text" y="2.6" text-anchor="middle" class="lang-text"></text>
      </g>
      <g id="at-file-stamp" opacity="0" transform="rotate(-12)">
        <rect id="at-file-stamp-box" x="-27" y="12" width="54" height="22" rx="2" fill="none" stroke-width="2.6"/>
        <text id="at-file-stamp-text" y="27" text-anchor="middle" class="file-stamp-text"></text>
      </g>
    </g>`;
}

function envelope(): string {
  return `
    <g id="at-envelope" transform="translate(-200 -200)" opacity="0">
      <g id="at-env-email">
        <rect x="-34" y="-22" width="68" height="44" rx="3" fill="#fffdf6" stroke="#c9c2b5" stroke-width="2"/>
        <path d="M-34 -22 L0 4 L34 -22" stroke="#c9c2b5" stroke-width="2" fill="none"/>
        <circle cx="22" cy="-12" r="6" fill="#d9463b" opacity="0.85"/>
      </g>
      <g id="at-env-chat">
        <path d="M-34 -24 H34 Q42 -24 42 -16 V12 Q42 20 34 20 H-14 L-28 32 L-24 20 H-34 Q-42 20 -42 12 V-16 Q-42 -24 -34 -24 Z" fill="#25d366" stroke="#1da851" stroke-width="2"/>
        <circle cx="-14" cy="-2" r="4" fill="#fff"/><circle cx="0" cy="-2" r="4" fill="#fff"/><circle cx="14" cy="-2" r="4" fill="#fff"/>
      </g>
    </g>`;
}

function markup(): string {
  return `
    <svg class="at-scene" viewBox="0 0 ${G.W} ${G.H}" role="img"
         aria-label="An illustrated office where five AI helpers pass a patient's message from desk to desk, then hand it to the hospital's own team.">
      ${defs()}${sky()}${landscape()}
      ${ground({ postBox: postBox(40, 'INBOX'), marigolds: [330, 560, 1004], catX: 1236 })}
      ${interior([300, 540, 780, 1020])}
      ${BAYS.map(bay).join('')}
      ${annex('backoffice')}
      ${shell()}
      ${wire()}
      <rect class="alarm-wash" x="${G.HALL.x0}" y="${G.CEIL}" width="${G.HALL.x1 - G.HALL.x0}" height="${G.FLOOR - G.CEIL}"/>
      <g id="at-fly-layer"></g>
      ${caseFile()}
      ${envelope()}
      ${roofs({ title: 'THE BACK OFFICE', sub: 'AI helpers at work · they prepare, you decide' })}
    </svg>`;
}

/** Writes a name onto a brass nameplate, shrinking a long one to fit. */
export function nameplate(root: ParentNode, id: string, name: string, title: string): void {
  const nameEl = root.querySelector(`[data-np-name="${id}"]`);
  const titleEl = root.querySelector(`[data-np-title="${id}"]`);
  if (!nameEl || !titleEl) return;
  nameEl.textContent = name;
  const size = name.length > 12 ? Math.max(11, (21 * 12) / name.length) : 21;
  nameEl.setAttribute('font-size', size.toFixed(1));
  titleEl.textContent = title;
}

export interface BackOfficeScene {
  svg: SVGSVGElement;
  el: (id: string) => SVGElement;
  bay: (id: DeskRole) => Bay;
  bayEl: (id: DeskRole | 'team') => SVGElement;
  applyTeam: (team: Team) => void;
  setNight: (night: boolean) => void;
  tick: (now: Date) => void;
}

export function mountBackOffice(container: HTMLElement, team: Team): BackOfficeScene {
  container.insertAdjacentHTML('afterbegin', markup());
  const svg = container.querySelector('svg.at-scene') as SVGSVGElement;
  const el = (id: string) => svg.querySelector(`#at-${id}`) as SVGElement;

  const scene: BackOfficeScene = {
    svg,
    el,
    bay: (id) => BAYS.find((b) => b.id === id) || BAYS[0],
    bayEl: (id) => el(`bay-${id}`),
    applyTeam(next) {
      BAYS.forEach((b) => {
        const colour = colourOf(next, b.id);
        const node = el(`bay-${b.id}`);
        node.style.setProperty('--role', colour);
        node.style.setProperty('--role-dark', shade(colour, -0.35));
        const role = roleById(b.id);
        const named = next.display === 'both' && next.members[b.id].name;
        nameplate(svg, b.id, named ? next.members[b.id].name : role.title, named ? `${role.title.toUpperCase()} · AI` : 'AI HELPER');
      });
    },
    setNight(night) { svg.classList.toggle('night', night); },
    tick(now) { setClock(svg, now); },
  };
  scene.applyTeam(team);
  scene.tick(new Date());
  return scene;
}
