/**
 * Navbar dropdowns from the keyboard, in a real browser.
 *
 * Each header dropdown (Seen, Fluesse, Offene Daten, Ueber, Sprache) is
 * opened with Enter and walked with ArrowDown, on desktop and in the
 * collapsed mobile navbar, in both languages. For every keyboard-focused
 * item:
 *   - its text colour and background equal the mouse-hover ones for that
 *     item (they were white text on the light hover background), except the
 *     current language (.active): it keeps its own blue background and white
 *     text, since the hover colour (navy) is 3.55:1 on that blue;
 *   - its text has >= 4.5:1 contrast against its background;
 *   - it shows the square two-tone ring drawn inside it, with one band
 *     >= 3:1 against the item's background: white at the edge (against the
 *     navy menu), navy 2px further in (against the item), each found in
 *     the screenshot on all four sides.
 * Holding Enter on a focused item keeps that look (no white flash).
 * Mouse hover is checked too: navy text on the light hover background and no
 * ring.
 *
 * Local only: build the site first, then `npm run test:browser`.
 */

const { test, expect } = require('@playwright/test');
const { ORIGIN, assertSiteBuilt, serveSite } = require('./site-from-disk');

assertSiteBuilt();

const MENUS = ['lakes', 'rivers', 'opendata', 'about', 'lang'];
const NAVY = 'rgb(27, 30, 67)';      // $swisscanoe-blue, hover text and outer ring band
const WHITE = 'rgb(255, 255, 255)';  // $focus-ring-inner

test.beforeEach(async ({ context }) => {
  await serveSite(context);
});

// Text colour, background and ring of the item that has focus or the given item.
// Waits for running transitions (Bootstrap fades .nav-link colour over 0.15s).
const itemStyle = (page, menu, index) => page.evaluate(async ([menu, index]) => {
  await Promise.all(document.getAnimations().map(a => a.finished.catch(() => {})));
  const parse = c => {
    const m = c.match(/rgba?\(([^)]+)\)/);
    const v = m[1].split(',').map(Number);
    return { r: v[0], g: v[1], b: v[2], a: v.length > 3 ? v[3] : 1 };
  };
  const over = (f, b) => ({ r: f.r * f.a + b.r * (1 - f.a), g: f.g * f.a + b.g * (1 - f.a), b: f.b * f.a + b.b * (1 - f.a), a: 1 });
  const lum = c => {
    const ch = x => { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); };
    return 0.2126 * ch(c.r) + 0.7152 * ch(c.g) + 0.0722 * ch(c.b);
  };
  const ratio = (x, y) => { const a = lum(x), b = lum(y); return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); };
  const items = Array.from(document.querySelectorAll('[aria-labelledby="nav-dropdown-' + menu + '"] .dropdown-item'));
  const el = index === undefined ? document.activeElement : items[index];
  const text = el.querySelector('.nav-link');
  const cs = getComputedStyle(el);
  const menuBg = parse(getComputedStyle(el.closest('.dropdown-menu')).backgroundColor);
  const bg = over(parse(cs.backgroundColor), menuBg);
  const fg = parse(getComputedStyle(text).color);
  const shadow = cs.boxShadow.match(/rgba?\([^)]+\)/);
  return {
    index: items.indexOf(el),
    active: el.classList.contains('active'),
    color: getComputedStyle(text).color,
    background: cs.backgroundColor,
    textContrast: ratio(fg, bg),
    outline: cs.outlineStyle === 'none' ? '' : cs.outlineStyle + ' ' + cs.outlineWidth + ' ' + cs.outlineColor,
    outlineOffset: cs.outlineOffset,
    boxShadow: cs.boxShadow,
    ringContrast: cs.outlineStyle === 'none' ? 0 : Math.max(
      ratio(parse(cs.outlineColor), bg), shadow ? ratio(parse(shadow[0]), bg) : 0),
    focusVisible: el.matches(':focus-visible'),
    count: items.length
  };
}, [menu, index]);

// Share of pixels of colour `rgb` along each edge of the element's
// screenshot, at the best of the given depths (px in from the edge), on the
// weakest side.
async function bandBySide(page, locator, rgb, depths) {
  const png = (await locator.screenshot({ animations: 'disabled' })).toString('base64');
  return page.evaluate(async ([b64, rgb, depths]) => {
    const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    const x = c.getContext('2d'); x.drawImage(img, 0, 0);
    const d = x.getImageData(0, 0, img.width, img.height).data; const w = img.width, h = img.height;
    const is = (px, py) => { const p = (py * w + px) * 4; return d[p] === rgb[0] && d[p + 1] === rgb[1] && d[p + 2] === rgb[2]; };
    const band = pts => pts.filter(([px, py]) => is(px, py)).length / pts.length;
    const xs = [], ys = [];
    for (let i = 6; i < w - 6; i++) xs.push(i);
    for (let i = 6; i < h - 6; i++) ys.push(i);
    const best = f => Math.max.apply(null, depths.map(f));
    return Math.min(best(k => band(xs.map(i => [i, k]))), best(k => band(xs.map(i => [i, h - 1 - k]))),
      best(k => band(ys.map(i => [k, i]))), best(k => band(ys.map(i => [w - 1 - k, i]))));
  }, [png, rgb, depths]);
}

async function tabsTo(page, selector, max) {
  for (let i = 1; i <= max; i++) {
    await page.keyboard.press('Tab');
    if (await page.evaluate(s => !!document.activeElement && document.activeElement.matches(s), selector)) return i;
  }
  return -1;
}

for (const locale of ['de', 'en']) {
  for (const vp of [{ name: 'desktop', width: 1280, height: 800 }, { name: 'mobile', width: 390, height: 844 }]) {
    test(`navbar dropdowns (${locale}, ${vp.name}): keyboard focus looks like mouse hover, readable, with a ring`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto(ORIGIN + (locale === 'de' ? '/' : '/en/'), { waitUntil: 'load' });

      if (vp.name === 'mobile') {
        expect(await tabsTo(page, '.navbar-toggler', 5)).toBeGreaterThan(0);
        await page.keyboard.press('Enter');
        await page.waitForSelector('#main-navbar.show');
        await page.waitForFunction(() => !document.querySelector('#main-navbar.collapsing'));
      }

      for (const menu of MENUS) {
        const toggle = '#nav-dropdown-' + menu;
        expect(await tabsTo(page, toggle, 10), 'Tab reaches ' + toggle).toBeGreaterThan(0);
        await page.keyboard.press('Enter');
        await expect(page.locator(toggle)).toHaveAttribute('aria-expanded', 'true');

        const keyboard = [];
        const count = (await itemStyle(page, menu, 0)).count;
        for (let i = 0; i < count; i++) {
          await page.keyboard.press('ArrowDown');
          const s = await itemStyle(page, menu);
          expect(s.index, menu + ': ArrowDown ' + (i + 1) + ' focuses item ' + i).toBe(i);
          // The ring is visible: white at the edge, 0-2 px in, where it meets
          // the navy menu; navy 2-4 px in, on the item's own background. The
          // other order would merge each band with what is next to it.
          s.whiteBand = await bandBySide(page, page.locator(':focus'), [255, 255, 255], [0, 1]);
          s.navyBand = await bandBySide(page, page.locator(':focus'), [27, 30, 67], [2, 3]);
          keyboard.push(s);
        }
        await page.keyboard.press('Escape');
        await expect(page.locator(toggle)).toHaveAttribute('aria-expanded', 'false');

        // Mouse: open with a click, hover each item.
        await page.locator(toggle).click();
        await expect(page.locator(toggle)).toHaveAttribute('aria-expanded', 'true');
        const items = page.locator(`[aria-labelledby="nav-dropdown-${menu}"] .dropdown-item`);
        for (let i = 0; i < count; i++) {
          await items.nth(i).hover();
          const h = await itemStyle(page, menu, i);
          const k = keyboard[i];
          const label = `${menu} item ${i}`;
          expect(h.outline, label + ': no ring on mouse hover').toBe('');

          expect(k.focusVisible, label).toBe(true);
          expect(k.textContrast, label + ': text contrast on keyboard focus').toBeGreaterThanOrEqual(4.5);
          expect(k.outline, label + ': ring on keyboard focus').toBe('solid 2px ' + NAVY);
          expect(k.outlineOffset, label).toBe('-4px');
          expect(k.boxShadow, label).toBe(WHITE + ' 0px 0px 0px 2px inset');
          expect(k.ringContrast, label + ': ring contrast').toBeGreaterThanOrEqual(3);
          expect(k.whiteBand, label + ': white band on every side').toBeGreaterThanOrEqual(0.9);
          expect(k.navyBand, label + ': navy band on every side').toBeGreaterThanOrEqual(0.9);

          if (k.active) {
            // Current language: Bootstrap's active look, as at rest.
            expect(k.color, label).toBe(WHITE);
          } else {
            expect(h.color, label + ': hover text').toBe(NAVY);
            expect(k.color, label + ': keyboard text = hover text').toBe(h.color);
            expect(k.background, label + ': keyboard background = hover background').toBe(h.background);
          }
        }
        await page.mouse.move(1, vp.height - 1);
        await page.keyboard.press('Escape');
        await page.locator(toggle).focus();
      }
    });
  }
}

test('navbar dropdown: holding Enter on a keyboard-focused item keeps its hover look', async ({ page, context }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(ORIGIN + '/', { waitUntil: 'load' });
  // Keep the page: the item's click (navigation) is cancelled.
  await page.evaluate(() => document.addEventListener('click', e => {
    if (e.target.closest('.dropdown-item')) e.preventDefault();
  }, true));
  expect(await tabsTo(page, '#nav-dropdown-lakes', 10)).toBeGreaterThan(0);
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowDown');
  const before = await itemStyle(page, 'lakes');
  // Trusted key down without key up, so a pressed (:active) state would show.
  const cdp = await context.newCDPSession(page);
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
  const held = await itemStyle(page, 'lakes');
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  expect(before.color).toBe(NAVY);
  expect(held.color).toBe(NAVY);
  expect(held.background).toBe(before.background);
  expect(held.textContrast).toBeGreaterThanOrEqual(4.5);
});
