/** Mirrors norm() in data-build/build_reference.py. Keep the two in step. */
export function normalize(s: string | null | undefined): string {
  if (!s) return '';
  let t = s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
  t = t.replace(/ß/g, 'ss').replace(/ø/g, 'o').replace(/æ/g, 'ae').replace(/đ/g, 'd').replace(/ł/g, 'l').replace(/ı/g, 'i');
  t = t.replace(/[^\p{L}\p{N}]+/gu, ' ');
  return t.trim().replace(/\s+/g, ' ');
}

/** Character trigrams of each word, padded with spaces like the FTS5 trigram tokenizer sees them. */
export function trigrams(s: string): Set<string> {
  const out = new Set<string>();
  const n = normalize(s);
  for (let i = 0; i + 3 <= n.length; i++) {
    const g = n.slice(i, i + 3);
    if (!g.includes(' ')) out.add(g);
  }
  return out;
}

function quote(term: string): string {
  return `"${term.replace(/"/g, '""')}"`;
}

/** Prefix query for the unicode61 index: every word must match, the last as a prefix. */
export function prefixQuery(q: string): string | null {
  const words = normalize(q).split(' ').filter(Boolean);
  if (!words.length) return null;
  return words.map((w, i) => (i === words.length - 1 ? `${quote(w)}*` : quote(w))).join(' ');
}

/** OR of trigrams for the typo-tolerant fallback. */
export function trigramQuery(q: string): string | null {
  const g = [...trigrams(q)];
  if (g.length < 2) return null;
  return g.map(quote).join(' OR ');
}

/** Jaccard similarity of trigram sets, best over a candidate's names. */
export function similarity(q: string, names: string[]): number {
  const a = trigrams(q);
  if (!a.size) return 0;
  let best = 0;
  for (const name of names) {
    for (const word of [name, ...normalize(name).split(' ')]) {
      const b = trigrams(word);
      if (!b.size) continue;
      let inter = 0;
      for (const g of a) if (b.has(g)) inter++;
      const j = inter / (a.size + b.size - inter);
      if (j > best) best = j;
    }
  }
  return best;
}

export interface CityHit {
  geonameid: number;
  name: string;
  search_text: string;
  population: number | null;
}

/** Rank: match quality first, then population. Exact and prefix matches beat fuzzy ones. */
export function rankCities<T extends CityHit>(q: string, hits: T[], fuzzy: boolean): T[] {
  const nq = normalize(q);
  const scored = hits.map((h) => {
    const names = h.search_text.split(' ');
    const full = normalize(h.name);
    let quality: number;
    if (full === nq || h.search_text === nq) quality = 3;
    else if (full.startsWith(nq)) quality = 2.5;
    else if (!fuzzy) quality = 2;
    else quality = similarity(nq, [h.name, h.search_text]) * 2;
    void names;
    const pop = Math.log10((h.population ?? 0) + 10) / 8;
    return { h, score: quality + pop };
  });
  scored.sort((a, b) => b.score - a.score);
  return scored.map((s) => s.h);
}
