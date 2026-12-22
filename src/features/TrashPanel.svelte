<script lang="ts">
  import * as repo from '../data/repo';
  import { store } from '../data/store.svelte';
  import { t } from '../i18n';
  const trashed = $derived(store.places.filter((p) => p.deleted_at).sort((a, b) => (b.deleted_at ?? '').localeCompare(a.deleted_at ?? '')));
  let confirm = $state(false);
</script>

<header class="panel-head"><h1>{t('trash.title')}</h1><p class="muted">{t('trash.help')}</p></header>
{#if !trashed.length}<p class="muted pad">{t('trash.empty')}</p>{/if}
<ul class="list">
  {#each trashed as p (p.id)}
    <li class="row static">
      <span class="grow"><strong>{p.name}</strong><span class="muted small">{store.countryName(p.country_iso2)} · {new Date(p.deleted_at ?? '').toLocaleDateString()}</span></span>
      <button onclick={() => repo.restorePlace(p.id)}>{t('trash.restore')}</button>
    </li>
  {/each}
</ul>
{#if trashed.length}
  <div class="pad">
    {#if confirm}
      <p>{t('trash.confirm')}</p>
      <button class="danger" onclick={async () => { await repo.purgeTrash(); confirm = false; }}>{t('trash.purge')}</button>
      <button onclick={() => (confirm = false)}>{t('common.cancel')}</button>
    {:else}<button class="danger" onclick={() => (confirm = true)}>{t('trash.purge')}</button>{/if}
  </div>
{/if}
