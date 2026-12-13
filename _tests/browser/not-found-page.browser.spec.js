/**
 * The 404 page in a real browser (UX C13), served the way the Amplify custom
 * rules in deploy/frontend-deploy.yaml serve it: for a path with no file, the
 * locale's 404 page with HTTP 404, under the deployed CSP.
 *
 * Checks, in both languages and at several depths: the status is 404, the
 * title and heading are localised, the header is there, the link goes back to
 * the locale's map, nothing breaks the CSP, no map script or style loads, and
 * existing pages and files are not touched by the rules.
 *
 * Local only: `bundle exec rake build:site`, then `npm run test:browser`.
 */

const { test, expect } = require('@playwright/test');
const { ORIGIN, assertSiteBuilt, serveSiteWithCsp } = require('./site-from-disk');

assertSiteBuilt();

const CASES = [
  { locale: 'de', path: '/diese-seite-gibt-es-nicht/', title: 'Seite nicht gefunden', link: '/', linkText: 'Zur\u00fcck zur Karte' },
  { locale: 'de', path: '/einstiegsorte/gibt-es-nicht/', title: 'Seite nicht gefunden', link: '/', linkText: 'Zur\u00fcck zur Karte' },
  { locale: 'en', path: '/en/no-such-page/', title: 'Page Not Found', link: '/en/', linkText: 'Back to map' },
  { locale: 'en', path: '/en/einstiegsorte/no-such-spot/', title: 'Page Not Found', link: '/en/', linkText: 'Back to map' }
];

for (const c of CASES) {
  test(`404 (${c.locale}) ${c.path}: localised page with HTTP 404 under the CSP`, async ({ page, context }) => {
    await serveSiteWithCsp(context, { amplify404: true });
    const problems = [];
    page.on('console', m => {
      if (m.type() === 'error' && !/status of 404/.test(m.text())) problems.push(m.text());
      if (/Content Security Policy|Refused to/.test(m.text())) problems.push(m.text());
    });
    page.on('pageerror', e => problems.push(`pageerror: ${e.message}`));
    const requested = [];
    page.on('request', r => requested.push(r.url()));

    const response = await page.goto(ORIGIN + c.path, { waitUntil: 'load' });
    expect(response.status()).toBe(404);

    await expect(page).toHaveTitle(`${c.title} | Paddel Buch`);
    await expect(page.locator('html')).toHaveAttribute('lang', c.locale);
    await expect(page.locator('h1')).toHaveText(c.title);
    await expect(page.locator('header .navbar-brand, header a').first()).toBeVisible();

    const back = page.locator('a.error-page-btn');
    await expect(back).toHaveText(c.linkText);
    await expect(back).toHaveAttribute('href', c.link);

    // The page's own stylesheet applied (the old inline <style> was blocked).
    const minHeight = await page.locator('.error-page-row').evaluate(el => getComputedStyle(el).minHeight);
    expect(parseFloat(minHeight)).toBeGreaterThan(0);

    for (const u of requested) {
      expect(u).not.toMatch(/leaflet|maplibre|L\.Control\.Locate/i);
    }
    expect(problems).toEqual([]);
  });
}

test('the 404 rules leave existing pages and files alone', async ({ page, context }) => {
  await serveSiteWithCsp(context, { amplify404: true });
  for (const p of ['/', '/en/', '/einstiegsorte/bootsrampe-speck/', '/api/spots-de.json',
    '/sitemap-index.xml', '/assets/css/application.css', '/404.html', '/en/404.html']) {
    const res = await page.goto(ORIGIN + p);
    expect(res.status(), p).toBe(200);
  }
});
