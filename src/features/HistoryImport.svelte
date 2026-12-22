<script lang="ts">
  import { parseTakeout } from '../core/takeout';
  import { formatRange, fuzzy } from '../core/dates';
  import * as hist from '../data/historyImport';
  import { store } from '../data/store.svelte';
  import { t, tn } from '../i18n';

  let { kind }: { kind: 'photos' | 'takeout' } = $props();
  let progress = $state<{ done: number; total: number } | null>(null);
  let found = $state.raw<hist.FoundVisit[] | null>(null);
  let photos = $state.raw<hist.ScannedPhoto[]>([]);
  let skipped = $state<Set<string>>(new Set());
  let duplicates = $state(0);
  let homeKm = $state(30);
  let input: HTMLInputElement;

  const fresh = $derived((found ?? []).filter((f) => !f.known));
  const chosen = $derived(fresh.filter((f) => !skipped.has(f.key)));
  const noPosition = $derived(photos.filter((p) => p.lat === null).length);
  const step = (done: number, total: number) => (progress = { done, total });

  async function pick(): Promise<void> {
    const files = [...(input.files ?? [])];
    if (!files.length) return;
    found = null;
    skipped = new Set();
    try {
      let stays;
      if (kind === 'photos') {
        const r = await hist.scanPhotos(files.filter((f) => /\.(jpe?g)$/i.test(f.name) || f.type === 'image/jpeg'), step);
        photos = r.photos;
        duplicates = r.duplicates;
        stays = hist.photoStays(r.photos);
      } else {
        stays = [];
        for (const f of files) stays.push(...parseTakeout(JSON.parse(await f.text())));
      }
      // One photo is evidence enough; phone history needs a real stop.
      found = await hist.findVisits(stays, store.settings.home, homeKm, kind === 'photos' ? 0 : 3, store.places, store.visits, step);
    } catch (e) {
      store.toast(t('toast.failed', { e: String(e) }), { kind: 'error' });
    } finally {
      progress = null;
      input.value = '';
    }
  }

  function toggle(key: string): void {
    const s = new Set(skipped);
    if (!s.delete(key)) s.add(key);
    skipped = s;
  }

  async function save(): Promise<void> {
    try {
      progress = { done: 0, total: 1 };
      const r = await hist.saveVisits(chosen, store.places, store.locatedWith());
      await store.reload(new Set(['places', 'visits']));
      let attached = 0;
      if (photos.length) attached = (await hist.attachPhotos(photos, store.places, store.visits, step)).attached;
      store.toast(kind === 'photos' ? t('photos.done', { v: r.visits, p: r.places, n: attached }) : t('csv.done', { p: r.places, v: r.visits }), { undo: r.visits > 0 });
      found = null;
      photos = [];
    } catch (e) {
      store.toast(t('toast.failed', { e: String(e) }), { kind: 'error' });
    } finally {
      progress = null;
    }
  }
</script>

<div data-testid="{kind}-import">
  <input bind:this={input} id="{kind}-input" class="sr-only" type="file" multiple accept={kind === 'photos' ? 'image/jpeg,.jpg,.jpeg' : '.json,application/json'} onchange={pick} data-testid="{kind}-input" />
  {#if store.settings.home}
    <label>{t('history.homeKm', { name: store.settings.home.name })}<input type="number" min="0" max="500" bind:value={homeKm} /></label>
  {/if}
  <label for="{kind}-input" class="button" aria-disabled={!!progress}>{t(`${kind}.choose`)}</label>
  {#if progress}<p class="small" role="status">{t('history.progress', { n: progress.done, total: progress.total })}</p>{/if}
  {#if found && !progress}
    <div class="preview">
      <p><strong>{tn('history.found', fresh.length)}{found.length > fresh.length ? t('history.known', { k: found.length - fresh.length }) : ''}</strong></p>
      {#if kind === 'photos' && (noPosition || duplicates)}<p class="muted small">{[noPosition ? tn('photos.noPlace', noPosition) : '', duplicates ? tn('photos.known', duplicates) : ''].filter(Boolean).join(' ')}</p>{/if}
      <ul class="pick-list">
        {#each fresh.slice(0, 500) as f (f.key)}
          <li><label class="check"><input type="checkbox" checked={!skipped.has(f.key)} onchange={() => toggle(f.key)} /> <span class="grow">{f.town.name}, {store.countryName(f.town.country_iso2)}</span> <span class="muted small">{formatRange(fuzzy(f.start, 'day'), f.end !== f.start ? fuzzy(f.end, 'day') : null)}</span></label></li>
        {/each}
      </ul>
      {#if fresh.length > 500}<p class="muted small">{t('history.more', { n: fresh.length - 500 })}</p>{/if}
      <div class="actions">
        {#if chosen.length || photos.some((p) => p.lat !== null)}<button class="primary" onclick={save} data-testid="{kind}-save">{chosen.length ? tn('history.add', chosen.length) : t('photos.attach')}</button>{/if}
        <button onclick={() => { found = null; photos = []; }}>{chosen.length || photos.length ? t('common.cancel') : t('common.close')}</button>
      </div>
    </div>
  {/if}
</div>
