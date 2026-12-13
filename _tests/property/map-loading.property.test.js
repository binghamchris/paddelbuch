/**
 * Map loading notice: reducer properties (map-loading.js, UX C14).
 *
 * For any sequence of expect / complete / fail / timeout / retry events:
 *   - the notice is done exactly when nothing is pending and nothing failed;
 *   - a part is never both pending and failed, and never listed twice;
 *   - completing every part that was ever expected ends in done;
 *   - after a retry nothing is failed and nothing is slow.
 */

const fc = require('fast-check');
const path = require('path');
const { initialState, reduce, statusOf } = require(path.join(__dirname, '../../assets/js/map-loading.js'));

const PARTS = ['tiles', 'data', 'basemap'];
const eventArb = fc.oneof(
  fc.record({ type: fc.constant('expect'), part: fc.constantFrom(...PARTS) }),
  fc.record({ type: fc.constant('complete'), part: fc.constantFrom(...PARTS) }),
  fc.record({ type: fc.constant('fail'), part: fc.constantFrom(...PARTS) }),
  fc.constant({ type: 'timeout' }),
  fc.constant({ type: 'retry' })
);

describe('map-loading reducer', () => {
  test('state invariants hold after every event', () => {
    fc.assert(fc.property(fc.array(eventArb, { maxLength: 40 }), (events) => {
      let s = initialState();
      for (const e of events) {
        s = reduce(s, e);
        expect(new Set(s.pending).size).toBe(s.pending.length);
        expect(new Set(s.failed).size).toBe(s.failed.length);
        for (const p of s.pending) expect(s.failed).not.toContain(p);
        expect(statusOf(s) === 'done').toBe(s.pending.length === 0 && s.failed.length === 0);
        if (statusOf(s) === 'done') expect(s.slow).toBe(false);
        if (e.type === 'retry') {
          expect(s.failed).toEqual([]);
          expect(s.slow).toBe(false);
        }
      }
    }), { numRuns: 300 });
  });

  test('completing every part ends in done', () => {
    fc.assert(fc.property(fc.array(eventArb, { maxLength: 40 }), (events) => {
      let s = events.reduce(reduce, initialState());
      for (const p of PARTS) s = reduce(s, { type: 'complete', part: p });
      expect(statusOf(s)).toBe('done');
    }), { numRuns: 300 });
  });
});
