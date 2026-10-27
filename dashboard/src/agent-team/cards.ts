/**
 * The note cards under the pictures: what each helper found, in plain
 * words, with how it works (AI, fixed rules, lookup) and the real time it
 * took. For Outreach: who is likely to come, the latest replies, and the
 * day's pace.
 */

import { avatar } from './people';
import { type Team, type RoleId, ROLES, HOW_LABEL, roleById, colourOf } from './team';
import { type Step, type Finale, type Fact } from './story';
import { type RoomState } from './outreach-scene';
import { HUMAN_COLOUR } from './annex';
import { esc, duration } from './util';

export type CardRole = Exclude<RoleId, 'outreach'> | 'team';
const CARD_ROLES: CardRole[] = ['front', 'sorter', 'librarian', 'writer', 'manager', 'team'];

const DRAFT_PREVIEW = 260;

function head(team: Team, role: CardRole | 'outreach'): string {
  if (role === 'team') {
    return `${avatar('human', HUMAN_COLOUR)}
      <div><div class="at-card-name">Your team</div><div class="at-card-title">Real people · they decide</div></div>`;
  }
  const r = roleById(role);
  const named = team.display === 'both' && team.members[role].name;
  const tagline = team.members[role].tagline;
  return `${avatar(role, colourOf(team, role))}
    <div><div class="at-card-name">${esc(named ? team.members[role].name : r.title)}</div>
    <div class="at-card-title">${esc(named ? r.title : 'AI helper')}</div>
    ${tagline ? `<div class="at-card-tagline">“${esc(tagline)}”</div>` : ''}</div>`;
}

function job(role: CardRole): string {
  return role === 'team'
    ? 'Reads what the AI team prepared, then approves, edits or rejects it.'
    : roleById(role).job;
}

export function renderCards(container: HTMLElement, team: Team): void {
  container.innerHTML = CARD_ROLES.map((role) => `
    <article class="at-card is-waiting" data-role="${role}" style="--role:${role === 'team' ? HUMAN_COLOUR : colourOf(team, role)}">
      <div class="at-card-head">${head(team, role)}</div>
      <div class="at-card-body"><p class="at-card-job">${esc(job(role))}</p><p class="at-waiting">Waiting for the message…</p></div>
    </article>`).join('');
}

export function refreshCardHeads(container: HTMLElement, team: Team): void {
  container.querySelectorAll<HTMLElement>('.at-card').forEach((card) => {
    const role = card.dataset.role as CardRole | 'outreach';
    card.querySelector('.at-card-head')!.innerHTML = head(team, role);
    if (role !== 'team') card.style.setProperty('--role', colourOf(team, role));
  });
}

function facts(list: Fact[]): string {
  return `<dl class="at-facts">${list.map(([k, v, tone]) =>
    `<div><dt>${esc(k)}</dt><dd class="${tone || ''}">${esc(v)}</dd></div>`).join('')}</dl>`;
}

function body(step: Step | Finale): string {
  let html = '';
  if ('how' in step) html += `<span class="at-how ${HOW_LABEL[step.how].cls}">${esc(HOW_LABEL[step.how].label)}</span>`;
  if (step.facts.length) html += facts(step.facts);
  if ('text' in step && step.text) html += `<p class="at-card-text">${esc(step.text)}</p>`;
  if ('extra' in step && step.extra) html += `<p class="at-card-text"><strong>${esc(step.extra.label)}:</strong> ${esc(step.extra.text)}</p>`;
  if ('list' in step && step.list) {
    html += step.list.length
      ? `<ul class="at-kb-list">${step.list.map((k) => `<li>${esc(k.text)}<span>${esc(k.meta)}</span></li>`).join('')}</ul>`
      : '<p class="at-card-text">No approved fact matched.</p>';
  }
  if ('draft' in step && step.draft) {
    const preview = step.draft.length > DRAFT_PREVIEW ? `${step.draft.slice(0, DRAFT_PREVIEW).trimEnd()}…` : step.draft;
    html += `<div class="at-draft">${esc(preview)}</div>`;
    if (step.draft.length > DRAFT_PREVIEW) {
      html += `<details class="at-draft-more"><summary>Read the whole reply</summary><div class="at-draft full">${esc(step.draft)}</div></details>`;
    }
  }
  if ('reasons' in step && step.reasons && step.reasons.length) {
    html += `<p class="at-card-sub">Why</p><ul class="at-reasons">${step.reasons.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>`;
  }
  if ('action' in step && step.action) html += `<p class="at-card-text">${esc(step.action)}</p>`;
  if ('ms' in step) html += `<div class="at-card-time">Real time taken: <strong>${esc(duration(step.ms))}</strong></div>`;
  return html;
}

export function markCard(container: HTMLElement, role: CardRole, status: 'active' | 'done', step?: Step | Finale): void {
  const card = container.querySelector<HTMLElement>(`.at-card[data-role="${role}"]`);
  if (!card) return;
  card.classList.remove('is-waiting', 'is-active', 'is-done');
  card.classList.add(status === 'active' ? 'is-active' : 'is-done');
  card.querySelector('.at-card-body')!.innerHTML = status === 'active' || !step
    ? '<p class="at-working">Working<span class="at-dots"><i>.</i><i>.</i><i>.</i></span></p>'
    : body(step);
}

// ── Outreach ───────────────────────────────────────────────────

const DESTINATION: Record<string, string> = {
  doctors: 'Doctors', admissions: 'Admissions', later: 'Check back later', never: 'Never again',
};

function when(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export function renderOutreachCards(container: HTMLElement, team: Team, s: RoomState): void {
  const role = ROLES.find((r) => r.id === 'outreach')!;
  const likely = s.likely.length
    ? `<ol class="at-likely">${s.likely.map((l) => {
        const score = Math.max(0, Math.min(100, Math.round(Number(l.score) || 0)));
        return `
        <li><span class="at-likely-name">${esc(l.first_name)}${l.country ? ` <small>${esc(l.country)}</small>` : ''}</span>
          <span class="at-meter"><i style="--w:${score}%"></i></span>
          <b>${score}</b></li>`;
      }).join('')}</ol>
      <p class="at-card-text">The score is the outreach agent's own, with its reasons on each person in Outreach.</p>`
    : '<p class="at-card-text">No one on the list yet.</p>';
  const replies = s.replies.length
    ? `<ul class="at-replies">${s.replies.slice(0, 5).map((r) => `
        <li class="${r.urgent ? 'urgent' : ''}"><strong>${esc(r.first_name)}</strong> — ${esc(r.label)}
          <span>${r.destinations.filter((d) => d in DESTINATION).map((d) => `<em class="at-dest at-dest-${d}">${esc(DESTINATION[d])}</em>`).join(' ')} · ${esc(when(r.at))}</span></li>`).join('')}</ul>`
    : '<p class="at-card-text">Nobody has replied yet.</p>';

  container.innerHTML = `
    <article class="at-card is-done" data-role="outreach" style="--role:${colourOf(team, 'outreach')}">
      <div class="at-card-head">${head(team, 'outreach')}</div>
      <div class="at-card-body">
        <span class="at-how ${HOW_LABEL[role.how].cls}">${esc(HOW_LABEL[role.how].label)}</span>
        ${facts([
          ['Mode', !s.enabled ? 'Paused' : s.mode === 'review' ? 'Review — a person presses Send' : 'Automatic', s.mode === 'auto' ? 'warn' : 'ok'],
          ['Sending hours', `${String(s.window.start_hour).padStart(2, '0')}:00–${String(s.window.end_hour).padStart(2, '0')}:00 their time, Mon–Sat`],
          ['Written today', `${s.today.notes.used} of ${s.today.notes.limit}`, s.today.notes.used >= s.today.notes.limit ? 'warn' : ''],
          ['Sent today', String(s.sent_today)],
          ['Waiting for you', String(s.waiting_for_review), s.waiting_for_review ? 'warn' : 'ok'],
        ])}
        <p class="at-card-text">${esc(role.job)} The notes are fixed text in the house voice — not written by AI.</p>
      </div>
    </article>
    <article class="at-card is-done" style="--role:#2e8b57">
      <div class="at-card-body"><p class="at-card-sub">Most likely to come</p>${likely}</div>
    </article>
    <article class="at-card is-done" style="--role:#4757b0">
      <div class="at-card-body"><p class="at-card-sub">Latest replies, and where they went</p>${replies}</div>
    </article>`;
}
