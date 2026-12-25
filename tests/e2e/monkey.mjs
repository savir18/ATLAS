#!/usr/bin/env node
// Random clicks, keys and typing. Any page error or broken link in the data fails the run.
// Usage: ACTIONS=1500 SEED=1 node tests/e2e/monkey.mjs   (empty database)
import { fixture, start } from './harness.mjs';

const N = Number(process.env.ACTIONS ?? 1500);
let seed = Number(process.env.SEED ?? 1);
const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
const pick = (a) => a[Math.floor(rnd() * a.length)];
const { page, step, ready, finish } = await start(process.env.SIZE ? { width: +process.env.SIZE.split('x')[0], height: +process.env.SIZE.split('x')[1] } : {});
page.on('download', (d) => void d.cancel().catch(() => {}));
page.on('filechooser', () => {});
await ready();
await page.evaluate(async () => {
  const { store, repo } = window.__atlas;
  await repo.seedDemo(store.locatedWith());
  await store.setSetting('onboarded', true);
  await store.setSetting('home', { name: 'Delhi', lat: 28.61, lon: 77.21 });
});
await page.evaluate(() => (window.__atlas.store.screen = 'treks'));
await page.getByTestId('gpx-input').setInputFiles(fixture('kilimanjaro.gpx'));
await page.getByTestId('trek-detail').waitFor();

const TEXT = ['', '0', '-5', '1e9', '99999999999', 'Delhi', 'é🏔️', "'; DROP TABLE places;--", '<b>x</b>', 'दिल्ली', '2024', '2024-13', 'a'.repeat(300)];
const KEYS = ['Escape', 'Enter', 'Tab', 'e', 's', 'c', 'h', 'g', 'p', 'r', '1', '2', '/', 'Control+k', 'Control+z', 'ArrowDown', 'ArrowUp', ' ', 'd', '?'];
let done = 0;
await step(`${N} random actions`, async () => {
  for (let i = 0; i < N; i++) {
    const t0 = Date.now();
    let what = '';
    const r = rnd();
    if (r < 0.62) {
      what = await page.evaluate((x) => {
        const els = [...document.querySelectorAll('button, summary, [role=button], input[type=checkbox], select, a[href]')].filter((e) => e.offsetParent && !e.disabled);
        const e = els[Math.floor(x * els.length)];
        if (!e || e.dataset.testid === 'record-video') return '';
        if (e.tagName === 'SELECT') {
          e.selectedIndex = Math.floor(((x * 7919) % 1) * e.options.length);
          for (const t of ['input', 'change']) e.dispatchEvent(new Event(t, { bubbles: true }));
        } else e.click();
        return e.innerText?.slice(0, 20) || e.getAttribute('aria-label') || e.tagName;
      }, rnd());
    } else if (r < 0.76) {
      await page.evaluate(([x, v]) => {
        const els = [...document.querySelectorAll('input:not([type=checkbox]):not([type=file]), textarea')].filter((e) => e.offsetParent);
        const e = els[Math.floor(x * els.length)];
        if (!e) return;
        e.focus();
        e.value = v;
        for (const t of ['input', 'change', 'blur']) e.dispatchEvent(new Event(t, { bubbles: true }));
      }, [rnd(), pick(TEXT)]);
    } else if (r < 0.9) await page.keyboard.press(pick(KEYS));
    else await page.mouse.click(80 + rnd() * 1300, 10 + rnd() * 860);
    if (i % 10 === 9) await page.waitForTimeout(60);
    done++;
    if (Date.now() - t0 > 3000) console.log(`\n  slow: action ${i} took ${Date.now() - t0} ms (${what || r.toFixed(2)})`);
    if (i % 100 === 99) process.stdout.write(`${i + 1} `);
  }
});
await step('the app still responds and the data is sound', async () => {
  await page.waitForTimeout(2000);
  const r = await page.evaluate(async () => {
    const { bridge, repo, store } = window.__atlas;
    store.poster = false;
    store.paletteOpen = false;
    const file = await repo.exportAll();
    return { fk: (await bridge.select('PRAGMA foreign_key_check')).length, ok: (await bridge.select('PRAGMA integrity_check'))[0].integrity_check, again: (await repo.importAll(file)).added, error: store.error };
  });
  if (r.fk || r.ok !== 'ok' || r.again || r.error) throw new Error(JSON.stringify(r));
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+k');
  await page.getByTestId('search-input').waitFor({ timeout: 8000 });
});
console.log(`${done} actions`);
await finish();
