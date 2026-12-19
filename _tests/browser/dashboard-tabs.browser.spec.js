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
 * - axe-core: no serious or critical violation on Statistics and on a map tab;
 * - the side list (design option G, A11y F2) at 1440 (de, en), 1024, 768,
 *   390 and 320: beside the panel from 992px, above it below; row sizes;
 *   the selected-state cues as computed (6px navy left border, bold,
 *   chevron) on two tabs, also in forced colours; hover text contrast;
 *   Up/Down keys; nothing moves on a switch; the map fills the panel width,
 *   Leaflet's size matches its box and the first view shows Switzerland;
 *   the focus ring is not clipped; text spacing and 320px reflow.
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
      // The list is vertical: Up and Down do what Left and Right do.
      await expect(page.locator('[role="tablist"]')).toHaveAttribute('aria-orientation', 'vertical');
      await page.keyboard.press('ArrowDown');
      expect(await activeId(page)).toBe('dashboard-tab-obstacle-portage');
      await page.keyboard.press('ArrowDown');
      expect(await activeId(page)).toBe('dashboard-tab-statistics');
      await page.keyboard.press('ArrowUp');
      await page.keyboard.press('ArrowUp');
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

// ---------------------------------------------------------------------------
// The side list (design option G, A11y finding F2).

const NAVY = 'rgb(27, 30, 67)';
const VIEWS = [
  { name: '1440 de', width: 1440, height: 900, url: '/offene-daten/datenqualitaet/', side: true, rowH: 52, zoom: 8 },
  { name: '1440 en', width: 1440, height: 900, url: '/en/offene-daten/datenqualitaet/', side: true, rowH: 52, zoom: 8 },
  { name: '1280 de', width: 1280, height: 800, url: '/offene-daten/datenqualitaet/', side: true, rowH: 52, zoom: 7.75 },
  { name: '1024 de', width: 1024, height: 768, url: '/offene-daten/datenqualitaet/', side: true, rowH: 52, zoom: 7.5 },
  { name: '768 de', width: 768, height: 1024, url: '/offene-daten/datenqualitaet/', side: false, rowH: 48 },
  { name: '390 de', width: 390, height: 844, url: '/offene-daten/datenqualitaet/', side: false, rowH: 48, phone: true }
];

// Per tab: box, border-left, weight, chevron visibility, text and background
// colours (background composited over the white page).
const tabStates = page => page.$$eval('[role="tab"]', ts => ts.map((t) => {
  const r = t.getBoundingClientRect();
  const cs = getComputedStyle(t);
  const ch = t.querySelector('svg.dashboard-switcher-chevron');
  return {
    id: t.dataset.dashboardId, sel: t.getAttribute('aria-selected') === 'true',
    x: r.x, y: r.y, w: r.width, h: r.height,
    bw: cs.borderLeftWidth, bs: cs.borderLeftStyle, bc: cs.borderLeftColor,
    weight: cs.fontWeight, chevron: ch ? getComputedStyle(ch).visibility : null,
    color: cs.color, bg: cs.backgroundColor, deco: cs.textDecorationLine
  };
}));
const boxOf = (page, sel) => page.$eval(sel, (e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom }; });

function rgb(c) {
  const m = /rgba?\(([^)]+)\)/.exec(c);
  const v = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
  return { r: v[0], g: v[1], b: v[2], a: v.length > 3 ? v[3] : 1 };
}
function over(c, base) {
  return { r: c.r * c.a + base.r * (1 - c.a), g: c.g * c.a + base.g * (1 - c.a), b: c.b * c.a + base.b * (1 - c.a), a: 1 };
}
function contrast(a, b) {
  const L = (c) => {
    const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
  };
  const [x, y] = [L(a), L(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
const WHITE = { r: 255, g: 255, b: 255, a: 1 };

function expectSelectedCues(states, id) {
  for (const t of states) {
    if (t.id === id) {
      expect(t.sel, t.id).toBe(true);
      expect([t.bw, t.bs, t.bc], `${t.id} bar`).toEqual(['6px', 'solid', NAVY]);
      expect(t.weight).toBe('700');
      expect(t.chevron).toBe('visible');
      const bg = over(rgb(t.bg), WHITE);
      expect(contrast(rgb(t.color), bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(rgb(t.bc), bg), 'bar vs tint').toBeGreaterThanOrEqual(3);
      expect(contrast(rgb(t.bc), WHITE), 'bar vs page').toBeGreaterThanOrEqual(3);
    } else {
      expect(t.sel, t.id).toBe(false);
      expect(t.bw, `${t.id} has no bar`).toBe('0px');
      expect(t.weight).toBe('400');
      expect(t.chevron).toBe('hidden');
      expect(contrast(rgb(t.color), over(rgb(t.bg), WHITE))).toBeGreaterThanOrEqual(4.5);
    }
  }
}

for (const V of VIEWS) {
  test.describe(`side list (option G), ${V.name}`, () => {
    test.use({ viewport: { width: V.width, height: V.height }, isMobile: !!V.phone, hasTouch: !!V.phone });
    test.beforeEach(async ({ context }) => { await serveSite(context); });

    test('layout, row sizes, selected-state cues on two tabs, nothing moves, map fills the panel', async ({ page }) => {
      await open(page, V.url);
      await page.evaluate(() => document.fonts.ready);
      await expect(page.locator('[role="tablist"]')).toHaveAttribute('aria-orientation', 'vertical');
      const list = await boxOf(page, '[role="tablist"]');
      const panel = await boxOf(page, '#dashboard-panel');
      if (V.side) {
        expect(list.w).toBeCloseTo(272, 1);
        expect(panel.x - list.right, 'gap list to panel').toBeCloseTo(32, 1);
        expect(panel.y).toBeCloseTo(list.y, 1);
      } else {
        expect(list.x).toBeCloseTo(panel.x, 1);
        expect(list.w).toBeCloseTo(panel.w, 1);
        expect(panel.y).toBeGreaterThanOrEqual(list.bottom);
      }
      const first = await tabStates(page);
      first.forEach((t) => {
        expect(t.h, `${t.id} height`).toBeCloseTo(V.rowH, 1);
        expect(t.w, `${t.id} width`).toBeCloseTo(list.w, 1);
        expect(t.x).toBeCloseTo(list.x, 1);
      });
      expectSelectedCues(first, 'statistics');

      // A map tab: the cues move, nothing else does.
      await page.locator('#dashboard-tab-coverage').click();
      await expect(page.locator('#dashboard-map')).toBeVisible();
      await page.mouse.move(0, 0);
      const second = await tabStates(page);
      expectSelectedCues(second, 'coverage');
      second.forEach((t, i) => {
        for (const k of ['x', 'y', 'w', 'h']) expect(Math.abs(t[k] - first[i][k]), `${t.id} ${k}`).toBeLessThan(0.5);
      });
      expect(Math.abs((await boxOf(page, '#dashboard-panel')).y - panel.y)).toBeLessThan(0.5);

      // The map is as wide as the panel; Leaflet measured the same box; the
      // first view shows all of Switzerland.
      const mapBox = await boxOf(page, '#dashboard-map');
      expect(mapBox.w).toBeCloseTo(panel.w, 1);
      expect(mapBox.x).toBeCloseTo(panel.x, 1);
      const view = await page.evaluate(() => {
        const m = window.PaddelbuchDashboardMap.getMap();
        return { size: m.getSize(), ch: m.getBounds().contains([[45.818, 5.956], [47.808, 10.492]]), zoom: m.getZoom() };
      });
      expect(view.size.x).toBe(Math.round(mapBox.w));
      expect(view.ch).toBe(true);
      // Beside the list the map is 624 / 804 / 984 px wide at 1024 / 1280 / 1440:
      // the first view fits (quarter-step zoom) or, at 984, stays at zoom 8.
      if (V.zoom) expect(view.zoom).toBe(V.zoom);

      // Other map tabs keep the same map width, height and left edge (its top
      // follows each tab's description and legend, as before).
      for (const id of ['freshness', 'obstacle-portage', 'spot-freshness']) {
        await page.locator('#dashboard-tab-' + id).click();
        const b = await boxOf(page, '#dashboard-map');
        for (const k of ['x', 'w', 'h']) expect(Math.abs(b[k] - mapBox[k]), `${id} map ${k}`).toBeLessThan(0.5);
        expect((await page.evaluate(() => window.PaddelbuchDashboardMap.getMap().getSize().x))).toBe(view.size.x);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
    });

    test('hover keeps text contrast at 4.5:1 or more (underline, no lighter fill)', async ({ page }) => {
      test.skip(!!V.phone, 'no hover on a touch screen');
      await open(page, V.url);
      await page.locator('#dashboard-tab-freshness').hover();
      const t = (await tabStates(page)).find(x => x.id === 'freshness');
      expect(t.deco).toBe('underline');
      expect(contrast(rgb(t.color), over(rgb(t.bg), WHITE))).toBeGreaterThanOrEqual(4.5);
      // The selected row under the pointer too.
      await page.locator('#dashboard-tab-statistics').hover();
      const s = (await tabStates(page)).find(x => x.id === 'statistics');
      expect(contrast(rgb(s.color), over(rgb(s.bg), WHITE))).toBeGreaterThanOrEqual(4.5);
    });

    test('forced colours: the selected row keeps its bar (Highlight), bold text and chevron', async ({ page }) => {
      await page.emulateMedia({ forcedColors: 'active' });
      await open(page, V.url + '#gewaesseraktualitaet');
      const states = await tabStates(page);
      const sel = states.find(t => t.sel);
      expect(sel.id).toBe('freshness');
      expect([sel.bw, sel.bs]).toEqual(['6px', 'solid']);
      expect(sel.weight).toBe('700');
      expect(sel.chevron).toBe('visible');
      const others = states.filter(t => !t.sel);
      others.forEach((t) => {
        expect(t.bw).toBe('0px');
        expect(t.weight).toBe('400');
        expect(t.chevron).toBe('hidden');
      });
      // The system Highlight colour, not the text colour of the other rows.
      const hl = await page.evaluate(() => { const d = document.createElement('div'); d.style.color = 'Highlight'; document.body.appendChild(d); const c = getComputedStyle(d).color; d.remove(); return c; });
      expect(sel.bc).toBe(hl);
      expect(sel.bc).not.toBe(others[0].color);
    });

    test('the focus ring is drawn inside every row and nothing clips it', async ({ page }) => {
      await open(page, V.url);
      await page.locator('h1').evaluate(h => { h.tabIndex = -1; h.focus(); });
      await page.keyboard.press('Tab');
      for (let i = 0; i < 5; i++) {
        const ring = await page.evaluate(() => {
          const el = document.activeElement;
          const cs = getComputedStyle(el);
          const r = el.getBoundingClientRect();
          // Every ancestor that could clip (overflow other than visible) holds the whole row.
          let clipped = false;
          for (let a = el.parentElement; a && a !== document.documentElement; a = a.parentElement) {
            const s = getComputedStyle(a);
            if (s.overflowX !== 'visible' || s.overflowY !== 'visible') {
              const b = a.getBoundingClientRect();
              if (r.left < b.left - 0.5 || r.right > b.right + 0.5 || r.top < b.top - 0.5 || r.bottom > b.bottom + 0.5) clipped = true;
            }
          }
          return { id: el.id, style: cs.outlineStyle, width: cs.outlineWidth, offset: cs.outlineOffset, shadow: cs.boxShadow, clipped, inView: r.left >= 0 && r.right <= document.documentElement.clientWidth };
        });
        expect(ring.id).toMatch(/^dashboard-tab-/);
        expect([ring.style, ring.width, ring.offset]).toEqual(['solid', '2px', '-2px']);
        expect(ring.shadow).toMatch(/inset/);
        expect(ring.clipped, ring.id).toBe(false);
        expect(ring.inView).toBe(true);
        await page.keyboard.press('ArrowDown');
      }
    });

    test('text spacing (WCAG 1.4.12): labels fit and selecting moves nothing', async ({ page }) => {
      await open(page, V.url);
      await page.addStyleTag({ content: '*{line-height:1.5!important;letter-spacing:.12em!important;word-spacing:.16em!important}p{margin-bottom:2em!important}' });
      await page.evaluate(() => document.fonts.ready);
      const before = await tabStates(page);
      const fits = await page.$$eval('[role="tab"]', ts => ts.map(t => t.scrollWidth <= t.clientWidth + 0.5));
      expect(fits).toEqual([true, true, true, true, true]);
      await page.locator('#dashboard-tab-obstacle-portage').click();
      const after = await tabStates(page);
      after.forEach((t, i) => {
        expect(t.h).toBeGreaterThanOrEqual(V.rowH - 0.5);
        for (const k of ['y', 'h']) expect(Math.abs(t[k] - before[i][k]), `${t.id} ${k}`).toBeLessThan(0.5);
      });
    });
  });
}

test('320px reflow: the tab list and the panel fit the width (the header overflow is F3, separate)', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true });
  await serveSite(context);
  const page = await context.newPage();
  await open(page, '/offene-daten/datenqualitaet/');
  const fit = await page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    return ['[role="tablist"]', '#dashboard-panel', '#dashboard-tab-obstacle-portage'].map((s) => {
      const r = document.querySelector(s).getBoundingClientRect();
      return r.left >= 0 && r.right <= vw;
    });
  });
  expect(fit).toEqual([true, true, true]);
  await context.close();
});
