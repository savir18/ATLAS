import { CB_SAFE, readableOn } from '../core/color';
import dark from './dark.json';
import highContrast from './high-contrast.json';
import light from './light.json';
import minimal from './minimal.json';
import vintage from './vintage.json';

export interface ThemeDef {
  name: string;
  flavor: string;
  flavorOverrides: Record<string, string>;
  ui: Record<string, string>;
  map: {
    water: string; land: string; border0: string; border1: string; visited: string; partial: string; wishlist: string; planned: string;
    pin: string; pinStroke: string; label: string; labelHalo: string; selected: string; trek: string; fillOpacityExplore: number; fillOpacityStatus: number;
  };
  chart: string[];
}

export const THEMES: Record<string, ThemeDef> = {
  light: light as ThemeDef,
  dark: dark as ThemeDef,
  vintage: vintage as ThemeDef,
  minimal: minimal as ThemeDef,
  'high-contrast': highContrast as ThemeDef,
};
export const THEME_NAMES = Object.keys(THEMES);
const DARK_THEMES = new Set(['dark', 'high-contrast']);

/** Applies UI tokens as CSS variables on the document root. */
export function applyThemeTokens(theme: ThemeDef): void {
  const root = document.documentElement;
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', theme.ui.bg); // the phone's status bar
  for (const [k, v] of Object.entries(theme.ui)) root.style.setProperty(`--${k}`, String(v));
  for (const [k, v] of Object.entries(theme.map)) root.style.setProperty(`--map-${k}`, String(v));
  for (const k of ['visited', 'partial', 'wishlist', 'planned'] as const) root.style.setProperty(`--on-${k}`, readableOn(theme.map[k]));
  root.style.setProperty('--on-danger', readableOn(theme.ui.danger));
  root.dataset.theme = theme.name;
  root.dataset.dark = String(isDarkTheme(theme));
  root.style.colorScheme = isDarkTheme(theme) ? 'dark' : 'light';
}

/** Theme preference plus the colour-blind-safe option. */
export function resolveTheme(pref: string, cbSafe = false): ThemeDef {
  let t: ThemeDef;
  if (pref === 'system') {
    const isDark = typeof matchMedia !== 'undefined' && matchMedia('(prefers-color-scheme: dark)').matches;
    t = isDark ? THEMES.dark : THEMES.light;
  } else t = THEMES[pref] ?? THEMES.light;
  if (!cbSafe) return t;
  return { ...t, name: `${t.name}+cb`, map: { ...t.map, ...CB_SAFE } };
}

export function isDarkTheme(t: ThemeDef): boolean {
  return DARK_THEMES.has(t.name.replace('+cb', ''));
}
