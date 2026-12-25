<script lang="ts">
  import { onMount } from 'svelte';
  import { formatNumber, parseCoords } from '../core/format';
  import { normalize } from '../core/search/normalize';
  import * as repo from '../data/repo';
  import { store, type Screen, type Selection } from '../data/store.svelte';
  import { t } from '../i18n';
  import Icon from '../ui/Icon.svelte';

  let { onPick, onClose }: { onPick: (s: Selection) => void; onClose: () => void } = $props();

  interface Item {
    key: string;
    label: string;
    sub: string;
    kind: string;
    icon: string;
    run: () => void | Promise<void>;
  }

  let q = $state('');
  let items = $state<Item[]>([]);
  let active = $state(0);
  let input: HTMLInputElement;
  let seq = 0;

  onMount(() => input.focus());

  const act = (key: string, label: string, icon: string, run: () => void | Promise<void>, sub = ''): Item => ({ key: `a:${key}`, label, sub, icon, kind: t('palette.action'), run });
  const SCREENS: [Screen, string][] = [
    ['places', 'list'], ['trips', 'route'], ['treks', 'mountain'], ['peaks', 'flag'], ['timeline', 'clock'], ['countries', 'globe'], ['stats', 'stats'],
    ['insights', 'bulb'], ['achievements', 'trophy'], ['games', 'game'], ['hologram', 'holo'], ['studio', 'image'], ['settings', 'settings'], ['trash', 'trash'], ['about', 'info'],
  ];
  const actions: Item[] = [
    ...SCREENS.map(([id, icon]) => act(id, t('palette.open', { name: t(`nav.${id}`) }), icon, () => void (store.screen = id))),
    ...(['explore', 'status', 'scratch', 'heatmap'] as const).map((m) => act(`mode-${m}`, t('palette.mode', { name: t(`mode.${m}`) }), 'map', () => store.setSetting('mode', m), { explore: 'E', status: 'S', scratch: 'C', heatmap: 'H' }[m])),
    act('globe', t('toolbar.globe'), 'globe', () => store.setSetting('globe', !store.settings.globe), 'G'),
    ...(store.districtTotals ? [act('districts', store.settings.districts ? t('palette.districtsOff') : t('filters.districts'), 'layers', () => store.setSetting('districts', !store.settings.districts), 'D')] : []),
    ...(['system', 'light', 'dark', 'vintage', 'minimal', 'high-contrast'] as const).map((x) => act(`theme-${x}`, t('palette.theme', { name: t(`theme.${x}`) }), 'settings', () => store.setSetting('theme', x))),
    act('shortcuts', t('about.shortcuts'), 'info', () => void (store.shortcutsOpen = true), '?'),
  ];

  $effect(() => {
    const query = q;
    const my = ++seq;
    void run(query, my);
  });

  /** Why a city turned up whose name looks nothing like what was typed. */
  function otherName(c: repo.CityRow, nq: string): string {
    if (normalize(c.name).includes(nq)) return '';
    const alt = (c.alt_names ?? '').split('|').find((x) => normalize(x).startsWith(nq));
    return alt ? t('palette.also', { name: alt }) : '';
  }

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
        key: 'coords', label: t('palette.goToCoords', { lat: coords.lat, lon: coords.lon }), sub: '', kind: t('palette.coords'), icon: 'pin',
        run: async () => {
          const loc = await repo.locate(coords.lon, coords.lat);
          onPick({ kind: 'draft', lat: coords.lat, lon: coords.lon, name: '', iso2: loc.iso2, admin1: loc.admin1, cityId: null, snappedKm: null });
        },
      });
    }
    for (const p of store.livePlaces) {
      if (normalize(p.name).includes(nq)) {
        out.push({ key: `p:${p.id}`, label: p.name, sub: [store.regionName(p.admin1_code), store.countryName(p.country_iso2)].filter(Boolean).join(', '), kind: t('palette.yourPlace'), icon: 'pin', run: () => onPick({ kind: 'place', id: p.id }) });
      }
      if (out.length > 6) break;
    }
    let nTrips = 0;
    for (const x of store.liveTrips) {
      if (nTrips >= 4 || !normalize(x.name).includes(nq)) continue;
      nTrips++;
      out.push({ key: `t:${x.id}`, label: x.name, sub: '', kind: t('palette.trip'), icon: 'route', run: () => { store.focusTripId = x.id; store.screen = 'trips'; } });
    }
    let nTreks = 0;
    for (const x of store.liveTreks) {
      if (nTreks >= 4 || !normalize(x.name).includes(nq)) continue;
      nTreks++;
      out.push({ key: `k:${x.id}`, label: x.name, sub: '', kind: t('palette.trek'), icon: 'mountain', run: () => { store.focusTrekId = x.id; store.screen = 'treks'; } });
    }
    for (const c of store.ref.countries) {
      const n = normalize(c.name);
      if (n.startsWith(nq) || (nq.length > 2 && n.includes(nq)) || c.iso2.toLowerCase() === nq) {
        out.push({ key: `c:${c.iso2}`, label: c.name, sub: c.continent ?? '', kind: t('type.country'), icon: 'globe', run: () => onPick({ kind: 'country', iso2: c.iso2 }) });
      }
    }
    let nRegions = 0;
    for (const r of store.ref.admin1) {
      if (nRegions >= 5) break;
      if (normalize(r.name).startsWith(nq)) {
        nRegions++;
        out.push({ key: `r:${r.code}`, label: r.name, sub: store.countryName(r.iso2), kind: r.type ?? t('type.region'), icon: 'map', run: () => onPick({ kind: 'region', code: r.code, lat: r.lat, lon: r.lon }) });
      }
    }
    const cities = await repo.searchCities(query, 10);
    if (my !== seq) return;
    for (const c of cities) {
      out.push({
        key: `city:${c.geonameid}`, label: c.name,
        sub: [otherName(c, nq), store.countryName(c.country_iso2), c.population ? t('palette.pop', { n: formatNumber(c.population) }) : ''].filter(Boolean).join(' · '),
        kind: t('type.town'), icon: 'pin',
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

  // Keep the highlighted row in view while moving with the arrow keys.
  $effect(() => document.getElementById(`pi-${active}`)?.scrollIntoView({ block: 'nearest' }));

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
    } else if (e.key === 'Home' && e.ctrlKey) active = 0;
    else if (e.key === 'End' && e.ctrlKey) active = items.length - 1;
    else if (e.key === 'Escape') onClose();
  }
</script>

<div class="overlay" role="presentation" onclick={onClose}>
  <div class="palette" role="dialog" aria-modal="true" aria-label={t('palette.title')} tabindex="-1" onclick={(e) => e.stopPropagation()} onkeydown={key}>
    <div class="palette-input">
      <Icon name="search" />
      <input bind:this={input} bind:value={q} placeholder={t('palette.placeholder')} aria-label={t('palette.placeholder')} role="combobox" aria-expanded="true" aria-controls="palette-list" aria-activedescendant={items[active] ? `pi-${active}` : undefined} data-testid="search-input" />
      <kbd>Esc</kbd>
      <button class="icon-btn touch-only" onclick={onClose} aria-label={t('common.close')}><Icon name="close" /></button>
    </div>
    <ul id="palette-list" role="listbox">
      {#each items as it, i (it.key)}
        <li id="pi-{i}" role="option" aria-selected={i === active} class:active={i === active} onmouseenter={() => (active = i)} onclick={() => choose(i)} onkeydown={() => {}}>
          <Icon name={it.icon} size={16} />
          <span class="label">{it.label}</span>
          {#if it.key.startsWith('a:') && it.sub.length === 1}<span class="sub"><kbd>{it.sub}</kbd></span>{:else}<span class="sub">{it.sub}</span>{/if}
          <span class="kind">{it.kind}</span>
        </li>
      {/each}
      {#if q && !items.length}<li class="empty">{t('palette.none')}</li>{/if}
    </ul>
    <p class="palette-foot muted small"><kbd>↑</kbd> <kbd>↓</kbd> {t('palette.move')} · <kbd>↵</kbd> {t('palette.choose')} · <kbd>?</kbd> {t('palette.keys')}</p>
  </div>
</div>
