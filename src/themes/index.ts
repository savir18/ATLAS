import dark from './dark.json';
import light from './light.json';

export type ThemeDef = typeof light;
export const THEMES: Record<string, ThemeDef> = { light, dark };

/** Applies UI tokens as CSS variables on the document root. */
export function applyThemeTokens(theme: ThemeDef): void {
  const root = document.documentElement;
  for (const [k, v] of Object.entries(theme.ui)) root.style.setProperty(`--${k}`, String(v));
  for (const [k, v] of Object.entries(theme.map)) root.style.setProperty(`--map-${k}`, String(v));
  root.dataset.theme = theme.name;
  root.style.colorScheme = theme.name === 'dark' ? 'dark' : 'light';
}

export function resolveTheme(pref: 'system' | 'light' | 'dark'): ThemeDef {
  if (pref === 'system') {
    const dark = typeof matchMedia !== 'undefined' && matchMedia('(prefers-color-scheme: dark)').matches;
    return dark ? THEMES.dark : THEMES.light;
  }
  return THEMES[pref] ?? THEMES.light;
}
