/** Map tiles for the browser build: byte ranges of the .pmtiles files next to the page. */
import { addProtocol, type RequestTransformFunction } from 'maplibre-gl';
import { PMTiles } from 'pmtiles';
import { assetBase } from '../data/bridge';

const archives = new Map<string, PMTiles>();
function archive(name: string): PMTiles {
  let a = archives.get(name);
  if (!a) archives.set(name, (a = new PMTiles(`${assetBase()}/${name}.pmtiles`)));
  return a;
}

/** What the desktop app answers for /archives and /packs. */
export async function listArchives(): Promise<{ name: string; header: { min_zoom: number; max_zoom: number; bounds: number[] } }[]> {
  const out = [];
  for (const name of (await (await fetch(`${assetBase()}/index.json`)).json()) as string[]) {
    const h = await archive(name).getHeader();
    out.push({ name, bundled: true, size: 0, header: { min_zoom: h.minZoom, max_zoom: h.maxZoom, bounds: [h.minLon, h.minLat, h.maxLon, h.maxLat] } });
  }
  return out;
}

export function installTiles(): void {
  addProtocol('atlasweb', async (req, abort) => {
    const [kind, ...rest] = req.url.slice('atlasweb://'.length).split('/');
    const name = kind === 'tiles' ? rest.shift()! : 'terrain';
    const [z, x, y] = rest.map(Number);
    const t = await archive(name).getZxy(z, x, y, abort.signal);
    return { data: t?.data ?? new ArrayBuffer(0) };
  });
}

export const toTiles: RequestTransformFunction = (url) => {
  const m = /\/atlas(?:-\w+)?\/((?:tiles|dem)\/.+)$/.exec(url);
  return m ? { url: `atlasweb://${m[1]}` } : { url };
};
