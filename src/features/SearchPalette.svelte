<script lang="ts">
  import { onMount } from 'svelte';
  import { formatNumber, parseCoords } from '../core/format';
  import { normalize } from '../core/search/normalize';
  import * as repo from '../data/repo';
  import { store, type Selection } from '../data/store.svelte';
  import { t } from '../i18n';
  import Icon from '../ui/Icon.svelte';

  let { onPick, onClose }: { onPick: (s: Selection) => void; onClose: () => void } = $props();

  interface Item {
    key: string;
    label: string;
    sub: string;
    kind: string;
    run: () => void | Promise<void>;
  }

  let q = $state('');
  let items = $state<Item[]>([]);
  let active = $state(0);
  let input: HTMLInputElement;
  let seq = 0;

  onMount(() => input.focus());

  const actions: Item[] = [
    { key: 'a:stats', label: t('palette.openStats'), sub: '', kind: t('palette.action'), run: () => void (store.screen = 'stats') },
    { key: 'a:places', label: t('palette.openPlaces'), sub: '', kind: t('palette.action'), run: () => void (store.screen = 'places') },
    { key: 'a:countries', label: t('palette.openCountries'), sub: '', kind: t('palette.action'), run: () => void (store.screen = 'countries') },
    { key: 'a:status', label: t('palette.statusMode'), sub: 'S', kind: t('palette.action'), run: () => store.setSetting('mode', 'status') },
    { key: 'a:explore', label: t('palette.exploreMode'), sub: 'E', kind: t('palette.action'), run: () => store.setSetting('mode', 'explore') },
    { key: 'a:settings', label: t('palette.openSettings'), sub: '', kind: t('palette.action'), run: () => void (store.screen = 'settings') },
  ];

  $effect(() => {
    const query = q;
    const my = ++seq;
    void run(query, my);
  });

  async function run(query: string, my: number): Promise<void> {
    const nq = normalize(query);
    if (!nq) {
      items = actions;
      active = 0;
      return;
    }
    const out: Item[] = [];
    const coords = parseCoords(query);
    if (coords) {
      out.push({
        key: 'coords', label: t('palette.goToCoords', { lat: coords.lat, lon: coords.lon }), sub: '', kind: t('palette.coords'),
        run: async () => {
          const loc = await repo.locate(coords.lon, coords.lat);
          onPick({ kind: 'draft', lat: coords.lat, lon: coords.lon, name: '', iso2: loc.iso2, admin1: loc.admin1, cityId: null, snappedKm: null });
        },
      });
    }
    for (const p of store.livePlaces) {
      if (normalize(p.name).includes(nq)) {
        out.push({ key: `p:${p.id}`, label: p.name, sub: [store.regionName(p.admin1_code), store.countryName(p.country_iso2)].filter(Boolean).join(', '), kind: t('palette.yourPlace'), run: () => onPick({ kind: 'place', id: p.id }) });
      }
      if (out.length > 6) break;
    }
    for (const c of store.ref.countries) {
      const n = normalize(c.name);
      if (n.startsWith(nq) || (nq.length > 2 && n.includes(nq)) || c.iso2.toLowerCase() === nq) {
        out.push({ key: `c:${c.iso2}`, label: c.name, sub: c.continent ?? '', kind: t('type.country'), run: () => onPick({ kind: 'country', iso2: c.iso2 }) });
      }
    }
    let nRegions = 0;
    for (const r of store.ref.admin1) {
      if (nRegions >= 5) break;
      if (normalize(r.name).startsWith(nq)) {
        nRegions++;
        out.push({ key: `r:${r.code}`, label: r.name, sub: store.countryName(r.iso2), kind: r.type ?? t('type.region'), run: () => onPick({ kind: 'region', code: r.code, lat: r.lat, lon: r.lon }) });
      }
    }
    const cities = await repo.searchCities(query, 10);
    if (my !== seq) return;
    for (const c of cities) {
      out.push({
        key: `city:${c.geonameid}`, label: c.name,
        sub: [store.countryName(c.country_iso2), c.population ? t('palette.pop', { n: formatNumber(c.population) }) : ''].filter(Boolean).join(' · '),
        kind: t('type.town'),
        run: () => {
          const existing = store.livePlaces.find((p) => p.ref_kind === 'city' && p.ref_id === String(c.geonameid));
          if (existing) onPick({ kind: 'place', id: existing.id });
          else onPick({ kind: 'draft', lat: c.lat, lon: c.lon, name: c.name, iso2: c.country_iso2, admin1: null, cityId: c.geonameid, snappedKm: null });
        },
      });
    }
    for (const a of actions) if (normalize(a.label).includes(nq)) out.push(a);
    items = out.slice(0, 30);
    active = 0;
  }

  async function choose(i: number): Promise<void> {
    const it = items[i];
    if (!it) return;
    onClose();
    if (store.screen !== 'map' && it.key.match(/^(p|c|r|city|coords):/)) store.screen = 'map';
    await it.run();
  }

  function key(e: KeyboardEvent): void {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      active = Math.min(items.length - 1, active + 1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      active = Math.max(0, active - 1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      void choose(active);
    } else if (e.key === 'Escape') onClose();
  }
</script>

<div class="overlay" role="presentation" onclick={onClose}>
  <div class="palette" role="dialog" aria-modal="true" aria-label={t('palette.title')} tabindex="-1" onclick={(e) => e.stopPropagation()} onkeydown={key}>
    <div class="palette-input">
      <Icon name="search" />
      <input bind:this={input} bind:value={q} placeholder={t('palette.placeholder')} aria-label={t('palette.placeholder')} role="combobox" aria-expanded="true" aria-controls="palette-list" aria-activedescendant={items[active] ? `pi-${active}` : undefined} data-testid="search-input" />
      <kbd>Esc</kbd>
    </div>
    <ul id="palette-list" role="listbox">
      {#each items as it, i (it.key)}
        <li id="pi-{i}" role="option" aria-selected={i === active} class:active={i === active} onmouseenter={() => (active = i)} onclick={() => choose(i)} onkeydown={() => {}}>
          <span class="label">{it.label}</span>
          <span class="sub">{it.sub}</span>
          <span class="kind">{it.kind}</span>
        </li>
      {/each}
      {#if q && !items.length}<li class="empty">{t('palette.none')}</li>{/if}
    </ul>
  </div>
</div>
