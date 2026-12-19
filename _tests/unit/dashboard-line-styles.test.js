/**
 * @jest-environment jsdom
 */

/**
 * WP2: data quality map lines and markers that do not rest on colour alone
 * (UX findings C30, S-DQ-17; owner's pick "set 1b" from the WP2 dash lab).
 *
 * - fit rule: every patterned line starts and ends with a full dash, closed
 *   rings have no seam, short lines draw dash-gap-dash, very short solid;
 * - dash per zoom: 6/4 at zoom 7, 7/5 at zoom 8, 8/6 from zoom 9; Mittel
 *   20/4; Veraltet dash-dot (dash 10, gaps 4, a dot in the long gap);
 * - the drawn length is the length Leaflet draws (smoothFactor 2, noClip);
 * - halos below every dashboard line; refit on zoomend;
 * - coverage and freshness styles per category, synthetic Mittel and
 *   Veraltet included (the live data has none);
 * - legend swatches: SVG with attributes only, no style attribute (CSP);
 * - every dashboard marker: a 1.5 px navy outline, fill and size unchanged.
 */

const fs = require('fs');
const path = require('path');
const fc = require('fast-check');

const ROOT = path.join(__dirname, '..', '..');
const run = (rel) => new Function(fs.readFileSync(path.join(ROOT, rel), 'utf-8'))();
const COLORS = {
  green1: '#07753f', warningYellow: '#ffb200', warningYellowDark: '#b07a00', dangerRed: '#c40200',
  purple1: '#69599b', dashboardLineHalo: '#ffffff', dashboardMarkerOutline: '#1b1e43'
};

function loadStyles() {
  window.L = require('leaflet');
  window.PaddelbuchColors = COLORS;
  delete window.PaddelbuchDashboardLineStyles;
  run('assets/js/dashboard-line-styles.js');
  return window.PaddelbuchDashboardLineStyles;
}

function realMap(zoom) {
  document.body.innerHTML = '<div id="dashboard-map"></div><div id="dashboard-content"></div>' +
    '<h2 id="dashboard-title"></h2><p id="dashboard-description"></p><div id="dashboard-legend"></div>';
  const map = window.L.map('dashboard-map');
  map.getSize = () => window.L.point(800, 600);
  map.setView([46.9, 7.5], zoom, { animate: false });
  return map;
}

const nums = (s) => String(s).split(' ').map(Number);

afterEach(() => {
  ['PaddelbuchDashboardData', 'PaddelbuchDashboardRegistry', 'PaddelbuchCoverageDashboard',
    'PaddelbuchFreshnessDashboard', 'PaddelbuchColors', 'PaddelbuchDashboardLineStyles'].forEach((k) => delete window[k]);
  document.body.innerHTML = '';
});

describe('dash per zoom', () => {
  test('the shared dash is 6/4 at zoom 7, 7/5 at zoom 8 and 8/6 from zoom 9', () => {
    const S = loadStyles();
    expect(S.nominal('dash', 7)).toEqual([6, 4]);
    expect(S.nominal('dash', 6.75)).toEqual([6, 4]); // the phone's fitted first view
    expect(S.nominal('dash', 8)).toEqual([7, 5]);
    expect(S.nominal('dash', 9)).toEqual([8, 6]);
    expect(S.nominal('dash', 12)).toEqual([8, 6]);
    expect(S.nominal('dash', 18)).toEqual([8, 6]);
  });

  test('Mittel is a long dash 20/4 and Veraltet a dash 10 with gaps of 4 at every zoom', () => {
    const S = loadStyles();
    [7, 8, 9, 14].forEach((z) => {
      expect(S.nominal('long', z)).toEqual([20, 4]);
      expect(S.nominal('dashdot', z)).toEqual([10, 4]);
    });
  });

  test('all lines are 3 px with a 1.5 px halo and smoothFactor 2', () => {
    const S = loadStyles();
    expect(S.WEIGHT).toBe(3);
    expect(S.HALO).toBe(1.5);
    expect(S.SMOOTH_FACTOR).toBe(2);
  });
});

describe('fit rule (fitDash)', () => {
  test('an open line starts and ends with a full dash: n periods plus one dash fill it', () => {
    const S = loadStyles();
    const [d, g] = S.fitDash(100, 8, 6, false, false);
    // round((100 - 8) / 14) = 7 periods, scale 100 / 106
    expect(d).toBeCloseTo(8 * 100 / 106, 6);
    expect(g).toBeCloseTo(6 * 100 / 106, 6);
    expect(7 * (d + g) + d).toBeCloseTo(100, 6);
  });

  test('for any open line at least a dash plus a period long: whole periods, one dash at the end, scale 0.8 to 1.3', () => {
    const S = loadStyles();
    fc.assert(fc.property(
      fc.double({ min: 0, max: 5000, noNaN: true }),
      fc.constantFrom([6, 4], [7, 5], [8, 6], [20, 4]),
      (extra, [D, G]) => {
        const L = D + D + G + extra;
        const [d, g] = S.fitDash(L, D, G, false, D === 20);
        const n = (L - d) / (d + g);
        expect(Math.abs(n - Math.round(n))).toBeLessThan(1e-6);
        expect(Math.round(n)).toBeGreaterThanOrEqual(1);
        expect(d / D).toBeCloseTo(g / G, 9);
        expect(d / D).toBeGreaterThanOrEqual(0.79);
        expect(d / D).toBeLessThanOrEqual(1.34);
      }), { numRuns: 300 });
  });

  test('a closed ring is filled by whole periods, so it has no seam', () => {
    const S = loadStyles();
    const [d, g] = S.fitDash(101, 8, 6, true, false);
    // round(101 / 14) = 7 periods
    expect(7 * (d + g)).toBeCloseTo(101, 6);
    expect(d / g).toBeCloseTo(8 / 6, 9);
  });

  test('a line shorter than one dash plus a period draws dash, gap, dash in thirds; under 6 px solid', () => {
    const S = loadStyles();
    expect(S.fitDash(21, 8, 6, false, false)).toEqual([7, 7]);
    expect(S.fitDash(6, 8, 6, false, false)).toEqual([2, 2]);
    expect(S.fitDash(5.9, 8, 6, false, false)).toBeNull();
    expect(S.fitDash(0, 8, 6, false, false)).toBeNull();
  });

  test('a short Mittel line keeps long dashes with a narrow gap', () => {
    const S = loadStyles();
    // 40 px < 20 + 24: gap min(4, 40 / 5) = 4, dashes (40 - 4) / 2 = 18
    expect(S.fitDash(40, 20, 4, false, true)).toEqual([18, 4]);
    // 12 px: gap max(2, min(4, 2.4)) = 2.4, dashes 4.8
    const [d, g] = S.fitDash(12, 20, 4, false, true);
    expect(g).toBeCloseTo(2.4, 9);
    expect(d).toBeCloseTo(4.8, 9);
    expect(S.fitDash(5, 20, 4, false, true)).toBeNull();
  });
});

describe('dash-dot (fitDashDot)', () => {
  test('two strokes at one scale: a butt dash with a long gap, a dot centred in that gap', () => {
    const S = loadStyles();
    // P = 10 + 2 * 4 + 3 = 21; L = 94: round((94 - 10) / 21) = 4 periods, scale 94 / 94 = 1
    const f = S.fitDashDot(94, 10, 4, 3, false);
    expect(f.dash[0]).toBeCloseTo(10, 9);
    expect(f.dash[1]).toBeCloseTo(11, 9);
    expect(f.dot[0] + f.dot[1]).toBeCloseTo(21, 9);
    expect(f.dot[0]).toBeLessThan(0.1);
    // The dot sits at dash + gap + w / 2 = 15.5: the middle of the gap from 10 to 21
    expect(-f.dotOffset).toBeCloseTo(15.5, 9);
    expect(4 * (f.dash[0] + f.dash[1]) + f.dash[0]).toBeCloseTo(94, 9);
  });

  test('scaled lines keep the dot in the middle of the gap', () => {
    const S = loadStyles();
    fc.assert(fc.property(fc.double({ min: 31, max: 3000, noNaN: true }), fc.boolean(), (L, closed) => {
      const f = S.fitDashDot(L, 10, 4, 3, closed);
      const gapStart = f.dash[0];
      const gapEnd = f.dash[0] + f.dash[1];
      expect(-f.dotOffset).toBeCloseTo((gapStart + gapEnd) / 2, 6);
      expect(f.dot[0] + f.dot[1]).toBeCloseTo(gapEnd, 6);
      const periods = closed ? L / gapEnd : (L - f.dash[0]) / gapEnd;
      expect(Math.abs(periods - Math.round(periods))).toBeLessThan(1e-6);
    }), { numRuns: 300 });
  });

  test('a line too short for one period draws the dash in thirds without a dot; under 6 px solid', () => {
    const S = loadStyles();
    const f = S.fitDashDot(24, 10, 4, 3, false);
    expect(f.dot).toBeNull();
    expect(f.dash).toEqual([8, 8]);
    expect(S.fitDashDot(5, 10, 4, 3, false)).toBeNull();
  });
});

describe('drawn length and refit on the real Leaflet map', () => {
  const AARE = [[46.95, 7.40], [46.96, 7.43], [46.94, 7.47], [46.955, 7.52], [46.95, 7.56]];
  const RING = [[46.9, 7.3], [46.9, 7.4], [46.95, 7.4], [46.95, 7.3], [46.9, 7.3]];

  test('drawnLength equals the length of the path Leaflet draws (smoothFactor 2, noClip)', () => {
    const S = loadStyles();
    // A river with wiggles under 2 px at these zooms, which smoothFactor 2 flattens
    const WIGGLY = [];
    for (let i = 0; i <= 200; i++) WIGGLY.push([46.95 + (i % 2 ? 0.00003 : -0.00003) + 0.01 * Math.sin(i / 20), 7.40 + i * 0.001]);
    [8, 10, 13].forEach((z) => {
      const map = realMap(z);
      const group = window.L.featureGroup().addTo(map);
      const rec = S.addLine(map, group, WIGGLY, 'dash', '#c40200');
      let drawn = 0;
      rec.line._parts.forEach((p) => { for (let i = 1; i < p.length; i++) drawn += p[i - 1].distanceTo(p[i]); });
      expect(rec.line._parts.length).toBe(1);
      expect(S.drawnLength(map, WIGGLY, z, 2)).toBeCloseTo(drawn, 6);
      // The unsimplified path is longer: the fit must use the drawn one
      expect(S.drawnLength(map, WIGGLY, z, 0)).toBeGreaterThan(drawn + 1);
      map.remove();
    });
  });

  test('lines are 3 px butt, round joins, noClip, smoothFactor 2, opacity 1; the halo is 6 px white and not interactive', () => {
    const S = loadStyles();
    const map = realMap(10);
    const group = window.L.featureGroup().addTo(map);
    const rec = S.addLine(map, group, AARE, 'dash', '#c40200');
    expect(rec.line.options).toMatchObject({ color: '#c40200', weight: 3, opacity: 1, lineCap: 'butt', lineJoin: 'round', noClip: true, smoothFactor: 2 });
    expect(rec.halo.options).toMatchObject({ color: '#ffffff', weight: 6, opacity: 1, lineCap: 'butt', interactive: false, pane: 'dashboardLineHalo', noClip: true, smoothFactor: 2 });
    map.remove();
  });

  test('halos draw in their own pane below every dashboard line', () => {
    const S = loadStyles();
    const map = realMap(10);
    const group = window.L.featureGroup().addTo(map);
    const rec = S.addLine(map, group, AARE, 'dash', '#c40200');
    const pane = map.getPane('dashboardLineHalo');
    expect(Number(pane.style.zIndex)).toBeLessThan(400); // overlay pane: 400
    expect(pane.contains(rec.halo._path)).toBe(true);
    expect(map.getPane('overlayPane').contains(rec.line._path)).toBe(true);
    // No style attribute in markup: the z-index is set through the CSSOM
    map.remove();
  });

  test('solid lines get no halo and no pattern', () => {
    const S = loadStyles();
    const map = realMap(10);
    const group = window.L.featureGroup().addTo(map);
    const rec = S.addLine(map, group, AARE, 'solid', '#07753f');
    S.refit(map, [rec]);
    expect(rec.halo).toBeNull();
    expect(rec.line.options.dashArray).toBeFalsy();
    expect(group.getLayers().length).toBe(1);
    map.remove();
  });

  test('track() fits on start and again on every zoomend, with that zoom\'s dash; the stop function ends it', () => {
    const S = loadStyles();
    const map = realMap(7);
    const group = window.L.featureGroup().addTo(map);
    const LONG = [[46.9, 7.0], [46.95, 7.3], [46.9, 7.6], [46.97, 7.9], [46.92, 8.2]];
    const recs = [S.addLine(map, group, LONG, 'dash', '#c40200'), S.addLine(map, group, RING, 'dash', '#69599b')];
    const stop = S.track(map, recs);
    const seen = [];
    const check = (z, D, G) => {
      recs.forEach((rec) => {
        const L = S.drawnLength(map, rec.latlngs, z, 2);
        const fit = S.fitDash(L, D, G, rec.closed, false);
        expect(rec.line.options.dashArray).toBe(fit ? Math.round(fit[0] * 100) / 100 + ' ' + Math.round(fit[1] * 100) / 100 : null);
        seen.push(rec.line.options.dashArray);
      });
      // The longer line has whole periods of this zoom's dash
      const [d, g] = nums(recs[0].line.options.dashArray);
      expect(d / g).toBeCloseTo(D / G, 2);
    };
    expect(recs[1].closed).toBe(true);
    check(7, 6, 4);
    map.setZoom(8, { animate: false });
    check(8, 7, 5);
    map.setZoom(11, { animate: false });
    check(11, 8, 6);
    expect(new Set(seen).size).toBe(seen.length);
    stop();
    const before = recs[0].line.options.dashArray;
    map.setZoom(9, { animate: false });
    expect(recs[0].line.options.dashArray).toBe(before);
    map.remove();
  });

  test('a dash-dot line has its dot stroke: round caps, the dot fitted with the dash; hidden on short lines', () => {
    const S = loadStyles();
    const map = realMap(12);
    const group = window.L.featureGroup().addTo(map);
    const rec = S.addLine(map, group, AARE, 'dashdot', '#c40200');
    S.refit(map, [rec]);
    expect(rec.dot.options.lineCap).toBe('round');
    expect(rec.line.options.lineCap).toBe('butt');
    const L = S.drawnLength(map, AARE, 12, 2);
    const f = S.fitDashDot(L, 10, 4, 3, false);
    expect(nums(rec.line.options.dashArray)[0]).toBeCloseTo(f.dash[0], 1);
    expect(nums(rec.dot.options.dashArray)[1]).toBeCloseTo(f.dot[1], 1);
    expect(Number(rec.dot.options.dashOffset)).toBeCloseTo(f.dotOffset, 1);
    // A 25 px piece: no whole period (31 px), no dot
    const tiny = S.addLine(map, group, [[46.95, 7.40], [46.95, 7.4086]], 'dashdot', '#c40200');
    S.refit(map, [tiny]);
    expect(tiny.length).toBeGreaterThan(20);
    expect(tiny.length).toBeLessThan(31);
    expect(tiny.fit.dot).toBeNull();
    expect(tiny.line.options.dashArray).toMatch(/^[\d.]+ [\d.]+$/);
    expect(tiny.dot.options.dashArray).toBe('0.01 99999');
    map.remove();
  });
});

describe('coverage and freshness maps', () => {
  function setupPage(zoom) {
    loadStyles();
    run('assets/js/dashboard-chart-text.js');
    return realMap(zoom);
  }

  test('coverage: Nicht abgedeckt red dashed on a halo, Abgedeckt solid green on top, one path per run', () => {
    const map = setupPage(10);
    window.PaddelbuchDashboardData = {
      coverageMetrics: [{
        slug: 'saane', name: 'Saane', spotCount: 1, coveredLength: 1000, uncoveredLength: 2000,
        uncoveredSegments: { type: 'MultiLineString', coordinates: [[[7.1, 46.8], [7.12, 46.81], [7.15, 46.8]], [[7.2, 46.8], [7.25, 46.8]]] },
        coveredSegments: { type: 'MultiLineString', coordinates: [[[7.15, 46.8], [7.2, 46.8]]] }
      }],
      coverageSummary: { coveredLength: 1000, uncoveredLength: 2000 }
    };
    run('assets/js/coverage-dashboard.js');
    window.PaddelbuchCoverageDashboard.activate({ map, legendEl: document.getElementById('dashboard-legend') });
    const paths = Array.from(document.querySelectorAll('.leaflet-overlay-pane path'));
    const halos = Array.from(document.querySelectorAll('.leaflet-dashboardLineHalo-pane path'));
    expect(halos.length).toBe(2);
    expect(paths.length).toBe(3);
    expect(paths.map((p) => p.getAttribute('stroke'))).toEqual(['#c40200', '#c40200', '#07753f']);
    expect(paths[0].getAttribute('stroke-dasharray')).toMatch(/^[\d.]+ [\d.]+$/);
    expect(paths[2].getAttribute('stroke-dasharray')).toBeNull();
    paths.forEach((p) => {
      expect(p.getAttribute('stroke-opacity')).toBe('1');
      expect(p.getAttribute('stroke-width')).toBe('3');
      expect(p.getAttribute('stroke-linecap')).toBe('butt');
      expect(p.getAttribute('d').match(/M/g).length).toBe(1);
    });
    halos.forEach((p) => expect(p.getAttribute('stroke')).toBe('#ffffff'));
    // Zoom listener removed with the tab
    window.PaddelbuchCoverageDashboard.deactivate();
    expect(map.listens('zoomend') && (map._events.zoomend || []).some((l) => l.fn.name === 'onZoom')).toBe(false);
    map.remove();
  });

  test('freshness (synthetic Mittel and Veraltet): each category has its own pattern and colour', () => {
    const map = setupPage(11);
    const line = (lon) => ({ type: 'LineString', coordinates: [[lon, 46.9], [lon + 0.05, 46.92], [lon + 0.1, 46.9]] });
    window.PaddelbuchDashboardData = {
      freshnessMetrics: [
        { slug: 'a', name: 'A', spotCount: 3, medianAgeDays: 100, color: '#07753f', geometry: line(7.3) },
        { slug: 'm', name: 'M', spotCount: 3, medianAgeDays: 1000, color: '#ffb200', geometry: line(7.45) },
        { slug: 'v', name: 'V', spotCount: 3, medianAgeDays: 3000, color: '#c40200', geometry: line(7.6) },
        { slug: 'k', name: 'K', spotCount: 0, medianAgeDays: null, color: '#69599b', geometry: line(7.75) }
      ],
      freshnessSummary: {}
    };
    run('assets/js/freshness-dashboard.js');
    window.PaddelbuchFreshnessDashboard.activate({ map, legendEl: document.getElementById('dashboard-legend') });
    const byStroke = (c) => Array.from(document.querySelectorAll('.leaflet-overlay-pane path')).filter((p) => p.getAttribute('stroke') === c);
    // Aktuell: solid green
    expect(byStroke('#07753f').length).toBe(1);
    expect(byStroke('#07753f')[0].getAttribute('stroke-dasharray')).toBeNull();
    // Mittel: long dash in dark amber, never the bar's plain amber
    expect(byStroke('#ffb200').length).toBe(0);
    const [md, mg] = nums(byStroke('#b07a00')[0].getAttribute('stroke-dasharray'));
    expect(md / mg).toBeCloseTo(5, 2);
    // Veraltet: two red strokes, a butt dash and a round dot
    const red = byStroke('#c40200');
    expect(red.length).toBe(2);
    expect(red.map((p) => p.getAttribute('stroke-linecap'))).toEqual(['butt', 'round']);
    const [vd, vg] = nums(red[0].getAttribute('stroke-dasharray'));
    expect(vd / vg).toBeCloseTo(10 / 11, 2);
    expect(Number(red[1].getAttribute('stroke-dashoffset'))).toBeLessThan(0);
    // Keine Einstiegsorte: the shared dash in purple at full opacity
    const [kd, kg] = nums(byStroke('#69599b')[0].getAttribute('stroke-dasharray'));
    expect(kd / kg).toBeCloseTo(8 / 6, 2);
    expect(byStroke('#69599b')[0].getAttribute('stroke-opacity')).toBe('1');
    // Halos under the three patterned categories; no navy casing anywhere
    expect(document.querySelectorAll('.leaflet-dashboardLineHalo-pane path').length).toBe(3);
    expect(byStroke('#1b1e43').length).toBe(0);
    map.remove();
  });

  test('freshness: a lake keeps its light fill, without an outline of its own; the ring is the patterned line', () => {
    const map = setupPage(11);
    const ring = [[7.3, 46.9], [7.4, 46.9], [7.4, 46.95], [7.3, 46.95], [7.3, 46.9]];
    window.PaddelbuchDashboardData = {
      freshnessMetrics: [{ slug: 'k', name: 'K', spotCount: 0, medianAgeDays: null, color: '#69599b', geometry: { type: 'Polygon', coordinates: [ring] } }],
      freshnessSummary: {}
    };
    run('assets/js/freshness-dashboard.js');
    window.PaddelbuchFreshnessDashboard.activate({ map, legendEl: document.getElementById('dashboard-legend') });
    const paths = Array.from(document.querySelectorAll('.leaflet-overlay-pane path'));
    const fill = paths.find((p) => p.getAttribute('fill') !== 'none');
    expect(fill.getAttribute('stroke')).toBe('none');
    expect(fill.getAttribute('fill-opacity')).toBe(String(0.55 * 0.25));
    const outline = paths.find((p) => p.getAttribute('stroke') === '#69599b');
    expect(outline.getAttribute('fill')).toBe('none');
    // A closed ring: whole periods, no seam
    const L = window.PaddelbuchDashboardLineStyles.drawnLength(map, ring.map((c) => [c[1], c[0]]), 11, 2);
    const [d, g] = nums(outline.getAttribute('stroke-dasharray'));
    const periods = L / (d + g);
    expect(Math.abs(periods - Math.round(periods))).toBeLessThan(0.01);
    map.remove();
  });
});

describe('legend swatches', () => {
  function legend(moduleFile, globalName, data) {
    loadStyles();
    run('assets/js/dashboard-chart-text.js');
    window.Chart = undefined;
    document.body.innerHTML = '<div id="dashboard-legend"></div><h2 id="dashboard-title"></h2><p id="dashboard-description"></p>';
    window.PaddelbuchDashboardData = data;
    run(moduleFile);
    window[globalName].activate({ map: null, legendEl: document.getElementById('dashboard-legend') });
    return document.getElementById('dashboard-legend');
  }

  function lines(svg) {
    return Array.from(svg.querySelectorAll('line')).map((l) => ({
      stroke: l.getAttribute('stroke'), width: l.getAttribute('stroke-width'), cap: l.getAttribute('stroke-linecap'),
      dash: l.getAttribute('stroke-dasharray'), offset: l.getAttribute('stroke-dashoffset')
    }));
  }

  test('coverage: SVG lines with attributes only, no style attribute, the existing class names', () => {
    const el = legend('assets/js/coverage-dashboard.js', 'PaddelbuchCoverageDashboard', { coverageMetrics: [], coverageSummary: { coveredLength: 1, uncoveredLength: 1 } });
    expect(el.querySelector('[style]')).toBeNull();
    const covered = el.querySelector('svg.dashboard-legend-swatch.dashboard-legend-swatch--covered');
    const uncovered = el.querySelector('svg.dashboard-legend-swatch.dashboard-legend-swatch--uncovered');
    expect(covered.getAttribute('aria-hidden')).toBe('true');
    expect(covered.getAttribute('width')).toBe('50');
    expect(lines(covered)).toEqual([{ stroke: '#07753f', width: '3', cap: 'butt', dash: null, offset: null }]);
    expect(lines(uncovered)).toEqual([
      { stroke: '#ffffff', width: '6', cap: 'butt', dash: null, offset: null },
      { stroke: '#c40200', width: '3', cap: 'butt', dash: '8 6', offset: null }
    ]);
  });

  test('waterway freshness: set 1b swatches, Mittel in dark amber, labels unchanged', () => {
    const el = legend('assets/js/freshness-dashboard.js', 'PaddelbuchFreshnessDashboard', { freshnessMetrics: [], freshnessSummary: {} });
    expect(el.querySelector('[style]')).toBeNull();
    const sw = (m) => lines(el.querySelector('svg.dashboard-legend-swatch--' + m));
    expect(sw('fresh')).toEqual([{ stroke: '#07753f', width: '3', cap: 'butt', dash: null, offset: null }]);
    // 50 px: one period of 20/4 plus a dash, scale 50 / 44
    expect(sw('aging')).toEqual([
      { stroke: '#ffffff', width: '6', cap: 'butt', dash: null, offset: null },
      { stroke: '#b07a00', width: '3', cap: 'butt', dash: '22.73 4.55', offset: null }
    ]);
    // 50 px: two periods of 21 plus a dash, scale 50 / 52
    expect(sw('stale')).toEqual([
      { stroke: '#ffffff', width: '6', cap: 'butt', dash: null, offset: null },
      { stroke: '#c40200', width: '3', cap: 'butt', dash: '9.62 10.58', offset: null },
      { stroke: '#c40200', width: '3', cap: 'round', dash: '0.01 20.18', offset: '-14.9' }
    ]);
    expect(sw('no-data')).toEqual([
      { stroke: '#ffffff', width: '6', cap: 'butt', dash: null, offset: null },
      { stroke: '#69599b', width: '3', cap: 'butt', dash: '8 6', offset: null }
    ]);
    const names = Array.from(el.querySelectorAll('.dashboard-legend-item')).map((i) => i.textContent.split(' 0 km')[0]);
    expect(names).toEqual(['Aktuell (≤ 2 Jahre)', 'Mittel (2–5 Jahre)', 'Veraltet (> 5 Jahre)', 'Keine Einstiegsorte']);
  });
});

describe('marker outline', () => {
  function shapes(file, globalName) {
    window.PaddelbuchColors = COLORS;
    delete window[globalName];
    jest.isolateModules(() => { require(path.join(ROOT, 'assets/js', file)); });
    return window[globalName].SHAPES;
  }

  [['spot-freshness-dashboard.js', 'PaddelbuchSpotFreshnessDashboard'],
    ['obstacle-portage-dashboard.js', 'PaddelbuchObstaclePortageDashboard']].forEach(([file, globalName]) => {
    test(file + ': every shape has a 1.5 px navy outline; fill and 14 px size unchanged', () => {
      const SHAPES = shapes(file, globalName);
      expect(Object.keys(SHAPES).length).toBe(3);
      Object.keys(SHAPES).forEach((k) => {
        document.body.innerHTML = SHAPES[k]('#ffb200');
        const svg = document.querySelector('svg');
        expect(svg.getAttribute('width')).toBe('14');
        expect(svg.getAttribute('height')).toBe('14');
        const shape = svg.firstElementChild;
        expect(shape.getAttribute('fill')).toBe('#ffb200');
        expect(shape.getAttribute('stroke')).toBe('#1b1e43');
        expect(shape.getAttribute('stroke-width')).toBe('1.5');
        expect(svg.querySelector('[style]')).toBeNull();
      });
      expect(SHAPES[Object.keys(SHAPES)[0]]('#07753f')).not.toMatch(/#fff\b/);
    });
  });
});

describe('colours and page wiring', () => {
  test('the new colours are defined in _paddelbuch_colours.scss', () => {
    const scss = fs.readFileSync(path.join(ROOT, '_sass/settings/_paddelbuch_colours.scss'), 'utf-8');
    expect(scss).toMatch(/^\$warning-yellow-dark: #b07a00;/m);
    expect(scss).toMatch(/^\$dashboard-line-halo: #ffffff;/m);
    expect(scss).toMatch(/^\$dashboard-marker-outline: #1b1e43;/m);
    expect(scss).toMatch(/^\$swisscanoe-blue: #1b1e43;/m);
  });

  test('the line styles load before the coverage and freshness modules', () => {
    const page = fs.readFileSync(path.join(ROOT, 'offene-daten/datenqualitaet.html'), 'utf-8');
    const scripts = (page.match(/^ {2}- (\/assets\/js\/\S+)$/gm) || []).map((l) => l.trim().slice(2));
    const at = (name) => scripts.indexOf('/assets/js/' + name);
    expect(at('dashboard-line-styles.js')).toBeGreaterThan(-1);
    expect(at('coverage-dashboard.js')).toBeGreaterThan(at('dashboard-line-styles.js'));
    expect(at('freshness-dashboard.js')).toBeGreaterThan(at('dashboard-line-styles.js'));
  });
});
