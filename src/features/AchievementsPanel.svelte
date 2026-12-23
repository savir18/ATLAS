<script lang="ts">
  import { DEFINITIONS } from '../core/achievements';
  import { formatFuzzy } from '../core/dates';
  import { store } from '../data/store.svelte';
  import { t } from '../i18n';
  import Icon from '../ui/Icon.svelte';

  const DEFS = DEFINITIONS;
  let show = $state<'all' | 'unlocked' | 'locked'>('all');
  const unlocked = $derived(new Map(store.unlocked.map((u) => [u.achievement_id, u])));
  const list = $derived(DEFS.filter((d) => (show === 'all' ? true : show === 'unlocked' ? unlocked.has(d.id) : !unlocked.has(d.id))));
  const count = $derived(DEFS.filter((d) => unlocked.has(d.id)).length);
</script>

<header class="panel-head">
  <h1>{t('badges.title')}</h1>
  <p class="muted small">{t('badges.summary', { n: count, total: DEFS.length })}</p>
  <div class="seg small">{#each ['all', 'unlocked', 'locked'] as const as k}<button class:on={show === k} onclick={() => (show = k)}>{t(`badges.tab.${k}`)}</button>{/each}</div>
</header>
<ul class="badges" data-testid="badges">
  {#each list as d (d.id)}
    {@const u = unlocked.get(d.id)}
    {@const r = store.achievementResults.get(d.id)}
    <li class="badge tier-{d.tier}" class:locked={!u}>
      <span class="medal"><Icon name={d.icon} size={20} /></span>
      <span class="grow">
        <strong>{d.name}</strong>
        <span class="muted small">{d.description}</span>
        {#if u}
          <span class="small when">{t('badges.unlocked', { date: formatFuzzy({ iso: u.unlocked_at, precision: 'day' }) })}{u.approximate ? ` ${t('badges.approx')}` : ''}</span>
        {:else if r && r.target > 1}
          <span class="mini-bar wide"><span style="width:{(100 * r.progress) / r.target}%"></span></span>
          <span class="muted tiny">{r.progress.toLocaleString()} / {r.target.toLocaleString()}</span>
        {/if}
      </span>
    </li>
  {/each}
</ul>
