/**
 * Map loading notice in a real browser (UX C14), with the network held back
 * by delaying routes:
 *   - home and a spot page show "Karte wird geladen..." in a polite status
 *     region while their data tiles are delayed, and drop it once loaded;
 *   - nothing on the map moves when the notice goes (control positions);
 *   - data tiles that fail turn into the failed note with a retry button,
 *     and the retry loads the map;
 *   - the data quality page shows its heading and the notice before its
 *     scripts run.
 *
 * Local only: `bundle exec rake build:site`, then `npm run test:browser`.
 */

const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { ORIGIN, SITE, assertSiteBuilt } = require('./site-from-disk');

assertSiteBuilt();

const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'application/javascript', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };

// Like serveSite, but `hold(rel)` may return a promise the response waits for.
async function serveWithHold(context, hold) {
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== ORIGIN) return route.fulfill({ status: 204, body: '' });
    let rel = decodeURIComponent(url.pathname);
    if (rel.endsWith('/')) rel += 'index.html';
    const wait = hold(rel);
    if (wait) await wait;
    const file = path.normalize(path.join(SITE, rel));
    if (!file.startsWith(SITE + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      return route.fulfill({ status: 404, body: '' }).catch(() => {});
    }
    return route.fulfill({ status: 200, body: fs.readFileSync(file),
      contentType: TYPES[path.extname(file)] || 'application/octet-stream' }).catch(() => {});
  });
}

function gate() {
  let open;
  const promise = new Promise(r => { open = r; });
  return { promise, open };
}

for (const [locale, prefix, text] of [['de', '', 'Karte wird geladen...'], ['en', '/en', 'Loading map...']]) {
  for (const [name, url, mapSel] of [['home', '/', '#map'], ['spot', '/einstiegsorte/bootsrampe-speck/', '#spot-map']]) {
    test(`${name} (${locale}): notice while the data is held back, gone once loaded, nothing moves`, async ({ page, context }) => {
      const tiles = gate();
      await serveWithHold(context, rel => (rel.startsWith('/api/tiles/') ? tiles.promise : null));
      await page.goto(ORIGIN + prefix + url, { waitUntil: 'load' });
      const notice = page.locator(`${mapSel} .map-loading`);
      await expect(notice).toBeVisible();
      await expect(notice.locator('[role="status"][aria-live="polite"]')).toHaveCount(1);
      await expect(notice.locator('.map-loading-title')).toHaveText(text);
      await expect(notice.locator('.map-loading-retry')).toBeHidden();

      const boxes = () => page.evaluate(sel => Array.from(document.querySelectorAll(sel + ' .leaflet-control'))
        .map(el => { const r = el.getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y), Math.round(r.width)]; }), mapSel);
      const before = await boxes();
      tiles.open();
      await expect(notice).toBeHidden({ timeout: 15000 });
      expect(await boxes()).toEqual(before);
      // The notice is never a tab stop while hidden.
      expect(await notice.locator('button').evaluate(b => b.offsetParent === null)).toBe(true);
    });
  }
}

test('home: data tiles that fail turn into the failed note; retry loads the map', async ({ page, context }) => {
  // The slow note (after SLOW_MS) is the same element and button; its timing
  // is covered by the Jest tests with fake timers.
  let fail = true;
  await serveWithHold(context, () => null);
  // Registered last, so it runs first (Playwright tries routes newest first).
  await context.route('**/api/tiles/**', route => (fail ? route.fulfill({ status: 503, body: '' }) : route.fallback()));
  page.on('console', () => {});
  await page.goto(ORIGIN + '/', { waitUntil: 'load' });
  const notice = page.locator('#map .map-loading');
  await expect(notice.locator('.map-loading-title')).toHaveText('Kartendaten konnten nicht geladen werden');
  const retry = notice.locator('.map-loading-retry');
  await expect(retry).toBeVisible();
  expect(await page.evaluate(() => window.PaddelbuchMarkerRegistry.size())).toBe(0);
  fail = false;
  await retry.click();
  await expect(notice).toBeHidden({ timeout: 15000 });
  await expect.poll(() => page.evaluate(() => window.PaddelbuchMarkerRegistry.size())).toBeGreaterThan(0);
});

test('data quality page: the heading shows before its scripts run, the map box and notice do not (Statistics is the default)', async ({ page, context }) => {
  const scripts = gate();
  await serveWithHold(context, rel => (/dashboard|chart\.umd|map-loading|map-a11y|markers-in-view/.test(rel) ? scripts.promise : null));
  await page.goto(ORIGIN + '/offene-daten/datenqualitaet/', { waitUntil: 'commit' });
  await expect(page.locator('main h1')).toBeVisible();
  await expect(page.locator('#dashboard-map')).toBeHidden();
  await expect(page.locator('#dashboard-map .map-loading')).toBeHidden();
  scripts.open();
  await expect(page.locator('[role="tab"]').first()).toHaveAttribute('aria-selected', 'true', { timeout: 20000 });
  await expect(page.locator('#dashboard-map')).toBeHidden();
});

test('data quality page: a map tab in the hash shows the map box with its notice once the scripts run', async ({ page, context }) => {
  const scripts = gate();
  const tiles = gate();
  await serveWithHold(context, rel => (/dashboard|chart\.umd|map-loading|map-a11y|markers-in-view/.test(rel) ? scripts.promise : null));
  // Hold the basemap style so the notice stays up while we look.
  await context.route('https://tiles.openfreemap.org/**', async route => { await tiles.promise; await route.fulfill({ status: 204, body: '' }); });
  await page.goto(ORIGIN + '/offene-daten/datenqualitaet/#gewaesserabdeckung', { waitUntil: 'commit' });
  await expect(page.locator('main h1')).toBeVisible();
  await expect(page.locator('#dashboard-map')).toBeHidden();
  scripts.open();
  const notice = page.locator('#dashboard-map .map-loading');
  await expect(page.locator('#dashboard-map')).toBeVisible({ timeout: 20000 });
  await expect(notice).toBeVisible();
  await expect(notice.locator('.map-loading-title')).toHaveText('Karte wird geladen...');
  tiles.open();
  await expect(notice).toBeHidden({ timeout: 20000 });
});
