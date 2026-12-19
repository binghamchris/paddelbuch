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
 * WP4 (C34, S-DQ-05, S-DQ-15, NEW-1): waterways are named entries in the
 * keyboard items list (capped at 50 with its note), popups carry the tab's
 * value and a link to the waterway page, the freshness popup swatch is
 * painted under the CSP, obstacles name their portage status; a phone's
 * first map view shows all of Switzerland, desktop keeps zoom 8.
 *
 * Language switch: after a switch to a non-first tab the language link's
 * href ends with that tab's hash, and clicking it opens the same tab in the
 * other language (de -> en, en -> de); other pages never add a hash.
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

// The keyboard items list of the dashboard map: opens it and returns the
// toggle text, the note and the entry labels.
const itemsList = page => page.evaluate(() => {
  const root = document.querySelector('#dashboard-map .markers-in-view');
  const toggle = root.querySelector('.markers-in-view-toggle');
  window.PaddelbuchDashboardMap.getMap()._pbMarkersInView.refresh();
  if (toggle.getAttribute('aria-expanded') !== 'true') toggle.click();
  const note = root.querySelector('.markers-in-view-note');
  return {
    toggle: toggle.textContent,
    note: note.hidden ? '' : note.textContent,
    items: Array.from(root.querySelectorAll('.markers-in-view-item')).map(b => b.textContent)
  };
});

// Activates the first list entry matching `re` and returns the popup.
const openItem = (page, re) => page.evaluate((src) => {
  const re = new RegExp(src);
  const btn = Array.from(document.querySelectorAll('#dashboard-map .markers-in-view-item')).find(b => re.test(b.textContent));
  btn.focus();
  btn.click();
  // The newest popup (a closed one may still be fading out).
  const all = document.querySelectorAll('#dashboard-map .leaflet-popup-content');
  const c = all[all.length - 1];
  const sw = c && c.querySelector('.dashboard-popup-icon');
  return c && {
    text: c.textContent.replace(/\s+/g, ' ').trim(),
    href: (c.querySelector('a.popup-btn') || {}).getAttribute ? c.querySelector('a.popup-btn').getAttribute('href') : null,
    swatch: sw ? getComputedStyle(sw).backgroundColor : null,
    styled: c.querySelectorAll('[style]').length
  };
}, re.source);

const CH = [[45.818, 5.956], [47.808, 10.492]];
const firstView = page => page.evaluate((ch) => {
  const m = window.PaddelbuchDashboardMap.getMap();
  return { zoom: m.getZoom(), containsCH: m.getBounds().contains(ch) };
}, CH);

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
      // Each note sits directly under its section title.
      expect(await page.locator('.statistics-section-title + .statistics-section-note').count()).toBe(3);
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

    test('WP4: waterways and obstacles in the items list, with their values; popups link to the waterway', async ({ page }) => {
      const csp = await open(page, URL_);
      const W = L.locale === 'de' ? 'Gewässer' : 'Waterway';
      const prefix = L.locale === 'de' ? '' : '/en';

      await selectTab(page, 3); // coverage
      let list = await itemsList(page);
      const covered = new RegExp(`^${W}: .+, \\d+% ${L.locale === 'de' ? 'abgedeckt' : 'covered'}$`);
      expect(list.items.length).toBe(50);
      list.items.forEach(t => expect(t).toMatch(covered));
      expect(new Set(list.items).size).toBe(list.items.length);
      expect(list.note).toMatch(L.locale === 'de' ? /^50 von \d+ angezeigt/ : /^Showing 50 of \d+/);
      let pop = await openItem(page, covered);
      expect(pop.text).toMatch(L.locale === 'de' ? /Abgedeckt: \d+\.\d km von \d+\.\d km \(\d+%\)/ : /Covered: \d+\.\d km of \d+\.\d km \(\d+%\)/);
      expect(pop.href).toMatch(new RegExp(`^${prefix}/gewaesser/[a-z0-9-]+/$`));

      await selectTab(page, 2); // waterway freshness
      list = await itemsList(page);
      expect(list.items.length).toBeGreaterThan(0);
      list.items.forEach(t => expect(t.startsWith(W + ': ')).toBe(true));
      pop = await openItem(page, new RegExp(L.locale === 'de' ? 'Median-Alter' : 'median age'));
      expect(pop.href).toMatch(new RegExp(`^${prefix}/gewaesser/[a-z0-9-]+/$`));
      expect(pop.styled).toBe(0);
      expect(pop.swatch).not.toBe('rgba(0, 0, 0, 0)');

      await selectTab(page, 4); // obstacles
      list = await itemsList(page);
      list.items.forEach(t => expect(t).toMatch(L.locale === 'de' ? /^Hindernis: .+, (Portage unbekannt|Portage-Route verfügbar|Keine Portage-Route verfügbar)$/ : /^Obstacle: .+, (Portage unknown|Portage route available|No portage route available)$/));
      pop = await openItem(page, /./);
      expect(pop.text).toMatch(L.locale === 'de' ? /^(Portage unbekannt|Portage-Route verfügbar|Keine Portage-Route verfügbar)\S/ : /^(Portage unknown|Portage route available|No portage route available)\S/);

      expect(csp).toEqual([]);
    });

    test('WP4: on desktop the first map view stays at zoom 8 and shows all of Switzerland', async ({ page }) => {
      await open(page, URL_);
      await selectTab(page, 4);
      expect(await firstView(page)).toEqual({ zoom: 8, containsCH: true });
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

test.describe('language switch keeps the dashboard tab', () => {
  test.use({ viewport: { width: 1440, height: 900 } });
  test.beforeEach(async ({ context }) => {
    await serveSiteWithCsp(context);
  });

  const switchLink = page => page.locator('#nav-dropdown-lang + .dropdown-menu a[data-tinylytics-event="language.switch"]');
  const selectedId = page => page.$$eval('[role="tab"][aria-selected="true"]', ts => ts.map(t => t.dataset.dashboardId));

  for (const [from, to, prefixFrom, prefixTo] of [['de', 'en', '', '/en'], ['en', 'de', '/en', '']]) {
    test(`${from} -> ${to}: the link carries the tab and opens it in the other language`, async ({ page }) => {
      await open(page, `${prefixFrom}/offene-daten/datenqualitaet/`);
      await expect(switchLink(page)).toHaveAttribute('href', `${prefixTo}/offene-daten/datenqualitaet/`);
      await selectTab(page, 3);
      const id = (await selectedId(page))[0];
      const hash = new URL(page.url()).hash.slice(1);
      expect(hash).toBe('gewaesserabdeckung');
      await expect(switchLink(page)).toHaveAttribute('href', `${prefixTo}/offene-daten/datenqualitaet/#${hash}`);
      await page.locator('#nav-dropdown-lang').click();
      await switchLink(page).click();
      await page.waitForURL(`**${prefixTo}/offene-daten/datenqualitaet/#${hash}`);
      await page.waitForSelector('[role="tab"]');
      expect(await page.evaluate(() => document.documentElement.lang)).toBe(to);
      expect(await selectedId(page)).toEqual([id]);
      await expect(page.locator('#dashboard-map')).toBeVisible();
    });
  }

  test('an unknown hash adds nothing; other pages never carry a hash', async ({ page }) => {
    await open(page, '/offene-daten/datenqualitaet/#nope');
    await expect(switchLink(page)).toHaveAttribute('href', '/en/offene-daten/datenqualitaet/');
    await page.goto(ORIGIN + '/einstiegsorte/bootsrampe-speck/#gewaesserabdeckung', { waitUntil: 'load' });
    await expect(switchLink(page)).toHaveAttribute('href', '/en/einstiegsorte/bootsrampe-speck/');
  });
});

test.describe('data quality dashboards on a phone (de)', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  test.beforeEach(async ({ context }) => {
    await serveSiteWithCsp(context);
  });

  test('WP4: the first map view shows all of Switzerland and every obstacle, once', async ({ page }) => {
    await open(page, '/offene-daten/datenqualitaet/');
    await selectTab(page, 4);
    const view = await firstView(page);
    expect(view.containsCH).toBe(true);
    expect(view.zoom).toBeLessThan(7);
    expect(view.zoom).toBeGreaterThanOrEqual(6.5);
    const total = await page.evaluate(() => JSON.parse(document.getElementById('obstacle-portage-map-data').textContent).length);
    expect((await itemsList(page)).toggle).toMatch(new RegExp(`\\(${total}\\)$`));
    // A visitor's own zoom stays when they switch to another map tab.
    await page.evaluate(() => window.PaddelbuchDashboardMap.getMap().setZoom(9, { animate: false }));
    await selectTab(page, 3);
    expect((await firstView(page)).zoom).toBe(9);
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
