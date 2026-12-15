/**
 * What sits on each helper's wall and desk. Every prop here is something
 * the story moves: the alarm the Front Desk raises, the pigeonholes the
 * Sorter files into, the binders the Librarian pulls, the typewriter and
 * the locked safety letter, and the Manager's gauge and stamps.
 */
(function (VG) {
  'use strict';

  const { G } = VG.sceneArt;
  const D = G.DESK;

  // Pigeonhole order on the Sorter's wall. The story maps each detected
  // intent onto one of these.
  const HOLES = ['enquiry', 'admission', 'treatment', 'rooms', 'travel',
    'price', 'payment', 'complaint', 'medical', 'emergency'];
  const HOLE_PAPER = ['#f6e3b4', '#d9ecd0', '#cfe3ef', '#efd5e6', '#d8d4f0',
    '#f3dcc6', '#e2efc9', '#f6cfc4', '#f2c6c6', '#f7b5ab'];

  // The Librarian's binders, one per Knowledge Base category.
  const BINDERS = [
    ['About', 'About'], ['Programmes', 'Stay'], ['Accommodation', 'Rooms'],
    ['Travel', 'Travel'], ['Treatment', 'Treatment'], ['Food', 'Food'],
    ['Admission', 'Admission'], ['Visa', 'Visa'], ['Family', 'Family'], ['Payment', 'Payment'],
  ];
  const BINDER_COLOURS = ['#8b5e3c', '#3f6e8c', '#6b8e4e', '#a0522d', '#5c5470',
    '#8c7a3c', '#4e7a74', '#9a4b5e', '#5b6f9a', '#7d6b54'];

  function slug(text) {
    return String(text).toLowerCase().replace(/[^a-z0-9]+/g, '-');
  }

  function frame(x, y, w, h) {
    return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="3" class="frame"/>
      <rect x="${x + 5}" y="${y + 5}" width="${w - 10}" height="${h - 10}" fill="#f8f0de"/>`;
  }

  // ── Front Desk ────────────────────────────────────────────────

  function tulsiPlant(x) {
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

  function front(cx) {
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
        <g class="bell" transform="translate(${cx + 50} ${D})">
          <rect x="-11" y="-5" width="22" height="5" rx="1.5" fill="#6b4a2a"/>
          <path d="M-9 -5 Q-9 -20 0 -20 Q9 -20 9 -5 Z" fill="url(#g-brass)"/>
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

  // ── Sorter ───────────────────────────────────────────────────

  function sorter(cx) {
    const holes = HOLES.map((topic, i) => {
      const col = i % 5;
      const row = Math.floor(i / 5);
      const x = cx - 96 + col * 39;
      const y = 375 + row * 39;
      return `
        <g class="hole" id="hole-${topic}">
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
          <circle cy="-97" r="3" fill="url(#g-brass)"/>
          <g id="flag" transform="translate(0 52)">
            <path d="M-2 -94 L-54 -94 L-48 -82 L-54 -70 L-2 -70 Z" id="flag-cloth" fill="#9aa0a6"/>
            <text id="flag-text" x="-27" y="-78" text-anchor="middle" class="flag-text"></text>
          </g>
        </g>
        <g class="rulebook" transform="translate(${cx + 70} ${D})">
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

  // ── Librarian ────────────────────────────────────────────────

  function librarian(cx) {
    const binders = BINDERS.map(([category, label], i) => {
      const x = cx - 96 + i * 19.4;
      return `
        <g class="binder" id="binder-${slug(category)}">
          <rect x="${x.toFixed(1)}" y="377" width="17" height="73" rx="2" fill="${BINDER_COLOURS[i]}"/>
          <circle cx="${(x + 8.5).toFixed(1)}" cy="442" r="2.6" fill="#f6ecd8" opacity="0.7"/>
          <text transform="translate(${(x + 12.5).toFixed(1)} 412) rotate(-90)" text-anchor="middle" class="spine">${label}</text>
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
        <g id="card-box" transform="translate(${cx + 66} ${D})">
          <rect x="-12" y="-27" width="24" height="12" rx="1" fill="#fffdf6" stroke="#d8cdb8"/>
          <rect x="-8" y="-24" width="24" height="12" rx="1" fill="#fffdf6" stroke="#d8cdb8"/>
          <rect x="-22" y="-18" width="44" height="18" rx="2" fill="#c9a26b" stroke="#9a7a45"/>
        </g>`,
    };
  }

  // ── Writer ───────────────────────────────────────────────────

  function writer(cx) {
    const keys = [];
    for (let row = 0; row < 2; row += 1) {
      for (let k = 0; k < 7; k += 1) {
        keys.push(`<circle class="key" cx="${-24 + k * 8 + row * 4}" cy="${-17 + row * 8}" r="2.6"/>`);
      }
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
          <g id="safety-letter" opacity="0">
            <rect x="-19" y="-13" width="38" height="26" rx="2" fill="#d9463b" stroke="#fff" stroke-width="1.5"/>
            <path d="M-19 -13 L0 2 L19 -13" stroke="#fff" stroke-width="1.5" fill="none"/>
          </g>
          <g id="safety-door">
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
        <g id="typewriter" transform="translate(${cx + 62} ${D})">
          <rect id="paper" x="-17" y="-42" width="34" height="14" fill="#fffdf6" stroke="#d8cdb8"/>
          <g id="paper-lines">${lines}</g>
          <rect x="-31" y="-31" width="62" height="8" rx="4" fill="#1e2723"/>
          <path d="M-35 -2 L-29 -24 L29 -24 L35 -2 Z" fill="#2f3b35"/>
          ${keys.join('')}
          <text id="typewriter-off" y="-46" text-anchor="middle" class="tiny-label red">not used</text>
        </g>`,
    };
  }

  // ── Booking Manager ──────────────────────────────────────────

  function gaugePoint(gx, gy, r, value) {
    const a = Math.PI + (Math.PI * value) / 100;
    return `${(gx + r * Math.cos(a)).toFixed(1)} ${(gy + r * Math.sin(a)).toFixed(1)}`;
  }

  function manager(cx) {
    const gx = cx - 40;
    const gy = 452;
    const arc = (from, to, cls) =>
      `<path d="M${gaugePoint(gx, gy, 60, from)} A60 60 0 0 1 ${gaugePoint(gx, gy, 60, to)}" class="${cls}" stroke-width="14" fill="none"/>`;
    const ticks = [0, 25, 50, 75, 100].map((v) =>
      `<path d="M${gaugePoint(gx, gy, 44, v)} L${gaugePoint(gx, gy, 50, v)}" stroke="#5a361e" stroke-width="2"/>`).join('');
    return {
      wall: `
        <path d="M${gx - 80} ${gy} A80 80 0 0 1 ${gx + 80} ${gy} Z" fill="#fffaf0" stroke="#5a361e" stroke-width="4"/>
        ${arc(0, 59.5, 'zone-red')}${arc(59.5, 91.5, 'zone-amber')}${arc(91.5, 100, 'zone-green')}
        ${ticks}
        <g id="needle" transform="translate(${gx} ${gy}) rotate(0)">
          <polygon points="0,-4.5 -56,0 0,4.5" fill="#2a1a10"/>
          <circle r="7.5" fill="url(#g-brass)" stroke="#8a6a2a" stroke-width="1.5"/>
        </g>
        <text x="${cx + 74}" y="388" text-anchor="middle" class="tiny-label strong">HOW SURE?</text>
        <text id="score-num" x="${cx + 74}" y="430" text-anchor="middle" class="score-num">–</text>
        <text x="${cx + 74}" y="448" text-anchor="middle" class="tiny-label">out of 100</text>`,
      desk: `
        <g transform="translate(${cx - 100} ${D})">
          <ellipse cy="-3" rx="15" ry="4" fill="url(#g-brass)"/>
          <rect x="-2.5" y="-38" width="5" height="35" fill="url(#g-brass)"/>
          <path d="M-13 -38 Q0 -28 13 -38 Z" fill="url(#g-brass)"/>
          <path class="flame" d="M0 -58 Q7 -47 0 -40 Q-7 -47 0 -58 Z" fill="#ffb43b"/>
          <circle cx="0" cy="-48" r="13" fill="url(#g-glow)" class="flame-glow"/>
        </g>
        <g transform="translate(${cx + 90} ${D})">
          <rect x="-32" y="-7" width="64" height="7" rx="2" fill="#5a361e"/>
          ${[['auto', -20, '#2e8b57'], ['suggest', 0, '#d29922'], ['escalate', 20, '#c0392b']].map(([id, x, c]) => `
            <g id="stamp-${id}" class="stamp-tool" transform="translate(${x} -7)">
              <rect x="-7" y="-8" width="14" height="8" rx="1" fill="#3a2a20"/>
              <rect x="-1.8" y="-24" width="3.6" height="16" fill="#6b4a2a"/>
              <circle cy="-27" r="6.5" fill="${c}"/>
            </g>`).join('')}
        </g>`,
      gauge: { gx, gy },
    };
  }

  // ── Your Team (the people) ───────────────────────────────────

  function annex() {
    const { cx } = G.ANNEX;
    const ticks = Array.from({ length: 12 }, (_, i) => {
      const a = (i * Math.PI) / 6;
      return `<line x1="${(Math.sin(a) * 17).toFixed(1)}" y1="${(-Math.cos(a) * 17).toFixed(1)}" x2="${(Math.sin(a) * 20).toFixed(1)}" y2="${(-Math.cos(a) * 20).toFixed(1)}" stroke="#5a361e" stroke-width="${i % 3 === 0 ? 2.4 : 1.2}"/>`;
    }).join('');
    return {
      wall: `
        <g transform="translate(${cx + 62} 440)">
          <circle r="24" fill="#fffaf0" stroke="#5a361e" stroke-width="4"/>${ticks}
          <line id="clock-h" x1="0" y1="0" x2="0" y2="-11" stroke="#2a1a10" stroke-width="3.4" stroke-linecap="round"/>
          <line id="clock-m" x1="0" y1="0" x2="0" y2="-16" stroke="#2a1a10" stroke-width="2.2" stroke-linecap="round"/>
          <circle r="2.6" fill="#2a1a10"/>
        </g>
        <g transform="translate(${cx - 72} 430)">
          <rect x="-42" y="-34" width="84" height="62" rx="3" class="frame"/>
          <rect x="-37" y="-29" width="74" height="52" fill="#f3f7f2"/>
          <text y="-12" text-anchor="middle" class="voice-title">Approvals</text>
          <text y="4" text-anchor="middle" class="voice-line small">nothing goes out</text>
          <text y="16" text-anchor="middle" class="voice-line small">without a yes</text>
        </g>`,
      desk: `
        <g id="trays" transform="translate(${cx - 70} ${G.DESK})">
          <rect x="-32" y="-40" width="3" height="40" fill="#6b4a2a"/><rect x="29" y="-40" width="3" height="40" fill="#6b4a2a"/>
          <g id="tray-suggest"><rect x="-34" y="-40" width="68" height="12" rx="2" class="tray amber"/>
            <text y="-31" text-anchor="middle" class="tray-label">FOR APPROVAL</text></g>
          <g id="tray-escalate"><rect x="-34" y="-13" width="68" height="13" rx="2" class="tray red"/>
            <text y="-3.5" text-anchor="middle" class="tray-label">A PERSON NOW</text></g>
        </g>
        <g transform="translate(${cx + 64} ${G.DESK})">
          <rect x="-4" y="-14" width="8" height="14" fill="#555"/><rect x="-16" y="-4" width="32" height="4" rx="2" fill="#555"/>
          <rect x="-34" y="-56" width="68" height="44" rx="4" fill="#1d2733" stroke="#4a5563" stroke-width="2"/>
          <rect x="-28" y="-49" width="40" height="5" rx="2" fill="#3b4b5e"/>
          <rect x="-28" y="-39" width="52" height="5" rx="2" fill="#3b4b5e"/>
          <rect x="-28" y="-29" width="30" height="5" rx="2" fill="#3b4b5e"/>
          <g id="laptop-badge" opacity="0"><circle cx="28" cy="-56" r="10" fill="#da3633"/>
            <text x="28" y="-52" text-anchor="middle" class="badge-num">1</text></g>
        </g>
        <g transform="translate(1562 776)">
          <path d="M-12 0 L-15 -24 L15 -24 L12 0 Z" fill="#b5532f"/>
          <path d="M0 -24 Q-30 -60 -18 -92 Q-4 -60 0 -24 Z M0 -24 Q22 -70 8 -104 Q-6 -66 0 -24 Z M0 -24 Q34 -46 30 -74 Q12 -52 0 -24 Z" fill="#3f7d4c"/>
        </g>`,
    };
  }

  VG.sceneProps = { HOLES, BINDERS, slug, front, sorter, librarian, writer, manager, annex, gaugePoint };
})(window.VG = window.VG || {});
