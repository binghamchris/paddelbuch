/**
 * @jest-environment jsdom
 *
 * Closing the search results pane clears the search, exactly like the search
 * box's clear button (semantic-search.js clearBox, search-results.js
 * closeToInput): the box is empty, the search filter is gone, the count and
 * any notice are hidden, the term is dropped from the tab's state, and focus
 * is on the empty input. No request and no search.query event. Selecting a
 * result does not clear. On phones the filter sheet only suspends the pane.
 */

const { setupSearchPage, SLUGS } = require('../helpers/search-page');

let page;

beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  if (page) page.cleanup();
  page = null;
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const CLEARED = {
  value: '',
  selection: null,
  status: '',
  noticeHidden: true,
  paneHidden: true,
  rows: 0,
  clearHidden: true
};

async function searched(opts) {
  page = setupSearchPage(opts);
  await page.type('parkplatz');
  expect(page.state()).toMatchObject({ value: 'parkplatz', selection: SLUGS, paneHidden: false, rows: 3 });
  return page;
}

const CLOSES = {
  'the X': (p) => p.el.querySelector('.search-results-close').click(),
  'Escape in the pane': (p) => {
    const link = p.el.querySelectorAll('.search-result-details')[1];
    link.focus();
    p.keydown(link, 'Escape');
  },
  'Escape in the input': (p) => {
    p.input.focus();
    p.keydown(p.input, 'Escape');
  }
};

describe.each(Object.keys(CLOSES))('closing with %s', (name) => {
  test('does what the clear button does and focuses the empty input', async () => {
    await searched();
    CLOSES[name](page);
    expect(page.state()).toEqual(CLEARED);
    expect(document.activeElement).toBe(page.input);
  });

  test('sends no request and no search.query, even for a search still inside the settle window', async () => {
    await searched();
    CLOSES[name](page);
    jest.advanceTimersByTime(page.search._ANALYTICS_SETTLE_MS + 1000);
    await page.flush();
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(page.dispatched).toEqual([]);
  });

  test('drops the term from the tab state, so a reload starts with an empty box', async () => {
    await searched();
    jest.advanceTimersByTime(300);
    expect(page.storedSearch()).toBe('parkplatz');
    CLOSES[name](page);
    jest.advanceTimersByTime(300);
    expect(page.storedSearch()).toBe('');
    // What a reload would restore.
    page.memory.consumeRestore(null, window.sessionStorage, 'reload');
    expect(page.memory.pendingState().search).toBe('');
  });
});

test('the clear button and the X leave the same state', async () => {
  await searched();
  document.querySelector('.search-box-clear').click();
  const byClear = page.state();
  page.cleanup();
  await searched();
  page.el.querySelector('.search-results-close').click();
  expect(page.state()).toEqual(byClear);
});

test('the X sends a valueless click event like the clear button, never the query', () => {
  page = setupSearchPage();
  const x = page.el.querySelector('.search-results-close');
  expect(x.getAttribute('data-tinylytics-event')).toBe('search.clear-from-pane');
  expect(x.hasAttribute('data-tinylytics-event-value')).toBe(false);
  expect(document.querySelector('.search-box-clear').getAttribute('data-tinylytics-event')).toBe('search.clear');
});

test('selecting a result keeps the search: its button, a click on its name, and Enter in the input', async () => {
  await searched();
  page.el.querySelectorAll('.search-result-show')[1].click();
  page.el.querySelectorAll('.search-result-name')[2].click();
  page.input.focus();
  page.keydown(page.input, 'Enter');
  expect(page.markers.b.marker.fire).toHaveBeenCalled();
  expect(page.markers.a.marker.fire).toHaveBeenCalled();
  expect(page.state()).toMatchObject({ value: 'parkplatz', selection: SLUGS, paneHidden: false, rows: 3 });
});

test('phones: opening the filter sheet only suspends the pane; closing it brings the results back', async () => {
  await searched({ phone: true });
  window.PaddelbuchFilterPanel.setExpanded(true);
  expect(page.state()).toMatchObject({ value: 'parkplatz', selection: SLUGS, paneHidden: true, rows: 3 });
  window.PaddelbuchFilterPanel.setExpanded(false);
  expect(page.state()).toMatchObject({ value: 'parkplatz', selection: SLUGS, paneHidden: false });
  // With the sheet open the pane is not shown, so Escape in the input is the
  // search box's own Escape, which clears as before.
  window.PaddelbuchFilterPanel.setExpanded(true);
  page.input.focus();
  page.keydown(page.input, 'Escape');
  expect(page.state()).toEqual(CLEARED);
});
