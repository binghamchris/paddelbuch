/**
 * Map overlay layout invariants, in a real browser.
 *
 * Guards a whole class of regression: an element drawn over a map (controls,
 * keyboard hint, items list, notices, filter panel, popup) or beside it (the
 * search results pane) ends up in the wrong place, overlaps another overlay,
 * is clipped, or is covered, after an unrelated change. PR #187 moved the
 * keyboard hint to the middle of the map that way.
 *
 * The anchors come from _tests/fixtures/map-overlay-anchors.json (the table
 * "Map overlay layout" in docs/frontend.md says the same in words). For each
 * map type (home with search, home with search disabled, a spot page, an
 * obstacle page, every data-quality dashboard tab with a map) at 1440x900,
 * 1280x800, 1280x657, 768x1024, 390x844 and 200% zoom (720x450 at 2x), in
 * each state that applies (loading notice, idle, which on the home map is
 * the first view with the welcome card open, map keyboard focus, items list
 * open, popup open, filter panel or phone sheet open, the legend chip and
 * the legend it opens (card or phone sheet), search notice, results pane
 * open, results pane and filter panel), every visible overlay:
 *
 * - sits at its anchor, within the fixture's tolerance;
 * - overlaps no other visible overlay (except the fixture's allow-list);
 * - lies inside the map (page-level overlays: inside the window), and so do
 *   the outset parts of its focus ring;
 * - when interactive, is not covered: elementFromPoint at its centre and
 *   2 px inside each of its four sides hits it or a descendant.
 *
 * One test per map type and viewport walks through the states on one page
 * load, which keeps the run short.
 *
 * Local only: build with SEARCH_API_ENDPOINT set (any value, for example
 * https://search.paddelbuch.invalid), then `npm run test:browser`.
 */

const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { ORIGIN, SITE, assertSiteBuilt } = require('./site-from-disk');

assertSiteBuilt();

const ANCHORS = require('../fixtures/map-overlay-anchors.json');
const HAS_SEARCH = fs.readFileSync(path.join(SITE, 'index.html'), 'utf-8').includes('id="semantic-search-config"');
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'application/javascript', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf' };

const VIEWPORTS = [
  { name: '1440x900', width: 1440, height: 900 },
  { name: '1280x800', width: 1280, height: 800 },
  { name: '1280x657', width: 1280, height: 657 },
  { name: '768x1024', width: 768, height: 1024 },
  { name: '390x844', width: 390, height: 844, mobile: true },
  { name: '200% zoom (720x450 @2x)', width: 720, height: 450, scale: 2 },
  // The dashboard map beside the side list of tabs (design option G) is at
  // its narrowest (624px) from 992 to 1199px: the keyboard hint (544px), the
  // items list and popups must still fit it. Other maps are full width there.
  { name: '1024x768', width: 1024, height: 768, dashboardOnly: true },
  { name: '992x700', width: 992, height: 700, dashboardOnly: true }
];
const MAPS = [
  { name: 'home', url: '/', sel: '#map', search: true },
  { name: 'home, search disabled', url: '/', sel: '#map', noSearch: true },
  { name: 'spot page', url: '/einstiegsorte/gottlieben-bootsrampe/', sel: '#spot-map' },
  { name: 'obstacle page', url: '/hindernisse/aarberg-stauwehr/', sel: '#obstacle-map' },
  { name: 'data-quality dashboards', url: '/offene-daten/datenqualitaet/', sel: '#dashboard-map', dashboard: true }
];

// Serves _site/ from disk. `state.holdTiles` holds the data tiles back (the
// loading notice); `state.search` answers the search API.
async function serve(context, map, state) {
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.hostname === 'search.paddelbuch.invalid') return answerSearch(route, url, state.search);
    if (url.origin !== ORIGIN) return route.fulfill({ status: 204, body: '' });
    let rel = decodeURIComponent(url.pathname);
    if (rel.endsWith('/')) rel += 'index.html';
    if (rel.startsWith('/api/tiles/') && state.holdTiles) await state.holdTiles;
    const file = path.normalize(path.join(SITE, rel));
    if (!file.startsWith(SITE + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      return route.fulfill({ status: 404, body: '' }).catch(() => {});
    }
    let body = fs.readFileSync(file);
    // Search disabled: the page as SEARCH_DISABLED builds it, without the
    // search config, so no search box renders.
    if (map.noSearch && rel === '/index.html') {
      body = body.toString('utf-8').replace(/<script type="application\/json" id="semantic-search-config">[\s\S]*?<\/script>/, '');
    }
    return route.fulfill({ status: 200, body, contentType: TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream' })
      .catch(() => {});
  });
}

function answerSearch(route, url, mode) {
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, OPTIONS' };
  if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors, body: '' });
  if (mode === 'unavailable') return route.fulfill({ status: 503, headers: cors, contentType: 'application/json', body: '{"message":"Service Unavailable"}' });
  if (mode === 'none') return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: '[]' });
  const q = (url.searchParams.get('q') || '').toLowerCase();
  const spots = JSON.parse(fs.readFileSync(path.join(SITE, 'api', `spots-${url.searchParams.get('locale') || 'de'}.json`), 'utf-8'));
  const hits = spots.filter(s => !s.rejected && s.name.toLowerCase().includes(q))
    .map((s, i) => ({ slug: s.slug, name: s.name, location: s.location, score: 1 - i / 1000 }));
  return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify(hits) });
}

// Every overlay of the fixture that is visible now, with its box, the boxes
// relative to nothing in particular (all from one getBoundingClientRect pass,
// so scroll does not matter), and the interactive probes.
const snapshot = (page, mapSel) => page.evaluate(([sel, anchors]) => {
  const mapEl = document.querySelector(sel);
  const rect = el => { const r = el.getBoundingClientRect(); return { top: r.top, left: r.left, bottom: r.bottom, right: r.right, width: r.width, height: r.height }; };
  const shown = el => {
    if (!el) return false;
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    // > 2 px: Bootstrap's visually-hidden boxes are 1 px.
    return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 2 && r.height > 2 && !el.closest('[hidden]');
  };
  const out = {};
  // Markers from an earlier state go first, so a hidden overlay is not probed.
  document.querySelectorAll('[data-overlay-probe]').forEach(el => el.removeAttribute('data-overlay-probe'));
  for (const [id, o] of Object.entries(anchors.overlays)) {
    const root = o.page ? document : mapEl;
    const el = Array.prototype.find.call(root.querySelectorAll(o.selector), shown);
    if (!el) continue;
    el.setAttribute('data-overlay-probe', ((el.getAttribute('data-overlay-probe') || '') + ' ' + id).trim());
    out[id] = rect(el);
  }
  return {
    overlays: out,
    map: rect(mapEl),
    viewport: { width: document.documentElement.clientWidth, height: window.innerHeight },
    // Which overlay elements contain which (a panel holds its toggle and sheet).
    contains: Object.keys(out).flatMap(a => Object.keys(out).filter(b => a !== b &&
      document.querySelector(`[data-overlay-probe~="${a}"]`).contains(document.querySelector(`[data-overlay-probe~="${b}"]`))).map(b => [a, b]))
  };
}, [mapSel, ANCHORS]);

// For every visible interactive element of every visible overlay: scrolled
// into view, is its centre and a point 2 px inside each side on top (hit),
// and does the outset part of its focus ring stay inside the map (or window)?
const probeInteractive = (page, mapSel) => page.evaluate(([sel, anchors]) => {
  const mapEl = document.querySelector(sel);
  const results = [];
  const allowed = (a, b) => anchors.allowedOverlaps.some(o => (o.pair[0] === a && o.pair[1] === b) || (o.pair[0] === b && o.pair[1] === a));
  for (const [id, o] of Object.entries(anchors.overlays)) {
    if (!o.interactive) continue;
    const overlay = document.querySelector(`[data-overlay-probe~="${id}"]`);
    if (!overlay) continue;
    const scope = overlay;
    const els = Array.prototype.filter.call(scope.matches(o.interactive) ? [scope] : scope.querySelectorAll(o.interactive), el => {
      const r = el.getBoundingClientRect(); return r.width > 2 && r.height > 2 && getComputedStyle(el).visibility !== 'hidden';
    }).slice(0, 3);
    for (const el of els) {
      el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      const r = el.getBoundingClientRect();
      const pts = { centre: [(r.left + r.right) / 2, (r.top + r.bottom) / 2], top: [(r.left + r.right) / 2, r.top + 2],
        bottom: [(r.left + r.right) / 2, r.bottom - 2], left: [r.left + 2, (r.top + r.bottom) / 2], right: [r.right - 2, (r.top + r.bottom) / 2] };
      const covered = Object.entries(pts).filter(([, [x, y]]) => {
        const hit = document.elementFromPoint(x, y);
        if (hit && (hit === el || el.contains(hit))) return false;
        // Under an overlay the fixture allows over this one: not a finding.
        const over = hit && hit.closest('[data-overlay-probe]');
        return !(over && over.getAttribute('data-overlay-probe').split(' ').some(other => allowed(id, other)));
      }).map(([k, [x, y]]) => {
        const hit = document.elementFromPoint(x, y);
        return k + ' by ' + (hit ? hit.tagName.toLowerCase() + '.' + String(hit.className).split(' ').slice(0, 2).join('.') : 'nothing');
      });
      // Outset focus ring: what the :focus-visible outline adds outside the box.
      const cs = getComputedStyle(el);
      const ringOut = cs.outlineStyle !== 'none' ? Math.max(0, parseFloat(cs.outlineWidth) + parseFloat(cs.outlineOffset)) : 0;
      const clip = o.page ? { top: 0, left: 0, right: document.documentElement.clientWidth, bottom: window.innerHeight } : mapEl.getBoundingClientRect();
      const ringClipped = r.top - ringOut < clip.top - 0.5 || r.left - ringOut < clip.left - 0.5 ||
        r.right + ringOut > clip.right + 0.5 || r.bottom + ringOut > clip.bottom + 0.5;
      results.push({ overlay: id, el: el.tagName.toLowerCase() + '.' + String(el.className).split(' ')[0], covered, ringClipped });
    }
  }
  return results;
}, [mapSel, ANCHORS]);

const overlaps = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
const allowed = (a, b) => ANCHORS.allowedOverlaps.some(o => (o.pair[0] === a && o.pair[1] === b) || (o.pair[0] === b && o.pair[1] === a));

// The anchor rules of the fixture, one per anchor name. Each returns a list
// of [description, actual, expected] to compare within the tolerance.
function anchorChecks(id, r, s) {
  const G = ANCHORS.gapPx;
  const m = s.map;
  const o = s.overlays;
  const wide = s.viewport.width > ANCHORS.sheetMaxWidthPx;
  const controls = ['filterButton', 'searchBox'].map(k => o[k]).filter(Boolean);
  // The welcome card and the legend card (not the phone sheet) are top-left
  // controls too: the keyboard hint goes below them.
  const topLeft = controls.concat(['welcomeCard'].concat(wide ? ['legend'] : []).map(k => o[k]).filter(Boolean));
  const belowControls = () => (controls.length
    ? [['left', r.left, Math.min(...controls.map(c => c.left))], ['top', r.top, Math.max(...controls.map(c => c.bottom)) + G],
      ['bottom at most', Math.max(r.bottom, m.bottom - G), m.bottom - G]]
    : []);
  const cx = x => (x.left + x.right) / 2;
  const cy = x => (x.top + x.bottom) / 2;
  switch (ANCHORS.overlays[id].anchor) {
    case 'map-top-left':
      return [['left', r.left, m.left + G], ['top', r.top, m.top + G]];
    case 'right-of-filter-button':
      return o.filterButton ? [['left', r.left, o.filterButton.right + G], ['top', r.top, o.filterButton.top]] : [];
    case 'below-top-left-controls':
      if (topLeft.length === 0) return [['left', r.left, m.left + G], ['top', r.top, m.top + G]];
      if (o.filterPanel && wide) {
        return [['left (beside the open panel)', r.left, Math.max(...topLeft.map(c => c.right)) + G],
          ['top (beside the open panel)', r.top, Math.min(...topLeft.map(c => c.top))]];
      }
      return [['left', r.left, Math.min(...topLeft.map(c => c.left))], ['top', r.top, Math.max(...topLeft.map(c => c.bottom)) + G]];
    case 'below-search-controls':
      return belowControls();
    case 'legend-card-or-sheet':
      if (wide) return belowControls();
      return [['left', r.left, 0], ['right', r.right, s.viewport.width], ['bottom', r.bottom, s.viewport.height],
        ['height at most 70%', Math.max(r.height, s.viewport.height * 0.7), s.viewport.height * 0.7]];
    case 'bottom-left-level-with-zoom':
      return [['left', r.left, m.left + G], ['bottom', r.bottom, o.zoom ? o.zoom.bottom : (o.attribution ? o.attribution.top : m.bottom) - G]];
    case 'map-top-centre':
      return [['top', r.top, m.top + G], ['centre x', cx(r), cx(m)]];
    case 'above-zoom':
      return o.zoom ? [['right', r.right, m.right - G], ['bottom', r.bottom, o.zoom.top - G]] : [];
    case 'above-attribution':
      return [['right', r.right, m.right - G], ['bottom', r.bottom, (o.attribution ? o.attribution.top : m.bottom) - G]];
    case 'map-bottom-right':
      return [['right', r.right, m.right], ['bottom', r.bottom, m.bottom]];
    case 'map-centre':
      return [['centre x', cx(r), cx(m)], ['centre y', cy(r), cy(m)]];
    case 'filter-panel-open':
      if (!wide) return [];
      return [['left', r.left, m.left + G], ['top', r.top, m.top + G], ['bottom at most', Math.max(r.bottom, m.bottom - G), m.bottom - G]];
    case 'viewport-bottom-sheet':
      if (wide) return [];
      return [['left', r.left, 0], ['right', r.right, s.viewport.width], ['bottom', r.bottom, s.viewport.height],
        ['height at most 55%', Math.max(r.height, s.viewport.height * 0.55), s.viewport.height * 0.55]];
    case 'details-pane-column': {
      const vw = s.viewport.width;
      if (vw >= 992) {
        const share = vw >= 1200 ? 4 / 12 : 5 / 12;
        return [['left', r.left, m.right], ['right', r.right, vw], ['top', r.top, m.top], ['width', r.width, vw * share]];
      }
      return [['top', r.top, m.bottom], ['left', r.left, 0], ['width', r.width, vw]];
    }
    default:
      return [];
  }
}

async function check(page, map, label) {
  const s = await snapshot(page, map.sel);
  const problems = [];
  const T = ANCHORS.tolerancePx;
  const ids = Object.keys(s.overlays);
  for (const id of ids) {
    const r = s.overlays[id];
    for (const [what, actual, expected] of anchorChecks(id, r, s)) {
      if (Math.abs(actual - expected) > T) problems.push(`${id} ${what}: ${actual.toFixed(1)}, expected ${expected.toFixed(1)}`);
    }
    // Not clipped: inside the map, or the window for page-level overlays.
    const o = ANCHORS.overlays[id];
    // The phone sheets belong to the window, not the map.
    const sheet = o.anchor === 'viewport-bottom-sheet' || (o.anchor === 'legend-card-or-sheet' && s.viewport.width <= ANCHORS.sheetMaxWidthPx);
    const clip = o.page || sheet
      ? { top: 0, left: 0, right: s.viewport.width, bottom: s.viewport.height } : s.map;
    if (o.page || sheet) {
      if (r.left < clip.left - 0.5 || r.right > clip.right + 0.5) problems.push(`${id} clipped by the window`);
    } else if (r.top < clip.top - 0.5 || r.left < clip.left - 0.5 || r.right > clip.right + 0.5 || r.bottom > clip.bottom + 0.5) {
      problems.push(`${id} clipped by the map: ${JSON.stringify(r)} in ${JSON.stringify(s.map)}`);
    }
  }
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      const [a, b] = [ids[i], ids[j]];
      if (s.contains.some(([x, y]) => (x === a && y === b) || (x === b && y === a))) continue;
      if (allowed(a, b)) continue;
      if (overlaps(s.overlays[a], s.overlays[b])) problems.push(`${a} overlaps ${b}`);
    }
  }
  if (!map.dashboard) {
    // Home and detail maps fit the window below the header.
    if (s.map.bottom > s.viewport.height + 1) problems.push(`map runs past the window: bottom ${s.map.bottom}`);
  }
  for (const p of await probeInteractive(page, map.sel)) {
    if (p.covered.length) problems.push(`${p.overlay} ${p.el} covered at ${p.covered.join(', ')}`);
    if (p.ringClipped) problems.push(`${p.overlay} ${p.el} focus ring clipped`);
  }
  // Known issues from the fixture are reported as annotations, not failures.
  const known = problems.filter(p => ANCHORS.knownIssues.some(k => s.viewport.width <= k.maxViewportWidth &&
    s.viewport.width >= (k.minViewportWidth || 0) && new RegExp(k.problem).test(p)));
  for (const p of known) test.info().annotations.push({ type: 'known issue', description: `${map.name} / ${label}: ${p}` });
  const found = problems.filter(p => !known.includes(p));
  console.log(`${map.name} / ${label}: ${ids.join(', ')}${problems.length ? '\n  ' + problems.map(p => (known.includes(p) ? '(known) ' : '') + p).join('\n  ') : ''}`);
  expect.soft(found, `${map.name} / ${label}`).toEqual([]);
  return s;
}

async function keyboardFocusMap(page, sel) {
  await page.locator(sel).focus();
  await page.keyboard.press('Shift');
  await expect(page.locator(sel + ' .map-keyboard-hint')).toBeVisible();
}

async function openItemsList(page, sel) {
  const toggle = page.locator(sel + ' .markers-in-view-toggle');
  await toggle.focus();
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await page.keyboard.press('Enter');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
}

async function closeItemsList(page, sel) {
  const toggle = page.locator(sel + ' .markers-in-view-toggle');
  if ((await toggle.getAttribute('aria-expanded')) === 'true') { await toggle.focus(); await page.keyboard.press('Enter'); }
  await page.locator('body').focus();
}

// Opens the popup of the layer nearest the map centre that has one.
async function openPopup(page, sel) {
  const opened = await page.evaluate(s => {
    const map = s === '#dashboard-map' ? window.PaddelbuchDashboardMap.getMap() : window.paddelbuchMap;
    const c = map.getCenter();
    const b = map.getBounds();
    let best = null; let bestD = Infinity;
    map.eachLayer(layer => {
      if (!layer.getPopup || !layer.getPopup() || !layer.getLatLng) return;
      const ll = layer.getLatLng();
      if (!b.contains(ll)) return;
      const d = c.distanceTo(ll);
      if (d < bestD) { bestD = d; best = layer; }
    });
    if (!best) return false;
    best.openPopup();
    return true;
  }, sel);
  if (opened) await expect(page.locator(sel + ' .leaflet-popup-content-wrapper')).toBeVisible();
  // Leaflet's autopan and the filter panel's pan settle.
  await page.waitForTimeout(400);
  return opened;
}

async function closePopup(page, sel) {
  await page.evaluate(s => (s === '#dashboard-map' ? window.PaddelbuchDashboardMap.getMap() : window.paddelbuchMap).closePopup(), sel);
  // Leaflet fades a closed popup out and removes it 200 ms later.
  await expect(page.locator(sel + ' .leaflet-popup')).toHaveCount(0);
  // Closing a keyboard-opened popup returns focus to the map (F1), which shows
  // the items-list toggle; these checks mean "nothing in the map has focus".
  await page.evaluate(() => document.activeElement && document.activeElement.blur());
}

async function setFilterPanel(page, sel, open) {
  const panel = page.locator(sel + ' .filter-panel');
  const isOpen = /expanded/.test((await panel.getAttribute('class')) || '');
  if (isOpen === open) return;
  await page.evaluate(o => window.PaddelbuchFilterPanel.setExpanded(o), open);
  if (open) await expect(panel).toHaveClass(/expanded/); else await expect(panel).not.toHaveClass(/expanded/);
}

async function search(page, state, mode, query) {
  state.search = mode;
  const input = page.locator('#spot-search-input');
  await input.fill('');
  await input.fill(query);
}

async function clearSearch(page) {
  await page.locator('#spot-search-input').focus();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(page.locator('#spot-search-input')).toHaveValue('');
}

async function settle(page) {
  // Markers drawn and the markers count stable.
  let last = -1;
  for (let i = 0; i < 10; i++) {
    const n = await page.evaluate(() => document.querySelectorAll('.leaflet-marker-icon, .leaflet-interactive').length);
    if (n === last && n > 0) break;
    last = n;
    await page.waitForTimeout(400);
  }
}

for (const vp of VIEWPORTS) {
  for (const map of MAPS) {
    test(`map overlay layout: ${map.name}, ${vp.name}`, async ({ browser }) => {
      test.skip(map.search && !HAS_SEARCH, 'site built without SEARCH_API_ENDPOINT: no search box');
      test.skip(!!vp.dashboardOnly && !map.dashboard, 'only the dashboard map changes width at this size');
      test.setTimeout(120000);
      const context = await browser.newContext({
        viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: vp.scale || 1,
        hasTouch: !!vp.mobile, reducedMotion: 'reduce'
      });
      const page = await context.newPage();
      let releaseTiles;
      const state = { search: 'match', holdTiles: map.dashboard ? null : new Promise(r => { releaseTiles = r; }) };
      await serve(context, map, state);

      try {
        await page.goto(ORIGIN + map.url, { waitUntil: 'load' });
        await page.waitForSelector(map.sel + '.leaflet-container', { state: 'attached' });

        if (map.url === '/') {
          // First home view of the session: the welcome card, once loaded.
          expect(await page.locator('.home-welcome-chip').isVisible()).toBe(false);
        }
        if (!map.dashboard) {
          // Loading: the data tiles are held back.
          await expect(page.locator(map.sel + ' .map-loading')).toBeVisible();
          await check(page, map, 'loading notice');
          state.holdTiles = null;
          releaseTiles();
          await expect(page.locator(map.sel + ' .map-loading')).toBeHidden({ timeout: 20000 });
        }

        const tabs = map.dashboard ? await page.locator('.dashboard-switcher-btn').count() : 1;
        let mapTabs = 0;
        for (let t = map.dashboard ? 1 : 0; t < tabs; t++) {
          let tab = '';
          if (map.dashboard) {
            const btn = page.locator('.dashboard-switcher-btn').nth(t);
            tab = (await btn.textContent()).trim() + ': ';
            await btn.click();
            if (!(await page.locator(map.sel).isVisible())) continue;
            mapTabs++;
          }
          await settle(page);
          if (map.url === '/') await expect(page.locator(map.sel + ' .home-welcome[data-mode="intro"]')).toBeVisible();
          await check(page, map, tab + 'idle');

          await keyboardFocusMap(page, map.sel);
          await check(page, map, tab + 'map keyboard focus');

          await openItemsList(page, map.sel);
          await check(page, map, tab + 'items list open');
          await closeItemsList(page, map.sel);

          if (await openPopup(page, map.sel)) {
            await check(page, map, tab + 'popup open');
            await closePopup(page, map.sel);
          }
        }
        if (map.dashboard) expect(mapTabs).toBeGreaterThan(0);

        if (await page.locator(map.sel + ' .filter-panel-toggle').count()) {
          await setFilterPanel(page, map.sel, true);
          await check(page, map, 'filter panel open');
          await keyboardFocusMap(page, map.sel);
          await check(page, map, 'filter panel open, map keyboard focus');
          await setFilterPanel(page, map.sel, false);
        }

        // Home: the welcome card was checked in the states above (it shows
        // on the first view and closes when the popup opens); now the chip
        // and what it opens: the card from 768 px, the legend sheet on
        // phones (the same sheet the phone card's "Legende anzeigen" opens).
        if (await page.locator(map.sel + ' .home-welcome-chip').count()) {
          await expect(page.locator(map.sel + ' .home-welcome-chip')).toBeVisible();
          const phone = await page.evaluate(() => window.matchMedia('(max-width: 767.98px)').matches);
          await page.locator(map.sel + ' .home-welcome-chip').click();
          if (phone) {
            await expect(page.locator(map.sel + ' .home-welcome[data-mode="legend"]')).toBeVisible();
            await check(page, map, 'legend open from the chip');
            await keyboardFocusMap(page, map.sel);
            await check(page, map, 'legend open, map keyboard focus');
          } else {
            await expect(page.locator(map.sel + ' .home-welcome[data-mode="intro"]')).toBeVisible();
            await check(page, map, 'card reopened from the chip');
          }
          await page.locator(map.sel + ' .home-welcome-close').click();
          await expect(page.locator(map.sel + ' .home-welcome-chip')).toBeVisible();
        }

        if (map.search) {
          await search(page, state, 'none', 'zzzzqx');
          await expect(page.locator(map.sel + ' .map-search-notice')).toBeVisible({ timeout: 30000 });
          await check(page, map, 'search notice (no results)');
          await clearSearch(page);
          await expect(page.locator(map.sel + ' .map-search-notice')).toBeHidden();

          await search(page, state, 'unavailable', 'zzzzqy');
          await expect(page.locator(map.sel + ' .map-search-notice')).toBeVisible({ timeout: 30000 });
          await check(page, map, 'search notice (search unavailable)');
          await clearSearch(page);

          await search(page, state, 'match', 'Bootsrampe');
          await expect(page.locator('#search-results-pane')).toBeVisible({ timeout: 10000 });
          await settle(page);
          await check(page, map, 'results pane open');
          await keyboardFocusMap(page, map.sel);
          await check(page, map, 'results pane open, map keyboard focus');
          await setFilterPanel(page, map.sel, true);
          await check(page, map, 'results pane and filter panel open');
        }
      } finally {
        await context.close();
      }
    });
  }
}
