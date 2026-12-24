<script lang="ts">
  import type { FeatureCollection, Position } from 'geojson';
  import { arcGeometry } from '../core/geo/arc';
  import { formatDistance } from '../core/format';
  import { POSTER_SIZE, renderPoster, type PosterFormat, type PosterShape } from '../core/poster';
  import { assetBase } from '../data/bridge';
  import { saveBlob, safeName, saveText } from '../data/files';
  import { store } from '../data/store.svelte';
  import { resolveTheme, THEME_NAMES } from '../themes';
  import { t } from '../i18n';
  import Icon from '../ui/Icon.svelte';

  let { canvas, onReplay, onSharpen }: { canvas: () => HTMLCanvasElement | null; onReplay: () => void; onSharpen: (pixelRatio: number | null) => void } = $props();

  let title = $state(t('poster.defaultTitle'));
  let subtitle = $state('');
  let format = $state<PosterFormat>('landscape');
  let theme = $state(store.settings.theme === 'system' ? 'light' : (store.settings.theme as string));
  let area = $state('');
  let show = $state({ regions: true, routes: true, pins: true, wishlist: false, stats: true });
  let geo = $state.raw<{ c: FeatureCollection; r: FeatureCollection } | null>(null);
  let busy = $state(false);

  $effect(() => {
    const base = assetBase();
    void Promise.all(['admin0', 'admin1'].map(async (n) => (await (await fetch(`${base}/data/${n}.geojson`)).json()) as FeatureCollection))
      .then(([c, r]) => (geo = { c, r }))
      .catch((e) => store.toast(t('toast.failed', { e: String(e) }), { kind: 'error' }));
  });

  const visitedCountries = $derived([...store.status.countries].filter(([, c]) => c.status === 'visited' || c.status === 'partial').map(([iso]) => ({ iso, name: store.countryName(iso) })).sort((a, b) => a.name.localeCompare(b.name)));
  const unit = $derived(store.settings.units === 'imperial' ? ('mi' as const) : ('km' as const));

  const svg = $derived.by(() => {
    if (!geo) return '';
    const th = resolveTheme(theme, store.settings.cbSafe);
    const iso = area || null;
    const status = (s: string | undefined): PosterShape['status'] => (s === 'visited' || s === 'partial' ? s : s === 'wishlist' && show.wishlist ? 'wishlist' : 'none');
    const inArea = (i: string | null) => !iso || i === iso;
    const box = iso ? store.countryByIso.get(iso)?.bbox : null;
    const places = store.livePlaces.filter((p) => p.lat !== null && p.lon !== null && inArea(p.country_iso2));
    const routes: Position[][] = [];
    if (show.routes)
      for (const tr of store.liveTrips) {
        if (tr.status !== 'completed') continue;
        const pts = (store.stopsByTrip.get(tr.id) ?? []).map((s) => store.placeById.get(s.place_id)).filter((p) => p?.lat != null && p.lon != null);
        for (let i = 1; i < pts.length; i++) routes.push(...arcGeometry([pts[i - 1]!.lon!, pts[i - 1]!.lat!], [pts[i]!.lon!, pts[i]!.lat!]).coordinates);
      }
    const cs = iso ? store.status.countries.get(iso) : null;
    const stats = iso
      ? [
          { value: `${cs?.regionsVisited ?? 0} / ${cs?.regionsTotal ?? 0}`, label: t('stats.regions') },
          { value: String(places.filter((p) => store.status.places.get(p.id) === 'visited').length), label: t('review.places') },
          { value: String(cs?.visits ?? 0), label: t('stats.visits') },
        ]
      : [
          { value: String(visitedCountries.length), label: t('stats.countries') },
          { value: String([...store.status.regions.values()].filter((r) => r.status === 'visited').length), label: t('stats.regions') },
          { value: String(store.visits.filter((v) => !v.deleted_at).length), label: t('stats.visits') },
          { value: formatDistance(store.stats.distance.km ?? 0, unit), label: t('poster.travelled') },
        ];
    return renderPoster({
      format, title: title.trim(), subtitle: subtitle.trim(), stats: show.stats ? stats : [],
      colors: { bg: th.ui.bg, water: th.map.water, land: th.map.land, border: th.map.border1, visited: th.map.visited, partial: th.map.partial, wishlist: th.map.wishlist, text: th.ui.text, muted: th.ui.muted, accent: th.ui.accent },
      countries: geo.c.features.map((f) => ({ geometry: f.geometry, status: status(store.status.countries.get(f.properties?.iso2)?.status) })),
      regions: show.regions ? geo.r.features.filter((f) => inArea(f.properties?.iso2)).map((f) => ({ geometry: f.geometry, status: status(store.status.regions.get(f.properties?.code)?.status) })) : [],
      routes,
      pins: show.pins ? places.filter((p) => store.status.places.get(p.id) === 'visited' || (show.wishlist && p.wishlist)).map((p) => ({ lon: p.lon!, lat: p.lat!, visited: store.status.places.get(p.id) === 'visited' })) : [],
      bbox: box ? (JSON.parse(box) as [number, number, number, number]) : null,
    });
  });
  const url = $derived(svg ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}` : '');

  async function exportSvg(): Promise<void> {
    const p = await saveText(`${safeName(title)}.svg`, svg, 'image/svg+xml');
    if (p) store.toast(t('toast.exported', { p }));
  }
  async function exportPng(): Promise<void> {
    busy = true;
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const [w, h] = POSTER_SIZE[format];
      const k = 3; // about A3 at 215 dpi for the long side
      const c = document.createElement('canvas');
      c.width = w * k;
      c.height = h * k;
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
      const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'));
      if (!blob) throw new Error('image too large for this computer');
      const p = await saveBlob(`${safeName(title)}.png`, blob);
      if (p) store.toast(t('toast.exported', { p }));
    } catch (e) {
      store.toast(t('toast.failed', { e: String(e) }), { kind: 'error' });
    } finally {
      busy = false;
    }
  }

  // ---------- replay video ----------
  let fourK = $state(true);
  // The first can hold 4K; the second only small pictures.
  const MIMES = ['video/mp4;codecs=avc1.640033', 'video/mp4;codecs=avc1.42E01E', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
  const mime = typeof MediaRecorder === 'undefined' ? undefined : MIMES.find((m) => MediaRecorder.isTypeSupported(m));
  const hasDated = $derived(store.visits.some((v) => !v.deleted_at && v.start_date));

  function record(): void {
    const c = canvas();
    if (!c || !mime) return;
    onReplay();
    store.recording = true;
    // Let the panels close and the camera settle on the world view first.
    setTimeout(() => {
      // As many pixels as a 4K film has, whatever the shape of the map; encoders refuse more.
      if (fourK) onSharpen(Math.max(1, Math.min(4000 / Math.max(c.clientWidth, c.clientHeight), Math.sqrt((3840 * 2160) / (c.clientWidth * c.clientHeight)))));
      setTimeout(() => capture(c), 1200);
    }, 900);
  }
  function capture(c: HTMLCanvasElement): void {
    const chunks: Blob[] = [];
    const rec = new MediaRecorder(c.captureStream(30), { mimeType: mime, videoBitsPerSecond: fourK ? 45_000_000 : 10_000_000 });
    let trouble = false;
    rec.onerror = () => (trouble = true);
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onstop = async () => {
      store.recording = false;
      onSharpen(null);
      const type = mime!.split(';')[0];
      const film = new Blob(chunks, { type });
      if (trouble || film.size < 1000) return store.toast(t(fourK ? 'video.failed4k' : 'video.failed'), { kind: 'error' });
      const p = await saveBlob(`atlas-replay.${type.endsWith('mp4') ? 'mp4' : 'webm'}`, film);
      if (p) store.toast(t('toast.exported', { p }));
    };
    store.stopRecording = () => rec.state !== 'inactive' && rec.stop();
    rec.start(1000);
    store.replay.autoplay = true;
  }
</script>

<header class="panel-head"><h1>{t('studio.title')}</h1></header>
<div class="settings" data-testid="studio">
  <section>
    <h2>{t('poster.title')}</h2>
    <div class="poster-preview" data-testid="poster-preview">
      {#if url}<img src={url} alt={t('poster.preview')} />{:else}<p class="muted">{t('common.loading')}</p>{/if}
    </div>
    <label>{t('poster.heading')}<input bind:value={title} maxlength="60" /></label>
    <label>{t('poster.sub')}<input bind:value={subtitle} maxlength="90" /></label>
    <div class="row2">
      <label>{t('poster.format')}<select bind:value={format} data-testid="poster-format">{#each ['landscape', 'portrait', 'square'] as f}<option value={f}>{t(`poster.format.${f}`)}</option>{/each}</select></label>
      <label>{t('settings.theme')}<select bind:value={theme}>{#each THEME_NAMES as n}<option value={n}>{t(`theme.${n}`)}</option>{/each}</select></label>
    </div>
    <label>{t('poster.area')}<select bind:value={area} data-testid="poster-area"><option value="">{t('poster.world')}</option>{#each visitedCountries as c (c.iso)}<option value={c.iso}>{c.name}</option>{/each}</select></label>
    {#each ['regions', 'routes', 'pins', 'wishlist', 'stats'] as const as k}
      <label class="check"><input type="checkbox" bind:checked={show[k]} /> {t(`poster.show.${k}`)}</label>
    {/each}
    <div class="actions wrap">
      <button class="primary" onclick={exportPng} disabled={!svg || busy} data-testid="poster-png"><Icon name="download" size={15} /> {t('poster.png')}</button>
      <button onclick={exportSvg} disabled={!svg} data-testid="poster-svg"><Icon name="download" size={15} /> {t('poster.svg')}</button>
    </div>
  </section>
  <section>
    <h2>{t('video.title')}</h2>
    <p class="muted small">{mime ? t('video.help') : t('video.unsupported')}</p>
    {#if mime}<label class="check"><input type="checkbox" bind:checked={fourK} data-testid="video-4k" /> {t('video.4k')}</label>
    <button onclick={record} disabled={!hasDated || store.recording} data-testid="record-video"><Icon name="play" size={15} /> {t('video.record')}</button>{/if}
  </section>
</div>
