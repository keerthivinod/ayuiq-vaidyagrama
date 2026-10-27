/**
 * Keeps the Outreach room in step with the real outreach agent.
 *
 * It reads the agent's state every few seconds and acts out only what
 * actually changed since the last look: a reply that arrived is carried in
 * and sorted to the pigeonhole the engine sent it to; notes the agent wrote
 * are carried to Your Team's tray; notes someone sent leave by post or by
 * WhatsApp. "Run today's round" calls the agent's own round and acts out the
 * summary it returns. Nothing is animated that did not happen.
 */

import { api } from '../api';
import { outreachApi, type RoundSummary } from '../outreach-shared';
import { G } from './scene-art';
import { type OutreachScene, type RoomState, type Cubby, ELAICHI_X, CUBBY_X } from './outreach-scene';
import { type Team, who, nameOf, colourOf } from './team';
import { esc, toPercent } from './util';
import * as kit from './anim';
import { type Point, CANCELLED, newToken } from './anim';

const POLL_MS = 15000;
const MAX_ANIMATED = 4;

export interface OutreachHooks {
  team: () => Team;
  onCaption: (caption: { label: string; text: string; alarm?: boolean }) => void;
  onState: (state: RoomState) => void;
  onError: (message: string) => void;
}

export interface OutreachRoom {
  start: () => Promise<void>;
  runRound: () => Promise<void>;
  replayLatest: () => Promise<void>;
  setSpeed: (factor: number) => void;
  destroy: () => void;
}

const CUBBY_WORDS: Record<Cubby, string> = {
  doctors: 'the doctors', admissions: 'Admissions', later: 'check back in about 90 days', never: 'never written to again',
};

const DEFERRED_WORDS: Record<string, string> = {
  daily_limit: "today's limit on notes is reached",
  new_contact_limit: "today's limit on first notes is reached",
  whatsapp_limit: "today's WhatsApp limit is reached",
};

const NOTE = '<rect x="-14" y="-10" width="28" height="20" rx="2" fill="#fffdf6" stroke="#cfc4ad" stroke-width="1.5"/><path d="M-9 -4 H9 M-9 1 H6 M-9 6 H8" stroke="#b9a98a" stroke-width="1.2"/>';
const REPLY = '<rect x="-16" y="-11" width="32" height="22" rx="2" fill="#fffdf6" stroke="#b8914c" stroke-width="1.5"/><path d="M-16 -11 L0 2 L16 -11" stroke="#b8914c" stroke-width="1.5" fill="none"/>';
const URGENT_REPLY = '<rect x="-16" y="-11" width="32" height="22" rx="2" fill="#fde2dd" stroke="#c0392b" stroke-width="2"/><path d="M-16 -11 L0 2 L16 -11" stroke="#c0392b" stroke-width="2" fill="none"/>';
const PIGEON = '<g fill="#7f8c9a"><ellipse cx="0" cy="0" rx="14" ry="8"/><circle cx="12" cy="-6" r="6"/><path d="M-4 -4 Q-14 -22 -24 -14 Q-12 -10 -6 2 Z" fill="#9aa6b2"/></g><path d="M17 -6 l6 1 l-6 2 Z" fill="#e0a83a"/><rect x="-8" y="2" width="14" height="9" rx="2" fill="#25d366"/>';

function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

export function createOutreachRoom(scene: OutreachScene, wrap: HTMLElement, hooks: OutreachHooks): OutreachRoom {
  let state: RoomState | null = null;
  let timer = 0;
  let destroyed = false;
  let speed = 1;
  let queue: Promise<void> = Promise.resolve();
  const seen = new Set<string>();

  const bubble = document.createElement('div');
  bubble.className = 'at-bubble';
  bubble.setAttribute('aria-hidden', 'true');
  wrap.append(bubble);

  // ── Animation, on a token that lives as long as the room ───

  // destroy() cancels it, which settles anything mid-flight.
  const life = newToken();
  const wait = (ms: number) => kit.wait(ms * speed, life);
  const fly = (markup: string, from: Point, to: Point, ms: number, arc: number) =>
    kit.fly(scene.el('fly-layer'), markup, from, to, ms * speed, arc, life);

  function pop(id: string) {
    const node = scene.el(id);
    if (!node) return;
    node.classList.remove('pop');
    void (node as unknown as HTMLElement).getBoundingClientRect();
    node.classList.add('pop');
  }

  function say(text: string, alarm = false) {
    const team = hooks.team();
    const anchor = toPercent(ELAICHI_X + 42, 516);
    bubble.className = `at-bubble${alarm ? ' alarm' : ''}`;
    bubble.style.left = `${anchor.left}%`;
    bubble.style.top = `${anchor.top}%`;
    bubble.style.setProperty('--role', colourOf(team, 'outreach'));
    bubble.innerHTML = `<span class="who">${esc(nameOf(team, 'outreach'))}</span>${esc(text)}`;
    requestAnimationFrame(() => bubble.classList.add('show'));
  }

  const hush = () => bubble.classList.remove('show');
  const working = (on: boolean) => scene.el('bay-outreach').classList.toggle('working', on);
  const W = (start = true) => who(hooks.team(), 'outreach', start);

  // ── Acting out what happened ──────────────────────────────

  const DESK = { x: ELAICHI_X, y: G.DESK - 34 };
  const TRAY = { x: G.ANNEX.cx - 70, y: G.DESK - 22 };
  const SLOT = { x: 1336, y: 628 };

  /** Notes written: to Your Team's tray in review mode, kept at the desk in automatic. */
  async function writeNotes(count: number, toTray: boolean) {
    working(true);
    say(`Writing ${plural(count, 'note')} in the house voice`);
    hooks.onCaption({
      label: 'Writing',
      text: toTray
        ? `${W()} writes ${plural(count, 'note')} in Vaidyagrama's own words — ${count === 1 ? 'it waits' : 'they wait'} in Your Team's tray until someone presses Send.`
        : `${W()} writes ${plural(count, 'note')} in Vaidyagrama's own words. Automatic mode is on, so ${count === 1 ? 'it goes' : 'they go'} out within today's limits.`,
    });
    for (let i = 0; i < Math.min(count, MAX_ANIMATED); i += 1) {
      await wait(500);
      if (toTray) {
        await fly(NOTE, DESK, SLOT, 700, 60);
        await fly(NOTE, SLOT, TRAY, 350, 0);
      }
    }
    working(false);
    hush();
    pop('jar-0');
    if (toTray) pop('tray-count');
  }

  /**
   * Notes delivered. Which channel each went by is only known for notes
   * the agent sent itself, from the WhatsApp count; an approved note is
   * shown leaving by post either way.
   */
  async function sendNotes(count: number, whatsapps: number, fromTray: boolean) {
    const from = fromTray ? TRAY : DESK;
    hooks.onCaption({
      label: 'Sent',
      text: `${plural(count, 'note')} went out${fromTray ? ' after a person pressed Send' : ''}. ${count === 1 ? 'That person’s' : 'Their'} next note is scheduled in their own daytime, never sooner than the agreed gap.`,
    });
    const pigeons = Math.min(whatsapps, count);
    const flights: Promise<void>[] = [];
    for (let i = 0; i < Math.min(count, MAX_ANIMATED); i += 1) {
      const bird = i < pigeons;
      flights.push(wait(i * 300).then(() => (bird
        ? fly(PIGEON, from, { x: 1700, y: -60 }, 1600, 80)
        : fly(NOTE, from, { x: 1296, y: 820 }, 900, 120))));
    }
    await Promise.all(flights);
  }

  async function carryReply(reply: RoomState['replies'][number], replayed: boolean) {
    const where = reply.destinations.map((d) => CUBBY_WORDS[d]).join(' and ');
    await fly(reply.urgent ? URGENT_REPLY : REPLY, { x: 1560, y: -40 }, { x: ELAICHI_X + 100, y: G.DESK - 26 }, 1300, -120);
    working(true);
    say(`${reply.first_name}: ${reply.label}`, reply.urgent);
    hooks.onCaption({
      label: replayed ? 'A recent reply' : 'A reply came in',
      text: `${reply.first_name} wrote back${reply.track === 'post_discharge' ? ' (after-care)' : ''}: “${reply.label}”. ${W()} stops their sequence and passes it to ${where}.`,
      alarm: reply.urgent,
    });
    await wait(1400);
    working(false);
    await Promise.all(reply.destinations.map((d) =>
      fly(reply.urgent ? URGENT_REPLY : REPLY, { x: ELAICHI_X + 100, y: G.DESK - 26 }, { x: CUBBY_X[d], y: 380 }, 900, 80)
        .then(() => pop(`cubby-${d}`))));
    await wait(600);
    hush();
  }

  /** Acts out the difference between two readings of the agent's state. */
  async function actOut(before: RoomState, after: RoomState) {
    const fresh = after.replies.filter((r) => !seen.has(r.id)).reverse();
    for (const reply of fresh.slice(-MAX_ANIMATED)) await carryReply(reply, false);

    // The engine counts a note against the day's limit when it is written;
    // a delivery is what moves sent_today. Negative changes are the day
    // rolling over.
    const review = after.mode === 'review';
    const written = after.today.notes.used - before.today.notes.used;
    const sent = after.sent_today - before.sent_today;
    const whatsapp = Math.max(0, after.today.whatsapp.used - before.today.whatsapp.used);
    if (written > 0) await writeNotes(written, review);
    if (sent > 0) await sendNotes(sent, review ? 0 : whatsapp, review);

    after.drawers.forEach((d) => {
      const old = before.drawers.find((x) => x.key === d.key);
      if (old && old.people !== d.people) pop(`drawer-${d.key}`);
    });
  }

  function remember(next: RoomState) {
    next.replies.forEach((r) => seen.add(r.id));
  }

  function apply(next: RoomState) {
    state = next;
    scene.render(next);
    hooks.onState(next);
  }

  /** One sentence about where things stand, from the agent's own numbers. */
  function describe() {
    if (!state) return;
    const s = state;
    const guests = s.tracks.prospect.reduce((n, step) => n + step.people, 0);
    const patients = s.tracks.post_discharge.reduce((n, step) => n + step.people, 0);
    const day = s.clocks.filter((c) => c.daytime && c.people).map((c) => c.place);
    const night = s.clocks.filter((c) => !c.daytime && c.people).map((c) => c.place);
    const timing = day.length && night.length
      ? `It's daytime in ${day.join(', ')} now; ${night.join(', ')} must wait for theirs.`
      : night.length ? `It's outside the sending hours in ${night.join(', ')} right now, so nothing goes until their morning.`
        : day.length ? `It's daytime for everyone on the list right now.` : '';
    const paused = !s.enabled ? ' Outreach is paused.' : '';
    const people = [
      guests ? plural(guests, 'new guest') : '',
      patients ? `${plural(patients, 'patient')} after they went home` : '',
    ].filter(Boolean).join(' and ');
    hooks.onCaption({
      label: s.demo ? 'Demo' : 'Live',
      text: `${people ? `${W()} is writing to ${people}. ` : `Nobody is due a note yet — add people under Outreach. `}`
        + `${s.waiting_for_review ? `${plural(s.waiting_for_review, 'note')} ${s.waiting_for_review === 1 ? 'waits' : 'wait'} for you to press Send. ` : ''}`
        + `${timing}${paused}`,
    });
  }

  async function fetchState(): Promise<RoomState> {
    return api.get<RoomState>('/agent/outreach-room');
  }

  function enqueue(work: () => Promise<void>): Promise<void> {
    queue = queue.then(work).catch((err) => {
      if (err === CANCELLED || destroyed) return;
      hooks.onError(err instanceof Error ? err.message : 'Could not update the outreach room.');
    });
    return queue;
  }

  /** Only while someone can see it: not in a background tab, not on another screen. */
  function visible(): boolean {
    return !document.hidden && wrap.isConnected && wrap.offsetParent !== null;
  }

  async function poll() {
    if (destroyed || !visible()) return;
    await enqueue(async () => {
      const next = await fetchState();
      if (destroyed) return;
      if (state) await actOut(state, next);
      remember(next);
      apply(next);
    });
  }

  function schedule() {
    window.clearTimeout(timer);
    if (!destroyed) timer = window.setTimeout(async () => { await poll(); schedule(); }, POLL_MS);
  }

  /** Narrates a round from the summary the agent itself returned. */
  async function narrateRound(summary: RoundSummary) {
    const lines: string[] = [];
    if (summary.busy) { hooks.onCaption({ label: "Today's round", text: 'A round is already running — try again in a moment.' }); return; }
    if (summary.paused) { hooks.onCaption({ label: "Today's round", text: 'Outreach is paused, so nothing was written. Switch it on under Outreach → Pace & limits.' }); return; }
    if (summary.enrolled) lines.push(`${plural(summary.enrolled, 'patient')} went home recently, so their after-care check-ins begin.`);
    if (summary.waiting_for_daytime) lines.push(`${plural(summary.waiting_for_daytime, 'person is', 'people are')} outside their daytime right now — their notes wait.`);
    if (summary.held) lines.push(`${plural(summary.held, 'person', 'people')} can't be reached on any channel they agreed to — they need your help.`);
    Object.entries(summary.deferred || {}).forEach(([reason, n]) => {
      lines.push(`${plural(n, 'note')} wait${n === 1 ? 's' : ''} for tomorrow: ${DEFERRED_WORDS[reason] || reason}.`);
    });
    if (summary.failed) lines.push(`${plural(summary.failed, 'note')} could not be delivered and will be tried again tomorrow.`);
    if (!summary.queued_for_review && !summary.sent && !lines.length) lines.push('Nobody was due a note just now.');
    if (lines.length) {
      hooks.onCaption({ label: "Today's round", text: lines.join(' ') });
      await wait(2200 + lines.length * 1600);
    }
  }

  return {
    async start() {
      try {
        const first = await fetchState();
        remember(first);
        apply(first);
        describe();
      } finally {
        // Keep listening even if the first look failed: one network blip
        // must not leave the room frozen.
        schedule();
      }
    },

    async runRound() {
      await enqueue(async () => {
        const before = state || await fetchState();
        let summary: RoundSummary;
        working(true);
        say('Checking who is due a note…');
        hooks.onCaption({ label: "Today's round", text: `${W()} goes through the list: who is due a note, whose daytime it is, and how much of today's limit is left.` });
        try {
          summary = await outreachApi.run();
          await wait(1200);
        } finally {
          working(false);
          hush();
        }
        await narrateRound(summary);
        const after = await fetchState();
        await actOut(before, after);
        remember(after);
        apply(after);
        if (!summary.queued_for_review && !summary.sent) describe();
      });
    },

    async replayLatest() {
      if (!state) return;
      const latest = state.replies.slice(0, 3).reverse();
      if (!latest.length) { hooks.onCaption({ label: 'Replies', text: 'Nobody has replied yet.' }); return; }
      await enqueue(async () => { for (const r of latest) await carryReply(r, true); });
      describe();
    },

    setSpeed(factor) { speed = factor; },

    destroy() {
      destroyed = true;
      window.clearTimeout(timer);
      kit.cancel(life);
      bubble.remove();
    },
  };
}
