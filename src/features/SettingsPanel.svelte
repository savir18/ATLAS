<script lang="ts">
  import { placesCsv, placesGeoJson, visitsCsv } from '../core/export';
  import { assetBase, bridge } from '../data/bridge';
  import { pickBackupPath, saveText, stamp } from '../data/files';
  import * as repo from '../data/repo';
  import { store } from '../data/store.svelte';
  import { t } from '../i18n';
  import HomePicker from './HomePicker.svelte';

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
  const backupNow = () => run(() => bridge.backup(), (p) => t('toast.backup', { p: String(p) }));
  const backupTo = () => run(async () => { const p = await pickBackupPath(`atlas-${stamp()}.sqlite`); return p ? bridge.backup(p) : null; }, (p) => t('toast.backup', { p: String(p) }));

  async function importFile(e: Event): Promise<void> {
    const f = (e.currentTarget as HTMLInputElement).files?.[0];
    if (!f) return;
    await run(async () => repo.importAll(JSON.parse(await f.text())), (n) => t('toast.imported', { n: String(n) }));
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

  const info = $derived(store.info as { dataDir?: string; db?: { user_db?: string; schema_version?: number }; version?: string });
</script>

<header class="panel-head"><h1>{t('settings.title')}</h1></header>
<div class="settings">
  <section>
    <h2>{t('settings.appearance')}</h2>
    <div class="theme-grid" role="radiogroup" aria-label={t('settings.theme')}>
      {#each ['system', 'light', 'dark', 'vintage', 'minimal', 'high-contrast'] as const as th}
        <button role="radio" aria-checked={store.settings.theme === th} class:on={store.settings.theme === th} onclick={() => store.setSetting('theme', th)}>
          <span class="swatch theme-{th}"></span>{t(`theme.${th}`)}
        </button>
      {/each}
    </div>
    <label class="check"><input type="checkbox" checked={store.settings.cbSafe} onchange={(e) => store.setSetting('cbSafe', e.currentTarget.checked)} /> {t('settings.cbSafe')}</label>
    <label class="check"><input type="checkbox" checked={store.settings.spin} onchange={(e) => store.setSetting('spin', e.currentTarget.checked)} /> {t('settings.spin')}</label>
    <label>{t('settings.uiScale', { p: Math.round((store.settings.uiScale ?? 1) * 100) })}
      <input type="range" min="0.85" max="1.4" step="0.05" value={store.settings.uiScale ?? 1} onchange={(e) => store.setSetting('uiScale', Number(e.currentTarget.value))} />
    </label>
  </section>
  <section>
    <h2>{t('settings.units')}</h2>
    <div class="seg" role="radiogroup" aria-label={t('settings.units')}>
      <button role="radio" aria-checked={store.settings.units === 'metric'} class:on={store.settings.units === 'metric'} onclick={() => store.setSetting('units', 'metric')}>{t('units.metric')}</button>
      <button role="radio" aria-checked={store.settings.units === 'imperial'} class:on={store.settings.units === 'imperial'} onclick={() => store.setSetting('units', 'imperial')}>{t('units.imperial')}</button>
    </div>
  </section>
  <section>
    <h2>{t('stats.denominator')}</h2>
    <select value={store.settings.denominator} onchange={(e) => store.setSetting('denominator', e.currentTarget.value as 'un193')}>
      <option value="un193">{t('stats.den193')}</option>
      <option value="un195">{t('stats.den195')}</option>
      <option value="all">{t('stats.denAll', { n: store.ref.countries.length })}</option>
    </select>
  </section>
  <section>
    <h2>{t('settings.home')}</h2>
    <p class="muted small">{store.settings.home ? t('settings.homeIs', { name: store.settings.home.name }) : t('settings.noHome')}</p>
    <HomePicker />
  </section>
  <section>
    <h2>{t('packs.title')}</h2>
    <p class="muted small">{t('packs.help')}</p>
    <ul class="list compact packs">
      {#each store.packs as p (p.name)}
        <li class="row static">
          <span class="grow"><strong>{p.bundled ? t('packs.bundled') : p.name}</strong><span class="muted small">{t('packs.detail', { z0: p.header.min_zoom, z1: p.header.max_zoom, mb: (p.size / 1e6).toFixed(0), bbox: p.header.bounds.map((v) => v.toFixed(1)).join(', ') })}</span></span>
          {#if !p.bundled}<button class="danger small-btn" onclick={() => removePack(p.name)}>{t('packs.remove')}</button>{/if}
        </li>
      {/each}
    </ul>
    {#if !store.packs.length}<p class="muted small">{t('packs.none')}</p>{/if}
    {#if bridge.isTauri}<button onclick={installPack} disabled={busy}>{t('packs.install')}</button>{/if}
    {#if confirmRemove}<p class="small">{t('packs.restart')}</p>{/if}
  </section>
  <section>
    <h2>{t('settings.export')}</h2>
    <p class="muted small">{t('settings.exportHelp')}</p>
    <div class="actions wrap">
      <button disabled={busy} onclick={exportJson}>{t('settings.exportJson')}</button>
      <button disabled={busy} onclick={exportGeo}>{t('settings.exportGeo')}</button>
      <button disabled={busy} onclick={exportPlacesCsv}>{t('settings.exportPlaces')}</button>
      <button disabled={busy} onclick={exportVisitsCsv}>{t('settings.exportVisits')}</button>
    </div>
  </section>
  <section>
    <h2>{t('settings.import')}</h2>
    <p class="muted small">{t('settings.importHelp')}</p>
    <input bind:this={fileInput} type="file" accept=".json,application/json" onchange={importFile} aria-label={t('settings.import')} />
  </section>
  {#if bridge.isTauri}
    <section>
      <h2>{t('settings.backup')}</h2>
      <p class="muted small">{t('settings.backupHelp')}</p>
      <div class="actions wrap">
        <button class="primary" disabled={busy} onclick={backupNow}>{t('settings.backupNow')}</button>
        <button disabled={busy} onclick={backupTo}>{t('settings.backupTo')}</button>
      </div>
    </section>
  {/if}
  <section>
    <h2>{t('settings.data')}</h2>
    <p class="muted small">{t('settings.dataHelp')}</p>
    <code class="path">{info.db?.user_db ?? ''}</code>
    <p class="muted tiny">{t('settings.schema', { v: info.db?.schema_version ?? 0, app: info.version ?? '' })}</p>
  </section>
  <section>
    <button class="link" onclick={() => store.setSetting('onboarded', false)}>{t('settings.rerunSetup')}</button>
  </section>
</div>
