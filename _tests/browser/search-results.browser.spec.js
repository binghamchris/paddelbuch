/**
 * Search results pane in a real browser (UX C08).
 *
 * The search API (the invalid host the build is configured with) is answered
 * from the site's own spots JSON with a name match, so results are real spots
 * whose markers exist.
 *
 * - Keyboard: the results are a plain list, each entry with two tab stops
 *   ("Auf der Karte anzeigen", "Weitere Details"). ArrowDown in the input
 *   focuses the first result's button, arrows move between results, Tab
 *   reaches the details link; the button opens the spot's popup with focus
 *   on "Weitere Details", Escape returns to the button, Escape in the pane
 *   closes it, clears the search and focuses the empty input.
 * - Closing the pane clears the search like the box's clear button: the X
 *   (mouse and keyboard), Escape in the pane and Escape in the input. The box
 *   is empty, the map shows every spot again, the count is gone, the term is
 *   gone from sessionStorage and a reload starts with an empty box. No
 *   request is sent. Selecting a result keeps the search; on phones the
 *   filter sheet only steps the pane aside.
 * - Tab order with the pane open: filter, input, clear, every result's two
 *   actions, the pane's X, then the items-in-view list; Shift+Tab reverses.
 * - Mouse: a click on a result opens its popup; the entry's link goes to the
 *   spot's details page.
 * - The pane has the details pane's widths: 4 of 12 columns from 1200px,
 *   5 of 12 from 992px, below the map under 992px.
 * - Filters apply to the list as they do to the map.
 * - Phones: the filter sheet and the pane never show together.
 * - axe-core: no serious or critical violation and no nested-interactive
 *   with the pane open and keyboard focus on a details link.
 *
 * Local only: `bundle exec rake build:site`, then `npm run test:browser`.
 */

const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { ORIGIN, SITE, assertSiteBuilt, serveSite } = require('./site-from-disk');

assertSiteBuilt();
const AXE = path.join(__dirname, '..', '..', 'node_modules', 'axe-core', 'axe.min.js');

const QUERY = { de: 'Bootsrampe', en: 'Boat Ramp' };

async function routeSearch(context, limit = Infinity) {
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, OPTIONS' };
  await context.route('https://search.paddelbuch.invalid/**', route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors, body: '' });
    const url = new URL(route.request().url());
    const loc = url.searchParams.get('locale');
    const q = (url.searchParams.get('q') || '').toLowerCase();
    const spots = JSON.parse(fs.readFileSync(path.join(SITE, 'api', `spots-${loc}.json`), 'utf-8'));
    const hits = spots.filter(s => !s.rejected && s.name.toLowerCase().includes(q))
      .slice(0, limit)
      .map((s, i) => ({ slug: s.slug, name: s.name, location: s.location, score: 1 - i / 1000 }));
    return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify(hits) });
  });
}

async function searchHome(page, context, locale = 'de', limit = Infinity) {
  await serveSite(context);
  await routeSearch(context, limit);
  await page.goto(ORIGIN + (locale === 'en' ? '/en/' : '/'), { waitUntil: 'load' });
  await expect.poll(() => page.evaluate(() => window.PaddelbuchMarkerRegistry && window.PaddelbuchMarkerRegistry.size())).toBeGreaterThan(0);
  await page.locator('#spot-search-input').fill(QUERY[locale]);
  await expect(page.locator('#search-results-pane')).toBeVisible({ timeout: 10000 });
  await expect.poll(() => page.locator('#search-results-pane .search-result').count()).toBeGreaterThan(limit === Infinity ? 5 : limit - 1);
}

// Short name of the focused element: "<slug>:show" / "<slug>:details" in the pane.
function focused(page) {
  return page.evaluate(() => {
    const el = document.activeElement;
    const row = el && el.closest('.search-result');
    if (row) return row.getAttribute('data-slug') + (el.classList.contains('search-result-show') ? ':show' : ':details');
    return el ? (el.id || (typeof el.className === 'string' ? el.className.split(' ')[0] : '') || el.tagName.toLowerCase()) : '';
  });
}

const LABELS = {
  de: { show: 'Auf der Karte anzeigen', details: 'Weitere Details' },
  en: { show: 'Show on map', details: 'More details' }
};

for (const locale of ['de', 'en']) {
  test(`keyboard (${locale}): a plain list, arrows and Tab reach both actions, the button opens the popup, Escape steps back out`, async ({ page, context }) => {
    await searchHome(page, context, locale);
    const input = page.locator('#spot-search-input');
    for (const attr of ['role', 'aria-expanded', 'aria-controls', 'aria-activedescendant']) {
      expect(await input.getAttribute(attr)).toBeNull();
    }
    await expect(page.locator('#search-results-pane [role="listbox"], #search-results-pane [role="option"]')).toHaveCount(0);
    await expect(page.locator('#search-results-list')).toHaveAttribute('role', 'list');
    await expect(page.locator('.search-results-count')).toHaveText(/\d+ (Ergebnisse|results)/);
    // The legible count replaced the tiny one, which stays for screen readers.
    const fontPx = await page.locator('.search-results-count').evaluate(el => parseFloat(getComputedStyle(el).fontSize));
    expect(fontPx).toBeGreaterThanOrEqual(16);
    await expect(page.locator('#spot-search-status')).toHaveClass(/search-box-status--pane-open/);

    const rows = page.locator('#search-results-pane .search-result');
    const second = rows.nth(1);
    await expect(second.locator('.search-result-show')).toHaveText(LABELS[locale].show);
    await expect(second.locator('.search-result-details')).toHaveText(LABELS[locale].details);
    const slugs = await rows.evaluateAll(els => els.slice(0, 2).map(e => e.getAttribute('data-slug')));

    await input.focus();
    await page.keyboard.press('ArrowDown');
    expect(await focused(page)).toBe(slugs[0] + ':show');
    await page.keyboard.press('ArrowDown');
    expect(await focused(page)).toBe(slugs[1] + ':show');
    await page.keyboard.press('Tab');
    expect(await focused(page)).toBe(slugs[1] + ':details');
    // The details pane's square two-tone ring on keyboard focus.
    const ring = await page.evaluate(() => {
      const cs = getComputedStyle(document.activeElement);
      return { outline: cs.outlineStyle, radius: cs.borderTopLeftRadius, shadow: cs.boxShadow, matches: document.activeElement.matches(':focus-visible') };
    });
    expect(ring.matches).toBe(true);
    expect(ring.outline).toBe('solid');
    expect(ring.radius).toBe('0px');
    expect(ring.shadow).toContain('inset');
    await page.keyboard.press('Shift+Tab');
    expect(await focused(page)).toBe(slugs[1] + ':show');
    const name = await second.locator('.search-result-name').textContent();

    await page.keyboard.press('Enter');
    await page.waitForSelector('.leaflet-popup-content');
    await expect(page.locator('.leaflet-popup-content h2')).toHaveText(name);
    await expect.poll(() => page.evaluate(() => !!document.activeElement.closest('.leaflet-popup')
      && document.activeElement.classList.contains('popup-btn-right'))).toBe(true);

    // Escape in the popup returns to the button that opened it.
    await page.keyboard.press('Escape');
    await expect.poll(() => focused(page)).toBe(slugs[1] + ':show');
    await expect(page.locator('#search-results-pane')).toBeVisible();
    // Escape in the pane closes it, clears the search and focuses the input.
    await page.keyboard.press('Escape');
    await expect(page.locator('#search-results-pane')).toBeHidden();
    await expect(input).toBeFocused();
    await expect(input).toHaveValue('');
  });
}

test('Tab order with the pane open: search box, each result\'s two actions, the X, then the items list', async ({ page, context }) => {
  await searchHome(page, context, 'de', 3);
  const slugs = await page.locator('#search-results-pane .search-result').evaluateAll(els => els.map(e => e.getAttribute('data-slug')));
  expect(slugs).toHaveLength(3);
  await page.locator('.filter-panel-toggle').focus();
  const forward = [];
  for (let i = 0; i < 10; i++) {
    await page.keyboard.press('Tab');
    forward.push(await focused(page));
  }
  console.log('Tab stops after the filter button, pane open: ' + forward.join(', '));
  expect(forward).toEqual(['spot-search-input', 'search-box-clear',
    slugs[0] + ':show', slugs[0] + ':details', slugs[1] + ':show', slugs[1] + ':details', slugs[2] + ':show', slugs[2] + ':details',
    'search-results-close', 'markers-in-view-toggle']);
  const back = [];
  for (let i = 0; i < 9; i++) {
    await page.keyboard.press('Shift+Tab');
    back.push(await focused(page));
  }
  expect(back).toEqual(forward.slice(0, 9).reverse());

  // After the map's last stop the pane is not visited a second time.
  await page.locator('.leaflet-control-attribution a').last().focus();
  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => !!document.activeElement.closest('#search-results-pane'))).toBe(false);

  // Escape from the X closes the pane, clears the search and focuses the input.
  await page.locator('.search-results-close').focus();
  await page.keyboard.press('Escape');
  await expect(page.locator('#search-results-pane')).toBeHidden();
  await expect(page.locator('#spot-search-input')).toBeFocused();
  // Closed: the items list follows the search box again (the box is empty,
  // so its clear button is hidden).
  await page.locator('.filter-panel-toggle').focus();
  const closed = [];
  for (let i = 0; i < 2; i++) {
    await page.keyboard.press('Tab');
    closed.push(await focused(page));
  }
  expect(closed).toEqual(['spot-search-input', 'markers-in-view-toggle']);
});

test('mouse: a click opens the popup; the entry links to the details page', async ({ page, context }) => {
  await searchHome(page, context);
  const third = page.locator('#search-results-pane .search-result').nth(2);
  const name = await third.locator('.search-result-name').textContent();
  const slug = await third.getAttribute('data-slug');
  await third.locator('.search-result-name').click();
  await expect(page.locator('.leaflet-popup-content h2')).toHaveText(name);
  await expect(third.locator('a.search-result-details')).toHaveAttribute('href', `/einstiegsorte/${slug}/`);
  await expect(third.locator('a.search-result-details')).toHaveAttribute('data-tinylytics-event', 'search.details');
  const fourth = page.locator('#search-results-pane .search-result').nth(3);
  const fourthName = await fourth.locator('.search-result-name').textContent();
  const fourthSlug = await fourth.getAttribute('data-slug');
  await fourth.locator('.search-result-show').click();
  await expect(page.locator('.leaflet-popup-content h2').filter({ hasText: fourthName })).toBeVisible();
  await fourth.locator('a.search-result-details').click();
  await expect(page).toHaveURL(ORIGIN + '/einstiegsorte/' + fourthSlug + '/');
});

test('the filters apply to the list as to the map', async ({ page, context }) => {
  await searchHome(page, context);
  const before = await page.locator('#search-results-pane .search-result').count();
  await page.click('.filter-panel-toggle');
  await page.locator('.filter-panel input[data-dimension="spotType"][data-slug="einstieg-ausstieg"]').uncheck();
  await expect.poll(() => page.locator('#search-results-pane .search-result').count()).toBeLessThan(before);
  await expect(page.locator('.search-results-hidden')).toBeVisible();
  const types = await page.locator('#search-results-pane .search-result').evaluateAll(els => els.map(e => e.getAttribute('data-slug')));
  const onMap = await page.evaluate(slugs => slugs.every(s => {
    const e = window.PaddelbuchMarkerRegistry.get(s);
    return e && window.paddelbuchMap.hasLayer(e.marker) && e.metadata.spotType_slug !== 'einstieg-ausstieg';
  }), types);
  expect(onMap).toBe(true);
});

for (const [width, fraction] of [[1280, 4 / 12], [1100, 5 / 12]]) {
  test.describe(`pane width at ${width}px`, () => {
    test.use({ viewport: { width, height: 800 } });
    test(`is ${Math.round(fraction * 12)} of 12 columns, beside the map`, async ({ page, context }) => {
      await searchHome(page, context);
      const pane = await page.locator('#search-results-pane').boundingBox();
      const map = await page.locator('#map').boundingBox();
      expect(Math.abs(pane.width - width * fraction)).toBeLessThan(2);
      expect(Math.abs(map.x + map.width - pane.x)).toBeLessThan(1);
      expect(Math.abs(map.y - pane.y)).toBeLessThan(1);
    });
  });
}

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });
  test('pane below the map; the filter sheet and the pane take turns', async ({ page, context }) => {
    await searchHome(page, context);
    const pane = await page.locator('#search-results-pane').boundingBox();
    const map = await page.locator('#map').boundingBox();
    expect(pane.y).toBeGreaterThanOrEqual(map.y + map.height - 1);
    expect(map.height).toBeGreaterThanOrEqual(pane.height - 1);
    expect(Math.abs(pane.y + pane.height - 844)).toBeLessThanOrEqual(1);

    await page.click('.filter-panel-toggle');
    await expect(page.locator('#search-results-pane')).toBeHidden();
    const fullMap = await page.locator('#map').boundingBox();
    expect(fullMap.height).toBeGreaterThan(map.height);
    await page.click('.filter-panel-close');
    await expect(page.locator('#search-results-pane')).toBeVisible();

    // New results close the sheet.
    await page.click('.filter-panel-toggle');
    await page.locator('#spot-search-input').fill(QUERY.de + ' ');
    await page.locator('#spot-search-input').fill(QUERY.de.slice(0, 6));
    await expect(page.locator('#search-results-pane')).toBeVisible({ timeout: 10000 });
    await expect(page.locator('.filter-panel-toggle')).toHaveAttribute('aria-expanded', 'false');
  });
});

test('axe-core: no serious, critical or nested-interactive violations with the pane open and a details link focused', async ({ page, context }) => {
  await searchHome(page, context);
  await page.locator('#spot-search-input').focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Tab');
  await expect(page.locator('#search-results-pane .search-result-details').first()).toBeFocused();
  await page.addScriptTag({ path: AXE });
  const violations = await page.evaluate(async () => {
    const r = await window.axe.run(document, { resultTypes: ['violations'] });
    return r.violations.map(v => ({ id: v.id, impact: v.impact, nodes: v.nodes.map(n => n.target.join(' ')).slice(0, 3) }));
  });
  console.log('search pane axe violations: ' + JSON.stringify(violations));
  expect(violations.filter(v => v.id === 'nested-interactive' || v.id === 'aria-required-children')).toEqual([]);
  expect(violations.filter(v => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);
});

// ---- Closing the pane clears the search ------------------------------------

function markersOnMap(page) {
  return page.locator('#map .leaflet-marker-pane .leaflet-marker-icon').count();
}

function storedSearch(page) {
  return page.evaluate(() => {
    const raw = sessionStorage.getItem('pbhomeview:v2:state');
    return raw ? JSON.parse(raw).search : null;
  });
}

// Every search request the page sends, counted by routeSearch's host.
function countSearches(page) {
  const seen = { n: 0 };
  page.on('request', (r) => {
    if (r.url().startsWith('https://search.paddelbuch.invalid/') && r.method() === 'GET') seen.n++;
  });
  return seen;
}

async function expectCleared(page, unsearched) {
  const input = page.locator('#spot-search-input');
  await expect(page.locator('#search-results-pane')).toBeHidden();
  await expect(input).toHaveValue('');
  await expect(page.locator('.search-box-clear')).toBeHidden();
  await expect(page.locator('#spot-search-status')).toHaveText('');
  await expect(page.locator('.map-search-notice')).toBeHidden();
  // The map shows whatever the other filters allow, as before the search.
  await expect.poll(() => markersOnMap(page)).toBe(unsearched);
  await expect.poll(() => storedSearch(page)).toBe('');
}

// Home, settled, with the number of markers shown before any search.
async function homeBeforeSearch(page, context) {
  await serveSite(context);
  await routeSearch(context);
  await page.goto(ORIGIN + '/', { waitUntil: 'load' });
  await expect.poll(() => page.evaluate(() => window.PaddelbuchMarkerRegistry && window.PaddelbuchMarkerRegistry.size())).toBeGreaterThan(0);
  await page.waitForTimeout(500);
  const unsearched = await markersOnMap(page);
  const view = await page.evaluate(() => { const c = window.paddelbuchMap.getCenter(); return [c.lat, c.lng, window.paddelbuchMap.getZoom()]; });
  await page.locator('#spot-search-input').fill(QUERY.de);
  await expect(page.locator('#search-results-pane')).toBeVisible({ timeout: 10000 });
  await expect.poll(() => storedSearch(page)).toBe(QUERY.de);
  // Searching fits the map to the results; go back to the first view so the
  // marker count after clearing compares like with like.
  await page.evaluate((v) => window.paddelbuchMap.setView([v[0], v[1]], v[2], { animate: false }), view);
  return unsearched;
}

const CLOSE_PATHS = {
  'a click on the X': async (page) => { await page.locator('.search-results-close').click(); },
  'Enter on the X': async (page) => {
    await page.locator('.search-results-close').focus();
    await page.keyboard.press('Enter');
  },
  'Escape in the pane': async (page) => {
    await page.locator('#spot-search-input').focus();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Tab');
    await expect(page.locator('#search-results-pane .search-result-details').first()).toBeFocused();
    await page.keyboard.press('Escape');
  },
  'Escape in the input': async (page) => {
    await page.locator('#spot-search-input').focus();
    await page.keyboard.press('Escape');
  }
};

for (const [name, close] of Object.entries(CLOSE_PATHS)) {
  test(`closing with ${name} clears the search like the clear button, focuses the input, and a reload starts empty`, async ({ page, context }) => {
    const searches = countSearches(page);
    const unsearched = await homeBeforeSearch(page, context);
    const sent = searches.n;
    await close(page);
    await expectCleared(page, unsearched);
    await expect(page.locator('#spot-search-input')).toBeFocused();
    expect(searches.n).toBe(sent);
    await page.reload({ waitUntil: 'load' });
    await expect.poll(() => page.evaluate(() => window.PaddelbuchMarkerRegistry && window.PaddelbuchMarkerRegistry.size())).toBeGreaterThan(0);
    await page.waitForTimeout(800);
    await expect(page.locator('#spot-search-input')).toHaveValue('');
    await expect(page.locator('#search-results-pane')).toBeHidden();
    expect(searches.n).toBe(sent);
  });
}

test('the X and the clear button end in the same place, focus included', async ({ page, context }) => {
  const unsearched = await homeBeforeSearch(page, context);
  await page.locator('.search-box-clear').click();
  await expectCleared(page, unsearched);
  await expect(page.locator('#spot-search-input')).toBeFocused();
  const byClear = await page.evaluate(() => document.activeElement.matches(':focus-visible'));
  await page.locator('#spot-search-input').fill(QUERY.de);
  await expect(page.locator('#search-results-pane')).toBeVisible({ timeout: 10000 });
  await page.locator('.search-results-close').click();
  await expectCleared(page, unsearched);
  await expect(page.locator('#spot-search-input')).toBeFocused();
  expect(await page.evaluate(() => document.activeElement.matches(':focus-visible'))).toBe(byClear);
});

test('selecting a result keeps the search: its button, its name and Enter in the input', async ({ page, context }) => {
  await searchHome(page, context);
  const input = page.locator('#spot-search-input');
  await page.locator('#search-results-pane .search-result-show').nth(1).click();
  await page.locator('#search-results-pane .search-result-name').nth(2).click();
  await input.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.leaflet-popup-content').first()).toBeVisible();
  await expect(input).toHaveValue(QUERY.de);
  await expect(page.locator('#search-results-pane')).toBeVisible();
  await expect.poll(() => storedSearch(page)).toBe(QUERY.de);
});

test.describe('phone: clearing on close', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });
  test('the filter sheet steps the pane aside without clearing; a tap on the X then clears', async ({ page, context }) => {
    await searchHome(page, context);
    const input = page.locator('#spot-search-input');
    await page.click('.filter-panel-toggle');
    await expect(page.locator('#search-results-pane')).toBeHidden();
    await expect(input).toHaveValue(QUERY.de);
    await page.click('.filter-panel-close');
    await expect(page.locator('#search-results-pane')).toBeVisible();
    await expect(input).toHaveValue(QUERY.de);
    await page.locator('.search-results-close').tap();
    await expect(page.locator('#search-results-pane')).toBeHidden();
    await expect(input).toHaveValue('');
    await expect(input).toBeFocused();
    await expect.poll(() => storedSearch(page)).toBe('');
  });
});
