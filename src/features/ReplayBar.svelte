<script lang="ts">
  import { onMount } from 'svelte';
  import { formatDistance } from '../core/format';
  import { frameAt, stepTimes, yearStart, type Timeline } from '../core/replay';
  import { store } from '../data/store.svelte';
  import { t } from '../i18n';
  import Icon from '../ui/Icon.svelte';

  let { timeline }: { timeline: Timeline } = $props();
  const reduced = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const frame = $derived(frameAt(timeline, store.replay.t));
  const steps = $derived(stepTimes(timeline));
  const years = $derived.by(() => {
    if (!timeline.events.length) return [];
    const a = new Date(timeline.events[0].t).getUTCFullYear();
    const b = new Date(timeline.events[timeline.events.length - 1].t).getUTCFullYear();
    return Array.from({ length: b - a + 1 }, (_, i) => a + i);
  });
  const unit = $derived(store.settings.units === 'imperial' ? ('mi' as const) : ('km' as const));
  const DAY = 86_400_000;
  let raf = 0;
  let last = 0;
  let stepTimer: ReturnType<typeof setInterval> | undefined;

  onMount(() => {
    if (store.replay.t < timeline.start || store.replay.t > timeline.end) store.replay.t = timeline.start;
    return () => {
      stop();
      store.replay.autoplay = false;
      store.stopRecording?.();
    };
  });
  // The studio starts playback once the recorder is running.
  $effect(() => {
    if (!store.replay.autoplay) return;
    store.replay.autoplay = false;
    store.replay.t = timeline.start;
    // Aim for a clip of about 30 seconds whatever the span.
    store.replay.speed = Math.max(30, (timeline.end - timeline.start) / DAY / 30);
    play();
  });

  function tick(now: number): void {
    const dt = last ? Math.min(store.recording ? 2000 : 100, now - last) : 16;
    last = now;
    const next = store.replay.t + (dt / 1000) * store.replay.speed * DAY;
    if (next >= timeline.end) {
      store.replay.t = timeline.end;
      stop();
      if (store.recording) setTimeout(() => store.stopRecording?.(), 1500);
      return;
    }
    store.replay.t = next;
    raf = requestAnimationFrame(tick);
  }

  function play(): void {
    if (store.replay.t >= timeline.end) store.replay.t = timeline.start;
    store.replay.playing = true;
    if (reduced) {
      stepTimer = setInterval(() => (stepForward() ? undefined : stop()), 900);
      return;
    }
    last = 0;
    raf = requestAnimationFrame(tick);
  }

  function stop(): void {
    store.replay.playing = false;
    cancelAnimationFrame(raf);
    if (stepTimer) clearInterval(stepTimer);
  }

  function stepForward(): boolean {
    const nxt = steps.find((s) => s > store.replay.t);
    if (nxt === undefined) return false;
    store.replay.t = nxt;
    return true;
  }

  function stepBack(): void {
    const prev = [...steps].reverse().find((s) => s < store.replay.t);
    store.replay.t = prev ?? timeline.start;
  }

  function close(): void {
    stop();
    store.replay.active = false;
  }

  function label(ms: number): string {
    return new Date(ms).toLocaleDateString(undefined, { year: 'numeric', month: 'short', timeZone: 'UTC' });
  }
</script>

<div class="replay" role="region" aria-label={t('replay.title')} data-testid="replay-bar">
  <div class="replay-controls">
    <button class="icon-btn" onclick={stepBack} aria-label={t('replay.back')}><Icon name="prev" /></button>
    {#if store.replay.playing}
      <button class="primary round" onclick={stop} aria-label={t('replay.pause')}><Icon name="pause" /></button>
    {:else}
      <button class="primary round" onclick={play} aria-label={t('replay.play')} data-testid="replay-play"><Icon name="play" /></button>
    {/if}
    <button class="icon-btn" onclick={stepForward} aria-label={t('replay.forward')}><Icon name="next" /></button>
    {#if store.recording}<span class="rec" role="status">{t('video.recording')}</span>{/if}
    <span class="date">{label(store.replay.t)}</span>
    <input class="scrub" type="range" min={timeline.start} max={timeline.end} step={DAY} value={store.replay.t} oninput={(e) => { stop(); store.replay.t = Number(e.currentTarget.value); }} aria-label={t('replay.scrub')} />
    <select value={store.replay.speed} onchange={(e) => (store.replay.speed = Number(e.currentTarget.value))} aria-label={t('replay.speed')}>
      <option value={30}>{t('replay.speed1m')}</option><option value={90}>{t('replay.speed3m')}</option><option value={365}>{t('replay.speed1y')}</option><option value={1460}>{t('replay.speed4y')}</option>
    </select>
    <select value="" onchange={(e) => { stop(); store.replay.t = yearStart(Number(e.currentTarget.value)); e.currentTarget.value = ''; }} aria-label={t('replay.jump')}>
      <option value="">{t('replay.jump')}</option>
      {#each years as y}<option value={y}>{y}</option>{/each}
    </select>
    <button class="icon-btn" onclick={close} aria-label={t('common.close')}><Icon name="close" /></button>
  </div>
  <div class="replay-counters" aria-live="off">
    <span><b>{frame.counters.countries}</b> {t('stats.countries')}</span>
    <span><b>{frame.counters.regions}</b> {t('stats.regions')}</span>
    <span><b>{frame.counters.visits}</b> {t('stats.visits')}</span>
    <span><b>{formatDistance(frame.counters.km, unit)}</b></span>
    {#if timeline.undated.length}<span class="muted">{t('replay.undated', { n: timeline.undated.length })}</span>{/if}
  </div>
</div>
