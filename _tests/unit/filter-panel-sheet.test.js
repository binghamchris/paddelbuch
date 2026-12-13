/**
 * @jest-environment jsdom
 *
 * Filter panel: fit to the map (C09) and phone bottom sheet (C10).
 *
 * - The toggle has a localised name and controls the content by id.
 * - The sheet header carries a localised close button that closes the panel
 *   and returns focus to the toggle.
 * - Every open and close goes through setExpanded, which keeps the class,
 *   aria-expanded, the corner classes and the 'pbfilterpanel' event (read by
 *   the search results pane) in step.
 * - The compiled CSS caps the panel at the map's height (not the window's)
 *   and turns it into a bottom sheet only below 768px.
 */

const fs = require('fs');
const path = require('path');
const sass = require('sass');

const ROOT = path.join(__dirname, '..', '..');
const SOURCE = fs.readFileSync(path.join(ROOT, 'assets/js/filter-panel.js'), 'utf-8');

function setup(strings) {
  document.body.innerHTML = '<div class="map"><div class="leaflet-top leaflet-left" id="corner"></div></div>';
  const corner = document.getElementById('corner');
  window.L = {
    Control: {
      extend(proto) {
        function Control() { this._onAdd = proto.onAdd.bind(this); }
        Control.prototype.addTo = function() { this._el = this._onAdd(); corner.appendChild(this._el); return this; };
        Control.prototype.getContainer = function() { return this._el; };
        return Control;
      }
    },
    DomUtil: {
      create(tag, cls, parent) { const el = document.createElement(tag); if (cls) el.className = cls; if (parent) parent.appendChild(el); return el; },
      hasClass: (el, c) => el.classList.contains(c),
      addClass: (el, c) => el.classList.add(c),
      removeClass: (el, c) => el.classList.remove(c)
    },
    DomEvent: { disableClickPropagation() {}, disableScrollPropagation() {} }
  };
  window.PaddelbuchMapA11y = strings ? { getStrings: () => strings } : undefined;
  new Function(SOURCE)();
  const handlers = {};
  const map = { on: (ev, fn) => { handlers[ev] = fn; }, getSize: () => ({ y: 600 }), panBy() {} };
  window.PaddelbuchFilterPanel.init(map, [{ key: 'spotType', label: 'Typ', options: [{ slug: 'a', label: 'A' }] }], []);
  return { corner, handlers };
}

afterEach(() => {
  delete window.L;
  delete window.PaddelbuchMapA11y;
  delete window.PaddelbuchFilterPanel;
});

describe('filter panel sheet controls', () => {
  test('localised toggle name, aria-controls, close button in the sheet header', () => {
    setup({ filterTitle: 'Filters', filterClose: 'Close filters' });
    const toggle = document.querySelector('.filter-panel-toggle');
    expect(toggle.getAttribute('aria-label')).toBe('Filters');
    expect(toggle.getAttribute('aria-controls')).toBe('filter-panel-content');
    const content = document.getElementById('filter-panel-content');
    expect(content.classList.contains('filter-panel-content')).toBe(true);
    const header = content.firstElementChild;
    expect(header.className).toBe('filter-panel-sheet-header');
    expect(header.querySelector('.filter-panel-sheet-title').textContent).toBe('Filters');
    const close = header.querySelector('button.filter-panel-close');
    expect(close.getAttribute('aria-label')).toBe('Close filters');
    expect(close.getAttribute('type')).toBe('button');
  });

  test('German fallbacks without map-a11y.js', () => {
    setup(null);
    expect(document.querySelector('.filter-panel-toggle').getAttribute('aria-label')).toBe('Filter');
    expect(document.querySelector('.filter-panel-close').getAttribute('aria-label')).toBe('Filter schlie\u00dfen');
  });

  test('open, close button, events and corner classes stay in step', () => {
    const { corner } = setup({ filterTitle: 'Filter', filterClose: 'Filter schliessen' });
    const events = [];
    const listener = (e) => events.push(e.detail.expanded);
    document.addEventListener('pbfilterpanel', listener);
    const panel = document.querySelector('.filter-panel');
    const toggle = document.querySelector('.filter-panel-toggle');
    expect(corner.classList.contains('has-filter-panel')).toBe(true);

    toggle.click();
    expect(panel.classList.contains('expanded')).toBe(true);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(corner.classList.contains('filter-panel-open')).toBe(true);
    expect(window.PaddelbuchFilterPanel.isExpanded()).toBe(true);

    document.querySelector('.filter-panel-close').click();
    expect(panel.classList.contains('expanded')).toBe(false);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(corner.classList.contains('filter-panel-open')).toBe(false);
    expect(document.activeElement).toBe(toggle);

    // No event for a call that changes nothing.
    window.PaddelbuchFilterPanel.setExpanded(false);
    expect(events).toEqual([true, false]);
    document.removeEventListener('pbfilterpanel', listener);
  });

  test('a popup opening closes the panel through the same path', () => {
    const { handlers } = setup({ filterTitle: 'Filter', filterClose: 'x' });
    window.PaddelbuchFilterPanel.setExpanded(true);
    handlers.popupopen({});
    expect(window.PaddelbuchFilterPanel.isExpanded()).toBe(false);
    expect(document.querySelector('.filter-panel-toggle').getAttribute('aria-expanded')).toBe('false');
  });
});

describe('filter panel CSS', () => {
  const css = sass.compile(path.join(ROOT, '_sass/components/_filter-panel.scss'), { style: 'expanded' }).css;

  test('the panel is capped by its corner, which spans the map, not by the window', () => {
    expect(css).toMatch(/\.leaflet-top\.leaflet-left\.has-filter-panel \{\s*bottom: 0;/);
    expect(css).toMatch(/\.filter-panel \{[^}]*max-height: calc\(100% - 20px\)/);
    expect(css).not.toMatch(/100vh/);
    expect(css).toMatch(/\.filter-panel-content \{[^}]*overflow-y: auto;[^}]*min-height: 0;/);
  });

  test('bottom sheet only below 768px, at most 55% of the window, with the shared focus ring on the X', () => {
    const media = /@media \(max-width: 767\.98px\) \{([\s\S]*?)\n\}/.exec(css);
    expect(media).not.toBeNull();
    expect(media[1]).toMatch(/position: fixed;/);
    expect(media[1]).toMatch(/max-height: 55dvh;/);
    expect(media[1]).toMatch(/\.filter-panel-sheet-header \{[^}]*display: flex;/);
    // Outside the media query the header is not shown.
    const outside = css.replace(media[0], '');
    expect(outside).toMatch(/\.filter-panel-sheet-header \{\s*display: none;/);
    expect(outside).not.toMatch(/position: fixed/);
    expect(css).toMatch(/\.filter-panel-close:focus-visible \{[^}]*outline: 2px solid #1b1e43;[^}]*outline-offset: -2px;/);
  });
});
