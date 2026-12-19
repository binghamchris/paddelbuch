/**
 * Keyboard and screen-reader access to the maps, in a real browser
 * (UX findings C01 to C04).
 *
 * - Home: the search box and filter button are a few Tab presses from page
 *   load (they were 643/644), markers are not tab stops and have names.
 * - Skip links are hidden until focused and move focus to their target.
 * - The markers-in-view list is hidden until it has keyboard focus; an entry
 *   opens the popup with focus on 'Weitere Details', Tab goes on to
 *   'Route planen', Escape closes it and focus returns to the entry.
 * - Items in view: obstacles and notices are listed with spots, and the
 *   list follows the layer toggles, the zoom-12 rule and the search.
 * - Tab order: the list toggle is the stop straight after the search box
 *   (case 1), after the filter button when there is no search box (case 2:
 *   home without search, detail pages), first in the map when there is
 *   neither (case 3: dashboards); zoom, locate and attribution come after it.
 * - Escape closes the filter panel and returns focus to its toggle.
 * - The search box's central notice (no results, search unavailable) is,
 *   while shown, the tab stop after the clear button; hidden, it is none.
 * - The map itself shows a square two-tone ring inside its edge on keyboard
 *   focus (home, detail page, dashboard), and none after a mouse click.
 * - The keyboard hint shows only while the map has keyboard focus, sits below
 *   the top-left controls, and each key it lists works.
 * - Keyboard zoom: + and - zoom exactly one level by the typed character, as
 *   Swiss (Shift+1), US (Shift+=) and numpad keys send it; '6' and Ctrl++ do
 *   not zoom; arrow keys still pan; + typed in the search box does not zoom.
 * - Keyboard focus rings: the filter button shows one on keyboard focus and
 *   none after a mouse click; popup action links get a square ring drawn
 *   inside the link, visible on all four sides.
 * - A mouse click on a marker leaves focus alone (no ring for mouse users).
 * - axe-core finds no serious or critical violation on home and a spot page.
 *
 * Local only: build the site with SEARCH_API_ENDPOINT set (any value, for
 * example https://search.paddelbuch.invalid) so the search box renders, then
 * `npm run test:browser`. Without it the search checks are skipped.
 */

const path = require('path');
const { test, expect } = require('@playwright/test');
const { ORIGIN, assertSiteBuilt, serveSite, skipWelcomeCard } = require('./site-from-disk');

assertSiteBuilt();

const AXE = path.join(__dirname, '..', '..', 'node_modules', 'axe-core', 'axe.min.js');
const SPOT_PAGE = '/einstiegsorte/gottlieben-bootsrampe/';

test.beforeEach(async ({ context, page }) => {
  await serveSite(context);
  // The tab order with the welcome card open: home-welcome.browser.spec.js.
  await skipWelcomeCard(context);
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

// A short name for the focused element, for the logged tab sequence.
const describeFocus = (page) => page.evaluate(() => {
  const el = document.activeElement;
  if (!el || el === document.body) return 'body';
  const name = (el.getAttribute('aria-label') || el.getAttribute('title') || el.getAttribute('placeholder') ||
    el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 40);
  const cls = typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/)[0] : '';
  return el.tagName.toLowerCase() + (el.id ? '#' + el.id : cls) + (name ? ' "' + name + '"' : '');
});

// Tabs `count` times from the current focus; returns each stop as
// { name, toggle, attribution, inMap }.
async function tabSequence(page, count) {
  const stops = [];
  for (let i = 0; i < count; i++) {
    await page.keyboard.press('Tab');
    const info = await page.evaluate(() => {
      const el = document.activeElement;
      return {
        toggle: !!el && el.matches('.markers-in-view-toggle'),
        attribution: !!el && !!el.closest('.leaflet-control-attribution'),
        inMap: !!el && !!el.closest('.leaflet-container')
      };
    });
    stops.push(Object.assign({ name: await describeFocus(page) }, info));
  }
  return stops;
}

// The search-disabled home page: what a build with SEARCH_DISABLED=true or
// without SEARCH_API_ENDPOINT renders. Those builds leave out the two blocks
// gated by site.search_enabled (the search config JSON in map-init.html and
// the home skip link in skip-links.html), so removing them from the built
// page gives the same markup without a second build.
async function serveHomeWithoutSearch(page) {
  await page.route(ORIGIN + '/', async route => {
    const fs = require('fs');
    let html = fs.readFileSync(path.join(__dirname, '..', '..', '_site', 'index.html'), 'utf-8');
    html = html
      .replace(/<script type="application\/json" id="semantic-search-config">[\s\S]*?<\/script>/, '')
      .replace(/<a class="skip-link[^"]*" href="#spot-search-input">[\s\S]*?<\/a>/, '')
      .replace(/<script src="[^"]*skip-links\.js"[^>]*><\/script>/, '');
    await route.fulfill({ status: 200, contentType: 'text/html', body: html });
  });
}

test('tab order, case 1: search box, then the spots list, then zoom, locate and attribution', async ({ page }) => {
  await openHome(page);
  test.skip(!(await page.locator('#spot-search-input').count()), 'no search box in this build');
  await page.locator('body').focus();
  expect(await tabsTo(page, '.filter-panel-toggle', 30)).toBeGreaterThan(0);
  await page.keyboard.press('Tab');
  await expect(page.locator('#spot-search-input')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.locator('.markers-in-view-toggle')).toBeFocused();

  // The whole sequence from page load, for the record.
  await page.reload({ waitUntil: 'load' });
  await page.locator('body').focus();
  const stops = await tabSequence(page, 20);
  console.log('Home tab sequence (case 1):\n' + stops.map((s, i) => '  ' + (i + 1) + '. ' + s.name).join('\n'));
  const at = stops.findIndex(s => s.toggle);
  expect(at).toBeGreaterThan(0);
  expect(stops[at - 1].name).toMatch(/^input#spot-search-input/);
  expect(stops[at - 2].name).toMatch(/^button\.filter-panel-toggle/);
  const firstAttribution = stops.findIndex(s => s.attribution);
  expect(firstAttribution).toBeGreaterThan(at);
  // In the map before the list: only the map region itself, the filter button and the search box.
  expect(stops.slice(0, at).filter(s => s.inMap).map(s => s.name.split(' ')[0]))
    .toEqual(['div#map', 'button.filter-panel-toggle', 'input#spot-search-input']);
});

test('tab order, case 2: without a search box the spots list follows the filter button', async ({ page }) => {
  await serveHomeWithoutSearch(page);
  await openHome(page);
  await expect(page.locator('#spot-search-input')).toHaveCount(0);
  await expect(page.locator('.skip-link')).toHaveCount(0);
  await page.locator('body').focus();
  const stops = await tabSequence(page, 20);
  console.log('Home tab sequence (case 2, no search):\n' + stops.map((s, i) => '  ' + (i + 1) + '. ' + s.name).join('\n'));
  const at = stops.findIndex(s => s.toggle);
  expect(at).toBeGreaterThan(0);
  expect(stops[at - 1].name).toMatch(/^button\.filter-panel-toggle/);
  expect(stops.findIndex(s => s.attribution)).toBeGreaterThan(at);
});

test('tab order, case 2: on a detail page the spots list follows the filter button', async ({ page }) => {
  await page.goto(ORIGIN + SPOT_PAGE, { waitUntil: 'load' });
  await page.waitForSelector('#spot-map .filter-panel-toggle');
  await page.locator('#spot-map .filter-panel-toggle').focus();
  await page.keyboard.press('Tab');
  await expect(page.locator('#spot-map .markers-in-view-toggle')).toBeFocused();
});

test('tab order, case 3: on the dashboard map the spots list is the first stop in the map', async ({ page }) => {
  // A map tab: on Statistics, the default, the map box is hidden (WP5).
  await page.goto(ORIGIN + '/offene-daten/datenqualitaet/#hindernis-portage', { waitUntil: 'load' });
  await page.waitForSelector('#dashboard-map .markers-in-view-toggle', { state: 'attached' });
  const firstInMap = await page.evaluate(() => {
    const sel = 'a[href], button, input, select, textarea, [tabindex]';
    const all = Array.prototype.filter.call(document.querySelectorAll('#dashboard-map ' + sel.split(', ').join(', #dashboard-map ')),
      el => el.getAttribute('tabindex') !== '-1' && !el.closest('[hidden]') && !el.disabled);
    return all.length ? all[0].className : null;
  });
  expect(firstInMap).toBe('markers-in-view-toggle');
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
  await expect(page.locator('.markers-in-view-toggle')).toHaveText(/Eintr\u00e4ge im Kartenausschnitt \(\d+\)/);

  await page.keyboard.press('Enter');
  await expect(page.locator('.markers-in-view-toggle')).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Tab');
  const item = page.locator('.markers-in-view-item').first();
  await expect(item).toBeFocused();
  const key = await item.getAttribute('data-pb-focus-key');

  // Record what analytics would see: Tinylytics counts clicks on the element
  // carrying data-tinylytics-event, and Enter on a link is such a click. The
  // navigation itself is cancelled so the test stays on the page.
  await page.evaluate(() => {
    window.__pbEvents = [];
    document.addEventListener('click', (e) => {
      const el = e.target.closest && e.target.closest('[data-tinylytics-event]');
      if (el && el.closest('.leaflet-popup')) {
        window.__pbEvents.push(el.getAttribute('data-tinylytics-event') + '=' + el.getAttribute('data-tinylytics-event-value'));
        e.preventDefault();
      }
    }, true);
  });

  await page.keyboard.press('Enter');
  await page.waitForSelector('.leaflet-popup-content');
  expect(await page.evaluate(() => document.querySelector('.leaflet-popup .popup-title .h1').tagName)).toBe('H2');
  // Initial focus: the primary action, 'Weitere Details', never the heading.
  const details = page.locator('.leaflet-popup-content a.popup-btn-right');
  await expect(details).toBeFocused();
  await expect(details).toHaveText('Weitere Details');
  await expect(page.locator('.leaflet-popup .popup-title .h1')).not.toHaveAttribute('tabindex', /.*/);
  const slug = await details.getAttribute('data-tinylytics-event-value');
  await page.keyboard.press('Enter');
  const navigate = page.locator('.leaflet-popup-content a.popup-btn:not(.popup-btn-right)');
  if (await navigate.count()) {
    // Next stop: 'Route planen', then the close button; Shift+Tab reverses.
    await page.keyboard.press('Tab');
    await expect(navigate).toBeFocused();
    await expect(navigate).toHaveText('Route planen');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Tab');
    await expect(page.locator('.leaflet-popup-close-button')).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(navigate).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(details).toBeFocused();
    expect(await page.evaluate(() => window.__pbEvents)).toEqual(['popup.details=' + slug, 'popup.navigate=' + slug]);
    // The buttons are where they always were: Navigate left, Details right, one row.
    // Both boxes in one synchronous read: two boundingBox() calls can straddle
    // the popup's auto-pan animation and see the popup at different heights.
    const [nb, db] = await page.evaluate(() => {
      const c = document.querySelector('.leaflet-popup-content');
      return [c.querySelector('a.popup-btn:not(.popup-btn-right)'), c.querySelector('a.popup-btn-right')]
        .map((el) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y }; });
    });
    expect(nb.x).toBeLessThan(db.x);
    expect(Math.abs(nb.y - db.y)).toBeLessThanOrEqual(1);
  } else {
    expect(await page.evaluate(() => window.__pbEvents)).toEqual(['popup.details=' + slug]);
  }

  await page.keyboard.press('Escape');
  await expect(page.locator('.leaflet-popup')).toHaveCount(0);
  expect(await page.evaluate(() => document.activeElement.getAttribute('data-pb-focus-key'))).toBe(key);
  // Leaving the list hides it again.
  await page.keyboard.press('Shift+Tab');
  await page.locator('body').focus();
  await page.evaluate(() => document.activeElement.blur());
  expect((await box(page, '.markers-in-view')).w).toBeLessThanOrEqual(1);
});

// The markers-in-view entries, read straight from the list after a refresh.
async function listEntries(page) {
  await page.waitForTimeout(600); // the list refreshes 250 ms after a change
  return page.evaluate(() => {
    window.paddelbuchMap._pbMarkersInView.refresh();
    return Array.prototype.map.call(document.querySelectorAll('#map .markers-in-view-item'), b => b.textContent);
  });
}
const AARBERG = [47.0379, 7.2728]; // Aarberg Stauwehr (obstacle) on the Aare

test('items in view: obstacles listed type first, and they follow the obstacle toggle and the zoom-12 rule', async ({ page }) => {
  test.setTimeout(60000);
  await openHome(page);
  await page.evaluate(([lat, lng]) => window.paddelbuchMap.setView([lat, lng], 15, { animate: false }), AARBERG);
  await expect.poll(async () => (await listEntries(page)).filter(t => t.startsWith('Hindernis: ')).length, { timeout: 20000 })
    .toBeGreaterThan(0);
  const before = await listEntries(page);
  console.log('Items in view at Aarberg, zoom 15: ' + JSON.stringify(before));
  expect(before).toContain('Hindernis: Aarberg Stauwehr');
  await expect(page.locator('#map .markers-in-view-toggle')).toHaveText(/Eintr\u00e4ge im Kartenausschnitt \(\d+\)/);

  // The entry opens the obstacle's popup with focus on 'Weitere Details'.
  await tabsTo(page, '#map .markers-in-view-toggle', 40);
  await page.keyboard.press('Enter');
  const entry = page.locator('#map .markers-in-view-item', { hasText: 'Hindernis: Aarberg Stauwehr' });
  await entry.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.leaflet-popup-content a.popup-btn-right')).toBeFocused();
  await expect(page.locator('.leaflet-popup-content a.popup-btn-right')).toHaveAttribute('href', /\/hindernisse\/aarberg-stauwehr\/$/);
  await page.keyboard.press('Escape');
  await expect(entry).toBeFocused();
  await page.locator('body').focus();

  // Layer toggle off: no obstacles in the list.
  await page.locator('.filter-panel-toggle').click();
  await page.locator('input[data-layer="obstacles"]').click();
  expect((await listEntries(page)).filter(t => t.startsWith('Hindernis: '))).toEqual([]);
  await page.locator('input[data-layer="obstacles"]').click();
  expect(await listEntries(page)).toContain('Hindernis: Aarberg Stauwehr');
  await page.locator('.filter-panel-toggle').click();

  // Below zoom 12 the zoom layer manager takes obstacles off the map.
  await page.evaluate(([lat, lng]) => window.paddelbuchMap.setView([lat, lng], 11, { animate: false }), AARBERG);
  await page.waitForTimeout(800);
  expect((await listEntries(page)).filter(t => t.startsWith('Hindernis: '))).toEqual([]);
});

test('items in view: an active event notice is listed type first', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-12T12:00:00Z'));
  await openHome(page);
  await page.evaluate(() => window.paddelbuchMap.setView([47.41902, 8.27409], 14, { animate: false }));
  await expect.poll(async () => (await listEntries(page)).filter(t => t.startsWith('Gew\u00e4sserereignis: ')).length, { timeout: 20000 })
    .toBeGreaterThan(0);
});

test('items in view: a search narrows the spots in the list to its results', async ({ page }) => {
  test.setTimeout(60000);
  let slug = null;
  await routeSearch(page, (route, cors) => route.fulfill({ status: 200, headers: cors, contentType: 'application/json',
    body: JSON.stringify([{ slug }]) }));
  await openHome(page);
  test.skip(!(await page.locator('#spot-search-input').count()), 'no search box in this build');
  await page.evaluate(() => window.paddelbuchMap.setView([47.66, 9.18], 13, { animate: false }));
  await page.waitForTimeout(1500);
  const spotsBefore = (await listEntries(page)).filter(t => t.startsWith('Einstiegsort: '));
  expect(spotsBefore.length).toBeGreaterThan(1);
  // One spot in view becomes the whole search result: the one nearest the
  // map centre, so it stays in view when the results pane (C08) opens beside
  // the map and narrows it (the centre is kept).
  slug = await page.evaluate(() => {
    const m = window.paddelbuchMap; const b = m.getBounds(); const c = m.getCenter(); let found = null; let best = Infinity;
    window.PaddelbuchMarkerRegistry.forEach((s, marker) => {
      if (!m.hasLayer(marker) || !b.contains(marker.getLatLng())) return;
      const d = c.distanceTo(marker.getLatLng());
      if (d < best) { best = d; found = s; }
    });
    return found;
  });
  await page.locator('#spot-search-input').fill('bootsrampe');
  await expect.poll(async () => (await listEntries(page)).filter(t => t.startsWith('Einstiegsort: ')).length, { timeout: 20000 })
    .toBe(1);
});

// The element's computed focus ring: outline and box-shadow.
const ringStyle = (page, sel) => page.locator(sel).first().evaluate(el => {
  const cs = getComputedStyle(el);
  return { outline: cs.outlineStyle === 'none' ? '' : cs.outlineStyle + ' ' + cs.outlineWidth + ' ' + cs.outlineColor,
    outlineWidth: parseFloat(cs.outlineWidth) || 0, outlineOffset: parseFloat(cs.outlineOffset) || 0,
    boxShadow: cs.boxShadow === 'none' ? '' : cs.boxShadow, radius: cs.borderTopLeftRadius,
    radii: [cs.borderTopLeftRadius, cs.borderTopRightRadius, cs.borderBottomRightRadius, cs.borderBottomLeftRadius] };
});

// Share of ring-white (#ffffff) pixels along each edge of the element's
// screenshot, just inside it: where the two-tone ring's inner band is drawn.
async function ringWhiteBySide(page, locator) {
  const png = (await locator.screenshot({ animations: 'disabled' })).toString('base64');
  return page.evaluate(async (b64) => {
    const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    const x = c.getContext('2d'); x.drawImage(img, 0, 0);
    const d = x.getImageData(0, 0, img.width, img.height).data; const w = img.width, h = img.height;
    const white = (px, py) => { const p = (py * w + px) * 4; return d[p] === 255 && d[p + 1] === 255 && d[p + 2] === 255; };
    const band = (pts) => pts.filter(([px, py]) => white(px, py)).length / pts.length;
    const xs = [], ys = [];
    for (let i = 4; i < w - 4; i++) xs.push(i);
    for (let i = 4; i < h - 4; i++) ys.push(i);
    // The screenshot is cut on whole pixels, so try depths 1 to 5 from each
    // edge and keep the best (the inner band is 2-4 px in from the edge).
    const best = (f) => Math.max.apply(null, [1, 2, 3, 4, 5].map(f));
    return {
      top: best(k => band(xs.map(i => [i, k]))), bottom: best(k => band(xs.map(i => [i, h - 1 - k]))),
      left: best(k => band(ys.map(i => [k, i]))), right: best(k => band(ys.map(i => [w - 1 - k, i])))
    };
  }, png);
}

// Answers the search API (any request to the configured invalid host) with
// `handler`, after a CORS preflight the browser may send for the API key.
async function routeSearch(page, handler) {
  await page.route('https://search.paddelbuch.invalid/**', route => {
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, OPTIONS' };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors, body: '' });
    return handler(route, cors);
  });
}

// From the filter button, the next `n` tab stops as short names.
async function stopsAfterFilter(page, n) {
  await page.locator('.filter-panel-toggle').focus();
  const names = [];
  for (let i = 0; i < n; i++) {
    await page.keyboard.press('Tab');
    names.push(await page.evaluate(() => {
      const el = document.activeElement;
      return el.id || (typeof el.className === 'string' ? el.className.split(' ')[0] : el.tagName.toLowerCase());
    }));
  }
  return names;
}

for (const [label, handler, button] of [
  ['no results', (route, cors) => route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: '[]' }), /Suche l\u00f6schen|l\u00f6schen/i],
  ['search unavailable (network failure)', (route) => route.abort('failed'), null],
  ['search unavailable (HTTP 503)', (route, cors) => route.fulfill({ status: 503, headers: cors, contentType: 'application/json', body: '{"message":"Service Unavailable"}' }), null]
]) {
  test(`search notice, ${label}: it is the stop after the clear button, and gone from the tab order once hidden`, async ({ page }) => {
    test.setTimeout(60000);
    await routeSearch(page, handler);
    await openHome(page);
    test.skip(!(await page.locator('#spot-search-input').count()), 'no search box in this build');
    await page.locator('#spot-search-input').fill('zzzzqx');
    await expect(page.locator('.map-search-notice')).toBeVisible({ timeout: 30000 });
    await expect(page.locator('.map-search-notice-inner')).toHaveAttribute('role', 'status');
    await expect(page.locator('.map-search-notice-inner')).toHaveAttribute('aria-live', 'polite');
    if (button) await expect(page.locator('.map-search-notice-clear')).toHaveText(button);
    // Shown on screen where it always was: centred in the map.
    const pos = await page.evaluate(() => {
      const n = document.querySelector('.map-search-notice').getBoundingClientRect();
      const m = document.getElementById('map').getBoundingClientRect();
      return { dx: Math.abs((n.left + n.right) / 2 - (m.left + m.right) / 2), dy: Math.abs((n.top + n.bottom) / 2 - (m.top + m.bottom) / 2) };
    });
    expect(pos.dx).toBeLessThanOrEqual(1);
    expect(pos.dy).toBeLessThanOrEqual(1);

    const shown = await stopsAfterFilter(page, 4);
    console.log('Tab stops after the filter button, notice shown (' + label + '): ' + shown.join(', '));
    expect(shown).toEqual(['spot-search-input', 'search-box-clear', 'map-search-notice-clear', 'markers-in-view-toggle']);

    // Hide it: Escape in the search box clears the search and the notice.
    await page.locator('#spot-search-input').focus();
    await page.keyboard.press('Escape');
    await expect(page.locator('.map-search-notice')).toBeHidden();
    const hidden = await stopsAfterFilter(page, 2);
    console.log('Tab stops after the filter button, notice hidden: ' + hidden.join(', '));
    expect(hidden).toEqual(['spot-search-input', 'markers-in-view-toggle']);
  });
}

test('filter button: a visible ring on keyboard focus, none after a mouse click', async ({ page }) => {
  await openHome(page);
  await page.locator('body').focus();
  expect(await tabsTo(page, '.filter-panel-toggle', 30)).toBeGreaterThan(0);
  const kb = await ringStyle(page, '.filter-panel-toggle');
  console.log('filter button ring on keyboard focus: ' + JSON.stringify(kb));
  expect(kb.outline + kb.boxShadow).not.toBe('');
  expect(kb.radius).toBe('0px');
  const sides = await ringWhiteBySide(page, page.locator('.filter-panel-toggle'));
  for (const side of ['top', 'right', 'bottom', 'left']) expect(sides[side]).toBeGreaterThan(0.8);

  // A fresh page, so the click is what gives the button focus.
  await openHome(page);
  await page.locator('.filter-panel-toggle').click();
  await expect(page.locator('.filter-panel-toggle')).toBeFocused();
  const mouse = await ringStyle(page, '.filter-panel-toggle');
  expect(mouse.outline).toBe('');
  expect(mouse.boxShadow).toBe('');
});

// The map container's ring lives on its ::after (see _a11y.scss).
const mapRing = (page, sel) => page.locator(sel).evaluate(el => {
  const cs = getComputedStyle(el, '::after');
  return { content: cs.content, boxShadow: cs.boxShadow, keyboard: el.classList.contains('pb-map-keyboard-focus'),
    outline: getComputedStyle(el).outlineStyle, focused: document.activeElement === el };
});

for (const [label, url, sel] of [['home', '/', '#map'], ['spot detail page', SPOT_PAGE, '#spot-map'],
  ['dashboard', '/offene-daten/datenqualitaet/', '#dashboard-map']]) {
  test(`map focus ring (${label}): visible on keyboard focus, none after a mouse click`, async ({ page }) => {
    if (url === '/') await openHome(page); else await page.goto(ORIGIN + url, { waitUntil: 'load' });
    await page.waitForSelector(sel + '.leaflet-container', { state: 'attached' });
    // The dashboard page opens on its statistics tab; the map shows on the next one.
    if (sel === '#dashboard-map') await page.locator('.dashboard-switcher-btn').nth(1).click();
    await page.locator('body').focus();
    expect(await tabsTo(page, sel, 120)).toBeGreaterThan(0);
    const kb = await mapRing(page, sel);
    expect(kb.keyboard).toBe(true);
    expect(kb.content).not.toBe('none');
    expect(kb.boxShadow).toContain('inset');
    // Square and inside the map edge on all four sides: white 2-4 px in.
    const sides = await ringWhiteBySide(page, page.locator(sel));
    for (const side of ['top', 'right', 'bottom', 'left']) expect(sides[side]).toBeGreaterThan(0.6);

    // A fresh page, then a mouse click on the map: Leaflet focuses the
    // container, but no ring shows.
    if (url === '/') await openHome(page); else await page.goto(ORIGIN + url, { waitUntil: 'load' });
    if (sel === '#dashboard-map') await page.locator('.dashboard-switcher-btn').nth(1).click();
    const box = await page.locator(sel).boundingBox();
    await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.6);
    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.6);
    await page.mouse.down(); await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.5); await page.mouse.up();
    const mouse = await mapRing(page, sel);
    console.log(label + ': after a mouse click the map has focus: ' + mouse.focused + ', ring: ' + (mouse.content !== 'none'));
    // (Leaflet focuses the container on mousedown unless the click lands on a
    // layer that takes focus itself; either way no ring shows.)
    expect(mouse.keyboard).toBe(false);
    expect(mouse.content).toBe('none');
    expect(mouse.outline).toBe('none');
  });
}

const hintVisible = (page, sel) => page.locator(sel + ' .map-keyboard-hint').evaluate(el => {
  const r = el.getBoundingClientRect(); return getComputedStyle(el).display !== 'none' && r.width > 0 && r.height > 0;
});

test('keyboard hint: shown on Tab to the map, below the controls; hidden after a mouse click', async ({ page }) => {
  await openHome(page);
  await page.locator('body').focus();
  expect(await tabsTo(page, '#map', 40)).toBeGreaterThan(0);
  expect(await hintVisible(page, '#map')).toBe(true);
  const hintId = await page.locator('#map .map-keyboard-hint').getAttribute('id');
  expect((await page.locator('#map').getAttribute('aria-describedby')).split(' ')).toContain(hintId);
  // Below the filter button and search box, not over them.
  const geo = await page.evaluate(() => {
    const h = document.querySelector('#map .map-keyboard-hint-text').getBoundingClientRect();
    const bottoms = Array.prototype.map.call(document.querySelectorAll('#map .leaflet-top.leaflet-left > .leaflet-control'),
      el => el.getBoundingClientRect().bottom);
    return { top: h.top, controlsBottom: Math.max.apply(null, bottoms) };
  });
  expect(geo.top).toBeGreaterThanOrEqual(geo.controlsBottom);
  // Not a tab stop: the next Tab goes to the filter button.
  await page.keyboard.press('Tab');
  await expect(page.locator('.filter-panel-toggle')).toBeFocused();
  expect(await hintVisible(page, '#map')).toBe(false);

  // Mouse: a click on the map shows neither the hint nor a ring.
  await openHome(page);
  const box = await page.locator('#map').boundingBox();
  await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.6);
  expect(await hintVisible(page, '#map')).toBe(false);
});

test('keyboard hint: every listed key does what it says on the focused map', async ({ page }) => {
  await openHome(page);
  await page.locator('body').focus();
  expect(await tabsTo(page, '#map', 40)).toBeGreaterThan(0);
  const state = () => page.evaluate(() => { const c = window.paddelbuchMap.getCenter(); return { lat: c.lat, lng: c.lng, zoom: window.paddelbuchMap.getZoom() }; });
  const settle = () => page.waitForTimeout(600);

  // Arrow keys move the map.
  let s0 = await state();
  await page.keyboard.press('ArrowRight'); await settle();
  let s1 = await state();
  expect(s1.lng).toBeGreaterThan(s0.lng);
  await page.keyboard.press('ArrowDown'); await settle();
  const s2 = await state();
  expect(s2.lat).toBeLessThan(s1.lat);

  // + and - zoom (numpad keys, and - on the main keyboard).
  s0 = await state();
  await page.keyboard.press('NumpadAdd'); await settle();
  expect((await state()).zoom).toBe(s0.zoom + 1);
  await page.keyboard.press('Minus'); await settle();
  expect((await state()).zoom).toBe(s0.zoom);
  await page.keyboard.press('NumpadSubtract'); await settle();
  expect((await state()).zoom).toBe(s0.zoom - 1);

  // Esc closes a popup while the map has focus.
  await page.evaluate(() => {
    const m = window.paddelbuchMap; let marker = null;
    m.eachLayer(l => { if (!marker && l instanceof L.Marker && l.getPopup && l.getPopup()) marker = l; });
    marker.openPopup();
  });
  await expect(page.locator('.leaflet-popup')).toHaveCount(1);
  await page.locator('#map').focus();
  await page.keyboard.press('Escape');
  await expect(page.locator('.leaflet-popup')).toHaveCount(0);

  // Tab goes on to the controls (the filter button) and, after the search box, the list of items.
  await page.locator('#map').focus();
  await page.keyboard.press('Tab');
  await expect(page.locator('.filter-panel-toggle')).toBeFocused();
  expect(await tabsTo(page, '#map .markers-in-view-toggle', 3)).toBeGreaterThan(0);
});

// Keyboard zoom by the typed character. Keys go in through the DevTools
// protocol (Input.dispatchKeyEvent), which makes trusted key events with the
// key, code and keyCode a given layout produces, the way a real keyboard
// does; page.keyboard.press only knows the US layout. CDP modifier bits:
// Alt 1, Ctrl 2, Meta 4, Shift 8.
const LAYOUT_KEYS = {
  swissPlus: { key: '+', code: 'Digit1', keyCode: 49, modifiers: 8, text: '+' },
  usPlus: { key: '+', code: 'Equal', keyCode: 187, modifiers: 8, text: '+' },
  numpadPlus: { key: '+', code: 'NumpadAdd', keyCode: 107, modifiers: 0, text: '+' },
  swissMinus: { key: '-', code: 'Slash', keyCode: 189, modifiers: 0, text: '-' },
  firefoxMinus: { key: '-', code: 'Minus', keyCode: 173, modifiers: 0, text: '-' },
  digit6: { key: '6', code: 'Digit6', keyCode: 54, modifiers: 0, text: '6' },
  ctrlPlus: { key: '+', code: 'Equal', keyCode: 187, modifiers: 2 | 8, text: '' },
  arrowRight: { key: 'ArrowRight', code: 'ArrowRight', keyCode: 39, modifiers: 0, text: '' }
};

async function cdpKey(cdp, k) {
  const base = { key: k.key, code: k.code, windowsVirtualKeyCode: k.keyCode, nativeVirtualKeyCode: k.keyCode, modifiers: k.modifiers };
  await cdp.send('Input.dispatchKeyEvent', Object.assign({ type: k.text ? 'keyDown' : 'rawKeyDown', text: k.text || undefined }, base));
  await cdp.send('Input.dispatchKeyEvent', Object.assign({ type: 'keyUp' }, base));
}

test('keyboard zoom: + and - zoom exactly one level on Swiss, US and numpad keys; 6 and Ctrl++ do not', async ({ page }) => {
  await openHome(page);
  const cdp = await page.context().newCDPSession(page);
  await page.evaluate(() => {
    window.paddelbuchMap.setView([46.8, 8.2], 10, { animate: false });
    window.__pbKeys = [];
    // Bubble phase on window, registered last: sees whether a handler took the key.
    window.addEventListener('keydown', e => window.__pbKeys.push({ key: e.key, keyCode: e.keyCode, prevented: e.defaultPrevented }));
  });
  await page.locator('body').focus();
  expect(await tabsTo(page, '#map', 40)).toBeGreaterThan(0);
  const zoom = () => page.evaluate(() => window.paddelbuchMap.getZoom());
  const center = () => page.evaluate(() => window.paddelbuchMap.getCenter());
  const settle = () => page.waitForTimeout(600);
  const lastKey = () => page.evaluate(() => window.__pbKeys[window.__pbKeys.length - 1]);

  const steps = [
    ['swissPlus', 1], ['usPlus', 1], ['numpadPlus', 1], ['swissMinus', -1], ['firefoxMinus', -1], ['digit6', 0]
  ];
  for (const [name, step] of steps) {
    const z = await zoom();
    await cdpKey(cdp, LAYOUT_KEYS[name]); await settle();
    const got = await zoom();
    console.log('keyboard zoom: ' + name + ' ' + z + ' -> ' + got);
    expect(got, name).toBe(z + step);
    const k = await lastKey();
    expect(k.keyCode, name).toBe(LAYOUT_KEYS[name].keyCode);
    expect(k.prevented, name).toBe(step !== 0);
    await expect(page.locator('#map'), name).toBeFocused();
  }

  // Ctrl++ (browser zoom) is left to the browser.
  let z = await zoom();
  await cdpKey(cdp, LAYOUT_KEYS.ctrlPlus); await settle();
  expect(await zoom()).toBe(z);
  expect((await lastKey()).prevented).toBe(false);

  // Arrow keys still pan.
  const c0 = await center();
  await cdpKey(cdp, LAYOUT_KEYS.arrowRight); await settle();
  expect((await center()).lng).toBeGreaterThan(c0.lng);
  expect(await zoom()).toBe(z);
});

test('keyboard zoom: typing + or - in the search box does not zoom the map', async ({ page }) => {
  await openHome(page);
  const input = page.locator('#spot-search-input');
  test.skip(!(await input.count()), 'no search box in this build');
  const cdp = await page.context().newCDPSession(page);
  await input.focus();
  const z = await page.evaluate(() => window.paddelbuchMap.getZoom());
  await cdpKey(cdp, LAYOUT_KEYS.swissPlus);
  await cdpKey(cdp, LAYOUT_KEYS.swissMinus);
  await page.waitForTimeout(600);
  expect(await page.evaluate(() => window.paddelbuchMap.getZoom())).toBe(z);
  expect(await input.inputValue()).toContain('+-');
});

test('popup action links: square ring, inside the popup, visible on all four sides', async ({ page }) => {
  await openHome(page);
  await page.evaluate(() => window.paddelbuchMap.setView([47.66, 9.18], 13, { animate: false }));
  await page.waitForTimeout(1500);
  await tabsTo(page, '.markers-in-view-toggle', 40);
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.leaflet-popup-content a.popup-btn');
  const links = page.locator('.leaflet-popup-content a.popup-btn');
  const n = await links.count();
  expect(n).toBeGreaterThan(0);
  for (let i = 0; i < n; i++) {
    const link = links.nth(i);
    await page.keyboard.press('Shift'); // keyboard modality, as after Tab
    await link.evaluate(el => el.focus());
    await expect(link).toBeFocused();
    const ring = await ringStyle(page, '.leaflet-popup-content a.popup-btn >> nth=' + i);
    expect(ring.outline + ring.boxShadow).not.toBe('');
    expect(ring.radii).toEqual(['0px', '0px', '0px', '0px']);
    // Drawn inside the link, and the link inside the popup's clip rect.
    expect(ring.outlineOffset).toBeLessThanOrEqual(-ring.outlineWidth);
    const inside = await link.evaluate(el => {
      const r = el.getBoundingClientRect(); const c = el.closest('.leaflet-popup-content').getBoundingClientRect();
      // Half a pixel of slack for sub-pixel layout.
      return { ok: r.left >= c.left - 0.5 && r.right <= c.right + 0.5 && r.top >= c.top - 0.5 && r.bottom <= c.bottom + 0.5,
        link: [r.left, r.top, r.right, r.bottom], clip: [c.left, c.top, c.right, c.bottom] };
    });
    expect(inside.ok, JSON.stringify(inside)).toBe(true);
    const sides = await ringWhiteBySide(page, link);
    console.log('popup link ' + i + ' ring white share by side: ' + JSON.stringify(sides));
    for (const side of ['top', 'right', 'bottom', 'left']) expect(sides[side]).toBeGreaterThan(0.8);
  }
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

// F1: Leaflet keeps a closing popup in the DOM for 200 ms (fade), so focus is
// still on the x when popupclose fires. Enter on the x must return focus to the
// list entry that opened the popup, as Escape does.
async function openEntryThenCloseWithX(page, toggleSel) {
  await tabsTo(page, toggleSel, 60);
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  const item = page.locator(toggleSel.replace('.markers-in-view-toggle', '') + ' .markers-in-view-item').first();
  await expect(item).toBeFocused();
  const key = await item.getAttribute('data-pb-focus-key');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.leaflet-popup-content');
  expect(await tabsTo(page, '.leaflet-popup-close-button', 6)).toBeGreaterThan(0);
  await page.keyboard.press('Enter');
  await expect(page.locator('.leaflet-popup')).toHaveCount(0);
  expect(await page.evaluate(() => document.activeElement.getAttribute('data-pb-focus-key'))).toBe(key);
  // Escape still works: reopen, then close with Escape.
  await page.keyboard.press('Enter');
  await page.waitForSelector('.leaflet-popup-content');
  await page.keyboard.press('Escape');
  await expect(page.locator('.leaflet-popup')).toHaveCount(0);
  expect(await page.evaluate(() => document.activeElement.getAttribute('data-pb-focus-key'))).toBe(key);
}

test('F1 home: Enter on the popup x returns focus to the list entry; Escape still does', async ({ page }) => {
  await openHome(page);
  await page.evaluate(() => window.paddelbuchMap.setView([47.66, 9.18], 13, { animate: false }));
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => window.paddelbuchMap._fadeAnimated)).toBe(true);
  await openEntryThenCloseWithX(page, '#map .markers-in-view-toggle');
});

test('F1 dashboard map tab: Enter on the popup x returns focus to the list entry; Escape still does', async ({ page }) => {
  await page.goto(ORIGIN + '/offene-daten/datenqualitaet/#hindernis-portage', { waitUntil: 'load' });
  await page.waitForSelector('#dashboard-map .markers-in-view-toggle', { state: 'attached' });
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => window.PaddelbuchDashboardMap.getMap()._fadeAnimated)).toBe(true);
  await openEntryThenCloseWithX(page, '#dashboard-map .markers-in-view-toggle');
});
