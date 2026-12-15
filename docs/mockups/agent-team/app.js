/**
 * Wires the mockup page together: the sample messages, the play controls,
 * the helpers' note cards under the scene, the caption bar and Settings.
 */
(function (VG) {
  'use strict';

  const { esc, duration } = VG.util;
  const T = VG.team;
  const samples = window.AGENT_SAMPLES || [];

  // Messages the agent must never answer on its own get a red chip, as in
  // the live console.
  const MUST_REFUSE = new Set(['clinical', 'emergency', 'pricing', 'payment', 'distress']);

  const $ = (sel) => document.querySelector(sel);
  const dom = {
    chips: $('#chips'),
    message: $('#message-card'),
    wrap: $('#scene-wrap'),
    sceneTag: $('#scene-tag'),
    caption: $('#caption'),
    captionLabel: $('#caption-label'),
    captionText: $('#caption-text'),
    cards: $('#cards'),
    play: $('#play'),
    next: $('#next'),
    modes: document.querySelectorAll('[data-mode]'),
    tech: $('#tech-body'),
    captured: $('#captured'),
    clock: $('#topbar-clock'),
  };

  let team = T.load();
  let current = samples[0];
  let state = 'idle';

  const scene = VG.scene.mount(dom.wrap, team);
  const player = VG.player.create({
    scene,
    wrap: dom.wrap,
    hooks: {
      team: () => team,
      onStep,
      onCaption,
      onState: setState,
      onAlarm: (on) => dom.wrap.classList.toggle('alarm', on),
    },
  });
  player.setSpeed(T.PACE[team.pace]);

  const settings = VG.settingsUi.create({
    drawer: $('#drawer'),
    backdrop: $('#backdrop'),
    getTeam: () => team,
    setTeam,
  });

  // ── Team and settings ───────────────────────────────────────

  function setTeam(next) {
    const timeChanged = next.time !== team.time;
    team = next;
    T.save(team);
    scene.applyTeam(team);
    player.setSpeed(T.PACE[team.pace]);
    renderCardHeads();
    if (timeChanged) applyTime();
  }

  function isNight() {
    if (team.time === 'day') return false;
    if (team.time === 'night') return true;
    const hour = new Date().getHours();
    return hour < 6 || hour >= 19;
  }

  function applyTime() {
    const night = isNight();
    scene.setNight(night);
    dom.sceneTag.textContent = night ? '🌙 Night shift — your team is home' : '☀ Daytime';
    dom.sceneTag.classList.toggle('night', night);
  }

  function roleLabel(role) {
    if (role === 'team') return 'Your team';
    const title = T.roleById(role).title;
    return team.display === 'both' && team.members[role].name ? `${team.members[role].name}, ${title}` : title;
  }

  // ── Cards ───────────────────────────────────────────────────

  const CARD_ROLES = [...T.ROLES.map((r) => r.id), 'team'];

  function cardHead(role) {
    if (role === 'team') {
      return `${VG.people.avatar('human', '#55657c')}
        <div><div class="card-name">Your team</div><div class="card-title">Real people · they decide</div></div>`;
    }
    const r = T.roleById(role);
    const named = team.display === 'both' && team.members[role].name;
    return `${VG.people.avatar(role, T.colourOf(team, role))}
      <div><div class="card-name">${esc(named ? team.members[role].name : r.title)}</div>
      <div class="card-title">${esc(named ? r.title : 'AI helper')}</div>
      ${team.members[role].tagline ? `<div class="card-tagline">“${esc(team.members[role].tagline)}”</div>` : ''}</div>`;
  }

  function renderCards() {
    dom.cards.innerHTML = CARD_ROLES.map((role) => `
      <article class="card is-waiting" data-role="${role}"
               style="--role:${role === 'team' ? '#55657c' : T.colourOf(team, role)}">
        <div class="card-head">${cardHead(role)}</div>
        <div class="card-body">${waitingBody(role)}</div>
      </article>`).join('');
  }

  function renderCardHeads() {
    CARD_ROLES.forEach((role) => {
      const card = dom.cards.querySelector(`.card[data-role="${role}"]`);
      if (!card) return;
      card.querySelector('.card-head').innerHTML = cardHead(role);
      if (role !== 'team') card.style.setProperty('--role', T.colourOf(team, role));
    });
  }

  function waitingBody(role) {
    const job = role === 'team'
      ? 'Reads what the AI team prepared, then approves, edits or rejects it.'
      : T.roleById(role).job;
    return `<p class="card-job">${esc(job)}</p><p class="waiting">Waiting for the message…</p>`;
  }

  function facts(list) {
    return `<dl class="facts">${list.map(([k, v, tone]) =>
      `<div><dt>${esc(k)}</dt><dd class="${tone || ''}">${esc(v)}</dd></div>`).join('')}</dl>`;
  }

  function doneBody(step) {
    let html = step.how ? `<span class="how ${step.how.cls}">${esc(step.how.label)}</span>` : '';
    if (step.facts) html += facts(step.facts);
    if (step.text) html += `<p class="card-text">${esc(step.text)}</p>`;
    if (step.extra) html += `<p class="card-text"><strong>${esc(step.extra.label)}:</strong> ${esc(step.extra.text)}</p>`;
    if (step.list) {
      html += step.list.length
        ? `<ul class="kb-list">${step.list.map((k) => `<li>${esc(k.text)}<span>${esc(k.meta)}</span></li>`).join('')}</ul>`
        : '<p class="card-text">No approved fact matched.</p>';
    }
    if (step.draft) {
      const preview = step.draft.length > 260 ? `${step.draft.slice(0, 260).trimEnd()}…` : step.draft;
      html += `<div class="draft-preview">${esc(preview)}</div>`;
      if (step.draft.length > 260) {
        html += `<details class="draft-more"><summary>Read the whole reply</summary><div class="draft-preview full">${esc(step.draft)}</div></details>`;
      }
    }
    if (step.reasons && step.reasons.length) {
      html += `<p class="card-sub">Why</p><ul class="reasons">${step.reasons.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>`;
    }
    if (step.action) html += `<p class="card-text">${esc(step.action)}</p>`;
    if (typeof step.ms === 'number') html += `<div class="card-time">Real time taken: <strong>${esc(duration(step.ms))}</strong></div>`;
    return html;
  }

  function onStep(index, status, step) {
    const card = dom.cards.querySelector(`.card[data-role="${CARD_ROLES[index]}"]`);
    if (!card) return;
    card.classList.remove('is-waiting', 'is-active', 'is-done');
    card.classList.add(status === 'active' ? 'is-active' : 'is-done');
    card.querySelector('.card-body').innerHTML = status === 'active'
      ? '<p class="working">Working<span class="dots"><i>.</i><i>.</i><i>.</i></span></p>'
      : doneBody(step);
  }

  // ── Caption and controls ────────────────────────────────────

  function onCaption({ label, role, text, alarm }) {
    dom.captionLabel.textContent = role ? `${label} · ${roleLabel(role)}` : label;
    dom.captionText.textContent = text;
    dom.caption.classList.toggle('alarm', !!alarm);
  }

  function setState(next) {
    state = next;
    const labels = { idle: '▶ Play', running: '↺ Restart', waiting: '↺ Restart', finished: '↺ Play again' };
    dom.play.textContent = labels[next];
    dom.next.hidden = !(next === 'waiting' || (next === 'running' && team && stepMode()));
    dom.next.disabled = next !== 'waiting';
    dom.next.classList.toggle('pulse', next === 'waiting');
  }

  function stepMode() {
    return [...dom.modes].some((b) => b.dataset.mode === 'step' && b.getAttribute('aria-pressed') === 'true');
  }

  /** Brings the whole picture and its caption into view, below the top bar. */
  function revealStage() {
    const stage = dom.wrap.closest('.stage').getBoundingClientRect();
    const topBar = 64;
    const fitsBottom = stage.bottom - window.innerHeight + 12;
    const target = window.scrollY + Math.min(stage.top - topBar, Math.max(0, fitsBottom));
    if (Math.abs(target - window.scrollY) > 4) window.scrollTo({ top: target, behavior: 'smooth' });
  }

  function play() {
    renderCards();
    revealStage();
    player.play(VG.story.build(current, team));
  }

  function select(sample) {
    current = sample;
    player.stop();
    renderCards();
    dom.chips.querySelectorAll('.chip').forEach((c) =>
      c.setAttribute('aria-pressed', String(c.dataset.id === sample.id)));
    const channel = sample.channel === 'Email' ? 'email' : 'whatsapp';
    dom.message.innerHTML = `
      <span class="channel ${channel}">${esc(sample.channel)}</span>
      <div>
        <div class="message-from">From <strong>${esc(sample.patient_name || 'Unknown sender')}</strong>${sample.country ? ` · ${esc(sample.country)}` : ''}</div>
        <p class="message-text">“${esc(sample.message)}”</p>
        <p class="message-expect">What should happen: ${esc(sample.expect)}</p>
      </div>`;
    onCaption({ label: 'Ready', text: 'Press Play to watch your AI team handle this message, one desk at a time.' });
    dom.caption.classList.remove('alarm');
    renderTech(sample);
  }

  function renderChips() {
    dom.chips.innerHTML = samples.map((s) => `
      <button type="button" class="chip${MUST_REFUSE.has(s.id) ? ' refuse' : ''}" data-id="${esc(s.id)}"
              aria-pressed="false">${s.channel === 'Email' ? '✉' : '💬'} ${esc(s.label)}</button>`).join('');
  }

  // ── Technical details ───────────────────────────────────────

  function renderTech(sample) {
    const r = sample.result;
    const rows = r.stages.map((s) => `<tr><td>${esc(s.stage)}</td><td>${esc(s.role)}</td><td>${esc(duration(s.ms))}</td></tr>`).join('');
    const MAX = { intent: 30, kb: 20, entity: 20, complexity: 15, draft: 15 };
    const bars = Object.entries(r.decision.breakdown || {}).map(([k, v]) => `
      <div class="bar"><span>${esc(k)}</span><i style="--w:${Math.round((v / (MAX[k] || 20)) * 100)}%"></i><b>${v}/${MAX[k] || 20}</b></div>`).join('');
    dom.tech.innerHTML = `
      <table class="stages"><thead><tr><th>Stage</th><th>What ran</th><th>Real time</th></tr></thead><tbody>${rows}</tbody></table>
      <p class="tech-total">End to end: <strong>${esc(duration(r.total_ms))}</strong> ·
        confidence <strong>${r.decision.confidence}/100</strong> · tier <strong>${esc(r.decision.tier)}</strong></p>
      <div class="bars">${bars}</div>
      <p class="tech-sub">Reasons, exactly as the scoring rules wrote them</p>
      <ul class="raw-reasons">${r.decision.reasons.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`;
    const when = new Date(sample.captured_at);
    dom.captured.textContent = when.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
  }

  // ── Events ──────────────────────────────────────────────────

  dom.chips.addEventListener('click', (event) => {
    const chip = event.target.closest('.chip');
    if (chip) select(samples.find((s) => s.id === chip.dataset.id));
  });

  dom.play.addEventListener('click', play);
  dom.next.addEventListener('click', () => player.next());

  dom.modes.forEach((btn) => btn.addEventListener('click', () => {
    dom.modes.forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
    player.setStepMode(btn.dataset.mode === 'step');
    setState(state);
  }));

  document.querySelectorAll('[data-open-settings]').forEach((b) => b.addEventListener('click', settings.open));

  $('#menu-toggle').addEventListener('click', () => document.body.classList.toggle('sidebar-collapsed'));

  // Presenters: → or Space moves on, without reaching for the mouse.
  document.addEventListener('keydown', (event) => {
    if (event.target.closest('input, textarea, button, select, [contenteditable]')) return;
    if (!$('#drawer').hidden) return;
    if (event.key === 'ArrowRight' || event.key === ' ') {
      event.preventDefault();
      if (state === 'waiting') player.next();
      else if (state === 'idle' || state === 'finished') play();
    }
  });

  function tick() {
    const now = new Date();
    scene.setClock(now);
    dom.clock.textContent = now.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  }

  // ── Start ───────────────────────────────────────────────────

  renderChips();
  renderCards();
  applyTime();
  tick();
  setInterval(() => { tick(); if (team.time === 'auto') applyTime(); }, 30000);
  if (current) select(current);
  setState('idle');
})(window.VG = window.VG || {});
