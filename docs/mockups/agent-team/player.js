/**
 * Plays a story on the scene, one helper at a time.
 *
 * Runs are cancellable: picking another message or pressing Restart
 * cancels the run in flight, and every wait and tween checks for that.
 * In step-by-step mode the player stops after each helper until the
 * presenter asks for the next one.
 */
(function (VG) {
  'use strict';

  const { G } = VG.sceneArt;
  const { clamp, esc, prefersReducedMotion } = VG.util;

  const CANCELLED = Symbol('cancelled');

  const ease = {
    linear: (t) => t,
    out: (t) => 1 - Math.pow(1 - t, 3),
    inOut: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
    back: (t) => {
      const c1 = 1.70158;
      const c3 = c1 + 1;
      return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
    },
  };

  const STAMP_X = { auto_send: -20, suggest: 0, escalate: 20 };
  const STAMP_ID = { auto_send: 'auto', suggest: 'suggest', escalate: 'escalate' };
  const FILE_MARK = { auto_send: 'AUTO-OK', suggest: 'APPROVAL', escalate: 'URGENT' };
  const TRAY_Y = { suggest: 584, escalate: 611 };

  function createPlayer({ scene, wrap, hooks }) {
    const el = scene.el;
    const svg = scene.svg;
    let run = null;          // the run in flight: { cancelled, timers, reject }
    let speed = 1;
    let stepMode = false;
    let resume = null;       // resolves the step-by-step pause

    const fileEl = el('file');
    const carrierEl = el('carrier');
    const envelopeEl = el('envelope');
    const bubbleEl = document.createElement('div');
    bubbleEl.className = 'bubble';
    bubbleEl.setAttribute('aria-hidden', 'true');
    const stampEl = document.createElement('div');
    stampEl.className = 'big-stamp';
    stampEl.setAttribute('aria-hidden', 'true');
    wrap.append(bubbleEl, stampEl);

    let file = { x: -200, y: -200, s: 1 };

    // ── Timing ──────────────────────────────────────────────────

    function wait(ms, tok) {
      return new Promise((resolve, reject) => {
        if (tok.cancelled) { reject(CANCELLED); return; }
        tok.timers.push(setTimeout(() => (tok.cancelled ? reject(CANCELLED) : resolve()), ms * speed));
      });
    }

    function tween(ms, onUpdate, tok, easing) {
      const curve = easing || ease.inOut;
      const total = prefersReducedMotion() ? 1 : ms * speed;
      return new Promise((resolve, reject) => {
        const start = performance.now();
        const frame = (now) => {
          if (tok.cancelled) { reject(CANCELLED); return; }
          const raw = clamp((now - start) / total, 0, 1);
          onUpdate(curve(raw), raw);
          if (raw < 1) requestAnimationFrame(frame);
          else resolve();
        };
        requestAnimationFrame(frame);
      });
    }

    function pause(tok) {
      if (!stepMode) return wait(1100, tok);
      hooks.onState('waiting');
      return new Promise((resolve, reject) => {
        tok.reject = reject;
        resume = () => { resume = null; tok.reject = null; hooks.onState('running'); resolve(); };
      });
    }

    // ── Moving things ───────────────────────────────────────────

    function placeFile(x, y, s) {
      file = { x, y, s };
      fileEl.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${s.toFixed(3)})`);
    }

    function moveFile(to, ms, tok, easing) {
      const from = { ...file };
      const s = to.s == null ? from.s : to.s;
      return tween(ms, (e) => placeFile(
        from.x + (to.x - from.x) * e, from.y + (to.y - from.y) * e, from.s + (s - from.s) * e,
      ), tok, easing);
    }

    function placeCarrier(x) {
      carrierEl.setAttribute('transform', `translate(${x.toFixed(1)} ${G.WIRE})`);
    }

    const deskSpot = (cx) => ({ x: cx - 6, y: 604, s: 0.85 });
    const hangSpot = (cx) => ({ x: cx, y: G.WIRE + 30, s: 1 });

    /** Up onto the overhead wire, along to the next desk, and down. */
    async function transit(fromCx, toCx, tok) {
      await moveFile(hangSpot(fromCx), 450, tok, ease.out);
      await tween(300 + Math.abs(toCx - fromCx) * 1.6, (e) => {
        const x = fromCx + (toCx - fromCx) * e;
        placeCarrier(x);
        placeFile(x, G.WIRE + 30, 1);
      }, tok);
      await moveFile(deskSpot(toCx), 450, tok, ease.out);
    }

    function fly(markup, from, to, ms, arc, tok) {
      const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      g.innerHTML = markup;
      el('fly-layer').appendChild(g);
      return tween(ms, (e) => {
        const x = from.x + (to.x - from.x) * e;
        const y = from.y + (to.y - from.y) * e - Math.sin(Math.PI * e) * arc;
        g.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${((1 - e) * 20).toFixed(1)})`);
      }, tok).finally(() => g.remove());
    }

    function fade(node, to, ms, tok) {
      const from = parseFloat(node.getAttribute('opacity') || '0');
      return tween(ms, (e) => node.setAttribute('opacity', (from + (to - from) * e).toFixed(3)), tok);
    }

    // ── Overlays ────────────────────────────────────────────────

    /**
     * A speech bubble level with the helper's head, on their right. It sits
     * below the wall props — the alarm, the pigeonholes, the gauge — so it
     * never hides the thing the helper is acting on, and it is narrow
     * enough to stop short of the next helper's face.
     */
    function say(role, step) {
      const bay = scene.bayOf(role);
      const anchor = scene.toPercent(bay.cx + 42, 496);
      bubbleEl.className = `bubble${step.tone ? ` ${step.tone}` : ''}`;
      bubbleEl.style.left = `${anchor.left}%`;
      bubbleEl.style.top = `${anchor.top}%`;
      bubbleEl.style.setProperty('--role', VG.team.colourOf(hooks.team(), role));
      bubbleEl.innerHTML = `<span class="who">${esc(VG.team.nameOf(hooks.team(), role))}</span>${esc(step.say)}`;
      requestAnimationFrame(() => bubbleEl.classList.add('show'));
    }

    function hush() {
      bubbleEl.classList.remove('show');
    }

    function slam(tier) {
      stampEl.textContent = tier.stamp;
      stampEl.style.color = tier.colour;
      stampEl.classList.remove('slam');
      void stampEl.offsetWidth;          // restart the animation
      stampEl.classList.add('slam');
      setTimeout(() => {
        wrap.classList.remove('shake');
        void wrap.offsetWidth;
        wrap.classList.add('shake');
      }, 280);
    }

    // ── The five helpers ────────────────────────────────────────

    async function envelopeIn(channel, tok) {
      const front = scene.bayOf('front');
      el('env-email').style.display = channel === 'Email' ? '' : 'none';
      el('env-chat').style.display = channel === 'Email' ? 'none' : '';
      envelopeEl.setAttribute('opacity', '1');
      // Out of the INBOX post box by the door, and onto the Front Desk.
      const from = { x: 40, y: 826 };
      const to = { x: front.cx - 6, y: 624 };
      await tween(1600, (e) => {
        const x = from.x + (to.x - from.x) * e;
        const y = from.y + (to.y - from.y) * e - Math.sin(Math.PI * e) * 150;
        const s = 0.3 + 0.7 * Math.min(1, e * 2.5);
        envelopeEl.setAttribute('transform',
          `translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${((1 - e) * -16).toFixed(1)}) scale(${s.toFixed(3)})`);
      }, tok);
    }

    async function frontDesk(step, tok) {
      const bell = svg.querySelector('#bay-front .bell');
      bell.classList.add('ting');
      setTimeout(() => bell.classList.remove('ting'), 900);
      await wait(600, tok);
      await fade(envelopeEl, 0, 300, tok);
      placeFile(deskSpot(scene.bayOf('front').cx).x, 604, 0.85);
      await fade(fileEl, 1, 250, tok);
      if (step.cues.lang) {
        el('file-lang-text').textContent = step.cues.lang;
        await fade(el('file-lang'), 1, 300, tok);
      }
      await wait(900, tok);
      if (step.cues.emergency) {
        svg.classList.add('alarm');
        fileEl.classList.add('red');
        hooks.onAlarm(true);
        await wait(1400, tok);
      } else {
        await wait(600, tok);
      }
    }

    async function sorter(step, tok) {
      svg.querySelector('#bay-sorter .rulebook').classList.add('open');
      await wait(450, tok);
      for (const hole of [...new Set(step.cues.holes)]) {
        const node = el(`hole-${hole}`);
        if (node) node.classList.add('lit');
        await wait(320, tok);
      }
      el('file-tabs').innerHTML = step.cues.tabs
        .map((c, i) => `<rect x="${-4 + i * 12}" y="-12" width="10" height="13" rx="2" fill="${c}"/>`).join('');
      el('flag-cloth').setAttribute('fill', step.cues.priority.colour);
      el('flag-text').textContent = step.cues.priority.label;
      await tween(650, (e) => el('flag').setAttribute('transform', `translate(0 ${(52 * (1 - e)).toFixed(1)})`), tok, ease.back);
      el('file-flag-cloth').setAttribute('fill', step.cues.priority.colour);
      await fade(el('file-flag'), 1, 250, tok);
      await wait(700, tok);
    }

    async function librarian(step, tok) {
      const lib = scene.bayOf('librarian');
      const ids = [...new Set(step.cues.binders)];
      const binders = ids.map((id) => el(`binder-${id}`)).filter(Boolean);
      for (const b of binders) {
        b.classList.add('lit');
        await wait(260, tok);
      }
      const card = '<rect x="-10" y="-7" width="20" height="14" rx="1.5" fill="#fffdf6" stroke="#cfc4ad"/><path d="M-6 -2 H6 M-6 2 H3" stroke="#b9a98a" stroke-width="1.2"/>';
      const flights = binders.slice(0, 4).map((b, i) => {
        const box = b.getBBox();
        return wait(i * 220, tok).then(() => fly(card,
          { x: box.x + box.width / 2, y: box.y + box.height / 2 },
          { x: lib.cx + 66, y: 626 }, 700, 40, tok));
      });
      await Promise.all(flights);
      el('file-cards-count').textContent = String(step.cues.count);
      await fade(el('file-cards'), 1, 250, tok);
      await wait(600, tok);
    }

    async function writer(step, tok) {
      const bay = scene.bayOf('writer');
      if (step.cues.fixed) {
        scene.bayEl('writer').classList.add('skip');
        const door = el('safety-door');
        await tween(700, (e) => door.setAttribute('transform',
          `translate(-30 0) scale(${(1 - 1.2 * e).toFixed(3)} 1) translate(30 0)`), tok, ease.out);
        el('safety-letter').setAttribute('opacity', '1');
        await wait(400, tok);
        el('safety-letter').setAttribute('opacity', '0');
        await fly('<rect x="-19" y="-13" width="38" height="26" rx="2" fill="#d9463b" stroke="#fff" stroke-width="1.5"/><path d="M-19 -13 L0 2 L19 -13" stroke="#fff" stroke-width="1.5" fill="none"/>',
          { x: bay.cx + 72, y: 410 }, { x: bay.cx, y: 624 }, 800, 30, tok);
        await fade(el('file-reply'), 1, 250, tok);
        await wait(700, tok);
        return;
      }
      const machine = el('typewriter');
      const paper = el('paper');
      const lines = [...machine.querySelectorAll('.paper-line')];
      machine.classList.add('typing');
      await tween(2400, (e, raw) => {
        const h = 14 + 50 * raw;
        const top = -28 - h;
        paper.setAttribute('y', top.toFixed(1));
        paper.setAttribute('height', h.toFixed(1));
        lines.forEach((ln) => ln.classList.toggle('on', parseFloat(ln.getAttribute('y1')) > top + 5));
      }, tok, ease.linear);
      machine.classList.remove('typing');
      await fade(el('file-reply'), 1, 300, tok);
      await wait(500, tok);
    }

    async function manager(step, tok) {
      const bay = scene.bayOf('manager');
      const gx = bay.cx - 40;
      const gy = 452;
      const needle = el('needle');
      const num = el('score-num');
      const { score, tier } = step.cues;
      const tierKey = Object.keys(STAMP_X).find((k) => VG.story.TIERS[k] === tier) || 'escalate';

      if (score > 0) {
        await tween(1500, (e, raw) => {
          needle.setAttribute('transform', `translate(${gx} ${gy}) rotate(${(1.8 * score * e).toFixed(1)})`);
          num.textContent = String(Math.round(score * Math.min(1, raw * 1.2)));
        }, tok, ease.back);
      } else {
        // Blocked by a safety rule: the needle tries, and drops back to zero.
        await tween(1000, (e, raw) => {
          needle.setAttribute('transform', `translate(${gx} ${gy}) rotate(${(Math.sin(raw * Math.PI) * 16).toFixed(1)})`);
        }, tok, ease.linear);
        num.textContent = '0';
      }
      num.setAttribute('class', `score-num ${score < 60 ? 'low' : score < 92 ? 'mid' : 'high'}`);
      await wait(600, tok);

      const tool = el(`stamp-${STAMP_ID[tierKey]}`);
      const x0 = STAMP_X[tierKey];
      await tween(300, (e) => tool.setAttribute('transform', `translate(${x0} ${(-7 - 22 * e).toFixed(1)})`), tok, ease.out);
      slam(tier);
      await wait(280, tok);
      el('file-stamp-box').setAttribute('stroke', tier.colour);
      el('file-stamp-text').setAttribute('fill', tier.colour);
      el('file-stamp-text').textContent = FILE_MARK[tierKey];
      el('file-stamp').setAttribute('opacity', '1');
      await tween(260, (e) => tool.setAttribute('transform', `translate(${x0} ${(-29 + 22 * e).toFixed(1)})`), tok);
      await wait(1300, tok);
    }

    async function toYourTeam(finale, tok) {
      await moveFile({ x: 1290, y: 600, s: 0.8 }, 700, tok);
      await moveFile({ x: 1354, y: 606, s: 0.7 }, 600, tok, ease.linear);
      await moveFile({ x: G.ANNEX.cx - 70, y: TRAY_Y[finale.tier.tray], s: 0.7 }, 650, tok, ease.out);
      el(`tray-${finale.tier.tray}`).classList.add('lit');
      el('laptop-badge').setAttribute('opacity', '1');
      el('bay-team').classList.add('done');
    }

    const PERFORM = { front: frontDesk, sorter, librarian, writer, manager };

    // ── Running a story ─────────────────────────────────────────

    function activate(role) {
      scene.BAYS.forEach((b) => scene.bayEl(b.id).classList.toggle('active', b.id === role));
      el('bay-team').classList.toggle('active', role === 'team');
    }

    function reset() {
      svg.classList.remove('running', 'alarm');
      hooks.onAlarm(false);
      svg.querySelectorAll('.bay').forEach((b) => b.classList.remove('active', 'working', 'done', 'skip'));
      svg.querySelectorAll('.hole.lit, .binder.lit, .tray-lit, #trays .lit').forEach((n) => n.classList.remove('lit'));
      svg.querySelectorAll('.lit').forEach((n) => n.classList.remove('lit'));
      svg.querySelector('#bay-sorter .rulebook').classList.remove('open');
      el('typewriter').classList.remove('typing');
      el('flag').setAttribute('transform', 'translate(0 52)');
      el('flag-cloth').setAttribute('fill', '#9aa0a6');
      el('flag-text').textContent = '';
      const mgr = scene.bayOf('manager');
      el('needle').setAttribute('transform', `translate(${mgr.cx - 40} 452) rotate(0)`);
      el('score-num').textContent = '–';
      el('score-num').setAttribute('class', 'score-num');
      el('paper').setAttribute('y', '-42');
      el('paper').setAttribute('height', '14');
      svg.querySelectorAll('.paper-line').forEach((ln) => ln.classList.remove('on'));
      el('safety-door').removeAttribute('transform');
      el('safety-letter').setAttribute('opacity', '0');
      ['file-lang', 'file-flag', 'file-cards', 'file-reply', 'file-stamp', 'laptop-badge']
        .forEach((id) => el(id).setAttribute('opacity', '0'));
      el('file-tabs').innerHTML = '';
      fileEl.classList.remove('red');
      fileEl.setAttribute('opacity', '0');
      placeFile(-200, -200, 1);
      envelopeEl.setAttribute('opacity', '0');
      placeCarrier(scene.bayOf('front').cx);
      Object.entries(STAMP_X).forEach(([k, x]) => el(`stamp-${STAMP_ID[k]}`).setAttribute('transform', `translate(${x} -7)`));
      el('fly-layer').innerHTML = '';
      hush();
      stampEl.classList.remove('slam');
    }

    function cancel() {
      if (!run) return;
      run.cancelled = true;
      run.timers.forEach(clearTimeout);
      if (run.reject) run.reject(CANCELLED);
      run = null;
      resume = null;
    }

    async function play(story) {
      cancel();
      reset();
      const tok = { cancelled: false, timers: [], reject: null };
      run = tok;
      try {
        hooks.onState('running');
        svg.classList.add('running');
        activate('front');
        hooks.onCaption({ label: 'A new message', text: story.intro.caption });
        await envelopeIn(story.intro.channel, tok);

        for (let i = 0; i < story.steps.length; i += 1) {
          const step = story.steps[i];
          const bay = scene.bayOf(step.role);
          if (i > 0) {
            hush();
            activate(step.role);
            await transit(scene.bayOf(story.steps[i - 1].role).cx, bay.cx, tok);
          }
          hooks.onStep(i, 'active', step);
          hooks.onCaption({ label: `Step ${i + 1} of 5`, role: step.role, text: step.caption, alarm: story.emergency });
          say(step.role, { say: step.say, tone: story.emergency ? 'alarm' : '' });
          scene.bayEl(step.role).classList.add('working');
          await PERFORM[step.role](step, tok);
          scene.bayEl(step.role).classList.remove('working');
          scene.bayEl(step.role).classList.add('done');
          hooks.onStep(i, 'done', step);
          if (i < story.steps.length - 1) await pause(tok);
        }

        await pause(tok);
        hush();
        activate('team');
        const night = svg.classList.contains('night');
        hooks.onStep(5, 'active', story.finale);
        hooks.onCaption({ label: 'Handed over', role: 'team', text: night ? story.finale.nightCaption : story.finale.caption, alarm: story.emergency });
        await toYourTeam(story.finale, tok);
        hooks.onStep(5, 'done', story.finale);
        svg.classList.remove('running');
        activate(null);
        hooks.onState('finished');
      } catch (err) {
        if (err !== CANCELLED) throw err;
      } finally {
        if (run === tok) run = null;
      }
    }

    return {
      play,
      stop() { cancel(); reset(); hooks.onState('idle'); },
      next() { if (resume) resume(); },
      setSpeed(factor) { speed = factor; },
      setStepMode(on) {
        stepMode = on;
        if (!on && resume) resume();
      },
      isRunning: () => !!run,
    };
  }

  VG.player = { create: createPlayer };
})(window.VG = window.VG || {});
