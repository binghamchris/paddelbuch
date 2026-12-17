/**
 * Home welcome card with the map legend, and the legend chip (UX C06), in a
 * real browser.
 *
 * - First home view of a tab session: the card shows (German and English
 *   copy, the eight legend symbols with the map's own marker images), the
 *   chip does not. Reload: the chip, no card. A new session: the card again.
 * - Storage: only the pbwelcome sessionStorage key; no cookie, no
 *   localStorage, no query or hash.
 * - No flash: a visitor who has seen the card never has it on screen, not
 *   even for a frame; with JavaScript off neither the card nor the chip shows.
 * - Focus: page load leaves focus alone; Tab reaches the card after the
 *   search box and before the markers-in-view list; "Zur Karte" focuses the
 *   map (with its keyboard ring), "Einstiegsort suchen" the search box,
 *   Escape in the card the map; from 768 px the chip brings the whole card
 *   back with focus on its X (accessible name "Einführung und Legende
 *   anzeigen"), and Escape returns focus to the chip.
 * - The filter panel closes the card and hides the chip while it is open.
 * - Phones: the short card; its "Legende anzeigen" and the chip (named
 *   "Legende anzeigen") open the legend as a bottom sheet exactly as tall as
 *   the search results pane on phones; its title row stays put and the
 *   legend below it scrolls (at 390x844 it has to), by keyboard too. A
 *   window resized across 768 px: the chip's name and what it opens follow.
 * - Header row: the title's optical centre (between cap height and
 *   x-height) within 1.5 px of the X's centre, and as far below the card's
 *   top edge as the search results pane's header text is below the pane's,
 *   desktop and phone, de and en.
 * - Tips: Swiss Canoe Öko Tip first (DOM, desktop grid, phone sheet); on
 *   desktop in the first column, on one line, in de and en.
 * - Legend spacing, desktop grid and phone sheet: the icons of one column
 *   share a centre line, vertically adjacent icons are at least 4 px apart
 *   and the rows at most 8 px, and each label's first line is centred on
 *   its icon.
 * - The search box and the filter button keep their places (same top,
 *   36 px tall, 10 px apart) with the card open, at 1440x900, 768x1024 and
 *   390x844.
 * - Square corners on the card, its buttons and the chip (computed style).
 * - axe-core: no serious or critical violation with the card, the legend
 *   card and the legend sheet open.
 *
 * Local only: build with SEARCH_API_ENDPOINT set (any value, for example
 * https://search.paddelbuch.invalid), then `npm run test:browser`.
 */

const path = require('path');
const { test, expect } = require('@playwright/test');
const { ORIGIN, assertSiteBuilt, serveSite } = require('./site-from-disk');

assertSiteBuilt();

const AXE = path.join(__dirname, '..', '..', 'node_modules', 'axe-core', 'axe.min.js');
const KEY = 'pbwelcome:v1:seen';

async function openHome(page, url = '/') {
  await page.goto(ORIGIN + url, { waitUntil: 'load' });
  await page.waitForFunction(() => window.PaddelbuchMarkerRegistry && window.PaddelbuchMarkerRegistry.size() > 0,
    null, { timeout: 30000 });
  await expect(page.locator('[data-map-loading]')).toBeHidden({ timeout: 20000 });
}

const card = page => page.locator('#home-welcome');
const chip = page => page.locator('.home-welcome-chip');
const focused = (page, sel) => page.evaluate(s => !!document.activeElement && document.activeElement.matches(s), sel);

// The legend's icons (pin images and tip Beads) on screen: the vertical
// gaps between each icon and the next one below it in the same column, the
// largest gap between a row and the next one below it in its column (rows
// of one grid line share a height, so a wrapped label does not count), how
// far apart the centres of one column are, and how far each label's first
// line is from its icon's centre.
async function legendGeometry(page) {
  return page.evaluate(() => {
    const rows = [...document.querySelectorAll('#home-welcome .home-welcome-list li')].filter(li => li.getBoundingClientRect().height > 0);
    const icons = rows.map(li => {
      const i = li.querySelector('.home-welcome-pin, .home-welcome-bead').getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(li.lastElementChild);
      const line = range.getClientRects()[0];
      const r = li.getBoundingClientRect();
      return { cx: (i.left + i.right) / 2, cy: (i.top + i.bottom) / 2, top: i.top, bottom: i.bottom,
        rowTop: r.top, rowBottom: r.bottom, line: (line.top + line.bottom) / 2 };
    });
    const columns = [];
    for (const icon of icons) {
      const col = columns.find(c => Math.abs(c[0].cx - icon.cx) < 20);
      if (col) col.push(icon); else columns.push([icon]);
    }
    const gaps = [];
    const rowGaps = [];
    let centreSpread = 0;
    for (const col of columns) {
      col.sort((a, b) => a.top - b.top);
      for (let k = 1; k < col.length; k++) {
        gaps.push(col[k].top - col[k - 1].bottom);
        // Within one list only: the phone sheet sets its groups off by more.
        if (col[k].rowTop - col[k - 1].rowBottom < 12) rowGaps.push(col[k].rowTop - col[k - 1].rowBottom);
      }
      centreSpread = Math.max(centreSpread, Math.max(...col.map(c => c.cx)) - Math.min(...col.map(c => c.cx)));
    }
    return { count: icons.length, columns: columns.length, minGap: Math.min(...gaps), maxRowGap: Math.max(...rowGaps),
      rowGapCount: rowGaps.length, centreSpread,
      lineOffset: Math.max(...icons.map(i => Math.abs(i.cy - i.line))) };
  });
}

// The header row: where the label's optical centre (the middle between the
// centres of its cap height and its x-height, from the font's own glyph
// metrics) sits against the X icon's centre, and how far the label's cap
// top is below the top inner edge of its pane.
async function headGeometry(page, labelSel, xSel, paneSel) {
  await page.evaluate(() => document.fonts.ready);
  return page.evaluate(([labelSel, xSel, paneSel]) => {
    const label = document.querySelector(labelSel);
    const probe = document.createElement('span');
    probe.style.display = 'inline-block';
    probe.style.height = '0';
    label.appendChild(probe);
    const baseline = probe.getBoundingClientRect().bottom;
    probe.remove();
    const cs = getComputedStyle(label);
    const ctx = document.createElement('canvas').getContext('2d');
    ctx.font = cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;
    const cap = ctx.measureText('H').actualBoundingBoxAscent;
    const xh = ctx.measureText('x').actualBoundingBoxAscent;
    const x = document.querySelector(xSel).getBoundingClientRect();
    const pane = document.querySelector(paneSel);
    const top = pane.getBoundingClientRect().top + parseFloat(getComputedStyle(pane).borderTopWidth);
    return { offset: (baseline - cap / 2 + baseline - xh / 2) / 2 - (x.top + x.bottom) / 2, capTop: baseline - cap - top };
  }, [labelSel, xSel, paneSel]);
}

// The search results pane shown for a moment with a count, to measure its
// header, then put back.
async function searchHeadGeometry(page) {
  await page.evaluate(() => {
    const pane = document.getElementById('search-results-pane');
    pane.hidden = false;
    pane.classList.remove('is-suspended');
    document.getElementById('search-results-count').textContent = '3 Ergebnisse';
  });
  const g = await headGeometry(page, '#search-results-count', '.search-results-close svg', '#search-results-pane');
  await page.evaluate(() => {
    document.getElementById('search-results-pane').hidden = true;
    document.getElementById('search-results-count').textContent = '';
  });
  return g;
}

async function expectHeadAligned(page) {
  const g = await headGeometry(page, '#home-welcome .home-welcome-head [data-hw-intro]', '#home-welcome .home-welcome-close svg', '#home-welcome');
  expect(Math.abs(g.offset)).toBeLessThanOrEqual(1.5);
  const ref = await searchHeadGeometry(page);
  expect(Math.abs(g.capTop - ref.capTop)).toBeLessThanOrEqual(1.5);
}

async function axe(page) {
  await page.addScriptTag({ path: AXE });
  const v = await page.evaluate(async () => {
    const r = await window.axe.run(document, { resultTypes: ['violations'] });
    return r.violations.map(x => ({ id: x.id, impact: x.impact, nodes: x.nodes.map(n => n.target.join(' ')).slice(0, 3) }));
  });
  return v.filter(x => x.impact === 'serious' || x.impact === 'critical');
}

test.describe('desktop (1440x900)', () => {
  test.use({ viewport: { width: 1440, height: 900 } });
  test.beforeEach(async ({ context }) => { await serveSite(context); });

  test('first view: the card with the copy and the legend; reload: the chip; storage is one sessionStorage key', async ({ page, context }) => {
    await openHome(page);
    await expect(card(page)).toBeVisible();
    await expect(chip(page)).toBeHidden();
    await expect(card(page)).toHaveAttribute('aria-labelledby', 'home-welcome-title');
    await expect(card(page).locator('.home-welcome-head')).toContainText('Willkommen bei Paddel Buch');
    await expect(page.locator('h1#home-welcome-title')).toHaveText('Orte zum Paddeln in der Schweiz');
    await expect(card(page).locator('.home-welcome-body:visible')).toHaveText(
      'Jeder Pin ist ein Ort, an dem Sie mit Ihrem Paddelboot aufs Wasser oder an Land gehen k\u00f6nnen. W\u00e4hlen Sie einen Pin, um mehr zu erfahren.');
    await expect(card(page).locator('.home-welcome-note')).toHaveText('Hindernisse und Schutzgebiete erscheinen beim Hineinzoomen.');
    const rows = await card(page).locator('.home-welcome-list li').evaluateAll(lis => lis.map(li => ({
      text: li.textContent.trim(), src: li.querySelector('img').getAttribute('src'),
      visible: li.getBoundingClientRect().height > 0
    })));
    expect(rows.map(r => r.text)).toEqual(['Ein- und Ausstieg', 'Nur Einstieg', 'Nur Ausstieg', 'Rasthalte',
      'Notauswasserungsstelle', 'Swiss Canoe \u00d6ko Tip', 'Swiss Canoe Tip', 'Gew\u00e4sserereignis']);
    expect(rows.every(r => r.visible)).toBe(true);
    // The same images the map's markers are drawn with.
    const markerImgs = await page.evaluate(() => {
      const s = window.PaddelbuchMarkerStyles;
      return ['einstieg-ausstieg', 'nur-einstieg', 'nur-ausstieg', 'rasthalte', 'notauswasserungsstelle']
        .map(t => s.getSpotIcon(t, false).options.iconUrl)
        .concat(['swiss-canoe-eco-tip', 'swiss-canoe-tip'].map(t => s.TIP_MODIFIER_CONFIG[t].glyphUrl))
        .concat([s.getEventNoticeIcon().options.iconUrl]);
    });
    expect(rows.map(r => r.src)).toEqual(markerImgs);
    await expect(card(page).locator('.home-welcome-actions .btn:visible')).toHaveText(['Zur Karte', 'Einstiegsort suchen']);

    const state = () => page.evaluate(() => ({ cookie: document.cookie, local: localStorage.length,
      session: Object.keys(sessionStorage), search: location.search, hash: location.hash }));
    let s = await state();
    expect(s).toEqual({ cookie: '', local: 0, session: [KEY], search: '', hash: '' });

    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => window.PaddelbuchMarkerRegistry && window.PaddelbuchMarkerRegistry.size() > 0);
    await expect(chip(page)).toBeVisible();
    await expect(page.locator('.home-welcome-slot')).toBeHidden();
    s = await state();
    // Its own key once, beside the home map state (home-view-memory.js).
    expect(s.session.filter(k => k.startsWith('pbwelcome:'))).toEqual([KEY]);
    for (const k of s.session) expect(k).toMatch(/^(pbhomeview:v2:(state|restore)|pbsearch:v2:|pbwelcome:v1:seen$)/);
    expect(s.local).toBe(0);
    expect(await context.cookies()).toEqual([]);

    // A new session (new tab context): the card again.
    const other = await context.browser().newContext({ viewport: { width: 1440, height: 900 } });
    await serveSite(other);
    const page2 = await other.newPage();
    await openHome(page2);
    await expect(card(page2)).toBeVisible();
    await other.close();
  });

  test('English copy', async ({ page }) => {
    await openHome(page, '/en/');
    await expect(card(page).locator('.home-welcome-head')).toContainText('Welcome to Paddel Buch');
    await expect(page.locator('#home-welcome-title')).toHaveText('Places to go paddling in Switzerland');
    await expect(card(page).locator('.home-welcome-body:visible')).toHaveText(
      'Each pin is a place where you can get your paddle craft on or off the water. Select a pin to find out more.');
    await expect(card(page).locator('.home-welcome-list li')).toHaveText(['Entry & Exit', 'Entry Only', 'Exit Only', 'Rest Stop',
      'Emergency Landing', 'Swiss Canoe Eco Tip', 'Swiss Canoe Tip', 'Waterway Event Notice']);
    await expect(card(page).locator('.home-welcome-actions .btn:visible')).toHaveText(['Explore the map', 'Search spots']);
    await expect(card(page).locator('.home-welcome-close')).toHaveAttribute('aria-label', 'Close introduction');
    await card(page).locator('.home-welcome-close').click();
    await expect(chip(page)).toHaveText('Legend');
    await expect(chip(page)).toHaveAttribute('aria-label', 'Show introduction and legend');
  });

  for (const url of ['/', '/en/']) {
    test(`legend spacing (${url}): one centre line per column, icons at least 4 px apart, rows at most 8 px, labels centred on their icons`, async ({ page }) => {
      await openHome(page, url);
      await expect(card(page)).toBeVisible();
      const g = await legendGeometry(page);
      expect(g.count).toBe(8);
      expect(g.columns).toBe(2);
      // No pin touches the next, and the grid does not drift back to airy.
      expect(g.minGap).toBeGreaterThanOrEqual(4);
      expect(g.rowGapCount).toBe(6);
      expect(g.maxRowGap).toBeLessThanOrEqual(8);
      expect(g.centreSpread).toBeLessThanOrEqual(0.5);
      expect(g.lineOffset).toBeLessThanOrEqual(1);
    });
  }

  for (const url of ['/', '/en/']) {
    test(`header (${url}): the title level with the X, and as far from the top edge as the search results header`, async ({ page }) => {
      await openHome(page, url);
      await expect(card(page)).toBeVisible();
      await expectHeadAligned(page);
    });

    test(`tips (${url}): the eco tip first, in the first (wider) column, on one line`, async ({ page }) => {
      await openHome(page, url);
      await expect(card(page)).toBeVisible();
      const t = await page.evaluate(() => {
        const left = sel => Math.round(document.querySelector(sel).getBoundingClientRect().left);
        const label = document.querySelector('#home-welcome [data-legend-tip="swiss-canoe-eco-tip"] > span + span');
        const range = document.createRange();
        range.selectNodeContents(label);
        const lines = new Set([...range.getClientRects()].map(r => Math.round(r.top)));
        return { order: [...document.querySelectorAll('#home-welcome .home-welcome-list-tips li')].map(li => li.getAttribute('data-legend-tip')),
          eco: left('#home-welcome [data-legend-tip="swiss-canoe-eco-tip"]'), tip: left('#home-welcome [data-legend-tip="swiss-canoe-tip"]'),
          firstColumn: left('#home-welcome [data-spot-type="einstieg-ausstieg"]'), lines: lines.size,
          cardWidth: document.getElementById('home-welcome').getBoundingClientRect().width };
      });
      expect(t.cardWidth).toBe(440);
      expect(t.order).toEqual(['swiss-canoe-eco-tip', 'swiss-canoe-tip']);
      expect(t.eco).toBe(t.firstColumn);
      expect(t.tip).toBeGreaterThan(t.eco);
      expect(t.lines).toBe(1);
    });
  }

  test('no flash for a visitor who has seen it; nothing at all with JavaScript off', async ({ page, browser }) => {
    await page.addInitScript(key => {
      sessionStorage.setItem(key, '1');
      window.__welcomeSeenOnScreen = false;
      new MutationObserver(() => {
        const slot = document.querySelector('.home-welcome-slot');
        if (slot && slot.getBoundingClientRect().height > 0) window.__welcomeSeenOnScreen = true;
      }).observe(document, { subtree: true, childList: true, attributes: true });
    }, KEY);
    await openHome(page);
    await expect(chip(page)).toBeVisible();
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => window.__welcomeSeenOnScreen)).toBe(false);

    const noJs = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 1440, height: 900 } });
    await serveSite(noJs);
    const p = await noJs.newPage();
    await p.goto(ORIGIN + '/', { waitUntil: 'load' });
    await expect(p.locator('.home-welcome-slot')).toBeHidden();
    await expect(p.locator('.home-welcome-chip')).toBeHidden();
    await noJs.close();
  });

  test('focus: load leaves it alone; Tab after the search box; Zur Karte, Einstiegsort suchen and Escape', async ({ page }) => {
    await openHome(page);
    await expect(card(page)).toBeVisible();
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);

    // Tab: filter button, search box, then the card's X, Zur Karte,
    // Einstiegsort suchen, then the markers-in-view list.
    await page.locator('#spot-search-input').focus();
    const stops = [];
    for (let i = 0; i < 4; i++) {
      await page.keyboard.press('Tab');
      stops.push(await page.evaluate(() => document.activeElement.className.split(' ').filter(c => /home-welcome|markers-in-view|search-box/.test(c))[0] || document.activeElement.tagName));
    }
    expect(stops).toEqual(['home-welcome-close', 'home-welcome-explore', 'home-welcome-search', 'markers-in-view-toggle']);

    await page.locator('.home-welcome-explore').focus();
    await page.keyboard.press('Enter');
    await expect(card(page)).toBeHidden();
    expect(await focused(page, '#map')).toBe(true);
    await expect(page.locator('#map')).toHaveClass(/pb-map-keyboard-focus/);
    await expect(chip(page)).toBeVisible();

    // The chip: the whole card again, focus on its X; Escape back to the chip.
    await expect(chip(page)).toHaveAttribute('aria-label', 'Einf\u00fchrung und Legende anzeigen');
    await expect(chip(page)).toHaveText('Legende');
    await chip(page).focus();
    await page.keyboard.press('Enter');
    await expect(card(page)).toBeVisible();
    await expect(card(page)).toHaveAttribute('data-mode', 'intro');
    await expect(card(page)).toHaveAttribute('aria-labelledby', 'home-welcome-title');
    await expect(card(page).locator('.home-welcome-head')).toContainText('Willkommen bei Paddel Buch');
    await expect(page.locator('#home-welcome-title')).toBeVisible();
    await expect(card(page).locator('.home-welcome-body:visible')).toHaveCount(1);
    await expect(card(page).locator('.home-welcome-note')).toBeVisible();
    await expect(card(page).locator('.home-welcome-actions .btn:visible')).toHaveText(['Zur Karte', 'Einstiegsort suchen']);
    expect(await focused(page, '.home-welcome-close')).toBe(true);
    expect(await page.evaluate(k => sessionStorage.getItem(k), KEY)).toBe('1');
    // Wide legend grid: the notice is not in the tips group either; it sits
    // in the spot type rows, beside Notauswasserungsstelle.
    const row = await page.evaluate(() => {
      const top = sel => Math.round(document.querySelector(sel).getBoundingClientRect().top);
      const notice = document.querySelector('#home-welcome [data-legend-icon="waterwayevent"]');
      return { inTips: !!notice.closest('.home-welcome-list-tips'), notice: top('#home-welcome [data-legend-icon="waterwayevent"]'),
        emergency: top('#home-welcome [data-spot-type="notauswasserungsstelle"]'), firstTip: top('#home-welcome .home-welcome-list-tips li') };
    });
    expect(row.inTips).toBe(false);
    expect(row.notice).toBe(row.emergency);
    expect(row.firstTip).toBeGreaterThan(row.notice);
    expect(await axe(page)).toEqual([]);
    await page.keyboard.press('Escape');
    await expect(card(page)).toBeHidden();
    expect(await focused(page, '.home-welcome-chip')).toBe(true);
  });

  test('Einstiegsort suchen focuses the search box; Escape in the card focuses the map', async ({ page, context }) => {
    await openHome(page);
    await page.locator('.home-welcome-search').click();
    await expect(card(page)).toBeHidden();
    expect(await focused(page, '#spot-search-input')).toBe(true);

    await page.evaluate(k => sessionStorage.removeItem(k), KEY);
    await openHome(page);
    await expect(card(page)).toBeVisible();
    await page.locator('.home-welcome-close').focus();
    await page.keyboard.press('Escape');
    await expect(card(page)).toBeHidden();
    expect(await focused(page, '#map')).toBe(true);
  });

  test('the filter panel closes the card and hides the chip while it is open', async ({ page }) => {
    await openHome(page);
    await page.locator('.filter-panel-toggle').click();
    await expect(page.locator('.filter-panel')).toHaveClass(/expanded/);
    await expect(card(page)).toBeHidden();
    await expect(chip(page)).toBeHidden();
    await page.locator('.filter-panel-toggle').click();
    await expect(chip(page)).toBeVisible();
  });

  test('axe-core: no serious or critical violation with the card open', async ({ page }) => {
    await openHome(page);
    await expect(card(page)).toBeVisible();
    expect(await axe(page)).toEqual([]);
  });
});

test.describe('phone (390x844)', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test.beforeEach(async ({ context }) => { await serveSite(context); });

  test('the short card; Legende anzeigen opens the bottom sheet, as tall as the search results pane, scrolling below its title; Escape returns to the chip', async ({ page }) => {
    await openHome(page);
    await expect(card(page)).toBeVisible();
    await expect(card(page).locator('.home-welcome-body:visible')).toHaveText(
      'Jeder Pin ist ein Ort, um mit dem Paddelboot ein- oder auszusteigen. Tippen Sie auf einen Pin, um mehr zu erfahren.');
    await expect(card(page).locator('.home-welcome-legend')).toBeHidden();
    await expect(card(page).locator('.home-welcome-actions .btn:visible')).toHaveText(['Zur Karte', 'Legende anzeigen']);
    const box = await card(page).boundingBox();
    // Most of the map stays visible: the card ends in the upper half.
    expect(box.y + box.height).toBeLessThan(844 / 2);
    expect(await axe(page)).toEqual([]);

    // The search results pane's height on this phone when its list is long
    // (it is capped): shown for a moment with tall content, then put back.
    const paneHeight = await page.evaluate(() => {
      const pane = document.getElementById('search-results-pane');
      const wasHidden = pane.hidden;
      const filler = document.createElement('div');
      filler.style.height = '3000px';
      pane.appendChild(filler);
      pane.hidden = false;
      const h = pane.getBoundingClientRect().height;
      pane.removeChild(filler);
      pane.hidden = wasHidden;
      return h;
    });
    expect(paneHeight).toBeGreaterThan(300);

    await page.locator('.home-welcome-show-legend').click();
    await expect(card(page)).toHaveAttribute('data-mode', 'legend');
    const sheet = await card(page).boundingBox();
    expect(Math.round(sheet.x)).toBe(0);
    expect(Math.round(sheet.width)).toBe(390);
    expect(Math.round(sheet.y + sheet.height)).toBe(844);
    expect(Math.abs(sheet.height - paneHeight)).toBeLessThanOrEqual(1);
    // The sheet itself does not scroll; the legend below its title does, and
    // at 390x844 it has to.
    const area = card(page).locator('.home-welcome-legend');
    const fit = await page.evaluate(() => {
      const c = document.getElementById('home-welcome');
      const a = c.querySelector('.home-welcome-legend');
      return { card: c.scrollHeight - c.clientHeight, scroll: a.scrollHeight, client: a.clientHeight };
    });
    expect(fit.card).toBeLessThanOrEqual(1);
    expect(fit.scroll).toBeGreaterThan(fit.client);
    const head = card(page).locator('.home-welcome-head');
    const headAtRest = await head.boundingBox();
    expect(headAtRest.y - sheet.y).toBeLessThanOrEqual(2);
    // Its full height, not squeezed by the legend below it: the X and the
    // row's padding above and below it (0.4rem each).
    const closeAtRest = await head.locator('.home-welcome-close').boundingBox();
    expect(headAtRest.height).toBeGreaterThanOrEqual(closeAtRest.height + 12);
    await expect(card(page).locator('.home-welcome-note')).not.toBeInViewport();
    const g = await legendGeometry(page);
    expect(g.count).toBe(8);
    expect(g.columns).toBe(1);
    expect(g.minGap).toBeGreaterThanOrEqual(4);
    expect(g.rowGapCount).toBe(5);
    expect(g.maxRowGap).toBeLessThanOrEqual(8);
    expect(g.centreSpread).toBeLessThanOrEqual(0.5);
    expect(g.lineOffset).toBeLessThanOrEqual(1);
    await expect(card(page).locator('.home-welcome-group')).toHaveText(['Ortstyp', 'Tipps']);
    // The notice is not a tip: outside the Tipps list, below a rule with
    // space on both sides, like the filter panel's layer rows.
    const sep = await page.evaluate(() => {
      const notice = document.querySelector('#home-welcome [data-legend-icon="waterwayevent"]');
      const tips = document.querySelector('#home-welcome .home-welcome-list-tips');
      const other = notice.parentElement;
      const cs = getComputedStyle(other);
      return {
        inTips: tips.contains(notice),
        tipsBottom: tips.getBoundingClientRect().bottom,
        ruleTop: other.getBoundingClientRect().top,
        noticeTop: notice.getBoundingClientRect().top,
        rule: [cs.borderTopWidth, cs.borderTopStyle, cs.borderTopColor]
      };
    });
    expect(sep.inTips).toBe(false);
    expect(sep.rule).toEqual(['1px', 'solid', 'rgb(96, 101, 137)']);
    expect(sep.ruleTop - sep.tipsBottom).toBeGreaterThanOrEqual(8);
    expect(sep.noticeTop - sep.ruleTop).toBeGreaterThanOrEqual(6);
    // Drawn over the zoom buttons.
    const zoom = await page.locator('.leaflet-control-zoom-in').boundingBox();
    if (zoom.y + zoom.height / 2 > sheet.y) {
      const hit = await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y).closest('#home-welcome'),
        [zoom.x + zoom.width / 2, zoom.y + zoom.height / 2]);
      expect(hit).toBe(true);
    }
    expect(await axe(page)).toEqual([]);

    // Keyboard: Tab from the X to the scroll area (named by the sheet's
    // title), whose keys scroll the legend, not the map; the title row stays.
    expect(await focused(page, '.home-welcome-close')).toBe(true);
    await page.keyboard.press('Tab');
    expect(await focused(page, '#home-welcome .home-welcome-legend')).toBe(true);
    await expect(area).toHaveAttribute('aria-labelledby', 'home-welcome-legend-title');
    await expect(area).toHaveAttribute('role', 'group');
    const centre = await page.evaluate(() => window.paddelbuchMap.getCenter());
    await page.keyboard.press('End');
    await expect.poll(() => area.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
    await expect.poll(() => area.evaluate(el => Math.ceil(el.scrollTop + el.clientHeight) >= el.scrollHeight - 1)).toBe(true);
    expect(await page.evaluate(() => window.paddelbuchMap.getCenter())).toEqual(centre);
    expect(await head.boundingBox()).toEqual(headAtRest);
    await expect(head.locator('.home-welcome-close')).toBeInViewport({ ratio: 1 });
    await expect(card(page).locator('.home-welcome-note')).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('Home');
    await expect.poll(() => area.evaluate(el => el.scrollTop)).toBe(0);
    await page.keyboard.press('Escape');
    await expect(card(page)).toBeHidden();
    expect(await focused(page, '.home-welcome-chip')).toBe(true);

    // The chip, named for what it opens here: the legend sheet itself, the
    // same sheet, focus on its X; the X returns focus to the chip.
    await expect(chip(page)).toHaveText('Legende');
    await expect(chip(page)).toHaveAttribute('aria-label', 'Legende anzeigen');
    await chip(page).click();
    await expect(card(page)).toHaveAttribute('data-mode', 'legend');
    await expect(card(page).locator('.home-welcome-body')).toHaveCount(2);
    await expect(card(page).locator('.home-welcome-body:visible')).toHaveCount(0);
    expect(await card(page).boundingBox()).toEqual(sheet);
    expect(await focused(page, '.home-welcome-close')).toBe(true);
    await expect(card(page).locator('.home-welcome-list-tips li')).toHaveText(['Swiss Canoe \u00d6ko Tip', 'Swiss Canoe Tip']);
    expect(await axe(page)).toEqual([]);
    await page.locator('.home-welcome-close').click();
    await expect(card(page)).toBeHidden();
    expect(await focused(page, '.home-welcome-chip')).toBe(true);
  });

  for (const url of ['/', '/en/']) {
    test(`header (${url}): the title level with the X, and as far from the top edge as the search results header`, async ({ page }) => {
      await openHome(page, url);
      await expect(card(page)).toBeVisible();
      await expectHeadAligned(page);
    });
  }

  test('English: the chip opens the legend sheet, named "Show legend"; the eco tip first', async ({ page }) => {
    await page.addInitScript(key => sessionStorage.setItem(key, '1'), KEY);
    await openHome(page, '/en/');
    await expect(chip(page)).toHaveText('Legend');
    await expect(chip(page)).toHaveAttribute('aria-label', 'Show legend');
    await chip(page).click();
    await expect(card(page)).toHaveAttribute('data-mode', 'legend');
    await expect(card(page).locator('.home-welcome-list-tips li')).toHaveText(['Swiss Canoe Eco Tip', 'Swiss Canoe Tip']);
    await page.keyboard.press('Escape');
    expect(await focused(page, '.home-welcome-chip')).toBe(true);
  });
});

// A window resized across 768 px: the chip's name changes with it, and the
// width at the click decides whether it opens the card or the sheet.
test('resize across the breakpoint: the chip follows the current width', async ({ page, context }) => {
  await serveSite(context);
  await page.setViewportSize({ width: 1024, height: 800 });
  await page.addInitScript(key => sessionStorage.setItem(key, '1'), KEY);
  await openHome(page);
  await expect(chip(page)).toHaveAttribute('aria-label', 'Einf\u00fchrung und Legende anzeigen');
  await page.setViewportSize({ width: 390, height: 800 });
  await expect(chip(page)).toHaveAttribute('aria-label', 'Legende anzeigen');
  await chip(page).click();
  await expect(card(page)).toHaveAttribute('data-mode', 'legend');
  await page.keyboard.press('Escape');
  expect(await focused(page, '.home-welcome-chip')).toBe(true);
  await page.setViewportSize({ width: 1024, height: 800 });
  await expect(chip(page)).toHaveAttribute('aria-label', 'Einf\u00fchrung und Legende anzeigen');
  await chip(page).click();
  await expect(card(page)).toHaveAttribute('data-mode', 'intro');
  await expect(page.locator('#home-welcome-title')).toBeVisible();
  expect(await focused(page, '.home-welcome-close')).toBe(true);
});

// The owner's requirement: the card changes nothing about where the search
// box and the filter button are.
for (const vp of [{ width: 1440, height: 900 }, { width: 768, height: 1024 }, { width: 390, height: 844, mobile: true }]) {
  test(`${vp.width}x${vp.height}: search box and filter button aligned with the card open; square corners`, async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, hasTouch: !!vp.mobile });
    await serveSite(context);
    const page = await context.newPage();
    try {
      await openHome(page);
      await expect(card(page)).toBeVisible();
      const r = await page.evaluate(() => {
        const b = s => document.querySelector(s).getBoundingClientRect();
        const map = b('#map'); const f = b('.filter-panel'); const s = b('#spot-search-input'); const c = b('#home-welcome');
        return { mapTop: map.top, mapLeft: map.left, fTop: f.top, fLeft: f.left, fH: f.height, fRight: f.right,
          sTop: s.top, sH: s.height, sLeft: s.left, cTop: c.top, cLeft: c.left, sBottom: s.bottom };
      });
      expect(r.fTop - r.mapTop).toBeCloseTo(10, 0);
      expect(r.fLeft - r.mapLeft).toBeCloseTo(10, 0);
      expect(r.sTop).toBeCloseTo(r.fTop, 0);
      expect(r.sH).toBeCloseTo(36, 0);
      expect(r.fH).toBeCloseTo(36, 0);
      expect(r.sLeft - r.fRight).toBeCloseTo(10, 0);
      // The card: 10 px below them, left-aligned with the filter button.
      expect(r.cTop - r.sBottom).toBeCloseTo(10, 0);
      expect(r.cLeft).toBeCloseTo(r.fLeft, 0);
      const radii = await page.evaluate(() => ['#home-welcome', '.home-welcome-close', '.home-welcome-actions .btn']
        .flatMap(s => Array.from(document.querySelectorAll(s))).map(el => getComputedStyle(el).borderRadius));
      expect(new Set(radii)).toEqual(new Set(['0px']));
      await page.locator('.home-welcome-close').click();
      expect(await chip(page).evaluate(el => getComputedStyle(el).borderRadius)).toBe('0px');
    } finally {
      await context.close();
    }
  });
}
