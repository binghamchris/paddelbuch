/**
 * @jest-environment jsdom
 *
 * Search results pane: closing clears, selecting never does (UX C08 follow-up;
 * semantic-search.js clearBox, search-results.js closeToInput).
 *
 * For any sequence of searches, selections ("Auf der Karte zeigen", a click on
 * a name, Enter in the input) and closes (the X, Escape in the pane, Escape in
 * the input), after every step the box is empty and the map has no search
 * filter exactly when the last pane action was a close (or nothing has been
 * searched yet); otherwise the box holds the last search and the map is
 * filtered by its results. Selecting never clears. No close sends a request.
 */

const fc = require('fast-check');
const { setupSearchPage, SLUGS } = require('../helpers/search-page');

const QUERIES = ['parkplatz', 'bootsrampe', 'see'];

const action = fc.oneof(
  fc.record({ kind: fc.constant('search'), query: fc.constantFrom(...QUERIES) }),
  fc.record({ kind: fc.constant('select'), how: fc.constantFrom('button', 'name', 'enter'), index: fc.nat({ max: 2 }) }),
  fc.record({ kind: fc.constant('close'), how: fc.constantFrom('x', 'escape-pane', 'escape-input') })
);

beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

async function run(page, step) {
  const { el, input } = page;
  if (step.kind === 'search') {
    await page.type(step.query);
    return;
  }
  if (step.kind === 'select') {
    if (step.how === 'enter') {
      input.focus();
      page.keydown(input, 'Enter');
      return;
    }
    const target = el.querySelectorAll(step.how === 'button' ? '.search-result-show' : '.search-result-name')[step.index];
    if (target) target.click();
    return;
  }
  if (step.how === 'x') {
    el.querySelector('.search-results-close').click();
  } else if (step.how === 'escape-pane') {
    const show = el.querySelector('.search-result-show');
    if (!show) return; // nothing in the pane to press Escape on
    show.focus();
    page.keydown(show, 'Escape');
  } else {
    input.focus();
    page.keydown(input, 'Escape');
  }
}

test('the box is empty and the search filter gone exactly when the last pane action was a close', async () => {
  await fc.assert(fc.asyncProperty(fc.array(action, { maxLength: 12 }), async (steps) => {
    const page = setupSearchPage();
    try {
      let lastSearch = null;
      for (const step of steps) {
        const fetchesBefore = global.fetch.mock.calls.length;
        await run(page, step);
        if (step.kind === 'search') lastSearch = step.query;
        if (step.kind === 'close') {
          lastSearch = null;
          expect(global.fetch.mock.calls.length).toBe(fetchesBefore);
        }
        const s = page.state();
        if (lastSearch === null) {
          expect(s.value).toBe('');
          expect(s.selection).toBeNull();
          expect(s.paneHidden).toBe(true);
          expect(s.status).toBe('');
          expect(s.noticeHidden).toBe(true);
        } else {
          expect(s.value).toBe(lastSearch);
          expect(s.selection).toEqual(SLUGS);
          expect(s.paneHidden).toBe(false);
        }
      }
    } finally {
      page.cleanup();
    }
  }), { numRuns: 60 });
});
