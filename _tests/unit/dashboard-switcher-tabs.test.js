/**
 * Dashboard switcher as an ARIA tab list (WP3, Dec 2026).
 *
 * Pins the WAI-ARIA APG "Tabs" pattern with manual activation, the selected
 * tab in the URL hash, and the analytics and privacy rules:
 *   - tablist / tab / tabpanel roles, ids, aria-controls, aria-labelledby,
 *     aria-selected and the roving tabindex;
 *   - the tab list is vertical (design option G, a side list):
 *     aria-orientation="vertical"; Up/Down and Left/Right (wrapping), Home
 *     and End move focus and do not select;
 *   - each tab holds its name once (text and accessible name), a data-label
 *     copy for the CSS bold reserve and an aria-hidden chevron, the same
 *     markup as the page's placeholder rows;
 *     a click (Enter and Space click a button) selects;
 *   - a hash naming a dashboard selects it on load and on hashchange; a user
 *     switch writes the hash with replaceState (no history entry);
 *   - dashboard.switch goes through the beacon once per user switch, never
 *     for the hash on load or on hashchange;
 *   - no cookies and no storage.
 * The real keyboard path, the Tab order into the panel and axe run in
 * _tests/browser/dashboard-tabs.browser.spec.js.
 *
 * @jest-environment jsdom
 */

const fs = require('fs');
const path = require('path');

const IDS = ['statistics', 'spot-freshness', 'freshness', 'coverage', 'obstacle-portage'];
// The German hash ids of the real modules (owner ruling, 19 Dec 2026); the
// module ids stay the analytics values and DOM ids.
const HASH = { statistics: 'statistiken', 'spot-freshness': 'einstiegsort-aktualitaet', freshness: 'gewaesseraktualitaet', coverage: 'gewaesserabdeckung', 'obstacle-portage': 'hindernis-portage' };

let dashboards;
let dispatch;
let listeners;

function fake(id, usesMap) {
  return {
    id: id,
    hash: HASH[id],
    getName: jest.fn(() => 'Name ' + id),
    usesMap: usesMap,
    activate: jest.fn(),
    deactivate: jest.fn()
  };
}

function setup(hash, options) {
  const opts = options || {};
  window.history.replaceState(null, '', '/offene-daten/datenqualitaet/' + (hash || ''));
  document.body.innerHTML =
    '<div id="dashboard-switcher"' + (opts.noLabel ? '' : ' data-tabs-label="Dashboards"') + '></div>' +
    (opts.noPanel
      ? '<div id="dashboard-map"></div><div id="dashboard-content"></div><div id="dashboard-legend"></div>'
      : '<div id="dashboard-panel"><h2 id="dashboard-title"></h2><div id="dashboard-legend"></div>' +
        '<div id="dashboard-map"></div><div id="dashboard-content"></div></div>');
  dashboards = IDS.map((id, i) => fake(id, i > 0));
  window.PaddelbuchDashboardRegistry = dashboards;
  const map = { invalidateSize: jest.fn() };
  window.PaddelbuchDashboardMap = { getMap: () => map };
  window.PaddelbuchDashboardData = {};
  dispatch = jest.fn();
  window.PaddelbuchTinylyticsBeacon = { dispatch: dispatch };

  // Record the module's window listeners so each test removes its own.
  const add = window.addEventListener.bind(window);
  const spy = jest.spyOn(window, 'addEventListener').mockImplementation((type, fn, o) => {
    listeners.push([type, fn, o]);
    add(type, fn, o);
  });
  delete window.PaddelbuchDashboardSwitcher;
  jest.isolateModules(() => { require('../../assets/js/dashboard-switcher.js'); });
  spy.mockRestore();
  return window.PaddelbuchDashboardSwitcher;
}

const tabs = () => Array.from(document.querySelectorAll('[role="tab"]'));
const tab = (id) => document.getElementById('dashboard-tab-' + id);
const panel = () => document.getElementById('dashboard-panel');
const selectedIds = () => tabs().filter(t => t.getAttribute('aria-selected') === 'true').map(t => t.dataset.dashboardId);

function key(target, k, extra) {
  const ev = new KeyboardEvent('keydown', Object.assign({ key: k, bubbles: true, cancelable: true }, extra || {}));
  target.dispatchEvent(ev);
  return ev;
}

function setHashAndFire(hash) {
  window.history.replaceState(null, '', window.location.pathname + hash);
  window.dispatchEvent(new HashChangeEvent('hashchange'));
}

beforeEach(() => { listeners = []; });

afterEach(() => {
  listeners.forEach(([type, fn, o]) => window.removeEventListener(type, fn, o));
  document.body.innerHTML = '';
  ['PaddelbuchDashboardSwitcher', 'PaddelbuchDashboardRegistry', 'PaddelbuchDashboardMap',
    'PaddelbuchDashboardData', 'PaddelbuchTinylyticsBeacon'].forEach(k => { delete window[k]; });
  window.history.replaceState(null, '', '/');
  jest.restoreAllMocks();
});

describe('roles and ARIA wiring', () => {
  test('the wrapper is a tablist named by data-tabs-label', () => {
    setup();
    const list = document.querySelector('#dashboard-switcher .dashboard-switcher-buttons');
    expect(list.getAttribute('role')).toBe('tablist');
    expect(list.getAttribute('aria-label')).toBe('Dashboards');
  });

  test('the tab list is vertical (aria-orientation), in every layout', () => {
    setup();
    expect(document.querySelector('[role="tablist"]').getAttribute('aria-orientation')).toBe('vertical');
  });

  test('each tab: its name once as text, a data-label copy, an aria-hidden chevron, no style attribute', () => {
    setup();
    tabs().forEach((t, i) => {
      const name = 'Name ' + IDS[i];
      expect(t.textContent).toBe(name);
      const label = t.querySelector('.dashboard-switcher-label');
      expect(label.getAttribute('data-label')).toBe(name);
      expect(label.children.length).toBe(1);
      expect(label.firstElementChild.tagName).toBe('SPAN');
      expect(label.firstElementChild.textContent).toBe(name);
      const svg = t.querySelector('svg.dashboard-switcher-chevron');
      expect(svg.namespaceURI).toBe('http://www.w3.org/2000/svg');
      expect(svg.getAttribute('aria-hidden')).toBe('true');
      expect(svg.getAttribute('focusable')).toBe('false');
      expect(svg.querySelector('path').getAttribute('stroke')).toBe('currentColor');
      expect(t.lastElementChild).toBe(svg);
      expect(t.querySelectorAll('[style]').length + (t.hasAttribute('style') ? 1 : 0)).toBe(0);
    });
  });

  test('without data-tabs-label the tablist gets no empty name', () => {
    setup('', { noLabel: true });
    expect(document.querySelector('[role="tablist"]').hasAttribute('aria-label')).toBe(false);
  });

  test('each dashboard is a tab button with a stable id that controls the panel', () => {
    setup();
    expect(tabs().map(t => t.id)).toEqual(IDS.map(id => 'dashboard-tab-' + id));
    tabs().forEach((t) => {
      expect(t.tagName).toBe('BUTTON');
      expect(t.type).toBe('button');
      expect(t.getAttribute('aria-controls')).toBe('dashboard-panel');
    });
  });

  test('the panel is a focusable tabpanel labelled by the selected tab', () => {
    setup();
    expect(panel().getAttribute('role')).toBe('tabpanel');
    expect(panel().getAttribute('tabindex')).toBe('0');
    expect(panel().getAttribute('aria-labelledby')).toBe('dashboard-tab-statistics');
    tab('coverage').click();
    expect(panel().getAttribute('aria-labelledby')).toBe('dashboard-tab-coverage');
  });

  test('exactly the selected tab has aria-selected="true", the active class and tabindex 0', () => {
    setup();
    const check = (id) => {
      expect(selectedIds()).toEqual([id]);
      tabs().forEach((t) => {
        const sel = t.dataset.dashboardId === id;
        expect(t.getAttribute('aria-selected')).toBe(sel ? 'true' : 'false');
        expect(t.classList.contains('active')).toBe(sel);
        expect(t.getAttribute('tabindex')).toBe(sel ? '0' : '-1');
      });
    };
    check('statistics');
    tab('freshness').click();
    check('freshness');
    window.PaddelbuchDashboardSwitcher.activateDashboard('obstacle-portage');
    check('obstacle-portage');
  });

  test('without a panel element no tab points at a missing id', () => {
    setup('', { noPanel: true });
    tabs().forEach(t => expect(t.hasAttribute('aria-controls')).toBe(false));
  });

  test('an unknown id passed to activateDashboard() changes nothing', () => {
    setup();
    window.PaddelbuchDashboardSwitcher.activateDashboard('nope');
    expect(selectedIds()).toEqual(['statistics']);
    expect(tab('statistics').getAttribute('tabindex')).toBe('0');
  });
});

describe('keyboard (manual activation)', () => {
  test('ArrowRight and ArrowLeft move focus, wrap at both ends, and do not select', () => {
    setup();
    tab('statistics').focus();
    const order = [];
    for (let i = 0; i < 5; i++) {
      const ev = key(document.activeElement, 'ArrowRight');
      expect(ev.defaultPrevented).toBe(true);
      order.push(document.activeElement.dataset.dashboardId);
    }
    expect(order).toEqual(['spot-freshness', 'freshness', 'coverage', 'obstacle-portage', 'statistics']);
    key(document.activeElement, 'ArrowLeft');
    expect(document.activeElement).toBe(tab('obstacle-portage'));
    key(document.activeElement, 'ArrowLeft');
    expect(document.activeElement).toBe(tab('coverage'));
    // Moving focus selected nothing and sent nothing.
    expect(selectedIds()).toEqual(['statistics']);
    expect(dashboards[0].deactivate).not.toHaveBeenCalled();
    dashboards.slice(1).forEach(d => expect(d.activate).not.toHaveBeenCalled());
    expect(dispatch).not.toHaveBeenCalled();
    expect(window.location.hash).toBe('');
  });

  test('ArrowDown and ArrowUp (vertical list) move focus, wrap at both ends, and do not select', () => {
    setup();
    tab('statistics').focus();
    const order = [];
    for (let i = 0; i < 5; i++) {
      const ev = key(document.activeElement, 'ArrowDown');
      expect(ev.defaultPrevented).toBe(true);
      order.push(document.activeElement.dataset.dashboardId);
    }
    expect(order).toEqual(['spot-freshness', 'freshness', 'coverage', 'obstacle-portage', 'statistics']);
    expect(key(document.activeElement, 'ArrowUp').defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(tab('obstacle-portage'));
    key(document.activeElement, 'ArrowUp');
    expect(document.activeElement).toBe(tab('coverage'));
    // The Tab stop follows focus, as with Left/Right.
    expect(tabs().filter(t => t.getAttribute('tabindex') === '0')).toEqual([tab('coverage')]);
    // Moving focus selected nothing and sent nothing.
    expect(selectedIds()).toEqual(['statistics']);
    dashboards.slice(1).forEach(d => expect(d.activate).not.toHaveBeenCalled());
    expect(dispatch).not.toHaveBeenCalled();
    expect(window.location.hash).toBe('');
  });

  test('Up/Down and Left/Right can be mixed: Down = Right, Up = Left', () => {
    setup();
    tab('statistics').focus();
    key(document.activeElement, 'ArrowDown');
    key(document.activeElement, 'ArrowRight');
    expect(document.activeElement).toBe(tab('freshness'));
    key(document.activeElement, 'ArrowLeft');
    key(document.activeElement, 'ArrowUp');
    expect(document.activeElement).toBe(tab('statistics'));
    key(document.activeElement, 'End');
    expect(document.activeElement).toBe(tab('obstacle-portage'));
    key(document.activeElement, 'Home');
    expect(document.activeElement).toBe(tab('statistics'));
  });

  test('the Tab stop follows focus inside the tab list and returns to the selected tab when focus leaves', () => {
    setup();
    const stops = () => tabs().filter(t => t.getAttribute('tabindex') === '0').map(t => t.dataset.dashboardId);
    tab('statistics').focus();
    key(tab('statistics'), 'ArrowRight');
    key(document.activeElement, 'ArrowRight');
    expect(document.activeElement).toBe(tab('freshness'));
    expect(stops()).toEqual(['freshness']);
    // Focus moving between tabs keeps it there.
    key(document.activeElement, 'ArrowLeft');
    expect(stops()).toEqual(['spot-freshness']);
    // Focus leaving the tab list puts the stop back on the selected tab.
    panel().focus();
    expect(stops()).toEqual(['statistics']);
    expect(selectedIds()).toEqual(['statistics']);
  });

  test('Home and End go to the first and last tab', () => {
    setup();
    tab('freshness').focus();
    expect(key(tab('freshness'), 'End').defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(tab('obstacle-portage'));
    expect(key(tab('obstacle-portage'), 'Home').defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(tab('statistics'));
  });

  test('a click on the focused tab (what Enter and Space do on a button) selects it', () => {
    setup();
    tab('statistics').focus();
    key(tab('statistics'), 'ArrowRight');
    document.activeElement.click();
    expect(selectedIds()).toEqual(['spot-freshness']);
    expect(document.activeElement).toBe(tab('spot-freshness'));
  });

  test('modified arrows and other keys are left to the browser', () => {
    setup();
    tab('statistics').focus();
    ['altKey', 'ctrlKey', 'metaKey'].forEach((mod) => {
      ['ArrowRight', 'ArrowDown', 'ArrowUp'].forEach((k) => {
        const ev = key(tab('statistics'), k, { [mod]: true });
        expect(ev.defaultPrevented).toBe(false);
        expect(document.activeElement).toBe(tab('statistics'));
      });
    });
    ['Tab', 'a', 'PageDown', 'Enter'].forEach((k) => {
      expect(key(tab('statistics'), k).defaultPrevented).toBe(false);
      expect(document.activeElement).toBe(tab('statistics'));
    });
  });
});

describe('selected tab in the URL hash', () => {
  test.each(IDS)('the hash of %s on load selects that tab and activates only that dashboard', (id) => {
    setup('#' + HASH[id]);
    expect(selectedIds()).toEqual([id]);
    dashboards.forEach(d => expect(d.activate).toHaveBeenCalledTimes(d.id === id ? 1 : 0));
    expect(window.location.hash).toBe('#' + HASH[id]);
  });

  test.each(['', '#', '#nope', '#Gewaesserabdeckung', '#coverage', '#statistics', '#dashboard-map', '#gewaesserabdeckung/x'])(
    'hash "%s" on load selects the first dashboard and is left as it is', (hash) => {
      setup(hash);
      expect(selectedIds()).toEqual(['statistics']);
      expect(window.location.hash).toBe(hash === '#' ? '' : hash);
    });

  test('a user switch writes the hash with replaceState and adds no history entry', () => {
    setup();
    const before = window.history.length;
    const replace = jest.spyOn(window.history, 'replaceState');
    const push = jest.spyOn(window.history, 'pushState');
    tab('coverage').click();
    expect(window.location.hash).toBe('#gewaesserabdeckung');
    expect(window.location.pathname).toBe('/offene-daten/datenqualitaet/');
    tab('statistics').click();
    expect(window.location.hash).toBe('#statistiken');
    expect(replace).toHaveBeenCalledTimes(2);
    expect(push).not.toHaveBeenCalled();
    expect(window.history.length).toBe(before);
  });

  test('a hash update keeps the history state of the page', () => {
    setup();
    window.history.replaceState({ keep: 1 }, '', window.location.pathname);
    const replace = jest.spyOn(window.history, 'replaceState');
    tab('coverage').click();
    expect(replace).toHaveBeenCalledTimes(1);
    expect(replace.mock.calls[0][0]).toEqual({ keep: 1 });
  });

  test('the query string survives the hash update', () => {
    window.history.replaceState(null, '', '/offene-daten/datenqualitaet/?x=1');
    setup();
    window.history.replaceState(null, '', '/offene-daten/datenqualitaet/?x=1');
    tab('freshness').click();
    expect(window.location.search).toBe('?x=1');
    expect(window.location.hash).toBe('#gewaesseraktualitaet');
  });

  test('clicking the selected tab writes nothing', () => {
    setup();
    const replace = jest.spyOn(window.history, 'replaceState');
    tab('statistics').click();
    expect(replace).not.toHaveBeenCalled();
    expect(window.location.hash).toBe('');
  });

  test('hashchange to a dashboard id selects it without moving focus or writing the hash', () => {
    setup();
    tab('statistics').focus();
    const replace = jest.spyOn(window.history, 'replaceState');
    window.history.replaceState(null, '', window.location.pathname + '#hindernis-portage');
    replace.mockClear();
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    expect(selectedIds()).toEqual(['obstacle-portage']);
    expect(dashboards[4].activate).toHaveBeenCalledTimes(1);
    expect(dashboards[0].deactivate).toHaveBeenCalledTimes(1);
    expect(replace).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(tab('statistics'));
  });

  test('hashchange to an empty hash selects the first dashboard', () => {
    setup('#gewaesserabdeckung');
    setHashAndFire('');
    expect(selectedIds()).toEqual(['statistics']);
  });

  test('hashchange to an unknown hash changes nothing', () => {
    setup('#gewaesserabdeckung');
    setHashAndFire('#somewhere');
    expect(selectedIds()).toEqual(['coverage']);
    expect(dashboards[3].deactivate).not.toHaveBeenCalled();
  });
});

describe('analytics: dashboard.switch once per user switch only', () => {
  test('no event for the selection from the hash on load', () => {
    setup('#gewaesserabdeckung');
    expect(dispatch).not.toHaveBeenCalled();
  });

  test('no event for a hashchange restore', () => {
    setup();
    setHashAndFire('#gewaesseraktualitaet');
    setHashAndFire('');
    expect(dispatch).not.toHaveBeenCalled();
  });

  test('one event per click that switches, none for the selected tab', () => {
    setup('#gewaesserabdeckung');
    tab('coverage').click();
    tab('freshness').click();
    tab('freshness').click();
    tab('statistics').click();
    expect(dispatch.mock.calls).toEqual([
      ['dashboard.switch', 'freshness'],
      ['dashboard.switch', 'statistics']
    ]);
  });

  test('the tabs carry no data-tinylytics-event, so Tinylytics cannot count a click itself', () => {
    setup();
    tabs().forEach((t) => {
      expect(t.hasAttribute('data-tinylytics-event')).toBe(false);
      expect(t.hasAttribute('data-tinylytics-event-value')).toBe(false);
    });
  });

  test('a switch still works when the beacon has not loaded', () => {
    setup();
    delete window.PaddelbuchTinylyticsBeacon;
    expect(() => tab('coverage').click()).not.toThrow();
    expect(selectedIds()).toEqual(['coverage']);
  });
});

describe('privacy', () => {
  test('no cookie and no storage is written by loading, switching or restoring', () => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    const setItem = jest.spyOn(Storage.prototype, 'setItem');
    setup('#gewaesseraktualitaet');
    tab('coverage').click();
    tab('statistics').focus();
    key(tab('statistics'), 'End');
    setHashAndFire('#einstiegsort-aktualitaet');
    expect(document.cookie).toBe('');
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
    expect(setItem).not.toHaveBeenCalled();
  });

  test('the module source writes no cookie and touches no storage', () => {
    const src = fs.readFileSync(path.join(__dirname, '../../assets/js/dashboard-switcher.js'), 'utf-8');
    expect(src).not.toMatch(/document\.cookie|localStorage|sessionStorage|pushState/);
  });
});

describe('page template (no-JS view)', () => {
  const tpl = fs.readFileSync(path.join(__dirname, '../../offene-daten/datenqualitaet.html'), 'utf-8');
  const placeholder = () => /<div id="dashboard-switcher" data-tabs-label="\{% t dashboards\.tabs_label %\}">\s*<div class="dashboard-switcher-buttons dashboard-switcher-placeholder" aria-hidden="true">([\s\S]*?)<\/div>\s*<\/div>/.exec(tpl);

  test('each placeholder row has exactly the markup of the tab the script builds (N10: same size)', () => {
    const KEYS = ['statistics', 'spot_freshness', 'freshness', 'coverage', 'obstacle_portage'];
    // The rows with each Liquid name replaced by the name the fake module returns.
    const rowsHtml = placeholder()[1].replace(/\{% t dashboards\.(\w+)\.name %\}/g, (all, k) => 'Name ' + IDS[KEYS.indexOf(k)]);
    const holder = document.createElement('div');
    holder.innerHTML = rowsHtml;
    const rows = Array.from(holder.children);
    setup();
    expect(rows.length).toBe(tabs().length);
    rows.forEach((row, i) => {
      expect(row.tagName).toBe('SPAN');
      expect(row.className).toBe(tabs()[i].className.replace(/\s*\bactive\b/, ''));
      expect(row.innerHTML).toBe(tabs()[i].innerHTML);
    });
  });

  test('the switcher and the panel sit in the layout wrapper, list first', () => {
    const start = tpl.indexOf('<div class="dashboard-layout">');
    expect(start).toBeGreaterThan(-1);
    expect(tpl.indexOf('<div id="dashboard-switcher"')).toBeGreaterThan(start);
    expect(tpl.indexOf('<div id="dashboard-panel">')).toBeGreaterThan(tpl.indexOf('<div id="dashboard-switcher"'));
    // The wrapper closes after the panel and before the page meta.
    const between = tpl.slice(tpl.indexOf('<div id="dashboard-content"></div>'), tpl.indexOf('class="static-page-meta"'));
    expect(between).toMatch(/^<div id="dashboard-content"><\/div>\s*<\/div>\s*<\/div>\s*<!--/);
  });

  test('the switcher names the tab list label and holds only the invisible placeholder row (N10)', () => {
    const m = placeholder();
    expect(m).not.toBeNull();
    // One row per dashboard, in registry (script) order, no buttons or ids.
    const names = [...m[1].matchAll(/<span class="dashboard-switcher-btn"><span class="dashboard-switcher-label" data-label="\{% t dashboards\.(\w+)\.name %\}"><span>\{% t dashboards\.\1\.name %\}<\/span><\/span><svg /g)].map(x => x[1]);
    expect(names).toEqual(['statistics', 'spot_freshness', 'freshness', 'coverage', 'obstacle_portage']);
    expect(m[1]).not.toMatch(/<button|id=|data-dashboard-id/);
    const scripts = [...tpl.matchAll(/^ {2}- \/assets\/js\/(statistics|spot-freshness|freshness|coverage|obstacle-portage)-dashboard\.js$/gm)].map(x => x[1]);
    expect(scripts.map(x => x.replace('-', '_'))).toEqual(names);
  });

  test('the map box is rendered hidden: Statistics, the default tab, has no map (N10)', () => {
    expect(tpl).toMatch(/<div id="dashboard-map" class="map" role="region" aria-label="\{% t map\.dashboard_map_label %\}" hidden>\{% include map-loading\.html %\}<\/div>/);
  });

  test('the panel wrapper carries no role or tabindex without JS', () => {
    expect(tpl).toMatch(/<div id="dashboard-panel">/);
    expect(tpl).not.toMatch(/role="tab(list|panel)?"|aria-selected|tabindex/);
  });

  test('the panel wraps title, description, legend, map and content in their old order', () => {
    const start = tpl.indexOf('<div id="dashboard-panel">');
    const order = ['dashboard-title', 'dashboard-description', 'dashboard-legend', 'dashboard-map', 'dashboard-content']
      .map(id => tpl.indexOf('id="' + id + '"'));
    expect(start).toBeGreaterThan(tpl.indexOf('id="dashboard-switcher"'));
    order.forEach(i => expect(i).toBeGreaterThan(start));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(tpl.indexOf('class="static-page-meta"')).toBeGreaterThan(order[4]);
  });
});
