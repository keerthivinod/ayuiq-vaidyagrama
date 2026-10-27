/**
 * Plays one message through the Back Office, a helper at a time.
 *
 * Live: each helper keeps working until the agent reports that stage — the
 * Writer types for exactly as long as the real draft takes. Replay: the
 * same run again from its stored result, without calling the AI.
 *
 * Runs are cancellable. Picking another message or pressing Restart cancels
 * the run in flight, and every wait and tween checks for that.
 */

import { G } from './scene-art';
import { type BackOfficeScene, type DeskRole, BAYS } from './backoffice-scene';
import { GAUGE_Y } from './backoffice-props';
import {
  type Run, type Step, type StageName, type Finale, STAGE_OF,
  buildStep, workingCaption, introCaption, buildFinale,
} from './story';
import { type Team, colourOf, nameOf } from './team';
import { esc, toPercent } from './util';
import * as kit from './anim';
import { type Token, type Point, CANCELLED, ease, bound, newToken } from './anim';

export type PlayState = 'idle' | 'running' | 'waiting' | 'finished' | 'failed';
export type Who = DeskRole | 'team';

export interface Caption { label: string; role?: Who; text: string; alarm?: boolean; timer?: boolean }

export interface Hooks {
  team: () => Team;
  night: () => boolean;
  onState: (state: PlayState) => void;
  onStep: (role: Who, status: 'active' | 'done', step?: Step | Finale) => void;
  onCaption: (caption: Caption) => void;
  onAlarm: (on: boolean) => void;
}

/** Where a run's stages come from: a live stream, or a stored result. */
export interface Source {
  run: Run;
  waitFor: (stage: StageName) => Promise<void>;
}

const ORDER: DeskRole[] = BAYS.map((b) => b.id);
const STAMP_X: Record<string, number> = { auto_send: -20, suggest: 0, escalate: 20 };
const STAMP_ID: Record<string, string> = { auto_send: 'auto', suggest: 'suggest', escalate: 'escalate' };
const TRAY_Y = { suggest: 584, escalate: 611 };
// The least time a helper is seen working, so a stage that took a
// millisecond is still visible. The real time is printed on its card.
const MIN_WORK_MS = 900;

export interface BackOfficePlayer {
  play: (source: Source) => Promise<void>;
  stop: () => void;
  next: () => void;
  setSpeed: (factor: number) => void;
  setStepMode: (on: boolean) => void;
  destroy: () => void;
}

export function createBackOfficePlayer(scene: BackOfficeScene, wrap: HTMLElement, hooks: Hooks): BackOfficePlayer {
  const { el, svg } = scene;
  let run: Token | null = null;
  let speed = 1;
  let stepMode = false;
  let resume: (() => void) | null = null;
  let file = { x: -200, y: -200, s: 1 };

  const bubble = document.createElement('div');
  bubble.className = 'at-bubble';
  bubble.setAttribute('aria-hidden', 'true');
  const stamp = document.createElement('div');
  stamp.className = 'at-big-stamp';
  stamp.setAttribute('aria-hidden', 'true');
  wrap.append(bubble, stamp);

  // ── Timing (the shared kit, at this player's pace) ─────────

  const wait = (ms: number, tok: Token) => kit.wait(ms * speed, tok);
  const tween = (ms: number, onUpdate: (e: number, raw: number) => void, tok: Token, curve = ease.inOut) =>
    kit.tween(ms * speed, onUpdate, tok, curve);
  const fly = (markup: string, from: Point, to: Point, ms: number, arc: number, tok: Token) =>
    kit.fly(el('fly-layer'), markup, from, to, ms * speed, arc, tok, 20);
  const fade = (node: Element, to: number, ms: number, tok: Token) => kit.fade(node, to, ms * speed, tok);

  /** In step-by-step mode, waits for the presenter; otherwise a short beat. */
  function pause(tok: Token): Promise<void> {
    if (!stepMode) return wait(1000, tok);
    hooks.onState('waiting');
    return bound(new Promise<void>((resolve) => {
      resume = () => { resume = null; hooks.onState('running'); resolve(); };
    }), tok);
  }

  // ── Moving things ─────────────────────────────────────────

  function placeFile(x: number, y: number, s: number) {
    file = { x, y, s };
    el('file').setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${s.toFixed(3)})`);
  }

  function moveFile(to: { x: number; y: number; s?: number }, ms: number, tok: Token, curve = ease.inOut) {
    const from = { ...file };
    const s = to.s ?? from.s;
    return tween(ms, (e) => placeFile(from.x + (to.x - from.x) * e, from.y + (to.y - from.y) * e, from.s + (s - from.s) * e), tok, curve);
  }

  const placeCarrier = (x: number) => el('carrier').setAttribute('transform', `translate(${x.toFixed(1)} ${G.WIRE})`);
  const deskSpot = (cx: number) => ({ x: cx - 6, y: 604, s: 0.85 });

  async function transit(fromCx: number, toCx: number, tok: Token) {
    await moveFile({ x: fromCx, y: G.WIRE + 30, s: 1 }, 450, tok, ease.out);
    await tween(300 + Math.abs(toCx - fromCx) * 1.6, (e) => {
      const x = fromCx + (toCx - fromCx) * e;
      placeCarrier(x);
      placeFile(x, G.WIRE + 30, 1);
    }, tok);
    await moveFile(deskSpot(toCx), 450, tok, ease.out);
  }

  // ── Overlays ──────────────────────────────────────────────

  /** A speech bubble level with the helper's head, below the wall props. */
  function say(role: DeskRole, text: string, alarm: boolean) {
    const anchor = toPercent(scene.bay(role).cx + 42, 496);
    bubble.className = `at-bubble${alarm ? ' alarm' : ''}`;
    bubble.style.left = `${anchor.left}%`;
    bubble.style.top = `${anchor.top}%`;
    bubble.style.setProperty('--role', colourOf(hooks.team(), role));
    bubble.innerHTML = `<span class="who">${esc(nameOf(hooks.team(), role))}</span>${esc(text)}`;
    requestAnimationFrame(() => bubble.classList.add('show'));
  }

  const hush = () => bubble.classList.remove('show');

  function slam(text: string, colour: string) {
    stamp.textContent = text;
    stamp.style.color = colour;
    stamp.classList.remove('slam');
    void stamp.offsetWidth;
    stamp.classList.add('slam');
    window.setTimeout(() => {
      wrap.classList.remove('shake');
      void wrap.offsetWidth;
      wrap.classList.add('shake');
    }, 280);
  }

  // ── While a helper works (before the result is in) ─────────

  /** Starts a helper's working loop; returns a function that stops it. */
  function startWorking(role: DeskRole, run: Run): () => void {
    scene.bayEl(role).classList.add('working');
    if (role !== 'writer' || (run.triage && run.triage.medical_emergency)) {
      return () => scene.bayEl(role).classList.remove('working');
    }
    // The paper creeps up for as long as the real draft takes.
    const machine = el('typewriter');
    const paper = el('paper');
    const lines = [...machine.querySelectorAll('.paper-line')];
    machine.classList.add('typing');
    const start = performance.now();
    let frame = 0;
    const grow = () => {
      const t = (performance.now() - start) / 1000;
      const h = 14 + 50 * (1 - Math.exp(-t / 6));
      const top = -28 - h;
      paper.setAttribute('y', top.toFixed(1));
      paper.setAttribute('height', h.toFixed(1));
      lines.forEach((ln) => ln.classList.toggle('on', parseFloat(ln.getAttribute('y1') || '0') > top + 5));
      frame = requestAnimationFrame(grow);
    };
    frame = requestAnimationFrame(grow);
    return () => {
      cancelAnimationFrame(frame);
      machine.classList.remove('typing');
      scene.bayEl(role).classList.remove('working');
    };
  }

  // ── What each helper does once the result is in ───────────

  async function frontDesk(step: Step, tok: Token) {
    if (step.cues.lang) {
      el('file-lang-text').textContent = step.cues.lang;
      await fade(el('file-lang'), 1, 300, tok);
    }
    if (step.cues.emergency) {
      svg.classList.add('alarm');
      el('file').classList.add('red');
      hooks.onAlarm(true);
      await wait(1400, tok);
    } else {
      await wait(900, tok);
    }
  }

  async function sorter(step: Step, tok: Token) {
    el('rulebook').classList.add('open');
    await wait(400, tok);
    for (const hole of [...new Set(step.cues.holes || [])]) {
      svg.querySelector(`#at-hole-${hole}`)?.classList.add('lit');
      await wait(300, tok);
    }
    el('file-tabs').innerHTML = (step.cues.tabs || [])
      .map((c, i) => `<rect x="${-4 + i * 12}" y="-12" width="10" height="13" rx="2" fill="${c}"/>`).join('');
    const priority = step.cues.priority || { label: '', colour: '#9aa0a6' };
    el('flag-cloth').setAttribute('fill', priority.colour);
    el('flag-text').textContent = priority.label;
    await tween(650, (e) => el('flag').setAttribute('transform', `translate(0 ${(52 * (1 - e)).toFixed(1)})`), tok, ease.back);
    el('file-flag-cloth').setAttribute('fill', priority.colour);
    await fade(el('file-flag'), 1, 250, tok);
    await wait(600, tok);
  }

  async function librarian(step: Step, tok: Token) {
    const lib = scene.bay('librarian');
    const binders = [...new Set(step.cues.binders || [])]
      .map((id) => svg.querySelector(`#at-binder-${id}`))
      .filter((b): b is SVGGElement => !!b);
    for (const b of binders) {
      b.classList.add('lit');
      await wait(240, tok);
    }
    const card = '<rect x="-10" y="-7" width="20" height="14" rx="1.5" fill="#fffdf6" stroke="#cfc4ad"/><path d="M-6 -2 H6 M-6 2 H3" stroke="#b9a98a" stroke-width="1.2"/>';
    await Promise.all(binders.slice(0, 4).map((b, i) => {
      const box = b.getBBox();
      return wait(i * 220, tok).then(() => fly(card,
        { x: box.x + box.width / 2, y: box.y + box.height / 2 }, { x: lib.cx + 66, y: 626 }, 700, 40, tok));
    }));
    el('file-cards-count').textContent = String(step.cues.count || 0);
    await fade(el('file-cards'), 1, 250, tok);
    await wait(500, tok);
  }

  async function writer(step: Step, tok: Token) {
    const bay = scene.bay('writer');
    if (step.cues.fixed) {
      scene.bayEl('writer').classList.add('skip');
      const door = el('safety-door');
      await tween(700, (e) => door.setAttribute('transform', `translate(-30 0) scale(${(1 - 1.2 * e).toFixed(3)} 1) translate(30 0)`), tok, ease.out);
      el('safety-letter').setAttribute('opacity', '1');
      await wait(400, tok);
      el('safety-letter').setAttribute('opacity', '0');
      await fly('<rect x="-19" y="-13" width="38" height="26" rx="2" fill="#d9463b" stroke="#fff" stroke-width="1.5"/><path d="M-19 -13 L0 2 L19 -13" stroke="#fff" stroke-width="1.5" fill="none"/>',
        { x: bay.cx + 72, y: 410 }, { x: bay.cx, y: 624 }, 800, 30, tok);
    } else {
      // Whatever the paper reached while the draft was written, finish it.
      const machine = el('typewriter');
      const paper = el('paper');
      const lines = [...machine.querySelectorAll('.paper-line')];
      const startH = parseFloat(paper.getAttribute('height') || '14');
      machine.classList.add('typing');
      await tween(startH < 40 ? 1600 : 500, (_e, raw) => {
        const h = startH + (64 - startH) * raw;
        const top = -28 - h;
        paper.setAttribute('y', top.toFixed(1));
        paper.setAttribute('height', h.toFixed(1));
        lines.forEach((ln) => ln.classList.toggle('on', parseFloat(ln.getAttribute('y1') || '0') > top + 5));
      }, tok, ease.linear);
      machine.classList.remove('typing');
    }
    await fade(el('file-reply'), 1, 300, tok);
    await wait(500, tok);
  }

  async function manager(step: Step, tok: Token) {
    const gx = scene.bay('manager').cx - 40;
    const needle = el('needle');
    const num = el('score');
    const score = step.cues.score || 0;
    const key = step.cues.tierKey || 'escalate';
    if (score > 0) {
      await tween(1500, (e, raw) => {
        needle.setAttribute('transform', `translate(${gx} ${GAUGE_Y}) rotate(${(1.8 * score * e).toFixed(1)})`);
        num.textContent = String(Math.round(score * Math.min(1, raw * 1.2)));
      }, tok, ease.back);
    } else {
      // Blocked by a safety rule: the needle tries, and drops back to zero.
      await tween(1000, (_e, raw) => {
        needle.setAttribute('transform', `translate(${gx} ${GAUGE_Y}) rotate(${(Math.sin(raw * Math.PI) * 16).toFixed(1)})`);
      }, tok, ease.linear);
      num.textContent = '0';
    }
    num.setAttribute('class', `score-num ${score < 60 ? 'low' : score < 92 ? 'mid' : 'high'}`);
    await wait(600, tok);

    const tier = step.cues.tier!;
    const tool = el(`stamp-${STAMP_ID[key]}`);
    const x0 = STAMP_X[key];
    await tween(300, (e) => tool.setAttribute('transform', `translate(${x0} ${(-7 - 22 * e).toFixed(1)})`), tok, ease.out);
    slam(tier.stamp, tier.colour);
    await wait(280, tok);
    el('file-stamp-box').setAttribute('stroke', tier.colour);
    el('file-stamp-text').setAttribute('fill', tier.colour);
    el('file-stamp-text').textContent = tier.mark;
    el('file-stamp').setAttribute('opacity', '1');
    await tween(260, (e) => tool.setAttribute('transform', `translate(${x0} ${(-29 + 22 * e).toFixed(1)})`), tok);
    await wait(1300, tok);
  }

  const PERFORM: Record<DeskRole, (step: Step, tok: Token) => Promise<void>> = { front: frontDesk, sorter, librarian, writer, manager };

  async function envelopeIn(channel: string | undefined, tok: Token) {
    const front = scene.bay('front');
    const isEmail = !channel || channel === 'Email';
    (el('env-email') as SVGElement).style.display = isEmail ? '' : 'none';
    (el('env-chat') as SVGElement).style.display = isEmail ? 'none' : '';
    const env = el('envelope');
    env.setAttribute('opacity', '1');
    const from = { x: 40, y: 826 };
    const to = { x: front.cx - 6, y: 624 };
    await tween(1600, (e) => {
      const x = from.x + (to.x - from.x) * e;
      const y = from.y + (to.y - from.y) * e - Math.sin(Math.PI * e) * 150;
      const s = 0.3 + 0.7 * Math.min(1, e * 2.5);
      env.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${((1 - e) * -16).toFixed(1)}) scale(${s.toFixed(3)})`);
    }, tok);
    const bell = el('bell');
    bell.classList.add('ting');
    window.setTimeout(() => bell.classList.remove('ting'), 900);
    await wait(500, tok);
    await fade(env, 0, 300, tok);
    placeFile(front.cx - 6, 604, 0.85);
    await fade(el('file'), 1, 250, tok);
  }

  async function toYourTeam(finale: Finale, tok: Token) {
    await moveFile({ x: 1290, y: 600, s: 0.8 }, 700, tok);
    await moveFile({ x: 1354, y: 606, s: 0.7 }, 600, tok, ease.linear);
    await moveFile({ x: G.ANNEX.cx - 70, y: TRAY_Y[finale.tier.tray], s: 0.7 }, 650, tok, ease.out);
    el(`tray-${finale.tier.tray}`).classList.add('lit');
    el('laptop-badge').setAttribute('opacity', '1');
    scene.bayEl('team').classList.add('done');
  }

  // ── Running a story ───────────────────────────────────────

  function activate(role: Who | null) {
    BAYS.forEach((b) => scene.bayEl(b.id).classList.toggle('active', b.id === role));
    scene.bayEl('team').classList.toggle('active', role === 'team');
  }

  function reset() {
    svg.classList.remove('running', 'alarm');
    hooks.onAlarm(false);
    svg.querySelectorAll('.bay').forEach((b) => b.classList.remove('active', 'working', 'done', 'skip'));
    svg.querySelectorAll('.lit').forEach((n) => n.classList.remove('lit'));
    el('rulebook').classList.remove('open');
    el('typewriter').classList.remove('typing');
    el('flag').setAttribute('transform', 'translate(0 52)');
    el('flag-cloth').setAttribute('fill', '#9aa0a6');
    el('flag-text').textContent = '';
    el('needle').setAttribute('transform', `translate(${scene.bay('manager').cx - 40} ${GAUGE_Y}) rotate(0)`);
    el('score').textContent = '–';
    el('score').setAttribute('class', 'score-num');
    el('paper').setAttribute('y', '-42');
    el('paper').setAttribute('height', '14');
    svg.querySelectorAll('.paper-line').forEach((ln) => ln.classList.remove('on'));
    el('safety-door').removeAttribute('transform');
    el('safety-letter').setAttribute('opacity', '0');
    ['file-lang', 'file-flag', 'file-cards', 'file-reply', 'file-stamp', 'laptop-badge'].forEach((id) => el(id).setAttribute('opacity', '0'));
    el('file-tabs').innerHTML = '';
    el('file').classList.remove('red');
    el('file').setAttribute('opacity', '0');
    placeFile(-200, -200, 1);
    el('envelope').setAttribute('opacity', '0');
    placeCarrier(scene.bay('front').cx);
    Object.entries(STAMP_X).forEach(([k, x]) => el(`stamp-${STAMP_ID[k]}`).setAttribute('transform', `translate(${x} -7)`));
    el('fly-layer').innerHTML = '';
    hush();
    stamp.classList.remove('slam');
  }

  function cancel() {
    if (!run) return;
    kit.cancel(run);
    run = null;
    resume = null;
  }

  async function play(source: Source) {
    cancel();
    reset();
    const tok = newToken();
    run = tok;
    const live = source.run;
    try {
      hooks.onState('running');
      svg.classList.add('running');
      activate('front');
      hooks.onCaption({ label: 'A new message', text: introCaption(live.input) });
      await envelopeIn(live.input.channel, tok);

      for (let i = 0; i < ORDER.length; i += 1) {
        const role = ORDER[i];
        if (i > 0) {
          hush();
          activate(role);
          await transit(scene.bay(ORDER[i - 1]).cx, scene.bay(role).cx, tok);
        }
        hooks.onStep(role, 'active');
        hooks.onCaption({ label: `Step ${i + 1} of 5`, role, text: workingCaption(role, hooks.team()), alarm: !!(live.triage && live.triage.medical_emergency), timer: true });
        const stopWorking = startWorking(role, live);
        try {
          await Promise.all([bound(source.waitFor(STAGE_OF[role]), tok), wait(MIN_WORK_MS, tok)]);
        } finally {
          stopWorking();
        }
        const step = buildStep(role, live, hooks.team());
        const alarm = !!(live.triage && live.triage.medical_emergency);
        hooks.onCaption({ label: `Step ${i + 1} of 5`, role, text: step.caption, alarm });
        say(role, step.say, alarm);
        scene.bayEl(role).classList.add('working');
        await PERFORM[role](step, tok);
        scene.bayEl(role).classList.remove('working');
        scene.bayEl(role).classList.add('done');
        hooks.onStep(role, 'done', step);
        await pause(tok);
      }

      hush();
      activate('team');
      const finale = buildFinale(live, hooks.night());
      hooks.onStep('team', 'active');
      hooks.onCaption({ label: 'Handed over', role: 'team', text: finale.caption, alarm: !!live.decision?.emergency });
      await toYourTeam(finale, tok);
      hooks.onStep('team', 'done', finale);
      svg.classList.remove('running');
      activate(null);
      hooks.onState('finished');
    } catch (err) {
      if (err === CANCELLED) return;
      hush();
      svg.classList.remove('running');
      scene.svg.querySelectorAll('.bay.working').forEach((b) => b.classList.remove('working'));
      hooks.onCaption({ label: 'Stopped', text: err instanceof Error ? err.message : 'The run could not finish.', alarm: true });
      hooks.onState('failed');
    } finally {
      if (run === tok) run = null;
    }
  }

  return {
    play,
    stop() { cancel(); reset(); hooks.onState('idle'); },
    next() { if (resume) resume(); },
    setSpeed(factor) { speed = factor; },
    setStepMode(on) { stepMode = on; if (!on && resume) resume(); },
    destroy() { cancel(); bubble.remove(); stamp.remove(); },
  };
}
