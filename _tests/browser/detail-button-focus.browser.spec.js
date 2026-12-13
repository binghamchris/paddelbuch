/**
 * Details page buttons from the keyboard, in a real browser.
 *
 * Tabs from the top of a spot, an obstacle, a notice and a waterway details
 * page to each button in the details pane (the close X; on the spot page
 * also Navigate and the Copy buttons). Each one, focused from the keyboard:
 *   - has the popup action links' ring: navy outline, white inset shadow,
 *     square corners (radius 0 on every corner), drawn inside the element;
 *   - shows that ring on all four sides in the screenshot: navy at the edge
 *     (0-2 px in), and on the filled buttons white 2-4 px in, so nothing
 *     clips it (the spot pane has overflow-x: hidden);
 *   - lies inside every ancestor that clips its overflow.
 * After a mouse click on the same button there is no ring.
 *
 * Local only: build the site first, then `npm run test:browser`.
 */

const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { ORIGIN, assertSiteBuilt, serveSite } = require('./site-from-disk');

assertSiteBuilt();

const SITE = path.join(__dirname, '..', '..', '_site');
const NAVY = [27, 30, 67];      // $focus-ring-outer
const WHITE = [255, 255, 255];  // $focus-ring-inner

// The named page when it was built, else the first built page of that type.
function page(dir, slug) {
  if (fs.existsSync(path.join(SITE, dir, slug, 'index.html'))) return '/' + dir + '/' + slug + '/';
  const any = fs.readdirSync(path.join(SITE, dir)).find(s => fs.existsSync(path.join(SITE, dir, s, 'index.html')));
  return '/' + dir + '/' + any + '/';
}

const PAGES = [
  { type: 'spot', url: page('einstiegsorte', 'gottlieben-bootsrampe'),
    buttons: ['.detail-close-btn', '.navigate-btn', '.copy-btn >> nth=0', '.copy-btn >> nth=1'] },
  { type: 'obstacle', url: page('hindernisse', 'aarberg-stauwehr'), buttons: ['.detail-close-btn'] },
  { type: 'notice', url: page('gewaesserereignisse', 'bauarbeiten-bruecke-mellingen'), buttons: ['.detail-close-btn'] },
  { type: 'waterway', url: page('gewaesser', 'zurichsee'), buttons: ['.detail-close-btn'] }
];
const FILLED = sel => sel !== '.detail-close-btn';

test.beforeEach(async ({ context }) => {
  await serveSite(context);
});

// Waits for running transitions first: Bootstrap's .btn fades its
// box-shadow in over 0.15s.
const ringStyle = locator => locator.evaluate(async el => {
  await Promise.all(document.getAnimations().map(a => a.finished.catch(() => {})));
  const cs = getComputedStyle(el);
  const r = el.getBoundingClientRect();
  // Every ancestor that clips overflow must contain the element.
  const clippedBy = [];
  for (let a = el.parentElement; a; a = a.parentElement) {
    const s = getComputedStyle(a);
    if (/hidden|auto|scroll|clip/.test(s.overflowX + s.overflowY)) {
      const c = a.getBoundingClientRect();
      if (r.left < c.left - 0.5 || r.right > c.right + 0.5 || r.top < c.top - 0.5 || r.bottom > c.bottom + 0.5) {
        clippedBy.push(a.className || a.tagName);
      }
    }
  }
  return {
    outline: cs.outlineStyle === 'none' ? '' : cs.outlineStyle + ' ' + cs.outlineWidth + ' ' + cs.outlineColor,
    outlineWidth: parseFloat(cs.outlineWidth) || 0,
    outlineOffset: parseFloat(cs.outlineOffset) || 0,
    boxShadow: cs.boxShadow === 'none' ? '' : cs.boxShadow,
    radii: [cs.borderTopLeftRadius, cs.borderTopRightRadius, cs.borderBottomRightRadius, cs.borderBottomLeftRadius],
    focusVisible: el.matches(':focus-visible'),
    clippedBy
  };
});

// Share of pixels of colour `rgb` along each side of the element's
// screenshot, at the best of the given depths (px in from the edge).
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
    return {
      top: best(k => band(xs.map(i => [i, k]))), bottom: best(k => band(xs.map(i => [i, h - 1 - k]))),
      left: best(k => band(ys.map(i => [k, i]))), right: best(k => band(ys.map(i => [w - 1 - k, i])))
    };
  }, [png, rgb, depths]);
}

async function tabTo(page, locator, max) {
  const handle = await locator.elementHandle();
  for (let i = 1; i <= max; i++) {
    await page.keyboard.press('Tab');
    if (await page.evaluate(el => document.activeElement === el, handle)) return i;
  }
  return -1;
}

for (const vp of [{ name: 'desktop', width: 1280, height: 800 }, { name: 'mobile', width: 390, height: 844 }]) {
  for (const p of PAGES) {
    test(`${p.type} details (${vp.name}): every button shows the popup link ring on keyboard focus, none after a click`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto(ORIGIN + p.url, { waitUntil: 'load' });
      // Clicks must not leave the page (Navigate opens a new tab, the X goes home).
      await page.evaluate(() => document.addEventListener('click', e => {
        if (e.target.closest('#detail-pane, .detail-close-btn, .navigate-btn')) e.preventDefault();
      }, true));

      for (const sel of p.buttons) {
        const btn = page.locator(sel);
        await expect(btn).toHaveCount(1);
        // Tab on from wherever focus is (the previous button, or the page top).
        expect(await tabTo(page, btn, 80), 'Tab reaches ' + sel).toBeGreaterThan(0);
        await btn.scrollIntoViewIfNeeded();
        const ring = await ringStyle(btn);
        expect(ring.focusVisible).toBe(true);
        expect(ring.outline).toBe('solid 2px rgb(27, 30, 67)');
        expect(ring.boxShadow).toBe('rgb(255, 255, 255) 0px 0px 0px 4px inset');
        expect(ring.radii).toEqual(['0px', '0px', '0px', '0px']);
        expect(ring.outlineOffset).toBeLessThanOrEqual(-ring.outlineWidth);
        expect(ring.clippedBy, sel + ' is clipped by').toEqual([]);

        const navy = await bandBySide(page, btn, NAVY, [0, 1]);
        console.log(`${p.type} ${vp.name} ${sel} navy band by side: ${JSON.stringify(navy)}`);
        for (const side of ['top', 'right', 'bottom', 'left']) expect(navy[side], sel + ' navy ' + side).toBeGreaterThan(0.8);
        if (FILLED(sel)) {
          const white = await bandBySide(page, btn, WHITE, [2, 3, 4]);
          for (const side of ['top', 'right', 'bottom', 'left']) expect(white[side], sel + ' white ' + side).toBeGreaterThan(0.8);
        }
      }

      // A mouse click focuses the button without :focus-visible: no ring.
      // Focus is moved off first: clicking the element that already has
      // keyboard focus keeps :focus-visible, as a browser should.
      for (const sel of p.buttons) {
        await page.evaluate(() => document.activeElement && document.activeElement.blur());
        const btn = page.locator(sel);
        await btn.click();
        const ring = await ringStyle(btn);
        expect(ring.focusVisible, sel + ' :focus-visible after click').toBe(false);
        expect(ring.boxShadow, sel + ' shadow after click').toBe('');
        expect(ring.outline, sel + ' outline after click').not.toBe('solid 2px rgb(27, 30, 67)');
        await page.mouse.move(0, 0);
      }
    });
  }
}
