<script lang="ts">
  import { fuzzy, inputValue, parseFuzzy } from '../core/dates';
  import type { Precision, VisitRow } from '../core/types';
  import type { VisitInput } from '../data/repo';
  import { t } from '../i18n';

  let { visit = null, onSave, onCancel }: { visit?: VisitRow | null; onSave: (v: VisitInput) => void; onCancel: () => void } = $props();

  const init = visit ? fuzzy(visit.start_date, visit.date_precision) : { iso: new Date().toISOString().slice(0, 10), precision: 'day' as Precision };
  let precision = $state<Precision>(visit?.date_precision ?? 'day');
  let start = $state(inputValue(init));
  let end = $state(visit?.end_date ? inputValue(fuzzy(visit.end_date, visit.date_precision)) : '');
  let rating = $state<number | null>(visit?.rating ?? null);
  let notes = $state(visit?.notes ?? '');
  let companions = $state((visit?.companions ?? []).join(', '));
  let error = $state('');

  function reshape(v: string, p: Precision): string {
    if (!v) return '';
    if (p === 'year') return v.slice(0, 4);
    if (p === 'month') return v.slice(0, 7);
    return v.length === 4 ? `${v}-01-01` : v.length === 7 ? `${v}-01` : v;
  }

  function changePrecision(p: Precision): void {
    start = reshape(start, p);
    end = reshape(end, p);
    precision = p;
  }

  function save(e: Event): void {
    e.preventDefault();
    let s = { iso: null as string | null, precision: 'unknown' as Precision };
    let en = { iso: null as string | null };
    if (precision !== 'unknown') {
      s = parseFuzzy(start);
      if (!s.iso) {
        error = t('visit.badDate');
        return;
      }
      if (end) {
        en = parseFuzzy(end);
        if (!en.iso) {
          error = t('visit.badDate');
          return;
        }
        if (en.iso < s.iso) {
          error = t('visit.endBeforeStart');
          return;
        }
      }
    }
    onSave({
      start_date: s.iso,
      end_date: en.iso && en.iso !== s.iso ? en.iso : null,
      date_precision: precision,
      notes: notes.trim() || null,
      rating,
      companions: companions.split(',').map((c) => c.trim()).filter(Boolean),
    });
  }
</script>

<form class="visit-editor" onsubmit={save}>
  <fieldset class="seg" aria-label={t('visit.precision')}>
    {#each ['day', 'month', 'year', 'unknown'] as const as p}
      <button type="button" class:on={precision === p} onclick={() => changePrecision(p)}>{t(`precision.${p}`)}</button>
    {/each}
  </fieldset>
  {#if precision !== 'unknown'}
    <div class="row2">
      <label>
        {t('visit.from')}
        {#if precision === 'day'}<input type="date" bind:value={start} required />
        {:else if precision === 'month'}<input type="month" bind:value={start} required />
        {:else}<input type="number" min="1900" max="2100" bind:value={start} required />{/if}
      </label>
      <label>
        {t('visit.to')}
        {#if precision === 'day'}<input type="date" bind:value={end} />
        {:else if precision === 'month'}<input type="month" bind:value={end} />
        {:else}<input type="number" min="1900" max="2100" bind:value={end} />{/if}
      </label>
    </div>
  {/if}
  <div class="rating" role="radiogroup" aria-label={t('visit.rating')}>
    {#each [1, 2, 3, 4, 5] as n}
      <button type="button" role="radio" aria-checked={rating === n} class:on={(rating ?? 0) >= n} onclick={() => (rating = rating === n ? null : n)} aria-label={t('visit.stars', { n })}>{(rating ?? 0) >= n ? '★' : '☆'}</button>
    {/each}
  </div>
  <label>{t('visit.companions')}<input type="text" bind:value={companions} placeholder={t('visit.companionsHint')} /></label>
  <label>{t('visit.notes')}<textarea rows="3" bind:value={notes}></textarea></label>
  {#if error}<p class="error" role="alert">{error}</p>{/if}
  <div class="actions">
    <button type="submit" class="primary">{t('common.save')}</button>
    <button type="button" onclick={onCancel}>{t('common.cancel')}</button>
  </div>
</form>
