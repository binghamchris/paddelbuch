/**
 * Data quality dashboards in a real browser, under the deployed CSP, de and en.
 *
 * WP1 (C29, C33, N23): on every tab each legend entry shows its count, each
 * chart canvas is role="img" named with every legend entry's text, the map
 * tabs' shares add up to 100, and the longer legends fit a phone screen.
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
  });
}

test.describe('data quality dashboards on a phone (de)', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  test.beforeEach(async ({ context }) => {
    await serveSiteWithCsp(context);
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
