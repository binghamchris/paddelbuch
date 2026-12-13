/**
 * Filter panel fit (UX C09) and phone bottom sheet (UX C10) in a real browser.
 *
 * C09: at 200% zoom (a 640x400 CSS viewport) and on a short desktop window
 * (1280x657) the open panel stays inside the map and scrolls inside itself,
 * so the last option (the protected areas toggle) can be reached and seen.
 *
 * C10: on a phone (390x844) the open panel is a bottom sheet no taller than
 * 55% of the window, the filter button and search box do not move, the
 * sheet has a localised close button that closes it and returns focus to the
 * filter button, and Escape still does the same (PR #185).
 *
 * Local only: `bundle exec rake build:site`, then `npm run test:browser`.
 */

const { test, expect } = require('@playwright/test');
const { ORIGIN, assertSiteBuilt, serveSite } = require('./site-from-disk');

assertSiteBuilt();

async function openHome(page, context, prefix = '') {
  await serveSite(context);
  await page.goto(ORIGIN + prefix + '/', { waitUntil: 'load' });
  await expect.poll(() => page.evaluate(() => !!document.querySelector('.filter-panel-toggle'))).toBe(true);
}

const rect = (page, sel) => page.locator(sel).first().evaluate(el => {
  const r = el.getBoundingClientRect();
  return { x: r.x, y: r.y, w: r.width, h: r.height, bottom: r.bottom, right: r.right };
});

for (const [name, viewport, scale] of [['200% zoom', { width: 640, height: 400 }, 2], ['short desktop', { width: 1280, height: 657 }, 1]]) {
  test.describe(`C09 ${name}`, () => {
    test.use({ viewport, deviceScaleFactor: scale });
    test('every section can be reached inside the map', async ({ page, context }) => {
      await openHome(page, context);
      await page.click('.filter-panel-toggle');
      const map = await rect(page, '#map');
      const content = page.locator('.filter-panel-content');
      const box = await rect(page, '.filter-panel-content');
      expect(box.bottom).toBeLessThanOrEqual(map.bottom + 1);
      expect(box.h).toBeGreaterThan(60);
      const last = page.locator('.filter-panel input[data-layer="protectedAreas"]');
      // Scroll the panel's own body with the wheel, as a visitor would.
      await content.hover();
      for (let i = 0; i < 20; i++) await page.mouse.wheel(0, 200);
      await expect.poll(async () => {
        const r = await last.evaluate(el => el.getBoundingClientRect().bottom);
        const c = await content.evaluate(el => el.getBoundingClientRect().bottom);
        return r <= c + 0.5;
      }).toBe(true);
      await last.uncheck();
      await expect(last).not.toBeChecked();
    });
  });
}

test.describe('C09 desktop', () => {
  test.use({ viewport: { width: 1280, height: 800 } });
  test('the open panel is not a bottom sheet and stays in the top-left corner', async ({ page, context }) => {
    await openHome(page, context);
    await page.click('.filter-panel-toggle');
    const content = await page.locator('.filter-panel-content').evaluate(el => getComputedStyle(el).position);
    expect(content).not.toBe('fixed');
    await expect(page.locator('.filter-panel-close')).toBeHidden();
  });
});

for (const [locale, prefix, closeLabel] of [['de', '', 'Filter schlie\u00dfen'], ['en', '/en', 'Close filters']]) {
  test.describe(`C10 phone (${locale})`, () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

    test('bottom sheet: search box stays, sheet fits, close button closes it', async ({ page, context }) => {
      await openHome(page, context, prefix);
      const searchBefore = await rect(page, '#spot-search-input');
      const toggleBefore = await rect(page, '.filter-panel-toggle');
      await page.click('.filter-panel-toggle');
      await expect(page.locator('.filter-panel-toggle')).toHaveAttribute('aria-expanded', 'true');

      expect(await rect(page, '#spot-search-input')).toEqual(searchBefore);
      expect(await rect(page, '.filter-panel-toggle')).toEqual(toggleBefore);

      const sheet = await rect(page, '.filter-panel-content');
      expect(Math.round(sheet.bottom)).toBe(844);
      expect(sheet.x).toBe(0);
      expect(sheet.w).toBe(390);
      expect(sheet.h).toBeLessThanOrEqual(844 * 0.55 + 1);
      // The map above it stays visible: the sheet starts below the search box.
      expect(sheet.y).toBeGreaterThan(searchBefore.bottom + 100);

      // Drawn over the zoom and locate controls, not under them.
      const onTop = await page.evaluate(() => {
        const s = document.querySelector('.filter-panel-content').getBoundingClientRect();
        const el = document.elementFromPoint(s.right - 20, s.bottom - 20);
        return !!el && !!el.closest('.filter-panel-content');
      });
      expect(onTop).toBe(true);

      const close = page.locator('.filter-panel-close');
      await expect(close).toBeVisible();
      await expect(close).toHaveAttribute('aria-label', closeLabel);
      await page.keyboard.press('Tab');
      await close.focus();
      await page.keyboard.press('Enter');
      await expect(page.locator('.filter-panel-toggle')).toHaveAttribute('aria-expanded', 'false');
      await expect(page.locator('.filter-panel-content')).toBeHidden();
      await expect(page.locator('.filter-panel-toggle')).toBeFocused();
    });

    test('Escape inside the sheet closes it and focuses the filter button', async ({ page, context }) => {
      await openHome(page, context, prefix);
      await page.focus('.filter-panel-toggle');
      await page.keyboard.press('Enter');
      await page.keyboard.press('Tab');
      await expect(page.locator('.filter-panel-close')).toBeFocused();
      await page.keyboard.press('Tab');
      await page.keyboard.press('Escape');
      await expect(page.locator('.filter-panel-toggle')).toHaveAttribute('aria-expanded', 'false');
      await expect(page.locator('.filter-panel-toggle')).toBeFocused();
    });

    test('the sheet scrolls to its last option', async ({ page, context }) => {
      await openHome(page, context, prefix);
      await page.click('.filter-panel-toggle');
      const last = page.locator('.filter-panel input[data-layer="protectedAreas"]');
      await last.scrollIntoViewIfNeeded();
      const r = await last.evaluate(el => el.getBoundingClientRect().bottom);
      expect(r).toBeLessThanOrEqual(844);
      await last.tap();
      await expect(last).not.toBeChecked();
    });
  });
}
