/**
 * System Settings → Your AI team. One card per job title: a name, a
 * tagline and a colour for each helper, plus how the picture is shown.
 * Saved once for the whole hospital.
 *
 * Typing saves after a short pause without redrawing the form, so the
 * cursor never jumps; only Surprise me and Reset redraw it.
 */

import './agent-team.css';
import { ApiError } from '../api';
import { avatar } from './people';
import {
  type Team, type RoleId, type Display, type Pace, type TimeOfDay,
  ROLES, SWATCHES, HOW_LABEL, NAME_MAX, TAGLINE_MAX,
  getTeam, loadTeam, saveTeam, previewTeam, withMember, withOption, surprise, normalise, colourOf,
} from './team';
import { esc } from './util';

const SAVE_DELAY_MS = 600;

const OPTIONS = {
  display: [['both', 'Name and job title'], ['title', 'Job title only']],
  pace: [['relaxed', 'Relaxed — for presenting'], ['normal', 'Normal'], ['brisk', 'Brisk']],
  time: [['auto', 'Follow the clock'], ['day', 'Always day'], ['night', 'Always night']],
} as const;

type OptionKey = keyof typeof OPTIONS;

function segmented(key: OptionKey, legend: string, team: Team): string {
  return `
    <fieldset class="at-opt">
      <legend>${legend}</legend>
      <div class="at-seg">
        ${OPTIONS[key].map(([value, label]) => `
          <button type="button" data-opt="${key}" data-value="${value}" aria-pressed="${team[key] === value}">${esc(label)}</button>`).join('')}
      </div>
    </fieldset>`;
}

function originText(id: RoleId, team: Team): string {
  const role = ROLES.find((r) => r.id === id)!;
  const m = team.members[id];
  if (m.name === role.name) return `${esc(role.name)}: ${esc(role.origin)}`;
  if (!m.name) return 'No name — the job title is shown instead.';
  return 'The job stays the same. Only the name changes.';
}

function memberCard(id: RoleId, team: Team): string {
  const role = ROLES.find((r) => r.id === id)!;
  const m = team.members[id];
  const how = HOW_LABEL[role.how];
  return `
    <article class="at-member" data-role="${id}" style="--role:${colourOf(team, id)}">
      <div class="at-member-avatar">${avatar(id, colourOf(team, id))}</div>
      <div>
        <div class="at-member-title">${esc(role.title)} <span class="at-how ${how.cls}">${esc(how.label)}</span></div>
        <p class="at-member-job">${esc(role.job)}</p>
        <div class="at-member-fields">
          <label class="at-field">Name
            <input type="text" data-field="name" maxlength="${NAME_MAX}" value="${esc(m.name)}" placeholder="${esc(role.title)}" autocomplete="off" spellcheck="false">
          </label>
          <label class="at-field">Tagline
            <input type="text" data-field="tagline" maxlength="${TAGLINE_MAX}" value="${esc(m.tagline)}" placeholder="A few words about them" autocomplete="off">
          </label>
        </div>
        <div class="at-swatches" role="group" aria-label="Colour for ${esc(role.title)}">
          ${SWATCHES.map((s) => `<button type="button" class="at-swatch" data-colour="${s.id}" style="--swatch:${s.hex}" aria-label="${s.label}" aria-pressed="${m.colour === s.id}"></button>`).join('')}
        </div>
        <p class="at-origin" data-origin>${originText(id, team)}</p>
      </div>
    </article>`;
}

/** Renders the section into `container`. Safe to call on every visit. */
export async function renderTeamSettings(container: HTMLElement): Promise<void> {
  try {
    await loadTeam();
  } catch {
    // The defaults still show; saving will report its own error.
  }
  let saveTimer = 0;
  let status = '';

  const draw = () => {
    const team = getTeam();
    container.innerHTML = `
      <section class="at-settings" aria-labelledby="at-settings-title">
        <header class="at-settings-head">
          <div>
            <h3 id="at-settings-title">Your AI team</h3>
            <p>What each helper in the Live Agent Console is called. Their jobs never change — renaming
              the Writer can't change what the Writer is allowed to do. Saved for the whole hospital.</p>
          </div>
          <span class="at-save-status" role="status">${esc(status)}</span>
        </header>
        <div class="at-settings-options">
          ${segmented('display', 'On screen, show', team)}
          ${segmented('pace', 'Pace of the picture', team)}
          ${segmented('time', 'Time of day in the picture', team)}
        </div>
        <div class="at-members">${ROLES.map((r) => memberCard(r.id, team)).join('')}</div>
        <footer class="at-settings-foot">
          <button type="button" class="btn btn-sm" data-surprise>🎲 Surprise me with herb names</button>
          <button type="button" class="btn btn-sm" data-reset>Reset to the original team</button>
        </footer>
      </section>`;
  };

  const showStatus = (text: string) => {
    status = text;
    const node = container.querySelector('.at-save-status');
    if (node) node.textContent = text;
  };

  const persist = async (team: Team) => {
    showStatus('Saving…');
    try {
      await saveTeam(team);
      showStatus('Saved');
    } catch (err) {
      showStatus(err instanceof ApiError && err.status === 403
        ? 'Only hospital admins can rename the team.'
        : 'Could not save — please try again.');
    }
  };

  const refreshMember = (id: RoleId) => {
    const card = container.querySelector<HTMLElement>(`.at-member[data-role="${id}"]`);
    if (!card) return;
    const team = getTeam();
    card.style.setProperty('--role', colourOf(team, id));
    card.querySelector('.at-member-avatar')!.innerHTML = avatar(id, colourOf(team, id));
    card.querySelector('[data-origin]')!.innerHTML = originText(id, team);
    card.querySelectorAll<HTMLElement>('.at-swatch').forEach((b) =>
      b.setAttribute('aria-pressed', String(b.dataset.colour === team.members[id].colour)));
  };

  draw();

  if (container.dataset.atWired === 'true') return;
  container.dataset.atWired = 'true';

  container.addEventListener('input', (event) => {
    const input = (event.target as HTMLElement).closest<HTMLInputElement>('input[data-field]');
    if (!input) return;
    const id = input.closest<HTMLElement>('.at-member')!.dataset.role as RoleId;
    // Applied at once, so edits to two helpers in quick succession both
    // stand; only the save waits for a pause in typing.
    previewTeam(withMember(getTeam(), id, { [input.dataset.field as 'name' | 'tagline']: input.value }));
    refreshMember(id);
    window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => { void persist(getTeam()); }, SAVE_DELAY_MS);
  });

  container.addEventListener('click', (event) => {
    const target = event.target as HTMLElement;
    const swatch = target.closest<HTMLElement>('.at-swatch');
    if (swatch) {
      const id = swatch.closest<HTMLElement>('.at-member')!.dataset.role as RoleId;
      void persist(withMember(getTeam(), id, { colour: swatch.dataset.colour })).then(() => refreshMember(id));
      refreshMember(id);
      return;
    }
    const opt = target.closest<HTMLElement>('[data-opt]');
    if (opt) {
      const key = opt.dataset.opt as OptionKey;
      const value = opt.dataset.value as Display | Pace | TimeOfDay;
      container.querySelectorAll(`[data-opt="${key}"]`).forEach((b) => b.setAttribute('aria-pressed', String(b === opt)));
      void persist(withOption(getTeam(), key, value as never));
      return;
    }
    if (target.closest('[data-surprise]')) { void persist(surprise(getTeam())).then(draw); return; }
    if (target.closest('[data-reset]')) void persist(normalise(null)).then(draw);
  });
}
