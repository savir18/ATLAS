<script lang="ts">
  const PATHS: Record<string, string> = {
    map: 'M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2Zm0 0v14m6-12v14',
    list: 'M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01',
    stats: 'M4 20V10m6 10V4m6 16v-7m6 7H2',
    globe: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm-9 9h18M12 3c2.5 2.5 3.8 5.5 3.8 9s-1.3 6.5-3.8 9c-2.5-2.5-3.8-5.5-3.8-9S9.5 5.5 12 3Z',
    settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm7.4-3a7.4 7.4 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7.6 7.6 0 0 0-2-1.2L14.5 3h-5l-.4 2.6a7.6 7.6 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6a7.4 7.4 0 0 0 0 2.4l-2 1.6 2 3.4 2.4-1a7.6 7.6 0 0 0 2 1.2l.4 2.6h5l.4-2.6a7.6 7.6 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2Z',
    info: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 8v5m0-8.5h.01',
    trash: 'M4 7h16M9 7V4h6v3m-8 0 1 13h8l1-13',
    search: 'm21 21-4.3-4.3M10.5 18a7.5 7.5 0 1 1 0-15 7.5 7.5 0 0 1 0 15Z',
    close: 'M6 6l12 12M18 6 6 18',
    pin: 'M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21Zm0-9a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z',
    star: 'm12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9L12 3Z',
    heart: 'M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7.4 4.3 4.3 0 0 1 19.5 10C19.5 15.4 12 20 12 20Z',
    plus: 'M12 5v14M5 12h14',
    edit: 'M4 20h4L19 9l-4-4L4 16v4Zm10-14 4 4',
    move: 'M12 3v18M3 12h18M12 3l-3 3m3-3 3 3m-3 15-3-3m3 3 3-3M3 12l3-3m-3 3 3 3m15-3-3-3m3 3-3 3',
    layers: 'm12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5',
    undo: 'M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3',
    home: 'M3 11 12 4l9 7v9h-6v-6H9v6H3v-9Z',
    check: 'M5 12.5 10 17 19 7',
    chevron: 'm9 6 6 6-6 6',
    flag: 'M5 21V4m0 0h11l-2 4 2 4H5',
    route: 'M6 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4Zm12-10a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM6 15V9a4 4 0 0 1 4-4h2m6 8v2a4 4 0 0 1-4 4h-2',
    up: 'm6 15 6-6 6 6',
    play: 'M7 5v14l12-7L7 5Z',
    frame: 'M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4',
    mountain: 'm3 20 6-11 4 6 2-3 6 8H3Z',
    download: 'M12 4v11m0 0-4-4m4 4 4-4M5 20h14',
    trophy: 'M8 4h8v5a4 4 0 0 1-8 0V4Zm-4 1h4v3a3 3 0 0 1-3-3Zm16 0h-4v3a3 3 0 0 0 3-3ZM12 13v4m-4 3h8',
    pause: 'M8 5v14M16 5v14',
    prev: 'M18 6 9 12l9 6V6ZM6 6v12',
    next: 'M6 6l9 6-9 6V6Zm12 0v12',
    clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 4v5l3 3',
    down: 'm6 9 6 6 6-6',
    bulb: 'M9 18h6m-5 3h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3Z',
    image: 'M4 5h16v14H4V5Zm0 11 5-5 4 4 2-2 5 5M15.5 9.5h.01',
    game: 'M7.5 8h9a5 5 0 0 1 4.9 6l-.6 2.8a2.6 2.6 0 0 1-4.6 1L14.7 16H9.3l-1.5 1.8a2.6 2.6 0 0 1-4.6-1L2.6 14a5 5 0 0 1 4.9-6Zm.5 2.5v3m-1.500-1.500h3M16 11h.01M18 13h.01',
    target: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 4a5 5 0 1 0 0 10 5 5 0 0 0 0-10Zm0 4.500a.5.5 0 1 0 0 1 .5.5 0 0 0 0-1Z',
    help: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm-2.500 6.500a2.500 2.500 0 1 1 3.700 2.200c-.8.4-1.200.9-1.200 1.800m0 3h.01',
    camera: 'M4 8h3l2-3h6l2 3h3v11H4V8Zm8 2.500a3.500 3.500 0 1 0 0 7 3.500 3.500 0 0 0 0-7Z',
    shape: 'M5 9 9 4l6 1 4 5-2 5 1 4-6 1-3-3-4-1 1-4-1-3Z',
    text: 'M4 7V5h16v2M12 5v14m-3 0h6',
    dice: 'M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Zm3.500 4.500h.01M15.500 8.500h.01M12 12h.01M8.500 15.500h.01M15.500 15.500h.01',
    copy: 'M9 9h11v11H9V9Zm-4 6H4V4h11v1',
    plane: 'M10 14 3 12l1-2 7 1 4-6h2l-2 7 5 2v2l-6-1-3 5H9l1-6Z',
  };
  let { name, size = 18, title = '' }: { name: string; size?: number; title?: string } = $props();
</script>

<svg style:width="{size / 14}rem" style:height="{size / 14}rem" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden={title ? undefined : 'true'} role={title ? 'img' : undefined}>
  {#if title}<title>{title}</title>{/if}
  <path d={PATHS[name] ?? ''} />
</svg>
