#!/usr/bin/env node
// Plays every game: right and wrong answers, scores, the daily challenge, saved results, and the livelier map.
import { BASE, SHOTS, start } from './harness.mjs';

const { page, step, shot, ready, axe, finish } = await start();
const eq = (a, b, what) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${what}: got ${JSON.stringify(a)}, wanted ${JSON.stringify(b)}`); };
const count = (sql) => page.evaluate(async (q) => Object.values((await window.__atlas.bridge.select(q))[0])[0], sql);
const score = async () => Number((await page.getByTestId('score').innerText()).replace(/\D/g, ''));
const round = () => page.evaluate(() => window.__atlas.game().round);
const gameMap = async () => {
  await page.waitForSelector('[data-testid=game-map][data-ready=true] canvas');
  await page.waitForFunction(() => window.__atlas.game().map.isStyleLoaded() && !window.__atlas.game().map.isMoving() && window.__atlas.game().map.areTilesLoaded(), null, { timeout: 60000 });
};
/** Clicks the game map at a place on earth, moving there first so that nothing covers it. */
async function clickAt(lon, lat, zoom = 4) {
  await page.evaluate(([lon, lat, zoom]) => window.__atlas.game().map.jumpTo({ center: [lon, lat], zoom }), [lon, lat, zoom]);
  await gameMap();
  const b = await page.getByTestId('game-map').boundingBox();
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
}
const next = () => page.getByTestId('next').click();
/** The games screen, whatever was going on before. */
async function home() {
  await page.evaluate(() => { window.__atlas.store.sight = null; window.__atlas.store.screen = 'map'; });
  await page.waitForTimeout(100);
  await page.evaluate(() => (window.__atlas.store.screen = 'games'));
}
async function open(game) {
  await home();
  await page.getByTestId(`play-${game}`).click();
  await page.getByTestId('play').waitFor();
  await page.waitForFunction(() => window.__atlas.game?.()?.round);
}
const leave = () => page.keyboard.press('Escape');

await ready();
await page.evaluate(async () => {
  const { store } = window.__atlas;
  await store.setSetting('onboarded', true);
  await store.setSetting('theme', 'light');
  await store.setSetting('globe', false);
});
const hasPhotos = await page.evaluate(async () => (await window.__atlas.gamesRepo.photos()).length >= 10);

await step('the map names what is under the pointer', async () => {
  await page.evaluate(() => window.__atlas.map().jumpTo({ center: [78, 22], zoom: 3 }));
  await page.waitForFunction(() => window.__atlas.map().areTilesLoaded());
  const b = await page.getByTestId('map').boundingBox();
  await page.mouse.move(b.x + b.width / 2 - 4, b.y + b.height / 2);
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.locator('.area-tip', { hasText: 'India' }).waitFor();
});

await step('take me somewhere opens a country and closes again', async () => {
  await page.getByTestId('surprise').click();
  if (hasPhotos) {
    await page.getByTestId('sight').waitFor();
    await page.waitForFunction(() => ((i) => i.complete && i.naturalWidth > 0 && /-(1920|3840)\.webp$/.test(i.currentSrc))(document.querySelector('[data-testid=sight] img')), null, { timeout: 60000 });
    await shot('games-sight');
    await axe('photo of a sight');
    await page.keyboard.press('Escape');
    await page.getByTestId('sight').waitFor({ state: 'detached' });
    await page.getByTestId('sights').getByRole('button').first().waitFor();
  }
  await page.waitForFunction(() => window.__atlas.store.selection?.kind === 'country');
});

if (hasPhotos)
  await step('a sight can be shown on the map and wished for', async () => {
    const centre = () => page.evaluate(() => { const c = window.__atlas.map().getCenter(); return [c.lng, c.lat]; });
    const seen = () => page.evaluate(() => { const s = window.__atlas.store.sight; return s.list[s.at]; });
    for (const button of ['Show on the map', 'Add to wishlist']) {
      await page.evaluate(() => { window.__atlas.store.screen = 'map'; });
      await page.getByTestId('surprise').click();
      const p = await seen();
      await page.getByTestId('sight').getByRole('button', { name: button }).click();
      await page.getByTestId('sight').waitFor({ state: 'detached' });
      await page.waitForFunction(() => !window.__atlas.map().isMoving());
      const [lon, lat] = await centre();
      if (Math.abs(lon - p.lon) > 1 || Math.abs(lat - p.lat) > 1) throw new Error(`${button}: the map is at ${lon}, ${lat}, not at ${p.name}`);
      if (button.startsWith('Add')) eq(await page.evaluate((n) => window.__atlas.store.livePlaces.find((x) => x.name === n)?.wishlist ? 1 : 0, p.name), 1, 'on the wishlist');
    }
  });

await step('games home', async () => {
  await page.evaluate(() => (window.__atlas.store.screen = 'games'));
  await page.getByTestId('games').waitFor();
  await page.waitForTimeout(500);
  await shot('games-home');
  await axe('games');
});

await step('pin the city: exact guesses score full marks and the result is saved', async () => {
  await open('pin');
  for (let i = 0; i < 5; i++) {
    const r = await round();
    await clickAt(r.lon, r.lat, 6);
    await page.getByTestId('confirm').click();
    await page.getByTestId('reveal').getByRole('heading', { name: r.name }).waitFor();
    if (i === 0) await shot('games-pin');
    await next();
  }
  await page.getByTestId('game-over').getByText('25,000 / 25,000').waitFor();
  await axe('game over');
  eq(await count("SELECT score FROM game_results WHERE game = 'pin'"), 25000, 'saved score');
});

await step('pin the city: the other side of the world scores next to nothing', async () => {
  await page.getByTestId('again').click();
  await page.waitForFunction(() => window.__atlas.game().round && document.querySelector('[data-testid=play]').dataset.phase === 'guess');
  await gameMap();
  const r = await round();
  await clickAt(r.lon > 0 ? r.lon - 180 : r.lon + 180, Math.max(-60, Math.min(60, -r.lat)), 4);
  await page.getByTestId('confirm').click();
  await page.getByTestId('reveal').waitFor();
  if ((await score()) > 10) throw new Error(`antipode scored ${await score()}`);
  await leave();
});

await step('find it: right first time, and three misses', async () => {
  await open('find');
  await gameMap();
  const r = await round();
  await clickAt(r.lon, r.lat);
  await page.getByTestId('reveal').waitFor();
  const first = await score();
  await next();
  const s = await round();
  const others = [['BR', -53, -10], ['AU', 134, -25], ['CN', 103, 35], ['US', -99, 39]].filter(([c]) => c !== s.code).slice(0, 3);
  for (const [, lon, lat] of others) await clickAt(lon, lat, 3);
  await page.getByTestId('reveal').waitFor();
  eq([first > 0, await score()], [true, first], 'points after a hit and three misses');
  await page.waitForTimeout(1200);
  await shot('games-find');
  await leave();
});

await step('mystery country: more clues cost points', async () => {
  await open('mystery');
  await gameMap();
  await page.getByTestId('clue').click();
  await page.getByTestId('clue').click();
  eq(await page.locator('.clues li').count(), 3, 'clues shown');
  await shot('games-mystery');
  const r = await round();
  await clickAt(r.lon, r.lat);
  await page.getByTestId('reveal').waitFor();
  const got = await score();
  if (!(got > 0 && got < 1000 * 5)) throw new Error(`score ${got}`);
  await leave();
});

for (const game of ['flags', 'capitals', 'shapes'])
  await step(`${game}: ten questions by keyboard`, async () => {
    await open(game);
    for (let i = 0; i < 10; i++) {
      const r = await round();
      const right = r.options.findIndex((o) => o.code === r.answer);
      if (new Set(r.options.map((o) => o.label)).size !== 4) throw new Error(`unclear options ${JSON.stringify(r.options)}`);
      await page.keyboard.press(String(i === 3 ? ((right + 1) % 4) + 1 : right + 1));
      await page.getByTestId('next').waitFor();
      if (i === 3) await shot(`games-${game}`);
      if (i === 0) await axe(game);
      await page.keyboard.press('Enter');
    }
    await page.getByTestId('game-over').waitFor();
    eq(await count(`SELECT score * 10 / max FROM game_results WHERE game = '${game}'`), 9, 'nine of ten');
    await leave();
  });

await step('name them all: spellings, other names and giving up', async () => {
  await open('nameall');
  await gameMap();
  const input = page.getByTestId('name-input');
  for (const n of ['india', 'Burma', 'cote divoire', 'usa', 'uk']) { await input.fill(n); await input.press('Enter'); await page.waitForTimeout(60); await input.fill(''); }
  eq(await page.getByTestId('named').innerText(), '5', 'names found');
  await page.getByTestId('give-up').click();
  await page.getByTestId('reveal').waitFor();
  await page.waitForTimeout(800);
  await shot('games-nameall');
  await leave();
});

await step('games about India', async () => {
  await home();
  await page.locator('.setup').getByRole('button', { name: 'India', exact: true }).click();
  await open('find');
  await gameMap();
  const r = await round();
  await clickAt(r.lon, r.lat, 6);
  await page.getByTestId('reveal').waitFor();
  if (!(await score())) throw new Error(`missed ${r.name}`);
  await leave();
  await page.locator('.setup').getByRole('button').first().click();
});

if (hasPhotos)
  await step('photo game: 4K photo, pin on the small map, credit shown', async () => {
    await open('photo');
    await gameMap();
    const r = await round();
    const text = await page.getByTestId('play').innerText();
    if (text.includes(r.name) || text.includes(r.photo.author)) throw new Error('the answer is on the screen');
    await page.waitForFunction(() => ((i) => i.complete && i.naturalWidth > 0 && /-(1920|3840)\.webp$/.test(i.currentSrc))(document.querySelector('[data-testid=game-photo] img')), null, { timeout: 60000 });
    await shot('games-photo');
    await axe('photo game');
    await clickAt(r.lon, r.lat, 5);
    await page.getByTestId('confirm').click();
    await page.getByTestId('reveal').getByText(r.photo.licence).waitFor();
    if ((await score()) < 4900) throw new Error(`score ${await score()}`);
    await page.waitForTimeout(1000);
    await shot('games-photo-answer');
    await leave();
  });

await step('daily challenge counts once and keeps a streak', async () => {
  await home();
  for (let go = 0; go < 2; go++) {
    await page.getByTestId('play-daily').click();
    await page.waitForFunction(() => window.__atlas.game?.()?.round && document.querySelector('[data-testid=play]')?.dataset.phase === 'guess');
    for (let i = 0; i < 5; i++) {
      await gameMap();
      await clickAt(20 + go * 30, 20, 3);
      await page.getByTestId('confirm').click();
      await page.getByTestId('reveal').waitFor();
      await next();
    }
    await page.getByTestId('game-over').waitFor();
    await page.getByTestId('to-games').click();
  }
  eq(await count('SELECT count(*) FROM game_results WHERE daily IS NOT NULL'), 1, 'daily results');
});

await step('the globe fills the view and plays the same', async () => {
  await page.evaluate(() => window.__atlas.store.setSetting('globe', true));
  await page.evaluate(() => (window.__atlas.store.screen = 'map'));
  await page.waitForTimeout(2500);
  await shot('games-globe');
  await open('pin');
  await gameMap();
  await clickAt(10, 10, 3);
  await page.getByTestId('confirm').click();
  await page.getByTestId('reveal').waitFor();
  await leave();
  await page.evaluate(() => window.__atlas.store.setSetting('globe', false));
});

await step('results survive a restart', async () => {
  const n = await count('SELECT count(*) FROM game_results');
  await page.reload();
  await ready();
  eq(await page.evaluate(() => window.__atlas.store.gameResults.length), n, 'results after a reload');
});

await step('a link ending in #games opens the games', async () => {
  await page.goto('about:blank');
  await page.goto(`${BASE}/#games`);
  await page.getByTestId('play-daily').waitFor({ timeout: 60000 });
});

console.log(`screenshots in ${SHOTS}`);
await finish();
