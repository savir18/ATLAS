<script lang="ts">
  import { placesCsv, placesGeoJson, visitsCsv } from '../core/export';
  import { formatCoord } from '../core/format';
  import { assetBase, bridge } from '../data/bridge';
  import { pickBackupPath, saveText, stamp } from '../data/files';
  import * as repo from '../data/repo';
  import { store } from '../data/store.svelte';
  import { FACES, stack, type FaceId } from '../fonts';
  import { t } from '../i18n';
  import HomePicker from './HomePicker.svelte';
  import CsvImport from './CsvImport.svelte';
  import HistoryImport from './HistoryImport.svelte';
  import WebDevice from './WebDevice.svelte';

  let busy = $state(false);
  let fileInput: HTMLInputElement;

  async function run(fn: () => Promise<unknown>, ok: (r: unknown) => string): Promise<void> {
    busy = true;
    try {
      const r = await fn();
      if (r !== null) store.toast(ok(r));
    } catch (e) {
      store.toast(t('toast.failed', { e: String(e) }), { kind: 'error' });
    } finally {
      busy = false;
    }
  }

  const exportJson = () => run(async () => saveText(`atlas-export-${stamp()}.json`, JSON.stringify(await repo.exportAll(), null, 1), 'application/json'), (p) => t('toast.exported', { p: String(p) }));
  const exportGeo = () => run(() => saveText(`atlas-places-${stamp()}.geojson`, placesGeoJson(store.places, store.status.places, store.status.visitCount), 'application/geo+json'), (p) => t('toast.exported', { p: String(p) }));
  const exportPlacesCsv = () => run(() => saveText(`atlas-places-${stamp()}.csv`, placesCsv(store.places, store.status.places), 'text/csv'), (p) => t('toast.exported', { p: String(p) }));
  const exportVisitsCsv = () => run(() => saveText(`atlas-visits-${stamp()}.csv`, visitsCsv(store.visits, store.places), 'text/csv'), (p) => t('toast.exported', { p: String(p) }));
  const pass = () => store.settings.backup.pass;
  const backupNow = () => run(() => bridge.backupRolling(store.settings.backup.dir, store.settings.backup.keep, pass()), (p) => t('toast.backup', { p: String(p) }));
  const backupTo = () => run(async () => { const p = await pickBackupPath(`atlas-${stamp()}.${pass() ? 'atlasbak' : 'sqlite'}`); return p ? bridge.backup(p, pass()) : null; }, (p) => t('toast.backup', { p: String(p) }));
  function setBackup(patch: Partial<typeof store.settings.backup>): void {
    void store.setSetting('backup', { ...$state.snapshot(store.settings.backup), ...patch });
  }
  async function chooseFolder(): Promise<void> {
    const { open } = await import('@tauri-apps/plugin-dialog');
    const dir = await open({ directory: true });
    if (dir && !Array.isArray(dir)) setBackup({ dir: dir as string });
  }
  let restorePrompt = $state<string | null>(null);
  let restorePass = $state('');
  async function restore(): Promise<void> {
    const { open } = await import('@tauri-apps/plugin-dialog');
    const path = await open({ multiple: false, filters: [{ name: 'Atlas backup', extensions: ['sqlite', 'atlasbak'] }] });
    if (path && !Array.isArray(path)) {
      restorePrompt = path as string;
      restorePass = '';
    }
  }
  async function doRestore(): Promise<void> {
    if (!restorePrompt) return;
    const path = restorePrompt;
    restorePrompt = null;
    await run(async () => {
      const safety = await bridge.restore(path, restorePass);
      await store.reload(new Set(['places', 'visits', 'region_overrides', 'trips', 'treks', 'peaks', 'photos', 'goals']));
      return safety ?? '';
    }, (p) => t('toast.restored', { p: String(p) }));
  }

  async function importFile(e: Event): Promise<void> {
    const f = (e.currentTarget as HTMLInputElement).files?.[0];
    if (!f) return;
    await run(async () => repo.importAll(JSON.parse(await f.text())), (r) => {
      const x = r as repo.ImportResult;
      return x.added ? t('toast.imported', { p: x.places, v: x.visits, tr: x.trips, tk: x.treks, m: x.merged }) : t('toast.importNothing');
    });
    fileInput.value = '';
  }

  let confirmRemove = $state(false);
  async function refreshPacks(): Promise<void> {
    try {
      store.packs = await (await fetch(`${assetBase()}/packs`)).json();
    } catch {
      /* keep the old list */
    }
  }
  async function installPack(): Promise<void> {
    const { open } = await import('@tauri-apps/plugin-dialog');
    const path = await open({ multiple: false, filters: [{ name: 'Terrain pack', extensions: ['pmtiles'] }] });
    if (!path || Array.isArray(path)) return;
    await run(async () => bridge.installPack(path as string), () => t('packs.installed'));
    await refreshPacks();
    confirmRemove = true;
  }
  async function removePack(name: string): Promise<void> {
    await run(() => bridge.removePack(name), () => t('packs.removed'));
    await refreshPacks();
    confirmRemove = true;
  }

  const centre = ([w, s, e, n]: number[]) => formatCoord((s + n) / 2, (w + e) / 2);
  const info = $derived(store.info as { dataDir?: string; db?: { user_db?: string; schema_version?: number }; version?: string });
</script>

<header class="panel-head"><h1>{t('settings.title')}</h1></header>
<nav class="jump" aria-label={t('settings.jump')}>
  {#each [...(bridge.isWeb ? ['device'] : []), 'appearance', 'home', ...(bridge.isWeb ? [] : ['terrain']), 'export', 'import', ...(bridge.isWeb ? [] : ['backup'])] as k}
    <button onclick={() => document.getElementById(`set-${k}`)?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' })}>{t(`settings.jump.${k}`)}</button>
  {/each}
</nav>
<div class="settings">
  {#if bridge.isWeb}<WebDevice onSave={exportJson} onOpen={() => fileInput.click()} />{/if}
  <section id="set-appearance">
    <h2>{t('settings.appearance')}</h2>
    <div class="theme-grid" role="radiogroup" aria-label={t('settings.theme')}>
      {#each ['system', 'light', 'dark', 'vintage', 'minimal', 'high-contrast'] as const as th}
        <button role="radio" aria-checked={store.settings.theme === th} class:on={store.settings.theme === th} onclick={() => store.setSetting('theme', th)}>
          <span class="swatch theme-{th}"></span>{t(`theme.${th}`)}
        </button>
      {/each}
    </div>
    <h3 id="font-h">{t('settings.font')}</h3>
    <div class="fonts" role="radiogroup" aria-labelledby="font-h" data-testid="fonts">
      <button role="radio" aria-checked={store.settings.font === 'mix'} class:on={store.settings.font === 'mix'} onclick={() => store.setSetting('font', 'mix')}><b style="font-family:{stack('unbounded')}; font-size:0.86em">Atlas</b><small>{t('settings.fontMix')}</small></button>
      {#each Object.entries(FACES) as [id, f]}
        <button role="radio" aria-checked={store.settings.font === id} class:on={store.settings.font === id} onclick={() => store.setSetting('font', id)}><b style="font-family:{stack(id as FaceId)}; font-weight:{f.weight}; font-size:{f.size}em">{f.name}</b>{#if 'headingsOnly' in f}<small>{t('settings.fontHead')}</small>{/if}</button>
      {/each}
    </div>
    <label class="check"><input type="checkbox" checked={store.settings.cbSafe} onchange={(e) => store.setSetting('cbSafe', e.currentTarget.checked)} /> {t('settings.cbSafe')}</label>
    <label class="check"><input type="checkbox" checked={store.settings.spin} onchange={(e) => store.setSetting('spin', e.currentTarget.checked)} /> {t('settings.spin')}</label>
    <label>{t('settings.uiScale', { p: Math.round((store.settings.uiScale ?? 1) * 100) })}
      <input type="range" min="0.85" max="1.4" step="0.05" value={store.settings.uiScale ?? 1} onchange={(e) => store.setSetting('uiScale', Number(e.currentTarget.value))} />
    </label>
  </section>
  <section id="set-units">
    <h2>{t('settings.units')}</h2>
    <div class="seg" role="radiogroup" aria-label={t('settings.units')}>
      <button role="radio" aria-checked={store.settings.units === 'metric'} class:on={store.settings.units === 'metric'} onclick={() => store.setSetting('units', 'metric')}>{t('units.metric')}</button>
      <button role="radio" aria-checked={store.settings.units === 'imperial'} class:on={store.settings.units === 'imperial'} onclick={() => store.setSetting('units', 'imperial')}>{t('units.imperial')}</button>
    </div>
  </section>
  <section id="set-count">
    <h2>{t('stats.denominator')}</h2>
    <select value={store.settings.denominator} onchange={(e) => store.setSetting('denominator', e.currentTarget.value as 'un193')} aria-label={t('stats.denominator')}>
      <option value="un193">{t('stats.den193')}</option>
      <option value="un195">{t('stats.den195')}</option>
      <option value="all">{t('stats.denAll', { n: store.ref.countries.length })}</option>
    </select>
  </section>
  <section id="set-home">
    <h2>{t('settings.home')}</h2>
    <p class="muted small">{store.settings.home ? t('settings.homeIs', { name: store.settings.home.name }) : t('settings.noHome')}</p>
    <HomePicker />
  </section>
  {#if !bridge.isWeb}
  <section id="set-terrain">
    <h2>{t('packs.title')}</h2>
    <p class="muted small">{t('packs.help')}</p>
    <ul class="list compact packs">
      {#each store.packs as p (p.name)}
        <li class="row static">
          <span class="grow"><strong>{p.bundled ? t('packs.bundled') : p.name}</strong><span class="muted small">{p.bundled ? t('packs.world') : t('packs.detail', { mb: (p.size / 1e6).toFixed(0), where: centre(p.header.bounds) })}</span></span>
          {#if !p.bundled}<button class="danger small-btn" onclick={() => removePack(p.name)}>{t('packs.remove')}</button>{/if}
        </li>
      {/each}
    </ul>
    {#if !store.packs.length}<p class="muted small">{t('packs.none')}</p>{/if}
    {#if bridge.isTauri}<button onclick={installPack} disabled={busy}>{t('packs.install')}</button>{/if}
    {#if confirmRemove}<p class="small">{t('packs.restart')}</p>{/if}
  </section>
  {/if}
  <section id="set-export">
    <h2>{t('settings.export')}</h2>
    <p class="muted small">{t('settings.exportHelp')}</p>
    <div class="actions wrap">
      <button disabled={busy} onclick={exportJson}>{t('settings.exportJson')}</button>
      <button disabled={busy} onclick={exportGeo}>{t('settings.exportGeo')}</button>
      <button disabled={busy} onclick={exportPlacesCsv}>{t('settings.exportPlaces')}</button>
      <button disabled={busy} onclick={exportVisitsCsv}>{t('settings.exportVisits')}</button>
    </div>
  </section>
  <section id="set-import">
    <h2>{t('settings.import')}</h2>
    <p class="muted small">{t('settings.importCsvHelp')}</p>
    <CsvImport />
    <h3>{t('photos.title')}</h3>
    <p class="muted small">{t('photos.help')}</p>
    <HistoryImport kind="photos" />
    <h3>{t('takeout.title')}</h3>
    <p class="muted small">{t('takeout.help')}</p>
    <HistoryImport kind="takeout" />
    <h3>{t('merge.title')}</h3>
    <p class="muted small">{t('settings.importHelp')}</p>
    <input bind:this={fileInput} type="file" accept=".json,application/json" onchange={importFile} aria-label={t('settings.import')} />
  </section>
  {#if !bridge.isWeb}
  <section id="set-backup">
    <h2>{t('settings.backup')}</h2>
    <p class="muted small">{t('settings.backupHelp')}</p>
    <label class="check"><input type="checkbox" checked={store.settings.backup.auto} onchange={(e) => setBackup({ auto: e.currentTarget.checked })} /> {t('backup.auto', { d: store.settings.backup.everyDays, n: store.settings.backup.keep })}</label>
    <div class="row2">
      <label>{t('backup.every')}<input type="number" min="1" max="90" value={store.settings.backup.everyDays} onchange={(e) => setBackup({ everyDays: Math.max(1, Number(e.currentTarget.value)) })} /></label>
      <label>{t('backup.keep')}<input type="number" min="1" max="100" value={store.settings.backup.keep} onchange={(e) => setBackup({ keep: Math.max(1, Number(e.currentTarget.value)) })} /></label>
    </div>
    {#if bridge.isTauri}
      <label>{t('backup.folder')}
        <span class="inline"><code class="path grow">{store.settings.backup.dir ?? t('backup.defaultFolder')}</code><button class="small-btn" onclick={chooseFolder}>{t('backup.change')}</button></span>
      </label>
    {/if}
    <label>{t('backup.pass')}<input type="password" autocomplete="new-password" value={store.settings.backup.pass} onchange={(e) => setBackup({ pass: e.currentTarget.value })} placeholder={t('backup.passHint')} /></label>
    <div class="actions wrap">
      <button class="primary" disabled={busy} onclick={backupNow}>{t('settings.backupNow')}</button>
      {#if bridge.isTauri}<button disabled={busy} onclick={backupTo}>{t('settings.backupTo')}</button>{/if}
      {#if bridge.isTauri}<button disabled={busy} onclick={restore}>{t('backup.restore')}</button>{/if}
    </div>
    {#if restorePrompt}
      <div class="preview">
        <p>{t('backup.restoreConfirm')}</p>
        <input type="password" bind:value={restorePass} placeholder={t('backup.restorePass')} aria-label={t('backup.restorePass')} />
        <div class="actions"><button class="danger" onclick={doRestore}>{t('backup.restoreGo')}</button><button onclick={() => (restorePrompt = null)}>{t('common.cancel')}</button></div>
      </div>
    {/if}
  </section>
  <section id="set-more8">
    <h2>{t('settings.data')}</h2>
    <p class="muted small">{t('settings.dataHelp')}</p>
    <code class="path">{info.db?.user_db ?? ''}</code>
    <p class="muted tiny">{t('settings.schema', { v: info.db?.schema_version ?? 0, app: info.version ?? '' })}</p>
  </section>
  {/if}
  <section>
    <button class="link" onclick={() => store.setSetting('onboarded', false)}>{t('settings.rerunSetup')}</button>
    {#if bridge.isTauri || bridge.isWeb}<p><button class="link" onclick={() => store.setDemo(!store.demo)}>{store.demo ? t('demo.leave') : t('demo.try')}</button></p>{/if}
  </section>
</div>

<style>
  .fonts { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; margin-bottom: 10px; }
  .fonts button { flex-direction: column; align-items: flex-start; justify-content: center; gap: 1px; min-height: 3.2rem; padding: 6px 10px; text-align: left; }
  .fonts b { font-weight: 600; line-height: 1.2; font-size: 1.02rem; }
  .fonts small { color: var(--muted); font-size: 0.8rem; line-height: 1.2; }
  .fonts .on { border-color: var(--accent); box-shadow: inset 0 0 0 1px var(--accent); }
</style>
