/**
 * Where the map keyboard hint sits, in a real browser, on every map type
 * (home with and without search, spot detail page, dashboard) at 1280x800
 * and 390x844, with the filter panel and the search results pane closed and
 * open.
 *
 * - Closed (and on phones with the filter sheet or results pane open): the
 *   hint's top edge is 10 px below the lowest top-left control and its left
 *   edge lines up with them; with no top-left control (dashboards) it sits
 *   10 px in from the map's top-left corner.
 * - Filter panel open on wider screens: the panel can fill the map's
 *   height, so the hint sits beside it at the top, 10 px right of the
 *   rightmost top-left control (_filter-panel.scss).
 * - Always: inside the map, and overlapping no top-left control, the phone
 *   filter sheet or the results pane.
 *
 * PR #187 regression: the corner holding the filter panel became full
 * height, and the home map's wrapping flex row shared that height out
 * between its lines, so the hint showed in the middle of the map's left
 * edge. The old check (top >= controls bottom) passed anyway.
 *
 * Local only: build with SEARCH_API_ENDPOINT set (any value, for example
 * https://search.paddelbuch.invalid), then `npm run test:browser`. Without it
 * the home-with-search cases are skipped.
 */

const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { ORIGIN, SITE, assertSiteBuilt, serveSite, skipWelcomeCard } = require('./site-from-disk');

assertSiteBuilt();

const VIEWPORTS = { desktop: { width: 1280, height: 800 }, phone: { width: 390, height: 844 } };
const MAPS = [
  { name: 'home', url: '/', sel: '#map' },
  { name: 'home without search', url: '/', sel: '#map', noSearch: true },
  { name: 'spot detail page', url: '/einstiegsorte/gottlieben-bootsrampe/', sel: '#spot-map' },
  { name: 'dashboard', url: '/offene-daten/datenqualitaet/', sel: '#dashboard-map' }
];
const GAP = 10; // Leaflet's control margin, which the hint keeps.
const TOLERANCE = 3;
const HAS_SEARCH = fs.readFileSync(path.join(SITE, 'index.html'), 'utf-8').includes('id="semantic-search-config"');

async function routeSearch(context) {
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, OPTIONS' };
  await context.route('https://search.paddelbuch.invalid/**', route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors, body: '' });
    const url = new URL(route.request().url());
    const q = (url.searchParams.get('q') || '').toLowerCase();
    const spots = JSON.parse(fs.readFileSync(path.join(SITE, 'api', `spots-${url.searchParams.get('locale')}.json`), 'utf-8'));
    const hits = spots.filter(s => !s.rejected && s.name.toLowerCase().includes(q))
      .map((s, i) => ({ slug: s.slug, name: s.name, location: s.location, score: 1 - i / 1000 }));
    return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify(hits) });
  });
}

async function openMap(page, context, map) {
  await serveSite(context);
  // The hint below the open welcome card: map-overlay-layout.browser.spec.js.
  await skipWelcomeCard(context);
  await routeSearch(context);
  if (map.noSearch) {
    await page.route(ORIGIN + '/', route => route.fulfill({
      status: 200, contentType: 'text/html',
      body: fs.readFileSync(path.join(SITE, 'index.html'), 'utf-8')
        .replace(/<script type="application\/json" id="semantic-search-config">[\s\S]*?<\/script>/, '')
    }));
  }
  await page.goto(ORIGIN + map.url, { waitUntil: 'load' });
  await page.waitForSelector(map.sel + '.leaflet-container', { state: 'attached' });
  // The dashboard page opens on its statistics tab; the map shows on the next one.
  if (map.sel === '#dashboard-map') await page.locator('.dashboard-switcher-btn').nth(1).click();
  await expect(page.locator(map.sel)).toBeVisible();
}

// Keyboard focus on the map: focus, then a key press on it (map-a11y.js).
async function keyboardFocusMap(page, sel) {
  await page.locator(sel).focus();
  await page.keyboard.press('Shift');
  await expect(page.locator(sel + ' .map-keyboard-hint')).toBeVisible();
}

const geometry = (page, sel) => page.evaluate(s => {
  const rect = el => { const r = el.getBoundingClientRect(); return { top: r.top, left: r.left, bottom: r.bottom, right: r.right, width: r.width, height: r.height }; };
  const visible = el => { const r = el.getBoundingClientRect(); return getComputedStyle(el).display !== 'none' && r.width > 0 && r.height > 0; };
  const controls = Array.prototype.filter.call(
    document.querySelectorAll(s + ' .leaflet-top.leaflet-left > .leaflet-control'), visible).map(rect);
  const others = Array.prototype.filter.call(
    document.querySelectorAll(s + ' .filter-panel.expanded .filter-panel-content, .search-results-pane'), visible).map(rect);
  return { hint: rect(document.querySelector(s + ' .map-keyboard-hint-text')), map: rect(document.querySelector(s)), controls, others };
}, sel);

const overlaps = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

function expectClear(geo) {
  // Inside the map (the map clips its corners) and over nothing else.
  expect(geo.hint.top).toBeGreaterThanOrEqual(geo.map.top);
  expect(geo.hint.left).toBeGreaterThanOrEqual(geo.map.left);
  expect(geo.hint.bottom).toBeLessThanOrEqual(geo.map.bottom);
  expect(geo.hint.right).toBeLessThanOrEqual(geo.map.right);
  for (const r of geo.controls.concat(geo.others)) expect(overlaps(geo.hint, r)).toBe(false);
}

// Below the top-left controls, left-aligned with them; the map corner when
// there are none.
function expectBelowControls(geo) {
  if (geo.controls.length === 0) {
    expect(Math.abs(geo.hint.top - (geo.map.top + GAP))).toBeLessThanOrEqual(TOLERANCE);
    expect(Math.abs(geo.hint.left - (geo.map.left + GAP))).toBeLessThanOrEqual(TOLERANCE);
  } else {
    const lowest = Math.max(...geo.controls.map(c => c.bottom));
    const left = Math.min(...geo.controls.map(c => c.left));
    expect(Math.abs(geo.hint.top - (lowest + GAP))).toBeLessThanOrEqual(TOLERANCE);
    expect(Math.abs(geo.hint.left - left)).toBeLessThanOrEqual(TOLERANCE);
  }
  expectClear(geo);
}

for (const [vpName, viewport] of Object.entries(VIEWPORTS)) {
  for (const map of MAPS) {
    const needsSearch = map.name === 'home';

    test(`keyboard hint (${map.name}, ${vpName}): below the top-left controls`, async ({ page, context }) => {
      test.skip(needsSearch && !HAS_SEARCH, 'site built without SEARCH_API_ENDPOINT: no search box');
      await page.setViewportSize(viewport);
      await openMap(page, context, map);
      await keyboardFocusMap(page, map.sel);
      expectBelowControls(await geometry(page, map.sel));
    });

    if (map.sel === '#dashboard-map') continue; // no filter panel

    test(`keyboard hint (${map.name}, ${vpName}): filter panel open`, async ({ page, context }) => {
      test.skip(needsSearch && !HAS_SEARCH, 'site built without SEARCH_API_ENDPOINT: no search box');
      await page.setViewportSize(viewport);
      await openMap(page, context, map);
      await page.locator(map.sel + ' .filter-panel-toggle').click();
      await expect(page.locator(map.sel + ' .filter-panel')).toHaveClass(/expanded/);
      await keyboardFocusMap(page, map.sel);
      const geo = await geometry(page, map.sel);
      if (vpName === 'phone') {
        // The sheet opens at the bottom; the hint stays below the controls.
        expect(geo.others.length).toBe(1);
        expectBelowControls(geo);
      } else {
        // Beside the panel at the top, right of the rightmost control.
        const top = Math.min(...geo.controls.map(c => c.top));
        const right = Math.max(...geo.controls.map(c => c.right));
        expect(Math.abs(geo.hint.top - top)).toBeLessThanOrEqual(TOLERANCE);
        expect(Math.abs(geo.hint.left - (right + GAP))).toBeLessThanOrEqual(TOLERANCE);
        expectClear(geo);
      }
    });
  }

  test(`keyboard hint (home, ${vpName}): search results pane open, then the filter panel too`, async ({ page, context }) => {
    test.skip(!HAS_SEARCH, 'site built without SEARCH_API_ENDPOINT: no search box');
    await page.setViewportSize(viewport);
    await openMap(page, context, MAPS[0]);
    await page.locator('#spot-search-input').fill('Bootsrampe');
    await expect(page.locator('#search-results-pane')).toBeVisible({ timeout: 10000 });
    await keyboardFocusMap(page, '#map');
    expectBelowControls(await geometry(page, '#map'));

    await page.locator('#map .filter-panel-toggle').click();
    await keyboardFocusMap(page, '#map');
    const geo = await geometry(page, '#map');
    if (vpName === 'phone') {
      // The pane closes while the sheet is open (search-results.js).
      await expect(page.locator('#search-results-pane')).toBeHidden();
      expectBelowControls(geo);
    } else {
      const right = Math.max(...geo.controls.map(c => c.right));
      expect(Math.abs(geo.hint.left - (right + GAP))).toBeLessThanOrEqual(TOLERANCE);
      expectClear(geo);
    }
  });
}
