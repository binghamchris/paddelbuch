/**
 * Keyboard and screen-reader access to the maps, in a real browser
 * (UX findings C01 to C04).
 *
 * - Home: the search box and filter button are a few Tab presses from page
 *   load (they were 643/644), markers are not tab stops and have names.
 * - Skip links are hidden until focused and move focus to their target.
 * - The markers-in-view list is hidden until it has keyboard focus; an entry
 *   opens the popup, focus moves into it, Escape closes it and focus returns.
 * - Escape closes the filter panel and returns focus to its toggle.
 * - A mouse click on a marker leaves focus alone (no ring for mouse users).
 * - axe-core finds no serious or critical violation on home and a spot page.
 *
 * Local only: build the site with SEARCH_API_ENDPOINT set (any value, for
 * example https://search.paddelbuch.invalid) so the search box renders, then
 * `npm run test:browser`. Without it the search checks are skipped.
 */

const path = require('path');
const { test, expect } = require('@playwright/test');
const { ORIGIN, assertSiteBuilt, serveSite } = require('./site-from-disk');

assertSiteBuilt();

const AXE = path.join(__dirname, '..', '..', 'node_modules', 'axe-core', 'axe.min.js');
const SPOT_PAGE = '/einstiegsorte/gottlieben-bootsrampe/';

test.beforeEach(async ({ context, page }) => {
  await serveSite(context);
  await page.setViewportSize({ width: 1280, height: 800 });
});

async function openHome(page) {
  await page.goto(ORIGIN + '/', { waitUntil: 'load' });
  await page.waitForFunction(() => window.PaddelbuchMarkerRegistry && window.PaddelbuchMarkerRegistry.size() > 0,
    null, { timeout: 30000 });
  let last = -1;
  for (let i = 0; i < 20; i++) {
    const n = await page.evaluate(() => document.querySelectorAll('.leaflet-marker-icon').length);
    if (n === last) break;
    last = n;
    await page.waitForTimeout(700);
  }
}

// Presses Tab until `selector` has focus; returns the number of presses.
async function tabsTo(page, selector, max) {
  for (let i = 1; i <= max; i++) {
    await page.keyboard.press('Tab');
    if (await page.evaluate(s => !!document.activeElement && document.activeElement.matches(s), selector)) return i;
  }
  return -1;
}

const box = (page, sel) => page.locator(sel).first().evaluate(el => {
  const r = el.getBoundingClientRect();
  return { w: r.width, h: r.height };
});

test('home: search and filter are a few Tab presses away; markers are named and not tab stops', async ({ page }) => {
  await openHome(page);
  const markers = await page.$$eval('.leaflet-marker-icon', els => els.map(el => ({
    tabindex: el.getAttribute('tabindex'),
    role: el.getAttribute('role'),
    name: el.getAttribute('alt') || el.getAttribute('aria-label') ||
      ((el.querySelector('[aria-label]') || {}).getAttribute ? el.querySelector('[aria-label]').getAttribute('aria-label') : '')
  })));
  expect(markers.length).toBeGreaterThan(0);
  expect(markers.filter(m => m.tabindex !== null)).toEqual([]);
  expect(markers.filter(m => m.role === 'button')).toEqual([]);
  expect(markers.filter(m => !m.name || m.name === 'Marker')).toEqual([]);

  // One spot, one marker: the registry and the marker pane agree (no clustering).
  const counts = await page.evaluate(() => {
    let onMap = 0;
    window.PaddelbuchMarkerRegistry.forEach((slug, marker) => { if (window.paddelbuchMap.hasLayer(marker)) onMap++; });
    return { registryOnMap: onMap, pane: document.querySelectorAll('.leaflet-marker-pane > .leaflet-marker-icon').length,
      noticesOnMap: window.paddelbuchLayerGroups.eventNotices.getLayers().filter(l => l instanceof L.Marker).length };
  });
  expect(counts.pane).toBe(counts.registryOnMap + counts.noticesOnMap);

  await page.locator('body').focus();
  const toFilter = await tabsTo(page, '.filter-panel-toggle', 30);
  console.log('Tab presses from load to the filter button: ' + toFilter);
  expect(toFilter).toBeGreaterThan(0);
  expect(toFilter).toBeLessThanOrEqual(12);

  const hasSearch = await page.locator('#spot-search-input').count();
  test.skip(!hasSearch, 'site built without SEARCH_API_ENDPOINT: no search box');
  await page.reload({ waitUntil: 'load' });
  const toSearch = await tabsTo(page, '#spot-search-input', 30);
  console.log('Tab presses from load to the search box: ' + toSearch);
  expect(toSearch).toBeGreaterThan(0);
  expect(toSearch).toBeLessThanOrEqual(12);
});

test('home: the skip link is hidden until focused and jumps to the search box', async ({ page }) => {
  await openHome(page);
  test.skip(!(await page.locator('#spot-search-input').count()), 'no search box in this build');
  expect((await box(page, '.skip-link')).w).toBeLessThanOrEqual(1);
  await page.keyboard.press('Tab');
  await expect(page.locator('.skip-link')).toBeFocused();
  expect((await box(page, '.skip-link')).w).toBeGreaterThan(20);
  await page.keyboard.press('Enter');
  await expect(page.locator('#spot-search-input')).toBeFocused();
  expect(new URL(page.url()).hash).toBe('');
});

test('detail page: the skip link jumps to the details pane; the map is a region', async ({ page }) => {
  await page.goto(ORIGIN + SPOT_PAGE, { waitUntil: 'load' });
  await expect(page.locator('#spot-map')).toHaveAttribute('role', 'region');
  await page.keyboard.press('Tab');
  await expect(page.locator('.skip-link')).toBeFocused();
  await expect(page.locator('.skip-link')).toHaveText('Zu den Details springen');
  await page.keyboard.press('Enter');
  await expect(page.locator('#detail-pane')).toBeFocused();
});

test('markers-in-view list: hidden until focused; entry opens popup with focus; Escape returns', async ({ page }) => {
  await openHome(page);
  await page.evaluate(() => window.paddelbuchMap.setView([47.66, 9.18], 13, { animate: false }));
  await page.waitForTimeout(1500);

  expect((await box(page, '.markers-in-view')).w).toBeLessThanOrEqual(1);
  const toList = await tabsTo(page, '.markers-in-view-toggle', 40);
  expect(toList).toBeGreaterThan(0);
  expect((await box(page, '.markers-in-view')).w).toBeGreaterThan(100);
  await expect(page.locator('.markers-in-view-toggle')).toHaveText(/Orte im Kartenausschnitt \(\d+\)/);

  await page.keyboard.press('Enter');
  await expect(page.locator('.markers-in-view-toggle')).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Tab');
  const item = page.locator('.markers-in-view-item').first();
  await expect(item).toBeFocused();
  const key = await item.getAttribute('data-pb-focus-key');

  await page.keyboard.press('Enter');
  await page.waitForSelector('.leaflet-popup-content');
  await expect(page.locator('.leaflet-popup .popup-title .h1')).toBeFocused();
  expect(await page.evaluate(() => document.querySelector('.leaflet-popup .popup-title .h1').tagName)).toBe('H2');
  // One tab stop per action: Tab from the title reaches a link, never a nested pair.
  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => document.activeElement.closest('button') === null)).toBe(true);

  await page.keyboard.press('Escape');
  await expect(page.locator('.leaflet-popup')).toHaveCount(0);
  expect(await page.evaluate(() => document.activeElement.getAttribute('data-pb-focus-key'))).toBe(key);
  // Leaving the list hides it again.
  await page.keyboard.press('Shift+Tab');
  await page.locator('body').focus();
  await page.evaluate(() => document.activeElement.blur());
  expect((await box(page, '.markers-in-view')).w).toBeLessThanOrEqual(1);
});

test('filter panel: Escape closes it and focus returns to the toggle', async ({ page }) => {
  await openHome(page);
  await tabsTo(page, '.filter-panel-toggle', 30);
  await page.keyboard.press('Enter');
  await expect(page.locator('.filter-panel-toggle')).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Escape');
  await expect(page.locator('.filter-panel-toggle')).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('.filter-panel-toggle')).toBeFocused();
});

test('a mouse click on a marker opens its popup and leaves focus outside it', async ({ page }) => {
  await openHome(page);
  await page.evaluate(() => window.paddelbuchMap.setView([47.66, 9.18], 13, { animate: false }));
  await page.waitForTimeout(1500);
  // The marker with a popup nearest the map centre, clear of the controls.
  const pt = await page.evaluate(() => {
    const m = window.paddelbuchMap; const c = m.getCenter(); let best = null, bd = Infinity;
    m.eachLayer(l => {
      if (!l.getLatLng || !l._icon || !l.getPopup || !l.getPopup()) return;
      const d = l.getLatLng().distanceTo(c);
      if (d < bd) { bd = d; best = l; }
    });
    const r = best._icon.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  await page.mouse.click(pt.x, pt.y);
  await page.waitForSelector('.leaflet-popup-content');
  expect(await page.evaluate(() => !!document.activeElement.closest('.leaflet-popup'))).toBe(false);
});

for (const url of ['/', SPOT_PAGE]) {
  test(`axe-core: no serious or critical violations on ${url}`, async ({ page }) => {
    if (url === '/') await openHome(page); else await page.goto(ORIGIN + url, { waitUntil: 'load' });
    await page.addScriptTag({ path: AXE });
    const violations = await page.evaluate(async () => {
      const r = await window.axe.run(document, { resultTypes: ['violations'] });
      return r.violations.map(v => ({ id: v.id, impact: v.impact, nodes: v.nodes.length }));
    });
    console.log(url + ' axe violations: ' + JSON.stringify(violations));
    expect(violations.filter(v => v.id === 'nested-interactive')).toEqual([]);
    expect(violations.filter(v => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);
  });
}
