/**
 * @jest-environment jsdom
 *
 * C24: the ended box is decided in the browser from data-end-date.
 */

require('../../assets/js/notice-ended.js');
const N = window.PaddelbuchNoticeEnded;

// Local noon, so the local date is the same in any time zone.
const day = (y, m, d) => new Date(y, m - 1, d, 12, 0, 0);

describe('isEnded', () => {
  test('before today: ended', () => {
    expect(N.isEnded('2026-12-14', day(2026, 12, 15))).toBe(true);
  });

  test('the end date itself: still active (inclusive)', () => {
    expect(N.isEnded('2026-12-15', day(2026, 12, 15))).toBe(false);
  });

  test('the end date stays active until the local day is over', () => {
    expect(N.isEnded('2026-12-15', new Date(2026, 11, 15, 23, 59, 59))).toBe(false);
    expect(N.isEnded('2026-12-15', new Date(2026, 11, 16, 0, 0, 0))).toBe(true);
  });

  test('after today: active', () => {
    expect(N.isEnded('2026-12-16', day(2026, 12, 15))).toBe(false);
  });

  test('uses the date part of an ISO timestamp', () => {
    expect(N.isEnded('2026-12-14T00:00:00+00:00', day(2026, 12, 15))).toBe(true);
    expect(N.isEnded('2026-12-15T00:00:00+00:00', day(2026, 12, 15))).toBe(false);
  });

  test('missing or invalid end date: not ended', () => {
    [undefined, null, '', 'soon', 20261214].forEach((v) => {
      expect(N.isEnded(v, day(2026, 12, 15))).toBe(false);
    });
  });

  test('compares across month and year ends', () => {
    expect(N.isEnded('2026-12-31', day(2027, 1, 1))).toBe(true);
    expect(N.isEnded('2027-01-01', day(2026, 12, 31))).toBe(false);
  });
});

describe('update', () => {
  const box = (end, hidden) =>
    '<div data-notice-ended data-end-date="' + end + '"' + (hidden ? ' hidden' : '') + '></div>';

  test('shows an ended notice the build had as active, hides an active one the build had as ended', () => {
    document.body.innerHTML = box('2026-12-10', true) + box('2026-12-20', false);
    N.update(document, day(2026, 12, 15));
    const [ended, active] = document.querySelectorAll('[data-notice-ended]');
    expect(ended.hidden).toBe(false);
    expect(active.hidden).toBe(true);
  });

  test('a box without a usable end date stays hidden', () => {
    document.body.innerHTML = '<div data-notice-ended></div>';
    N.update(document, day(2026, 12, 15));
    expect(document.querySelector('[data-notice-ended]').hidden).toBe(true);
  });
});

describe('running at page load', () => {
  const boxes = '<div id="old" data-notice-ended data-end-date="2000-01-01" hidden></div>' +
                '<div id="future" data-notice-ended data-end-date="2999-12-31"></div>';
  const loadScript = (state) => {
    document.body.innerHTML = boxes;
    Object.defineProperty(document, 'readyState', { configurable: true, get: () => state });
    jest.isolateModules(() => { require('../../assets/js/notice-ended.js'); });
  };
  afterEach(() => { delete document.readyState; });

  test('page already parsed: decides at once, from the real date', () => {
    loadScript('interactive');
    expect(document.getElementById('old').hidden).toBe(false);
    expect(document.getElementById('future').hidden).toBe(true);
  });

  test('page still loading: waits for DOMContentLoaded', () => {
    loadScript('loading');
    expect(document.getElementById('old').hidden).toBe(true);
    document.dispatchEvent(new Event('DOMContentLoaded'));
    expect(document.getElementById('old').hidden).toBe(false);
    expect(document.getElementById('future').hidden).toBe(true);
  });

  test('update() without arguments uses the document and the real date', () => {
    document.body.innerHTML = boxes;
    N.update();
    expect(document.getElementById('old').hidden).toBe(false);
    expect(document.getElementById('future').hidden).toBe(true);
  });

  test('update(root) leaves boxes outside the root alone', () => {
    document.body.innerHTML = '<section id="r"><div data-notice-ended data-end-date="2000-01-01" hidden></div></section>' +
      '<div id="out" data-notice-ended data-end-date="2000-01-01" hidden></div>';
    N.update(document.getElementById('r'));
    expect(document.querySelector('#r [data-notice-ended]').hidden).toBe(false);
    expect(document.getElementById('out').hidden).toBe(true);
  });

  test('localDateString pads month and day', () => {
    expect(N.localDateString(new Date(2026, 0, 5, 12))).toBe('2026-01-05');
  });
});
