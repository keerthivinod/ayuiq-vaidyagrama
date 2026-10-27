/**
 * Outreach panels: one person's whole story, adding a list, and the pace.
 *
 * One modal at a time, built on the console's existing .modal styles.
 */

import {
  outreachApi, describeError, escapeHtml, initialsOf, stepOf, when, trackTag, stagePill,
  channelIcon, meter, detailChips, categoryChip, place,
  type OutreachDeps, type OutreachMessage, type OutreachSettings,
} from './outreach-shared';

type Done = () => Promise<void>;

function openModal(html: string, wide = false): HTMLElement {
  closeModal();
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay or-modal';
  overlay.id = 'or-modal';
  overlay.innerHTML = `<div class="modal ${wide ? 'or-modal-wide' : ''}" role="dialog" aria-modal="true">
    <button class="modal-close" data-close aria-label="Close">✕</button>${html}</div>`;
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay || (e.target as HTMLElement).closest('[data-close]')) closeModal();
  });
  document.body.appendChild(overlay);
  document.addEventListener('keydown', escToClose);
  overlay.querySelector<HTMLElement>('textarea, input, select, button:not([data-close])')?.focus();
  return overlay;
}

function escToClose(e: KeyboardEvent): void {
  if (e.key === 'Escape') closeModal();
}

function closeModal(): void {
  document.getElementById('or-modal')?.remove();
  document.removeEventListener('keydown', escToClose);
}

async function busy(button: HTMLButtonElement, deps: OutreachDeps, work: () => Promise<void>): Promise<void> {
  const label = button.textContent;
  button.disabled = true;
  button.textContent = 'Working…';
  try {
    await work();
  } catch (err) {
    deps.toast(describeError(err), 'error');
  } finally {
    button.disabled = false;
    button.textContent = label;
  }
}

// ── One person ──────────────────────────────────────────────

const OUT_STATUS: Record<string, string> = {
  pending_review: 'Waiting for review', sent: 'Sent', simulated: 'Sent (demo)', failed: 'Failed',
  skipped: 'Not sent', sending: 'Sending',
};

function timelineItem(m: OutreachMessage): string {
  if (m.direction === 'in') {
    return `
      <li class="or-tl-item or-tl-in">
        <div class="or-tl-when">${escapeHtml(when(m.created_at))} · they wrote</div>
        <blockquote class="or-quote">${escapeHtml(m.body)}</blockquote>
        <div class="or-reply-read">${categoryChip(m.analysis)}</div>
      </li>`;
  }
  return `
    <li class="or-tl-item or-tl-out or-tl-${escapeHtml(m.status)}">
      <div class="or-tl-when">${escapeHtml(when(m.sent_at || m.created_at))} · ${escapeHtml(stepOf(m))} ${channelIcon(m.channel)}
        <span class="or-tl-status">${escapeHtml(OUT_STATUS[m.status] || m.status)}${m.error ? ` — ${escapeHtml(m.error)}` : ''}</span></div>
      <details><summary>Read the note</summary><pre class="or-note-read">${escapeHtml(m.body)}</pre></details>
    </li>`;
}

export async function openContactPanel(id: string, deps: OutreachDeps, done: Done): Promise<void> {
  const overlay = openModal('<div class="or-loading">Loading…</div>', true);
  let data;
  try {
    data = await outreachApi.contact(id);
  } catch (err) {
    overlay.querySelector('.modal')!.innerHTML += `<p class="or-empty">${escapeHtml(describeError(err))}</p>`;
    return;
  }
  const { contact: c, messages } = data;
  const caseId = c.reply_case_id || c.case_id;
  const canResume = ['paused', 'held', 'skipped'].includes(c.stage);
  const canPause = ['queued', 'active', 'snoozed', 'held'].includes(c.stage);

  overlay.querySelector('.modal')!.innerHTML = `
    <button class="modal-close" data-close aria-label="Close">✕</button>
    <header class="or-panel-head">
      <div class="or-avatar or-avatar-lg">${escapeHtml(initialsOf(c.name))}</div>
      <div>
        <h3>${escapeHtml(c.name || 'Unnamed')}</h3>
        <div class="or-panel-sub">${place(c)} ${trackTag(c.track)} ${stagePill(c.stage)}</div>
      </div>
    </header>
    ${c.hold_reason ? `<div class="or-banner">${escapeHtml(c.hold_reason)}</div>` : ''}
    <div class="or-panel-grid">
      <dl class="or-facts">
        <dt>Email</dt><dd>${escapeHtml(c.email || '—')}</dd>
        <dt>Phone</dt><dd>${escapeHtml(c.phone || '—')}</dd>
        <dt>WhatsApp</dt><dd>${c.whatsapp_opt_in ? 'Agreed to hear from us' : 'Not agreed — email only'}</dd>
        <dt>How we know them</dt><dd>${escapeHtml(c.source || c.source_kind.replace(/_/g, ' '))}</dd>
        ${c.condition_hint ? `<dt>Health</dt><dd>${escapeHtml(c.condition_hint)}</dd>` : ''}
        ${c.vaidya_name ? `<dt>Vaidya</dt><dd>${escapeHtml(c.vaidya_name)}</dd>` : ''}
        <dt>Next note</dt><dd>${c.next_due_at ? escapeHtml(when(c.next_due_at, { future: true })) : '—'}</dd>
      </dl>
      <div>${c.track === 'prospect' ? meter(c, { reasons: true }) : ''}${detailChips(c.details)}</div>
    </div>

    <h4 class="or-panel-title">Every note, both ways</h4>
    <ol class="or-timeline">${messages.length ? messages.map(timelineItem).join('') : '<li class="or-quiet">Not written to yet.</li>'}</ol>

    ${c.stage === 'opted_out' ? '' : `
    <h4 class="or-panel-title">They replied somewhere else?</h4>
    <p class="or-fineprint">Paste a reply that came by phone, personal email or in person. It is read the same way — the sequence stops, and it is routed to the doctors or admissions.</p>
    <textarea class="or-note" id="or-reply-text" rows="3" placeholder="What they said…"></textarea>
    <div class="or-card-actions"><button class="btn btn-primary btn-sm" data-panel="reply">Read & route this reply</button></div>
    <div id="or-reply-result"></div>`}

    <footer class="or-panel-actions">
      ${caseId ? '<button class="btn btn-sm" data-panel="case">Open case</button>' : ''}
      ${canPause ? '<button class="btn btn-sm" data-panel="pause">Pause</button>' : ''}
      ${canResume ? '<button class="btn btn-sm" data-panel="resume">Resume</button>' : ''}
      ${c.stage !== 'opted_out' ? '<button class="btn btn-sm or-danger" data-panel="opt-out">Never write again</button>' : ''}
    </footer>`;

  overlay.addEventListener('click', (e) => {
    const el = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-panel]');
    if (!el) return;
    const action = el.dataset.panel;
    if (action === 'case' && caseId) { closeModal(); deps.openCase(caseId); return; }
    if (action === 'opt-out' && el.dataset.confirm !== 'yes') {
      el.dataset.confirm = 'yes';
      el.textContent = 'Click again to confirm — this is permanent';
      return;
    }
    void busy(el, deps, async () => {
      if (action === 'reply') {
        const text = (overlay.querySelector('#or-reply-text') as HTMLTextAreaElement).value.trim();
        if (!text) { deps.toast('Paste what they said first.', 'warning'); return; }
        const result = await outreachApi.reply(c.id, text);
        overlay.querySelector('#or-reply-result')!.innerHTML = `
          <div class="or-routed">${categoryChip(result.analysis)}<ul>${result.routed.map((r) => `<li>${escapeHtml(r)}</li>`).join('')}</ul></div>`;
        deps.toast(result.analysis.needs_doctor ? 'Reply routed — doctors alerted.' : 'Reply read and routed.');
        await done();
        return;
      }
      await outreachApi.control(c.id, action as 'pause' | 'resume' | 'opt-out');
      deps.toast(action === 'opt-out' ? 'They will never be written to again.' : action === 'pause' ? 'Paused.' : 'Resumed — their next note is due now.');
      closeModal();
      await done();
    });
  });
}

// ── Adding a list ───────────────────────────────────────────

const EXAMPLE = 'name,email,phone,country,condition,whatsapp_opt_in\nMargaret Ellis,margaret@example.co.uk,+44 7700 900123,United Kingdom,Psoriasis,no\nLakshmi Iyer,,98450 12345,India,Back pain,yes';

export function openImportPanel(deps: OutreachDeps, done: Done): void {
  const overlay = openModal(`
    <h3 class="or-panel-heading">Add contacts</h3>
    <p class="or-fineprint">Paste from a spreadsheet, or choose a CSV file. Columns can be in any order; the first line names them. Every row needs an email or a phone.</p>
    <div class="or-form">
      <label class="or-field or-field-wide">
        <span>The list</span>
        <textarea id="or-csv" rows="8" spellcheck="false" placeholder="${escapeHtml(EXAMPLE)}"></textarea>
      </label>
      <label class="or-field"><span>…or a file</span><input type="file" id="or-file" accept=".csv,.txt,text/csv" /></label>
      <label class="or-field">
        <span>How these people know us</span>
        <select id="or-kind" class="filter-select">
          <option value="past_enquiry">They enquired before</option>
          <option value="past_patient">They stayed with us</option>
          <option value="event">We met at an event</option>
          <option value="referral">Someone referred them</option>
        </select>
      </label>
      <label class="or-field or-field-wide"><span>Where from (optional — used in the first note)</span>
        <input id="or-source" class="search-input" placeholder="e.g. the Ayurveda evening in London" /></label>
      <label class="or-check or-field-wide">
        <input type="checkbox" id="or-consent" />
        <span>Everyone on this list has been in touch with vaidyagrama before, or agreed to hear from us. People marked
        <code>whatsapp_opt_in = yes</code> agreed to WhatsApp; everyone else is written to by email only.</span>
      </label>
    </div>
    <div id="or-import-result"></div>
    <div class="or-panel-actions"><button class="btn btn-primary btn-sm" data-import>Add to outreach</button></div>`);

  overlay.querySelector<HTMLInputElement>('#or-file')!.addEventListener('change', async (e) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (file) (overlay.querySelector('#or-csv') as HTMLTextAreaElement).value = await file.text();
  });

  overlay.querySelector<HTMLButtonElement>('[data-import]')!.addEventListener('click', (e) => {
    const button = e.currentTarget as HTMLButtonElement;
    const csv = (overlay.querySelector('#or-csv') as HTMLTextAreaElement).value;
    const consent = (overlay.querySelector('#or-consent') as HTMLInputElement).checked;
    if (!csv.trim()) { deps.toast('Paste a list or choose a file first.', 'warning'); return; }
    if (!consent) { deps.toast('Please confirm these people have been in touch with us.', 'warning'); return; }

    void busy(button, deps, async () => {
      const result = await outreachApi.importList({
        csv,
        source_kind: (overlay.querySelector('#or-kind') as HTMLSelectElement).value,
        source: (overlay.querySelector('#or-source') as HTMLInputElement).value,
        consent_confirmed: true,
      });
      const lines = [
        `<li><strong>${result.created}</strong> added — their first notes will be written in the next round</li>`,
        result.already_known ? `<li>${result.already_known} already on the list</li>` : '',
        result.in_conversation ? `<li>${result.in_conversation} already talking to the team — left to them</li>` : '',
        result.opted_out_before ? `<li>${result.opted_out_before} asked us before not to write — left alone</li>` : '',
      ].join('');
      const invalid = result.invalid.length
        ? `<details class="or-invalid"><summary>${result.invalid.length} row${result.invalid.length > 1 ? 's' : ''} could not be used</summary>
            <ul>${result.invalid.slice(0, 50).map((i) => `<li>Row ${i.row}: ${escapeHtml(i.reason)}</li>`).join('')}</ul></details>`
        : '';
      overlay.querySelector('#or-import-result')!.innerHTML = `<div class="or-routed"><ul>${lines}</ul>${invalid}</div>`;
      deps.toast(`${result.created} contact${result.created === 1 ? '' : 's'} added.`);
      await done();
    });
  });
}

// ── Pace & limits ───────────────────────────────────────────

export function openSettingsPanel(settings: OutreachSettings, deps: OutreachDeps, done: Done): void {
  const num = (key: keyof OutreachSettings, label: string, hint: string) => `
    <label class="or-field"><span>${label}</span>
      <input type="number" class="search-input" data-key="${key}" value="${settings[key]}" min="0" />
      <small>${hint}</small></label>`;

  const overlay = openModal(`
    <h3 class="or-panel-heading">Pace & limits</h3>
    <div class="or-form">
      <label class="or-check or-field-wide"><input type="checkbox" id="or-enabled" ${settings.enabled ? 'checked' : ''} />
        <span>Outreach is on. Switch off to stop all notes at once — replies are still read and routed.</span></label>
      <fieldset class="or-field-wide or-radios">
        <legend>Who presses Send</legend>
        <label><input type="radio" name="or-mode" value="review" ${settings.mode === 'review' ? 'checked' : ''} />
          <span><strong>A person, every time</strong> — notes wait in "Waiting for you". Recommended while the team gets to know the agent.</span></label>
        <label><input type="radio" name="or-mode" value="auto" ${settings.mode === 'auto' ? 'checked' : ''} />
          <span><strong>The agent</strong> — notes go by themselves, within the limits below.</span></label>
      </fieldset>
      ${num('daily_total_limit', 'Notes per day, in all', 'Hard limit across email & WhatsApp')}
      ${num('daily_new_limit', 'First notes per day', 'To people never written to before')}
      ${num('whatsapp_daily_limit', 'WhatsApp notes per day', 'Keeps the business number in good standing')}
      ${num('min_days_between', 'Days between notes', 'Never closer than this to one person')}
      ${num('window_start_hour', 'Earliest hour', 'In the recipient\'s own time')}
      ${num('window_end_hour', 'Latest hour', 'Nothing is written on Sundays')}
    </div>
    <div class="or-panel-actions"><button class="btn btn-primary btn-sm" data-save>Save</button></div>`);

  overlay.querySelector<HTMLButtonElement>('[data-save]')!.addEventListener('click', (e) => {
    const patch: Record<string, unknown> = {
      enabled: (overlay.querySelector('#or-enabled') as HTMLInputElement).checked,
      mode: (overlay.querySelector('input[name="or-mode"]:checked') as HTMLInputElement)?.value,
    };
    overlay.querySelectorAll<HTMLInputElement>('input[data-key]').forEach((input) => { patch[input.dataset.key!] = input.value; });
    void busy(e.currentTarget as HTMLButtonElement, deps, async () => {
      await outreachApi.saveSettings(patch as Partial<OutreachSettings>);
      deps.toast('Saved.');
      closeModal();
      await done();
    });
  });
}
