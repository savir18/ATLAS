#!/usr/bin/env node
// A new person's first quarter of an hour, once with a mouse and once with a thumb (MOBILE=1). Needs an empty database.
import assert from 'node:assert/strict';
import { start } from './harness.mjs';

const phone = !!process.env.MOBILE;
const { page, step, shot, ready, axe, finish } = await start(phone ? { width: 390, height: 780 } : {});
const st = (fn) => page.evaluate(fn);
const tap = (l) => (phone ? l.tap() : l.click());
/** Opens a section the way a person does. */
const go = async (name) => {
  const b = page.locator('.rail-btn', { hasText: new RegExp(`^\\s*${name}\\s*$`) });
  if (await b.isVisible()) return tap(b);
  await tap(page.getByTestId('more'));
  await tap(page.getByTestId('more-sheet').getByRole('button', { name, exact: true }));
};
const tag = phone ? 'phone' : 'desk';

await ready();
await step('first start: home, countries by tapping flags, preferences', async () => {
  const d = page.getByTestId('onboarding');
  await tap(d.getByRole('button', { name: 'Set up' }));
  await d.getByTestId('home-search').fill('bengaluru');
  await tap(d.locator('.row').first());
  await d.getByTestId('country-ticks').waitFor();
  for (const n of ['Asia', 'Europe']) await tap(d.locator('.conts button', { hasText: n }).first());
  await tap(d.getByRole('button', { name: 'France', exact: true }));
  await d.getByLabel('Filter countries').fill('japan');
  await tap(d.getByRole('button', { name: 'Japan', exact: true }));
  await d.getByText('2 countries').waitFor();
  await shot(`${tag}-ticks`);
  await tap(d.getByTestId('onboard-ticks'));
  await tap(d.getByTestId('onboard-done'));
  await page.waitForFunction(() => window.__atlas.store.stats.countries.visited === 2);
});
await step('ticking again undoes it; a logged visit cannot be unticked', async () => {
  await go('Countries');
  await tap(page.getByTestId('tick-countries'));
  const dlg = page.getByRole('dialog', { name: 'Where have you been?' });
  await dlg.getByLabel('Filter countries').fill('japan');
  await tap(dlg.getByRole('button', { name: 'Japan', exact: true }));
  await dlg.getByText('1 country').waitFor();
  await st(async () => { const { repo, store } = window.__atlas; const id = await repo.createPlace({ type: 'town', name: 'Kyoto', lat: 35.01, lon: 135.77, country_iso2: 'JP' }, store.locatedWith()); await repo.createVisit(id, { start_date: '2024-04-05', end_date: null, date_precision: 'day', rating: null, notes: null, companions: [] }); });
  await dlg.getByText('2 countries').waitFor();
  assert.equal(await dlg.getByRole('button', { name: 'Japan', exact: true }).isDisabled(), true);
  // It lies on top of everything, the map's buttons included.
  const top = await st(() => { const r = document.querySelector('.dialog.tall').getBoundingClientRect(); return [0.1, 0.5, 0.9].every((x) => [0.02, 0.5, 0.98].every((y) => document.elementFromPoint(r.left + r.width * x, r.top + r.height * y)?.closest('.dialog'))); });
  assert.ok(top, 'something covers the dialog');
  await axe('ticks');
  await tap(dlg.getByTestId('ticks-done'));
});
await step('a trip shows weather per stop, the best months, and a shorter order that can be undone', async () => {
  await go('Trips');
  await page.getByTestId('new-trip').fill('Round India');
  await tap(page.getByRole('button', { name: 'New trip' }));
  await page.getByTestId('trip-detail').waitFor();
  for (const n of ['Mumbai', 'Chennai', 'Jaipur', 'Kochi']) {
    await page.getByTestId('add-stop').fill(n);
    await tap(page.locator('.add-stop .row', { hasText: n }).first());
    await page.locator('.stops').getByText(n, { exact: true }).waitFor();
  }
  await page.getByTestId('trip-months').getByText(/Best months|Closest/).waitFor();
  const before = await page.locator('.stops .link.strong').allInnerTexts();
  await page.getByTestId('shorter-route').scrollIntoViewIfNeeded();
  await shot(`${tag}-trip`);
  await tap(page.getByTestId('shorter-route').getByRole('button'));
  await page.waitForFunction((b) => document.querySelectorAll('.stops .link.strong')[1]?.innerText !== b, before[1]);
  assert.equal((await page.locator('.stops .link.strong').allInnerTexts())[0], before[0], 'the start moved');
  assert.equal(await page.getByTestId('shorter-route').count(), 0, 'still offers a shorter order');
  await tap(page.locator('.toast').getByRole('button', { name: 'Undo' }));
  await page.waitForFunction((b) => [...document.querySelectorAll('.stops .link.strong')].map((x) => x.innerText).join() === b, before.join());
  await st(async () => { const { store, tripsRepo } = window.__atlas; await tripsRepo.updateTrip(store.focusTripId, { start_date: '2027-07-01', date_precision: 'day' }); });
  await page.getByTestId('stop-weather').first().getByText('July:').waitFor();
});
await step('a trip opened from search is in view, also over the date line', async () => {
  await st(async () => {
    const { repo, tripsRepo, store } = window.__atlas;
    const id = await tripsRepo.createTrip('Over the Pacific', 'planned');
    const at = [['Tokyo', 35.69, 139.69, 'JP'], ['Honolulu', 21.31, -157.86, 'US'], ['Los Angeles', 34.05, -118.24, 'US']];
    const ids = [];
    for (const [name, lat, lon, country_iso2] of at) ids.push(await repo.createPlace({ type: 'town', name, lat, lon, country_iso2 }, store.locatedWith()));
    await tripsRepo.addStops(id, ids);
    store.screen = 'map';
  });
  await tap(page.getByTestId('open-search'));
  await page.getByTestId('search-input').fill('over the pac');
  await tap(page.locator('.palette').getByText('Over the Pacific').first());
  await page.getByTestId('trip-detail').waitFor();
  await page.waitForTimeout(2500);
  await shot(`${tag}-pacific`);
  const seen = await st(() => {
    const m = window.__atlas.map(), box = m.getContainer().getBoundingClientRect(), mid = m.getCenter().lng;
    return [[139.69, 35.69], [-157.86, 21.31], [-118.24, 34.05]].map(([lon, lat]) => {
      const p = m.project([mid + ((((lon - mid) % 360) + 540) % 360) - 180, lat]);
      return document.elementFromPoint(box.left + p.x, box.top + p.y)?.closest('.map') !== null;
    });
  });
  assert.deepEqual(seen, [true, true, true], 'a stop is out of sight');
});
await step('from a country card to the hologram and back', async () => {
  await st(() => { const s = window.__atlas.store; s.screen = 'map'; s.selection = { kind: 'country', iso2: 'IN' }; });
  await page.getByText('Time there now').waitFor();
  await page.getByText('1.37 billion').waitFor();
  await tap(page.getByTestId('see-hologram'));
  await page.waitForSelector('[data-testid=hologram][data-ready=true]', { timeout: 90000 });
  await page.getByTestId('holo-country').getByRole('heading', { name: 'India' }).waitFor();
  await tap(page.getByTestId('holo-open'));
  await page.getByTestId('area-card').waitFor();
  await st(() => (window.__atlas.store.selection = null));
});
await step('search explains a city found by its other name', async () => {
  await tap(page.getByTestId('open-search'));
  await page.getByTestId('search-input').fill('bombay');
  await page.locator('.palette').getByText('Mumbai').first().waitFor();
  await page.locator('.palette').getByText('also “Bombay”').first().waitFor();
  if (phone) { assert.equal(await page.locator('.palette-foot').isVisible(), false); await tap(page.locator('.palette .touch-only')); } else await page.keyboard.press('Escape');
  await page.locator('.palette').waitFor({ state: 'detached' });
});
await step('every section opens from the menu', async () => {
  for (const n of ['Map', 'Hologram', 'Games', 'Places', 'Trips', 'Treks', 'Peaks', 'Timeline', 'Countries', 'Stats', 'Insights', 'Badges', 'Create', 'Trash', 'Settings', 'About']) {
    await go(n);
    const want = { Badges: 'achievements', Create: 'studio' }[n] ?? n.toLowerCase();
    await page.waitForFunction((w) => window.__atlas.store.screen === w, want);
    assert.ok((await page.locator('.rail-btn.active:visible').count()) === 1, `${n}: nothing is marked in the menu`);
    if (phone) assert.ok(await st(() => document.documentElement.scrollWidth <= innerWidth), `${n} is wider than the phone`);
  }
});
if (phone) {
  await step('games: options fold away, and the words fit a thumb', async () => {
    await go('Games');
    assert.equal(await page.getByRole('group', { name: 'Where' }).isVisible(), false);
    await tap(page.getByTestId('game-options'));
    await tap(page.getByRole('button', { name: 'Europe', exact: true }));
    await tap(page.getByTestId('game-options'));
    await page.getByTestId('game-options').getByText('Europe').waitFor();
    await tap(page.getByTestId('play-pin'));
    await page.getByRole('button', { name: 'Tap the map' }).waitFor();
    await page.waitForSelector('[data-testid=game-map][data-ready=true] canvas');
    const b = await page.getByTestId('game-map').boundingBox();
    await page.touchscreen.tap(b.x + b.width * 0.5, b.y + b.height * 0.6);
    await tap(page.getByTestId('confirm'));
    await page.getByTestId('reveal').waitFor();
  });
}
await finish();
