/**
 * Data quality dashboard tabs (WP3: C31a, C31b) in a real browser, de and en.
 *
 * - ARIA tabs: a named tablist of tab buttons, one tabpanel labelled by the
 *   selected tab, aria-selected, roving tabindex;
 * - keyboard (manual activation): Tab reaches the selected tab only, Left and
 *   Right (wrapping), Home and End move focus without selecting, Enter and
 *   Space select and keep focus on the tab, the visible focus ring is drawn,
 *   Tab then goes to the panel and on into the map;
 * - the URL hash: #gewaesserabdeckung opens that tab, a switch writes the hash without
 *   a history entry, reload and Back from another page come back to it,
 *   hashchange selects, an unknown hash opens Statistics;
 * - analytics: what Tinylytics would count (a click on an element carrying
 *   data-tinylytics-event) happens once per user switch and never for the
 *   hash on load, hashchange, arrow keys or the selected tab;
 * - no cookies, localStorage or sessionStorage;
 * - without JavaScript the page shows what it showed before (no tabs);
 * - axe-core: no serious or critical violation on Statistics and on a map tab.
 *
 * Local only: build with SEARCH_API_ENDPOINT set (any value, for example
 * https://search.paddelbuch.invalid), then `npm run test:browser`.
 */

const path = require('path');
const { test, expect } = require('@playwright/test');
const { ORIGIN, assertSiteBuilt, serveSite } = require('./site-from-disk');

assertSiteBuilt();

const AXE = path.join(__dirname, '..', '..', 'node_modules', 'axe-core', 'axe.min.js');
const IDS = ['statistics', 'spot-freshness', 'freshness', 'coverage', 'obstacle-portage'];
const LOCALES = [
  { locale: 'de', prefix: '', label: 'Dashboards', first: 'Statistiken' },
  { locale: 'en', prefix: '/en', label: 'Dashboards', first: 'Statistics' }
];

// Records what Tinylytics' delegated click listener would see: every click
// whose target (or an ancestor) carries data-tinylytics-event.
async function recordAnalytics(context) {
  await context.addInitScript(() => {
    window.__tl = [];
    document.addEventListener('click', (e) => {
      const el = e.target && e.target.closest && e.target.closest('[data-tinylytics-event]');
      if (el) window.__tl.push([el.getAttribute('data-tinylytics-event'), el.getAttribute('data-tinylytics-event-value')]);
    }, true);
  });
}
const events = page => page.evaluate(() => window.__tl.filter(e => e[0] === 'dashboard.switch'));

const selected = page => page.$$eval('[role="tab"][aria-selected="true"]', ts => ts.map(t => t.dataset.dashboardId));
const activeId = page => page.evaluate(() => document.activeElement && document.activeElement.id);

async function open(page, url) {
  await page.goto(ORIGIN + url, { waitUntil: 'load' });
  await page.waitForSelector('[role="tab"]');
}

async function axe(page) {
  await page.addScriptTag({ path: AXE });
  const v = await page.evaluate(async () => {
    const r = await window.axe.run(document, { resultTypes: ['violations'] });
    return r.violations.map(x => ({ id: x.id, impact: x.impact, nodes: x.nodes.map(n => n.target.join(' ')).slice(0, 3) }));
  });
  return v.filter(x => x.impact === 'serious' || x.impact === 'critical');
}

for (const L of LOCALES) {
  const URL_ = `${L.prefix}/offene-daten/datenqualitaet/`;

  test.describe(`dashboard tabs (${L.locale})`, () => {
    test.use({ viewport: { width: 1440, height: 900 } });
    test.beforeEach(async ({ context }) => {
      await serveSite(context);
      await recordAnalytics(context);
    });

    test('ARIA tabs wiring', async ({ page }) => {
      await open(page, URL_);
      const list = page.locator('[role="tablist"]');
      await expect(list).toHaveCount(1);
      await expect(list).toHaveAttribute('aria-label', L.label);
      const tabs = page.locator('[role="tablist"] > [role="tab"]');
      await expect(tabs).toHaveCount(5);
      expect(await tabs.evaluateAll(ts => ts.map(t => t.id))).toEqual(IDS.map(id => 'dashboard-tab-' + id));
      await expect(tabs.first()).toHaveText(L.first);
      for (let i = 0; i < 5; i++) {
        await expect(tabs.nth(i)).toHaveAttribute('aria-controls', 'dashboard-panel');
        await expect(tabs.nth(i)).toHaveAttribute('aria-selected', i === 0 ? 'true' : 'false');
        await expect(tabs.nth(i)).toHaveAttribute('tabindex', i === 0 ? '0' : '-1');
      }
      const panel = page.locator('#dashboard-panel');
      await expect(panel).toHaveAttribute('role', 'tabpanel');
      await expect(panel).toHaveAttribute('tabindex', '0');
      await expect(panel).toHaveAttribute('aria-labelledby', 'dashboard-tab-statistics');
      // The panel's accessible name is the selected tab's name, and it holds the heading.
      const snap = await page.locator('#dashboard-panel').ariaSnapshot();
      expect(snap).toContain(`tabpanel "${L.first}"`);
      await expect(page.locator('#dashboard-panel h2#dashboard-title')).not.toBeEmpty();
      // One map element, inside the panel.
      await expect(page.locator('.leaflet-container')).toHaveCount(1);
      await expect(page.locator('#dashboard-panel #dashboard-map')).toHaveCount(1);
    });

    test('keyboard: roving tabindex, manual activation, focus ring, Tab into the panel and map', async ({ page }) => {
      await open(page, URL_);
      // Reach the tab list from the element before it.
      await page.locator('h1').evaluate(h => { h.tabIndex = -1; h.focus(); });
      await page.keyboard.press('Tab');
      expect(await activeId(page)).toBe('dashboard-tab-statistics');
      // The site's focus ring is drawn on keyboard focus.
      const ring = await page.evaluate(() => {
        const cs = getComputedStyle(document.activeElement);
        return [cs.outlineStyle, cs.outlineWidth, cs.boxShadow !== 'none'];
      });
      expect(ring).toEqual(['solid', '2px', true]);

      // Arrows move focus and wrap; nothing is selected or sent.
      await page.keyboard.press('ArrowLeft');
      expect(await activeId(page)).toBe('dashboard-tab-obstacle-portage');
      await page.keyboard.press('ArrowRight');
      expect(await activeId(page)).toBe('dashboard-tab-statistics');
      await page.keyboard.press('End');
      expect(await activeId(page)).toBe('dashboard-tab-obstacle-portage');
      await page.keyboard.press('Home');
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('ArrowRight');
      expect(await activeId(page)).toBe('dashboard-tab-coverage');
      expect(await selected(page)).toEqual(['statistics']);
      expect(await events(page)).toEqual([]);
      expect(new URL(page.url()).hash).toBe('');

      // Enter selects the focused tab; focus stays on it.
      await page.keyboard.press('Enter');
      expect(await selected(page)).toEqual(['coverage']);
      expect(await activeId(page)).toBe('dashboard-tab-coverage');
      await expect(page.locator('#dashboard-map')).toBeVisible();
      await expect(page.locator('#dashboard-panel')).toHaveAttribute('aria-labelledby', 'dashboard-tab-coverage');

      // Space selects too.
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press(' ');
      expect(await selected(page)).toEqual(['obstacle-portage']);
      expect(await events(page)).toEqual([['dashboard.switch', 'coverage'], ['dashboard.switch', 'obstacle-portage']]);

      // Shift+Tab leaves to the element before; Tab comes back to the selected tab only.
      await page.keyboard.press('ArrowLeft'); // focus on coverage, not selected
      await page.keyboard.press('Tab');
      expect(await activeId(page)).toBe('dashboard-panel');
      const panelRing = await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle);
      expect(panelRing).toBe('solid');
      await page.keyboard.press('Shift+Tab');
      expect(await activeId(page)).toBe('dashboard-tab-obstacle-portage');

      // After the panel, Tab goes into the map (its items list or the map itself).
      await page.keyboard.press('Tab');
      await page.keyboard.press('Tab');
      expect(await page.evaluate(() => !!document.activeElement.closest('#dashboard-map'))).toBe(true);
    });

    test('URL hash: deep link, replaceState, reload, Back from another page, hashchange', async ({ page }) => {
      await open(page, URL_ + '#gewaesserabdeckung');
      expect(await selected(page)).toEqual(['coverage']);
      await expect(page.locator('#dashboard-map')).toBeVisible();
      expect(await events(page)).toEqual([]);

      const len = await page.evaluate(() => history.length);
      await page.locator('#dashboard-tab-freshness').click();
      expect(new URL(page.url()).hash).toBe('#gewaesseraktualitaet');
      await page.locator('#dashboard-tab-statistics').click();
      expect(new URL(page.url()).hash).toBe('#statistiken');
      await page.locator('#dashboard-tab-obstacle-portage').click();
      expect(await page.evaluate(() => history.length)).toBe(len);
      expect(await events(page)).toEqual([
        ['dashboard.switch', 'freshness'], ['dashboard.switch', 'statistics'], ['dashboard.switch', 'obstacle-portage']
      ]);

      await page.reload({ waitUntil: 'load' });
      await page.waitForSelector('[role="tab"]');
      expect(await selected(page)).toEqual(['obstacle-portage']);
      expect(await events(page)).toEqual([]);

      // To another page and Back.
      await page.goto(ORIGIN + L.prefix + '/offene-daten/api/', { waitUntil: 'load' });
      await page.goBack({ waitUntil: 'load' });
      await page.waitForSelector('[role="tab"]');
      expect(new URL(page.url()).hash).toBe('#hindernis-portage');
      expect(await selected(page)).toEqual(['obstacle-portage']);

      // hashchange (an edited URL or an in-page link) selects without an event.
      await page.evaluate(() => { window.__tl = []; location.hash = '#einstiegsort-aktualitaet'; });
      await expect.poll(() => selected(page)).toEqual(['spot-freshness']);
      await page.evaluate(() => { location.hash = '#nowhere'; });
      await page.waitForTimeout(100);
      expect(await selected(page)).toEqual(['spot-freshness']);
      await page.evaluate(() => { location.hash = ''; });
      await expect.poll(() => selected(page)).toEqual(['statistics']);
      expect(await events(page)).toEqual([]);
    });

    test('an unknown hash opens Statistics and stays as it is', async ({ page }) => {
      await open(page, URL_ + '#Gewaesserabdeckung');
      expect(await selected(page)).toEqual(['statistics']);
      expect(new URL(page.url()).hash).toBe('#Gewaesserabdeckung');
      // The English ids from before the German ids are unknown too.
      await open(page, URL_ + '#coverage');
      expect(await selected(page)).toEqual(['statistics']);
    });

    test('clicking the selected tab sends nothing and writes no hash', async ({ page }) => {
      await open(page, URL_);
      await page.locator('#dashboard-tab-statistics').click();
      expect(await events(page)).toEqual([]);
      expect(new URL(page.url()).hash).toBe('');
      // The tab buttons themselves never carry the Tinylytics attribute.
      expect(await page.locator('[role="tab"][data-tinylytics-event]').count()).toBe(0);
    });

    test('no cookies and no web storage', async ({ page, context }) => {
      await open(page, URL_ + '#gewaesseraktualitaet');
      await page.locator('#dashboard-tab-coverage').click();
      await page.locator('#dashboard-tab-coverage').press('End');
      await page.evaluate(() => { location.hash = '#statistiken'; });
      await page.reload({ waitUntil: 'load' });
      await page.waitForSelector('[role="tab"]');
      expect(await context.cookies()).toEqual([]);
      expect(await page.evaluate(() => [localStorage.length, sessionStorage.length, document.cookie])).toEqual([0, 0, '']);
    });

    test('axe-core: no serious or critical violation on Statistics and on a map tab', async ({ page }) => {
      await open(page, URL_);
      expect(await axe(page)).toEqual([]);
      await page.locator('#dashboard-tab-coverage').click();
      await expect(page.locator('#dashboard-map')).toBeVisible();
      expect(await axe(page)).toEqual([]);
    });
  });

  test(`without JavaScript (${L.locale}) there are no tabs and no map box`, async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 1440, height: 900 } });
    await serveSite(context);
    const page = await context.newPage();
    await page.goto(ORIGIN + URL_ + '#gewaesserabdeckung', { waitUntil: 'load' });
    // Only the invisible placeholder row that holds the tab list's space (WP5, N10).
    await expect(page.locator('#dashboard-switcher .dashboard-switcher-placeholder')).toBeHidden();
    await expect(page.locator('#dashboard-switcher button')).toHaveCount(0);
    await expect(page.locator('[role="tablist"], [role="tab"], [role="tabpanel"]')).toHaveCount(0);
    await expect(page.locator('#dashboard-panel')).not.toHaveAttribute('tabindex', /.*/);
    await expect(page.locator('#dashboard-title')).toBeEmpty();
    // The map box (and its loading notice, which would never finish) is hidden.
    await expect(page.locator('#dashboard-map')).toBeHidden();
    await context.close();
  });
}
