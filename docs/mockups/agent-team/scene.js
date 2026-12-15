/**
 * Assembles the scene and hands the story a small API for moving it:
 * which bay is lit, what the nameplates say, day or night.
 */
(function (VG) {
  'use strict';

  const { G } = VG.sceneArt;
  const art = VG.sceneArt;
  const props = VG.sceneProps;
  const { esc, shade } = VG.util;

  // Five bays, left to right, in the order the agent really runs them.
  const BAYS = [
    { id: 'front',     x0: 48,   x1: 300,  cx: 174,  deskW: 200, draw: props.front },
    { id: 'sorter',    x0: 300,  x1: 540,  cx: 420,  deskW: 196, draw: props.sorter },
    { id: 'librarian', x0: 540,  x1: 780,  cx: 660,  deskW: 196, draw: props.librarian },
    { id: 'writer',    x0: 780,  x1: 1020, cx: 900,  deskW: 196, draw: props.writer },
    { id: 'manager',   x0: 1020, x1: 1328, cx: 1174, deskW: 236, draw: props.manager },
  ];

  const HUMAN_COLOUR = '#55657c';

  function lamp(cx) {
    return `
      <g class="lamp">
        <polygon class="cone" points="${cx - 14},344 ${cx + 14},344 ${cx + 128},776 ${cx - 128},776" fill="url(#g-cone)"/>
        <line x1="${cx}" y1="${G.CEIL + 12}" x2="${cx}" y2="322" class="cord"/>
        <path d="M${cx - 17} 340 Q${cx} 312 ${cx + 17} 340 Z" fill="url(#g-brass)" stroke="#a07c2c"/>
        <circle cx="${cx}" cy="341" r="22" fill="url(#g-glow)" class="bulb-glow"/>
        <circle cx="${cx}" cy="341" r="5" class="bulb"/>
      </g>`;
  }

  function desk(cx, w, id, isHuman) {
    const half = w / 2;
    return `
      <g class="desk">
        <rect x="${cx - half}" y="656" width="${w}" height="114" class="wood"/>
        <rect x="${cx - half + 8}" y="666" width="${w - 16}" height="96" rx="4" class="desk-panel"/>
        <rect x="${cx - half}" y="766" width="10" height="10" class="wood-dark"/>
        <rect x="${cx + half - 10}" y="766" width="10" height="10" class="wood-dark"/>
        <rect x="${cx - half - 6}" y="644" width="${w + 12}" height="13" rx="3" class="wood-light"/>
        <g transform="translate(${cx} 708)">
          <rect x="-78" y="-26" width="156" height="52" rx="6" fill="url(#g-brass)" stroke="#a07c2c" stroke-width="1.5"/>
          <text id="np-name-${id}" y="-1" text-anchor="middle" class="np-name">${isHuman ? 'Your team' : ''}</text>
          <text id="np-title-${id}" y="17" text-anchor="middle" class="np-title">${isHuman ? 'PEOPLE · THEY DECIDE' : ''}</text>
        </g>
        <g class="done-badge" transform="translate(${cx + half - 22} 680)">
          <circle r="13" fill="#2e8b57" stroke="#fff" stroke-width="2.5"/>
          <path d="M-5.5 0.5 l4 4.5 l7.5 -9" stroke="#fff" stroke-width="2.8" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
        </g>
      </g>`;
  }

  function bay(b) {
    const drawn = b.draw(b.cx);
    const scale = b.id === 'manager' ? ' scale(1.06)' : '';
    return `
      <g class="bay" id="bay-${b.id}" data-role="${b.id}">
        <g class="wall-props">${drawn.wall}</g>
        ${lamp(b.cx)}
        <g transform="translate(${b.cx} ${G.DESK})${scale}">${VG.people.person(b.id, { badge: true })}</g>
        ${desk(b.cx, b.deskW, b.id, false)}
        <g class="desk-items">${drawn.desk}</g>
        <rect class="dim" x="${b.x0}" y="${G.CEIL}" width="${b.x1 - b.x0}" height="${G.FLOOR - G.CEIL}"/>
      </g>`;
  }

  function annexRoom() {
    const drawn = props.annex();
    const { cx } = G.ANNEX;
    return `
      <g class="bay bay-annex" id="bay-team" data-role="team"
         style="--role:${HUMAN_COLOUR};--role-dark:${shade(HUMAN_COLOUR, -0.35)}">
        <g class="wall-props">${drawn.wall}</g>
        ${lamp(cx)}
        <g id="human" transform="translate(${cx} ${G.DESK})">${VG.people.person('human', { badge: false })}</g>
        <g id="night-chair" transform="translate(${cx} ${G.DESK})">
          <rect x="-50" y="-142" width="100" height="142" rx="18" class="chair"/>
          <rect x="-50" y="-26" width="100" height="26" rx="6" fill="#000" opacity="0.12"/>
        </g>
        <g id="night-sign" transform="translate(${cx} 536)">
          <path d="M-34 -40 L-40 -16 M34 -40 L40 -16" stroke="#6b4a2a" stroke-width="1.5"/>
          <circle cy="-42" r="3" fill="#6b4a2a"/>
          <path d="M-34 -40 L0 -42 L34 -40" stroke="#6b4a2a" stroke-width="1.5" fill="none"/>
          <rect x="-70" y="-16" width="140" height="48" rx="5" fill="#fff7e6" stroke="#5a361e" stroke-width="2"/>
          <text y="4" text-anchor="middle" class="night-title">Back at 8 am</text>
          <text y="22" text-anchor="middle" class="night-sub">replies wait here safely</text>
        </g>
        ${desk(cx, 200, 'team', true)}
        <g class="desk-items">${drawn.desk}</g>
      </g>`;
  }

  function wire() {
    return `
      <g class="wire">
        <line x1="62" y1="${G.CEIL + 12}" x2="62" y2="${G.WIRE}" class="cord"/>
        <line x1="1300" y1="${G.CEIL + 12}" x2="1300" y2="${G.WIRE}" class="cord"/>
        <line x1="62" y1="${G.WIRE}" x2="1300" y2="${G.WIRE}" class="wire-line"/>
        <circle cx="62" cy="${G.WIRE}" r="7" fill="url(#g-brass)" stroke="#8a6a2a"/>
        <circle cx="1300" cy="${G.WIRE}" r="7" fill="url(#g-brass)" stroke="#8a6a2a"/>
      </g>
      <g id="carrier" transform="translate(${BAYS[0].cx} ${G.WIRE})">
        <circle r="7" fill="url(#g-brass)" stroke="#6b4a2a" stroke-width="1.5"/>
        <rect x="-9" y="5" width="18" height="15" rx="2" class="wood"/>
        <path d="M-5 20 L-5 30 M5 20 L5 30" stroke="#6b4a2a" stroke-width="2.5"/>
      </g>`;
  }

  /** The case file that travels desk to desk, collecting each helper's work. */
  function caseFile() {
    return `
      <g id="file" class="file" transform="translate(-200 -200)" opacity="0">
        <rect x="-32" y="-7" width="24" height="9" rx="2" class="file-tab"/>
        <g id="file-tabs"></g>
        <rect x="-32" y="0" width="64" height="46" rx="3" class="file-body"/>
        <rect x="-24" y="9" width="32" height="6" rx="1.5" fill="#fff7e6"/>
        <rect x="-24" y="19" width="20" height="3" rx="1" fill="#b8914c" opacity="0.6"/>
        <g id="file-reply" opacity="0">
          <rect x="22" y="4" width="22" height="34" rx="1" fill="#fffdf6" stroke="#cfc4ad"/>
          <path d="M26 11 H40 M26 17 H38 M26 23 H40 M26 29 H35" stroke="#b9a98a" stroke-width="1.5"/>
        </g>
        <g id="file-cards" opacity="0">
          <rect x="-28" y="36" width="28" height="16" rx="1" fill="#fffdf6" stroke="#cfc4ad"/>
          <circle cx="-2" cy="50" r="9" fill="#4757b0" stroke="#fff" stroke-width="1.5"/>
          <text id="file-cards-count" x="-2" y="53.5" text-anchor="middle" class="badge-num small">0</text>
        </g>
        <g id="file-flag" opacity="0">
          <line x1="31" y1="4" x2="31" y2="-24" stroke="#5a361e" stroke-width="2"/>
          <path id="file-flag-cloth" d="M31 -24 L50 -18 L31 -12 Z" fill="#9aa0a6"/>
        </g>
        <g id="file-lang" opacity="0" transform="translate(4 -14)">
          <rect x="-17" y="-8" width="34" height="14" rx="3" fill="#fff" stroke="#4757b0" stroke-width="1.5"/>
          <text id="file-lang-text" y="2.6" text-anchor="middle" class="lang-text">DE→EN</text>
        </g>
        <g id="file-stamp" opacity="0" transform="rotate(-12)">
          <rect x="-27" y="12" width="54" height="22" rx="2" fill="none" stroke-width="2.6" id="file-stamp-box"/>
          <text id="file-stamp-text" y="27" text-anchor="middle" class="file-stamp-text"></text>
        </g>
      </g>`;
  }

  /** How a message arrives: an email envelope or a WhatsApp bubble. */
  function envelope() {
    return `
      <g id="envelope" transform="translate(-200 -200)" opacity="0">
        <g id="env-email">
          <rect x="-34" y="-22" width="68" height="44" rx="3" fill="#fffdf6" stroke="#c9c2b5" stroke-width="2"/>
          <path d="M-34 -22 L0 4 L34 -22" stroke="#c9c2b5" stroke-width="2" fill="none"/>
          <circle cx="22" cy="-12" r="6" fill="#d9463b" opacity="0.85"/>
        </g>
        <g id="env-chat">
          <path d="M-34 -24 H34 Q42 -24 42 -16 V12 Q42 20 34 20 H-14 L-28 32 L-24 20 H-34 Q-42 20 -42 12 V-16 Q-42 -24 -34 -24 Z" fill="#25d366" stroke="#1da851" stroke-width="2"/>
          <circle cx="-14" cy="-2" r="4" fill="#fff"/><circle cx="0" cy="-2" r="4" fill="#fff"/><circle cx="14" cy="-2" r="4" fill="#fff"/>
        </g>
      </g>`;
  }

  function markup() {
    return `
      <svg class="scene" viewBox="0 0 ${G.W} ${G.H}" role="img"
           aria-label="An illustrated office where five AI helpers pass a patient's message from desk to desk, then hand it to the hospital's own team.">
        ${art.defs()}
        ${art.sky()}
        ${art.landscape()}
        ${art.ground()}
        ${art.interior()}
        ${BAYS.map(bay).join('')}
        ${annexRoom()}
        ${art.shell()}
        ${wire()}
        <rect class="alarm-wash" x="${G.HALL.x0}" y="${G.CEIL}" width="${G.HALL.x1 - G.HALL.x0}" height="${G.FLOOR - G.CEIL}"/>
        <g id="fly-layer"></g>
        ${caseFile()}
        ${envelope()}
        ${art.roofs()}
      </svg>`;
  }

  function fitText(el, text, maxChars, baseSize) {
    el.textContent = text;
    const size = text.length > maxChars ? Math.max(11, (baseSize * maxChars) / text.length) : baseSize;
    el.setAttribute('font-size', size.toFixed(1));
  }

  function mount(container, team) {
    container.insertAdjacentHTML('afterbegin', markup());
    const svg = container.querySelector('svg.scene');
    const el = (id) => svg.getElementById ? svg.getElementById(id) : svg.querySelector(`#${id}`);

    const api = {
      svg, G, BAYS, el,
      bayEl: (id) => el(`bay-${id}`),
      bayOf: (id) => BAYS.find((b) => b.id === id),

      /** Recolours helpers and rewrites nameplates; nothing is redrawn. */
      applyTeam(next) {
        BAYS.forEach((b) => {
          const colour = VG.team.colourOf(next, b.id);
          const node = el(`bay-${b.id}`);
          node.style.setProperty('--role', colour);
          node.style.setProperty('--role-dark', shade(colour, -0.35));
          const role = VG.team.roleById(b.id);
          const showName = next.display === 'both' && next.members[b.id].name;
          fitText(el(`np-name-${b.id}`), showName ? next.members[b.id].name : role.title, 12, 21);
          el(`np-title-${b.id}`).textContent = showName
            ? `${role.title.toUpperCase()} · AI` : 'AI HELPER';
        });
      },

      setNight(isNight) {
        svg.classList.toggle('night', !!isNight);
      },

      setClock(date) {
        const h = date.getHours() % 12;
        const m = date.getMinutes();
        el('clock-h').setAttribute('transform', `rotate(${(h + m / 60) * 30})`);
        el('clock-m').setAttribute('transform', `rotate(${m * 6})`);
      },

      /** Viewbox point → percentage of the scene box, for HTML overlays. */
      toPercent(x, y) {
        return { left: (x / G.W) * 100, top: (y / G.H) * 100 };
      },
    };

    api.applyTeam(team);
    api.setClock(new Date());
    return api;
  }

  VG.scene = { mount, BAYS, esc };
})(window.VG = window.VG || {});
