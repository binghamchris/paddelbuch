/**
 * @jest-environment jsdom
 */

/**
 * Unit tests for assets/js/skip-links.js and _includes/skip-links.html
 * (UX finding C01: there was no skip link).
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');

beforeAll(() => {
  require(path.join(ROOT, 'assets/js/skip-links.js'));
});

test('clicking a skip link focuses the search input and leaves the URL alone', () => {
  document.body.innerHTML = '<a class="skip-link visually-hidden-focusable" href="#spot-search-input">Zur Suche springen</a>' +
    '<div class="leaflet-container"><input id="spot-search-input"></div>';
  const ev = new MouseEvent('click', { bubbles: true, cancelable: true });
  document.querySelector('a.skip-link').dispatchEvent(ev);
  expect(document.activeElement.id).toBe('spot-search-input');
  expect(ev.defaultPrevented).toBe(true);
});

test('a non-focusable pane gets tabindex=-1 and focus', () => {
  document.body.innerHTML = '<a class="skip-link" href="#detail-pane">Zu den Details springen</a><div id="detail-pane"></div>';
  document.querySelector('a.skip-link').click();
  const pane = document.getElementById('detail-pane');
  expect(pane.getAttribute('tabindex')).toBe('-1');
  expect(document.activeElement).toBe(pane);
});

test('a missing target falls back to the plain anchor', () => {
  document.body.innerHTML = '<a class="skip-link" href="#nowhere">x</a>';
  const ev = new MouseEvent('click', { bubbles: true, cancelable: true });
  document.querySelector('a.skip-link').dispatchEvent(ev);
  expect(ev.defaultPrevented).toBe(false);
});

test('the include renders a search link on home and a details link on detail pages only', () => {
  const src = fs.readFileSync(path.join(ROOT, '_includes/skip-links.html'), 'utf-8');
  expect(src).toMatch(/page\.pageName == 'home' and site\.search_enabled/);
  expect(src).toMatch(/'spot-search-input'/);
  expect(src).toMatch(/contains '-details'/);
  expect(src).toMatch(/'detail-pane'/);
  expect(src).toMatch(/class="skip-link visually-hidden-focusable"/);
  const layout = fs.readFileSync(path.join(ROOT, '_layouts/default.html'), 'utf-8');
  const body = layout.indexOf('<body');
  expect(layout.indexOf('{% include skip-links.html %}')).toBeGreaterThan(body);
  expect(layout.indexOf('{% include skip-links.html %}')).toBeLessThan(layout.indexOf('{% include header.html %}'));
  ['spot', 'waterway', 'obstacle', 'notice'].forEach((name) => {
    const l = fs.readFileSync(path.join(ROOT, '_layouts', name + '.html'), 'utf-8');
    expect(l).toContain('id="detail-pane"');
    expect(l).toContain('role="region"');
    expect(l).not.toContain('role="img"');
  });
});
