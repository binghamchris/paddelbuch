/**
 * @jest-environment jsdom
 *
 * Home welcome card with the map legend, and the legend chip (UX C06,
 * assets/js/home-welcome.js, _includes/home-welcome.html).
 *
 * - Shown once per tab session: the first home view shows the card (after
 *   the map loading notice has gone), later views the chip. The only storage
 *   written is one sessionStorage key: no cookie, no localStorage.
 * - Closing: X, Escape and "Zur Karte" close it and move focus to the map,
 *   "Einstiegsort suchen" to the search box. Showing it never moves focus.
 * - The chip, from 768 px, brings the whole card back (the intro mode) with
 *   focus on its X; on phones it opens the legend sheet directly. The width
 *   at the click decides. The X and Escape return focus to the chip, and
 *   the seen flag stays set. Its accessible name follows the width:
 *   "Einführung und Legende anzeigen" from 768 px, "Legende anzeigen" below.
 *   "Legende anzeigen" on the phone card opens the same sheet, which sends
 *   'pbmapsheet'; closing it returns focus to the chip.
 * - Other panels: the filter panel, a popup or a typed search close it; the
 *   chip hides while the filter panel is open.
 * - Placement: the card after the last top-left control (Tab reaches it
 *   after the search box), the chip in the bottom-left corner.
 * - Template: every string exists in both locales; the legend icons are the
 *   marker images and tip glyphs the map draws (marker-styles.js); no inline
 *   script or style (CSP).
 */

const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');

const ROOT = path.join(__dirname, '..', '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf-8');
const I18N = { de: yaml.load(read('_i18n/de.yml')), en: yaml.load(read('_i18n/en.yml')) };
const t = (loc, key) => key.split('.').reduce((o, k) => (o ? o[k] : undefined), I18N[loc]);
const INCLUDE = read('_includes/home-welcome.html');

// The include with its Liquid resolved for `locale`: strings from _i18n,
// asset paths as written, the tip loop over hw_known_tips, each looked up in
// the spot tip types given (in the CMS's order).
function render(locale, { search = true, tips = [['swiss-canoe-tip', 'Swiss Canoe Tip'], ['swiss-canoe-eco-tip', 'Swiss Canoe \u00d6ko Tip']] } = {}) {
  let html = INCLUDE.replace(/\{% comment %\}[\s\S]*?\{% endcomment %\}/, '');
  const known = /hw_known_tips = "([^"]+)"/.exec(html)[1].split(',');
  html = html.replace(/\{%-? for hw_slug in hw_known_tips -?%\}[\s\S]*?\{%-? endfor -?%\}/, (block) => {
    const body = /\{%-? if tip -?%\}([\s\S]*?)\{%-? endif -?%\}/.exec(block)[1];
    expect(block).toMatch(/assign tip = site\.data\.spot_tip_types_for_locale \| where: "slug", hw_slug \| first/);
    const found = known.map((k) => tips.find(([slug]) => slug === k)).filter(Boolean);
    return found.map(([slug, name]) => body.replace(/\{\{ tip\.slug \| escape \}\}/g, slug)
      .replace(/\{\{ tip\.name \| escape \}\}/g, name)
      .replace(/\{\{ '\/assets\/images\/markers\/tip-modifier-' \| append: tip\.slug \| append: '\.svg' \| relative_url \}\}/g,
        '/assets/images/markers/tip-modifier-' + slug + '.svg')).join('');
  });
  html = html.replace(/\{%-? if site\.search_enabled -?%\}([\s\S]*?)\{%-? endif -?%\}/, search ? '$1' : '');
  html = html.replace(/\{% t ([\w.]+) %\}/g, (m, key) => t(locale, key));
  html = html.replace(/\{\{ '([^']+)' \| relative_url \}\}/g, '$1');
  html = html.replace(/\{%-?[\s\S]*?-?%\}/g, '');
  return html;
}

function memoryStorage() {
  const data = new Map();
  return {
    data,
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => { data.set(k, String(v)); },
    removeItem: (k) => { data.delete(k); }
  };
}

function load() {
  jest.resetModules();
  return require(path.join(ROOT, 'assets/js/home-welcome.js'));
}

// A home map: the Leaflet corners with the filter panel and search box, the
// loading notice, and the card markup after the map, as the page has them.
function setup({ search = true, loading = false, locale = 'de' } = {}) {
  document.body.innerHTML = '<div id="map" tabindex="0">'
    + '<div class="map-loading" data-map-loading' + (loading ? '' : ' hidden') + '></div>'
    + '<div class="leaflet-control-container">'
    + '<div class="leaflet-top leaflet-left"><div class="map-keyboard-hint"></div>'
    + '<div class="filter-panel leaflet-control"><button class="filter-panel-toggle">F</button></div>'
    + (search ? '<div class="search-control leaflet-control"><input id="spot-search-input" type="search"></div>' : '')
    + '</div><div class="leaflet-bottom leaflet-left"></div>'
    + '<div class="leaflet-bottom leaflet-right"><div class="leaflet-control-zoom leaflet-control"></div></div>'
    + '</div></div>' + render(locale, { search });
  const handlers = {};
  const container = document.getElementById('map');
  const corners = {
    topleft: container.querySelector('.leaflet-top.leaflet-left'),
    bottomleft: container.querySelector('.leaflet-bottom.leaflet-left')
  };
  const map = {
    _controlCorners: corners,
    getContainer: () => container,
    on: (ev, fn) => { (handlers[ev] = handlers[ev] || []).push(fn); },
    once: (ev, fn) => { (handlers[ev] = handlers[ev] || []).push(fn); },
    fire: (ev) => (handlers[ev] || []).forEach((fn) => fn())
  };
  return { map, container, corners, el: elements() };
}

function elements() {
  return {
    slot: document.querySelector('.home-welcome-slot'),
    card: document.getElementById('home-welcome'),
    chip: document.querySelector('.home-welcome-chip'),
    close: document.querySelector('.home-welcome-close'),
    explore: document.querySelector('.home-welcome-explore'),
    search: document.querySelector('.home-welcome-search'),
    showLegend: document.querySelector('.home-welcome-show-legend'),
    input: document.getElementById('spot-search-input')
  };
}

const esc = (target) => target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
const flush = () => new Promise((r) => setTimeout(r, 0));

// window.matchMedia for the phone breakpoint: `phone` is read at each
// call; change(next) moves the width across it and tells the listeners.
function stubWidth(phone) {
  const listeners = [];
  const state = { phone };
  window.matchMedia = (q) => {
    expect(q).toBe('(max-width: 767.98px)');
    return { get matches() { return state.phone; }, addEventListener: (ev, fn) => { expect(ev).toBe('change'); listeners.push(fn); } };
  };
  state.change = (next) => { state.phone = next; listeners.forEach((fn) => fn({ matches: next })); };
  return state;
}

afterEach(() => {
  delete window.matchMedia;
  delete window.PaddelbuchFilterPanel;
  window.sessionStorage.clear();
  window.localStorage.clear();
});

describe('shown once per tab session, sessionStorage only', () => {
  test('first view: the card shows, the chip waits; one sessionStorage key is written, nothing else', () => {
    const W = load();
    const { map, el } = setup();
    document.body.focus();
    const before = document.activeElement;
    W.start(map, document);
    expect(el.slot.hidden).toBe(false);
    expect(el.card.getAttribute('data-mode')).toBe('intro');
    expect(el.chip.hidden).toBe(true);
    expect(document.activeElement).toBe(before);
    expect(Object.keys(window.sessionStorage)).toEqual([W.STORAGE_KEY]);
    expect(window.sessionStorage.getItem(W.STORAGE_KEY)).toBe('1');
    expect(W.STORAGE_KEY).toMatch(/^pbwelcome:v1:/);
    expect(window.localStorage.length).toBe(0);
    expect(document.cookie).toBe('');
  });

  test('a later view in the same tab: no card, the chip', () => {
    const W = load();
    window.sessionStorage.setItem(W.STORAGE_KEY, '1');
    const { map, el } = setup();
    W.start(map, document);
    expect(el.slot.hidden).toBe(true);
    expect(el.chip.hidden).toBe(false);
  });

  test('the card waits for the map loading notice to go', async () => {
    const W = load();
    const { map, container, el } = setup({ loading: true });
    W.start(map, document);
    expect(el.slot.hidden).toBe(true);
    expect(el.chip.hidden).toBe(true);
    expect(window.sessionStorage.length).toBe(0);
    container.querySelector('[data-map-loading]').hidden = true;
    await flush();
    expect(el.slot.hidden).toBe(false);
  });

  test('blocked storage: the card still shows and closes', () => {
    const W = load();
    const throwing = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); } };
    const { map, el } = setup();
    const c = W.start(map, document, { storage: throwing });
    expect(el.slot.hidden).toBe(false);
    el.close.click();
    expect(c.isOpen()).toBe(false);
    expect(el.chip.hidden).toBe(false);
  });

  test('markup without JavaScript: the card and the chip are hidden', () => {
    setup();
    const { slot, chip } = elements();
    expect(slot.hidden).toBe(true);
    expect(chip.hidden).toBe(true);
  });
});

describe('placement', () => {
  test('the card follows the search box (before the keyboard hint moves after it), the chip is bottom-left', () => {
    const W = load();
    const { map, corners, el } = setup();
    W.start(map, document);
    expect(el.slot.parentNode).toBe(corners.topleft);
    expect(el.slot.previousElementSibling.className).toContain('search-control');
    expect(el.chip.parentNode).toBe(corners.bottomleft);
  });

  test('without a search box: after the filter button, and no search button', () => {
    const W = load();
    const { map, el } = setup({ search: false });
    W.start(map, document);
    expect(el.slot.previousElementSibling.className).toContain('filter-panel');
    expect(document.querySelector('.home-welcome-search')).toBeNull();
  });

  test('a build with search whose search box did not start: the search button is removed', () => {
    const W = load();
    const { map } = setup({ search: true });
    document.querySelector('.search-control').remove();
    W.start(map, document);
    expect(document.querySelector('.home-welcome-search')).toBeNull();
  });
});

describe('closing and focus', () => {
  test.each([
    ['the X', 'map', (el) => el.close.click()],
    ['Zur Karte', 'map', (el) => el.explore.click()],
    ['Escape inside the card', 'map', (el) => { el.explore.focus(); esc(el.explore); }],
    ['Einstiegsort suchen', 'search box', (el) => el.search.click()]
  ])('%s closes the card, shows the chip and moves focus to the %s', (_name, target, act) => {
    const W = load();
    const { map, container, el } = setup();
    const c = W.start(map, document);
    act(el);
    expect(c.isOpen()).toBe(false);
    expect(el.slot.hidden).toBe(true);
    expect(el.chip.hidden).toBe(false);
    expect(document.activeElement).toBe(target === 'map' ? container : el.input);
    expect(window.sessionStorage.getItem(W.STORAGE_KEY)).toBe('1');
  });

  test('Escape with nothing focused closes the card and leaves focus alone', () => {
    const W = load();
    const { map, el } = setup();
    const c = W.start(map, document);
    document.body.focus();
    esc(document.body);
    expect(c.isOpen()).toBe(false);
    expect(document.activeElement).toBe(document.body);
  });

  test('Escape elsewhere (the search box) does not close the card', () => {
    const W = load();
    const { map, el } = setup();
    const c = W.start(map, document);
    el.input.focus();
    esc(el.input);
    expect(c.isOpen()).toBe(true);
  });
});

describe('the legend chip', () => {
  test('brings the whole card back with focus on its X; the X and Escape close it and return focus to the chip', () => {
    const W = load();
    window.sessionStorage.setItem(W.STORAGE_KEY, '1');
    const { map, corners, el } = setup();
    const c = W.start(map, document);
    const sheets = [];
    document.addEventListener('pbmapsheet', (e) => sheets.push(e.detail.expanded));
    el.chip.click();
    expect(c.isOpen()).toBe(true);
    expect(c.getMode()).toBe('intro');
    expect(el.card.getAttribute('data-mode')).toBe('intro');
    expect(el.slot.hidden).toBe(false);
    expect(el.chip.hidden).toBe(true);
    expect(el.card.getAttribute('aria-labelledby')).toBe('home-welcome-title');
    expect(el.close.getAttribute('aria-label')).toBe('Einf\u00fchrung schliessen');
    expect(corners.topleft.classList.contains('home-welcome-legend-open')).toBe(false);
    expect(document.activeElement).toBe(el.close);
    // Reopening keeps the seen flag (and writes nothing else).
    expect(window.sessionStorage.getItem(W.STORAGE_KEY)).toBe('1');
    expect(Object.keys(window.sessionStorage)).toEqual([W.STORAGE_KEY]);
    esc(el.close);
    expect(c.isOpen()).toBe(false);
    expect(el.chip.hidden).toBe(false);
    expect(document.activeElement).toBe(el.chip);
    el.chip.click();
    expect(document.activeElement).toBe(el.close);
    el.close.click();
    expect(document.activeElement).toBe(el.chip);
    expect(window.sessionStorage.getItem(W.STORAGE_KEY)).toBe('1');
    // Not the phone sheet: no pbmapsheet.
    expect(sheets).toEqual([]);
  });

  test('from the reopened card, "Zur Karte" still goes to the map and "Einstiegsort suchen" to the search box', () => {
    const W = load();
    window.sessionStorage.setItem(W.STORAGE_KEY, '1');
    const { map, container, el } = setup();
    W.start(map, document);
    el.chip.click();
    el.explore.click();
    expect(document.activeElement).toBe(container);
    el.chip.click();
    el.search.click();
    expect(document.activeElement).toBe(el.input);
  });

  test('a focused element inside the reopened card when it closes on its own (a popup): focus to the chip', () => {
    const W = load();
    window.sessionStorage.setItem(W.STORAGE_KEY, '1');
    const { map, el } = setup();
    const c = W.start(map, document);
    el.chip.click();
    map.fire('popupopen');
    expect(c.isOpen()).toBe(false);
    expect(document.activeElement).toBe(el.chip);
  });

  test('phones: the chip opens the legend sheet directly; closing it returns focus to the chip', () => {
    const W = load();
    window.sessionStorage.setItem(W.STORAGE_KEY, '1');
    stubWidth(true);
    const { map, corners, el } = setup();
    const c = W.start(map, document);
    const sheets = [];
    document.addEventListener('pbmapsheet', (e) => sheets.push(e.detail.expanded));
    expect(el.chip.getAttribute('aria-label')).toBe('Legende anzeigen');
    el.chip.click();
    expect(c.isOpen()).toBe(true);
    expect(el.chip.hidden).toBe(true);
    expect(c.getMode()).toBe('legend');
    expect(el.card.getAttribute('aria-labelledby')).toBe('home-welcome-legend-title');
    expect(document.getElementById('home-welcome-legend-title').textContent).toBe('Legende');
    expect(el.close.getAttribute('aria-label')).toBe('Legende schliessen');
    expect(corners.topleft.classList.contains('home-welcome-legend-open')).toBe(true);
    expect(document.activeElement).toBe(el.close);
    esc(el.close);
    expect(c.isOpen()).toBe(false);
    expect(document.activeElement).toBe(el.chip);
    expect(corners.topleft.classList.contains('home-welcome-legend-open')).toBe(false);
    expect(sheets).toEqual([true, false]);
    el.chip.click();
    expect(c.getMode()).toBe('legend');
    el.close.click();
    expect(document.activeElement).toBe(el.chip);
    expect(window.sessionStorage.getItem(W.STORAGE_KEY)).toBe('1');
  });

  test('from 768 px the chip keeps opening the whole card, named for the introduction and the legend', () => {
    const W = load();
    window.sessionStorage.setItem(W.STORAGE_KEY, '1');
    stubWidth(false);
    const { map, el } = setup();
    const c = W.start(map, document);
    expect(el.chip.getAttribute('aria-label')).toBe('Einf\u00fchrung und Legende anzeigen');
    el.chip.click();
    expect(c.getMode()).toBe('intro');
    expect(document.activeElement).toBe(el.close);
  });

  test('a resize across the breakpoint: the chip name follows it, and the width at the click decides what opens', () => {
    const W = load();
    window.sessionStorage.setItem(W.STORAGE_KEY, '1');
    const width = stubWidth(false);
    const { map, el } = setup({ locale: 'en' });
    const c = W.start(map, document);
    expect(el.chip.getAttribute('aria-label')).toBe('Show introduction and legend');
    width.change(true);
    expect(el.chip.getAttribute('aria-label')).toBe('Show legend');
    el.chip.click();
    expect(c.getMode()).toBe('legend');
    esc(el.close);
    expect(document.activeElement).toBe(el.chip);
    width.change(false);
    expect(el.chip.getAttribute('aria-label')).toBe('Show introduction and legend');
    el.chip.click();
    expect(c.getMode()).toBe('intro');
    esc(el.close);
    expect(document.activeElement).toBe(el.chip);
    // matches is read at the click, not only on a change event.
    width.phone = true;
    el.chip.click();
    expect(c.getMode()).toBe('legend');
  });

  test.each([['de', 'Legende', 'Einf\u00fchrung und Legende anzeigen', 'Legende anzeigen'],
    ['en', 'Legend', 'Show introduction and legend', 'Show legend']])(
    '%s: the chip shows "%s"; its accessible names (wide, phone) say what it opens and contain that word',
    (loc, text, wide, phone) => {
      document.body.innerHTML = render(loc);
      const chip = document.querySelector('.home-welcome-chip');
      expect(chip.textContent.trim()).toBe(text);
      expect(chip.getAttribute('aria-label')).toBe(wide);
      expect(chip.getAttribute('data-label-wide')).toBe(wide);
      expect(chip.getAttribute('data-label-phone')).toBe(phone);
      [wide, phone].forEach((name) => expect(name.toLowerCase()).toContain(text.toLowerCase()));
    });

  test('phones: "Legende anzeigen" turns the intro into the legend', () => {
    const W = load();
    const { map, el } = setup();
    const c = W.start(map, document);
    expect(el.card.getAttribute('aria-labelledby')).toBe('home-welcome-title');
    expect(el.close.getAttribute('aria-label')).toBe('Einf\u00fchrung schliessen');
    el.showLegend.click();
    expect(c.getMode()).toBe('legend');
    expect(document.activeElement).toBe(el.close);
    el.close.click();
    expect(document.activeElement).toBe(el.chip);
  });

  test('the legend sheet\'s scroll area is a tab stop named by the sheet title; not in the intro', () => {
    const W = load();
    const { map, el } = setup();
    const c = W.start(map, document);
    const area = el.card.querySelector('.home-welcome-legend');
    const stop = () => [area.getAttribute('tabindex'), area.getAttribute('role'), area.getAttribute('aria-labelledby')];
    expect(stop()).toEqual([null, null, null]);
    el.showLegend.click();
    expect(stop()).toEqual(['0', 'group', 'home-welcome-legend-title']);
    // Focus handling unchanged: the X first, then the scroll area.
    expect(document.activeElement).toBe(el.close);
    area.focus();
    esc(area);
    expect(c.isOpen()).toBe(false);
    expect(document.activeElement).toBe(el.chip);
    el.chip.click();
    expect(c.getMode()).toBe('intro');
    expect(stop()).toEqual([null, null, null]);
  });
});

describe('other map panels', () => {
  test('opening the filter panel closes the card; the chip hides while the panel is open', () => {
    const W = load();
    const { map, el } = setup();
    const c = W.start(map, document);
    document.dispatchEvent(new CustomEvent('pbfilterpanel', { detail: { expanded: true } }));
    expect(c.isOpen()).toBe(false);
    expect(el.chip.hidden).toBe(true);
    document.dispatchEvent(new CustomEvent('pbfilterpanel', { detail: { expanded: false } }));
    expect(el.chip.hidden).toBe(false);
  });

  test('a filter panel already open when the map has loaded: no card, the chip once it closes', () => {
    const W = load();
    window.PaddelbuchFilterPanel = { isExpanded: () => true };
    const { map, el } = setup();
    W.start(map, document);
    expect(el.slot.hidden).toBe(true);
    expect(el.chip.hidden).toBe(true);
    document.dispatchEvent(new CustomEvent('pbfilterpanel', { detail: { expanded: false } }));
    expect(el.chip.hidden).toBe(false);
  });

  test('a popup opening closes the card and the legend', () => {
    const W = load();
    const { map, el } = setup();
    const c = W.start(map, document);
    map.fire('popupopen');
    expect(c.isOpen()).toBe(false);
    el.chip.click();
    map.fire('popupopen');
    expect(c.isOpen()).toBe(false);
  });

  test('typing a search closes the card', () => {
    const W = load();
    const { map, el } = setup();
    const c = W.start(map, document);
    el.input.value = 'a';
    el.input.dispatchEvent(new Event('input', { bubbles: true }));
    expect(c.isOpen()).toBe(false);
  });
});

describe('template', () => {
  const keys = [...new Set([...INCLUDE.matchAll(/\{% t ([\w.]+) %\}/g)].map((m) => m[1]))];

  test.each(['de', 'en'])('%s: every string of the card and the chip exists and is not empty', (loc) => {
    expect(keys.length).toBeGreaterThan(15);
    keys.forEach((k) => {
      expect(typeof t(loc, k)).toBe('string');
      expect(t(loc, k).trim()).not.toBe('');
    });
  });

  test('the agreed wording (owner-wording.json pins every welcome.* key)', () => {
    const pinned = require('../fixtures/owner-wording.json');
    keys.filter((k) => k.startsWith('welcome.')).forEach((k) => expect(pinned[k]).toBeDefined());
    expect(t('de', 'welcome.header')).toBe('Willkommen bei Paddel Buch');
    expect(t('en', 'welcome.title')).toBe('Places to go paddling in Switzerland');
  });

  test('a section labelled by its title, after the search box in the tab order; no alert role, no inline script or style', () => {
    expect(INCLUDE).toMatch(/<section id="home-welcome"[^>]*aria-labelledby="home-welcome-title"/);
    expect(INCLUDE).not.toMatch(/role="alert"|aria-live/);
    expect(INCLUDE).not.toMatch(/<script|\sstyle=|\son\w+=/);
    const init = read('_includes/map-init.html');
    expect(init.indexOf('home-welcome.js')).toBeGreaterThan(init.indexOf('map-data-init.js'));
    expect(init).toContain('{% include home-welcome.html %}');
  });

  test('the header has no logo or icon', () => {
    document.body.innerHTML = render('de');
    expect(document.querySelector('.home-welcome-head img, .home-welcome-head svg:not(.home-welcome-close svg)')).toBeNull();
  });

  describe('the legend icons are the ones the map draws', () => {
    // marker-styles.js with just enough Leaflet to build its icons.
    let styles;
    beforeAll(() => {
      window.L = { icon: (o) => ({ options: o }) };
      jest.resetModules();
      require(path.join(ROOT, 'assets/js/marker-styles.js'));
      styles = window.PaddelbuchMarkerStyles;
    });
    afterAll(() => { delete window.L; });

    const i18nKeyOf = Object.fromEntries([...read('_plugins/precompute_generator.rb')
      .match(/SPOT_TYPE_I18N_KEYS = \{([\s\S]*?)\}/)[1].matchAll(/'([\w-]+)' => '(\w+)'/g)].map((m) => [m[1], m[2]]));

    test('every spot type: the marker image and the same name as the filter panel', () => {
      document.body.innerHTML = render('de');
      const rows = [...document.querySelectorAll('.home-welcome-list-types li')];
      expect(rows.map((li) => li.getAttribute('data-spot-type')).sort()).toEqual(Object.keys(i18nKeyOf).sort());
      rows.forEach((li) => {
        const slug = li.getAttribute('data-spot-type');
        const url = styles.getSpotIcon(slug, false).options.iconUrl;
        expect(li.querySelector('img').getAttribute('src')).toBe(url);
        expect(li.textContent.trim()).toBe(t('de', 'spot_types.' + i18nKeyOf[slug]));
      });
    });

    test('the waterway event notice: its marker image', () => {
      document.body.innerHTML = render('en');
      const li = document.querySelector('.home-welcome-list-other li');
      expect(li.querySelector('img').getAttribute('src')).toBe(styles.getEventNoticeIcon().options.iconUrl);
      expect(li.textContent.trim()).toBe('Waterway Event Notice');
    });

    test('the tips: every tip with a map glyph, its glyph and its colour, names from the data', () => {
      const known = /hw_known_tips = "([^"]+)"/.exec(INCLUDE)[1].split(',');
      expect(known.sort()).toEqual(Object.keys(styles.TIP_MODIFIER_CONFIG).sort());
      document.body.innerHTML = render('de', { tips: [['swiss-canoe-tip', 'Tip A'], ['swiss-canoe-eco-tip', 'Tip B']] });
      const rows = [...document.querySelectorAll('.home-welcome-list-tips li')];
      expect(rows.map((li) => li.textContent.trim())).toEqual(['Tip B', 'Tip A']);
      rows.forEach((li) => {
        const slug = li.getAttribute('data-legend-tip');
        expect(li.querySelector('img').getAttribute('src')).toBe(styles.TIP_MODIFIER_CONFIG[slug].glyphUrl);
      });
      // Bead border colours: the tips' palette tokens (marker-styles colorKey).
      const scss = read('_sass/components/_home-welcome.scss');
      expect(scss).toContain('.home-welcome-bead-swiss-canoe-tip { border-color: $swisscanoe-blue; }');
      expect(scss).toContain('.home-welcome-bead-swiss-canoe-eco-tip { border-color: $green-1; }');
      expect(styles.TIP_MODIFIER_CONFIG['swiss-canoe-tip'].colorKey).toBe('swisscanoeBlue');
      expect(styles.TIP_MODIFIER_CONFIG['swiss-canoe-eco-tip'].colorKey).toBe('green1');
    });

    test('the tips keep the agreed order (Swiss Canoe \u00d6ko Tip first) whatever order the CMS returns', () => {
      const order = () => [...document.querySelectorAll('.home-welcome-list-tips li')].map((li) => li.getAttribute('data-legend-tip'));
      document.body.innerHTML = render('de', { tips: [['swiss-canoe-tip', 'Tip'], ['swiss-canoe-eco-tip', 'Eco']] });
      expect(order()).toEqual(['swiss-canoe-eco-tip', 'swiss-canoe-tip']);
      document.body.innerHTML = render('de', { tips: [['swiss-canoe-eco-tip', 'Eco'], ['swiss-canoe-tip', 'Tip']] });
      expect(order()).toEqual(['swiss-canoe-eco-tip', 'swiss-canoe-tip']);
      document.body.innerHTML = render('de', { tips: [['swiss-canoe-tip', 'Tip']] });
      expect(order()).toEqual(['swiss-canoe-tip']);
    });

    test('the waterway event notice is not in the tips group: its own list after it', () => {
      document.body.innerHTML = render('de');
      const notice = document.querySelector('[data-legend-icon="waterwayevent"]');
      expect(notice.closest('.home-welcome-list-tips')).toBeNull();
      expect(notice.parentElement.classList.contains('home-welcome-list-other')).toBe(true);
      const tips = document.querySelector('.home-welcome-list-tips');
      expect([...tips.children].every((li) => li.hasAttribute('data-legend-tip'))).toBe(true);
      expect(tips.nextElementSibling).toBe(notice.parentElement);
    });

    test('every marker image the legend points at exists', () => {
      document.body.innerHTML = render('de');
      [...document.querySelectorAll('.home-welcome img, .home-welcome-chip img')].forEach((img) => {
        expect(fs.existsSync(path.join(ROOT, img.getAttribute('src')))).toBe(true);
      });
    });
  });
});
