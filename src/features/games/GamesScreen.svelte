<script lang="ts">
  import { areasFor, GAMES, streak, type Area, type GameId, type Level } from '../../core/games';
  import { photos, photoUrl, type GamePhoto } from '../../data/gamesRepo';
  import { store } from '../../data/store.svelte';
  import { t } from '../../i18n';
  import type { ThemeDef } from '../../themes';
  import Icon from '../../ui/Icon.svelte';
  import Play from './Play.svelte';

  let { theme }: { theme: ThemeDef } = $props();
  const ICON: Record<GameId, string> = { photo: 'camera', pin: 'pin', find: 'target', mystery: 'help', flags: 'flag', capitals: 'star', shapes: 'shape', nameall: 'text' };
  const today = new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10);

  let pack = $state.raw<GamePhoto[] | null>(null);
  void photos().then((p) => (pack = p));
  let area = $state<Area>('world');
  let level = $state<Level>('easy');
  let timer = $state(0);
  let globe = $state(store.settings.globe);
  let opts = $state(false); // on a phone the options fold away, so that the games come first
  let run = $state<{ game: GameId; area: Area; level: Level; seed: string; daily: string | null; timer: number; globe: boolean } | null>(null);

  const games = $derived(GAMES.filter((g) => g !== 'photo' || (pack?.length ?? 0) >= 10));
  const dailyGame = $derived<GameId>((pack?.length ?? 0) >= 10 ? 'photo' : 'pin');
  const dailyDone = $derived(store.gameResults.find((r) => r.daily === today));
  const days = $derived(streak(store.gameResults.flatMap((r) => (r.daily ? [r.daily] : [])), today));
  const cover = $derived(pack?.length ? pack[Number(today.replaceAll('-', '')) % pack.length] : null);
  const best = $derived.by(() => {
    const m = new Map<string, number>();
    for (const r of store.gameResults) m.set(`${r.game}|${r.area}`, Math.max(m.get(`${r.game}|${r.area}`) ?? 0, r.score / r.max));
    return m;
  });
  const areaName = (a: Area) => t(`games.area.${a}`);
  const photosIn = (a: Area) => (pack ?? []).filter((p) => a === 'world' || (a === 'IN' ? p.iso2 === 'IN' : store.countryByIso.get(p.iso2)?.continent === a)).length;
  const can = (g: GameId) => areasFor(g).includes(area) && (g !== 'photo' || photosIn(area) >= 5);

  function start(game: GameId, daily = false): void {
    run = daily
      ? { game, area: 'world', level: 'easy', seed: today, daily: today, timer: 0, globe }
      : { game, area, level, seed: crypto.randomUUID(), daily: null, timer, globe };
  }
  $effect(() => {
    store.playing = !!run;
    return () => void (store.playing = false);
  });
</script>

<section class="games" aria-label={t('nav.games')} data-testid="games">
  {#if run}
    {#key run.seed}<Play {...run} {theme} onAgain={() => run && start(run.game)} onExit={() => (run = null)} />{/key}
  {:else}
    <div class="scroll">
      <header class="hero" class:photo={!!cover}>
        {#if cover}<img src={photoUrl(cover, 1920)} srcset="{photoUrl(cover, 1920)} 1920w, {photoUrl(cover, 3840)} 3840w" sizes="100vw" alt="" />{/if}
        <div class="hero-in">
          <p class="kicker">{new Date(`${today}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
          <h1>{t('games.daily')}</h1>
          <p>{t(dailyGame === 'photo' ? 'games.dailyPhoto' : 'games.dailyPin')}</p>
          <div class="hero-row">
            <button class="primary start" onclick={() => start(dailyGame, true)} data-testid="play-daily"><Icon name="play" /> {dailyDone ? t('games.replay') : t('games.playDaily')}</button>
            {#if dailyDone}<span class="pill">{t('games.today', { score: dailyDone.score.toLocaleString(), max: dailyDone.max.toLocaleString() })}</span>{/if}
            {#if days > 0}<span class="pill"><Icon name="trophy" size={15} /> {t(days === 1 ? 'games.streak.one' : 'games.streak.other', { n: days })}</span>{/if}
          </div>
        </div>
      </header>

      <div class="inner">
        <button class="setup-toggle" aria-expanded={opts} onclick={() => (opts = !opts)} data-testid="game-options"><span><b>{t('games.options')}</b> {[areaName(area), t(`games.level.${level}`), timer ? t('games.seconds', { n: timer }) : t('games.noTimer'), t(globe ? 'toolbar.globe' : 'games.flat')].join(' · ')}</span><Icon name={opts ? 'close' : 'settings'} size={18} /></button>
        <div class="setup" class:open={opts}>
          <div><span class="cap" id="g-area">{t('games.where')}</span>
            <div class="seg" role="group" aria-labelledby="g-area">{#each areasFor('pin') as a}<button class:on={area === a} aria-pressed={area === a} onclick={() => (area = a)}>{areaName(a)}</button>{/each}</div></div>
          <div><span class="cap" id="g-level">{t('games.level')}</span>
            <div class="seg" role="group" aria-labelledby="g-level">{#each ['easy', 'medium', 'hard'] as const as l}<button class:on={level === l} aria-pressed={level === l} onclick={() => (level = l)}>{t(`games.level.${l}`)}</button>{/each}</div></div>
          <div><span class="cap" id="g-timer">{t('games.timer')}</span>
            <div class="seg" role="group" aria-labelledby="g-timer">{#each [0, 60, 30, 15] as s}<button class:on={timer === s} aria-pressed={timer === s} onclick={() => (timer = s)}>{s ? t('games.seconds', { n: s }) : t('games.noTimer')}</button>{/each}</div></div>
          <div><span class="cap" id="g-map">{t('games.map')}</span>
            <div class="seg" role="group" aria-labelledby="g-map"><button class:on={!globe} aria-pressed={!globe} onclick={() => (globe = false)}><Icon name="map" size={15} /> {t('games.flat')}</button><button class:on={globe} aria-pressed={globe} onclick={() => (globe = true)}><Icon name="globe" size={15} /> {t('toolbar.globe')}</button></div></div>
        </div>

        <ul class="cards">
          {#each games as g (g)}
            {@const b = best.get(`${g}|${area}`)}
            <li>
              <button class="game" onclick={() => start(g)} disabled={!can(g)} data-testid="play-{g}">
                <span class="badge g-{g}"><Icon name={ICON[g]} size={26} /></span>
                <strong>{t(`games.${g}.title`)}</strong>
                <span class="what">{can(g) ? t(`games.${g}.about`) : t('games.notHere', { area: areaName(area) })}</span>
                <span class="best" class:none={b === undefined}>{b !== undefined ? t('games.best', { n: Math.round(b * 100) }) : t('games.notPlayed')}</span>
              </button>
            </li>
          {/each}
        </ul>

        {#if store.gameResults.length}
          <h2>{t('games.recent')}</h2>
          <table>
            <tbody>
              {#each store.gameResults.slice(0, 8) as r (r.id)}
                <tr><td><strong>{t(`games.${r.game}.title`)}</strong>{#if r.daily} · {t('games.daily')}{/if}</td><td>{areaName(r.area)}</td><td class="num">{r.score.toLocaleString()} / {r.max.toLocaleString()}</td><td class="muted">{new Date(r.played_at).toLocaleDateString()}</td></tr>
              {/each}
            </tbody>
          </table>
        {/if}
      </div>
    </div>
  {/if}
</section>

<style>
  .games { grid-column: 2 / 5; grid-row: 1; position: relative; z-index: 4; background: var(--bg); min-width: 0; min-height: 0; overflow: hidden; container: games / inline-size; }
  .scroll { height: 100%; overflow-y: auto; }
  .hero { position: relative; display: flex; align-items: flex-end; min-height: clamp(210px, 38vh, 620px); background: linear-gradient(120deg, #0e4c66, #1f7f7a 60%, #d9a441); color: #fff; }
  .hero img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  .hero.photo::after { content: ''; position: absolute; inset: 0; background: linear-gradient(0deg, rgba(6, 14, 20, 0.86), rgba(6, 14, 20, 0.5) 45%, rgba(6, 14, 20, 0.12)); }
  .hero-in { position: relative; z-index: 1; padding: 28px clamp(18px, 4cqi, 72px); width: 100%; max-width: 1700px; margin: 0 auto; }
  .hero h1 { font-size: calc(clamp(1.9rem, 3.8cqi, 3.8rem) * var(--head-size)); line-height: 1.1; margin: 2px 0 6px; }
  .hero p { margin: 0; max-width: 60ch; font-size: 1.05rem; }
  .kicker { opacity: 0.9; }
  .hero-row { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; margin-top: 14px; }
  .start { font-size: 1.05rem; padding: 10px 18px; }
  .pill { display: inline-flex; gap: 6px; align-items: center; background: rgba(6, 14, 20, 0.62); border: 1px solid rgba(255, 255, 255, 0.35); border-radius: 999px; padding: 5px 13px; }
  .inner { max-width: 1700px; margin: 0 auto; padding: 22px clamp(18px, 4cqi, 72px) 48px; }
  .setup { display: flex; flex-wrap: wrap; gap: 14px 26px; }
  .cap { display: block; color: var(--muted); font-size: 0.86rem; margin-bottom: 5px; }
  .cards { list-style: none; margin: 22px 0 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 17rem), 1fr)); gap: 14px; }
  .game { width: 100%; height: 100%; display: grid; grid-template-columns: auto 1fr; gap: 2px 14px; align-content: start; text-align: left; padding: 16px; border-radius: 14px; background: var(--panel); transition: transform 0.15s ease-out, box-shadow 0.15s ease-out; }
  .game strong { font-size: 1.12rem; }
  .game .what { grid-column: 2; color: var(--muted); }
  .game .best { grid-column: 2; margin-top: 8px; font-size: 0.86rem; font-weight: 600; }
  .game .none { color: var(--muted); font-weight: 400; }
  .setup-toggle { display: none; }
  @container games (max-width: 40rem) {
    .setup-toggle { display: flex; width: 100%; justify-content: space-between; text-align: left; padding: 11px 14px; border-radius: 12px; }
    .setup-toggle span { min-width: 0; }
    .setup-toggle b { display: block; }
    .setup { display: none; margin-top: 12px; }
    .setup.open { display: flex; }
    .cards { margin-top: 14px; gap: 10px; }
    .game { padding: 12px 14px; }
    .hero { min-height: 210px; }
  }
  .badge { grid-row: 1 / span 3; width: 52px; height: 52px; border-radius: 14px; display: grid; place-items: center; color: #fff; }
  .g-photo { background: #12657f; } .g-pin { background: #b03f4d; } .g-find { background: #1c7a4d; } .g-mystery { background: #5f55c4; }
  .g-flags { background: #a85a12; } .g-capitals { background: #8a6a00; } .g-shapes { background: #2b6fb8; } .g-nameall { background: #4c5a68; }
  @media (hover: hover) and (prefers-reduced-motion: no-preference) { .game:hover:not(:disabled) { transform: translateY(-2px); box-shadow: 0 8px 22px rgba(0, 0, 0, 0.14); } }
  .inner h2 { margin-top: 30px; }
  table { border-collapse: collapse; width: 100%; max-width: 60rem; }
  td { padding: 8px 14px 8px 0; border-bottom: 1px solid var(--border); }
  .num { text-align: right; font-variant-numeric: tabular-nums; }
</style>
