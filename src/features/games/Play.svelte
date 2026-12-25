<script lang="ts">
  import { distanceScore, findScore, FIND_TRIES, grade, matchName, maxScore, mysteryScore, nameIndex, QUIZ_MAX, ROUND_MAX, shareText, type Area, type Clue, type GameId, type Level } from '../../core/games';
  import { formatDistance } from '../../core/format';
  import { haversineKm } from '../../core/geo/distance';
  import { assetBase } from '../../data/bridge';
  import { buildRounds, saveResult, type AreaRound, type ChoiceRound, type NamesRound, type PointRound, type Round } from '../../data/gamesRepo';
  import { globeZoom } from '../../map/style';
  import { store } from '../../data/store.svelte';
  import { t } from '../../i18n';
  import type { GameMap, Mark, Pick } from '../../map/gameMap';
  import type { ThemeDef } from '../../themes';
  import Icon from '../../ui/Icon.svelte';
  import PhotoView from './PhotoView.svelte';

  let { game, area, level, seed, daily, timer, globe, theme, onAgain, onExit }: {
    game: GameId; area: Area; level: Level; seed: string; daily: string | null; timer: number; globe: boolean; theme: ThemeDef; onAgain: () => void; onExit: () => void;
  } = $props();

  const still = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const usesMap = $derived(game !== 'flags' && game !== 'capitals' && game !== 'shapes');
  let rounds = $state.raw<Round[] | null>(null);
  let failed = $state('');
  let i = $state(0);
  let phase = $state<'guess' | 'reveal' | 'done'>('guess');
  let scores = $state<number[]>([]);
  let km = $state<(number | null)[]>([]);
  let guess = $state<Pick | null>(null);
  let wrong = $state<string[]>([]);
  let cluesShown = $state(1);
  let chosen = $state<string | null>(null);
  let bigMap = $state(false);
  let found = $state<string[]>([]);
  let typed = $state('');
  let last = $state('');
  const began = Date.now();
  let roundBegan = $state(Date.now());
  let now = $state(Date.now());
  let finishedAt = $state(0);

  const round = $derived(rounds?.[i]);
  const point = $derived(round?.kind === 'point' ? (round as PointRound) : null);
  const target = $derived(round?.kind === 'area' ? (round as AreaRound) : null);
  const choice = $derived(round?.kind === 'choice' ? (round as ChoiceRound) : null);
  const names = $derived(round?.kind === 'names' ? (round as NamesRound) : null);
  const total = $derived(scores.reduce((a, b) => a + b, 0));
  const max = $derived(rounds ? maxScore(game, rounds.length, names?.items.length ?? 0) : 1);
  const each = $derived(game === 'nameall' ? max : ['photo', 'pin', 'find', 'mystery'].includes(game) ? ROUND_MAX : QUIZ_MAX);
  const limit = $derived(game === 'nameall' ? Math.max(120, Math.round((names?.items.length ?? 0) * 4.6)) : timer);
  const left = $derived(limit ? Math.max(0, Math.ceil(limit - ((phase === 'guess' ? now : finishedAt) - roundBegan) / 1000)) : 0);
  const clock = (s: number) => (s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : String(s));

  buildRounds(game, area, level, seed, store.ref).then(
    (r) => {
      rounds = r;
      roundBegan = now = Date.now();
      if (!r.length) failed = t('games.nothing');
    },
    (e) => (failed = String(e)),
  );

  $effect(() => {
    if (!limit || phase !== 'guess' || !rounds) return;
    const h = setInterval(() => {
      now = Date.now();
      if ((now - roundBegan) / 1000 >= limit) timeUp();
    }, 200);
    return () => clearInterval(h);
  });

  // ---------- the map ----------
  const VIEW: Record<Area, { center: [number, number]; zoom: number }> = {
    world: { center: [15, 25], zoom: 1.4 }, Africa: { center: [18, 2], zoom: 2.6 }, Asia: { center: [90, 32], zoom: 2.3 }, Europe: { center: [14, 53], zoom: 3.2 },
    'North America': { center: [-95, 38], zoom: 2.3 }, 'South America': { center: [-60, -22], zoom: 2.5 }, Oceania: { center: [155, -18], zoom: 2.4 }, IN: { center: [82, 22.5], zoom: 3.9 },
  };
  let mapEl = $state<HTMLDivElement>();
  let gm = $state.raw<GameMap | null>(null);
  $effect(() => {
    const el = mapEl;
    const env = store.mapEnv;
    if (!el || !env) return;
    let live = true;
    let made: GameMap | null = null;
    const ro = new ResizeObserver(() => made?.resize());
    void import('../../map/gameMap').then(({ GameMap }) => {
      if (!live) return;
      const wide = el.clientWidth > 1500 ? 0.8 : el.clientWidth < 500 ? -0.7 : 0;
      const v = VIEW[area];
      const zoom = globe && area === 'world' ? globeZoom(el.clientWidth, el.clientHeight, v.center[1]) : area === 'world' ? Math.max(v.zoom + wide, Math.log2(el.clientWidth / 512)) : v.zoom + wide;
      made = new GameMap({
        container: el, textScale: store.screenScale, env, theme, globe, labels: game === 'photo', onPick,
        tiny: area === 'IN' ? [] : store.ref.countries.filter((c) => (c.un_member || c.un_observer) && (c.area_km2 ?? 0) < 6000 && c.lat != null && c.lon != null).map((c) => ({ fid: store.ref.countryFids.get(c.iso2)![0], iso2: c.iso2, lat: c.lat!, lon: c.lon! })),
        view: { center: v.center, zoom },
      });
      gm = made;
      ro.observe(el);
    }).catch((e) => {
      console.warn(e);
      failed = t('games.noMap');
    });
    return () => {
      live = false;
      ro.disconnect();
      made?.destroy();
      gm = null;
    };
  });

  const fids = (lvl: 'country' | 'region', code: string): number[] => (lvl === 'country' ? (store.ref.countryFids.get(code) ?? []) : [store.regionByCode.get(code)?.fid ?? -1]);
  $effect(() => {
    if (!gm) return;
    const m = new Map<number, Mark>();
    const paint = (lvl: 'country' | 'region', code: string, mark: Mark) => fids(lvl, code).forEach((f) => m.set(f, mark));
    if (target) {
      for (const w of wrong) paint(target.level, w, 'wrong');
      if (phase !== 'guess') paint(target.level, target.code, scores[i] ? 'right' : 'missed');
    } else if (names) {
      for (const f of found) paint(names.level, f, 'right');
      if (phase !== 'guess') for (const x of names.items) if (!found.includes(x.code)) paint(names.level, x.code, 'missed');
    }
    gm.mark(area === 'IN' ? 'admin1' : 'admin0', m);
  });
  $effect(() => {
    if (!gm) return;
    if (point) gm.show(guess, phase === 'guess' ? null : { ...point });
    else gm.show(null, null);
  });

  // ---------- playing ----------
  function onPick(p: Pick): void {
    if (phase !== 'guess') return;
    if (point) {
      guess = p;
      return;
    }
    if (!target) return;
    const code = target.level === 'country' ? p.iso2 : p.region;
    // Territories and the sea are not answers; clicking them costs nothing.
    if (!code || wrong.includes(code)) return;
    if (target.level === 'region' && p.iso2 !== 'IN') return;
    if (code === target.code) finish(target.clues ? mysteryScore(cluesShown, wrong.length, true) : findScore(wrong.length, true));
    else {
      wrong = [...wrong, code];
      if (wrong.length >= FIND_TRIES) finish(0);
      else if (target.clues && cluesShown < target.clues.length) cluesShown++;
    }
  }
  function finish(score: number, distance: number | null = null): void {
    finishedAt = now = Date.now();
    scores = [...scores, score];
    km = [...km, distance];
    phase = 'reveal';
    if (point && gm) requestAnimationFrame(() => gm?.fit([...(guess ? [guess] : []), point!], still, card()));
    else if (target && gm) requestAnimationFrame(() => gm?.fit([target!], still, card()));
  }
  /** How much of the map the result card covers. */
  const card = () => { const r = document.querySelector('.play .result')?.getBoundingClientRect(); return r ? mapEl!.getBoundingClientRect().bottom - r.top : 0; };
  function confirm(): void {
    if (!point || !guess || phase !== 'guess') return;
    const d = haversineKm(guess.lat, guess.lon, point.lat, point.lon);
    finish(distanceScore(d, area), d);
  }
  function choose(code: string): void {
    if (!choice || phase !== 'guess') return;
    chosen = code;
    finish(code === choice.answer ? QUIZ_MAX : 0);
  }
  function timeUp(): void {
    if (point && guess) confirm();
    else if (names) finish(found.length);
    else finish(0);
  }
  const index = $derived(names ? nameIndex(names.items) : null);
  function typing(done = false): void {
    if (!names || !index || phase !== 'guess') return;
    const code = matchName(typed, index, new Set(found), done);
    if (!code) return;
    found = [...found, code];
    last = names.items.find((x) => x.code === code)!.name;
    typed = '';
    if (found.length === names.items.length) finish(found.length);
  }
  async function next(): Promise<void> {
    if (!rounds || phase !== 'reveal') return;
    if (i + 1 < rounds.length) {
      i++;
      phase = 'guess';
      guess = null;
      wrong = [];
      cluesShown = 1;
      chosen = null;
      bigMap = false;
      roundBegan = now = Date.now();
      if (usesMap) gm?.home(still);
      return;
    }
    phase = 'done';
    await saveResult({ game, area, level, daily, score: total, max, scores: $state.snapshot(scores), seconds: (Date.now() - began) / 1000 });
  }

  function onKey(e: KeyboardEvent): void {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Escape') {
      e.stopPropagation();
      onExit();
    } else if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement) && !(e.target instanceof HTMLInputElement && phase === 'guess')) {
      e.preventDefault();
      if (phase === 'reveal') void next();
      else confirm();
    } else if (choice && phase === 'guess' && /^[1-4]$/.test(e.key)) {
      const o = choice.options[Number(e.key) - 1];
      if (o) choose(o.code);
    }
  }
  $effect(() => {
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  // Lets the end-to-end tests know the answer; there is no such object in the desktop app.
  const hooks = (window as unknown as { __atlas?: Record<string, unknown> }).__atlas;
  if (hooks) hooks.game = () => ({ round: $state.snapshot(round), map: gm?.raw() });

  // ---------- words ----------
  const unit = $derived(store.settings.units === 'imperial' ? ('mi' as const) : ('km' as const));
  const imperial = $derived(store.settings.units === 'imperial');
  const deg = (c: number) => (imperial ? `${Math.round(c * 1.8 + 32)} °F` : `${Math.round(c)} °C`);
  const short = (n: number) => new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(n);
  function clueText(c: Clue): string {
    if (c.kind === 'climate') return t('games.clue.climate', { warm: deg(c.warm), cold: deg(c.cold), rain: imperial ? `${Math.round(c.rain / 25.4)} in` : `${Math.round(c.rain / 10) * 10} mm` });
    if (c.kind === 'size') return t('games.clue.size', { people: short(c.population), area: imperial ? `${short(c.area * 0.386102)} sq mi` : `${short(c.area)} km²` });
    if (c.kind === 'coast') return [c.landlocked ? t('games.clue.landlocked') : t('games.clue.coast'), c.neighbors ? t(c.neighbors === 1 ? 'games.clue.neighbours.one' : 'games.clue.neighbours.other', { n: c.neighbors }) : t('games.clue.alone'), c.driving ? t(`games.clue.drive.${c.driving}`) : ''].filter(Boolean).join(' ');
    if (c.kind === 'language') return t('games.clue.language', { list: c.languages.join(', ') });
    if (c.kind === 'region') return t('games.clue.region', { region: c.region });
    if (c.kind === 'neighbors') return t('games.clue.next', { list: c.names.join(', ') });
    return t('games.clue.capital', { name: c.name });
  }
  const nameOf = (code: string) => store.countryByIso.get(code)?.name ?? store.regionByCode.get(code)?.name ?? code;
  const title = $derived(daily ? `${t('games.daily')} ${daily}` : t(`games.${game}.title`));
  let copied = $state(false);
  async function share(): Promise<void> {
    await navigator.clipboard.writeText(shareText(`Atlas · ${title}`, scores, max)).then(() => (copied = true), () => store.toast(t('games.noCopy'), { kind: 'error' }));
  }
  const verdict = $derived(t(`games.verdict.${grade(total, max)}`));
</script>

<div class="play" class:photo-game={!!point?.photo && phase === 'guess'} data-testid="play" data-phase={phase} data-round={i}>
  <header class="hud">
    <button class="icon" onclick={onExit} aria-label={t('games.leave')} title={t('games.leave')}><Icon name="close" /></button>
    <strong class="name">{title}</strong>
    {#if rounds && rounds.length > 1}<span class="stat">{t('games.round', { n: Math.min(i + 1, rounds.length), total: rounds.length })}</span>{/if}
    {#if game !== 'nameall'}<span class="stat" data-testid="score">{t('games.points', { n: total.toLocaleString() })}</span>{/if}
    {#if limit && phase !== 'done' && rounds}<span class="stat time" class:low={left <= 10} role="timer"><Icon name="clock" size={15} /> {clock(left)}</span>{/if}
  </header>

  {#if failed}
    <div class="centre"><p class="error">{failed}</p><button onclick={onExit}>{t('games.back')}</button></div>
  {:else if !rounds || !round}
    <div class="centre muted">{t('games.loading')}</div>
  {:else if phase === 'done'}
    <div class="centre done" data-testid="game-over">
      <p class="muted">{title} · {t(`games.area.${area}`)}</p>
      <h1>{verdict}</h1>
      <p class="total"><strong>{total.toLocaleString()}</strong> / {max.toLocaleString()}</p>
      {#if rounds.length > 1}
        <ol class="summary">
          {#each rounds as r, k}
            <li>
              <span class="mark {grade(scores[k], each)}"></span>
              <span class="who">{r.kind === 'point' ? r.name : r.kind === 'area' ? r.name : r.kind === 'choice' ? (r.of ? `${r.of}: ` : '') + (r.options.find((o) => o.code === r.answer)?.label ?? '') : ''}{#if r.kind === 'point' && r.detail}<small>{r.detail}</small>{/if}</span>
              <span class="muted">{km[k] !== null && km[k] !== undefined ? formatDistance(km[k]!, unit) : ''}</span>
              <span class="num">{scores[k].toLocaleString()}</span>
            </li>
          {/each}
        </ol>
      {/if}
      <div class="actions wrap">
        {#if !daily}<button class="primary" onclick={onAgain} data-testid="again"><Icon name="play" size={16} /> {t('games.again')}</button>{/if}
        <button onclick={share}><Icon name="copy" size={16} /> {copied ? t('games.copied') : t('games.share')}</button>
        <button onclick={onExit} data-testid="to-games">{t('games.back')}</button>
      </div>
    </div>
  {:else if choice}
    <div class="centre quiz">
      <h1>{choice.of ? t('games.capitals.ask', { name: choice.of }) : choice.flag ? t('games.flags.ask') : t(area === 'IN' ? 'games.shapes.askState' : 'games.shapes.ask')}</h1>
      {#if choice.flag}<img class="flag" src="{assetBase()}/flags/{choice.flag}.svg" alt={t('games.flags.alt')} data-testid="quiz-flag" />{/if}
      {#if choice.shape}<svg class="shape" viewBox="-6 -6 412 412" role="img" aria-label={t('games.shapes.alt')}><path d={choice.shape} /></svg>{/if}
      <div class="options">
        {#each choice.options as o, k (o.code)}
          <button class:right={phase === 'reveal' && o.code === choice.answer} class:wrong={phase === 'reveal' && chosen === o.code && o.code !== choice.answer} disabled={phase === 'reveal' && o.code !== choice.answer && chosen !== o.code} onclick={() => choose(o.code)} data-testid="option"><kbd>{k + 1}</kbd> {o.label}</button>
        {/each}
      </div>
      <div class="after" aria-live="polite">
        {#if phase === 'reveal'}<span>{scores[i] ? t('games.right') : t('games.itWas', { name: choice.options.find((o) => o.code === choice.answer)!.label })}</span><button class="primary" onclick={next} data-testid="next">{t(i + 1 < rounds.length ? 'games.next' : 'games.finish')}</button>{/if}
      </div>
    </div>
  {:else}
    <div class="stage">
      {#if point?.photo}<PhotoView photo={point.photo} hidden={phase === 'reveal'} />{/if}
      <div class="mapbox" class:corner={!!point?.photo && phase === 'guess'} class:open={bigMap}>
        <div class="gmap map" class:globe bind:this={mapEl} data-testid="game-map" data-ready={!!gm}></div>
        {#if point?.photo && phase === 'guess'}
          <div class="corner-bar">
            <button onclick={() => (bigMap = !bigMap)} aria-pressed={bigMap}><Icon name="frame" size={15} /> {t(bigMap ? 'games.smaller' : 'games.larger')}</button>
            <button class="primary grow" disabled={!guess} onclick={confirm} data-testid="confirm">{guess ? t('games.guess') : t('games.placePin')}</button>
          </div>
        {/if}
      </div>

      {#if phase === 'guess' && !point?.photo}
        <div class="ask" data-testid="ask">
          {#if point}
            <p class="muted">{t('games.pin.ask')}</p>
            <h1>{point.name}</h1>
            {#if level === 'easy' && point.detail}<p>{point.detail}</p>{/if}
            <button class="primary" disabled={!guess} onclick={confirm} data-testid="confirm">{guess ? t('games.guess') : t('games.placePin')}</button>
          {:else if target?.clues}
            <p class="muted">{t('games.mystery.ask')}</p>
            <ol class="clues">{#each target.clues.slice(0, cluesShown) as c}<li>{clueText(c)}</li>{/each}</ol>
            {#if cluesShown < target.clues.length}<button onclick={() => cluesShown++} data-testid="clue"><Icon name="help" size={16} /> {t('games.moreClues')}</button>{/if}
          {:else if target}
            <p class="muted">{t(area === 'IN' ? 'games.find.askState' : 'games.find.ask')}</p>
            <h1>{target.name}</h1>
          {:else if names}
            <label class="type">{t(area === 'IN' ? 'games.nameall.askState' : 'games.nameall.ask')}
              <!-- svelte-ignore a11y_autofocus -->
              <input type="text" bind:value={typed} oninput={() => typing()} onkeydown={(e) => e.key === 'Enter' && typing(true)} autocomplete="off" autocapitalize="off" spellcheck="false" autofocus data-testid="name-input" /></label>
            <p aria-live="polite"><strong data-testid="named">{found.length}</strong> / {names.items.length}{#if last} · {last}{/if}</p>
            <button onclick={() => finish(found.length)} data-testid="give-up">{t('games.giveUp')}</button>
          {/if}
          {#if wrong.length}<p class="miss" aria-live="polite">{t('games.thatIs', { name: nameOf(wrong[wrong.length - 1]) })} {t(FIND_TRIES - wrong.length === 1 ? 'games.tries.one' : 'games.tries.other', { n: FIND_TRIES - wrong.length })}</p>{/if}
        </div>
      {/if}

      {#if phase === 'reveal'}
        <div class="result" aria-live="polite" data-testid="reveal">
          {#if point}
            <div class="grow"><h1>{point.name}</h1><p>{point.detail}</p></div>
            <div class="figure"><strong>{km[i] === null ? '–' : formatDistance(km[i]!, unit)}</strong><span>{t('games.away')}</span></div>
          {:else if target}
            <div class="grow"><h1>{target.name}</h1><p>{scores[i] ? t('games.right') : t('games.shownPurple')}</p></div>
          {:else if names}
            <div class="grow"><h1>{found.length} / {names.items.length}</h1><p>{found.length === names.items.length ? t('games.nameall.all') : t('games.nameall.missed')}</p></div>
          {/if}
          {#if game !== 'nameall'}<div class="figure"><strong>{scores[i].toLocaleString()}</strong><span>{t('games.ofPoints', { n: each.toLocaleString() })}</span></div>{/if}
          <button class="primary" onclick={next} data-testid="next">{t(i + 1 < rounds.length ? 'games.next' : 'games.finish')}</button>
          {#if point?.photo}<p class="credit">{t('games.photoBy', { author: point.photo.author || t('games.unknownAuthor') })} · {point.photo.licence} · {t('games.commons')}</p>{/if}
        </div>
      {/if}
    </div>
  {/if}
</div>

<style>
  .play { position: absolute; inset: 0; display: flex; flex-direction: column; background: var(--bg); }
  .hud { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 16px; padding: 8px 14px; background: var(--panel); border-bottom: 1px solid var(--border); z-index: 3; }
  .hud .icon { padding: 6px; }
  .name { margin-right: auto; font-size: 1.05rem; }
  .stat { font-variant-numeric: tabular-nums; font-weight: 600; display: inline-flex; gap: 5px; align-items: center; }
  .time.low { color: var(--danger); }
  .stage { position: relative; flex: 1; min-height: 0; overflow: hidden; }
  .mapbox { position: absolute; inset: 0; }
  .gmap { position: absolute; inset: 0; }
  .corner { inset: auto 16px 16px auto; width: min(max(26rem, 27cqi), 46cqi); height: min(max(17rem, 32vh), 40vh); border-radius: 14px; overflow: hidden; border: 2px solid var(--panel); box-shadow: 0 10px 34px rgba(0, 0, 0, 0.45); z-index: 2; }
  .corner.open { width: min(70rem, 82cqi); height: min(44rem, 72vh); }
  .corner .gmap { bottom: 2.9rem; }
  /* The full credit line is one tap away, and shown on the large map. */
  .corner:not(.open) :global(.maplibregl-ctrl-attrib-inner), .corner:not(.open) :global(.maplibregl-ctrl-group) { display: none; }
  .corner:not(.open) :global(.maplibregl-ctrl-attrib) { background: transparent; }
  .corner-bar { position: absolute; inset: auto 0 0 0; height: 2.9rem; display: flex; gap: 6px; padding: 5px 6px; background: var(--panel); }
  .corner-bar button { justify-content: center; }
  /* On a phone the question fills the top; there one zooms with two fingers. */
  @container (max-width: 700px) { .gmap :global(.maplibregl-ctrl-group) { display: none; } }
  .grow { flex: 1; min-width: 0; }
  .ask, .result { position: absolute; z-index: 2; background: var(--panel); border: 1px solid var(--border); border-radius: 14px; box-shadow: 0 8px 28px rgba(0, 0, 0, 0.22); }
  .ask { top: 16px; left: 50%; transform: translateX(-50%); padding: 14px 22px; text-align: center; width: max-content; max-width: min(40rem, calc(100% - 32px)); }
  .ask h1 { font-size: calc(clamp(1.5rem, 2.5cqi, 2.5rem) * var(--head-size)); margin: 0; overflow-wrap: anywhere; }
  .ask p { margin: 2px 0 8px; }
  .ask .muted { margin: 0; }
  .clues { text-align: left; margin: 8px 0 12px; padding-left: 1.4em; max-width: 44ch; }
  .clues li { margin: 5px 0; }
  .type { display: block; text-align: left; }
  .type input { display: block; width: min(24rem, 70cqi); font-size: 1.15rem; margin-top: 4px; }
  .miss { color: var(--danger); font-weight: 600; margin: 10px 0 0 !important; }
  .result { left: 16px; right: 16px; bottom: calc(36px * max(1, var(--ui-scale))); margin: 0 auto; max-width: 62rem; display: flex; flex-wrap: wrap; align-items: center; gap: 10px 26px; padding: 14px 20px; }
  .result h1 { font-size: calc(1.6rem * var(--head-size)); margin: 0; }
  .result p { margin: 0; color: var(--muted); }
  .credit { font-size: 0.82rem; flex-basis: 100%; margin-top: -4px !important; }
  .figure { display: grid; text-align: right; }
  .figure strong { font-size: 1.45rem; font-variant-numeric: tabular-nums; }
  .figure span { color: var(--muted); font-size: 0.86rem; }
  .centre { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; align-items: center; justify-content: safe center; gap: 12px; padding: 20px; text-align: center; }
  .quiz h1, .done h1 { font-size: calc(clamp(1.6rem, 2.7cqi, 2.8rem) * var(--head-size)); margin: 0; text-wrap: balance; }
  .flag { max-height: 38vh; max-width: min(46rem, 88%); min-height: 120px; border: 1px solid var(--border); border-radius: 6px; box-shadow: 0 6px 24px rgba(0, 0, 0, 0.18); }
  .shape { height: min(44vh, 40rem); max-width: 92%; }
  .shape path { fill: var(--accent); fill-rule: evenodd; }
  .options { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; width: min(48rem, 100%); }
  .options button { justify-content: flex-start; gap: 10px; padding: 13px 16px; font-size: 1.08rem; text-align: left; border-radius: 12px; }
  .options .right { background: #17784a; border-color: #17784a; color: #fff; opacity: 1; }
  .options .wrong { background: #b03345; border-color: #b03345; color: #fff; opacity: 1; }
  .options .right kbd, .options .wrong kbd { background: transparent; color: inherit; border-color: currentColor; }
  .after { min-height: 46px; display: flex; flex-wrap: wrap; gap: 14px; align-items: center; justify-content: center; font-weight: 600; }
  .total { font-size: 1.2rem; margin: 0; }
  .total strong { font-size: 2.1rem; }
  .summary { list-style: none; padding: 0; margin: 4px 0; width: min(44rem, 100%); text-align: left; }
  .summary li { display: grid; grid-template-columns: 14px 1fr auto 5rem; gap: 12px; align-items: center; padding: 8px 4px; border-bottom: 1px solid var(--border); }
  .summary small { display: block; color: var(--muted); font-size: 0.86rem; }
  .num { text-align: right; font-variant-numeric: tabular-nums; font-weight: 600; }
  .mark { width: 12px; height: 12px; border-radius: 4px; }
  .great { background: #1f9d61; } .good { background: #cfa400; } .fair { background: #d9742b; } .mark.miss { background: #69727d; }
  @container games (max-width: 40rem) {
    .options { grid-template-columns: 1fr; }
    .corner { inset: auto 8px 8px 8px; width: auto; height: calc(42% - 8px); }
    .corner.open { width: auto; height: 74%; }
    .result { bottom: calc(42px + 72px * (max(1, var(--ui-scale)) - 1)); left: 8px; right: 8px; }
    .result .primary { width: 100%; justify-content: center; }
  }
</style>
