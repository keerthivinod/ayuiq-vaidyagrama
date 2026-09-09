/**
 * AyuIQ Dashboard — sign-in gate.
 *
 * The dashboard had no authentication UI whatsoever: it rendered the full
 * staff console — cases, patient details, payments, audit log — to anyone
 * who opened the page. That was survivable only because none of it was
 * real data. Now that the views read live patient records, the console
 * must not render until someone has signed in.
 */

import { login, logout, isAuthenticated, getCurrentUser, onAuthFailure, ApiError } from './api';

const OVERLAY_ID = 'ayuiq-auth-overlay';

function overlayMarkup(): string {
  return `
    <div class="auth-card" role="dialog" aria-modal="true" aria-labelledby="auth-title">
      <div class="auth-brand">
        <div class="auth-mark">आ</div>
        <div>
          <h1 id="auth-title">AyuIQ</h1>
          <p class="auth-sub">Admissions Console</p>
        </div>
      </div>

      <form id="auth-form" novalidate>
        <label class="auth-label" for="auth-email">Email</label>
        <input class="auth-input" id="auth-email" name="email" type="email"
               autocomplete="username" required autofocus />

        <label class="auth-label" for="auth-password">Password</label>
        <input class="auth-input" id="auth-password" name="password" type="password"
               autocomplete="current-password" required />

        <div class="auth-error" id="auth-error" role="alert" hidden></div>

        <button class="auth-submit" id="auth-submit" type="submit">Sign in</button>
      </form>

      <p class="auth-foot">
        This console contains patient information. Do not leave it unattended.
      </p>
    </div>`;
}

const OVERLAY_STYLES = `
  #${OVERLAY_ID} {
    position: fixed; inset: 0; z-index: 9999;
    display: flex; align-items: center; justify-content: center;
    background: radial-gradient(circle at 30% 20%, #1c3a2e 0%, #0d1b16 60%, #070f0c 100%);
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  }
  #${OVERLAY_ID}[hidden] { display: none !important; }
  #${OVERLAY_ID} .auth-card {
    width: min(400px, calc(100vw - 32px));
    background: #ffffff; border-radius: 14px; padding: 32px;
    box-shadow: 0 24px 64px rgba(0,0,0,.4);
  }
  #${OVERLAY_ID} .auth-brand { display: flex; align-items: center; gap: 14px; margin-bottom: 28px; }
  #${OVERLAY_ID} .auth-mark {
    width: 46px; height: 46px; border-radius: 12px; flex: none;
    background: #2D6A4F; color: #fff;
    display: grid; place-items: center; font-size: 22px;
  }
  #${OVERLAY_ID} h1 { margin: 0; font-size: 20px; color: #14281f; letter-spacing: -0.01em; }
  #${OVERLAY_ID} .auth-sub { margin: 2px 0 0; font-size: 13px; color: #6b7d74; }
  #${OVERLAY_ID} .auth-label {
    display: block; font-size: 12px; font-weight: 600; color: #4a5c53;
    margin: 0 0 6px; text-transform: uppercase; letter-spacing: .04em;
  }
  #${OVERLAY_ID} .auth-input {
    width: 100%; box-sizing: border-box; padding: 11px 13px; margin-bottom: 18px;
    border: 1px solid #d5ded9; border-radius: 8px; font-size: 15px;
    transition: border-color .15s, box-shadow .15s;
  }
  #${OVERLAY_ID} .auth-input:focus {
    outline: none; border-color: #2D6A4F; box-shadow: 0 0 0 3px rgba(45,106,79,.15);
  }
  #${OVERLAY_ID} .auth-submit {
    width: 100%; padding: 12px; border: 0; border-radius: 8px;
    background: #2D6A4F; color: #fff; font-size: 15px; font-weight: 600;
    cursor: pointer; transition: background .15s;
  }
  #${OVERLAY_ID} .auth-submit:hover:not(:disabled) { background: #245740; }
  #${OVERLAY_ID} .auth-submit:disabled { opacity: .6; cursor: progress; }
  #${OVERLAY_ID} .auth-error {
    background: #fdecec; border: 1px solid #f5c2c2; color: #9b1c1c;
    padding: 10px 12px; border-radius: 8px; font-size: 13px; margin-bottom: 16px;
  }
  #${OVERLAY_ID} .auth-error[hidden] { display: none; }
  #${OVERLAY_ID} .auth-foot {
    margin: 22px 0 0; font-size: 11.5px; color: #8a998f; text-align: center; line-height: 1.5;
  }
`;

let onSignedIn: (() => void) | null = null;

function ensureOverlay(): HTMLElement {
  let overlay = document.getElementById(OVERLAY_ID);
  if (overlay) return overlay;

  const style = document.createElement('style');
  style.textContent = OVERLAY_STYLES;
  document.head.appendChild(style);

  overlay = document.createElement('div');
  overlay.id = OVERLAY_ID;
  overlay.innerHTML = overlayMarkup();
  document.body.appendChild(overlay);

  const form = overlay.querySelector<HTMLFormElement>('#auth-form')!;
  const errorEl = overlay.querySelector<HTMLElement>('#auth-error')!;
  const submitEl = overlay.querySelector<HTMLButtonElement>('#auth-submit')!;

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    errorEl.hidden = true;

    const email = (form.elements.namedItem('email') as HTMLInputElement).value.trim();
    const password = (form.elements.namedItem('password') as HTMLInputElement).value;

    if (!email || !password) {
      errorEl.textContent = 'Enter your email and password.';
      errorEl.hidden = false;
      return;
    }

    submitEl.disabled = true;
    submitEl.textContent = 'Signing in…';

    try {
      await login(email, password);
      hideLogin();
      onSignedIn?.();
    } catch (err) {
      // Surface the server's message: it distinguishes a wrong password
      // from a deactivated account from an unreachable server, and staff
      // need that difference to know what to do next.
      errorEl.textContent = err instanceof ApiError
        ? err.message
        : 'Sign in failed. Please try again.';
      errorEl.hidden = false;
      (form.elements.namedItem('password') as HTMLInputElement).value = '';
    } finally {
      submitEl.disabled = false;
      submitEl.textContent = 'Sign in';
    }
  });

  return overlay;
}

export function showLogin(message?: string): void {
  const overlay = ensureOverlay();
  overlay.hidden = false;

  const errorEl = overlay.querySelector<HTMLElement>('#auth-error')!;
  if (message) {
    errorEl.textContent = message;
    errorEl.hidden = false;
  } else {
    errorEl.hidden = true;
  }

  overlay.querySelector<HTMLInputElement>('#auth-email')?.focus();
}

export function hideLogin(): void {
  const overlay = document.getElementById(OVERLAY_ID);
  if (overlay) overlay.hidden = true;
}

/**
 * Gates the console behind a session.
 *
 * @param onReady called once a session exists — sign in now, or already
 *                signed in from a previous page load.
 */
export function initAuthGate(onReady: () => void): void {
  onSignedIn = onReady;

  // A refresh failure mid-session returns the user to the login screen
  // rather than leaving stale patient data on a dead session.
  onAuthFailure(() => showLogin('Your session has expired. Please sign in again.'));

  ensureOverlay();

  if (isAuthenticated()) {
    hideLogin();
    onReady();
  } else {
    showLogin();
  }
}

export function renderUserBadge(container: HTMLElement | null): void {
  if (!container) return;

  const user = getCurrentUser();
  if (!user) return;

  container.innerHTML = `
    <span class="user-name">${escapeHtml(user.name)}</span>
    <span class="user-role">${escapeHtml(user.role.replace(/_/g, ' '))}</span>
    <button class="btn btn-sm" id="sign-out-btn" type="button">Sign out</button>`;

  container.querySelector('#sign-out-btn')?.addEventListener('click', async () => {
    await logout();
    window.location.reload();
  });
}

/** Values here come from the API, but names are user-supplied upstream. */
export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
