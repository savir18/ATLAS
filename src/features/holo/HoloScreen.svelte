<script lang="ts">
  import type { FeatureCollection, MultiPolygon, Point, Polygon } from 'geojson';
  import { onMount } from 'svelte';
  import { climateAt, comfort, monthSpans, pleasantMonths, type ClimateGrid } from '../../core/climate';
  import type { LonLat } from '../../core/geo/arc';
  import { goodIn, RAMPS, sunAt, type GoodSpot, type Spot, type Vec3, type WeatherLayer } from '../../core/holo';
  import { assetBase, bridge } from '../../data/bridge';
  import { climateGrid } from '../../data/climateRepo';
  import { saveBlob } from '../../data/files';
  import { photos, photoUrl, type GamePhoto } from '../../data/gamesRepo';
  import * as repo from '../../data/repo';
  import { store, type Selection } from '../../data/store.svelte';
  import { t } from '../../i18n';
  import type { Beam, Hologram } from '../../map/holo';
  import Icon from '../../ui/Icon.svelte';

  type Layer = 'travels' | 'day' | WeatherLayer;
  type Areas = FeatureCollection<Polygon | MultiPolygon>;
  let { onOpen }: { onOpen: (s: Selection) => void } = $props();

  const LAYERS: { id: Layer; icon: string }[] = [
    { id: 'good', icon: 'sun' }, { id: 'travels', icon: 'pin' }, { id: 'temp', icon: 'thermo' }, { id: 'rain', icon: 'drop' }, { id: 'day', icon: 'clock' },
  ];
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const WHITE: Vec3 = [0.75, 1, 1];
  const AMBER: Vec3 = [1, 0.62, 0.16];
  const GREEN: Vec3 = [0.5, 1, 0.45];

  let root: HTMLElement;
  let canvas: HTMLCanvasElement;
  let labels: HTMLDivElement;
  let side = $state<HTMLElement>();
  let fold = $state<HTMLCanvasElement>();
  let card = $state<HTMLElement>();
  let holo = $state.raw<Hologram | null>(null);
  let failed = $state('');
  let climate = $state.raw<ClimateGrid | null>(null);
  let countries = $state.raw<Areas | null>(null);
  let states = $state.raw<Areas | null>(null);
  let sights = $state.raw<GamePhoto[]>([]);
  let flags = $state.raw(new Map<string, string>());
  let spots = $state.raw(new Map<string, { lat: number; lon: number }>());
  // Someone without places yet sees the weather first: it is useful from the start.
  let layer = $state<Layer>(store.livePlaces.length ? 'travels' : 'good');
  let month = $state(new Date().getMonth() + 1);
  let playing = $state(false);
  let painted = false;
  let spin = $state(!still);
  let pyramid = $state(false);
  let saving = $state(false);
  let chosen = $state<string | null>(null);
  let hover = $state<{ iso2: string; x: number; y: number } | null>(null);

  const weather = $derived(layer === 'good' || layer === 'temp' || layer === 'rain');
  const imperial = $derived(store.settings.units === 'imperial');
  const temp = (v: number) => `${Math.round(imperial ? v * 1.8 + 32 : v)}°`;
  const rain = (v: number) => (imperial ? `${(v / 25.4).toFixed(1)} in` : `${Math.round(v)} mm`);
  const monthName = (m: number, style: 'narrow' | 'short' | 'long' = 'long') => new Date(Date.UTC(2024, m - 1, 1)).toLocaleDateString(undefined, { month: style, timeZone: 'UTC' });
  const nameOf = (iso2: string | null) => (iso2 ? (store.countryByIso.get(iso2)?.name ?? '') : '');
  const flagOf = (iso2: string | null) => (iso2 && flags.get(iso2) ? `${assetBase()}/flags/${flags.get(iso2)}` : null);
  const statusOf = (iso2: string) => store.status.countries.get(iso2)?.status ?? 'none';

  // ---------- data ----------
  const wishes = $derived<Spot[]>(
    store.livePlaces.filter((p) => p.lat !== null && p.lon !== null && store.status.places.get(p.id) === 'wishlist').map((p) => ({ id: `place:${p.id}`, name: p.name, iso2: p.country_iso2, lat: p.lat!, lon: p.lon!, wish: true })),
  );
  const wished = $derived(new Set(wishes.map((w) => w.name)));
  const good = $derived<GoodSpot[]>(
    climate ? goodIn([...wishes, ...sights.filter((s) => !wished.has(s.name)).map((s) => ({ id: s.id, name: s.name, iso2: s.iso2, lat: s.lat, lon: s.lon, wish: false }))], climate, month, 14) : [],
  );
  const photoOf = $derived(new Map(sights.map((s) => [s.id, s])));
  const been = $derived(store.livePlaces.filter((p) => p.lat !== null && p.lon !== null));
  const legs = $derived<[LonLat, LonLat][]>(
    store.trips
      .filter((x) => !x.deleted_at && x.status !== 'idea')
      .flatMap((x) => {
        const at = (store.stopsByTrip.get(x.id) ?? []).map((s) => store.placeById.get(s.place_id)).filter((p) => p && p.lat !== null && p.lon !== null).map((p): LonLat => [p!.lon!, p!.lat!]);
        return at.slice(1).map((b, i): [LonLat, LonLat] => [at[i], b]).filter(([a, b]) => Math.hypot(a[0] - b[0], a[1] - b[1]) > 0.4);
      })
      .slice(0, 300),
  );
  const beams = $derived.by<Beam[]>(() => {
    if (layer === 'good') return good.map((g) => ({ id: g.id, lat: g.lat, lon: g.lon, height: g.wish ? 0.24 : 0.17, colour: g.wish ? AMBER : GREEN }));
    if (layer !== 'travels') return [];
    return been
      .map((p) => ({ p, n: store.status.visitCount.get(p.id) ?? 0, wish: store.status.places.get(p.id) === 'wishlist' }))
      .filter((x) => x.n || x.wish)
      .sort((a, b) => b.n - a.n)
      .slice(0, 900)
      .map(({ p, n, wish }) => ({ id: `place:${p.id}`, lat: p.lat!, lon: p.lon!, height: wish ? 0.1 : Math.min(0.3, 0.1 + Math.log1p(n) * 0.05), colour: wish ? AMBER : WHITE }));
  });

  // ---------- the scene ----------
  onMount(() => {
    let live = true;
    const get = async <T,>(file: string): Promise<T> => {
      const r = await fetch(`${assetBase()}/data/${file}`);
      if (!r.ok) throw new Error(`${file}: ${r.status}`);
      return (await r.json()) as T;
    };
    void photos().then((p) => live && (sights = p));
    void repo.flagFiles().then((f) => live && (flags = f));
    void (async () => {
      try {
        const [{ Hologram }, c, a0, names, cities] = await Promise.all([
          import('../../map/holo'),
          climateGrid(),
          get<Areas>('admin0.geojson'),
          get<FeatureCollection<Point>>('country_labels.geojson'),
          bridge.select<{ lat: number; lon: number; population: number }>('SELECT lat, lon, population FROM ref.cities WHERE population > 60000 ORDER BY population DESC LIMIT 9000'),
        ]);
        if (!live) return;
        if (!c) throw new Error('climate.bin');
        climate = c;
        countries = a0;
        spots = new Map(names.features.map((f) => [String(f.properties?.iso2), { lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] }]));
        const cam = store.settings.camera;
        const home = store.settings.home;
        const from = home ?? (cam ? { lat: cam.center[1], lon: cam.center[0] } : { lat: 18, lon: 60 });
        holo = new Hologram({
          canvas, labels, climate: c, countries: a0, names, cities, still,
          start: { lat: Math.max(-25, Math.min(30, from.lat)), lon: from.lon },
          onHover: (iso2, x, y) => (hover = iso2 ? { iso2, x, y } : null),
          onPick: (p) => {
            if (p?.beam) openSpot(p.beam);
            else pick(p?.iso2 && p.iso2 !== chosen ? p.iso2 : null);
          },
          onLost: () => (failed = t('holo.lost')),
        });
        fit();
        holo.fitNow();
        if (store.holoCountry) {
          layer = 'good';
          pick(store.holoCountry, true);
          store.holoCountry = null;
        }
        const a1 = await get<Areas>('admin1.geojson');
        if (live) states = a1;
      } catch (e) {
        console.warn(e);
        if (live) failed = t('holo.noStart');
      }
    })();
    const ro = new ResizeObserver(fit);
    ro.observe(root);
    if (side) ro.observe(side);
    return () => {
      live = false;
      ro.disconnect();
      holo?.destroy();
    };
  });

  function fit(): void {
    if (!holo || !root) return;
    const r = root.getBoundingClientRect();
    const s = side?.getBoundingClientRect();
    const phone = r.width < 700;
    const c = !phone && r.width < 1250 ? card?.getBoundingClientRect() : undefined; // in a small window the card would cover the place
    holo.resize(r.width, r.height, { left: !phone && s ? s.right - r.left : 0, right: c ? r.right - c.left : 0, bottom: phone && s ? r.bottom - s.top : 0 });
    if (fold) {
      fold.width = Math.min(3840, r.width * devicePixelRatio);
      fold.height = Math.min(3840, r.height * devicePixelRatio);
    }
  }
  $effect(() => {
    if (holo && states) holo.addStates(states);
  });
  $effect(() => {
    if (!holo || !countries) return;
    const c = (s: string) => countries!.features.filter((f) => statusOf(String(f.properties?.iso2)) === s);
    const r = (s: string) => (states?.features ?? []).filter((f) => store.status.regions.get(String(f.properties?.code))?.status === s && statusOf(String(f.properties?.iso2)) !== 'visited');
    const areas = [
      { features: c('partial'), colour: 'rgba(20, 190, 170, 0.45)' },
      { features: c('wishlist'), colour: 'rgba(255, 140, 24, 0.9)' },
      { features: r('wishlist'), colour: 'rgba(255, 140, 24, 0.9)' },
      { features: c('visited'), colour: 'rgba(40, 255, 200, 1)' },
      { features: r('visited'), colour: 'rgba(40, 255, 200, 1)' },
    ];
    // Painting is slow; many changes at once (an import) need it only once.
    const id = setTimeout(() => holo?.setTravels(areas), painted ? 250 : 0);
    painted = true;
    return () => clearTimeout(id);
  });
  $effect(() => holo?.show(layer, month));
  $effect(() => {
    const [at, list] = [holo, beams]; // read here, so that the effect runs again when the scene is ready
    const id = setTimeout(() => at?.setBeams(list), 60);
    return () => clearTimeout(id);
  });
  $effect(() => holo?.setArcs(layer === 'travels' ? legs : []));
  $effect(() => holo?.choose(chosen));
  $effect(() => {
    void card;
    fit();
  });
  $effect(() => {
    if (holo) holo.spinning = spin && !chosen;
  });
  $effect(() => {
    if (!holo || layer !== 'day') return;
    const now = () => holo?.setSun(sunAt(new Date()));
    now();
    const id = setInterval(now, 30_000);
    return () => clearInterval(id);
  });
  $effect(() => {
    if (!playing) return;
    const id = setInterval(() => (month = (month % 12) + 1), 1500);
    return () => clearInterval(id);
  });
  $effect(() => {
    if (!holo || !pyramid || !fold) return;
    fit();
    holo.setPyramid(fold.getContext('2d'));
    return () => holo?.setPyramid(null);
  });
  $effect(() => {
    const hooks = (window as unknown as { __atlas?: Record<string, unknown> }).__atlas; // browser build only
    if (hooks) Object.assign(hooks, { holo: () => holo?.state(), holoAt: (lat: number, lon: number) => holo?.state().at(lat, lon) });
  });

  // ---------- choosing ----------
  function pick(iso2: string | null, fly = false): void {
    chosen = iso2;
    holo?.mark(null);
    const at = iso2 ? spots.get(iso2) : null;
    if (at && fly) holo?.flyTo(at.lat, at.lon);
  }
  function openSpot(id: string): void {
    const g = good.find((x) => x.id === id);
    const p = id.startsWith('place:') ? store.placeById.get(id.slice(6)) : undefined;
    const at = g ?? (p && p.lat !== null && p.lon !== null ? { lat: p.lat, lon: p.lon, iso2: p.country_iso2 } : null);
    if (!at) return;
    chosen = at.iso2;
    holo?.mark({ lat: at.lat, lon: at.lon, name: g?.name ?? p?.name ?? '' });
    holo?.flyTo(at.lat, at.lon, 2);
  }
  function openMap(): void {
    if (chosen) onOpen({ kind: 'country', iso2: chosen });
  }
  const there = $derived.by(() => {
    const at = chosen ? spots.get(chosen) : null;
    const c = at && climate ? climateAt(climate, at.lat, at.lon) : null;
    return c ? { c, good: pleasantMonths(c) } : null;
  });
  const goodText = $derived.by(() => {
    if (!there) return '';
    const months = monthSpans(there.good.months).map(([a, b]) => (a === b ? monthName(a) : `${monthName(a)} – ${monthName(b)}`)).join(', ');
    return there.good.ideal ? (there.good.months.length === 12 ? t('climate.allYear') : t('climate.best', { months })) : t('climate.closest', { months });
  });
  const views = $derived(chosen ? sights.filter((s) => s.iso2 === chosen) : []);
  const css = (c: Vec3) => `rgb(${c.map(Math.round).join(' ')})`;
  const gradient = $derived.by(() => {
    if (!weather) return '';
    const s = RAMPS[layer as WeatherLayer];
    const [lo, hi] = [s[0][0], s[s.length - 1][0]];
    return `linear-gradient(90deg, ${s.map((x) => `${css([x[1], x[2], x[3]])} ${(((x[0] - lo) / (hi - lo)) * 100).toFixed(0)}%`).join(', ')})`;
  });

  async function picture(): Promise<void> {
    if (!holo || saving) return;
    saving = true;
    try {
      const blob = await holo.snapshot();
      const p = blob && (await saveBlob('atlas-hologram-4k.png', blob));
      if (p) store.toast(t('toast.exported', { p }));
    } finally {
      saving = false;
    }
  }
  async function setPyramid(on: boolean): Promise<void> {
    pyramid = on;
    try {
      if (on) await root.requestFullscreen?.();
      else if (document.fullscreenElement) await document.exitFullscreen();
    } catch {
      /* it works without the full screen too */
    }
  }
  function onKey(e: KeyboardEvent): void {
    const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement;
    if (e.key === 'Escape' && !store.sight && !store.paletteOpen && !store.shortcutsOpen && (pyramid || chosen)) {
      e.stopPropagation();
      if (pyramid) void setPyramid(false);
      else pick(null);
    } else if (!typing && e.target === canvas) {
      const by = { ArrowLeft: [0, -15], ArrowRight: [0, 15], ArrowUp: [12, 0], ArrowDown: [-12, 0] }[e.key];
      if (by) {
        e.preventDefault();
        holo?.turn(by[0], by[1]);
      } else if (e.key === '+' || e.key === '=') holo?.zoom(0.75);
      else if (e.key === '-') holo?.zoom(1.33);
    }
  }
</script>

<svelte:window onkeydowncapture={onKey} />
<svelte:document onfullscreenchange={() => { if (!document.fullscreenElement && pyramid) pyramid = false; }} />

<section class="holo" bind:this={root} aria-label={t('nav.hologram')} data-testid="hologram" data-ready={holo ? 'true' : 'false'}>
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <canvas class="scene" class:away={pyramid} bind:this={canvas} tabindex="0" role="img" aria-label={t('holo.aria')}></canvas>
  <div class="names" class:away={pyramid} bind:this={labels} aria-hidden="true"></div>
  {#if hover && !pyramid && hover.iso2 !== chosen}
    <div class="tip" style="left:{hover.x}px; top:{hover.y}px" aria-hidden="true">{#if flagOf(hover.iso2)}<img src={flagOf(hover.iso2)} alt="" />{/if}{nameOf(hover.iso2)}</div>
  {/if}

  {#if failed}
    <div class="glass note" role="alert"><p>{failed}</p><button onclick={() => (store.screen = 'map')}>{t('holo.toMap')}</button></div>
  {:else if !holo}
    <p class="wait" role="status">{t('holo.loading')}</p>
  {/if}

  {#if pyramid}
    <canvas class="fold" bind:this={fold} data-testid="pyramid"></canvas>
    <div class="fold-bar"><p>{t('holo.pyramidHelp')}</p><button onclick={() => setPyramid(false)} data-testid="pyramid-off"><Icon name="close" size={16} /> {t('common.close')}</button></div>
  {:else}
    <div class="glass side" bind:this={side}>
      <h1>{t('nav.hologram')}</h1>
      <div class="layers" role="radiogroup" aria-label={t('holo.show')}>
        {#each LAYERS as l}
          <button role="radio" aria-checked={layer === l.id} class:on={layer === l.id} onclick={() => { layer = l.id; if (l.id === 'travels' || l.id === 'day') playing = false; }} data-testid="layer-{l.id}"><Icon name={l.icon} size={17} /> <span>{t(`holo.layer.${l.id}`)}</span></button>
        {/each}
      </div>

      {#if weather}
        <div class="months">
          <button class="round" onclick={() => (playing = !playing)} aria-label={t(playing ? 'holo.pause' : 'holo.playYear')} title={t(playing ? 'holo.pause' : 'holo.playYear')} aria-pressed={playing} data-testid="play-year"><Icon name={playing ? 'pause' : 'play'} size={16} /></button>
          <div class="ticks" role="radiogroup" aria-label={t('holo.month')}>
            {#each Array.from({ length: 12 }, (_, i) => i + 1) as m}
              <button role="radio" aria-checked={month === m} aria-label={monthName(m)} title={monthName(m)} class:on={month === m} onclick={() => { month = m; playing = false; }} data-testid="month-{m}"><span class="full">{monthName(m, 'short')}</span><span class="one">{monthName(m, 'narrow')}</span></button>
            {/each}
          </div>
        </div>
        <div class="scale"><i style="background:{gradient}"></i>
          <p>{#if layer === 'good'}<span>{t('holo.poor')}</span><span>{t('holo.fine')}</span>{:else if layer === 'temp'}<span>{temp(-35)}</span><span>{temp(5)}</span><span>{temp(44)}</span>{:else}<span>{rain(0)}</span><span>{rain(300)}</span><span>{rain(600)}+</span>{/if}</p>
        </div>
      {/if}

      {#if layer === 'good'}
        <h2>{t('holo.goodIn', { month: monthName(month) })}</h2>
        {#if good.length}
          <ul class="list" data-testid="good-list">
            {#each good as g (g.id)}
              {@const ph = photoOf.get(g.id)}
              <li>
                <button class="row" class:bare={!ph} onclick={() => openSpot(g.id)}>
                  {#if ph}<img src={photoUrl(ph, 480)} alt="" loading="lazy" />{:else}<span class="ph"><Icon name="heart" size={18} /></span>{/if}
                  <span class="what"><b>{g.name}</b><small>{nameOf(g.iso2)}</small>{#if g.wish}<small><em>{t('holo.wish')}</em></small>{/if}<small>{temp(g.hi)} · {t('holo.rain', { rain: rain(g.rain) })}</small></span>
                </button>
                {#if ph}<button class="mini" onclick={() => (store.sight = { list: [ph], at: 0 })} aria-label={t('holo.photo', { name: g.name })} title={t('holo.photo', { name: g.name })}><Icon name="camera" size={16} /></button>{/if}
              </li>
            {/each}
          </ul>
        {:else if climate}<p class="dim">{t('holo.noGood')}</p>{/if}
        <p class="dim small">{t('holo.goodHelp')}</p>
      {:else if layer === 'travels'}
        {#if been.length}
          <dl class="sums">
            <div><dt>{t('holo.countries')}</dt><dd>{store.stats.countries.visited + store.stats.countries.outside}</dd></div>
            <div><dt>{t('holo.places')}</dt><dd>{been.filter((p) => store.status.visitCount.get(p.id)).length}</dd></div>
            <div><dt>{t('holo.wishes')}</dt><dd>{wishes.length}</dd></div>
          </dl>
          <ul class="keys"><li><i style="background:rgb(40 255 200)"></i>{t('status.visited')}</li><li><i style="background:rgb(20 130 120)"></i>{t('status.partial')}</li><li><i style="background:rgb(255 160 40)"></i>{t('status.wishlist')}</li></ul>
          <p class="dim small">{t('holo.travelsHelp')}</p>
        {:else}
          <p class="dim">{t('holo.noTravels')}</p>
          <button onclick={() => { store.screen = 'map'; store.paletteOpen = true; }}><Icon name="plus" size={16} /> {t('holo.addPlace')}</button>
        {/if}
      {:else if layer === 'day'}
        <p class="dim">{t('holo.dayHelp')}</p>
      {:else}
        <p class="dim small">{t('climate.note')}</p>
      {/if}
    </div>

    {#if chosen}
      <aside class="glass land" bind:this={card} aria-label={nameOf(chosen)} data-testid="holo-country">
        <button class="x" onclick={() => pick(null)} aria-label={t('common.close')}><Icon name="close" size={16} /></button>
        <h2>{#if flagOf(chosen)}<img src={flagOf(chosen)} alt="" />{/if}{nameOf(chosen)}</h2>
        {#if statusOf(chosen) !== 'none'}<p class="pill">{t(`status.${statusOf(chosen)}`)}</p>{/if}
        {#if there}
          <p>{goodText}</p>
          <div class="year" role="group" aria-label={t('climate.title')}>
            {#each there.c.hi as hi, i}
              <button class:on={weather && month === i + 1} onclick={() => { month = i + 1; playing = false; if (!weather) layer = 'good'; }} aria-label={t('climate.month', { month: monthName(i + 1), hi: temp(hi), lo: temp(there.c.lo[i]), rain: rain(there.c.rain[i]) })} title={t('climate.month', { month: monthName(i + 1), hi: temp(hi), lo: temp(there.c.lo[i]), rain: rain(there.c.rain[i]) })}>
                <i style="height:{12 + Math.max(0, Math.min(1, (hi + 15) / 60)) * 40}px; opacity:{0.3 + 0.7 * comfort(hi, there.c.rain[i])}"></i>{monthName(i + 1, 'narrow')}
              </button>
            {/each}
          </div>
          <p class="dim small">{t('holo.middle', { name: nameOf(chosen) })}</p>
        {/if}
        {#if views.length}
          <div class="views">{#each views as s, i (s.id)}<button onclick={() => (store.sight = { list: views, at: i })} title={s.name}><img src={photoUrl(s, 480)} alt={s.name} loading="lazy" /></button>{/each}</div>
        {/if}
        <button class="main" onclick={openMap} data-testid="holo-open"><Icon name="map" size={16} /> {t('holo.openMap')}</button>
      </aside>
    {/if}

    <div class="tools" role="toolbar" aria-label={t('holo.tools')}>
      <button onclick={() => holo?.zoom(0.72)} aria-label={t('holo.closer')} title={t('holo.closer')}><Icon name="plus" size={18} /></button>
      <button onclick={() => holo?.zoom(1.38)} aria-label={t('holo.further')} title={t('holo.further')}><Icon name="minus" size={18} /></button>
      <button onclick={() => { pick(null); holo?.reset(); }} aria-label={t('holo.whole')} title={t('holo.whole')} data-testid="holo-reset"><Icon name="globe" size={18} /></button>
      {#if !still}<button class:on={spin} aria-pressed={spin} onclick={() => (spin = !spin)} aria-label={t('holo.spin')} title={t('holo.spin')}><Icon name="turn" size={18} /></button>{/if}
      <button onclick={picture} disabled={!holo || saving} aria-label={t('holo.picture')} title={t('holo.picture')} data-testid="holo-picture"><Icon name="camera" size={18} /></button>
      <button onclick={() => setPyramid(true)} disabled={!holo} aria-label={t('holo.pyramid')} title={t('holo.pyramid')} data-testid="pyramid-on"><Icon name="pyramid" size={18} /></button>
    </div>
  {/if}
</section>

<style>
  /* Always dark: a hologram needs a dark room, whatever the app's theme. */
  .holo { --c: 125 225 255; --ink: #e2f7ff; --soft: #9cc6d8; grid-column: 2 / 5; grid-row: 1; position: relative; z-index: 4; overflow: hidden; background: #04090f; color: var(--ink); container: holo / inline-size; font-family: var(--font-holo); --font-head: var(--font-holo); --head-size: 1; --head-weight: 700; --head-spacing: 0; }
  .scene, .fold { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
  .scene { cursor: grab; touch-action: none; outline-offset: -3px; }
  .scene:active { cursor: grabbing; }
  .away { visibility: hidden; }
  .names { position: absolute; inset: 0; overflow: hidden; pointer-events: none; }
  .names :global(span) { position: absolute; left: 0; top: 0; white-space: nowrap; font-size: 0.8rem; letter-spacing: 0.02em; color: #d9f6ff; text-shadow: 0 0 3px #00131f, 0 0 8px #00131f, 0 0 2px #00131f; will-change: transform; }
  .names :global(span[hidden]) { display: none; }
  .names :global(.chosen) { font-size: 1.05rem; font-weight: 700; color: #fff; }
  .names :global(.mark) { padding-top: 2.71rem; font-size: 0.95rem; font-weight: 700; color: #fff; }
  .names :global(.mark::before) { content: ''; position: absolute; left: 50%; top: 50%; width: 10px; height: 10px; margin: -5px; border-radius: 50%; border: 2px solid #fff; box-shadow: 0 0 8px #7fe3ff; }
  .tip { position: absolute; transform: translate(16px, 14px); pointer-events: none; display: flex; gap: 0.57rem; align-items: center; padding: 5px 0.71rem; border-radius: 0.57rem; background: rgb(4 18 30 / 0.92); border: 1px solid rgb(var(--c) / 0.4); font-size: 0.9rem; }
  .tip img { width: 1.6rem; border-radius: 2px; }
  .glass { background: rgb(5 17 28 / 0.93); border: 1px solid rgb(var(--c) / 0.28); border-radius: 1rem; }
  .holo button { background: rgb(var(--c) / 0.08); border: 1px solid rgb(var(--c) / 0.26); color: var(--ink); }
  .holo button:hover:not(:disabled) { background: rgb(var(--c) / 0.18); }
  .holo button:focus-visible, .scene:focus-visible { outline: 2px solid #9beaff; }
  .holo button.on, .holo button.on:hover, .holo button.main, .holo button.main:hover:not(:disabled) { background: #7fe3ff; border-color: #7fe3ff; color: #03202d; }
  .side { position: absolute; left: 1rem; top: 1rem; bottom: 1rem; width: 18.5rem; padding: 1rem; overflow-y: auto; display: flex; flex-direction: column; gap: 0.86rem; scrollbar-width: thin; scrollbar-color: rgb(var(--c) / 0.35) transparent; }
  .side > * { flex: none; }
  h1 { margin: 0; font-size: 1.3rem; }
  h2 { margin: 0; font-size: 1.02rem; }
  p { margin: 0; }
  .dim { color: var(--soft); }
  .small { font-size: 0.82rem; }
  .layers { display: grid; gap: 0.43rem; }
  .layers button { display: flex; align-items: center; gap: 0.71rem; text-align: left; justify-content: flex-start; }
  .months { display: flex; gap: 0.57rem; align-items: center; }
  .round { flex: none; border-radius: 50%; width: 2.3rem; height: 2.3rem; padding: 0; display: grid; place-items: center; }
  .ticks { flex: 1; display: grid; grid-template-columns: repeat(6, 1fr); gap: 3px; }
  .ticks button { padding: 0; height: 1.9rem; min-width: 0; font-size: 0.8rem; border-radius: 5px; justify-content: center; }
  .ticks .one { display: none; }
  .scale i { display: block; height: 8px; border-radius: 4px; }
  .scale p { display: flex; justify-content: space-between; font-size: 0.8rem; color: var(--soft); margin-top: 4px; }
  .list { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.43rem; }
  .list li { position: relative; }
  .row { width: 100%; display: flex; gap: 0.71rem; align-items: center; text-align: left; padding: 0.43rem; padding-right: 2.9rem; justify-content: flex-start; }
  .row.bare { padding-right: 0.57rem; }
  .row img, .ph { flex: none; width: 4.1rem; height: 3rem; object-fit: cover; border-radius: 0.43rem; }
  .ph { display: grid; place-items: center; background: rgb(255 160 40 / 0.18); color: #ffb95c; }
  .what { min-width: 0; display: grid; line-height: 1.3; }
  .what b { font-size: 0.92rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .what small { color: var(--soft); font-size: 0.8rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .what em { color: #ffc277; font-style: normal; }
  .list .mini { position: absolute; right: 0.5rem; top: 50%; transform: translateY(-50%); width: 2.1rem; height: 2.1rem; padding: 0; display: grid; place-items: center; }
  .sums { margin: 0; display: grid; grid-template-columns: repeat(3, 1fr); gap: 0.43rem; }
  .sums div { display: flex; flex-direction: column-reverse; }
  .sums dd { margin: 0; font-size: 1.7rem; font-weight: 700; font-variant-numeric: tabular-nums; }
  .sums dt { color: var(--soft); font-size: 0.82rem; }
  .keys { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 0.43rem 1rem; font-size: 0.85rem; }
  .keys i { display: inline-block; width: 0.8rem; height: 0.8rem; border-radius: 3px; margin-right: 0.43rem; vertical-align: -1px; }
  .land { position: absolute; right: 1rem; top: 1rem; width: 21.6rem; max-height: calc(100% - 90px); overflow-y: auto; padding: 1.14rem; display: flex; flex-direction: column; gap: 0.71rem; }
  .land > * { flex: none; }
  .land h2 { font-size: 1.25rem; display: flex; gap: 0.71rem; align-items: center; padding-right: 2.2rem; }
  .land h2 img { width: 2rem; border-radius: 3px; }
  .land .x { position: absolute; right: 0.71rem; top: 0.71rem; padding: 0; width: 2rem; height: 2rem; display: grid; place-items: center; }
  .pill { align-self: flex-start; border: 1px solid rgb(var(--c) / 0.4); border-radius: 7.07rem; padding: 2px 0.71rem; font-size: 0.82rem; }
  .year { display: grid; grid-template-columns: repeat(12, 1fr); gap: 2px; }
  .year button { display: flex; flex-direction: column; justify-content: flex-end; align-items: center; gap: 4px; height: 5.2rem; padding: 3px 0; min-width: 0; font-size: 0.82rem; border-radius: 5px; border-color: transparent; }
  .year i { width: 60%; border-radius: 3px; background: #7dff9a; }
  .year .on i { background: #04543a; }
  .views { display: flex; gap: 0.43rem; overflow-x: auto; padding-bottom: 4px; scrollbar-width: thin; }
  .views button { flex: none; padding: 0; overflow: hidden; border-radius: 0.57rem; }
  .views img { display: block; width: 7.4rem; height: 5rem; object-fit: cover; }
  .tools { position: absolute; right: 1rem; bottom: 1rem; display: flex; gap: 0.43rem; }
  .tools button { width: 2.6rem; height: 2.6rem; padding: 0; display: grid; place-items: center; background: rgb(5 17 28 / 0.86); }
  .tools button.on { background: #7fe3ff; }
  .note { position: absolute; left: 50%; top: 45%; transform: translate(-50%, -50%); padding: 1.43rem; max-width: 24rem; display: grid; gap: 0.86rem; z-index: 3; }
  .wait { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); color: var(--soft); }
  .fold { background: #000; }
  .fold-bar { position: absolute; left: 0.86rem; right: 0.86rem; bottom: 0.86rem; display: flex; gap: 1rem; justify-content: space-between; align-items: end; font-size: 0.85rem; color: #7fa5b5; }
  .fold-bar p { max-width: 21rem; }
  @container holo (max-width: 900px) and (min-width: 700px) { .side { width: 16rem; } .land { width: 15.5rem; } .year { grid-template-columns: repeat(6, 1fr); } }
  /* Phones: controls along the bottom, the globe above them. */
  @container holo (max-width: 699px) {
    .side { left: 0; right: 0; bottom: 0; top: auto; width: auto; max-height: 46%; border-radius: 1.14rem 1.14rem 0 0; border-width: 1px 0 0; padding: 0.86rem; gap: 0.71rem; }
    h1 { display: none; }
    .ticks { grid-template-columns: repeat(12, 1fr); }
    .ticks button { height: 2.1rem; }
    .ticks .full { display: none; }
    .ticks .one { display: inline; }
    .layers { display: flex; overflow-x: auto; margin: 0 -0.86rem; padding: 0 0.86rem; scrollbar-width: none; }
    .layers button { flex: none; }
    .list { display: flex; overflow-x: auto; margin: 0 -0.86rem; padding: 0 0.86rem 4px; scrollbar-width: none; }
    .list li { flex: none; width: 15.5rem; }
    /* The card takes the place of the controls, so the globe stays in view. */
    .land { left: 0; right: 0; bottom: 0; top: auto; width: auto; max-height: 52%; border-radius: 1.14rem 1.14rem 0 0; border-width: 1px 0 0; padding: 0.86rem; gap: 0.57rem; }
    .holo:has(.land) .side { visibility: hidden; }
    .year button { height: 4.4rem; }
    .tools { bottom: auto; top: 0.71rem; right: 0.71rem; flex-direction: column; }
  }
</style>
