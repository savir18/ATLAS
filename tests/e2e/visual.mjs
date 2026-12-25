#!/usr/bin/env node
// Looks at every screen the way a person would: photographs it, then measures what a photo can't prove.
//  - text cut off without an ellipsis or tooltip     - controls off screen, covered or too small
//  - text smaller than 11 px                          - panels that scroll sideways
// Usage: SIZES=1400x880,1100x700 THEMES=light,dark node tests/e2e/visual.mjs   (empty database)
import { mkdirSync } from 'node:fs';
import { fixture, SHOTS, start } from './harness.mjs';

const SIZES = (process.env.SIZES ?? '1400x880,1024x700').split(',').map((s) => s.split('x').map(Number));
const THEMES = (process.env.THEMES ?? 'light,dark').split(',');
const SCALES = (process.env.SCALES ?? '1').split(',').map(Number);
const out = `${SHOTS}/visual`;
mkdirSync(out, { recursive: true });
const { page, ready, step, finish } = await start({ width: SIZES[0][0], height: SIZES[0][1] });
const problems = new Map();

const measure = () => page.evaluate(() => {
  const bad = [];
  const name = (e) => `${e.tagName.toLowerCase()}${e.className && typeof e.className === 'string' ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : ''} "${(e.innerText || e.getAttribute('aria-label') || e.placeholder || '').trim().slice(0, 30).replace(/\n/g, ' ')}"`;
  const W = innerWidth, H = innerHeight;
  const scroller = (e) => { for (let p = e.parentElement; p; p = p.parentElement) { const o = getComputedStyle(p); if (/(auto|scroll)/.test(o.overflowY + o.overflowX)) return p; } return null; };
  for (const e of document.querySelectorAll('.app *, .toasts *, .overlay *')) {
    if (e.closest('.maplibregl-canvas-container, .names, svg, .sr-only, .maplibregl-popup')) continue;
    const r = e.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    const cs = getComputedStyle(e);
    if (cs.visibility === 'hidden' || !e.checkVisibility({ contentVisibilityAuto: true, visibilityProperty: true })) continue;
    const own = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (own) {
      if (parseFloat(cs.fontSize) < 11) bad.push(`tiny text ${cs.fontSize}: ${name(e)}`);
      if (e.scrollWidth > e.clientWidth + 1 && cs.overflowX !== 'visible' && cs.display !== 'inline' && cs.textOverflow !== 'ellipsis' && !['TEXTAREA', 'PRE'].includes(e.tagName)) bad.push(`text cut off: ${name(e)}`);
      const box = e.closest('button, .chip, .kpi, td, .panel, .card, .dialog, .toast');
      if (box && box !== e) { const b = box.getBoundingClientRect(); if (r.right > b.right + 2 || r.left < b.left - 2) bad.push(`text sticks out of ${name(box)}: ${name(e)}`); }
    }
    if (e.tagName === 'SELECT') {
      const c = document.createElement('canvas').getContext('2d'); c.font = cs.font;
      const need = c.measureText(e.selectedOptions[0]?.text ?? '').width + parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight) + 18;
      if (need > r.width + 1) bad.push(`picker cut off by ${Math.round(need - r.width)} px: "${e.selectedOptions[0]?.text}"`);
    }
    if (e.matches('input[placeholder]:not([type=file])') && !e.value) {
      const c = document.createElement('canvas').getContext('2d'); c.font = cs.font;
      const need = c.measureText(e.placeholder).width + parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
      if (need > r.width + 1) bad.push(`placeholder cut off by ${Math.round(need - r.width)} px: "${e.placeholder}"`);
    }
    if (e.matches('button, select, input, a[href], summary')) {
      const s = scroller(e);
      if (e.closest('.map-wrap') && document.querySelector('.panel') && W < 700) continue; // under the panel on a phone
      if (!s && (r.left < -1 || r.top < -1 || r.right > W + 1 || r.bottom > H + 1)) bad.push(`off screen: ${name(e)}`);
      if ((r.width < 20 || r.height < 20) && !e.matches('input[type=checkbox], input[type=range], .link, .info, a')) bad.push(`small target ${Math.round(r.width)}×${Math.round(r.height)}: ${name(e)}`);
      const x = r.left + r.width / 2, y = r.top + r.height / 2;
      const view = s?.getBoundingClientRect();
      if (x > 0 && y > 0 && x < W && y < H && (!view || (y > view.top && y < view.bottom))) {
        const top = document.elementFromPoint(x, y);
        if (top && !e.contains(top) && !top.contains(e) && !top.closest('label')?.contains(e) && !(W < 700 && top.closest('.toasts, .rail')) && !(W < 700 && top.closest('.card, .panel') && !e.closest('.card, .panel')) && !document.querySelector('.overlay, .sheet') && !(document.querySelector('.sight') && !e.closest('.sight'))) bad.push(`covered by ${name(top)}: ${name(e)}`);
      }
    }
  }
  for (const p of document.querySelectorAll('.panel, .card, .rail, .dialog')) if (!(p.matches('.rail') && W < 700) && getComputedStyle(p).visibility !== 'hidden' && p.scrollWidth > p.clientWidth + 1) bad.push(`scrolls sideways by ${p.scrollWidth - p.clientWidth} px: ${name(p).slice(0, 40)}`);
  // Floating map furniture must not overlap.
  const f = [...document.querySelectorAll('.toolbar > *, .legend, .play .ask, .play .result, .sight > *:not(img), .filters, .terrain-panel, .replay, .demo-banner, .notice, .banner, .maplibregl-ctrl')].filter((e) => !document.querySelector('.sight') || e.closest('.sight')).filter((e) => e.offsetParent && e.checkVisibility({ visibilityProperty: true }));
  for (let i = 0; i < f.length; i++) for (let j = i + 1; j < f.length; j++) {
    const a = f[i].getBoundingClientRect(), b = f[j].getBoundingClientRect();
    if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2 && !f[i].contains(f[j]) && !f[j].contains(f[i])) bad.push(`overlap: ${name(f[i])} and ${name(f[j])}`);
  }
  return [...new Set(bad)];
});

await ready();
await page.evaluate(async () => {
  const { store, repo, tripsRepo, planRepo } = window.__atlas;
  await repo.seedDemo(store.locatedWith());
  await store.setSetting('onboarded', true);
  await store.setSetting('home', { name: 'Bengaluru', lat: 12.97, lon: 77.59 });
  await new Promise((r) => setTimeout(r, 600));
  const trip = store.liveTrips.find((t) => store.stopsByTrip.get(t.id)?.length > 1) ?? store.liveTrips[0];
  if (trip) {
    await planRepo.addItems(trip.id, [{ category: 'documents', name: 'Passport or ID', qty: 1 }, { category: 'clothes', name: 'A rather long item name that has to wrap or shorten nicely', qty: 12 }]);
    await planRepo.saveBudget(trip.id, { base: 'INR', planned: 250000, rates: { USD: 85 } });
    await planRepo.addExpense({ trip_id: trip.id, amount: 123456.78, currency: 'INR', category: 'transport', note: 'Flights', date: '2026-01-02' });
    await planRepo.addExpense({ trip_id: trip.id, amount: 320, currency: 'USD', category: 'stay', note: null, date: null });
  }
  await planRepo.setGoal(new Date().getFullYear(), 'newCountries', 5);
});
await page.evaluate(() => (window.__atlas.store.screen = 'treks')); // on a phone it is behind "More"
await page.getByTestId('gpx-input').setInputFiles(fixture('kilimanjaro.gpx'));
await page.getByTestId('trek-detail').waitFor();

const nav = (n) => page.evaluate((x) => { const s = window.__atlas.store; s.selection = null; s.filtersOpen = false; [...document.querySelectorAll('.rail-btn')].find((b) => b.getAttribute('aria-label') === x).click(); }, n);
const openAll = () => page.locator('.panel details, .card details').evaluateAll((d) => d.forEach((x) => (x.open = true)));
const pick = (fn) => page.evaluate(fn);
const hasPhotos = () => page.evaluate(async () => (await window.__atlas.gamesRepo.photos()).length >= 10);
async function play(game) {
  await page.evaluate(() => (window.__atlas.store.screen = 'map'));
  await page.waitForTimeout(100);
  await page.evaluate(() => { window.__atlas.store.selection = null; window.__atlas.store.screen = 'games'; });
  await page.getByTestId(`play-${game}`).click();
  await page.waitForFunction(() => window.__atlas.game?.()?.round && (!document.querySelector('[data-testid=game-map]') || document.querySelector('[data-testid=game-map][data-ready=true] canvas')));
  await page.waitForTimeout(700);
}
const innerWidthIs = () => page.viewportSize().width;
const SCREENS = {
  map: async () => { await nav('Map'); await pick(() => window.__atlas.map().jumpTo({ center: [79, 22], zoom: innerWidth < 700 ? 3.2 : 4 })); await page.waitForTimeout(900); },
  places: () => nav('Places'),
  trips: async () => { await pick(() => { window.__atlas.store.focusTripId = null; }); await nav('Trips'); },
  'trip-detail': async () => { await nav('Trips'); await pick(() => { const s = window.__atlas.store; s.focusTripId = (s.liveTrips.find((t) => s.stopsByTrip.get(t.id)?.length > 1) ?? s.liveTrips[0]).id; }); await page.waitForTimeout(300); await openAll(); },
  'trek-detail': async () => { await nav('Treks'); await page.waitForTimeout(200); await openAll(); },
  peaks: () => nav('Peaks'), timeline: () => nav('Timeline'), countries: () => nav('Countries'), stats: () => nav('Stats'), insights: () => nav('Insights'), badges: () => nav('Badges'), create: () => nav('Create'), trash: () => nav('Trash'), settings: () => nav('Settings'), about: () => nav('About'),
  'country-card': async () => { await nav('Countries'); await pick(() => { window.__atlas.store.selection = { kind: 'country', iso2: 'IN' }; }); },
  'place-card': async () => { await nav('Places'); await pick(() => { const s = window.__atlas.store; s.selection = { kind: 'place', id: s.livePlaces.find((p) => s.visitsByPlace.get(p.id)?.length)?.id }; }); },
  layers: async () => { await nav('Map'); await page.locator('.toolbar').getByRole('button', { name: 'Layers' }).click(); },
  'visit-form': async () => { await page.locator('.toolbar').getByRole('button', { name: 'Layers' }).click(); await pick(() => { const s = window.__atlas.store; s.selection = { kind: 'place', id: s.livePlaces.find((p) => s.visitsByPlace.get(p.id)?.length)?.id }; }); await page.getByTestId('place-card').getByRole('button', { name: 'Add visit' }).click(); },
  'new-pin': () => pick(() => { window.__atlas.store.selection = { kind: 'draft', lat: 15.3, lon: 74.1, name: 'Dudhsagar Falls', iso2: 'IN', admin1: null, cityId: null, snappedKm: null }; }),
  'region-card': () => pick(() => { const s = window.__atlas.store; const r = s.ref.admin1.find((x) => x.code === 'IN-KA') ?? s.ref.admin1[0]; s.selection = { kind: 'region', code: r.code, lat: r.lat, lon: r.lon }; }),
  districts: async () => { await nav('Map'); await pick(async () => { const s = window.__atlas.store; await s.setSetting('districts', true); window.__atlas.map().jumpTo({ center: [78, 22], zoom: 5.4 }); const r = s.ref.admin1.find((x) => x.iso2 === 'IN' && x.name === 'Karnataka'); s.selection = { kind: 'region', code: r.code, lat: r.lat, lon: r.lon }; }); await page.waitForTimeout(1500); },
  replay: async () => { await pick(async () => { const s = window.__atlas.store; await s.setSetting('districts', false); window.__atlas.map().jumpTo({ center: [20, 20], zoom: 1.6 }); }); await nav('Timeline'); await page.getByTestId('play-replay').click(); },
  terrain: async () => { await page.keyboard.press('Escape'); await nav('Map'); await pick(() => { window.__atlas.store.terrain.on = true; }); await page.waitForTimeout(1500); },
  messages: async () => { await pick(() => { const s = window.__atlas.store; s.terrain.on = false; s.toast('A fairly long message that says what just happened to your trip', { undo: true }); s.toast('Something went wrong', { kind: 'error' }); }); },
  games: async () => { await pick(() => { window.__atlas.store.toasts = []; }); await nav('Games'); await page.waitForTimeout(400); },
  'game-pin': () => play('pin'),
  'game-pin-answer': async () => { const b = await page.getByTestId('game-map').boundingBox(); await page.mouse.click(b.x + b.width * 0.55, b.y + b.height * 0.6); await page.getByTestId('confirm').click(); await page.waitForTimeout(1500); },
  'game-mystery': async () => { await play('mystery'); await page.getByTestId('clue').click(); await page.getByTestId('clue').click(); await page.getByTestId('clue').click(); },
  'game-names': () => play('nameall'),
  'game-flags': () => play('flags'),
  'game-capitals': async () => { await play('capitals'); await page.keyboard.press('1'); },
  'game-shapes': () => play('shapes'),
  'game-over': async () => { for (let i = 0; i < 10; i++) { await page.keyboard.press('2'); await page.getByTestId('next').click(); } await page.getByTestId('game-over').waitFor(); },
  'game-photo': async () => { if (await hasPhotos()) { await play('photo'); await page.waitForTimeout(2500); } },
  'game-photo-answer': async () => { if (await hasPhotos()) { const b = await page.getByTestId('game-map').boundingBox(); await page.mouse.click(b.x + b.width * 0.55, b.y + b.height * 0.5); await page.getByTestId('confirm').click(); await page.waitForTimeout(1500); } },
  hologram: async () => { await pick(() => { window.__atlas.store.screen = 'hologram'; }); await page.waitForSelector('[data-testid=hologram][data-ready=true]', { timeout: 90000 }); await page.getByTestId('layer-good').click(); await page.waitForTimeout(1500); },
  'hologram-country': async () => { await page.getByTestId('good-list').getByRole('button').first().click(); await page.waitForTimeout(2500); },
  'hologram-travels': async () => { await page.keyboard.press('Escape'); await page.getByTestId('layer-travels').click(); await page.getByTestId('holo-reset').click(); await page.waitForTimeout(2000); },
  sight: async () => { await page.evaluate(() => (window.__atlas.store.screen = 'map')); if (await hasPhotos()) { await page.getByTestId('surprise').click(); await page.waitForTimeout(2500); } },
  ticks: async () => { await pick(() => { window.__atlas.store.sight = null; }); await nav('Countries'); await page.getByTestId('tick-countries').click(); await page.waitForTimeout(300); },
  more: async () => { const done = page.getByTestId('ticks-done'); if (await done.isVisible()) await done.click(); const b = page.getByTestId('more'); if (await b.isVisible()) await b.click(); },
  shortcuts: async () => { await pick(() => { const s = window.__atlas.store; document.querySelector('.veil')?.click(); s.toasts = []; s.sight = null; s.selection = null; s.shortcutsOpen = true; }); },
  'first-run': async () => { await pick(() => { window.__atlas.store.shortcutsOpen = false; }); await pick(() => window.__atlas.store.setSetting('onboarded', false)); },
  palette: async () => { await pick(() => window.__atlas.store.setSetting('onboarded', true)); await nav('Map'); await page.keyboard.press('Control+k'); await page.getByTestId('search-input').fill('goa'); await page.waitForTimeout(500); },
};
for (const theme of THEMES)
  for (const [w, h] of SIZES)
    for (const scale of SCALES) {
      const tag = `${theme}-${w}x${h}${scale !== 1 ? `-${scale}` : ''}`;
      await step(`${tag}: ${Object.keys(SCREENS).length} screens`, async () => {
        await page.setViewportSize({ width: w, height: h });
        await page.evaluate(async ([t, s, f]) => { await window.__atlas.store.setSetting('theme', t); await window.__atlas.store.setSetting('uiScale', s); if (f) await window.__atlas.store.setSetting('font', f); }, [theme, scale, process.env.FONT]);
        await page.waitForTimeout(1200);
        for (const [n, go] of Object.entries(SCREENS)) {
          if (process.env.ONLY && !process.env.ONLY.split(',').includes(n)) continue; // ONLY=stats,trips
          await go();
          await page.waitForTimeout(500);
          await page.mouse.move(w - 5, h / 2);
          for (const b of await measure()) problems.set(b, [...(problems.get(b) ?? []), `${n}@${tag}`]);
          await page.screenshot({ path: `${out}/${tag}-${n}.png` });
          if (n === 'palette') await page.keyboard.press('Escape');
        }
      });
    }
console.log(`\n${problems.size} visual problems`);
for (const [p, where] of [...problems].sort((a, b) => b[1].length - a[1].length)) console.log(`  [${where.length}] ${p}\n        ${where.slice(0, 3).join(', ')}`);
if (problems.size) process.exitCode = 1;
await finish();
