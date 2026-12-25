/**
 * The browser build keeps rarely used reference tables in files of their own, so that the site
 * opens after a small download. A statement that names one of these tables says which file it needs.
 */
export type Part = 'geom' | 'search' | 'districts' | 'peaks';

const PART_OF: [RegExp, Part][] = [
  [/^admin_(geom|rtree)$/, 'geom'],
  [/^cities_tri$/, 'search'],
  [/^district_(geom|rtree)$/, 'districts'],
  [/^peaks(_fts|_rtree)?$/, 'peaks'],
];

/** Points `ref.table` at the schema that holds it and lists the files needed. */
export function route(sql: string): { sql: string; parts: Part[] } {
  const parts = new Set<Part>();
  const out = sql.replace(/\bref\.(\w+)/g, (whole, table: string) => {
    const hit = PART_OF.find(([re]) => re.test(table));
    if (!hit) return whole;
    parts.add(hit[1]);
    return `ref_${hit[1]}.${table}`;
  });
  return { sql: out, parts: [...parts] };
}
