/** Flag pictures by country, read once. */
import { SvelteMap } from 'svelte/reactivity';
import { assetBase } from './bridge';
import * as repo from './repo';

const files = new SvelteMap<string, string>();
let asked = false;
export function flagUrl(iso2: string | null | undefined): string | null {
  if (!asked) {
    asked = true;
    void repo.flagFiles().then((f) => f.forEach((v, k) => files.set(k, v)));
  }
  const f = iso2 ? files.get(iso2) : undefined;
  return f ? `${assetBase()}/flags/${f}` : null;
}
