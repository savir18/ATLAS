<script lang="ts">
  import { formatRange, fuzzy, parseFuzzy } from '../core/dates';
  import { formatDistance, formatHeight } from '../core/format';
  import { detectPeaks } from '../core/gpx/gpx';
  import { baggedSet, nextUp, parseUserList, progress, sortPeaks, type PeakRow, type PeakSort } from '../core/peaks';
  import * as peaksRepo from '../data/peaksRepo';
  import { store } from '../data/store.svelte';
  import * as treksRepo from '../data/treksRepo';
  import { t } from '../i18n';
  import Icon from '../ui/Icon.svelte';

  let { onFly }: { onFly: (lat: number, lon: number) => void } = $props();

  let lists = $state<peaksRepo.ListRow[]>([]);
  let open = $state<peaksRepo.ListRow | null>(null);
  let peaks = $state<PeakRow[]>([]);
  let sort = $state<PeakSort>('list');
  let show = $state<'all' | 'bagged' | 'unbagged'>('all');
  let logging = $state<PeakRow | null>(null);
  let logDate = $state(new Date().toISOString().slice(0, 10));
  let logPrecision = $state<'day' | 'month' | 'year' | 'unknown'>('day');
  let detected = $state<{ peak: PeakRow; distanceM: number; trackEleM: number | null }[] | null>(null);
  let fileInput: HTMLInputElement;

  const bagged = $derived(baggedSet(store.ascents));
  const firstAscent = $derived(new Map(store.ascents.map((a) => [a.peak_id, a.date] as const)));
  const shown = $derived(sortPeaks(peaks, sort, firstAscent).filter((p) => (show === 'all' ? true : show === 'bagged' ? bagged.has(p.id) : !bagged.has(p.id))));
  const prog = $derived(progress(peaks, bagged));
  const next = $derived(nextUp(peaks, bagged, store.settings.home));
  const hUnit = $derived(store.settings.units === 'imperial' ? ('ft' as const) : ('m' as const));
  const unit = $derived(store.settings.units === 'imperial' ? ('mi' as const) : ('km' as const));
  const listProgress = $state<Record<string, { done: number; total: number }>>({});

  $effect(() => {
    void store.version;
    void peaksRepo.loadLists().then(async (l) => {
      lists = l;
      for (const x of l) {
        const ps = await peaksRepo.listPeaks(x);
        listProgress[x.id] = progress(ps, baggedSet(store.ascents));
      }
    });
  });

  // GPX detection request from a trek.
  $effect(() => {
    const req = store.peakCheck;
    if (!req) return;
    detected = null;
    const bb = treksRepo.trekBbox(store.treks.find((x) => x.id === req.trekId)!);
    if (!bb) return;
    const pad = 0.01;
    void peaksRepo.peaksInBbox([bb[0] - pad, bb[1] - pad, bb[2] + pad, bb[3] + pad]).then((cands) => {
      detected = detectPeaks(req.track.segments, cands);
    });
  });

  async function openList(l: peaksRepo.ListRow): Promise<void> {
    open = l;
    peaks = await peaksRepo.listPeaks(l);
    store.peakOverlay = { peaks, listName: l.name };
  }

  function closeList(): void {
    open = null;
    store.peakOverlay = null;
  }

  async function saveAscent(e: Event): Promise<void> {
    e.preventDefault();
    if (!logging) return;
    const d = logPrecision === 'unknown' ? { iso: null } : parseFuzzy(logDate);
    await peaksRepo.logAscent(logging.id, d.iso, logPrecision);
    store.toast(t('toast.ascentLogged', { name: logging.name }), { undo: true });
    logging = null;
  }

  async function logDetected(d: { peak: PeakRow }): Promise<void> {
    const req = store.peakCheck;
    const tr = req && store.treks.find((x) => x.id === req.trekId);
    await peaksRepo.logAscent(d.peak.id, tr?.start_date ?? null, tr?.start_date ? 'day' : 'unknown', { trekId: req?.trekId, detected: true });
    store.toast(t('toast.ascentLogged', { name: d.peak.name }), { undo: true });
  }

  async function importList(e: Event): Promise<void> {
    const f = (e.currentTarget as HTMLInputElement).files?.[0];
    if (!f) return;
    try {
      const parsed = parseUserList(await f.text(), f.name.replace(/\.(csv|json)$/i, ''));
      await peaksRepo.createUserList(parsed.name, parsed.peaks);
      store.toast(t('toast.listImported', { name: parsed.name, n: parsed.peaks.length }));
    } catch (err) {
      store.toast(t('toast.failed', { e: String(err) }), { kind: 'error' });
    }
    fileInput.value = '';
  }

  /** The list opens with the whole description; here the first sentence is enough. */
  const firstSentence = (s: string | null) => (s ?? '').replace(/(\.)\s.*$/s, '$1');
  const ascentsOf = (id: string) => store.ascents.filter((a) => a.peak_id === id);
</script>

{#if store.peakCheck}
  <header class="panel-head">
    <button class="link back" onclick={() => (store.peakCheck = null)}>← {t('peaks.all')}</button>
    <h1>{t('peaks.detectedTitle')}</h1>
    <p class="muted small">{t('peaks.detectedHelp')}</p>
  </header>
  {#if detected === null}<p class="muted pad">{t('peaks.searching')}</p>
  {:else if !detected.length}<p class="muted pad">{t('peaks.noneDetected')}</p>{/if}
  <ul class="list">
    {#each detected ?? [] as d (d.peak.id)}
      <li class="row static">
        <span class="grow"><strong>{d.peak.name}</strong><span class="muted small">{d.peak.elevation_m !== null ? formatHeight(d.peak.elevation_m, hUnit) : ''} · {t('peaks.passedWithin', { m: d.distanceM })}</span></span>
        {#if bagged.has(d.peak.id)}<span class="chip status-visited">{t('peaks.bagged')}</span>{:else}<button class="primary" onclick={() => logDetected(d)}>{t('peaks.log')}</button>{/if}
      </li>
    {/each}
  </ul>
{:else if !open}
  <header class="panel-head">
    <h1>{t('peaks.title')}</h1>
    <p class="muted small">{t('peaks.summary', { n: bagged.size })}</p>
  </header>
  <ul class="list">
    {#each lists as l (l.id)}
      {@const p = listProgress[l.id]}
      <li>
        <button class="row" onclick={() => openList(l)}>
          <span class="peak-ico"><Icon name="mountain" size={18} /></span>
          <span class="grow"><span class="head"><strong>{l.name}</strong>{#if p}<span class="muted small">{p.done}/{p.total}</span>{/if}</span>
            <span class="muted small">{l.user ? t('peaks.yourList') : firstSentence(l.description)}</span>
            {#if p}<span class="mini-bar wide"><span style="width:{p.total ? (100 * p.done) / p.total : 0}%"></span></span>{/if}</span>
        </button>
      </li>
    {/each}
  </ul>
  <div class="pad">
    <input bind:this={fileInput} id="list-input" type="file" accept=".csv,.json,text/csv,application/json" class="sr-only" onchange={importList} />
    <label for="list-input" class="button"><Icon name="plus" size={15} /> {t('peaks.importList')}</label>
    <p class="muted tiny">{t('peaks.importHelp')}</p>
  </div>
{:else}
  <header class="panel-head" data-testid="peak-list">
    <button class="link back" onclick={closeList}>← {t('peaks.all')}</button>
    <h1>{open.name}</h1>
    {#if open.description}<p class="muted small">{open.description}</p>{/if}
    <div class="progress-block">
      <div class="progress-label" data-testid="peak-progress">{t('peaks.progress', { n: prog.done, total: prog.total, p: prog.percent })}</div>
      <div class="bar"><span style="width:{prog.percent}%"></span></div>
    </div>
    {#if next}<p class="small">{t('peaks.nextUp')} <button class="link" onclick={() => onFly(next.lat, next.lon)}>{next.name}</button> · {formatDistance(next.km, unit)} {t('peaks.fromHome')}</p>{/if}
    <div class="row2">
      <select bind:value={sort} aria-label={t('places.sort')}><option value="list">{t('peaks.sort.list')}</option><option value="elevation">{t('peaks.sort.elevation')}</option><option value="name">{t('places.sort.name')}</option><option value="date">{t('peaks.sort.date')}</option><option value="country">{t('peaks.sort.country')}</option></select>
      <select bind:value={show} aria-label={t('filters.show')}><option value="all">{t('places.tab.all')}</option><option value="bagged">{t('peaks.bagged')}</option><option value="unbagged">{t('peaks.notYet')}</option></select>
    </div>
  </header>
  <ul class="list">
    {#each shown as p (p.id)}
      {@const done = bagged.has(p.id)}
      <li>
        <div class="row static peak-row">
          <span class="dot" class:status-visited={done}></span>
          <span class="grow">
            <button class="link strong" onclick={() => onFly(p.lat, p.lon)}>{p.name}</button>
            <span class="muted small">{[p.elevation_m !== null ? formatHeight(p.elevation_m, hUnit) : '', store.countryName(p.country_iso2), p.note ?? ''].filter(Boolean).join(' · ')}</span>
            {#each ascentsOf(p.id) as a (a.id)}<span class="small">✓ {a.date ? formatRange(fuzzy(a.date, a.date_precision), null) : t('visit.undated')}{a.detected_from_gpx ? ` · ${t('peaks.fromGpx')}` : ''} <button class="link" onclick={() => peaksRepo.deleteAscent(a.id)}>{t('common.remove')}</button></span>{/each}
          </span>
          <button class={done ? '' : 'primary'} onclick={() => (logging = p)} data-testid="log-{p.id}">{done ? t('peaks.again') : t('peaks.log')}</button>
        </div>
        {#if logging?.id === p.id}
          <form class="visit-editor" onsubmit={saveAscent}>
            <div class="seg small">{#each ['day', 'month', 'year', 'unknown'] as const as pr}<button type="button" class:on={logPrecision === pr} onclick={() => (logPrecision = pr)}>{t(`precision.${pr}`)}</button>{/each}</div>
            {#if logPrecision !== 'unknown'}<input type={logPrecision === 'day' ? 'date' : logPrecision === 'month' ? 'month' : 'number'} bind:value={logDate} aria-label={t('peaks.date')} />{/if}
            <div class="actions"><button class="primary" type="submit" data-testid="save-ascent">{t('common.save')}</button><button type="button" onclick={() => (logging = null)}>{t('common.cancel')}</button></div>
          </form>
        {/if}
      </li>
    {/each}
  </ul>
  {#if open.user}<div class="pad"><button class="danger" onclick={async () => { await peaksRepo.deleteUserList(open!.id); closeList(); }}>{t('peaks.deleteList')}</button></div>{/if}
{/if}
