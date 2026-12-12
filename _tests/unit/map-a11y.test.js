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
  return '<div><span class="popup-title"><h2 class="h1" tabindex="-1">' + name + '</h2></span>' +
    '<a class="popup-btn popup-btn-right" href="/einstiegsorte/x/">Weitere Details</a></div>';
}

function pressEscape(target) {
  const ev = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
  target.dispatchEvent(ev);
  return ev;
}

describe('map-a11y: popup focus', () => {
  test('opening a popup moves focus to its title', () => {
    const { L, map } = freshMap();
    const marker = L.marker([46.8, 8.2], { keyboard: false }).addTo(map);
    marker.bindPopup(popupHtml('Spot A'));
    marker.openPopup();
    const title = document.querySelector('.leaflet-popup .popup-title .h1');
    expect(title).not.toBeNull();
    expect(document.activeElement).toBe(title);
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
    expect(document.activeElement).toBe(document.querySelector('.leaflet-popup .popup-title .h1'));
  });

  test('a popup without a titled heading focuses its first action, never the close button', () => {
    const { L, map } = freshMap();
    const marker = L.marker([46.8, 8.2]).addTo(map);
    marker.bindPopup('<p>Text</p><a href="/x/">Go</a>');
    marker.openPopup();
    expect(document.activeElement.textContent).toBe('Go');
  });

  test('a popup with no focusable content focuses the content element', () => {
    const { L, map } = freshMap();
    const marker = L.marker([46.8, 8.2]).addTo(map);
    marker.bindPopup('<p>Only text</p>');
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
