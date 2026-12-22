<script lang="ts">
  import { onMount } from 'svelte';
  import { computeStatus } from './core/status';
  import { assetBase } from './data/bridge';
  import * as repo from './data/repo';
  import { store, type Selection } from './data/store.svelte';
  import AboutPanel from './features/AboutPanel.svelte';
  import AreaCard from './features/AreaCard.svelte';
  import CountriesPanel from './features/CountriesPanel.svelte';
  import DraftCard from './features/DraftCard.svelte';
  import MapToolbar from './features/MapToolbar.svelte';
  import Onboarding from './features/Onboarding.svelte';
  import PlaceCard from './features/PlaceCard.svelte';
  import PlacesPanel from './features/PlacesPanel.svelte';
  import SearchPalette from './features/SearchPalette.svelte';
  import SettingsPanel from './features/SettingsPanel.svelte';
  import StatsPanel from './features/StatsPanel.svelte';
  import TrashPanel from './features/TrashPanel.svelte';
  import { t } from './i18n';
  import { MapController, type ClickTarget } from './map/controller';
  import { filterVisits, pinFeatures, shadingMaps } from './map/sync';
  import { applyThemeTokens, resolveTheme } from './themes';
  import Icon from './ui/Icon.svelte';
  import Toasts from './ui/Toasts.svelte';

  let mapEl: HTMLDivElement;
  let ctl = $state<MapController | null>(null);
  let mapReady = $state(false);
  let basemapMissing = $state(false);
  let systemDark = $state(typeof matchMedia !== 'undefined' && matchMedia('(prefers-color-scheme: dark)').matches);

  const theme = $derived.by(() => {
    void systemDark;
    return resolveTheme(store.settings.theme);
  });

  // Shading follows the year/companion filters; with no filter it is the full status.
  const filtered = $derived(filterVisits(store.visits, store.settings.filters));
  const mapStatus = $derived(
    filtered === store.visits
      ? store.status
      : computeStatus({ places: store.places, visits: filtered, overrides: store.overrides, admin1: store.ref.admin1, countries: store.ref.countries }),
  );

  const screens = [
    { id: 'map', icon: 'map', label: 'nav.map', key: '' },
    { id: 'places', icon: 'list', label: 'nav.places', key: '' },
    { id: 'countries', icon: 'globe', label: 'nav.countries', key: '' },
    { id: 'stats', icon: 'stats', label: 'nav.stats', key: '' },
    { id: 'trash', icon: 'trash', label: 'nav.trash', key: '' },
    { id: 'settings', icon: 'settings', label: 'nav.settings', key: '' },
    { id: 'about', icon: 'info', label: 'nav.about', key: '' },
  ] as const;

  onMount(() => {
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const onMq = () => (systemDark = mq.matches);
    mq.addEventListener('change', onMq);
    void store.init();
    window.addEventListener('keydown', onKey);
    const ro = new ResizeObserver(() => ctl?.resize());
    ro.observe(mapEl);
    return () => {
      mq.removeEventListener('change', onMq);
      window.removeEventListener('keydown', onKey);
      ro.disconnect();
      ctl?.destroy();
    };
  });

  $effect(() => applyThemeTokens(theme));

  // Create the map once data is loaded.
  $effect(() => {
    if (!store.ready || ctl) return;
    void (async () => {
      const base = assetBase();
      let basemap: { maxzoom: number } | null = null;
      try {
        const archives = (await (await fetch(`${base}/archives`)).json()) as { name: string; header: { max_zoom: number } }[];
        const b = archives.find((a) => a.name === 'basemap');
        if (b) basemap = { maxzoom: b.header.max_zoom };
      } catch {
        basemap = null;
      }
      basemapMissing = !basemap;
      ctl = new MapController({
        container: mapEl,
        base,
        basemap,
        theme,
        mode: store.settings.mode,
        camera: store.settings.camera,
        onClick: handleMapClick,
        onMove: (camera) => {
          clearTimeout(cameraTimer);
          cameraTimer = setTimeout(() => void store.setSetting('camera', camera), 800);
        },
        onReady: () => (mapReady = true),
      });
    })();
  });
  let cameraTimer: ReturnType<typeof setTimeout>;

  $effect(() => {
    ctl?.setTheme(theme);
  });
  $effect(() => {
    ctl?.setMode(store.settings.mode);
  });
  $effect(() => {
    if (!ctl) return;
    const m = shadingMaps(mapStatus, store.ref, store.settings.shadeRegions);
    ctl.setShading(m.countries, m.regions);
  });
  $effect(() => {
    if (!ctl) return;
    const sel = store.selection;
    ctl.setPins(pinFeatures(store.places, mapStatus.places, store.settings.filters, sel?.kind === 'place' ? sel.id : null));
  });
  $effect(() => {
    if (!ctl) return;
    const sel = store.selection;
    if (sel?.kind === 'country') ctl.select({ source: 'admin0', ids: store.ref.countryFids.get(sel.iso2) ?? [] });
    else if (sel?.kind === 'region') {
      const r = store.regionByCode.get(sel.code);
      ctl.select(r ? { source: 'admin1', ids: [r.fid] } : null);
    } else ctl.select(null);
  });
  $effect(() => {
    if (ctl) ctl.moving = store.movingPlaceId !== null;
  });

  async function handleMapClick(target: ClickTarget): Promise<void> {
    if (store.movingPlaceId) {
      const id = store.movingPlaceId;
      store.movingPlaceId = null;
      await repo.updatePlace(id, { lat: target.lngLat.lat, lon: target.lngLat.lon });
      store.toast(t('toast.moved'), { undo: false });
      store.selection = { kind: 'place', id };
      return;
    }
    if (target.kind === 'place' && target.id) select({ kind: 'place', id: target.id });
    else if (target.kind === 'region' && target.code) select({ kind: 'region', code: target.code, lat: target.lngLat.lat, lon: target.lngLat.lon });
    else if (target.kind === 'country' && target.iso2) select({ kind: 'country', iso2: target.iso2 });
    else store.selection = null;
  }

  function select(sel: Selection): void {
    store.selection = sel;
  }

  function onKey(e: KeyboardEvent): void {
    const mod = e.ctrlKey || e.metaKey;
    const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement;
    if (mod && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      store.paletteOpen = !store.paletteOpen;
    } else if (e.key === 'Escape') {
      if (store.paletteOpen) store.paletteOpen = false;
      else if (store.movingPlaceId) store.movingPlaceId = null;
      else if (store.selection) store.selection = null;
      else if (store.screen !== 'map') store.screen = 'map';
    } else if (mod && e.key.toLowerCase() === 'z' && !typing) {
      e.preventDefault();
      void doUndo();
    } else if (!typing && !mod && !e.altKey) {
      if (e.key === '/') {
        e.preventDefault();
        store.paletteOpen = true;
      } else if (e.key === 'e') void store.setSetting('mode', 'explore');
      else if (e.key === 's') void store.setSetting('mode', 'status');
    }
  }

  async function doUndo(): Promise<void> {
    const e = await repo.undoLast();
    store.toast(e ? t('toast.undone', { what: t(e.label) }) : t('toast.nothingToUndo'));
  }

  export function flyToSelection(sel: Selection): void {
    if (!ctl) return;
    if (sel.kind === 'place') {
      const p = store.placeById.get(sel.id);
      if (p?.lat != null && p.lon != null) ctl.flyTo(p.lon, p.lat);
    } else if (sel.kind === 'country') {
      const row = store.countryByIso.get(sel.iso2);
      if (row?.bbox) ctl.fitBounds(JSON.parse(row.bbox) as [number, number, number, number], 5);
      else if (row?.lat != null && row.lon != null) ctl.flyTo(row.lon, row.lat, 4);
    } else if (sel.kind === 'region') {
      ctl.flyTo(sel.lon, sel.lat, 5.5);
    } else if (sel.kind === 'draft') ctl.flyTo(sel.lon, sel.lat, 7);
  }

  function openFromPanel(sel: Selection): void {
    store.selection = sel;
    flyToSelection(sel);
  }
</script>

<div class="app" class:has-panel={store.screen !== 'map'} class:has-card={!!store.selection}>
  <nav class="rail" aria-label={t('nav.label')}>
    <div class="brand" title="Atlas"><Icon name="pin" size={22} /></div>
    {#each screens as s}
      <button class="rail-btn" class:active={store.screen === s.id} onclick={() => (store.screen = s.id)} aria-label={t(s.label)} title={t(s.label)} aria-current={store.screen === s.id ? 'page' : undefined}>
        <Icon name={s.icon} size={20} />
        <span>{t(s.label)}</span>
      </button>
    {/each}
  </nav>

  {#if store.screen !== 'map'}
    <section class="panel" aria-label={t(`nav.${store.screen}`)}>
      {#if store.screen === 'places'}<PlacesPanel onOpen={openFromPanel} />
      {:else if store.screen === 'countries'}<CountriesPanel onOpen={openFromPanel} />
      {:else if store.screen === 'stats'}<StatsPanel onOpen={openFromPanel} />
      {:else if store.screen === 'settings'}<SettingsPanel />
      {:else if store.screen === 'about'}<AboutPanel />
      {:else if store.screen === 'trash'}<TrashPanel />{/if}
    </section>
  {/if}

  <main class="map-wrap">
    <div class="map" bind:this={mapEl} data-testid="map" data-ready={mapReady ? 'true' : 'false'}></div>
    {#if store.ready}
      <MapToolbar {basemapMissing} onOpenPalette={() => (store.paletteOpen = true)} />
    {/if}
    {#if store.movingPlaceId}
      <div class="banner" role="status">{t('move.hint')} <button class="link" onclick={() => (store.movingPlaceId = null)}>{t('common.cancel')}</button></div>
    {/if}
    {#if store.error}
      <div class="banner error" role="alert">{t('error.startup')}: {store.error}</div>
    {/if}
  </main>

  {#if store.selection}
    <aside class="card" aria-label={t('card.label')}>
      <button class="icon-btn close" onclick={() => (store.selection = null)} aria-label={t('common.close')}><Icon name="close" /></button>
      {#key store.selection}
        {#if store.selection.kind === 'place'}<PlaceCard id={store.selection.id} onFly={() => store.selection && flyToSelection(store.selection)} />
        {:else if store.selection.kind === 'draft'}<DraftCard draft={store.selection} />
        {:else}<AreaCard selection={store.selection} onOpen={openFromPanel} />{/if}
      {/key}
    </aside>
  {/if}

  {#if store.paletteOpen}
    <SearchPalette onPick={openFromPanel} onClose={() => (store.paletteOpen = false)} />
  {/if}
  {#if store.ready && !store.settings.onboarded}
    <Onboarding />
  {/if}
  <Toasts onUndo={doUndo} />
</div>
