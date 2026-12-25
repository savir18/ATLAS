/** The typefaces to choose from, and how each one sits beside the others. */
export interface Face {
  name: string;
  family: string;
  /** Headings: these faces run wide, narrow, light or dark, so each gets its own size, weight and spacing. */
  size: number;
  weight: number;
  spacing: string;
  /** Too delicate, wide or decorative for small text: used for headings, with Onest for the rest. */
  headingsOnly?: boolean;
}

export const FACES = {
  onest: { name: 'Onest', family: 'Onest Variable', size: 1, weight: 700, spacing: '-0.015em' },
  'instrument-sans': { name: 'Instrument Sans', family: 'Instrument Sans Variable', size: 1.03, weight: 700, spacing: '-0.015em' },
  mulish: { name: 'Mulish', family: 'Mulish Variable', size: 1, weight: 800, spacing: '-0.01em' },
  'host-grotesk': { name: 'Host Grotesk', family: 'Host Grotesk Variable', size: 1.03, weight: 700, spacing: '-0.015em' },
  'schibsted-grotesk': { name: 'Schibsted Grotesk', family: 'Schibsted Grotesk Variable', size: 1, weight: 700, spacing: '-0.015em' },
  'space-grotesk': { name: 'Space Grotesk', family: 'Space Grotesk Variable', size: 1, weight: 700, spacing: '-0.02em' },
  'funnel-display': { name: 'Funnel Display', family: 'Funnel Display Variable', size: 1.04, weight: 700, spacing: '-0.01em' },
  'chakra-petch': { name: 'Chakra Petch', family: 'Chakra Petch', size: 1.02, weight: 700, spacing: '0' },
  'inter-tight': { name: 'Inter Tight', family: 'Inter Tight Variable', size: 1.02, weight: 700, spacing: '-0.005em' },
  geist: { name: 'Geist', family: 'Geist Variable', size: 1, weight: 700, spacing: '-0.02em' },
  'bricolage-grotesque': { name: 'Bricolage Grotesque', family: 'Bricolage Grotesque Variable', size: 1.06, weight: 700, spacing: '-0.015em', headingsOnly: true },
  unbounded: { name: 'Unbounded', family: 'Unbounded Variable', size: 0.8, weight: 600, spacing: '-0.02em', headingsOnly: true },
  'instrument-serif': { name: 'Instrument Serif', family: 'Instrument Serif', size: 1.28, weight: 400, spacing: '-0.005em', headingsOnly: true },
  italiana: { name: 'Italiana', family: 'Italiana', size: 1.22, weight: 400, spacing: '0.005em', headingsOnly: true },
} as const satisfies Record<string, Face>;
export type FaceId = keyof typeof FACES;
/** 'mix' is the house style: each part of Atlas in the face that suits it. */
export type FontChoice = 'mix' | FaceId;

const BEHIND = "system-ui, -apple-system, 'Segoe UI', Roboto, 'Noto Sans', 'Helvetica Neue', Arial, sans-serif";
export const stack = (id: FaceId): string => `'${FACES[id].family}', ${FACES[id].name === 'Instrument Serif' || FACES[id].name === 'Italiana' ? "Georgia, 'Noto Serif', serif" : BEHIND}`;

export interface Fonts {
  text: FaceId;
  head: FaceId;
  /** The hologram has a look of its own in the house style. */
  holo: FaceId;
}
export function fontsFor(choice: string, theme: string): Fonts {
  if (choice in FACES) {
    const id = choice as FaceId;
    const text = 'headingsOnly' in FACES[id] ? 'onest' : id;
    return { text, head: id, holo: text };
  }
  return { text: 'onest', head: theme.startsWith('vintage') ? 'instrument-serif' : 'unbounded', holo: 'chakra-petch' };
}

export function applyFonts(f: Fonts): void {
  const s = document.documentElement.style;
  const h = FACES[f.head];
  s.setProperty('--font', stack(f.text));
  s.setProperty('--font-head', stack(f.head));
  s.setProperty('--head-size', String(h.size));
  s.setProperty('--head-weight', String(h.weight));
  s.setProperty('--head-spacing', h.spacing);
  s.setProperty('--font-holo', stack(f.holo));
}
