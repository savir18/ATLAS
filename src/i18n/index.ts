import en from './en.json';

type Dict = Record<string, string>;
const dicts: Record<string, Dict> = { en: en as Dict };
let current: Dict = dicts.en;

export function setLanguage(lang: string): void {
  current = dicts[lang] ?? dicts.en;
}

/** Phones and tablets have no mouse and no keys: some texts have their own wording there. */
const touch = typeof matchMedia !== 'undefined' && matchMedia('(hover: none) and (pointer: coarse)').matches;

/** Translate a key; {name} placeholders are filled from vars. Missing keys show the key. */
export function t(key: string, vars?: Record<string, string | number>): string {
  let s = (touch && (current[`${key}.touch`] ?? dicts.en[`${key}.touch`])) || (current[key] ?? dicts.en[key] ?? key);
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
  return s;
}

/** Simple plural helper: picks key.one or key.other. */
export function tn(key: string, n: number, vars?: Record<string, string | number>): string {
  return t(n === 1 ? `${key}.one` : `${key}.other`, { n, ...vars });
}
