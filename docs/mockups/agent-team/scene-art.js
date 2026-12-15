/**
 * The setting: sky, hills, palms, the building's shell and its roofs.
 *
 * Nothing here moves with the story — it is the stage the helpers work on.
 * Colours are CSS custom properties so the same drawing serves day and
 * night (see styles.css, `.scene.night`).
 *
 * Coordinates are in a 1600 × 900 viewBox. The main hall runs from x 40 to
 * 1328 under a terracotta roof; "Your Team" is a separate room from x 1344
 * to 1584 behind a glass wall, under its own lower roof.
 */
(function (VG) {
  'use strict';

  const G = {
    W: 1600, H: 900,
    CEIL: 300, FLOOR: 792, DESK: 650, WIRE: 352,
    HALL: { x0: 40, x1: 1328 },
    ANNEX: { x0: 1344, x1: 1584, cx: 1464, ceil: 386 },
  };

  // A tiny deterministic random, so the stars land in the same place on
  // every load and in every screenshot.
  function seeded(seed) {
    let s = seed;
    return () => {
      s = (s * 16807) % 2147483647;
      return (s - 1) / 2147483646;
    };
  }

  function defs() {
    return `
      <defs>
        <linearGradient id="g-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" class="sky-top"/><stop offset="1" class="sky-bottom"/>
        </linearGradient>
        <linearGradient id="g-roof-shade" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#000" stop-opacity="0"/>
          <stop offset="1" stop-color="#000" stop-opacity="0.22"/>
        </linearGradient>
        <linearGradient id="g-brass" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#f4d98a"/><stop offset="0.55" stop-color="#e0b64f"/>
          <stop offset="1" stop-color="#c39431"/>
        </linearGradient>
        <linearGradient id="g-cone" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#ffe9a8" stop-opacity="0.75"/>
          <stop offset="1" stop-color="#ffe9a8" stop-opacity="0"/>
        </linearGradient>
        <linearGradient id="g-glass" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#cfeaf2" stop-opacity="0.55"/>
          <stop offset="1" stop-color="#9fcfe0" stop-opacity="0.25"/>
        </linearGradient>
        <radialGradient id="g-glow">
          <stop offset="0" stop-color="#fff3c4" stop-opacity="0.9"/>
          <stop offset="1" stop-color="#fff3c4" stop-opacity="0"/>
        </radialGradient>
        <pattern id="p-tiles" width="36" height="18" patternUnits="userSpaceOnUse">
          <rect width="36" height="18" class="roof-fill"/>
          <path d="M0 18 Q9 5 18 18 Q27 5 36 18" class="roof-line" fill="none" stroke-width="2"/>
          <path d="M9 11 L9 16 M27 11 L27 16" class="roof-line" stroke-width="1" opacity="0.6"/>
        </pattern>
        <pattern id="p-blocks" width="56" height="28" patternUnits="userSpaceOnUse">
          <rect width="56" height="28" class="mud-fill"/>
          <path d="M0 0 H56 M0 14 H56 M14 0 V14 M42 14 V28" class="mud-line" stroke-width="1.5"/>
        </pattern>
        <pattern id="p-plaster" width="120" height="60" patternUnits="userSpaceOnUse">
          <path d="M0 30 H120 M60 0 V30 M30 30 V60 M90 30 V60" stroke="#000" stroke-opacity="0.035" stroke-width="2"/>
        </pattern>
        <pattern id="p-stone" width="80" height="22" patternUnits="userSpaceOnUse">
          <rect width="80" height="22" class="stone-fill"/>
          <path d="M0 0 H80 M40 0 V22" stroke="#000" stroke-opacity="0.18" stroke-width="1.5"/>
        </pattern>
        <filter id="f-glow" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="4" result="b"/>
          <feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
        </filter>
        <filter id="f-shadow" x="-20%" y="-20%" width="140%" height="160%">
          <feDropShadow dx="0" dy="3" stdDeviation="3" flood-color="#000" flood-opacity="0.25"/>
        </filter>
      </defs>`;
  }

  function sky() {
    const rand = seeded(7);
    const stars = Array.from({ length: 46 }, () => {
      const x = Math.round(rand() * 1600);
      const y = Math.round(8 + rand() * 150);
      const r = (0.8 + rand() * 1.6).toFixed(1);
      const delay = (rand() * 4).toFixed(2);
      return `<circle cx="${x}" cy="${y}" r="${r}" style="animation-delay:${delay}s"/>`;
    }).join('');

    const cloud = (x, y, s) => `
      <g class="cloud" transform="translate(${x} ${y}) scale(${s})">
        <ellipse cx="0" cy="0" rx="46" ry="16"/><ellipse cx="-24" cy="-6" rx="24" ry="16"/>
        <ellipse cx="14" cy="-14" rx="28" ry="20"/><ellipse cx="38" cy="-3" rx="20" ry="13"/>
      </g>`;

    return `
      <rect width="${G.W}" height="${G.H}" fill="url(#g-sky)"/>
      <g class="stars">${stars}</g>
      <g class="sun"><circle cx="1490" cy="88" r="62" fill="#ffd36b" opacity="0.22"/>
        <circle cx="1490" cy="88" r="34" fill="#ffd36b"/></g>
      <g class="moon"><circle cx="1490" cy="86" r="27" fill="#f3eccf"/>
        <circle cx="1502" cy="78" r="23" class="moon-cut"/></g>
      <g class="clouds">${cloud(190, 70, 1)}${cloud(980, 46, 0.8)}${cloud(1330, 120, 0.65)}</g>`;
  }

  function palm(x, baseY, height, lean) {
    const tx = x + lean;
    const ty = baseY - height;
    const fronds = [-150, -115, -80, -45, -10, 20, 55]
      .map((deg) => {
        const rad = (deg * Math.PI) / 180;
        const ex = tx + Math.cos(rad) * 92;
        const ey = ty + Math.sin(rad) * 52 + 26;
        const cx = tx + Math.cos(rad) * 50;
        const cy = ty + Math.sin(rad) * 60 - 18;
        return `<path d="M${tx} ${ty} Q${cx.toFixed(0)} ${cy.toFixed(0)} ${ex.toFixed(0)} ${ey.toFixed(0)}" class="frond"/>`;
      }).join('');
    return `
      <g class="palm">
        <path d="M${x} ${baseY} Q${x + lean * 0.2} ${baseY - height * 0.6} ${tx} ${ty}" class="trunk"/>
        ${fronds}
        <circle cx="${tx}" cy="${ty + 6}" r="7" class="coconut"/><circle cx="${tx + 9}" cy="${ty + 9}" r="6" class="coconut"/>
      </g>`;
  }

  function landscape() {
    return `
      <path d="M0 250 Q140 150 300 205 Q470 120 640 196 Q820 112 1000 186 Q1180 104 1360 176 Q1500 128 1600 165 L1600 330 L0 330 Z" class="hill-far"/>
      <path d="M0 292 Q200 214 380 262 Q600 196 860 252 Q1100 206 1320 244 Q1480 214 1600 236 L1600 340 L0 340 Z" class="hill-near"/>
      ${palm(96, 300, 210, -18)}${palm(1268, 300, 228, 22)}${palm(1592, 330, 190, -26)}`;
  }

  function ground() {
    const tufts = Array.from({ length: 28 }, (_, i) => {
      const x = 18 + i * 58;
      return `<path d="M${x} 816 l4 -10 l3 9 l4 -12 l3 13" class="tuft"/>`;
    }).join('');
    // A kolam — the rice-flour flower drawn at the doorstep each morning —
    // seen at a slant, lying on the ground.
    const petals = Array.from({ length: 8 }, (_, i) => {
      const a = i * 45;
      const rad = (a * Math.PI) / 180;
      return `<ellipse cx="${(Math.cos(rad) * 17).toFixed(1)}" cy="${(Math.sin(rad) * 17).toFixed(1)}" rx="15" ry="6" transform="rotate(${a} ${(Math.cos(rad) * 17).toFixed(1)} ${(Math.sin(rad) * 17).toFixed(1)})"/>`;
    }).join('');
    const tips = Array.from({ length: 8 }, (_, i) => {
      const rad = ((i * 45 + 22.5) * Math.PI) / 180;
      return `<circle cx="${(Math.cos(rad) * 30).toFixed(1)}" cy="${(Math.sin(rad) * 30).toFixed(1)}" r="2.6"/>`;
    }).join('');
    return `
      <rect y="812" width="${G.W}" height="${G.H - 812}" class="ground"/>
      ${tufts}
      <g class="kolam" transform="translate(112 852) scale(1 0.42)">
        <g fill="none">${petals}<circle r="44"/></g>
        <circle r="5"/>${tips}
      </g>
      <g class="stones"><ellipse cx="190" cy="884" rx="20" ry="6"/><ellipse cx="240" cy="890" rx="16" ry="5"/></g>
      ${postBox()}
      ${[330, 560, 1004].map(marigold).join('')}
      ${cat(1236, 864)}`;
  }

  /** The red pillar box where every message arrives — labelled INBOX. */
  function postBox() {
    return `
      <g class="post-box" transform="translate(40 884)">
        <ellipse cy="2" rx="22" ry="5" fill="#000" opacity="0.18"/>
        <rect x="-18" y="-8" width="36" height="8" rx="2" fill="#2a2a2a"/>
        <rect x="-15" y="-66" width="30" height="60" fill="#c8261d"/>
        <path d="M-17 -66 Q-17 -86 0 -86 Q17 -86 17 -66 Z" fill="#2a2a2a"/>
        <rect x="-17" y="-68" width="34" height="5" rx="1.5" fill="#2a2a2a"/>
        <rect x="-10" y="-56" width="20" height="4" rx="2" fill="#1a1a1a"/>
        <rect x="-12" y="-42" width="24" height="11" rx="1.5" fill="#1f1f1f"/>
        <text y="-33.5" text-anchor="middle" class="post-label">INBOX</text>
        <rect x="-9" y="-64" width="4" height="54" fill="#fff" opacity="0.18"/>
      </g>`;
  }

  function marigold(x) {
    const blooms = [[-8, -26], [0, -31], [8, -25], [-3, -21], [5, -19]];
    return `
      <g class="marigold" transform="translate(${x} 852)">
        <path d="M-6 -16 Q-12 -30 -16 -24 M6 -16 Q12 -30 16 -25" stroke="#4d7a3a" stroke-width="3" fill="none"/>
        ${blooms.map(([bx, by]) => `<circle cx="${bx}" cy="${by}" r="6" fill="#f29a1f"/><circle cx="${bx}" cy="${by}" r="2.4" fill="#e0701a"/>`).join('')}
        <path d="M-12 -14 L-9 4 L9 4 L12 -14 Z" fill="#b5532f"/>
        <rect x="-13" y="-17" width="26" height="5" rx="2" fill="#c96a43"/>
      </g>`;
  }

  /** A cat asleep in front of the office — it, at least, is off duty. */
  function cat(x, y) {
    return `
      <g class="cat" transform="translate(${x} ${y})">
        <ellipse cy="10" rx="34" ry="5" fill="#000" opacity="0.15"/>
        <path d="M24 2 Q44 -2 38 -16 Q34 -24 28 -16" stroke="#6f5a48" stroke-width="7" fill="none" stroke-linecap="round"/>
        <ellipse cx="2" cy="-4" rx="28" ry="14" fill="#8a7360"/>
        <path d="M-10 -14 Q2 -20 14 -14" stroke="#6f5a48" stroke-width="3" fill="none"/>
        <circle cx="-24" cy="-6" r="11" fill="#8a7360"/>
        <path d="M-33 -12 L-31 -24 L-25 -15 Z M-20 -15 L-15 -25 L-14 -12 Z" fill="#8a7360"/>
        <path d="M-30 -7 q2.5 2 5 0 M-22 -7 q2.5 2 5 0" stroke="#2a1a10" stroke-width="1.4" fill="none"/>
        <g class="zzz"><text x="-14" y="-24">z</text><text x="-6" y="-36">z</text><text x="4" y="-50">Z</text></g>
      </g>`;
  }

  /** The hall's walls and floor, drawn behind everything inside it. */
  function interior() {
    const { HALL, ANNEX, CEIL, FLOOR } = G;
    const w = HALL.x1 - HALL.x0;
    return `
      <rect x="${HALL.x0}" y="${CEIL}" width="${w}" height="${FLOOR - CEIL}" class="plaster"/>
      <rect x="${HALL.x0}" y="${CEIL}" width="${w}" height="${FLOOR - CEIL}" fill="url(#p-plaster)"/>
      <rect x="${HALL.x0}" y="${CEIL + 12}" width="${w}" height="14" fill="#000" opacity="0.07"/>
      <rect x="${HALL.x0}" y="704" width="${w}" height="72" class="dado"/>
      <rect x="${HALL.x0}" y="700" width="${w}" height="5" class="dado-edge"/>
      <rect x="${HALL.x0}" y="776" width="${w}" height="16" class="floor"/>
      <rect x="${HALL.x0}" y="777" width="${w}" height="2" class="floor-shine"/>

      <rect x="${ANNEX.x0}" y="${ANNEX.ceil}" width="${ANNEX.x1 - ANNEX.x0}" height="${FLOOR - ANNEX.ceil}" class="annex-wall"/>
      <rect x="${ANNEX.x0}" y="${ANNEX.ceil + 10}" width="${ANNEX.x1 - ANNEX.x0}" height="12" fill="#000" opacity="0.06"/>
      <rect x="${ANNEX.x0}" y="776" width="${ANNEX.x1 - ANNEX.x0}" height="16" class="annex-floor"/>

      ${[300, 540, 780, 1020].map((x) => `
        <rect x="${x - 8}" y="${CEIL}" width="16" height="${FLOOR - CEIL}" class="pillar"/>
        <rect x="${x - 13}" y="${CEIL + 8}" width="26" height="12" rx="2" class="pillar-cap"/>
        <rect x="${x - 12}" y="${FLOOR - 22}" width="24" height="22" class="pillar-cap"/>`).join('')}`;
  }

  /** Wall sections in cut-away, the glass wall and the post slot in it. */
  function shell() {
    const { CEIL, FLOOR, ANNEX } = G;
    return `
      <rect x="22" y="${CEIL}" width="26" height="${592 - CEIL}" fill="url(#p-blocks)"/>
      <rect x="18" y="586" width="34" height="12" rx="2" class="wood-dark"/>
      <rect x="22" y="776" width="26" height="${FLOOR - 776}" fill="url(#p-blocks)"/>

      <rect x="1328" y="${CEIL}" width="16" height="${FLOOR - CEIL}" fill="url(#g-glass)" stroke="#8fbccc" stroke-width="2"/>
      <path d="M1331 ${CEIL + 40} L1341 ${CEIL + 10} M1331 ${CEIL + 210} L1341 ${CEIL + 150} M1331 ${CEIL + 330} L1341 ${CEIL + 300}" stroke="#fff" stroke-opacity="0.75" stroke-width="2"/>
      <rect x="1323" y="622" width="26" height="14" rx="2" fill="#2a1a10" stroke="#c39431" stroke-width="3"/>

      <rect x="${ANNEX.x1}" y="${ANNEX.ceil}" width="14" height="${FLOOR - ANNEX.ceil}" fill="url(#p-blocks)"/>`;
  }

  function roofs() {
    return `
      <polygon points="168,148 1196,148 1360,306 6,306" fill="url(#p-tiles)"/>
      <polygon points="168,148 1196,148 1360,306 6,306" fill="url(#g-roof-shade)"/>
      <path d="M168 148 L1196 148" class="ridge" stroke-width="12" stroke-linecap="round"/>
      <path d="M160 150 l-6 -22 l14 14 Z M1204 150 l6 -22 l-14 14 Z" class="ridge-fill"/>
      <rect x="0" y="298" width="1368" height="14" class="wood-dark"/>

      <g class="sign" transform="translate(682 222)">
        <rect x="-8" y="30" width="6" height="22" class="wood-dark"/><rect x="2" y="30" width="6" height="22" class="wood-dark"/>
        <rect x="-158" y="-38" width="316" height="72" rx="8" class="sign-board"/>
        <text y="0" text-anchor="middle" class="sign-title">THE BACK OFFICE</text>
        <text y="22" text-anchor="middle" class="sign-sub">AI helpers at work · they prepare, you decide</text>
      </g>

      <polygon points="1366,314 1572,314 1604,388 1340,388" fill="url(#p-tiles)"/>
      <polygon points="1366,314 1572,314 1604,388 1340,388" fill="url(#g-roof-shade)"/>
      <path d="M1366 314 L1572 314" class="ridge" stroke-width="8" stroke-linecap="round"/>
      <rect x="1338" y="382" width="268" height="11" class="wood-dark"/>
      <g class="sign sign-team" transform="translate(${G.ANNEX.cx} 348)">
        <rect x="-74" y="-26" width="148" height="52" rx="6" class="sign-board team"/>
        <text y="-2" text-anchor="middle" class="sign-title team">YOUR TEAM</text>
        <text y="16" text-anchor="middle" class="sign-sub team">real people decide</text>
      </g>

      <rect x="0" y="792" width="${G.W}" height="22" fill="url(#p-stone)"/>
      <rect x="0" y="792" width="${G.W}" height="3" fill="#fff" opacity="0.18"/>`;
  }

  VG.sceneArt = { G, defs, sky, landscape, ground, interior, shell, roofs };
})(window.VG = window.VG || {});
