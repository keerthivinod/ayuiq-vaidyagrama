/**
 * Colour theme control.
 *
 * The console is dark by default and stays dark until somebody chooses
 * otherwise -- that default is deliberate and unchanged. This adds the
 * choice: Light, Dark, or Match system.
 *
 * The resolution rule and the storage key live in public/theme-init.js,
 * which runs before first paint. This module reuses them through the
 * handle that script leaves behind rather than restating them, so the
 * pre-paint theme and the in-page theme can never disagree.
 */

export type ThemeChoice = 'light' | 'dark' | 'system';

interface ThemeBootstrap {
  key: string;
  choice: ThemeChoice;
  resolve: (choice: ThemeChoice) => 'light' | 'dark';
}

const FALLBACK_KEY = 'vaidyagrama.theme';

/**
 * The bootstrap handle, or an equivalent if the script did not run --
 * which happens under `vite preview` of a stale build, and in tests.
 */
function bootstrap(): ThemeBootstrap {
  const existing = (window as unknown as { __vaidyagramaTheme?: ThemeBootstrap }).__vaidyagramaTheme;
  if (existing) return existing;

  return {
    key: FALLBACK_KEY,
    choice: 'dark',
    resolve: (choice) =>
      choice === 'system'
        ? (window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark')
        : choice,
  };
}

let current: ThemeChoice = bootstrap().choice;

function apply(choice: ThemeChoice): void {
  const boot = bootstrap();
  current = choice;
  document.documentElement.setAttribute('data-theme', boot.resolve(choice));

  document.querySelectorAll<HTMLElement>('[data-theme-choice]').forEach((button) => {
    const selected = button.dataset.themeChoice === choice;
    button.classList.toggle('selected', selected);
    button.setAttribute('aria-pressed', String(selected));
  });
}

function remember(choice: ThemeChoice): void {
  try {
    window.localStorage.setItem(bootstrap().key, choice);
  } catch (err) {
    // Storage unavailable. The theme still applies for this session; it
    // just will not survive a reload. Not worth interrupting anyone over.
  }
}

export function initThemeControl(): void {
  apply(current);

  document.querySelectorAll<HTMLElement>('[data-theme-choice]').forEach((button) => {
    button.addEventListener('click', () => {
      const choice = button.dataset.themeChoice as ThemeChoice | undefined;
      if (!choice) return;
      apply(choice);
      remember(choice);
    });
  });

  // Under "Match system", follow the OS switching mid-session -- laptops
  // flip to dark on a schedule, and the console should not be the one
  // window that stays bright at 8pm.
  window.matchMedia?.('(prefers-color-scheme: light)').addEventListener('change', () => {
    if (current === 'system') apply('system');
  });
}
