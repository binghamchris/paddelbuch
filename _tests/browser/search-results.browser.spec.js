/**
 * Search results pane in a real browser (UX C08).
 *
 * The search API (the invalid host the build is configured with) is answered
 * from the site's own spots JSON with a name match, so results are real spots
 * whose markers exist.
 *
 * - Keyboard: ArrowDown moves aria-activedescendant, Enter opens the spot's
 *   popup with focus on "Weitere Details", Escape returns to the input, the
 *   next Escape closes the pane, the one after clears the search.
 * - Mouse: a click on a result opens its popup; the entry's link goes to the
 *   spot's details page.
 * - The pane has the details pane's widths: 4 of 12 columns from 1200px,
 *   5 of 12 from 992px, below the map under 992px.
 * - Filters apply to the list as they do to the map.
 * - Phones: the filter sheet and the pane never show together.
 * - axe-core: no serious or critical violation and no nested-interactive
 *   with the pane open.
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

async function routeSearch(context) {
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, OPTIONS' };
  await context.route('https://search.paddelbuch.invalid/**', route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors, body: '' });
    const url = new URL(route.request().url());
    const loc = url.searchParams.get('locale');
    const q = (url.searchParams.get('q') || '').toLowerCase();
    const spots = JSON.parse(fs.readFileSync(path.join(SITE, 'api', `spots-${loc}.json`), 'utf-8'));
    const hits = spots.filter(s => !s.rejected && s.name.toLowerCase().includes(q))
      .map((s, i) => ({ slug: s.slug, name: s.name, location: s.location, score: 1 - i / 1000 }));
    return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify(hits) });
  });
}

async function searchHome(page, context, locale = 'de') {
  await serveSite(context);
  await routeSearch(context);
  await page.goto(ORIGIN + (locale === 'en' ? '/en/' : '/'), { waitUntil: 'load' });
  await expect.poll(() => page.evaluate(() => window.PaddelbuchMarkerRegistry && window.PaddelbuchMarkerRegistry.size())).toBeGreaterThan(0);
  await page.locator('#spot-search-input').fill(QUERY[locale]);
  await expect(page.locator('#search-results-pane')).toBeVisible({ timeout: 10000 });
  await expect.poll(() => page.locator('#search-results-pane [role="option"]').count()).toBeGreaterThan(5);
}

for (const locale of ['de', 'en']) {
  test(`keyboard (${locale}): combobox, Enter opens the popup, Escape steps back out`, async ({ page, context }) => {
    await searchHome(page, context, locale);
    const input = page.locator('#spot-search-input');
    await expect(input).toHaveAttribute('role', 'combobox');
    await expect(input).toHaveAttribute('aria-expanded', 'true');
    await expect(input).toHaveAttribute('aria-controls', 'search-results-listbox');
    await expect(page.locator('.search-results-count')).toHaveText(/\d+ (Ergebnisse|results)/);
    // The legible count replaced the tiny one, which stays for screen readers.
    const fontPx = await page.locator('.search-results-count').evaluate(el => parseFloat(getComputedStyle(el).fontSize));
    expect(fontPx).toBeGreaterThanOrEqual(16);
    await expect(page.locator('#spot-search-status')).toHaveClass(/search-box-status--pane-open/);

    await input.focus();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await expect(input).toHaveAttribute('aria-activedescendant', 'search-result-1');
    await expect(page.locator('#search-result-1')).toHaveAttribute('aria-selected', 'true');
    await expect(input).toBeFocused();
    const name = await page.locator('#search-result-1 .search-result-name').textContent();

    await page.keyboard.press('Enter');
    await page.waitForSelector('.leaflet-popup-content');
    await expect(page.locator('.leaflet-popup-content h2')).toHaveText(name);
    await expect.poll(() => page.evaluate(() => !!document.activeElement.closest('.leaflet-popup')
      && document.activeElement.classList.contains('popup-btn-right'))).toBe(true);

    await page.keyboard.press('Escape');
    await expect(input).toBeFocused();
    await expect(page.locator('#search-results-pane')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#search-results-pane')).toBeHidden();
    await expect(input).toHaveAttribute('aria-expanded', 'false');
    await expect(input).toHaveValue(QUERY[locale]);
    await page.keyboard.press('Escape');
    await expect(input).toHaveValue('');
  });
}

test('mouse: a click opens the popup; the entry links to the details page', async ({ page, context }) => {
  await searchHome(page, context);
  const third = page.locator('#search-results-pane .search-result').nth(2);
  const name = await third.locator('.search-result-name').textContent();
  const slug = await third.getAttribute('data-slug');
  await third.locator('.search-result-name').click();
  await expect(page.locator('.leaflet-popup-content h2')).toHaveText(name);
  await expect(third.locator('a.search-result-details')).toHaveAttribute('href', `/einstiegsorte/${slug}/`);
});

test('the filters apply to the list as to the map', async ({ page, context }) => {
  await searchHome(page, context);
  const before = await page.locator('#search-results-pane [role="option"]').count();
  await page.click('.filter-panel-toggle');
  await page.locator('.filter-panel input[data-dimension="spotType"][data-slug="einstieg-ausstieg"]').uncheck();
  await expect.poll(() => page.locator('#search-results-pane [role="option"]').count()).toBeLessThan(before);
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

test('axe-core: no serious, critical or nested-interactive violations with the pane open', async ({ page, context }) => {
  await searchHome(page, context);
  await page.locator('#spot-search-input').focus();
  await page.keyboard.press('ArrowDown');
  await page.addScriptTag({ path: AXE });
  const violations = await page.evaluate(async () => {
    const r = await window.axe.run(document, { resultTypes: ['violations'] });
    return r.violations.map(v => ({ id: v.id, impact: v.impact, nodes: v.nodes.map(n => n.target.join(' ')).slice(0, 3) }));
  });
  console.log('search pane axe violations: ' + JSON.stringify(violations));
  expect(violations.filter(v => v.id === 'nested-interactive' || v.id === 'aria-required-children')).toEqual([]);
  expect(violations.filter(v => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);
});
