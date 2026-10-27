/**
 * The people in the picture, drawn as inline SVG.
 *
 * Every figure sits at a desk with the origin at the centre of the desk
 * top: y = 0 is the desk surface and the person rises above it. Clothing
 * reads its colour from the CSS custom properties --role and --role-dark,
 * so renaming or recolouring a helper never redraws the scene.
 */

import { shade } from './util';

export type PersonKind = 'front' | 'sorter' | 'librarian' | 'writer' | 'manager' | 'outreach' | 'human';

const HAIR = '#1d1410';
const INK = '#2a1a10';

const SKIN: Record<PersonKind, string> = {
  front: '#c98b5e', sorter: '#a86d47', librarian: '#d9a27b', writer: '#b97a50',
  manager: '#93603f', outreach: '#ad7550', human: '#c49069',
};

interface Hairstyle { back?: string; front: string; face?: string; neck?: string; mouth?: string; body?: string }

const STYLES: Record<PersonKind, Hairstyle> = {
  front: {
    back: `<ellipse cx="0" cy="-160" rx="38" ry="40" fill="${HAIR}"/>`,
    front: `
      <path d="M-34 -164 Q-37 -201 0 -200 Q37 -201 34 -164 Q30 -186 4 -190 L0 -183 L-4 -190 Q-30 -186 -34 -164 Z" fill="${HAIR}"/>
      <g fill="${HAIR}" stroke="#3a2a20" stroke-width="1.2">
        <ellipse cx="31" cy="-136" rx="9" ry="11"/><ellipse cx="34" cy="-118" rx="9" ry="11"/>
        <ellipse cx="37" cy="-100" rx="8.5" ry="10.5"/><ellipse cx="39" cy="-83" rx="7.5" ry="9.5"/>
      </g>
      <rect x="34" y="-75" width="10" height="5" rx="2" fill="#d6463a"/>
      <g fill="#fffaf0" stroke="#e3d5b5" stroke-width="1">
        <circle cx="-31" cy="-187" r="4.2"/><circle cx="-36" cy="-179" r="4.2"/>
        <circle cx="-38" cy="-170" r="4.2"/><circle cx="-37" cy="-161" r="4.2"/>
      </g>
      <circle cx="-32" cy="-151" r="3.6" fill="#e0b64f"/><circle cx="32" cy="-151" r="3.6" fill="#e0b64f"/>`,
  },
  sorter: {
    front: `
      <path d="M-34 -162 Q-37 -203 0 -201 Q35 -201 34 -167 Q25 -187 0 -187 Q-23 -189 -34 -162 Z" fill="${HAIR}"/>
      <line x1="31" y1="-183" x2="45" y2="-150" stroke="#e5b93c" stroke-width="4.5"/>
      <line x1="45" y1="-150" x2="47" y2="-145" stroke="#5a3b1e" stroke-width="3"/>`,
    face: `
      <g fill="rgba(255,255,255,0.18)" stroke="#2b2b2b" stroke-width="2.4">
        <circle cx="-12" cy="-164" r="9.5"/><circle cx="12" cy="-164" r="9.5"/>
      </g>
      <line x1="-2.5" y1="-165" x2="2.5" y2="-165" stroke="#2b2b2b" stroke-width="2.4"/>`,
  },
  librarian: {
    back: `<ellipse cx="0" cy="-170" rx="36" ry="34" fill="${HAIR}"/>
      <circle cx="0" cy="-205" r="15" fill="${HAIR}"/>
      <line x1="-15" y1="-222" x2="10" y2="-198" stroke="#e5b93c" stroke-width="3.5" stroke-linecap="round"/>
      <line x1="15" y1="-222" x2="-10" y2="-198" stroke="#e5b93c" stroke-width="3.5" stroke-linecap="round"/>
      <circle cx="-15" cy="-222" r="2.6" fill="#e58a9a"/><circle cx="15" cy="-222" r="2.6" fill="#e58a9a"/>`,
    front: `<path d="M-34 -160 Q-38 -200 0 -199 Q38 -200 34 -160 Q28 -185 0 -187 Q-28 -185 -34 -160 Z" fill="${HAIR}"/>`,
    face: `
      <g fill="rgba(255,255,255,0.15)" stroke="#6b4a2a" stroke-width="2">
        <rect x="-21" y="-170" width="16" height="11" rx="4"/><rect x="5" y="-170" width="16" height="11" rx="4"/>
      </g>
      <line x1="-5" y1="-166" x2="5" y2="-166" stroke="#6b4a2a" stroke-width="2"/>
      <path d="M-21 -163 Q-30 -140 -16 -124 M21 -163 Q30 -140 16 -124" stroke="#c9a23c" stroke-width="1.2" fill="none"/>`,
  },
  writer: {
    back: `<circle cx="0" cy="-166" r="38" fill="${HAIR}"/>`,
    front: [
      [-30, -182], [-20, -195], [-6, -201], [8, -200], [21, -194], [31, -181],
      [-36, -166], [36, -167], [-13, -192], [14, -191],
    ].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="11" fill="${HAIR}"/>`).join(''),
    neck: `
      <path d="M-23 -128 Q0 -116 23 -128 L25 -117 Q0 -104 -25 -117 Z" fill="#e2b33c"/>
      <path d="M10 -114 L24 -112 L22 -72 L12 -74 Z" fill="#e2b33c"/>
      <path d="M12 -80 L22 -78" stroke="#b8891f" stroke-width="2"/>`,
  },
  manager: {
    front: `
      <path d="M-34 -160 Q-38 -203 -2 -202 Q36 -201 34 -164 Q30 -190 6 -189 Q-20 -193 -34 -160 Z" fill="${HAIR}"/>
      <path d="M-34 -160 Q-36 -172 -31 -179 L-28 -163 Z M34 -164 Q35 -174 31 -180 L28 -165 Z" fill="#bdb5ad"/>`,
    mouth: `<path d="M-13 -151 Q-6 -157 0 -153 Q6 -157 13 -151 Q6 -147 0 -149 Q-6 -147 -13 -151 Z" fill="${HAIR}"/>`,
    body: `
      <path d="M-52 -106 L-24 -122 L52 -42 L52 -12 Z" fill="#efe2c4"/>
      <path d="M-52 -106 L52 -12" stroke="#c9a23c" stroke-width="4"/>`,
  },
  outreach: {
    // Wavy hair, a short beard, and a postman's satchel strap: this helper
    // carries notes out to people.
    front: `
      <path d="M-35 -158 Q-40 -196 -12 -202 Q6 -210 22 -200 Q40 -190 35 -160 Q30 -178 18 -184 Q8 -176 -4 -186 Q-16 -178 -28 -184 Q-33 -172 -35 -158 Z" fill="${HAIR}"/>`,
    mouth: `<path d="M-26 -160 Q-30 -132 0 -126 Q30 -132 26 -160 Q22 -146 12 -144 Q0 -140 -12 -144 Q-22 -146 -26 -160 Z" fill="${HAIR}"/>
      <path d="M-7 -145 Q0 -141 7 -145" stroke="#c98b6a" stroke-width="2.2" fill="none" stroke-linecap="round"/>`,
    body: `
      <path d="M-46 -112 L-34 -120 L50 -20 L44 -10 Z" fill="#6b4a2a"/>
      <rect x="22" y="-40" width="34" height="26" rx="4" fill="#8a5a2b" stroke="#5a3b1e" stroke-width="2" transform="rotate(-14 39 -27)"/>
      <circle cx="-38" cy="-112" r="4" fill="#e0b64f"/>`,
  },
  human: {
    back: `<ellipse cx="0" cy="-162" rx="37" ry="38" fill="${HAIR}"/>
      <ellipse cx="38" cy="-150" rx="10" ry="24" transform="rotate(-18 38 -150)" fill="${HAIR}"/>`,
    front: `<path d="M-34 -164 Q-37 -201 0 -200 Q37 -201 34 -164 Q26 -190 -6 -190 Q-30 -186 -34 -164 Z" fill="${HAIR}"/>`,
    body: `
      <path d="M-12 -122 L0 -88 L12 -122" stroke="#2f6fde" stroke-width="3" fill="none"/>
      <rect x="-11" y="-90" width="22" height="28" rx="3" fill="#fff" stroke="#2f6fde" stroke-width="2"/>
      <rect x="-6" y="-84" width="12" height="10" rx="2" fill="#9fb8e8"/>
      <line x1="-6" y1="-69" x2="6" y2="-69" stroke="#9fb8e8" stroke-width="2"/>`,
  },
};

function arm(side: 'l' | 'r', skin: string): string {
  const sx = side === 'l' ? -44 : 44;
  const angle = side === 'l' ? -12 : 12;
  return `
    <g transform="translate(${sx} -106) rotate(${angle})">
      <g class="arm arm-${side}">
        <path d="M0 0 L0 84" stroke="var(--role-dark)" stroke-width="25" stroke-linecap="round"/>
        <path d="M0 0 L0 84" stroke="var(--role)" stroke-width="20" stroke-linecap="round"/>
        <circle cx="0" cy="96" r="10" fill="${skin}"/>
      </g>
    </g>`;
}

/**
 * One seated figure. `badge` marks the AI helpers; the person from the
 * hospital's own team is drawn without it, on purpose.
 */
export function person(kind: PersonKind, badge: boolean): string {
  const skin = SKIN[kind];
  const style = STYLES[kind];
  return `
    <g class="person person-${kind}">
      <rect x="-50" y="-142" width="100" height="142" rx="18" class="chair"/>
      ${style.back || ''}
      <path d="M-52 0 L-52 -88 Q-52 -120 -24 -122 L24 -122 Q52 -120 52 -88 L52 0 Z" fill="var(--role)"/>
      <path d="M-15 -122 Q0 -104 15 -122" stroke="var(--role-dark)" stroke-width="3" fill="none"/>
      ${style.body || ''}
      <rect x="-10" y="-138" width="20" height="20" fill="${skin}"/>
      <rect x="-10" y="-126" width="20" height="5" fill="rgba(0,0,0,0.12)"/>
      ${style.neck || ''}
      <g class="head">
        <circle cx="-32" cy="-162" r="7" fill="${skin}"/>
        <circle cx="32" cy="-162" r="7" fill="${skin}"/>
        <circle cx="0" cy="-164" r="33" fill="${skin}"/>
        <g class="eyes">
          <ellipse cx="-11" cy="-164" rx="3.4" ry="4.4" fill="${INK}"/>
          <ellipse cx="11" cy="-164" rx="3.4" ry="4.4" fill="${INK}"/>
        </g>
        <path d="M-18 -175 Q-11 -179 -5 -175 M5 -175 Q11 -179 18 -175" stroke="${INK}" stroke-width="2.4" fill="none" stroke-linecap="round"/>
        <path d="M0 -161 Q3 -155 0 -152" stroke="rgba(0,0,0,0.25)" stroke-width="2" fill="none" stroke-linecap="round"/>
        <circle cx="-19" cy="-151" r="6" fill="#e08a7a" opacity="0.3"/>
        <circle cx="19" cy="-151" r="6" fill="#e08a7a" opacity="0.3"/>
        <path class="mouth-smile" d="M-9 -144 Q0 -137 9 -144" stroke="#7a3b2a" stroke-width="2.6" fill="none" stroke-linecap="round"/>
        <ellipse class="mouth-o" cx="0" cy="-142" rx="4.5" ry="5.5" fill="#7a3b2a"/>
        ${style.mouth || ''}
        ${style.front}
        ${style.face || ''}
      </g>
      ${badge ? `
        <g transform="translate(-27 -95)">
          <circle r="11" fill="#fffdf6" stroke="var(--role)" stroke-width="2.5"/>
          <text y="3.6" text-anchor="middle" class="ai-badge" fill="var(--role-dark)">AI</text>
        </g>` : ''}
      ${arm('l', skin)}
      ${arm('r', skin)}
    </g>`;
}

/** A head-and-shoulders portrait for cards and the settings section. */
export function avatar(kind: PersonKind, colour: string): string {
  return `
    <svg class="at-avatar" viewBox="-58 -226 116 116" aria-hidden="true"
         style="--role:${colour};--role-dark:${shade(colour, -0.35)}">
      <circle cx="0" cy="-168" r="58" fill="${shade(colour, 0.82)}"/>
      ${person(kind, kind !== 'human')}
    </svg>`;
}
