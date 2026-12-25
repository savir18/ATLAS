<script lang="ts">
  import { fuzzy, formatRange } from '../core/dates';
  import { haversineKm } from '../core/geo/distance';
  import { formatDistance, formatHeight } from '../core/format';
  import { profile, type ProcessedTrack } from '../core/gpx/gpx';
  import { formatDuration } from '../core/trips';
  import { saveText } from '../data/files';
  import { bridge } from '../data/bridge';
  import { store, type Selection } from '../data/store.svelte';
  import * as treksRepo from '../data/treksRepo';
  import { t } from '../i18n';
  import ElevationChart from '../ui/ElevationChart.svelte';
  import Icon from '../ui/Icon.svelte';
  import { autosave } from '../ui/autosave';
  import TrekPlanner from './TrekPlanner.svelte';

  let { onOpen, onFit, onDetectPeaks }: { onOpen: (s: Selection) => void; onFit: (bbox: [number, number, number, number]) => void; onDetectPeaks: (trekId: string, track: ProcessedTrack) => void } = $props();

  let importing = $state(false);
  let fileInput: HTMLInputElement;
  let detail = $state<ProcessedTrack | null>(null);
  let chartIndex = $state<number | null>(null);

  const trek = $derived(store.focusTrekId ? store.liveTreks.find((x) => x.id === store.focusTrekId) : undefined);
  const stops = $derived(trek ? store.trekStops.filter((s) => s.trek_id === trek.id) : []);
  const prof = $derived(detail ? profile(detail.segments) : null);
  const unit = $derived(store.settings.units === 'imperial' ? ('mi' as const) : ('km' as const));
  const hUnit = $derived(store.settings.units === 'imperial' ? ('ft' as const) : ('m' as const));
  const totals = $derived.by(() => {
    const list = store.liveTreks;
    return {
      n: list.length,
      km: list.reduce((a, x) => a + (x.distance_km ?? 0), 0),
      ascent: list.reduce((a, x) => a + (x.ascent_m ?? 0), 0),
      highest: Math.max(0, ...list.map((x) => x.max_elev_m ?? 0)),
    };
  });

  $effect(() => {
    const tr = trek;
    detail = null;
    chartIndex = null;
    if (tr) void treksRepo.trekSegments(tr).then((d) => (detail = d));
  });

  // Map hover on the track moves the chart cursor.
  $effect(() => {
    const h = store.trekHover;
    if (!h || !prof) return;
    let best = 0;
    let bd = Infinity;
    for (let i = 0; i < prof.lat.length; i++) {
      const d = (prof.lat[i] - h.lat) ** 2 + (prof.lon[i] - h.lon) ** 2;
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    chartIndex = best;
  });

  function chartHover(i: number | null): void {
    if (!prof || i === null) {
      store.trekHover = null;
      return;
    }
    store.trekHover = { lat: prof.lat[i], lon: prof.lon[i] };
  }

  async function importFiles(e: Event): Promise<void> {
    const files = [...((e.currentTarget as HTMLInputElement).files ?? [])];
    if (!files.length) return;
    importing = true;
    let last: string | null = null;
    for (const f of files) {
      try {
        const r = await treksRepo.importGpx(await f.text(), f.name, store.locatedWith());
        last = r.trekId;
        store.toast(r.duplicate ? t('toast.trekDuplicate', { name: f.name }) : t('toast.trekImported', { name: r.track.name ?? f.name, km: r.track.stats.distanceKm.toFixed(1) }), { undo: true });
      } catch (err) {
        store.toast(t('toast.trekFailed', { name: f.name, e: String(err) }), { kind: 'error' });
      }
    }
    importing = false;
    fileInput.value = '';
    if (last) {
      store.focusTrekId = last;
    }
  }

  function open(id: string): void {
    store.focusTrekId = id;
  }
  // Shows the trek on the map, wherever it was opened from: this list, search or an import.
  $effect(() => {
    const id = store.focusTrekId;
    if (!id) return;
    const timer = setTimeout(() => {
      const tr = store.treks.find((x) => x.id === id);
      const bb = tr && treksRepo.trekBbox(tr);
      if (bb) onFit(bb);
    }, 100);
    return () => clearTimeout(timer);
  });

  async function exportGpx(): Promise<void> {
    if (!trek) return;
    const text = await bridge.readTrekFile(trek.id);
    if (text) await saveText(`${trek.name.replace(/[^\p{L}\p{N} _.-]+/gu, '')}.gpx`, text, 'application/gpx+xml');
  }

  async function del(): Promise<void> {
    if (!trek) return;
    await treksRepo.deleteTrek(trek);
    store.focusTrekId = null;
    store.toast(t('toast.trekDeleted'), { undo: true });
  }

  /** Per-day distance and climb between consecutive camps. */
  const days = $derived.by(() => {
    if (!detail || !stops.some((s) => s.type === 'camp')) return [];
    const pts = detail.segments.flat();
    const idxOf = (lat: number, lon: number) => {
      let b = 0, bd = Infinity;
      pts.forEach((p, i) => { const d = (p.lat - lat) ** 2 + (p.lon - lon) ** 2; if (d < bd) { bd = d; b = i; } });
      return b;
    };
    const camps = stops.filter((s) => s.type === 'camp' && s.lat !== null).map((s) => ({ s, i: idxOf(s.lat!, s.lon!) })).sort((a, b) => a.i - b.i);
    const cuts = [0, ...camps.map((c) => c.i), pts.length - 1];
    const out = [];
    for (let d = 1; d < cuts.length; d++) {
      let km = 0, up = 0, down = 0;
      for (let i = cuts[d - 1] + 1; i <= cuts[d]; i++) {
        km += haversineKm(pts[i - 1].lat, pts[i - 1].lon, pts[i].lat, pts[i].lon);
        const dz = (pts[i].ele ?? 0) - (pts[i - 1].ele ?? 0);
        if (dz > 0) up += dz; else down -= dz;
      }
      if (km < 0.05) continue;
      out.push({ day: out.length + 1, km, up: Math.round(up), down: Math.round(down), sleep: camps[d - 1]?.s.elevation_m ?? pts[cuts[d]].ele, to: camps[d - 1]?.s.name ?? t('treks.finish') });
    }
    return out;
  });
  /** A field can be saved while its panel is closing, when the open item is already gone: ask the field whose it is. */
  const owner = (e: { currentTarget: HTMLElement }) => e.currentTarget.dataset.id!;
</script>

{#if !trek}
  <header class="panel-head">
    <h1>{t('treks.title')}</h1>
    <input bind:this={fileInput} type="file" accept=".gpx,application/gpx+xml" multiple class="sr-only" id="gpx-input" onchange={importFiles} data-testid="gpx-input" />
    <label for="gpx-input" class="button primary" aria-disabled={importing}><Icon name="plus" size={16} /> {importing ? t('treks.importing') : t('treks.import')}</label>
  </header>
  {#if totals.n}
    <div class="trip-summary pad-x">
      <div><b>{totals.n}</b><span>{t('treks.count')}</span></div>
      <div><b>{formatDistance(totals.km, unit)}</b><span>{t('trips.distance')}</span></div>
      <div><b>{formatHeight(totals.ascent, hUnit)}</b><span>{t('treks.ascent')}</span></div>
      <div><b>{formatHeight(totals.highest, hUnit)}</b><span>{t('treks.highest')}</span></div>
    </div>
  {:else}
    <p class="muted pad">{t('treks.empty')}</p>
  {/if}
  <ul class="list">
    {#each store.liveTreks as x (x.id)}
      <li>
        <button class="row" onclick={() => open(x.id)}>
          <Icon name="mountain" size={16} />
          <span class="grow"><strong>{x.name}</strong><span class="muted small">{x.start_date ? formatRange(fuzzy(x.start_date, x.date_precision), x.end_date ? fuzzy(x.end_date, x.date_precision) : null) : t('visit.undated')} · {formatDistance(x.distance_km ?? 0, unit)}{x.ascent_m ? ` · ↑ ${formatHeight(x.ascent_m, hUnit)}` : ''}</span></span>
          <Icon name="chevron" size={16} />
        </button>
      </li>
    {/each}
  </ul>
{:else}
  <header class="panel-head" data-testid="trek-detail">
    <button class="link back" onclick={() => (store.focusTrekId = null)}>← {t('treks.all')}</button>
    <input use:autosave={{ id: trek.id, value: trek.name, required: true, save: (v, id) => treksRepo.updateTrek(id, { name: v.trim() }) }} class="title-input" aria-label={t('trips.name')} />
    <p class="muted small">{trek.start_date ? formatRange(fuzzy(trek.start_date, trek.date_precision), trek.end_date ? fuzzy(trek.end_date, trek.date_precision) : null) : t('visit.undated')} · <button class="link" onclick={() => onOpen({ kind: 'place', id: trek.place_id })}>{store.countryName(store.placeById.get(trek.place_id)?.country_iso2)}</button></p>
  </header>
  <div class="trek-stats pad-x">
    <div><b>{formatDistance(trek.distance_km ?? 0, unit)}</b><span>{t('trips.distance')}</span></div>
    <div><b>{trek.ascent_m !== null ? formatHeight(trek.ascent_m, hUnit) : '—'}</b><span>{t('treks.ascent')}</span></div>
    <div><b>{trek.descent_m !== null ? formatHeight(trek.descent_m, hUnit) : '—'}</b><span>{t('treks.descent')}</span></div>
    <div><b>{trek.max_elev_m !== null ? formatHeight(trek.max_elev_m, hUnit) : '—'}</b><span>{t('treks.highest')}</span></div>
    <div><b>{trek.min_elev_m !== null ? formatHeight(trek.min_elev_m, hUnit) : '—'}</b><span>{t('treks.lowest')}</span></div>
    <div><b>{trek.moving_time_s ? formatDuration(trek.moving_time_s / 3600) : '—'}</b><span>{t('treks.moving')}</span></div>
  </div>
  {#if prof && prof.ele.some((e) => e !== null)}
    <div class="pad-x"><h3>{t('treks.profile')}</h3>
      <ElevationChart km={prof.km} ele={prof.ele} cursorIndex={chartIndex} onHover={chartHover} units={store.settings.units} />
    </div>
  {:else if !detail}
    <p class="muted pad">{t('treks.loading')}</p>
  {/if}

  {#if days.length}
    <div class="pad-x">
      <h3>{t('treks.days')}</h3>
      <table class="days">
        <thead><tr><th>{t('treks.day')}</th><th>{t('treks.to')}</th><th>{unit}</th><th>↑</th><th>↓</th><th>{t('treks.sleep')}</th></tr></thead>
        <tbody>{#each days as d}<tr><td>{d.day}</td><td>{d.to}</td><td>{d.km.toFixed(1)}</td><td>{d.up}</td><td>{d.down}</td><td>{d.sleep !== null && d.sleep !== undefined ? Math.round(d.sleep) : '—'}</td></tr>{/each}</tbody>
      </table>
    </div>
  {/if}

  {#if detail}<TrekPlanner {trek} {detail} />{/if}

  <div class="pad-x">
    <h3>{t('treks.waypoints')}</h3>
    {#if !stops.length}<p class="muted small">{t('treks.noWaypoints')}</p>{/if}
    <ul class="list compact">
      {#each stops as s (s.id)}
        <li class="wp">
          <input use:autosave={{ id: s.id, value: s.name ?? '', save: (v, id) => treksRepo.updateTrekStop(id, { name: v }) }} aria-label={t('place.name')} />
          <select value={s.type ?? 'other'} onchange={(e) => treksRepo.updateTrekStop(s.id, { type: e.currentTarget.value as 'camp' })} aria-label={t('treks.stopType')}>
            {#each ['camp', 'pass', 'summit', 'village', 'other'] as ty}<option value={ty}>{t(`stopType.${ty}`)}</option>{/each}
          </select>
          <span class="muted small">{s.elevation_m !== null ? formatHeight(s.elevation_m, hUnit) : ''}</span>
          <button class="icon-btn" onclick={() => treksRepo.removeTrekStop(s.id)} aria-label={t('trips.removeStop')}><Icon name="close" size={14} /></button>
        </li>
      {/each}
    </ul>
    {#if chartIndex !== null && prof}
      <button class="small-btn" onclick={() => treksRepo.addTrekStop(trek.id, stops.length, prof.lat[chartIndex!], prof.lon[chartIndex!], prof.ele[chartIndex!], 'camp', t('treks.camp', { n: stops.filter((x) => x.type === 'camp').length + 1 }))}><Icon name="plus" size={14} /> {t('treks.addCampHere')}</button>
    {/if}

    <h3>{t('treks.details')}</h3>
    <div class="row2">
      <label>{t('treks.difficulty')}
        <select data-id={trek.id} value={trek.difficulty ?? ''} onchange={(e) => treksRepo.updateTrek(owner(e), { difficulty: e.currentTarget.value || null })}>
          <option value="">—</option>{#each ['easy', 'moderate', 'hard', 'very-hard', 'extreme'] as d}<option value={d}>{t(`difficulty.${d}`)}</option>{/each}
        </select>
      </label>
      <label>{t('visit.rating')}
        <select data-id={trek.id} value={trek.rating ?? ''} onchange={(e) => treksRepo.updateTrek(owner(e), { rating: e.currentTarget.value ? Number(e.currentTarget.value) : null })}>
          <option value="">—</option>{#each [1, 2, 3, 4, 5] as n}<option value={n}>{'★'.repeat(n)}</option>{/each}
        </select>
      </label>
    </div>
    <label>{t('treks.weather')}<input use:autosave={{ id: trek.id, value: trek.weather ?? '', save: (v, id) => treksRepo.updateTrek(id, { weather: v || null }) }} /></label>
    <label>{t('treks.gear')}<input use:autosave={{ id: trek.id, value: trek.gear ?? '', save: (v, id) => treksRepo.updateTrek(id, { gear: v || null }) }} /></label>
    <label>{t('place.notes')}<textarea use:autosave={{ id: trek.id, value: trek.notes ?? '', save: (v, id) => treksRepo.updateTrek(id, { notes: v || null }) }} rows="3"></textarea></label>
    <div class="actions wrap subtle">
      {#if detail}<button onclick={() => onDetectPeaks(trek.id, detail!)}><Icon name="mountain" size={15} /> {t('treks.findPeaks')}</button>{/if}
      <button onclick={() => { const bb = treksRepo.trekBbox(trek); if (bb) onFit(bb); }}><Icon name="map" size={15} /> {t('trips.showAll')}</button>
      <button onclick={exportGpx}><Icon name="download" size={15} /> {t('treks.exportGpx')}</button>
      <button class="danger" onclick={del}><Icon name="trash" size={15} /> {t('treks.delete')}</button>
    </div>
  </div>
{/if}
