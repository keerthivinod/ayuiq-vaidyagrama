/**
 * The "Outreach" tab: the outreach agent at work, full time, kept in step
 * with the real agent (see outreach-player.ts).
 *
 * Acting on outreach — approving notes, recording replies, importing a list
 * — stays on the Outreach screen. The one action here is the agent's own
 * "Run today's round", the same call that screen makes.
 */

import { ApiError } from '../api';
import { mountOutreach, type OutreachScene, type RoomState } from './outreach-scene';
import { createOutreachRoom, type OutreachRoom } from './outreach-player';
import { renderOutreachCards } from './cards';
import { type Team, PACE_FACTOR, getTeam } from './team';

export interface OutreachTab {
  applyTeam: (team: Team) => void;
  setNight: (night: boolean) => void;
  tick: (now: Date) => void;
  destroy: () => void;
}

export function mountOutreachTab(panel: HTMLElement, canRun: boolean): OutreachTab {
  panel.innerHTML = `
    <div class="at-controls">
      <p class="at-controls-note">
        Writes to the people you give it, and to patients after they go home — a few notes a day,
        only in each person's daytime, and every note waits for a person unless you choose otherwise.
      </p>
      <div class="at-control-buttons">
        <button type="button" class="btn" id="at-replay-replies">↺ Show the latest replies</button>
        <button type="button" class="btn" id="at-open-outreach">Open Outreach</button>
        ${canRun ? '<button type="button" class="btn btn-primary" id="at-run-round">▶ Run today\'s round</button>' : ''}
      </div>
    </div>
    <section class="at-stage" aria-label="The outreach helper at work">
      <div class="at-scene-wrap" id="at-wrap-outreach"><div class="at-scene-tag" data-scene-tag></div></div>
      <div class="at-caption" id="at-caption-outreach">
        <span class="at-caption-label">Loading</span>
        <span class="at-caption-text" aria-live="polite">Reading the outreach agent's state…</span>
      </div>
    </section>
    <div class="at-legend">
      <span class="at-how how-rules">Fixed notes · daily limits</span>
      <span class="at-legend-note">Everything in this picture is read from the outreach agent itself, and refreshes every 15 seconds.</span>
    </div>
    <section class="at-cards at-cards-outreach" id="at-outreach-cards"></section>`;

  const wrap = panel.querySelector('#at-wrap-outreach') as HTMLElement;
  const caption = panel.querySelector('#at-caption-outreach') as HTMLElement;
  const cards = panel.querySelector('#at-outreach-cards') as HTMLElement;
  const scene: OutreachScene = mountOutreach(wrap, getTeam());
  let last: RoomState | null = null;

  const setCaption = (labelText: string, text: string, alarm = false) => {
    caption.querySelector('.at-caption-label')!.textContent = labelText;
    caption.querySelector('.at-caption-text')!.textContent = text;
    caption.classList.toggle('alarm', alarm);
  };

  const room: OutreachRoom = createOutreachRoom(scene, wrap, {
    team: getTeam,
    onCaption: (c) => setCaption(c.label, c.text, c.alarm),
    onState: (s) => {
      last = s;
      renderOutreachCards(cards, getTeam(), s);
      const tag = wrap.querySelector('[data-scene-tag]')!;
      tag.classList.toggle('demo', s.demo);
    },
    onError: (message) => setCaption('Could not update', message, true),
  });
  room.setSpeed(PACE_FACTOR[getTeam().pace]);

  room.start().catch((err) => {
    const denied = err instanceof ApiError && err.status === 403;
    setCaption(denied ? 'Not available' : 'Could not load',
      denied ? 'Outreach is visible to admissions, the medical team and hospital admins.' : (err instanceof Error ? err.message : 'Please try again.'),
      !denied);
    cards.innerHTML = '';
  });

  panel.addEventListener('click', async (event) => {
    const target = event.target as HTMLElement;
    const button = target.closest<HTMLButtonElement>('button');
    if (!button) return;
    if (button.id === 'at-run-round') {
      // A failed round reports itself through onError, in the caption.
      button.disabled = true;
      try {
        await room.runRound();
      } finally {
        button.disabled = false;
      }
    } else if (button.id === 'at-replay-replies') {
      void room.replayLatest();
    } else if (button.id === 'at-open-outreach') {
      document.getElementById('nav-outreach')?.click();
    }
  });

  return {
    applyTeam(team) {
      scene.applyTeam(team);
      room.setSpeed(PACE_FACTOR[team.pace]);
      if (last) renderOutreachCards(cards, team, last);
    },
    setNight(isNight) {
      scene.setNight(isNight);
      const tag = wrap.querySelector('[data-scene-tag]')!;
      tag.textContent = isNight ? '🌙 Night here — notes still go in their daytime' : '☀ Daytime here';
      tag.classList.toggle('night', isNight);
    },
    tick(now) { scene.tick(now); },
    destroy() {
      room.destroy();
      scene.svg.remove();
    },
  };
}
