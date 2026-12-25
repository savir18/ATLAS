<script lang="ts">
  import { formatArea, formatNumber } from '../core/format';
  import { formatOffset, offsetRange, type CountryFacts } from '../core/facts';
  import type { OverrideState } from '../core/types';
  import * as repo from '../data/repo';
  import { photos, photoUrl, type GamePhoto } from '../data/gamesRepo';
  import { capitalOf } from '../core/games';
  import type { DistrictRef } from '../core/districts';
  import { districtsOf } from '../data/districtRepo';
  import { store, type Selection } from '../data/store.svelte';
  import { t } from '../i18n';
  import Icon from '../ui/Icon.svelte';
  import Flag from '../ui/Flag.svelte';

  let { selection, onOpen }: { selection: Extract<Selection, { kind: 'country' } | { kind: 'region' }>; onOpen: (s: Selection) => void } = $props();

  const isCountry = $derived(selection.kind === 'country');
  const region = $derived(selection.kind === 'region' ? store.regionByCode.get(selection.code) : undefined);
  const iso2 = $derived(selection.kind === 'country' ? selection.iso2 : (region?.iso2 ?? ''));
  const country = $derived(store.countryByIso.get(iso2));
  let facts = $state<CountryFacts | null>(null);
  $effect(() => {
    const want = isCountry ? iso2 : '';
    facts = null;
    if (!want) return;
    let live = true;
    repo.countryFacts(want).then((f) => { if (live) facts = f; });
    return () => { live = false; };
  });
  const shortNumber = (n: number) => new Intl.NumberFormat(undefined, { notation: 'compact', compactDisplay: 'long', maximumSignificantDigits: 3 }).format(n);
  // The time there now, when the whole country keeps the same time.
  let now = $state(new Date());
  $effect(() => {
    const id = setInterval(() => (now = new Date()), 20_000);
    return () => clearInterval(id);
  });
  const clockThere = $derived.by(() => {
    const r = facts && offsetRange(facts.timezones, now);
    return r && r.min === r.max ? now.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', weekday: 'short', timeZone: facts!.timezones[0] }) : null;
  });
  const nbrs = $derived((facts?.neighbors ?? []).map((iso2) => ({ iso2, name: store.countryName(iso2) })).sort((a, b) => a.name.localeCompare(b.name)));
  const tz = $derived.by(() => {
    if (!facts) return null;
    const r = offsetRange(facts.timezones, new Date());
    if (!r) return null;
    return r.min === r.max ? formatOffset(r.min) : t('facts.tzRange', { from: formatOffset(r.min), to: formatOffset(r.max), n: r.count });
  });
  const cState = $derived(store.status.countries.get(iso2));
  const rState = $derived(selection.kind === 'region' ? store.status.regions.get(selection.code) : undefined);
  const statusKey = $derived(isCountry ? (cState?.status ?? 'none') : (rState?.status ?? 'none'));
  const override = $derived(isCountry ? (cState?.override ?? null) : (rState?.override ?? null));
  const code = $derived(selection.kind === 'country' ? selection.iso2 : selection.code);
  const level = $derived(isCountry ? ('country' as const) : ('admin1' as const));
  const places = $derived(
    store.livePlaces.filter((p) => (isCountry ? p.country_iso2 === iso2 : p.admin1_code === code) && p.type !== 'country' && p.type !== 'region'),
  );
  const regions = $derived(isCountry ? store.ref.admin1.filter((r) => r.iso2 === iso2).sort((a, b) => a.name.localeCompare(b.name)) : []);
  let showRegions = $state(false);
  let sights = $state.raw<GamePhoto[]>([]);
  $effect(() => {
    const iso = iso2;
    if (isCountry) void photos().then((l) => (sights = l.filter((p) => p.iso2 === iso)));
  });
  const dTotal = $derived(isCountry ? (store.districtTotals?.byCountry.get(iso2) ?? 0) : (store.districtTotals?.byRegion.get(code) ?? 0));
  const dVisited = $derived(isCountry ? (store.districts.byCountry.get(iso2) ?? 0) : (store.districts.byRegion.get(code) ?? 0));
  const picked = $derived(selection.kind === 'region' ? selection.district : undefined);
  let showDistricts = $state(false);
  let districtList = $state.raw<DistrictRef[]>([]);
  $effect(() => {
    if (!showDistricts) return;
    let live = true;
    void districtsOf(isCountry ? { iso2 } : { region: code }).then((l) => live && (districtList = l));
    return () => void (live = false);
  });
  const peaksHere = $derived([...store.ascentPeaks.values()].filter((p) => p.country_iso2 === iso2 && store.ascents.some((a) => a.peak_id === p.id)).length);
  const visitsHere = $derived(store.visits.filter((v) => !v.deleted_at && store.placeById.get(v.place_id)?.country_iso2 === iso2 && !store.placeById.get(v.place_id)?.deleted_at && v.start_date));
  const firstLast = $derived.by(() => {
    if (!visitsHere.length) return '';
    const ds = visitsHere.map((v) => v.start_date!).sort();
    return ds[0] === ds[ds.length - 1] ? ds[0].slice(0, 4) : `${ds[0].slice(0, 4)} – ${ds[ds.length - 1].slice(0, 4)}`;
  });
  const daysHere = $derived(store.stats.timeSpent.find((x) => x.iso2 === iso2)?.days ?? 0);
  let busy = $state(false);

  async function setOv(s: OverrideState | null): Promise<void> {
    await repo.setOverride(level, code, s);
    store.toast(s ? t('toast.overrideSet') : t('toast.overrideReset'), { undo: true });
  }

  async function addVisit(): Promise<void> {
    const name = isCountry ? (country?.name ?? code) : (region?.name ?? code);
    const lat = isCountry ? (country?.lat ?? null) : ((region as { lat?: number })?.lat ?? null);
    const lon = isCountry ? (country?.lon ?? null) : ((region as { lon?: number })?.lon ?? null);
    const id = await repo.ensureAreaPlace(level, code, name, iso2, lat, lon, store.locatedWith());
    await store.reload(new Set(['places']));
    store.selection = { kind: 'place', id };
  }

  async function addPlaceHere(): Promise<void> {
    if (selection.kind !== 'region') return;
    busy = true;
    const { lat, lon } = selection;
    const [city, loc] = await Promise.all([repo.nearestCity(lat, lon, 25), repo.locate(lon, lat)]);
    busy = false;
    store.selection = city
      ? { kind: 'draft', lat: city.lat, lon: city.lon, name: city.name, iso2: city.country_iso2 || loc.iso2, admin1: null, cityId: city.geonameid, snappedKm: Math.round(city.km * 10) / 10 }
      : { kind: 'draft', lat, lon, name: '', iso2: loc.iso2, admin1: loc.admin1, cityId: null, snappedKm: null };
  }

  async function wishlistArea(): Promise<void> {
    await setOv(statusKey === 'wishlist' && override === 'wishlist' ? null : 'wishlist');
  }
</script>

<div class="card-body" data-testid="area-card">
  <p class="eyebrow">{isCountry ? t('type.country') : (region?.type ?? t('type.region'))}</p>
  <h2 class="title-row">{#if isCountry}<Flag {iso2} size={2.4} />{/if}{isCountry ? (country?.name ?? code) : (region?.name ?? code)}</h2>
  {#if !isCountry}
    <nav class="crumbs"><button class="link" onclick={() => onOpen({ kind: 'country', iso2 })}>{store.countryName(iso2)}</button></nav>
  {:else if country?.official_name && country.official_name !== country.name}
    <p class="muted small">{country.official_name}</p>
  {/if}
  <div class="chips">
    <span class="chip status-{statusKey}">{t(`status.${statusKey}`)}</span>
    {#if override}<span class="chip outline" title={t('override.explain')}>{t('override.on')}</span>{/if}
  </div>

  {#if isCountry && cState && cState.regionsTotal > 0}
    <div class="progress-block">
      <div class="progress-label">{t('area.regionsVisited', { n: cState.regionsVisited, total: cState.regionsTotal })}</div>
      <div class="bar" role="progressbar" aria-label={t("stats.regions")} aria-valuemin="0" aria-valuemax={cState.regionsTotal} aria-valuenow={cState.regionsVisited}>
        <span style="width:{(100 * cState.regionsVisited) / cState.regionsTotal}%"></span>
      </div>
    </div>
  {/if}

  {#if sights.length}
    <div class="sights" data-testid="sights">
      {#each sights as s, i (s.id)}<button onclick={() => (store.sight = { list: sights, at: i })} title={s.name}><img src={photoUrl(s, 480)} alt={s.name} loading="lazy" /></button>{/each}
    </div>
  {/if}
  {#if picked}
    <p class="picked" data-testid="picked-district"><span class="dot status-{store.districts.status.get(picked.code) ?? 'none'}"></span> {t('district.here', { name: picked.name })}</p>
  {/if}
  {#if dTotal > 0}
    <div class="progress-block">
      <div class="progress-label">{t('district.visited', { n: formatNumber(dVisited), total: formatNumber(dTotal) })}</div>
      <div class="bar" role="progressbar" aria-label={t('district.title')} aria-valuemin="0" aria-valuemax={dTotal} aria-valuenow={dVisited}><span style="width:{(100 * dVisited) / dTotal}%"></span></div>
    </div>
  {/if}

  <div class="actions wrap">
    <button class="primary" onclick={addVisit}><Icon name="plus" size={16} /> {t('area.addVisit')}</button>
    {#if !isCountry}<button onclick={addPlaceHere} disabled={busy}><Icon name="pin" size={16} /> {t('area.addPlaceHere')}</button>{/if}
    <button onclick={wishlistArea} aria-pressed={override === 'wishlist'}><Icon name="heart" size={16} /> {t('area.wishlist')}</button>
    {#if isCountry}<button onclick={() => { store.holoCountry = iso2; store.screen = 'hologram'; }} data-testid="see-hologram"><Icon name="holo" size={16} /> {t('area.hologram')}</button>{/if}
  </div>

  <h3>{t('override.title')}</h3>
  <p class="muted small">{t('override.help')}</p>
  <div class="seg">
    <button class:on={override === 'visited'} onclick={() => setOv('visited')}>{t('override.visited')}</button>
    <button class:on={override === 'not_visited'} onclick={() => setOv('not_visited')}>{t('override.notVisited')}</button>
    <button class:on={override === null} onclick={() => setOv(null)}>{t('override.reset')}</button>
  </div>

  {#if isCountry && country}
    <h3>{t('area.facts')}</h3>
    <dl class="facts">
      {#if country.continent}<dt>{t('facts.continent')}</dt><dd>{country.continent}{country.subregion && country.subregion !== country.continent ? ` · ${country.subregion}` : ''}</dd>{/if}
      {#if country.population}<dt>{t('facts.population')}</dt><dd title={formatNumber(country.population)}>{shortNumber(country.population)}</dd>{/if}
      {#if country.area_km2}<dt>{t('facts.area')}</dt><dd>{formatArea(country.area_km2, store.settings.units === 'imperial' ? 'mi' : 'km')}</dd>{/if}
      <dt>{t('facts.iso')}</dt><dd>{country.iso2}{country.iso3 && country.iso3 !== '-99' ? ` · ${country.iso3}` : ''}</dd>
      <dt>{t('facts.un')}</dt><dd>{country.un_member ? t('common.yes') : country.un_observer ? t('facts.observer') : t('common.no')}</dd>
      {#if facts?.capital}<dt>{t('facts.capital')}</dt><dd>{capitalOf(iso2, facts.capital) ?? facts.capital}</dd>{/if}
      {#if facts?.currency_code}<dt>{t('facts.currency')}</dt><dd>{facts.currency_name ?? facts.currency_code}{facts.currency_symbol && facts.currency_symbol !== facts.currency_code ? ` (${facts.currency_symbol}, ${facts.currency_code})` : ` (${facts.currency_code})`}</dd>{/if}
      {#if facts?.languages.length}<dt>{t('facts.languages')}</dt><dd>{facts.languages.join(', ')}</dd>{/if}
      {#if clockThere}<dt>{t('facts.now')}</dt><dd>{clockThere}</dd>{/if}
      {#if tz}<dt>{t('facts.timezone')}</dt><dd>{tz}</dd>{/if}
      {#if facts?.driving_side}<dt>{t('facts.driving')}</dt><dd>{t(`facts.drive.${facts.driving_side}`)}</dd>{/if}
      {#if facts?.plug_types}<dt>{t('facts.plugs')}</dt><dd>{t('facts.plugTypes', { types: facts.plug_types.split('').join(', ') })}{facts.voltage ? ` · ${facts.voltage} V` : ''}{facts.frequency ? ` · ${facts.frequency} Hz` : ''}</dd>{/if}
      {#if facts}<dt>{t('facts.landlocked')}</dt><dd>{facts.landlocked ? t('common.yes') : t('common.no')}</dd>{/if}
      {#if facts?.neighbors.length}<dt>{t('facts.neighbors')}</dt><dd class="nbrs">{#each nbrs as n, i (n.iso2)}<button class="link" onclick={() => onOpen({ kind: 'country', iso2: n.iso2 })}>{n.name}</button>{i < nbrs.length - 1 ? ', ' : ''}{/each}</dd>{/if}
      {#if facts?.calling_code}<dt>{t('facts.calling')}</dt><dd>{facts.calling_code}</dd>{/if}
      {#if facts?.tld}<dt>{t('facts.tld')}</dt><dd>{facts.tld}</dd>{/if}
      {#if cState}<dt>{t('facts.yourVisits')}</dt><dd>{cState.visits}</dd>{/if}
      {#if peaksHere}<dt>{t('facts.peaksBagged')}</dt><dd>{peaksHere}</dd>{/if}
      {#if firstLast}<dt>{t('facts.firstLast')}</dt><dd>{firstLast}</dd>{/if}
      {#if daysHere}<dt>{t('facts.daysSpent')}</dt><dd>{daysHere}</dd>{/if}
    </dl>
    <p class="muted tiny">{t('facts.dataset', { date: store.ref.meta.built_on ?? '' })}{facts && store.ref.meta.facts_sources ? ` · ${t('facts.sources', { sources: store.ref.meta.facts_sources })}` : ''}</p>
  {/if}

  <h3>{t('area.places', { n: places.length })}</h3>
  {#if places.length === 0}<p class="muted">{t('area.noPlaces')}</p>{/if}
  <ul class="list">
    {#each places.slice(0, 50) as p (p.id)}
      <li><button class="row" onclick={() => onOpen({ kind: 'place', id: p.id })}><span class="dot status-{store.status.places.get(p.id)}"></span>{p.name}<span class="muted small">{store.regionName(p.admin1_code)}</span></button></li>
    {/each}
  </ul>

  {#if dTotal > 0 && !isCountry}
    <p><button class="link" onclick={() => (showDistricts = !showDistricts)} aria-expanded={showDistricts} data-testid="show-districts">{showDistricts ? t('district.hide') : t('district.show', { n: dTotal })}</button></p>
    {#if showDistricts}
      <ul class="list compact">
        {#each districtList as d (d.code)}<li class="row static"><span class="dot status-{store.districts.status.get(d.code) ?? 'none'}"></span>{d.name}</li>{/each}
      </ul>
    {/if}
  {/if}
  {#if isCountry && regions.length}
    <button class="link" onclick={() => (showRegions = !showRegions)} aria-expanded={showRegions}>{showRegions ? t('area.hideRegions') : t('area.showRegions', { n: regions.length })}</button>
    {#if showRegions}
      <ul class="list compact">
        {#each regions as r (r.code)}
          {@const rs = store.status.regions.get(r.code)?.status ?? 'none'}
          <li><button class="row" onclick={() => onOpen({ kind: 'region', code: r.code, lat: r.lat, lon: r.lon })}><span class="dot status-{rs}"></span>{r.name}</button></li>
        {/each}
      </ul>
    {/if}
  {/if}
</div>

<style>
  .title-row { display: flex; align-items: center; gap: 10px; }
</style>
