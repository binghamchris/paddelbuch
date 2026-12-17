/**
 * Home map state across reload, Back and the details close button, and the
 * storage rule, in a real browser (UX C11, C12).
 *
 * A visitor zooms, changes filters and layers, searches and opens a popup.
 * After a reload, after Back from a details page and after the details
 * page's close button, all of it is back: view, checkboxes, search term and
 * results (from the session cache, with no new request), popup. A plain
 * navigation to the home page (the logo) starts at the default view.
 *
 * Privacy, checked at the end of the whole session: no cookie (document and
 * browser context), nothing in localStorage (and old search cache entries
 * there are removed), only this site's three sessionStorage key families
 * (home view, search cache, the welcome card's seen flag), no
 * query or hash in any URL, no history state.
 *
 * Local only: `bundle exec rake build:site`, then `npm run test:browser`.
 */

const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { ORIGIN, SITE, assertSiteBuilt, serveSite } = require('./site-from-disk');

assertSiteBuilt();

test.use({ viewport: { width: 1280, height: 800 } });

async function routeSearch(context, counter) {
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, OPTIONS' };
  await context.route('https://search.paddelbuch.invalid/**', route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors, body: '' });
    counter.n++;
    const url = new URL(route.request().url());
    const q = (url.searchParams.get('q') || '').toLowerCase();
    const spots = JSON.parse(fs.readFileSync(path.join(SITE, 'api', 'spots-de.json'), 'utf-8'));
    const hits = spots.filter(s => !s.rejected && s.name.toLowerCase().includes(q))
      .map((s, i) => ({ slug: s.slug, name: s.name, location: s.location, score: 1 - i / 1000 }));
    return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify(hits) });
  });
}

async function homeReady(page) {
  await expect.poll(() => page.evaluate(() => window.PaddelbuchMarkerRegistry && window.PaddelbuchMarkerRegistry.size())).toBeGreaterThan(0);
}

async function readState(page) {
  return page.evaluate(() => {
    const map = window.paddelbuchMap;
    const c = map.getCenter();
    const popup = map._popup && map.hasLayer(map._popup) ? map._popup.getElement().querySelector('h2').textContent : null;
    return {
      lat: Math.round(c.lat * 1e4) / 1e4,
      lng: Math.round(c.lng * 1e4) / 1e4,
      zoom: map.getZoom(),
      off: Array.from(document.querySelectorAll('.filter-panel input[data-dimension]')).filter(i => !i.checked).map(i => i.getAttribute('data-slug')),
      noEntry: document.querySelector('.filter-panel input[data-layer="noEntry"]').checked,
      search: document.getElementById('spot-search-input').value,
      paneOpen: !document.getElementById('search-results-pane').hidden,
      popup
    };
  });
}

// The centre is stored to 5 decimals and Leaflet pans in whole pixels, so
// it comes back within about a pixel; everything else exactly.
function expectSameState(actual, expected) {
  expect(Math.abs(actual.lat - expected.lat)).toBeLessThan(0.002);
  expect(Math.abs(actual.lng - expected.lng)).toBeLessThan(0.002);
  const strip = s => Object.assign({}, s, { lat: 0, lng: 0 });
  expect(strip(actual)).toEqual(strip(expected));
}

async function privacyCheck(page, context) {
  const r = await page.evaluate(() => ({
    cookie: document.cookie,
    local: localStorage.length,
    session: Object.keys(sessionStorage),
    search: location.search,
    hash: location.hash,
    state: history.state
  }));
  expect(r.cookie).toBe('');
  expect(r.local).toBe(0);
  for (const k of r.session) expect(k).toMatch(/^(pbhomeview:v2:(state|restore)|pbsearch:v2:|pbwelcome:v1:seen$)/);
  expect(r.search).toBe('');
  expect(r.hash).toBe('');
  expect(r.state).toBeNull();
  expect(await context.cookies()).toEqual([]);
}

test('state survives reload, Back and the close button; the logo starts fresh; nothing leaks', async ({ page, context }) => {
  test.setTimeout(90000);
  await serveSite(context);
  const requests = { n: 0 };
  await routeSearch(context, requests);
  const urls = [];
  page.on('framenavigated', f => { if (f === page.mainFrame()) urls.push(f.url()); });

  // Old storage this site once wrote (search cache in localStorage, the v1
  // view key), removed on the next home load.
  await page.goto(ORIGIN + '/', { waitUntil: 'load' });
  await page.evaluate(() => {
    localStorage.setItem('pbsearch:v1:old:https://x', '{"s":[],"l":[],"t":1}');
    localStorage.setItem('pbsearch:v2:old:https://y', '{"s":[],"l":[],"t":1}');
    sessionStorage.setItem('pbhomeview:v1:view', '{"lat":46.9,"lng":7.4,"zoom":12}');
  });
  await page.goto(ORIGIN + '/', { waitUntil: 'load' });
  await homeReady(page);
  await page.locator('#spot-search-input').fill('x');
  await expect.poll(() => page.evaluate(() => localStorage.length), { timeout: 10000 }).toBe(0);
  expect(await page.evaluate(() => sessionStorage.getItem('pbhomeview:v1:view'))).toBeNull();
  await page.locator('#spot-search-input').fill('');

  // Set up a state.
  await page.click('.filter-panel-toggle');
  await page.locator('.filter-panel input[data-dimension="spotType"][data-slug="rasthalte"]').uncheck();
  await page.locator('.filter-panel input[data-layer="noEntry"]').check();
  await page.click('.filter-panel-toggle');
  await page.locator('#spot-search-input').fill('Bootsrampe');
  await expect(page.locator('#search-results-pane')).toBeVisible({ timeout: 10000 });
  await expect.poll(() => page.locator('#search-results-pane .search-result').count()).toBeGreaterThan(3);
  await page.locator('#search-results-pane .search-result-name').nth(1).click();
  await expect(page.locator('.leaflet-popup-content h2')).toBeVisible();
  await page.waitForTimeout(600);
  const before = await readState(page);
  expect(before.popup).not.toBeNull();
  expect(before.off).toEqual(['rasthalte']);
  expect(before.noEntry).toBe(true);
  const searches = requests.n;

  // 1. Reload.
  await page.reload({ waitUntil: 'load' });
  await homeReady(page);
  await expect.poll(() => readState(page).then(s => s.popup), { timeout: 10000 }).toBe(before.popup);
  expectSameState(await readState(page), before);
  expect(requests.n).toBe(searches);

  // 2. To the details page through the popup, then Back.
  await page.locator('.leaflet-popup-content a.popup-btn-right').click();
  await page.waitForURL(/\/einstiegsorte\//);
  await page.goBack({ waitUntil: 'load' });
  await homeReady(page);
  await expect.poll(() => readState(page).then(s => s.popup), { timeout: 10000 }).toBe(before.popup);
  expectSameState(await readState(page), before);

  // 3. To the details page again, then its close button (X).
  await page.locator('.leaflet-popup-content a.popup-btn-right').click();
  await page.waitForURL(/\/einstiegsorte\//);
  await privacyCheck(page, context);
  await page.locator('.detail-close-btn').click();
  await page.waitForURL(ORIGIN + '/');
  await homeReady(page);
  await expect.poll(() => readState(page).then(s => s.popup), { timeout: 10000 }).toBe(before.popup);
  expectSameState(await readState(page), before);
  expect(requests.n).toBe(searches);
  await privacyCheck(page, context);

  // 4. The logo: a plain navigation, the default view.
  await page.locator('.navbar-brand').click();
  await page.waitForURL(ORIGIN + '/');
  await homeReady(page);
  await page.waitForTimeout(800);
  const fresh = await readState(page);
  expect(fresh.zoom).toBe(8);
  expect(fresh.off).toEqual([]);
  expect(fresh.search).toBe('');
  expect(fresh.popup).toBeNull();

  await privacyCheck(page, context);
  for (const u of urls) {
    const parsed = new URL(u);
    expect(parsed.search).toBe('');
    expect(parsed.hash).toBe('');
  }
});
