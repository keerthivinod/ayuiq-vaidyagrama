/**
 * Settings → Your AI team. One card per job title: a name, a one-line
 * tagline and a colour for each helper, plus how the scene is shown.
 *
 * Typing updates the scene live without re-rendering the form, so the
 * cursor never jumps; only Surprise me and Reset redraw the whole panel.
 */
(function (VG) {
  'use strict';

  const { esc } = VG.util;
  const T = VG.team;

  const OPTIONS = {
    display: [['both', 'Name and job title'], ['title', 'Job title only']],
    pace: [['relaxed', 'Relaxed — for presenting'], ['normal', 'Normal'], ['brisk', 'Brisk']],
    time: [['auto', 'Follow the clock'], ['day', 'Always day'], ['night', 'Always night']],
  };

  function create({ drawer, backdrop, getTeam, setTeam }) {
    let typingTimer = null;

    function radios(key, legend, team) {
      return `
        <fieldset class="opt">
          <legend>${legend}</legend>
          <div class="seg">
            ${OPTIONS[key].map(([value, label]) => `
              <button type="button" data-opt="${key}" data-value="${value}"
                      aria-pressed="${team[key] === value}">${esc(label)}</button>`).join('')}
          </div>
        </fieldset>`;
    }

    function memberCard(role, team) {
      const m = team.members[role.id];
      const colour = T.colourOf(team, role.id);
      return `
        <article class="member" data-role="${role.id}" style="--role:${colour}">
          <div class="member-avatar">${VG.people.avatar(role.id, colour)}</div>
          <div class="member-body">
            <div class="member-title">${esc(role.title)}
              <span class="how ${VG.story.HOW[role.how].cls}">${esc(VG.story.HOW[role.how].label)}</span></div>
            <p class="member-job">${esc(role.job)}</p>
            <div class="member-fields">
              <label class="field">Name
                <input type="text" data-field="name" maxlength="${T.NAME_MAX}" value="${esc(m.name)}"
                       placeholder="${esc(role.title)}" autocomplete="off" spellcheck="false">
              </label>
              <label class="field">Tagline
                <input type="text" data-field="tagline" maxlength="${T.TAGLINE_MAX}" value="${esc(m.tagline)}"
                       placeholder="A few words about them" autocomplete="off">
              </label>
            </div>
            <div class="swatches" role="group" aria-label="Colour for ${esc(role.title)}">
              ${T.SWATCHES.map((s) => `
                <button type="button" class="swatch" data-colour="${s.id}" style="--swatch:${s.hex}"
                        aria-label="${s.label}" aria-pressed="${m.colour === s.id}"></button>`).join('')}
            </div>
            <p class="origin" data-origin>${originText(role, m)}</p>
          </div>
        </article>`;
    }

    function originText(role, member) {
      if (member.name === role.name) return `${esc(role.name)}: ${esc(role.origin)}`;
      if (!member.name) return 'No name — the job title is shown instead.';
      return 'The job stays the same. Only the name changes.';
    }

    function render() {
      const team = getTeam();
      drawer.innerHTML = `
        <header class="drawer-head">
          <div>
            <div class="crumb">System Settings › Your AI team</div>
            <h2 id="drawer-title">Your AI team</h2>
            <p class="drawer-lead">Give each helper a name and a colour. Their jobs never change —
              renaming the Writer can't change what the Writer is allowed to do.</p>
          </div>
          <button type="button" class="icon-btn" data-close aria-label="Close settings">✕</button>
        </header>
        <div class="drawer-options">
          ${radios('display', 'On screen, show', team)}
          ${radios('pace', 'Pace', team)}
          ${radios('time', 'Time of day in the picture', team)}
        </div>
        <div class="drawer-members">${T.ROLES.map((r) => memberCard(r, team)).join('')}</div>
        <footer class="drawer-foot">
          <button type="button" class="btn" data-surprise>🎲 Surprise me with herb names</button>
          <button type="button" class="btn ghost" data-reset>Reset to the original team</button>
          <button type="button" class="btn btn-primary" data-close>Done</button>
          <p class="drawer-note">In the finished software these settings are saved once for the whole
            hospital, in System Settings. In this mockup they're kept in this browser only.</p>
        </footer>`;
    }

    function refreshMember(roleId) {
      const card = drawer.querySelector(`.member[data-role="${roleId}"]`);
      if (!card) return;
      const team = getTeam();
      const role = T.roleById(roleId);
      const colour = T.colourOf(team, roleId);
      card.style.setProperty('--role', colour);
      card.querySelector('.member-avatar').innerHTML = VG.people.avatar(roleId, colour);
      card.querySelector('[data-origin]').innerHTML = originText(role, team.members[roleId]);
      card.querySelectorAll('.swatch').forEach((b) =>
        b.setAttribute('aria-pressed', String(b.dataset.colour === team.members[roleId].colour)));
    }

    drawer.addEventListener('input', (event) => {
      const input = event.target.closest('input[data-field]');
      if (!input) return;
      const roleId = input.closest('.member').dataset.role;
      clearTimeout(typingTimer);
      typingTimer = setTimeout(() => {
        setTeam(T.withMember(getTeam(), roleId, { [input.dataset.field]: input.value }));
        refreshMember(roleId);
      }, 150);
    });

    drawer.addEventListener('click', (event) => {
      const swatch = event.target.closest('.swatch');
      if (swatch) {
        const roleId = swatch.closest('.member').dataset.role;
        setTeam(T.withMember(getTeam(), roleId, { colour: swatch.dataset.colour }));
        refreshMember(roleId);
        return;
      }
      const opt = event.target.closest('[data-opt]');
      if (opt) {
        setTeam(T.withOption(getTeam(), opt.dataset.opt, opt.dataset.value));
        drawer.querySelectorAll(`[data-opt="${opt.dataset.opt}"]`).forEach((b) =>
          b.setAttribute('aria-pressed', String(b === opt)));
        return;
      }
      if (event.target.closest('[data-surprise]')) { setTeam(T.surprise(getTeam())); render(); return; }
      if (event.target.closest('[data-reset]')) { setTeam(T.normalise(T.DEFAULTS)); render(); return; }
      if (event.target.closest('[data-close]')) close();
    });

    drawer.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') close();
    });
    backdrop.addEventListener('click', close);

    let opener = null;

    function open() {
      opener = document.activeElement;
      render();
      drawer.hidden = false;
      backdrop.hidden = false;
      requestAnimationFrame(() => {
        drawer.classList.add('open');
        backdrop.classList.add('open');
        const first = drawer.querySelector('input[data-field]');
        if (first) first.focus();
      });
    }

    function close() {
      drawer.classList.remove('open');
      backdrop.classList.remove('open');
      setTimeout(() => { drawer.hidden = true; backdrop.hidden = true; }, 300);
      if (opener && opener.focus) opener.focus();
    }

    return { open, close };
  }

  VG.settingsUi = { create };
})(window.VG = window.VG || {});
