#!/usr/bin/env node
// The hologram: starts, shows every layer, finds good places for a month, picks countries, saves 4K, and cleans up after itself.
import { readFileSync } from 'node:fs';
import { start } from './harness.mjs';

const { page, step, shot, ready, axe, finish } = await start();
const ok = (v, what) => { if (!v) throw new Error(what); };
const eq = (a, b, what) => ok(JSON.stringify(a) === JSON.stringify(b), `${what}: got ${JSON.stringify(a)}, wanted ${JSON.stringify(b)}`);
const state = () => page.evaluate(() => window.__atlas.holo?.());
const open = async () => {
  await page.evaluate(() => (window.__atlas.store.screen = 'hologram'));
  await page.waitForSelector('[data-testid=hologram][data-ready=true]', { timeout: 90000 });
};
const layer = (l) => page.getByTestId(`layer-${l}`).click();
const settle = () => page.evaluate(() => { window.__was = null; }).then(() => page.waitForTimeout(500)).then(() => page.waitForFunction(() => { const a = window.__atlas.holo(); const b = window.__was; window.__was = a; return b && Math.abs(a.lat - b.lat) + Math.abs(a.dist - b.dist) < 0.01; }, null, { polling: 700, timeout: 60000 }));
/** Share of the picture that is lit. */
const light = async () => {
  const png = (await page.locator('.scene').screenshot()).toString('base64');
  return page.evaluate(async (b64) => {
    const im = new Image();
    im.src = `data:image/png;base64,${b64}`;
    await im.decode();
    const c = new OffscreenCanvas(100, 60).getContext('2d');
    c.drawImage(im, 0, 0, 100, 60);
    const d = c.getImageData(35, 0, 65, 60).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 150) n++;
    return n / (d.length / 4);
  }, png);
};

await ready();
await page.evaluate(() => window.__atlas.store.setSetting('onboarded', true));

await step('starts from the menu and draws a globe', async () => {
  await page.getByRole('button', { name: 'Hologram', exact: true }).click();
  await page.waitForSelector('[data-testid=hologram][data-ready=true]', { timeout: 90000 });
  await page.waitForTimeout(1500);
  ok((await light()) > 0.2, 'the globe is dark');
  await shot('holo-start');
});
await step('someone with no places sees where to go this month', async () => {
  eq(await page.getByTestId('layer-good').getAttribute('aria-checked'), 'true', 'first layer');
  ok((await page.getByTestId('good-list').locator('li').count()) >= 5, 'too few places');
});
await step('the month changes the list, and the year plays by itself', async () => {
  const names = () => page.getByTestId('good-list').locator('b').allInnerTexts();
  await page.getByTestId('month-1').click();
  const jan = await names();
  await page.getByTestId('month-7').click();
  const jul = await names();
  ok(jan.join() !== jul.join(), 'January and July are the same');
  await page.getByTestId('play-year').click();
  await page.waitForFunction(() => document.querySelector('[data-testid=month-9]').getAttribute('aria-checked') === 'true');
  await page.getByTestId('play-year').click();
});
await step('a wished-for place comes first in a good month', async () => {
  await page.evaluate(async () => {
    const { store, repo } = window.__atlas;
    await repo.seedDemo(store.locatedWith());
  });
  await page.waitForFunction(() => window.__atlas.store.livePlaces.length > 10);
  await page.getByTestId('month-1').click();
  await page.getByTestId('good-list').getByText('on your wishlist').first().waitFor();
  ok((await page.getByTestId('good-list').locator('li').first().innerText()).includes('on your wishlist'), 'the wish is not first');
});
await step('choosing a place flies there and opens its country', async () => {
  await page.getByTestId('good-list').getByRole('button').first().click();
  await page.getByTestId('holo-country').waitFor();
  await settle();
  const s = await state();
  ok(s.dist < 2.3 && s.chosen, `did not fly: ${JSON.stringify(s)}`);
  eq(await page.getByTestId('holo-country').locator('.year button').count(), 12, 'months');
  await shot('holo-place');
});
await step('travels: beams for places, arcs for trips', async () => {
  await layer('travels');
  await page.waitForTimeout(500);
  const s = await state();
  ok(s.beams > 10 && s.arcs, JSON.stringify(s));
  await page.keyboard.press('Escape');
  eq(await page.getByTestId('holo-country').count(), 0, 'Escape closes the card');
  await page.getByTestId('holo-reset').click();
  await settle();
  ok((await state()).dist > 3, 'the whole globe is not in view');
  await shot('holo-travels');
});
await step('a click on a country picks it, a second click lets go', async () => {
  await page.evaluate(() => { window.__spin = [...document.querySelectorAll('.tools button')].find((b) => b.getAttribute('aria-pressed') === 'true'); window.__spin?.click(); });
  const box = await page.locator('.scene').boundingBox();
  const click = async (lat, lon) => { const p = await page.evaluate(([a, b]) => window.__atlas.holoAt(a, b), [lat, lon]); ok(p.front > 0.2, 'that side faces away'); await page.mouse.click(box.x + p.x, box.y + p.y); await page.waitForTimeout(400); };
  const s = await state();
  // The country in the middle of the view, whichever that is, by its own label.
  const at = await page.evaluate(async ([lat, lon]) => {
    const f = (await (await fetch(performance.getEntriesByType('resource').find((r) => r.name.endsWith('country_labels.geojson')).name)).json()).features.filter((x) => x.properties.rank <= 3);
    return f.map((x) => ({ iso2: x.properties.iso2, lon: x.geometry.coordinates[0], lat: x.geometry.coordinates[1] })).sort((a, b) => Math.hypot(a.lat - lat, a.lon - lon) - Math.hypot(b.lat - lat, b.lon - lon))[0];
  }, [s.lat, ((s.lon + 540) % 360) - 180]);
  await click(at.lat, at.lon);
  const got = await state();
  ok(got.chosen, 'nothing was picked');
  await click(at.lat, at.lon);
  eq((await state()).chosen, null, 'still picked');
});
await step('keyboard turns and zooms', async () => {
  await page.locator('.scene').focus();
  const a = await state();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('+');
  await settle();
  const b = await state();
  ok(Math.abs(b.lon - a.lon) > 5 && b.dist < a.dist, `${JSON.stringify(a)} -> ${JSON.stringify(b)}`);
});
await step('day and night, temperature and rain draw', async () => {
  await page.getByTestId('holo-reset').click();
  for (const l of ['day', 'temp', 'rain']) {
    await layer(l);
    await page.waitForTimeout(1500);
    ok((await light()) > 0.1, `${l} is dark`);
    await shot(`holo-${l}`);
  }
});
await step('saves a picture of 3840 by 2160', async () => {
  const [d] = await Promise.all([page.waitForEvent('download', { timeout: 90000 }), page.getByTestId('holo-picture').click()]);
  const f = readFileSync(await d.path());
  eq([f.readUInt32BE(16), f.readUInt32BE(20)], [3840, 2160], 'size');
  await page.waitForTimeout(500);
  ok((await light()) > 0.1, 'the screen is dark afterwards');
});
await step('pyramid: four views on black, and back', async () => {
  await page.getByTestId('pyramid-on').click();
  await page.waitForTimeout(2500);
  await shot('holo-pyramid');
  const lit = await page.getByTestId('pyramid').evaluate((c) => {
    const x = c.getContext('2d'), m = Math.min(c.width, c.height), at = (dx, dy) => { const d = x.getImageData(c.width / 2 + dx * m - 20, c.height / 2 + dy * m - 20, 40, 40).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += d[i] + d[i + 1] + d[i + 2]; return s / (d.length / 4); };
    return { middle: at(0, 0), sides: [at(0, 0.33), at(0, -0.33), at(0.33, 0), at(-0.33, 0)], corner: at(0.45, 0.45) };
  });
  ok(lit.middle < 3 && lit.corner < 3 && lit.sides.every((v) => v > 12), JSON.stringify(lit));
  await page.getByTestId('pyramid-off').click();
  await page.waitForTimeout(800);
  ok((await light()) > 0.1, 'the globe did not come back');
});
await step('no serious accessibility problems', async () => {
  await layer('good');
  await page.getByTestId('good-list').getByRole('button').first().click();
  await axe('hologram');
});
await step('opens the chosen country on the map', async () => {
  await page.getByTestId('holo-open').click();
  await page.waitForFunction(() => window.__atlas.store.screen === 'map' && window.__atlas.store.selection?.kind === 'country');
});
await step('opening it again and again leaves nothing behind', async () => {
  for (let i = 0; i < 6; i++) {
    await open();
    await page.waitForTimeout(400);
    await page.evaluate(() => (window.__atlas.store.screen = 'map'));
    await page.waitForTimeout(200);
  }
  eq(await page.locator('.scene').count(), 0, 'canvases left');
  ok(await page.evaluate(() => window.__atlas.map().getCanvas().getContext('webgl2')?.isContextLost() === false), 'the map lost its graphics');
});
await step('opens straight on travels with colours and beams', async () => {
  await open();
  eq(await page.getByTestId('layer-travels').getAttribute('aria-checked'), 'true', 'first layer for someone with places');
  await page.waitForFunction(() => { const s = window.__atlas.holo(); return s.beams > 10 && s.arcs && s.coloured; }, null, { timeout: 15000 });
  await page.evaluate(() => (window.__atlas.store.screen = 'map'));
});
await step('works with reduced motion, on a phone', async () => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 780 });
  await open();
  await page.waitForTimeout(1500);
  const a = await state();
  await page.waitForTimeout(1500);
  eq((await state()).lon, a.lon, 'it turns by itself');
  ok(await page.getByTestId('layer-travels').isVisible(), 'no controls');
  await layer('good');
  await page.getByTestId('good-list').getByRole('button').first().click();
  await page.getByTestId('holo-open').waitFor();
  await page.waitForTimeout(1500);
  await shot('holo-phone');
});
await finish();
