/**
 * Touch targets (C42), in a real browser.
 *
 * The map controls are drawn smaller than a fingertip (zoom and locate 30x30,
 * the filter button 34x34, the popup actions about 25px high). Each gets a
 * transparent ::after hit area instead of a bigger drawing, so nothing looks
 * different. This spec checks, on the home map at 1280x800, 768x1024 and
 * 390x844 (touch):
 *
 * - drawn sizes are the ones the site had before (34, 30, 36);
 * - the search box and the filter button stay aligned: same top, same height,
 *   10px apart (owner requirement);
 * - a point just outside each control's drawn edge, on the sides where the
 *   hit area grows, hits that control;
 * - hit areas never overlap: scanning across neighbours gives each control one
 *   contiguous run, in order, with nothing interleaved;
 * - hit areas do not reach the keyboard hint or the markers-in-view list;
 * - the search input is 16px on phones and 14.4px otherwise;
 * - on a phone, the popup actions grow up and down inside the popup, which
 *   keeps its size and gets no scrollbar;
 * - the language switcher marks the active language for screen readers;
 * - the data quality dashboard tabs (N22, 1280x800 and 390x844): drawn boxes
 *   unchanged, hit areas 4px (half the gap) past every edge, about 42px high,
 *   and no two overlap, also in the three wrapped rows on a phone.
 *
 * Local only: build with SEARCH_API_ENDPOINT set (any value, for example
 * https://search.paddelbuch.invalid), then `npm run test:browser`.
 */

const { test, expect } = require('@playwright/test');
const { ORIGIN, assertSiteBuilt, serveSite } = require('./site-from-disk');

assertSiteBuilt();

const VIEWPORTS = [
  { name: '1280x800', width: 1280, height: 800 },
  { name: '768x1024', width: 768, height: 1024 },
  { name: '390x844', width: 390, height: 844, phone: true }
];

// The hit area grows by this much past the drawn edge (px) on each side:
// [top, right, bottom, left]. Sides facing a neighbour are 0 or limited to the
// gap. These mirror _filter-panel.scss and _map.scss.
const GROWTH = {
  '.filter-panel-toggle': [6, 6, 6, 6],
  '.leaflet-control-zoom-in': [10, 7, 0, 7],
  '.leaflet-control-zoom-out': [0, 7, 10, 7],
  '.leaflet-control-locate a': [14, 7, 0, 7]
};
const DRAWN = {
  '.filter-panel-toggle': [34, 34],
  '.leaflet-control-zoom-in': [30, 30],
  '.leaflet-control-zoom-out': [30, 30],
  '.leaflet-control-locate a': [30, 30]
};

async function open(page, context, url) {
  await serveSite(context);
  await page.goto(ORIGIN + url, { waitUntil: 'load' });
  await page.waitForSelector('#map.leaflet-container');
  await page.waitForSelector('.search-box-input');
  await page.waitForSelector('.leaflet-control-locate a');
  await page.waitForTimeout(500);
}

const box = (page, sel) => page.locator(sel).first().boundingBox();

const SELS = ['.filter-panel-toggle', '#spot-search-input', '.leaflet-control-zoom-in', '.leaflet-control-zoom-out', '.leaflet-control-locate a'];

for (const vp of VIEWPORTS) {
  test.describe(`touch targets, ${vp.name}`, () => {
    let context, page;
    test.beforeEach(async ({ browser }) => {
      context = await browser.newContext({
        viewport: { width: vp.width, height: vp.height }, hasTouch: !!vp.phone, isMobile: !!vp.phone, reducedMotion: 'reduce'
      });
      page = await context.newPage();
      await open(page, context, '/');
    });
    test.afterEach(async () => { await context.close(); });

    test('drawn sizes are unchanged', async () => {
      for (const [sel, [w, h]] of Object.entries(DRAWN)) {
        const b = await box(page, sel);
        expect([sel, b.width, b.height]).toEqual([sel, w, h]);
      }
    });

    test('search box and filter button stay aligned', async () => {
      const panel = await box(page, '.filter-panel');
      const input = await box(page, '.search-box-input');
      const toggle = await box(page, '.filter-panel-toggle');
      expect(input.y).toBeCloseTo(panel.y, 1);
      expect(input.height).toBeCloseTo(panel.height, 1);
      expect(panel.height).toBe(36);
      // The 34px toggle sits 1px inside the panel's border: top and bottom edges line up.
      expect(toggle.y - panel.y).toBeCloseTo(1, 1);
      expect(input.x - (panel.x + panel.width)).toBeCloseTo(10, 1);
    });

    test('the search input is 16px on phones, 14.4px elsewhere', async () => {
      const size = await page.$eval('.search-box-input', e => getComputedStyle(e).fontSize);
      expect(size).toBe(vp.phone ? '16px' : '14.4px');
    });

    test('a point just outside a drawn edge hits the control, where the area grows', async () => {
      for (const [sel, grow] of Object.entries(GROWTH)) {
        const b = await box(page, sel);
        const cx = b.x + b.width / 2;
        const cy = b.y + b.height / 2;
        const pts = [
          ['top', cx, b.y - (grow[0] - 1)], ['right', b.x + b.width + (grow[1] - 1), cy],
          ['bottom', cx, b.y + b.height + (grow[2] - 1)], ['left', b.x - (grow[3] - 1), cy]
        ];
        for (const [side, x, y] of pts) {
          const i = ['top', 'right', 'bottom', 'left'].indexOf(side);
          const hit = await page.evaluate(([s, px, py]) => {
            const el = document.elementFromPoint(px, py);
            const c = document.querySelector(s);
            return !!el && (c === el || c.contains(el));
          }, [sel, x, y]);
          if (grow[i] > 0) expect(hit, `${sel} ${side} +${grow[i] - 1}px`).toBe(true);
        }
        // Past the stated growth, the control is not hit.
        const far = await page.evaluate(([s, px, py]) => {
          const el = document.elementFromPoint(px, py);
          const c = document.querySelector(s);
          return !!el && (c === el || c.contains(el));
        }, [sel, cx + b.width / 2 + GROWTH[sel][1] + 3, cy]);
        expect(far, `${sel} beyond right growth`).toBe(false);
      }
    });

    test('hit areas of neighbouring controls do not overlap', async () => {
      // Vertical scan through the zoom/locate column; horizontal scan through the filter/search row.
      const runs = await page.evaluate(([sels]) => {
        const owner = (x, y) => {
          const el = document.elementFromPoint(x, y);
          if (!el) return null;
          for (const s of sels) { const c = document.querySelector(s); if (c && (c === el || c.contains(el))) return s; }
          return null;
        };
        const r = s => document.querySelector(s).getBoundingClientRect();
        const collapse = a => a.filter((v, i) => v !== a[i - 1]).filter(v => v);
        const loc = r('.leaflet-control-locate a');
        const out = r('.leaflet-control-zoom-out');
        const x = loc.left + loc.width / 2;
        const col = [];
        for (let y = loc.top - 24; y <= out.bottom + 14; y += 0.5) col.push(owner(x, y));
        const tg = r('.filter-panel-toggle');
        const inp = r('#spot-search-input');
        const y2 = tg.top + tg.height / 2;
        const row = [];
        for (let x2 = tg.left - 10; x2 <= inp.left + 20; x2 += 0.5) row.push(owner(x2, y2));
        return { col: collapse(col), row: collapse(row) };
      }, [SELS]);
      expect(runs.col).toEqual(['.leaflet-control-locate a', '.leaflet-control-zoom-in', '.leaflet-control-zoom-out']);
      expect(runs.row).toEqual(['.filter-panel-toggle', '#spot-search-input']);
    });

    test('hit areas stay clear of the keyboard hint and the items list', async () => {
      const bad = [];
      const scan = (sel) => page.evaluate(([sels, selector]) => {
        const owner = (x, y) => {
          const el = document.elementFromPoint(x, y);
          if (!el) return null;
          for (const s of sels) { const c = document.querySelector(s); if (c && (c === el || c.contains(el))) return s; }
          return null;
        };
        const el = document.querySelector(selector);
        const r = el ? el.getBoundingClientRect() : null;
        if (!r || r.width < 3 || r.height < 3) return [selector + ' not shown'];
        const out = [];
        for (let y = r.top + 1; y < r.bottom - 1; y += 2) {
          for (let x = r.left + 1; x < r.right - 1; x += 2) {
            const o = owner(x, y);
            if (o && o !== '#spot-search-input') out.push(`${selector} covered by ${o} at ${x},${y}`);
          }
        }
        return out.slice(0, 5);
      }, [SELS, sel]);
      // The keyboard hint shows while the map has keyboard focus.
      await page.locator('#map').focus();
      await page.keyboard.press('Shift');
      await expect(page.locator('#map .map-keyboard-hint')).toBeVisible();
      bad.push(...await scan('.map-keyboard-hint-text'));
      // The items list shows while its toggle has focus.
      await page.locator('#map .markers-in-view-toggle').focus();
      await page.keyboard.press('Enter');
      bad.push(...await scan('.markers-in-view'));
      expect(bad).toEqual([]);
    });

    test('the active language is marked for screen readers', async () => {
      const toggle = page.locator('#nav-dropdown-lang');
      await expect(toggle).toHaveAttribute('aria-label', 'Sprache: Deutsch');
      await expect(toggle).toContainText('Sprache');
      await expect(page.locator('.dropdown-item.active[hreflang="de"]')).toHaveAttribute('aria-current', 'true');
      await expect(page.locator('.dropdown-item[hreflang="en"]')).not.toHaveAttribute('aria-current', /.*/);
    });
  });
}

// N22 (WP3): the data quality dashboard tabs. Drawn 33.7px high with 8px
// gaps; the ::after grows 4px (half the gap) on every side. On a phone the
// German tabs wrap into three rows, so the vertical gaps matter too.
for (const vp of [{ name: '1280x800', width: 1280, height: 800 }, { name: '390x844', width: 390, height: 844, phone: true }]) {
  test(`dashboard tabs, ${vp.name}: hit areas grow into half the gap, drawn boxes unchanged, no overlap`, async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: vp.width, height: vp.height }, hasTouch: !!vp.phone, isMobile: !!vp.phone, reducedMotion: 'reduce'
    });
    const page = await context.newPage();
    await serveSite(context);
    await page.goto(ORIGIN + '/offene-daten/datenqualitaet/', { waitUntil: 'load' });
    await page.waitForSelector('.dashboard-switcher-btn');
    const rects = () => page.$$eval('.dashboard-switcher-btn', bs => bs.map(b => {
      const r = b.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height };
    }));
    const drawn = await rects();
    expect(drawn.length).toBe(5);

    // Drawn sizes and positions are what they are with the hit areas removed.
    await page.addStyleTag({ content: '.dashboard-switcher-btn::after{display:none!important}.dashboard-switcher-btn{position:static!important}' });
    expect(await rects()).toEqual(drawn);
    await page.addStyleTag({ content: '.dashboard-switcher-btn::after{display:block!important}.dashboard-switcher-btn{position:relative!important}' });
    for (const r of drawn) expect(r.h).toBeCloseTo(33.67, 1);
    if (vp.phone) expect(new Set(drawn.map(r => Math.round(r.y))).size).toBe(3);

    const info = await page.evaluate(() => {
      const bs = Array.from(document.querySelectorAll('.dashboard-switcher-btn'));
      const own = (x, y) => { const el = document.elementFromPoint(x, y); return bs.findIndex(b => b === el || b.contains(el)); };
      const hit = bs.map((b) => {
        const r = b.getBoundingClientRect();
        const a = getComputedStyle(b, '::after');
        // The ::after is placed from the padding box (inside the border).
        const cs = getComputedStyle(b);
        const bw = side => parseFloat(cs['border' + side + 'Width']);
        return {
          left: r.left + bw('Left') + parseFloat(a.left), right: r.right - bw('Right') - parseFloat(a.right),
          top: r.top + bw('Top') + parseFloat(a.top), bottom: r.bottom - bw('Bottom') - parseFloat(a.bottom)
        };
      });
      const probes = bs.map((b, i) => {
        const r = b.getBoundingClientRect();
        const cx = r.left + r.width / 2;
        const cy = r.top + r.height / 2;
        return {
          i,
          near: [own(cx, r.top - 3), own(r.right + 3, cy), own(cx, r.bottom + 3), own(r.left - 3, cy)],
          far: [own(cx, r.top - 6), own(cx, r.bottom + 6)]
        };
      });
      return { hit, probes };
    });
    for (const h of info.hit) {
      expect(h.bottom - h.top).toBeCloseTo(33.67 + 8, 1); // about 42px: the 8px gap caps it
    }
    for (const p of info.probes) {
      expect(p.near, `tab ${p.i} 3px outside each edge`).toEqual([p.i, p.i, p.i, p.i]);
      expect(p.far.includes(p.i), `tab ${p.i} 6px outside`).toBe(false);
    }
    // No two hit areas overlap (they may touch in the middle of a gap).
    for (let i = 0; i < info.hit.length; i++) {
      for (let j = i + 1; j < info.hit.length; j++) {
        const a = info.hit[i]; const b = info.hit[j];
        const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        expect(ox > 0.01 && oy > 0.01, `tabs ${i} and ${j} overlap`).toBe(false);
      }
    }
    await context.close();
  });
}

test('English language switcher names the current language', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  await serveSite(context);
  await page.goto(ORIGIN + '/en/', { waitUntil: 'load' });
  await expect(page.locator('#nav-dropdown-lang')).toHaveAttribute('aria-label', 'Language: English');
  await expect(page.locator('.dropdown-item.active[hreflang="en"]')).toHaveAttribute('aria-current', 'true');
  await context.close();
});

test('phone popup actions: taller hit areas, same popup, no scrollbar', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, reducedMotion: 'reduce' });
  const page = await context.newPage();
  await open(page, context, '/');
  await page.waitForFunction(() => window.paddelbuchMap && document.querySelector('.leaflet-marker-icon'), null, { timeout: 20000 });
  const opened = await page.evaluate(() => {
    const map = window.paddelbuchMap;
    let best = null;
    map.eachLayer(l => { if (!best && l.getPopup && l.getPopup() && l.getLatLng && map.getBounds().contains(l.getLatLng())) best = l; });
    if (best) { map.setView(best.getLatLng(), map.getZoom(), { animate: false }); best.openPopup(); }
    return !!best;
  });
  expect(opened).toBe(true);
  await expect(page.locator('.leaflet-popup-content .popup-btn').first()).toBeVisible();
  await page.waitForTimeout(500);
  const info = await page.evaluate(() => {
    const content = document.querySelector('.leaflet-popup-content');
    const btns = Array.from(content.querySelectorAll('.popup-btn'));
    const hits = (b, dy) => {
      const r = b.getBoundingClientRect();
      const el = document.elementFromPoint(r.left + r.width / 2, dy < 0 ? r.top + dy : r.bottom + dy);
      return !!el && (el === b || b.contains(el));
    };
    return {
      noScrollbar: content.scrollHeight <= content.clientHeight && content.scrollWidth <= content.clientWidth,
      buttons: btns.map(b => ({ h: b.getBoundingClientRect().height, above: hits(b, -8), below: hits(b, 8), farAbove: hits(b, -12), farBelow: hits(b, 12) })),
      // Sweep the row between and around the buttons: no point is owned by two, and each button's run is contiguous.
      run: (() => {
        const r0 = btns[0].getBoundingClientRect();
        const y = r0.top + r0.height / 2;
        const seq = [];
        for (let x = content.getBoundingClientRect().left; x < content.getBoundingClientRect().right; x += 0.5) {
          const el = document.elementFromPoint(x, y);
          seq.push(btns.findIndex(b => b === el || b.contains(el)));
        }
        return seq.filter((v, i) => v !== seq[i - 1]).filter(v => v >= 0);
      })()
    };
  });
  expect(info.noScrollbar).toBe(true);
  for (const b of info.buttons) {
    expect(b.h).toBeLessThan(30);
    expect(b.above).toBe(true);
    expect(b.below).toBe(true);
    expect(b.farAbove).toBe(false);
    expect(b.farBelow).toBe(false);
  }
  expect(new Set(info.run).size).toBe(info.run.length);
  await context.close();
});
