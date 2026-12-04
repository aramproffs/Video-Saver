// Theme choice ("system", "light", "dark", "dark-blue") and the theme it shows. <html> gets
// data-theme-choice (saved value) and data-theme (applied theme; "system" maps to light or dark).
export const THEMES = ['system', 'light', 'dark', 'dark-blue'];
const osDark = matchMedia('(prefers-color-scheme: dark)');
const root = document.documentElement;

// Unknown or missing saved values (older versions, hand-edited files) fall back to Light.
export const normalize = (choice) => (THEMES.includes(choice) ? choice : 'light');
const resolve = (choice) => (choice === 'system' ? (osDark.matches ? 'dark' : 'light') : choice);

// animate: the whole page cross-fades to the new theme (theme switch only, length in base.css), so shadows,
// checkboxes and native controls change together with the colors; never on first paint. Without View
// Transitions (an older Android WebView) the theme switches at once.
export function applyTheme(choice, animate = false) {
  choice = normalize(choice);
  const apply = () => {
    root.dataset.themeChoice = choice;
    root.dataset.theme = resolve(choice);
  };
  // A switch during a fade skips that fade, which rejects its `ready` (nothing to handle).
  if (animate && document.startViewTransition) document.startViewTransition(apply).ready.catch(() => {});
  else apply();
}

osDark.addEventListener('change', () => {
  if (root.dataset.themeChoice === 'system') applyTheme('system', true);
});
