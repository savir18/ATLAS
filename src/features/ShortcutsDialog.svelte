<script lang="ts">
  import { store } from '../data/store.svelte';
  import { t } from '../i18n';
  import ShortcutList from './ShortcutList.svelte';
  let btn: HTMLButtonElement;
  $effect(() => btn.focus());
</script>

<div class="overlay" role="presentation" onclick={() => (store.shortcutsOpen = false)}>
  <div class="dialog" role="dialog" aria-modal="true" aria-label={t('about.shortcuts')} tabindex="-1" onclick={(e) => e.stopPropagation()} onkeydown={() => {}} data-testid="shortcuts">
    <h1>{t('about.shortcuts')}</h1>
    <ShortcutList />
    <div class="actions"><button bind:this={btn} class="primary" onclick={() => (store.shortcutsOpen = false)}>{t('common.close')}</button></div>
  </div>
</div>
