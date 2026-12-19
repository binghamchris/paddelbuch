/**
 * Data quality dashboards in a real browser, under the deployed CSP, de and en.
 *
 * WP1 (C29, C33, N23): on every tab each legend entry shows its count, each
 * chart canvas is role="img" named with every legend entry's text, the map
 * tabs' shares add up to 100, and the longer legends fit a phone screen.
 *
 * WP6 (C32, S-DQ-10 to 13): the notes and descriptions render in both
 * locales, with no code-styled field name.
 *
 * WP5 (N10, N24): the statistics block carries no map data and the page's
 * data still loads on every tab; until the switcher runs the map box is
 * hidden and an invisible placeholder holds the tab row's exact space, so
 * nothing moves when the real tabs replace it (de, en, phone).
 *
 * Local only: build first (`bundle exec rake build:site`), then
 * `npm run test:browser`.
 */

const { test, expect } = require('@playwright/test');
const { ORIGIN, assertSiteBuilt, serveSiteWithCsp } = require('./site-from-disk');

assertSiteBuilt();

const LOCALES = [
  { locale: 'de', prefix: '' },
  { locale: 'en', prefix: '/en' }
];

async function open(page, url) {
  const csp = [];
  page.on('console', (m) => { if (/Content Security Policy|violates/i.test(m.text())) csp.push(m.text()); });
  await page.goto(ORIGIN + url, { waitUntil: 'load' });
  await page.waitForSelector('[role="tab"]');
  return csp;
}

async function selectTab(page, index) {
  await page.locator('[role="tab"]').nth(index).click();
  await expect(page.locator('[role="tab"]').nth(index)).toHaveAttribute('aria-selected', 'true');
}

function gate() {
  let open;
  const promise = new Promise(r => { open = r; });
  return { promise, open };
}

// Holds dashboard-switcher.js (the script that builds the tabs) until opened.
async function holdSwitcher(context) {
  const g = gate();
  await context.route('**/assets/js/dashboard-switcher.js', async route => { await g.promise; await route.fallback(); });
  return g;
}

const boxes = (page, sel) => page.$$eval(sel, els => els.map(e => {
  const r = e.getBoundingClientRect();
  return { text: e.textContent.trim(), x: r.x, y: r.y, w: r.width, h: r.height };
}));
const panelTop = page => page.evaluate(() => document.getElementById('dashboard-panel').getBoundingClientRect().top);

async function expectNoJump(page, context, url) {
  const g = await holdSwitcher(context);
  // The held script blocks the parser (and so 'load'), not the first paint.
  await page.goto(ORIGIN + url, { waitUntil: 'commit' });
  await page.waitForSelector('#dashboard-panel', { state: 'attached' });
  await page.evaluate(() => document.fonts.ready);
  await expect(page.locator('#dashboard-map')).toBeHidden();
  const before = await boxes(page, '.dashboard-switcher-placeholder > .dashboard-switcher-btn');
  const topBefore = await panelTop(page);
  expect(before.length).toBe(5);
  g.open();
  await page.waitForSelector('[role="tab"]');
  const after = await boxes(page, '[role="tab"]');
  expect(after.map(b => b.text)).toEqual(before.map(b => b.text));
  after.forEach((b, i) => {
    for (const k of ['x', 'y', 'w', 'h']) expect(Math.abs(b[k] - before[i][k]), `${b.text} ${k}`).toBeLessThan(0.5);
  });
  expect(Math.abs((await panelTop(page)) - topBefore)).toBeLessThan(0.5);
  await expect(page.locator('#dashboard-map')).toBeHidden();
}

// Legend entries and chart canvases of the open tab.
const readTab = page => page.evaluate(() => ({
  legend: Array.from(document.querySelectorAll('#dashboard-panel .dashboard-legend-item, #dashboard-panel .statistics-legend-item'))
    .filter(el => el.offsetParent !== null)
    .map(el => ({ text: el.textContent.replace(/\s+/g, ' ').trim(), count: el.querySelector('.dashboard-legend-count') ? el.querySelector('.dashboard-legend-count').textContent : null })),
  canvases: Array.from(document.querySelectorAll('#dashboard-panel canvas[data-chart-section]'))
    .filter(c => c.offsetParent !== null)
    .map(c => ({ role: c.getAttribute('role'), name: c.getAttribute('aria-label') || '' }))
}));

for (const L of LOCALES) {
  const URL_ = `${L.prefix}/offene-daten/datenqualitaet/`;

  test.describe(`data quality dashboards (${L.locale})`, () => {
    test.use({ viewport: { width: 1440, height: 900 } });
    test.beforeEach(async ({ context }) => {
      await serveSiteWithCsp(context);
    });

    test('WP1: every legend entry has its count, every chart is a named image, map shares sum to 100', async ({ page }) => {
      const csp = await open(page, URL_);
      for (let i = 0; i < 5; i++) {
        if (i > 0) await selectTab(page, i);
        const tab = await readTab(page);
        expect(tab.legend.length, `tab ${i} legend`).toBeGreaterThan(1);
        expect(tab.canvases.length, `tab ${i} charts`).toBeGreaterThan(0);
        for (const item of tab.legend) {
          expect(item.count, item.text).toMatch(/^\d+( km)?( \(\d+%\))?$/);
        }
        for (const c of tab.canvases) {
          expect(c.role).toBe('img');
        }
        // Every legend entry appears in a chart name, word for word.
        const names = tab.canvases.map(c => c.name).join(' | ');
        for (const item of tab.legend) {
          expect(names).toContain(item.text);
        }
        if (i > 0) {
          const shares = tab.legend.map(item => Number((/\((\d+)%\)$/.exec(item.count) || [])[1]));
          expect(shares.reduce((a, b) => a + b, 0), `tab ${i} shares`).toBe(100);
        }
      }
      expect(csp).toEqual([]);
    });

    test('WP6: the Statistics notes and the plain descriptions render', async ({ page }) => {
      await open(page, URL_);
      const notes = await page.locator('.statistics-section-note').allTextContents();
      expect(notes.length).toBe(3);
      expect(notes[0]).toMatch(L.locale === 'de' ? /überschneiden/ : /overlap/);
      expect(notes[1]).toMatch(L.locale === 'de' ? /zusammen \d+ Einträge\.$/ : /; \d+ entries in all\.$/);
      expect(notes[2]).toBe(notes[1]);
      const want = L.locale === 'de'
        ? [null, /Orte ohne Zutritt sind nicht auf dieser Karte/, /Das Alter ist die Zeit seit der letzten Änderung/, /höchstens 5 km/, null]
        : [null, /No Entry Spots are not on this map/, /Age is the time since an entry was last changed/, /within 5 km of it/, null];
      for (let i = 0; i < 5; i++) {
        if (i > 0) await selectTab(page, i);
        const d = page.locator('#dashboard-description');
        await expect(d.locator('code')).toHaveCount(0);
        if (want[i]) await expect(d).toHaveText(want[i]);
      }
    });

    test('WP5: no map data in the statistics block; the data of every tab still loads', async ({ page }) => {
      await open(page, URL_);
      const blocks = await page.evaluate(() => {
        const read = id => JSON.parse(document.getElementById(id).textContent);
        return { statsKeys: Object.keys(read('statistics-data')), spots: read('spot-freshness-map-data').length, obstacles: read('obstacle-portage-map-data').length };
      });
      expect(blocks.statsKeys).not.toContain('spotFreshnessMapData');
      expect(blocks.statsKeys).not.toContain('obstaclePortageMapData');
      expect(blocks.statsKeys).toEqual(expect.arrayContaining(['spots', 'obstacles', 'protectedAreas']));
      expect(blocks.spots).toBeGreaterThan(0);
      expect(blocks.obstacles).toBeGreaterThan(0);
      // Spot freshness and obstacle portage draw one marker per entry.
      await selectTab(page, 1);
      await expect.poll(() => page.locator('.spot-freshness-marker').count()).toBe(blocks.spots);
      await selectTab(page, 4);
      await expect.poll(() => page.locator('.obstacle-portage-marker').count()).toBe(blocks.obstacles);
    });

    test('WP5: until the tabs are built, the map box is hidden and the tab row space is held', async ({ page, context }) => {
      await expectNoJump(page, context, URL_);
    });
  });
}

test.describe('data quality dashboards on a phone (de)', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  test.beforeEach(async ({ context }) => {
    await serveSiteWithCsp(context);
  });

  test('WP5: until the tabs are built, the map box is hidden and the three tab rows are held', async ({ page, context }) => {
    await expectNoJump(page, context, '/offene-daten/datenqualitaet/');
  });

  test('WP1: the legends with counts fit the screen width on every tab', async ({ page }) => {
    await open(page, '/offene-daten/datenqualitaet/');
    for (let i = 0; i < 5; i++) {
      if (i > 0) await selectTab(page, i);
      const overflow = await page.evaluate(() => {
        const vw = document.documentElement.clientWidth;
        return Array.from(document.querySelectorAll('#dashboard-panel .dashboard-legend-item, #dashboard-panel .statistics-legend-item'))
          .filter(el => el.offsetParent !== null)
          .map(el => el.getBoundingClientRect())
          .filter(r => r.right > vw + 0.5 || r.left < -0.5).length;
      });
      expect(overflow, `tab ${i}`).toBe(0);
    }
  });
});
