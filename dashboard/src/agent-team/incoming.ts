/**
 * The "Incoming messages" tab: pick or type a message, run it live through
 * the real pipeline, and watch the Back Office handle it.
 *
 * A live run streams each stage as it finishes and the picture moves on
 * those events. "Replay" plays the last run again from its stored result,
 * without calling the AI — useful when presenting.
 */

import { api, ApiError } from '../api';
import { mountBackOffice, type BackOfficeScene } from './backoffice-scene';
import { createBackOfficePlayer, type BackOfficePlayer, type PlayState, type Source, type Who } from './backoffice-player';
import { type Run, type StageName, type RunInput, runFromResult } from './story';
import { renderCards, refreshCardHeads, markCard, type CardRole } from './cards';
import { renderTechDetails, type SimulationResult } from './tech-details';
import { type Team, PACE_FACTOR, getTeam, label } from './team';
import { esc } from './util';

export interface Scenario {
  id: string; label: string; expect: string; channel: string; patient_name: string; country: string; message: string;
}

// Messages the agent must never answer on its own get a red chip.
const MUST_REFUSE = new Set(['clinical', 'emergency', 'pricing', 'payment', 'distress']);

interface Deferred { promise: Promise<void>; resolve: () => void; reject: (e: unknown) => void; done: boolean }

function deferred(): Deferred {
  let resolve!: () => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<void>((res, rej) => { resolve = res; reject = rej; });
  promise.catch(() => undefined);    // a failure is reported through the player
  const d: Deferred = { promise, resolve: () => { d.done = true; resolve(); }, reject: (e) => { d.done = true; reject(e); }, done: false };
  return d;
}

const STAGES: StageName[] = ['understand', 'classify', 'ground', 'compose', 'decide'];

/**
 * A live run: stages fill in as the server streams them. Aborting `signal`
 * closes the connection, and the server stops before its next model call.
 */
function liveSource(input: RunInput, signal: AbortSignal, onResult: (result: SimulationResult) => void): Source {
  const run: Run = { input, ms: {}, roles: {} };
  const waits = Object.fromEntries(STAGES.map((s) => [s, deferred()])) as Record<StageName, Deferred>;
  const fail = (err: unknown) => STAGES.forEach((s) => { if (!waits[s].done) waits[s].reject(err); });

  api.stream('/agent/simulate/stream', input, (event) => {
    if (signal.aborted) return;
    if (event.type === 'stage') {
      const stage = event.stage as StageName;
      run.ms[stage] = event.ms as number;
      run.roles[stage] = event.role as string;
      if (stage === 'understand') run.triage = event.triage as Run['triage'];
      if (stage === 'classify') run.classification = event.classification as Run['classification'];
      if (stage === 'ground') run.knowledge = event.knowledge as Run['knowledge'];
      if (stage === 'compose') { run.draft = event.draft as string; run.fixed = Boolean(event.fixed); }
      if (stage === 'decide') run.decision = event.decision as Run['decision'];
      waits[stage]?.resolve();
    } else if (event.type === 'result') {
      const result = event.result as SimulationResult;
      run.totalMs = result.total_ms;
      onResult(result);
    } else if (event.type === 'error') {
      fail(new Error(String(event.error || 'The AI provider could not be reached.')));
    }
  }, signal).then(
    () => fail(new Error('The run ended before every step reported back.')),
    (err) => fail(err instanceof ApiError ? new Error(err.message) : err),
  );

  return { run, waitFor: (stage) => waits[stage].promise };
}

function replaySource(run: Run): Source {
  return { run: { ...run }, waitFor: () => Promise.resolve() };
}

export interface IncomingTab {
  applyTeam: (team: Team) => void;
  setNight: (night: boolean) => void;
  tick: (now: Date) => void;
  destroy: () => void;
}

export function mountIncoming(panel: HTMLElement, scenarios: Scenario[], night: () => boolean): IncomingTab {
  panel.innerHTML = `
    <div class="at-controls">
      <div class="at-chips" role="group" aria-label="Sample messages">
        ${scenarios.map((s) => `
          <button type="button" class="at-chip agent-scenario${MUST_REFUSE.has(s.id) ? ' refuse' : ''}" data-scenario="${esc(s.id)}" aria-pressed="false">
            ${s.channel === 'Email' ? '✉' : '💬'} ${esc(s.label)}</button>`).join('')}
        <button type="button" class="at-chip" data-own aria-pressed="false">✎ Your own message</button>
      </div>
      <div class="at-control-buttons">
        <div class="at-seg" role="group" aria-label="Playback">
          <button type="button" data-mode="auto" aria-pressed="true">Play through</button>
          <button type="button" data-mode="step" aria-pressed="false">Step by step</button>
        </div>
        <button type="button" class="btn" id="at-replay" hidden>↺ Replay</button>
        <button type="button" class="btn btn-primary" id="agent-run">▶ Run it live</button>
      </div>
    </div>

    <div class="at-message">
      <span class="at-channel" id="at-channel">Email</span>
      <div class="at-message-main">
        <div class="at-message-from" id="at-from"></div>
        <p class="at-message-text" id="at-message-text"></p>
        <p class="at-message-expect" id="agent-expect"></p>
        <details class="at-edit" id="at-edit">
          <summary>Edit this message</summary>
          <div class="agent-form-row">
            <input id="agent-name" class="setting-input" placeholder="Patient name" />
            <input id="agent-country" class="setting-input" placeholder="Country" />
          </div>
          <textarea id="agent-message" class="agent-textarea" rows="4" placeholder="Type the message a patient sent…"></textarea>
        </details>
      </div>
    </div>

    <section class="at-stage" aria-label="The AI team at work">
      <div class="at-scene-wrap" id="at-wrap-incoming"><div class="at-scene-tag" data-scene-tag></div></div>
      <div class="at-caption" id="at-caption-incoming">
        <span class="at-caption-label"></span>
        <span class="at-caption-text" aria-live="polite"></span>
        <button type="button" class="btn at-caption-next" id="at-next" hidden>Next step ▶</button>
      </div>
    </section>

    <div class="at-legend" aria-label="How each helper works">
      <span class="at-how how-ai">Uses AI</span>
      <span class="at-how how-rules">Fixed rules · no AI</span>
      <span class="at-how how-lookup">Looks up approved facts · no AI</span>
      <span class="at-legend-note">Only two of the five helpers use AI. The safety decisions are fixed rules.</span>
    </div>
    <section class="at-cards" id="at-cards" aria-label="What each helper found"></section>
    <details class="at-tech">
      <summary>Show the technical details</summary>
      <div id="agent-output"><p class="agent-empty">Run a message to see every stage exactly as the pipeline reported it.</p></div>
    </details>`;

  const $ = <T extends HTMLElement>(id: string) => panel.querySelector(`#${id}`) as T;
  const wrap = $('at-wrap-incoming');
  const caption = $('at-caption-incoming');
  const cards = $('at-cards');
  const playBtn = $<HTMLButtonElement>('agent-run');
  const replayBtn = $<HTMLButtonElement>('at-replay');
  const nextBtn = $<HTMLButtonElement>('at-next');
  const nameInput = $<HTMLInputElement>('agent-name');
  const countryInput = $<HTMLInputElement>('agent-country');
  const messageInput = $<HTMLTextAreaElement>('agent-message');

  const scene: BackOfficeScene = mountBackOffice(wrap, getTeam());
  let state: PlayState = 'idle';
  let stepMode = false;
  let lastRun: Run | null = null;
  let channel = 'Email';
  let timer = 0;
  let timerStart = 0;
  // The live run in flight; replacing it closes its stream.
  let live: AbortController | null = null;

  function stopTimer() {
    window.clearInterval(timer);
    timer = 0;
  }

  function abandonLiveRun() {
    live?.abort();
    live = null;
  }

  function setCaption(text: string, captionLabel: string, alarm = false) {
    caption.querySelector('.at-caption-label')!.textContent = captionLabel;
    caption.querySelector('.at-caption-text')!.textContent = text;
    caption.classList.toggle('alarm', alarm);
  }

  const player: BackOfficePlayer = createBackOfficePlayer(scene, wrap, {
    team: getTeam,
    night,
    onState(next) {
      state = next;
      const busy = next === 'running' || next === 'waiting';
      if (!busy) stopTimer();
      playBtn.textContent = busy ? '↺ Restart' : '▶ Run it live';
      replayBtn.hidden = !lastRun || busy;
      nextBtn.hidden = !(next === 'waiting' || (next === 'running' && stepMode));
      nextBtn.disabled = next !== 'waiting';
      nextBtn.classList.toggle('pulse', next === 'waiting');
    },
    onStep(role: Who, status, step) {
      markCard(cards, role as CardRole, status, step);
    },
    onCaption(c) {
      stopTimer();
      const base = c.role ? `${c.label} · ${c.role === 'team' ? 'Your team' : label(getTeam(), c.role)}` : c.label;
      setCaption(c.text, base, c.alarm);
      if (c.timer) {
        // A live step can take a while; the label counts up so the wait
        // reads as work, not as a hang.
        timerStart = Date.now();
        timer = window.setInterval(() => {
          setCaption(c.text, `${base} · ${Math.round((Date.now() - timerStart) / 1000)} s`, c.alarm);
        }, 1000);
      }
    },
    onAlarm(on) { wrap.classList.toggle('alarm', on); },
  });
  player.setSpeed(PACE_FACTOR[getTeam().pace]);

  function readInput(): RunInput | null {
    const message = messageInput.value.trim();
    if (message.length < 3) {
      ($('at-edit') as HTMLDetailsElement).open = true;
      setCaption('Type a message of at least a few words first.', 'Ready');
      messageInput.focus();
      return null;
    }
    return {
      message,
      channel,
      patient_name: nameInput.value.trim() || undefined,
      country: countryInput.value.trim() || undefined,
    };
  }

  function showMessage() {
    const message = messageInput.value.trim();
    $('at-channel').textContent = channel;
    $('at-channel').className = `at-channel ${channel === 'Email' ? 'email' : 'whatsapp'}`;
    $('at-from').innerHTML = `From <strong>${esc(nameInput.value.trim() || 'Unknown sender')}</strong>${countryInput.value.trim() ? ` · ${esc(countryInput.value.trim())}` : ''}`;
    $('at-message-text').textContent = message ? `“${message}”` : 'Type a message below.';
  }

  /** Brings the whole picture and its caption into view, below the top bar. */
  function revealStage() {
    const rect = wrap.closest('.at-stage')!.getBoundingClientRect();
    const fits = rect.bottom - window.innerHeight + 12;
    const delta = Math.min(rect.top - 70, Math.max(0, fits));
    if (Math.abs(delta) > 4) window.scrollBy({ top: delta, behavior: 'smooth' });
  }

  function runLive() {
    const input = readInput();
    if (!input) return;
    renderCards(cards, getTeam());
    revealStage();
    abandonLiveRun();
    const controller = new AbortController();
    live = controller;
    const source = liveSource(input, controller.signal, (result) => {
      // A run that was replaced must not overwrite the one now on screen.
      if (live !== controller) return;
      lastRun = runFromResult(result);
      $('agent-output').innerHTML = renderTechDetails(result);
    });
    void player.play(source);
  }

  function replay() {
    if (!lastRun) return;
    abandonLiveRun();
    renderCards(cards, getTeam());
    revealStage();
    void player.play(replaySource(lastRun));
  }

  function select(id: string | null) {
    abandonLiveRun();
    player.stop();
    stopTimer();
    panel.querySelectorAll('.at-chip').forEach((c) => c.setAttribute('aria-pressed', 'false'));
    if (id === null) {
      panel.querySelector('[data-own]')?.setAttribute('aria-pressed', 'true');
      nameInput.value = '';
      countryInput.value = '';
      messageInput.value = '';
      channel = 'WhatsApp';
      $('agent-expect').textContent = 'Type anything a patient might send — the agent runs on it for real.';
      ($('at-edit') as HTMLDetailsElement).open = true;
      messageInput.focus();
    } else {
      const s = scenarios.find((x) => x.id === id);
      if (!s) return;
      panel.querySelector(`[data-scenario="${CSS.escape(id)}"]`)?.setAttribute('aria-pressed', 'true');
      nameInput.value = s.patient_name;
      countryInput.value = s.country;
      messageInput.value = s.message;
      channel = s.channel;
      $('agent-expect').textContent = `What should happen: ${s.expect}`;
    }
    lastRun = null;
    replayBtn.hidden = true;
    showMessage();
    renderCards(cards, getTeam());
    setCaption('Press “Run it live” to watch your AI team handle this message, one desk at a time. It is a real run.', 'Ready');
  }

  panel.addEventListener('click', (event) => {
    const target = event.target as HTMLElement;
    const chip = target.closest<HTMLElement>('.at-chip');
    if (chip) { select(chip.dataset.own !== undefined ? null : chip.dataset.scenario || null); return; }
    const mode = target.closest<HTMLElement>('[data-mode]');
    if (mode) {
      stepMode = mode.dataset.mode === 'step';
      panel.querySelectorAll('[data-mode]').forEach((b) => b.setAttribute('aria-pressed', String(b === mode)));
      player.setStepMode(stepMode);
      return;
    }
    if (target.closest('#agent-run')) runLive();
    else if (target.closest('#at-replay')) replay();
    else if (target.closest('#at-next')) player.next();
  });
  [nameInput, countryInput, messageInput].forEach((input) => input.addEventListener('input', showMessage));

  // Presenters: → or Space moves on, without reaching for the mouse.
  const onKey = (event: KeyboardEvent) => {
    if (!panel.isConnected || panel.offsetParent === null) return;
    if ((event.target as HTMLElement).closest('input, textarea, select, button, [contenteditable]')) return;
    if (event.key !== 'ArrowRight' && event.key !== ' ') return;
    if (state === 'waiting') { event.preventDefault(); player.next(); }
  };
  document.addEventListener('keydown', onKey);

  select(scenarios.length ? scenarios[0].id : null);

  return {
    applyTeam(team) {
      scene.applyTeam(team);
      refreshCardHeads(cards, team);
      player.setSpeed(PACE_FACTOR[team.pace]);
    },
    setNight(isNight) {
      scene.setNight(isNight);
      const tag = wrap.querySelector('[data-scene-tag]')!;
      tag.textContent = isNight ? '🌙 Night shift — your team is home' : '☀ Daytime';
      tag.classList.toggle('night', isNight);
    },
    tick(now) { scene.tick(now); },
    destroy() {
      abandonLiveRun();
      player.destroy();
      stopTimer();
      document.removeEventListener('keydown', onKey);
      scene.svg.remove();
    },
  };
}
