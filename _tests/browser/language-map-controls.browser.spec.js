/**
 * The map controls in the page language, in a real browser (C37).
 *
 * Leaflet and the locate plugin write their own English titles and labels at
 * runtime ("Zoom in", "Close popup", "A JavaScript library for interactive
 * maps"), so a scan of the built HTML cannot see them. On the German and
 * English home map, a spot, an obstacle, a notice and the dashboards this
 * reads every rendered title, aria-label, alt and placeholder and every line
 * of visible text, and fails on a UI string of the other language
 * (foreignUiStrings in _tests/helpers/language-rules.js). It also opens a
 * popup on the dashboard map and checks the close button's name.
 *
 * Local only: build the site first, then `npm run test:browser`.
 */

const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { ORIGIN, SITE, assertSiteBuilt, serveSite } = require('./site-from-disk');
const R = require('../helpers/language-rules');

assertSiteBuilt();

function firstSlug(dir) {
  const abs = path.join(SITE, dir);
  return fs.existsSync(abs) ? fs.readdirSync(abs).filter((d) => fs.existsSync(path.join(abs, d, 'index.html'))).sort()[0] : null;
}

const PAGES = [
  { name: 'home', url: '/', map: '#map' },
  { name: 'spot', url: '/einstiegsorte/gottlieben-bootsrampe/', map: '#spot-map' },
  { name: 'obstacle', url: '/hindernisse/' + firstSlug('hindernisse') + '/', map: '#obstacle-map' },
  { name: 'notice', url: '/gewaesserereignisse/' + firstSlug('gewaesserereignisse') + '/', map: '#notice-map', optional: !firstSlug('gewaesserereignisse') },
  { name: 'dashboards', url: '/offene-daten/datenqualitaet/', map: '#dashboard-map' }
];

const EXPECTED = {
  de: { zoomIn: 'Hineinzoomen', zoomOut: 'Herauszoomen', popupClose: 'Popup schliessen', improve: 'Karte verbessern' },
  en: { zoomIn: 'Zoom in', zoomOut: 'Zoom out', popupClose: 'Close popup', improve: 'Improve this map' }
};

for (const locale of ['de', 'en']) {
  const prefix = locale === 'en' ? '/en' : '';
  const foreign = R.foreignUiStrings(locale === 'de' ? 'en' : 'de');

  for (const p of PAGES) {
    test(`${locale} ${p.name}: no ${locale === 'de' ? 'English' : 'German'} UI text, map controls localised`, async ({ page, context }) => {
      test.skip(!!p.optional, 'no notice page in this build');
      await serveSite(context);
      await page.goto(ORIGIN + prefix + p.url);
      await page.waitForSelector(p.map + ' .leaflet-control-zoom-in', { state: 'attached' });

      const found = await page.evaluate(() => {
        const out = [];
        document.querySelectorAll('[title], [aria-label], [alt], [placeholder]').forEach((el) => {
          ['title', 'aria-label', 'alt', 'placeholder'].forEach((a) => {
            const v = el.getAttribute(a);
            if (v) out.push({ where: el.tagName.toLowerCase() + '[' + a + ']', text: v });
          });
        });
        document.body.innerText.split('\n').forEach((line) => out.push({ where: 'text', text: line }));
        return out;
      });
      const bad = found
        .map(({ where, text }) => ({ where, text: R.normalise(text) }))
        .filter(({ text }) => foreign.has(text))
        .map(({ where, text }) => where + ': ' + text);
      expect(bad).toEqual([]);

      const zoomIn = page.locator(p.map + ' .leaflet-control-zoom-in');
      await expect(zoomIn).toHaveAttribute('title', EXPECTED[locale].zoomIn);
      await expect(zoomIn).toHaveAttribute('aria-label', EXPECTED[locale].zoomIn);
      await expect(page.locator(p.map + ' .leaflet-control-zoom-out')).toHaveAttribute('title', EXPECTED[locale].zoomOut);
      if (p.name !== 'dashboards') {
        await expect(page.locator(p.map + ' .leaflet-control-attribution')).toContainText(EXPECTED[locale].improve);
      }
    });
  }

  test(`${locale} dashboards: the popup close button is named in the page language`, async ({ page, context }) => {
    await serveSite(context);
    await page.goto(ORIGIN + prefix + '/offene-daten/datenqualitaet/');
    await page.waitForSelector('#dashboard-map .leaflet-control-zoom-in', { state: 'attached' });
    await page.evaluate(() => {
      const map = window.PaddelbuchDashboardMap.getMap();
      window.L.popup().setLatLng(map.getCenter()).setContent('<p>x</p>').openOn(map);
    });
    await expect(page.locator('#dashboard-map .leaflet-popup-close-button'))
      .toHaveAttribute('aria-label', EXPECTED[locale].popupClose);
  });
}
