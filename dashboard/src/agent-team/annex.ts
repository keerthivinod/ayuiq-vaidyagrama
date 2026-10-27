/**
 * "Your Team": the room behind the glass where real people decide. Both
 * pictures end here — the Back Office hands over its drafts, and Outreach
 * hands over the notes waiting for someone to press Send.
 */

import { G, lamp, desk } from './scene-art';
import { person } from './people';
import { shade } from './util';

export const HUMAN_COLOUR = '#55657c';

export type Trays = 'backoffice' | 'outreach';

function clock(): string {
  const ticks = Array.from({ length: 12 }, (_, i) => {
    const a = (i * Math.PI) / 6;
    return `<line x1="${(Math.sin(a) * 17).toFixed(1)}" y1="${(-Math.cos(a) * 17).toFixed(1)}" x2="${(Math.sin(a) * 20).toFixed(1)}" y2="${(-Math.cos(a) * 20).toFixed(1)}" stroke="#5a361e" stroke-width="${i % 3 === 0 ? 2.4 : 1.2}"/>`;
  }).join('');
  return `
    <g transform="translate(${G.ANNEX.cx + 62} 440)">
      <circle r="24" fill="#fffaf0" stroke="#5a361e" stroke-width="4"/>${ticks}
      <line id="at-clock-h" x1="0" y1="0" x2="0" y2="-11" stroke="#2a1a10" stroke-width="3.4" stroke-linecap="round"/>
      <line id="at-clock-m" x1="0" y1="0" x2="0" y2="-16" stroke="#2a1a10" stroke-width="2.2" stroke-linecap="round"/>
      <circle r="2.6" fill="#2a1a10"/>
    </g>`;
}

function trays(kind: Trays): string {
  if (kind === 'outreach') {
    return `
      <g id="at-trays" transform="translate(${G.ANNEX.cx - 70} ${G.DESK})">
        <g id="at-tray-review">
          <rect x="-34" y="-16" width="68" height="16" rx="2" class="tray amber"/>
          <text y="-5" text-anchor="middle" class="tray-label">WAITING FOR YOU</text>
        </g>
        <g id="at-tray-count" class="tray-count">
          <circle cx="30" cy="-30" r="13" fill="#da3633" stroke="#fff" stroke-width="2"/>
          <text id="at-tray-count-text" x="30" y="-25.5" text-anchor="middle" class="badge-num">0</text>
        </g>
      </g>`;
  }
  return `
    <g id="at-trays" transform="translate(${G.ANNEX.cx - 70} ${G.DESK})">
      <rect x="-32" y="-40" width="3" height="40" fill="#6b4a2a"/><rect x="29" y="-40" width="3" height="40" fill="#6b4a2a"/>
      <g id="at-tray-suggest"><rect x="-34" y="-40" width="68" height="12" rx="2" class="tray amber"/>
        <text y="-31" text-anchor="middle" class="tray-label">FOR APPROVAL</text></g>
      <g id="at-tray-escalate"><rect x="-34" y="-13" width="68" height="13" rx="2" class="tray red"/>
        <text y="-3.5" text-anchor="middle" class="tray-label">A PERSON NOW</text></g>
    </g>`;
}

export function annex(kind: Trays): string {
  const { cx } = G.ANNEX;
  return `
    <g class="bay bay-annex" id="at-bay-team" style="--role:${HUMAN_COLOUR};--role-dark:${shade(HUMAN_COLOUR, -0.35)}">
      <g class="wall-props">
        ${clock()}
        <g transform="translate(${cx - 72} 430)">
          <rect x="-42" y="-34" width="84" height="62" rx="3" class="frame"/>
          <rect x="-37" y="-29" width="74" height="52" fill="#f3f7f2"/>
          <text y="-12" text-anchor="middle" class="voice-title">Approvals</text>
          <text y="4" text-anchor="middle" class="voice-line small">nothing goes out</text>
          <text y="16" text-anchor="middle" class="voice-line small">without a yes</text>
        </g>
      </g>
      ${lamp(cx)}
      <g id="at-human" transform="translate(${cx} ${G.DESK})">${person('human', false)}</g>
      <g id="at-night-chair" transform="translate(${cx} ${G.DESK})">
        <rect x="-50" y="-142" width="100" height="142" rx="18" class="chair"/>
        <rect x="-50" y="-26" width="100" height="26" rx="6" fill="#000" opacity="0.12"/>
      </g>
      <g id="at-night-sign" transform="translate(${cx} 536)">
        <path d="M-34 -40 L-40 -16 M34 -40 L40 -16" stroke="#6b4a2a" stroke-width="1.5"/>
        <circle cy="-42" r="3" fill="#6b4a2a"/>
        <path d="M-34 -40 L0 -42 L34 -40" stroke="#6b4a2a" stroke-width="1.5" fill="none"/>
        <rect x="-70" y="-16" width="140" height="48" rx="5" fill="#fff7e6" stroke="#5a361e" stroke-width="2"/>
        <text y="4" text-anchor="middle" class="night-title">Back at 8 am</text>
        <text y="22" text-anchor="middle" class="night-sub">${kind === 'outreach' ? 'notes wait here safely' : 'replies wait here safely'}</text>
      </g>
      ${desk(cx, 200, 'team', true)}
      <g class="desk-items">
        ${trays(kind)}
        <g transform="translate(${cx + 64} ${G.DESK})">
          <rect x="-4" y="-14" width="8" height="14" fill="#555"/><rect x="-16" y="-4" width="32" height="4" rx="2" fill="#555"/>
          <rect x="-34" y="-56" width="68" height="44" rx="4" fill="#1d2733" stroke="#4a5563" stroke-width="2"/>
          <rect x="-28" y="-49" width="40" height="5" rx="2" fill="#3b4b5e"/>
          <rect x="-28" y="-39" width="52" height="5" rx="2" fill="#3b4b5e"/>
          <rect x="-28" y="-29" width="30" height="5" rx="2" fill="#3b4b5e"/>
          <g id="at-laptop-badge" opacity="0"><circle cx="28" cy="-56" r="10" fill="#da3633"/>
            <text x="28" y="-52" text-anchor="middle" class="badge-num">1</text></g>
        </g>
        <g transform="translate(1562 776)">
          <path d="M-12 0 L-15 -24 L15 -24 L12 0 Z" fill="#b5532f"/>
          <path d="M0 -24 Q-30 -60 -18 -92 Q-4 -60 0 -24 Z M0 -24 Q22 -70 8 -104 Q-6 -66 0 -24 Z M0 -24 Q34 -46 30 -74 Q12 -52 0 -24 Z" fill="#3f7d4c"/>
        </g>
      </g>
    </g>`;
}

/** Sets the wall clock in Your Team's room to the real time. */
export function setClock(root: ParentNode, date: Date): void {
  const h = date.getHours() % 12;
  const m = date.getMinutes();
  root.querySelector('#at-clock-h')?.setAttribute('transform', `rotate(${(h + m / 60) * 30})`);
  root.querySelector('#at-clock-m')?.setAttribute('transform', `rotate(${m * 6})`);
}
