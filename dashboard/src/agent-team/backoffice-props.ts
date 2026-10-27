/**
 * What sits on each Back Office helper's wall and desk. Every prop here is
 * something a story moves: the alarm the Front Desk raises, the
 * pigeonholes the Sorter files into, the binders the Librarian pulls, the
 * typewriter and the locked safety letter, the Manager's gauge and stamps.
 */

import { G } from './scene-art';

const D = G.DESK;

// Pigeonhole order on the Sorter's wall; the story maps intents onto these.
export const HOLES = ['enquiry', 'admission', 'treatment', 'rooms', 'travel',
  'price', 'payment', 'complaint', 'medical', 'emergency'] as const;
const HOLE_PAPER = ['#f6e3b4', '#d9ecd0', '#cfe3ef', '#efd5e6', '#d8d4f0',
  '#f3dcc6', '#e2efc9', '#f6cfc4', '#f2c6c6', '#f7b5ab'];

// One binder per Knowledge Base category.
const BINDERS: [string, string][] = [
  ['About', 'About'], ['Programmes', 'Stay'], ['Accommodation', 'Rooms'], ['Travel', 'Travel'],
  ['Treatment', 'Treatment'], ['Food', 'Food'], ['Admission', 'Admission'], ['Visa', 'Visa'],
  ['Family', 'Family'], ['Payment', 'Payment'],
];
const BINDER_COLOURS = ['#8b5e3c', '#3f6e8c', '#6b8e4e', '#a0522d', '#5c5470',
  '#8c7a3c', '#4e7a74', '#9a4b5e', '#5b6f9a', '#7d6b54'];

export function slug(text: string): string {
  return String(text).toLowerCase().replace(/[^a-z0-9]+/g, '-');
}

export interface Props { wall: string; desk: string }

function frame(x: number, y: number, w: number, h: number): string {
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="3" class="frame"/>
    <rect x="${x + 5}" y="${y + 5}" width="${w - 10}" height="${h - 10}" fill="#f8f0de"/>`;
}

function tulsiPlant(x: number): string {
  const leaves = [[-10, -58, -35], [-14, -48, -70], [-4, -45, -120], [2, -64, -95],
    [8, -54, -60], [13, -46, -20], [-6, -56, -150], [6, -40, -10], [-9, -38, -160]];
  return `
    <g transform="translate(${x} ${D})">
      <path d="M-15 -2 L-12 -26 L12 -26 L15 -2 Z" fill="#b5532f"/>
      <rect x="-16" y="-31" width="32" height="7" rx="2" fill="#c96a43"/>
      <path d="M0 -30 L-10 -58 M0 -30 L2 -68 M0 -30 L10 -56" stroke="#4d7a3a" stroke-width="2" fill="none"/>
      <g class="sway">
        ${leaves.map(([lx, ly, r]) => `<ellipse cx="${lx}" cy="${ly}" rx="6.5" ry="3.6" transform="rotate(${r} ${lx} ${ly})" fill="#5aa05f"/>`).join('')}
        <rect x="0" y="-76" width="4" height="10" rx="2" fill="#8a5a9a"/><rect x="-12" y="-66" width="3.5" height="8" rx="2" fill="#8a5a9a"/>
      </g>
    </g>`;
}

export function front(cx: number): Props {
  return {
    wall: `
      ${frame(cx - 108, 374, 56, 60)}
      <path d="M${cx - 80} 420 Q${cx - 94} 404 ${cx - 80} 388 Q${cx - 66} 404 ${cx - 80} 420 Z" fill="#4f9a5a"/>
      <path d="M${cx - 80} 420 L${cx - 80} 392" stroke="#2f6b3a" stroke-width="1.5"/>
      <g class="beacon" transform="translate(${cx + 80} 404)">
        <g class="beacon-rays"><path d="M0 -8 L-46 -34 L-46 -12 Z"/><path d="M0 -8 L46 -34 L46 -12 Z"/></g>
        <rect x="-16" y="4" width="32" height="8" rx="2" fill="#4a3a30"/>
        <path d="M-13 4 Q-13 -20 0 -20 Q13 -20 13 4 Z" class="beacon-dome"/>
        <path d="M-6 -2 Q-6 -12 0 -14" stroke="#fff" stroke-opacity="0.6" stroke-width="2.5" fill="none"/>
        <text y="30" text-anchor="middle" class="tiny-label red">EMERGENCY</text>
      </g>`,
    desk: `
      ${tulsiPlant(cx - 80)}
      <g class="bell" id="at-bell" transform="translate(${cx + 50} ${D})">
        <rect x="-11" y="-5" width="22" height="5" rx="1.5" fill="#6b4a2a"/>
        <path d="M-9 -5 Q-9 -20 0 -20 Q9 -20 9 -5 Z" fill="url(#at-g-brass)"/>
        <circle cy="-22" r="2.6" fill="#c39431"/>
        <path class="bell-ting" d="M-15 -24 l-7 -7 M15 -24 l7 -7 M0 -30 l0 -10" stroke="#c39431" stroke-width="2.4" stroke-linecap="round"/>
      </g>
      <g transform="translate(${cx + 84} ${D})">
        <path d="M-8 -2 L-9 -22 L9 -22 L8 -2 Z" fill="rgba(255,255,255,0.55)" stroke="#d8cdb8"/>
        <path d="M-8 -4 L-8.6 -16 L8.6 -16 L8 -4 Z" fill="#b8763a"/>
        <path class="steam" d="M-3 -26 q-4 -6 0 -12 q4 -6 0 -12"/>
        <path class="steam s2" d="M4 -26 q-4 -6 0 -12 q4 -6 0 -12"/>
      </g>`,
  };
}

export function sorter(cx: number): Props {
  const holes = HOLES.map((topic, i) => {
    const x = cx - 96 + (i % 5) * 39;
    const y = 375 + Math.floor(i / 5) * 39;
    return `
      <g class="hole" id="at-hole-${topic}">
        <rect x="${x}" y="${y}" width="36" height="36" rx="2" class="hole-back"/>
        <rect x="${x + 6}" y="${y + 14}" width="24" height="20" rx="1" fill="${HOLE_PAPER[i]}" class="hole-paper"/>
      </g>`;
  }).join('');
  return {
    wall: `<rect x="${cx - 102}" y="370" width="204" height="84" rx="4" class="wood-dark"/>${holes}`,
    desk: `
      <g transform="translate(${cx - 64} ${D})">
        <rect x="-12" y="-6" width="24" height="6" rx="2" fill="#5a361e"/>
        <line x1="0" y1="-6" x2="0" y2="-96" stroke="#5a361e" stroke-width="3"/>
        <circle cy="-97" r="3" fill="url(#at-g-brass)"/>
        <g id="at-flag" transform="translate(0 52)">
          <path id="at-flag-cloth" d="M-2 -94 L-54 -94 L-48 -82 L-54 -70 L-2 -70 Z" fill="#9aa0a6"/>
          <text id="at-flag-text" x="-27" y="-78" text-anchor="middle" class="flag-text"></text>
        </g>
      </g>
      <g class="rulebook" id="at-rulebook" transform="translate(${cx + 70} ${D})">
        <g class="rulebook-closed">
          <rect x="-24" y="-16" width="48" height="15" rx="2" fill="#8e2f2f"/>
          <rect x="19" y="-14" width="4" height="11" fill="#f3e6c8"/>
          <text x="-3" y="-5.5" text-anchor="middle" class="book-label">RULES</text>
        </g>
        <g class="rulebook-open">
          <path d="M0 -4 L-30 -10 L-30 -1 L0 2 Z" fill="#fbf4e2" stroke="#8e2f2f" stroke-width="1.5"/>
          <path d="M0 -4 L30 -10 L30 -1 L0 2 Z" fill="#fbf4e2" stroke="#8e2f2f" stroke-width="1.5"/>
          <path d="M-25 -6 L-6 -3 M-25 -3 L-6 0 M6 -3 L25 -6 M6 0 L25 -3" stroke="#b9a98a" stroke-width="1"/>
        </g>
      </g>`,
  };
}

export function librarian(cx: number): Props {
  const binders = BINDERS.map(([category, text], i) => {
    const x = cx - 96 + i * 19.4;
    return `
      <g class="binder" id="at-binder-${slug(category)}">
        <rect x="${x.toFixed(1)}" y="377" width="17" height="73" rx="2" fill="${BINDER_COLOURS[i]}"/>
        <circle cx="${(x + 8.5).toFixed(1)}" cy="442" r="2.6" fill="#f6ecd8" opacity="0.7"/>
        <text transform="translate(${(x + 12.5).toFixed(1)} 412) rotate(-90)" text-anchor="middle" class="spine">${text}</text>
      </g>`;
  }).join('');
  return {
    wall: `
      <rect x="${cx - 104}" y="366" width="208" height="92" rx="4" class="wood-dark"/>
      <rect x="${cx - 99}" y="372" width="198" height="80" fill="#3b2617"/>
      ${binders}
      <rect x="${cx - 104}" y="450" width="208" height="8" class="wood"/>`,
    desk: `
      <g transform="translate(${cx - 74} ${D})">
        <ellipse cy="-3" rx="13" ry="4" fill="#3d5a3a"/>
        <rect x="-2" y="-30" width="4" height="27" fill="#b08a2e"/>
        <path d="M-18 -30 Q0 -46 18 -30 Z" fill="#2f7d4a"/>
        <ellipse cy="-30" rx="18" ry="3" fill="#ffe9a8" opacity="0.8"/>
      </g>
      <g transform="translate(${cx + 66} ${D})">
        <rect x="-12" y="-27" width="24" height="12" rx="1" fill="#fffdf6" stroke="#d8cdb8"/>
        <rect x="-8" y="-24" width="24" height="12" rx="1" fill="#fffdf6" stroke="#d8cdb8"/>
        <rect x="-22" y="-18" width="44" height="18" rx="2" fill="#c9a26b" stroke="#9a7a45"/>
      </g>`,
  };
}

export function writer(cx: number): Props {
  const keys: string[] = [];
  for (let row = 0; row < 2; row += 1) {
    for (let k = 0; k < 7; k += 1) keys.push(`<circle class="key" cx="${-24 + k * 8 + row * 4}" cy="${-17 + row * 8}" r="2.6"/>`);
  }
  const lines = [-86, -78, -70, -62, -54, -46].map((y, i) =>
    `<line class="paper-line" x1="-12" y1="${y}" x2="${[12, 9, 12, 6, 11, 8][i]}" y2="${y}"/>`).join('');
  return {
    wall: `
      ${frame(cx - 106, 372, 70, 78)}
      <text x="${cx - 71}" y="394" text-anchor="middle" class="voice-title">Our voice</text>
      <text x="${cx - 71}" y="411" text-anchor="middle" class="voice-line">warm</text>
      <text x="${cx - 71}" y="425" text-anchor="middle" class="voice-line">clear</text>
      <text x="${cx - 71}" y="439" text-anchor="middle" class="voice-line">honest</text>
      <g transform="translate(${cx + 72} 410)">
        <rect x="-30" y="-38" width="60" height="76" rx="4" fill="#6e1a15"/>
        <g id="at-safety-letter" opacity="0">
          <rect x="-19" y="-13" width="38" height="26" rx="2" fill="#d9463b" stroke="#fff" stroke-width="1.5"/>
          <path d="M-19 -13 L0 2 L19 -13" stroke="#fff" stroke-width="1.5" fill="none"/>
        </g>
        <g id="at-safety-door">
          <rect x="-30" y="-38" width="60" height="76" rx="4" fill="#c0392b" stroke="#7d1f18" stroke-width="2"/>
          <text y="-12" text-anchor="middle" class="safety-label">SAFETY</text>
          <text y="3" text-anchor="middle" class="safety-label">LETTER</text>
          <text y="20" text-anchor="middle" class="safety-small">pre-approved</text>
          <rect x="-5" y="26" width="10" height="8" rx="1.5" fill="#e0b64f"/>
          <path d="M-3 26 v-3 a3 3 0 0 1 6 0 v3" stroke="#e0b64f" stroke-width="1.8" fill="none"/>
        </g>
      </g>`,
    desk: `
      <g transform="translate(${cx - 78} ${D})">
        <rect x="-13" y="-28" width="26" height="26" rx="8" fill="#e7a92e"/>
        <rect x="-8" y="-24" width="5" height="16" rx="2.5" fill="#fff" opacity="0.35"/>
        <rect x="-14" y="-34" width="28" height="7" rx="2" fill="#8a5a2b"/>
        <path d="M5 -44 L12 -27" stroke="#8a5a2b" stroke-width="3" stroke-linecap="round"/>
        <circle cx="4" cy="-46" r="4" fill="#8a5a2b"/>
      </g>
      <g id="at-typewriter" transform="translate(${cx + 62} ${D})">
        <rect id="at-paper" x="-17" y="-42" width="34" height="14" fill="#fffdf6" stroke="#d8cdb8"/>
        <g>${lines}</g>
        <rect x="-31" y="-31" width="62" height="8" rx="4" fill="#1e2723"/>
        <path d="M-35 -2 L-29 -24 L29 -24 L35 -2 Z" fill="#2f3b35"/>
        ${keys.join('')}
        <text class="typewriter-off tiny-label red" y="-46" text-anchor="middle">not used</text>
      </g>`,
  };
}

function gaugePoint(gx: number, gy: number, r: number, value: number): string {
  const a = Math.PI + (Math.PI * value) / 100;
  return `${(gx + r * Math.cos(a)).toFixed(1)} ${(gy + r * Math.sin(a)).toFixed(1)}`;
}

export const GAUGE_Y = 452;

export function manager(cx: number): Props {
  const gx = cx - 40;
  const gy = GAUGE_Y;
  const arc = (from: number, to: number, cls: string) =>
    `<path d="M${gaugePoint(gx, gy, 60, from)} A60 60 0 0 1 ${gaugePoint(gx, gy, 60, to)}" class="${cls}" stroke-width="14" fill="none"/>`;
  const ticks = [0, 25, 50, 75, 100].map((v) =>
    `<path d="M${gaugePoint(gx, gy, 44, v)} L${gaugePoint(gx, gy, 50, v)}" stroke="#5a361e" stroke-width="2"/>`).join('');
  return {
    wall: `
      <path d="M${gx - 80} ${gy} A80 80 0 0 1 ${gx + 80} ${gy} Z" fill="#fffaf0" stroke="#5a361e" stroke-width="4"/>
      ${arc(0, 59.5, 'zone-red')}${arc(59.5, 91.5, 'zone-amber')}${arc(91.5, 100, 'zone-green')}
      ${ticks}
      <g id="at-needle" transform="translate(${gx} ${gy}) rotate(0)">
        <polygon points="0,-4.5 -56,0 0,4.5" fill="#2a1a10"/>
        <circle r="7.5" fill="url(#at-g-brass)" stroke="#8a6a2a" stroke-width="1.5"/>
      </g>
      <text x="${cx + 74}" y="388" text-anchor="middle" class="tiny-label strong">HOW SURE?</text>
      <text id="at-score" x="${cx + 74}" y="430" text-anchor="middle" class="score-num">–</text>
      <text x="${cx + 74}" y="448" text-anchor="middle" class="tiny-label">out of 100</text>`,
    desk: `
      <g transform="translate(${cx - 100} ${D})">
        <ellipse cy="-3" rx="15" ry="4" fill="url(#at-g-brass)"/>
        <rect x="-2.5" y="-38" width="5" height="35" fill="url(#at-g-brass)"/>
        <path d="M-13 -38 Q0 -28 13 -38 Z" fill="url(#at-g-brass)"/>
        <path class="flame" d="M0 -58 Q7 -47 0 -40 Q-7 -47 0 -58 Z" fill="#ffb43b"/>
        <circle cx="0" cy="-48" r="13" fill="url(#at-g-glow)" class="flame-glow"/>
      </g>
      <g transform="translate(${cx + 86} ${D})">
        <rect x="-32" y="-7" width="64" height="7" rx="2" fill="#5a361e"/>
        ${([['auto', -20, '#2e8b57'], ['suggest', 0, '#d29922'], ['escalate', 20, '#c0392b']] as const).map(([id, x, c]) => `
          <g id="at-stamp-${id}" transform="translate(${x} -7)">
            <rect x="-7" y="-8" width="14" height="8" rx="1" fill="#3a2a20"/>
            <rect x="-1.8" y="-24" width="3.6" height="16" fill="#6b4a2a"/>
            <circle cy="-27" r="6.5" fill="${c}"/>
          </g>`).join('')}
      </g>`,
  };
}
