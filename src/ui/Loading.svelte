<script lang="ts">
  import { onMount } from 'svelte';
  import { t } from '../i18n';
  let share = $state<number | null>(null);
  onMount(() => {
    const on = (e: Event) => (share = (e as CustomEvent<number>).detail);
    addEventListener('atlas-load', on);
    return () => removeEventListener('atlas-load', on);
  });
</script>

<div class="loading" role="status" data-testid="loading">
  <strong>{t('loading.title')}</strong>
  <div class="bar" class:busy={share === null}><span style="width:{share === null ? 30 : Math.round(share * 100)}%"></span></div>
  {#if share !== null}<p class="muted small">{share < 1 ? t('loading.data', { n: Math.round(share * 100) }) : t('loading.opening')}</p>{/if}
</div>

<style>
  .loading { position: absolute; inset: 0; z-index: 5; display: grid; align-content: center; justify-items: center; gap: 10px; background: var(--bg); animation: appear 0.2s 0.25s both; }
  .bar { width: 220px; }
  .busy span { animation: slide 1.2s ease-in-out infinite alternate; }
  @keyframes slide { to { transform: translateX(233%); } }
  @keyframes appear { from { opacity: 0; } }
  @media (prefers-reduced-motion: reduce) { .busy span { animation: none; } }
</style>
