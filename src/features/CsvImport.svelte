<script lang="ts">
  import { buildRows, CSV_TEMPLATE, FIELDS, guessMapping, parseCsv, type Field, type ImportRow, type Mapping } from '../core/csvImport';
  import { saveText } from '../data/files';
  import * as repo from '../data/repo';
  import { store } from '../data/store.svelte';
  import { t } from '../i18n';

  let rows = $state<string[][] | null>(null);
  let mapping = $state<Mapping>({});
  let skipDuplicates = $state(true);
  let busy = $state(false);
  let fileInput: HTMLInputElement;

  const built = $derived<ImportRow[]>(rows ? buildRows(rows, mapping, store.ref.countries, store.livePlaces) : []);
  const ok = $derived(built.filter((r) => !r.errors.length && !(skipDuplicates && r.duplicateOf)));
  const bad = $derived(built.filter((r) => r.errors.length));
  const dups = $derived(built.filter((r) => r.duplicateOf && !r.errors.length));

  async function pick(e: Event): Promise<void> {
    const f = (e.currentTarget as HTMLInputElement).files?.[0];
    if (!f) return;
    rows = parseCsv(await f.text());
    mapping = rows.length ? guessMapping(rows[0]) : {};
    fileInput.value = '';
  }

  function setMap(f: Field, v: string): void {
    const m = { ...mapping };
    if (v === '') delete m[f];
    else m[f] = Number(v);
    mapping = m;
  }

  async function run(): Promise<void> {
    busy = true;
    try {
      const r = await repo.importCsvRows(ok, store.locatedWith(), store.ref.countries);
      store.toast(t('csv.done', { p: r.places, v: r.visits }), { undo: true });
      rows = null;
    } catch (err) {
      store.toast(t('toast.failed', { e: String(err) }), { kind: 'error' });
    } finally {
      busy = false;
    }
  }
</script>

<div class="csv-import">
  <input bind:this={fileInput} id="csv-input" type="file" accept=".csv,text/csv" class="sr-only" onchange={pick} data-testid="csv-input" />
  <div class="actions wrap">
    <label for="csv-input" class="button">{t('csv.choose')}</label>
    <button class="link" onclick={() => saveText('atlas-template.csv', CSV_TEMPLATE, 'text/csv')}>{t('csv.template')}</button>
  </div>
  {#if rows && rows.length > 1}
    <h3>{t('csv.columns')}</h3>
    <div class="map-grid">
      {#each FIELDS as f}
        <label>{t(`csv.field.${f}`)}
          <select value={mapping[f] ?? ''} onchange={(e) => setMap(f, e.currentTarget.value)}>
            <option value="">—</option>
            {#each rows[0] as h, i}<option value={i}>{h || `#${i + 1}`}</option>{/each}
          </select>
        </label>
      {/each}
    </div>
    <h3>{t('csv.preview')}</h3>
    <p class="small" data-testid="csv-summary">{t('csv.summary', { ok: ok.length, bad: bad.length, dup: dups.length })}</p>
    <label class="check"><input type="checkbox" bind:checked={skipDuplicates} /> {t('csv.skipDup')}</label>
    <div class="preview-table">
      <table>
        <thead><tr><th>#</th><th>{t('csv.field.name')}</th><th>{t('type.country')}</th><th>{t('csv.field.start_date')}</th><th></th></tr></thead>
        <tbody>
          {#each built.slice(0, 25) as r (r.line)}
            <tr class:err={r.errors.length > 0} class:dup={!!r.duplicateOf}>
              <td>{r.line}</td><td>{r.name}</td><td>{r.country ?? ''}</td><td>{r.start ?? ''}</td>
              <td class="small">{r.errors.join('; ') || (r.duplicateOf ? t('csv.duplicate') : '')}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    <div class="actions"><button class="primary" disabled={busy || !ok.length} onclick={run} data-testid="csv-run">{t('csv.import', { n: ok.length })}</button><button onclick={() => (rows = null)}>{t('common.cancel')}</button></div>
  {:else if rows}
    <p class="error">{t('csv.empty')}</p>
  {/if}
</div>
