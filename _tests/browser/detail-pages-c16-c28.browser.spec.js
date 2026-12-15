/**
 * Detail page fixes C25 (own marker) and C26 (copy feedback), in a real browser.
 *
 *  - The details page of a rejected ('Ort ohne Zutritt') spot draws its own
 *    marker at the centre of its map, and the filter panel's no-entry
 *    checkbox is ticked. An accepted spot page and the home map keep it off.
 *  - Copy button, with the deployed Permissions-Policy (clipboard-write=()):
 *    no console warning, the label changes to 'Kopiert' for 1.5 s, the text is
 *    announced in the polite status region, the button keeps its size, and
 *    the label is restored. A failed copy shows 'Fehler' (announced as 'Kopieren fehlgeschlagen').
 *
 * Local only: build the site first, then `npm run test:browser`.
 */

const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { ORIGIN, SITE, assertSiteBuilt, serveSite } = require('./site-from-disk');

assertSiteBuilt();

// The first built spot page (in directory order) whose map-config says rejected / not rejected.
function spotPage(rejected) {
  const dir = path.join(SITE, 'einstiegsorte');
  const marker = rejected ? '"isRejected": true' : '"isRejected": false';
  const slug = fs.readdirSync(dir).find((s) => {
    const f = path.join(dir, s, 'index.html');
    return fs.existsSync(f) && fs.readFileSync(f, 'utf-8').includes(marker)
      && (rejected || fs.readFileSync(f, 'utf-8').includes('data-copy-gps'));
  });
  return '/einstiegsorte/' + slug + '/';
}

test.beforeEach(async ({ context }) => {
  await serveSite(context, { permissionsPolicy: true });
});

const noEntryBox = (page) => page.locator('input[data-layer="noEntry"]');

async function openFilterPanel(page) {
  await page.waitForSelector('input[data-layer="noEntry"]', { state: 'attached' });
}

test.describe('C25: the rejected spot is on its own map', () => {
  test('rejected spot page: marker at the map centre, checkbox ticked', async ({ page }) => {
    await page.goto(ORIGIN + spotPage(true));
    await openFilterPanel(page);
    await expect(noEntryBox(page)).toBeChecked();

    const map = page.locator('#spot-map');
    const marker = map.locator('.leaflet-marker-icon').first();
    await expect(marker).toBeVisible({ timeout: 15000 });
    const m = await marker.boundingBox();
    const c = await map.boundingBox();
    // The spot is at the centre; the icon sits within 60 px of it.
    expect(Math.abs(m.x + m.width / 2 - (c.x + c.width / 2))).toBeLessThan(60);
    expect(Math.abs(m.y + m.height / 2 - (c.y + c.height / 2))).toBeLessThan(60);
  });

  test('unticking the checkbox removes the own marker, ticking brings it back', async ({ page }) => {
    await page.goto(ORIGIN + spotPage(true));
    await openFilterPanel(page);
    const markers = page.locator('#spot-map .leaflet-marker-icon');
    await expect(markers.first()).toBeVisible({ timeout: 15000 });
    // Markers anchored (bottom centre) within 25 px of the map centre: the spot's own.
    const atCentre = () => page.evaluate(() => {
      const c = document.querySelector('#spot-map').getBoundingClientRect();
      return [...document.querySelectorAll('#spot-map .leaflet-marker-icon')].filter((el) => {
        const r = el.getBoundingClientRect();
        return Math.abs(r.x + r.width / 2 - (c.x + c.width / 2)) < 25 && Math.abs(r.bottom - (c.y + c.height / 2)) < 25;
      }).length;
    });
    await expect.poll(atCentre).toBe(1);
    await page.click('.filter-panel-toggle');
    await noEntryBox(page).uncheck();
    await expect.poll(atCentre).toBe(0);
    await noEntryBox(page).check();
    await expect.poll(atCentre).toBe(1);
  });

  test('accepted spot page and home map: checkbox not ticked', async ({ page }) => {
    await page.goto(ORIGIN + spotPage(false));
    await openFilterPanel(page);
    await expect(noEntryBox(page)).not.toBeChecked();

    await page.goto(ORIGIN + '/');
    await openFilterPanel(page);
    await expect(noEntryBox(page)).not.toBeChecked();
  });
});

test.describe('C26: copy feedback under the deployed Permissions-Policy', () => {
  async function setup(page, { execResult = true } = {}) {
    const warnings = [];
    page.on('console', (msg) => { if (msg.type() === 'warning' || msg.type() === 'error') warnings.push(msg.text()); });
    await page.addInitScript((result) => {
      window.__clipboardWriteCalls = 0;
      const orig = navigator.clipboard && navigator.clipboard.writeText;
      if (orig) {
        navigator.clipboard.writeText = function () { window.__clipboardWriteCalls++; return orig.apply(this, arguments); };
      }
      document.execCommand = function (cmd) { return cmd === 'copy' ? result : false; };
    }, execResult);
    await page.goto(ORIGIN + spotPage(false));
    return warnings;
  }

  test('success: label, announcement, stable size, restore, no warning', async ({ page }) => {
    const warnings = await setup(page);
    const btn = page.locator('[data-copy-gps]');
    const status = page.locator('#copy-status');
    await expect(status).toHaveAttribute('aria-live', 'polite');
    await expect(status).toHaveAttribute('role', 'status');

    const before = await btn.boundingBox();
    expect(await btn.innerText()).toBe('Kopieren');
    await btn.click();

    await expect(btn).toHaveAttribute('data-copy-state', 'copied');
    expect(await btn.innerText()).toBe('Kopiert');
    await expect(status).toHaveText('Kopiert');
    const during = await btn.boundingBox();
    expect(during.width).toBeCloseTo(before.width, 0);
    expect(during.height).toBeCloseTo(before.height, 0);

    await expect(btn).not.toHaveAttribute('data-copy-state', /./, { timeout: 3000 });
    expect(await btn.innerText()).toBe('Kopieren');
    await expect(status).toHaveText('');
    const after = await btn.boundingBox();
    expect(after.width).toBeCloseTo(before.width, 0);

    expect(await page.evaluate(() => window.__clipboardWriteCalls)).toBe(0);
    expect(warnings.filter((w) => /clipboard/i.test(w))).toEqual([]);
  });

  test('failure: "Fehler" shown, "Kopieren fehlgeschlagen" announced, then restored', async ({ page }) => {
    await setup(page, { execResult: false });
    const btn = page.locator('[data-copy-gps]');
    await btn.click();
    await expect(btn).toHaveAttribute('data-copy-state', 'failed');
    expect(await btn.innerText()).toBe('Fehler');
    await expect(page.locator('#copy-status')).toHaveText('Kopieren fehlgeschlagen');
    await expect(btn).not.toHaveAttribute('data-copy-state', /./, { timeout: 3000 });
    expect(await btn.innerText()).toBe('Kopieren');
  });

  // The button box must be identical at rest, copied and failed, in both languages.
  for (const [prefix, copied, failed, announced] of [['', 'Kopiert', 'Fehler', 'Kopieren fehlgeschlagen'], ['/en', 'Copied', 'Failed', 'Copy failed']]) {
    test('button box is identical in rest, copied and failed states (' + (prefix || '/de') + ')', async ({ page }) => {
      await setup(page);
      await page.goto(ORIGIN + prefix + spotPage(false));
      const btn = page.locator('[data-copy-gps]');
      // Button box and label cell box: the cell shows a label that outgrows the
      // shared grid cell even when the button itself has a fixed width.
      const box = async () => {
        const b = await btn.boundingBox();
        const l = await btn.locator('.copy-btn-labels').boundingBox();
        return [b.width, b.height, l.width, l.height];
      };
      const rest = await box();
      // All three labels share one grid cell: same top, and the cell is one line tall.
      const spans = await btn.evaluate((b) => ['rest', 'done', 'failed'].map((n) => {
        const r = b.querySelector('.copy-btn-' + n).getBoundingClientRect();
        return [r.top, r.height];
      }));
      expect(spans[1]).toEqual(spans[0]);
      expect(spans[2]).toEqual(spans[0]);
      expect(rest[3]).toBeCloseTo(spans[0][1], 0);
      // Copied
      await page.evaluate(() => { document.execCommand = () => true; });
      await btn.click();
      await expect(btn).toHaveAttribute('data-copy-state', 'copied');
      expect(await btn.innerText()).toBe(copied);
      expect(await box()).toEqual(rest);
      await expect(btn).not.toHaveAttribute('data-copy-state', /./, { timeout: 3000 });
      // Failed
      await page.evaluate(() => { document.execCommand = () => false; });
      await btn.click();
      await expect(btn).toHaveAttribute('data-copy-state', 'failed');
      expect(await btn.innerText()).toBe(failed);
      await expect(page.locator('#copy-status')).toHaveText(announced);
      expect(await box()).toEqual(rest);
      await page.screenshot({ path: process.env.COPY_SHOT_DIR ? process.env.COPY_SHOT_DIR + '/copy-3-failed' + (prefix ? '-en' : '') + '.png' : undefined, clip: await (async () => { const b = await btn.boundingBox(); return { x: Math.max(b.x - 40, 0), y: Math.max(b.y - 20, 0), width: b.width + 80, height: b.height + 40 }; })() });
      console.log('COPYBOX [button w, h, label cell w, h] ' + (prefix || '/de') + ' ' + JSON.stringify(rest));
    });
  }

  test('English page says Copied', async ({ page }) => {
    await setup(page);
    await page.goto(ORIGIN + '/en' + spotPage(false));
    const btn = page.locator('[data-copy-gps]');
    await btn.click();
    expect(await btn.innerText()).toBe('Copied');
    await expect(page.locator('#copy-status')).toHaveText('Copied');
  });
});

// C24: the ended box is decided in the browser from the visitor's date, so a
// notice that ended after the build shows the box and one the build had as
// ended hides it again.
test.describe('C24: ended notice box in the browser', () => {
  // The first built notice page with an end date, and that end date.
  function noticePage() {
    const dir = path.join(SITE, 'gewaesserereignisse');
    for (const slug of fs.readdirSync(dir)) {
      const f = path.join(dir, slug, 'index.html');
      if (!fs.existsSync(f)) continue;
      const m = /data-notice-ended data-end-date="(\d{4}-\d{2}-\d{2})"/.exec(fs.readFileSync(f, 'utf-8'));
      if (m) return { url: '/gewaesserereignisse/' + slug + '/', end: m[1] };
    }
    throw new Error('No built notice page with an end date');
  }
  const box = (page) => page.locator('[data-notice-ended]');

  async function openOn(page, isoDay) {
    const { url } = noticePage();
    await page.clock.setFixedTime(new Date(isoDay + 'T12:00:00'));
    await page.goto(ORIGIN + url);
    await page.waitForSelector('[data-notice-ended]', { state: 'attached' });
  }

  test('a day after the end date: the box is visible, with title and text', async ({ page }) => {
    const { end } = noticePage();
    const next = new Date(end + 'T12:00:00'); next.setDate(next.getDate() + 1);
    await openOn(page, next.toISOString().slice(0, 10));
    await expect(box(page)).toBeVisible();
    await expect(box(page)).toContainText('Beendet');
    await expect(box(page)).toContainText('Dieses Gewässerereignis ist beendet.');
    await expect(box(page)).toHaveAttribute('role', 'note');
  });

  test('on the end date: the box is hidden (the end date still counts as active)', async ({ page }) => {
    await openOn(page, noticePage().end);
    await expect(box(page)).toBeHidden();
  });

  test('a day before the end date: the box is hidden', async ({ page }) => {
    const { end } = noticePage();
    const prev = new Date(end + 'T12:00:00'); prev.setDate(prev.getDate() - 1);
    await openOn(page, prev.toISOString().slice(0, 10));
    await expect(box(page)).toBeHidden();
  });

  test('without JavaScript the build-time default stays', async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    await serveSite(context, { permissionsPolicy: true });
    const page = await context.newPage();
    const { url, end } = noticePage();
    await page.goto(ORIGIN + url);
    const today = new Date().toLocaleDateString('sv-SE');
    if (end >= today) await expect(box(page)).toBeHidden(); else await expect(box(page)).toBeVisible();
    await context.close();
  });
});
