<script lang="ts">
  import { formatFuzzy, fuzzy } from '../core/dates';
  import * as hist from '../data/historyImport';
  import * as plan from '../data/planRepo';
  import { store } from '../data/store.svelte';
  import { t } from '../i18n';
  import Icon from '../ui/Icon.svelte';

  let { placeId }: { placeId: string } = $props();
  const photos = $derived(store.photosByPlace.get(placeId) ?? []);
  let limit = $state(24);
  let thumbs = $state.raw(new Map<string, string>());
  let open = $state<string | null>(null);
  let busy = $state(false);
  let input: HTMLInputElement;
  const current = $derived(photos.find((p) => p.id === open));

  $effect(() => {
    const need = photos.slice(0, limit).map((p) => p.id).filter((id) => !thumbs.has(id));
    if (need.length) void plan.thumbs(need).then((m) => (thumbs = new Map([...thumbs, ...m])));
  });

  async function add(): Promise<void> {
    const files = [...(input.files ?? [])];
    if (!files.length) return;
    busy = true;
    const r = await hist.addPhotosTo(placeId, store.visitsByPlace.get(placeId) ?? [], files);
    busy = false;
    input.value = '';
    store.toast(t('photos.added', { n: r.attached, d: r.duplicates, f: r.failed }));
  }
  function move(d: number): void {
    const i = photos.findIndex((p) => p.id === open);
    const next = photos[i + d];
    if (next) {
      open = next.id;
      if (i + d >= limit) limit += 24;
    }
  }
  async function remove(): Promise<void> {
    if (!open) return;
    await plan.removePhoto(open);
    open = null;
    store.toast(t('photos.removed'), { undo: true });
  }
</script>

<h3>{t('photos.heading', { n: photos.length })}</h3>
{#if current && thumbs.has(current.id)}
  <figure class="photo-view">
    <img src={thumbs.get(current.id)} alt={current.caption || current.file_name} />
    <figcaption>
      <input value={current.caption ?? ''} placeholder={t('photos.caption')} aria-label={t('photos.caption')} onchange={(e) => plan.setCaption(current.id, e.currentTarget.value.trim() || null)} />
      <span class="muted tiny">{current.file_name}{current.taken_at ? ` · ${formatFuzzy(fuzzy(current.taken_at, 'day'))}` : ''}</span>
      <span class="row-actions">
        <button class="icon-btn" onclick={() => move(-1)} disabled={photos[0].id === open} aria-label={t('photos.prev')}><Icon name="prev" size={15} /></button>
        <button class="icon-btn" onclick={() => move(1)} disabled={photos[photos.length - 1].id === open} aria-label={t('photos.next')}><Icon name="next" size={15} /></button>
        <button class="icon-btn" onclick={remove} aria-label={t('photos.remove')}><Icon name="trash" size={15} /></button>
        <button class="icon-btn" onclick={() => (open = null)} aria-label={t('photos.close')}><Icon name="close" size={15} /></button>
      </span>
    </figcaption>
  </figure>
{/if}
{#if photos.length}
  <div class="photo-grid" data-testid="photo-grid">
    {#each photos.slice(0, limit) as p (p.id)}
      <button onclick={() => (open = p.id)} aria-label={p.caption || p.file_name} class:on={open === p.id}>{#if thumbs.has(p.id)}<img src={thumbs.get(p.id)} alt="" loading="lazy" />{/if}</button>
    {/each}
  </div>
  {#if photos.length > limit}<button class="link" onclick={() => (limit += 48)}>{t('timeline.more')}</button>{/if}
{/if}
<input bind:this={input} id="place-photos" class="sr-only" type="file" multiple accept="image/*" onchange={add} data-testid="place-photos" />
<label for="place-photos" class="button small-btn" aria-disabled={busy}><Icon name="plus" size={14} /> {t('photos.add')}</label>
