/**
 * @jest-environment jsdom
 */

/**
 * Unit tests for assets/js/map-a11y.js (popup focus and Escape-to-close) and
 * the filter panel's Escape handling, run against the real Leaflet build.
 *
 * Finding C03 of the UX review: Escape did not close the marker popup or the
 * filter panel, and focus did not move into an opened popup.
 */

const path = require('path');

const ROOT = path.join(__dirname, '..', '..');

function freshMap() {
  document.body.innerHTML = '<button id="before">before</button><div id="map"></div>';
  jest.resetModules();
  window.L = require('leaflet');
  const a11y = require(path.join(ROOT, 'assets/js/map-a11y.js'));
  const map = window.L.map('map').setView([46.8, 8.2], 10);
  a11y.attachKeyboard(map);
  return { L: window.L, map, a11y };
}

function popupHtml(name) {
  return '<div><span class="popup-title"><h2 class="h1">' + name + '</h2></span>' +
    '<a class="popup-btn popup-btn-right" href="/einstiegsorte/x/">Weitere Details</a></div>';
}

function pressEscape(target) {
  const ev = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
  target.dispatchEvent(ev);
  return ev;
}

describe('map-a11y: popup focus', () => {
  test('opening a popup moves focus to its primary action, not the heading', () => {
    const { L, map } = freshMap();
    const marker = L.marker([46.8, 8.2], { keyboard: false }).addTo(map);
    marker.bindPopup(popupHtml('Spot A'));
    marker.openPopup();
    const details = document.querySelector('.leaflet-popup a.popup-btn-right');
    expect(document.activeElement).toBe(details);
    expect(document.querySelector('.leaflet-popup .popup-title .h1').hasAttribute('tabindex')).toBe(false);
  });

  test('a spot popup: Weitere Details first (initial focus), then Navigieren zu', () => {
    const { L, map } = freshMap();
    require(path.join(ROOT, 'assets/js/html-utils.js'));
    const sp = require(path.join(ROOT, 'assets/js/spot-popup.js'));
    const html = sp.generateSpotPopupContent({ name: 'Speck', slug: 'speck', spotType_slug: 'einstieg-ausstieg',
      location: { lat: 46.8, lon: 8.2 } }, 'de');
    const marker = L.marker([46.8, 8.2], { keyboard: false }).addTo(map);
    marker.bindPopup(html);
    marker.openPopup();
    const links = Array.prototype.map.call(document.querySelectorAll('.leaflet-popup-content a.popup-btn'),
      a => a.getAttribute('data-tinylytics-event'));
    expect(links).toEqual(['popup.details', 'popup.navigate']);
    expect(document.activeElement.getAttribute('data-tinylytics-event')).toBe('popup.details');
    expect(document.activeElement.getAttribute('data-tinylytics-event-value')).toBe('speck');
  });

  test('a popup opened by mouse or touch leaves focus where it was', () => {
    const { L, map } = freshMap();
    const before = document.getElementById('before');
    before.focus();
    const marker = L.marker([46.8, 8.2], { keyboard: false }).addTo(map);
    marker.bindPopup(popupHtml('Spot M'));
    document.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    marker.openPopup();
    expect(document.activeElement).toBe(before);
    // The next keyboard-opened popup takes focus again.
    map.closePopup();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    marker.openPopup();
    expect(document.activeElement).toBe(document.querySelector('.leaflet-popup a.popup-btn-right'));
  });

  test('a popup with no action link focuses the close button, never the heading', () => {
    const { L, map } = freshMap();
    const marker = L.marker([46.8, 8.2]).addTo(map);
    marker.bindPopup('<span class="popup-title"><h2 class="h1">Schutzgebiet</h2></span><p>Text</p>');
    marker.openPopup();
    expect(document.activeElement.classList.contains('leaflet-popup-close-button')).toBe(true);
  });

  test('a popup with no action and no close button focuses the content element', () => {
    const { L, map } = freshMap();
    const marker = L.marker([46.8, 8.2]).addTo(map);
    marker.bindPopup('<p>Only text</p>', { closeButton: false });
    marker.openPopup();
    const content = document.querySelector('.leaflet-popup-content');
    expect(document.activeElement).toBe(content);
    expect(content.getAttribute('tabindex')).toBe('-1');
  });
});

describe('map-a11y: Escape closes the popup and returns focus', () => {
  test('Escape inside the popup closes it and focuses the opener', () => {
    const { L, map } = freshMap();
    const opener = document.createElement('button');
    opener.textContent = 'open';
    map.getContainer().appendChild(opener);
    const marker = L.marker([46.8, 8.2], { keyboard: false }).addTo(map);
    marker.bindPopup(popupHtml('Spot B'));

    opener.focus();
    marker.openPopup();
    expect(document.activeElement).not.toBe(opener);

    const ev = pressEscape(document.activeElement);
    expect(map.hasLayer(marker.getPopup())).toBe(false);
    expect(document.activeElement).toBe(opener);
    expect(ev.defaultPrevented).toBe(true);
  });

  test('a re-rendered opener is found again by its data-pb-focus-key', () => {
    const { L, map } = freshMap();
    const opener = document.createElement('button');
    opener.setAttribute('data-pb-focus-key', 'spot-c');
    map.getContainer().appendChild(opener);
    const marker = L.marker([46.8, 8.2]).addTo(map);
    marker.bindPopup(popupHtml('Spot C'));

    opener.focus();
    marker.openPopup();
    // The list rebuilds itself while the popup is open
    opener.remove();
    const replacement = document.createElement('button');
    replacement.setAttribute('data-pb-focus-key', 'spot-c');
    map.getContainer().appendChild(replacement);

    pressEscape(document.activeElement);
    expect(document.activeElement).toBe(replacement);
  });

  test('without a focused opener, focus returns to the map container', () => {
    const { L, map } = freshMap();
    const marker = L.marker([46.8, 8.2]).addTo(map);
    marker.bindPopup(popupHtml('Spot D'));
    marker.openPopup();
    pressEscape(document.activeElement);
    expect(document.activeElement).toBe(map.getContainer());
  });

  test('closing with the close button also returns focus to the opener', () => {
    const { L, map } = freshMap();
    const opener = document.createElement('button');
    map.getContainer().appendChild(opener);
    const marker = L.marker([46.8, 8.2]).addTo(map);
    marker.bindPopup(popupHtml('Spot E'));
    opener.focus();
    marker.openPopup();
    document.querySelector('.leaflet-popup-close-button').click();
    expect(map.hasLayer(marker.getPopup())).toBe(false);
    expect(document.activeElement).toBe(opener);
  });

  test('Escape outside any popup does nothing', () => {
    const { L, map } = freshMap();
    const marker = L.marker([46.8, 8.2]).addTo(map);
    marker.bindPopup(popupHtml('Spot F'));
    marker.openPopup();
    const ev = pressEscape(document.getElementById('before'));
    expect(map.hasLayer(marker.getPopup())).toBe(true);
    expect(ev.defaultPrevented).toBe(false);
  });

  test('attachKeyboard is idempotent', () => {
    const { L, map, a11y } = freshMap();
    a11y.attachKeyboard(map);
    const opener = document.createElement('button');
    map.getContainer().appendChild(opener);
    const marker = L.marker([46.8, 8.2]).addTo(map);
    marker.bindPopup(popupHtml('Spot G'));
    opener.focus();
    marker.openPopup();
    pressEscape(document.activeElement);
    expect(document.activeElement).toBe(opener);
  });
});

describe('filter panel: Escape collapses it and focuses the toggle', () => {
  function initPanel() {
    const { L, map } = freshMap();
    window.PaddelbuchFilterEngine = { setFilter: function() {}, applyFilters: function() {} };
    require(path.join(ROOT, 'assets/js/filter-panel.js'));
    window.PaddelbuchFilterPanel.init(map, [{ key: 'spotType', label: 'Typ', options: [{ slug: 'a', label: 'A' }] }], []);
    const container = document.querySelector('.filter-panel');
    const toggle = container.querySelector('.filter-panel-toggle');
    return { container, toggle };
  }

  test('Escape on a checkbox inside the open panel', () => {
    const { container, toggle } = initPanel();
    toggle.click();
    expect(container.classList.contains('expanded')).toBe(true);
    const checkbox = container.querySelector('input[type="checkbox"]');
    checkbox.focus();
    pressEscape(checkbox);
    expect(container.classList.contains('expanded')).toBe(false);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(toggle);
  });

  test('Escape on a closed panel is left alone', () => {
    const { container, toggle } = initPanel();
    toggle.focus();
    const ev = pressEscape(toggle);
    expect(container.classList.contains('expanded')).toBe(false);
    expect(ev.defaultPrevented).toBe(false);
  });
});

describe('map-a11y: keyboard focus on the map itself', () => {
  const key = (target, k) => target.dispatchEvent(new KeyboardEvent('keydown', { key: k || 'Tab', bubbles: true }));

  test('focus from the keyboard sets the class; blur clears it', () => {
    const { map, a11y } = freshMap();
    const c = map.getContainer();
    key(document);
    c.focus();
    expect(c.classList.contains(a11y.MAP_KEYBOARD_FOCUS)).toBe(true);
    c.blur();
    expect(c.classList.contains(a11y.MAP_KEYBOARD_FOCUS)).toBe(false);
  });

  test('focus from a mouse press (as Leaflet does on mousedown) does not', () => {
    const { map, a11y } = freshMap();
    const c = map.getContainer();
    c.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    c.focus();
    expect(document.activeElement).toBe(c);
    expect(c.classList.contains(a11y.MAP_KEYBOARD_FOCUS)).toBe(false);
  });

  test('a key press on the focused map turns it on; a later mouse press turns it off', () => {
    const { map, a11y } = freshMap();
    const c = map.getContainer();
    c.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    c.focus();
    key(c, 'ArrowUp');
    expect(c.classList.contains(a11y.MAP_KEYBOARD_FOCUS)).toBe(true);
    c.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(c.classList.contains(a11y.MAP_KEYBOARD_FOCUS)).toBe(false);
  });

  test('a key press inside a control does not light the map up', () => {
    const { map, a11y } = freshMap();
    const c = map.getContainer();
    const btn = document.createElement('button');
    map._controlContainer.appendChild(btn);
    btn.focus();
    key(btn, 'Enter');
    expect(c.classList.contains(a11y.MAP_KEYBOARD_FOCUS)).toBe(false);
  });
});

describe('map-a11y: keyboard hint', () => {
  test('one hint per map, in the top-left corner, described-by, not focusable, not live', () => {
    const { map, a11y } = freshMap();
    const c = map.getContainer();
    const hints = c.querySelectorAll('.map-keyboard-hint');
    expect(hints.length).toBe(1);
    const hint = hints[0];
    expect(hint.parentNode).toBe(map._controlCorners.topleft);
    expect(c.getAttribute('aria-describedby').split(' ')).toContain(hint.id);
    expect(hint.querySelector('[tabindex], a, button, input')).toBeNull();
    expect(hint.hasAttribute('tabindex')).toBe(false);
    expect(hint.getAttribute('aria-live')).toBeNull();
    expect(hint.getAttribute('role')).toBeNull();
    expect(hint.textContent).toBe('Pfeiltasten: verschieben, + / -: zoomen, Esc: Popup schlie\u00dfen, Tab: Steuerung und Eintr\u00e4ge');
    // A second attach adds nothing.
    a11y.attachKeyboard(map);
    a11y.addKeyboardHint(map);
    expect(c.querySelectorAll('.map-keyboard-hint').length).toBe(1);
  });

  test('keeps an existing aria-describedby', () => {
    document.body.innerHTML = '<p id="desc">d</p><div id="map" aria-describedby="desc"></div>';
    jest.resetModules();
    window.L = require('leaflet');
    const a11y = require(path.join(ROOT, 'assets/js/map-a11y.js'));
    const map = window.L.map('map').setView([46.8, 8.2], 10);
    a11y.attachKeyboard(map);
    expect(map.getContainer().getAttribute('aria-describedby')).toMatch(/^desc pb-map-keyboard-hint-\d+$/);
  });

  test('on keyboard focus it moves below controls added later (filter, search)', () => {
    const { L, map } = freshMap();
    const corner = map._controlCorners.topleft;
    const Ctl = L.Control.extend({ options: { position: 'topleft' }, onAdd: () => L.DomUtil.create('div', 'leaflet-control late') });
    new Ctl().addTo(map);
    expect(corner.lastChild.classList.contains('late')).toBe(true);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    map.getContainer().focus();
    expect(corner.lastChild.classList.contains('map-keyboard-hint')).toBe(true);
  });

  test('English text in English', () => {
    document.documentElement.lang = 'en';
    const { map } = freshMap();
    expect(map.getContainer().querySelector('.map-keyboard-hint').textContent)
      .toBe('Arrow keys: move, + / -: zoom, Esc: close popup, Tab: controls and items');
    document.documentElement.lang = 'de';
  });
});

describe('map-a11y: keyboard hint and map ring styles', () => {
  const fs = require('fs');
  const css = fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'application.baseline.css'), 'utf-8');
  test('the hint is hidden unless the map has keyboard focus', () => {
    expect(css).toMatch(/\.map-keyboard-hint\{display:none;/);
    expect(css).toContain('.pb-map-keyboard-focus .map-keyboard-hint{display:block}');
    expect(css).toMatch(/\.leaflet-container\.pb-map-keyboard-focus::after\{[^}]*box-shadow:inset 0 0 0 2px #1b1e43,inset 0 0 0 4px #fff/);
  });
});

