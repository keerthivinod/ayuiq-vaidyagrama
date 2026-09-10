/**
 * Vaidyagrama console - theme bootstrap.
 *
 * Loaded as a blocking script in <head>, BEFORE the stylesheet paints.
 * The theme choice lives in localStorage, so a deferred module script
 * would run after first paint and the operator would see the console
 * flash dark before turning light on every single navigation.
 *
 * Kept as a plain file in public/ rather than an inline <script> because
 * the console is served under a strict CSP (script-src 'self'); an inline
 * block would be refused and every reload would fall back to dark.
 *
 * Stored value is the CHOICE ('light' | 'dark' | 'system'). What lands on
 * the element is the RESOLVED theme, because CSS cannot resolve 'system'
 * against a stored preference on its own.
 */
(function () {
  var KEY = 'vaidyagrama.theme';
  var choice = 'dark';

  try {
    var stored = window.localStorage.getItem(KEY);
    if (stored === 'light' || stored === 'dark' || stored === 'system') choice = stored;
  } catch (err) {
    // Private browsing, or storage blocked by policy. Dark is the default
    // the hospital runs on, so falling back to it is the correct answer
    // rather than something to report.
  }

  function resolve(value) {
    if (value !== 'system') return value;
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches
      ? 'light'
      : 'dark';
  }

  document.documentElement.setAttribute('data-theme', resolve(choice));

  // Handed to the module bundle so it does not re-read storage or
  // duplicate the resolution rule.
  window.__vaidyagramaTheme = { key: KEY, choice: choice, resolve: resolve };
})();
