/**
 * Search results pane: properties of the pure helpers (search-results.js, C08).
 *
 * membership: for any ranked results and any map state, the listed results
 * are exactly the shown ones, once each, in rank order, and the hidden count
 * is the number of distinct hidden ones.
 *
 * nextActive: ArrowDown and ArrowUp always land on -1 (the input) or a valid
 * option index, and ArrowDown then ArrowUp returns to where it started for
 * any option that is not the last.
 */

const fc = require('fast-check');
const path = require('path');
const { membership, nextActive } = require(path.join(__dirname, '../../assets/js/search-results.js'));

describe('search results helpers', () => {
  test('membership', () => {
    fc.assert(fc.property(
      fc.array(fc.constantFrom('a', 'b', 'c', 'd', 'e', 'f'), { maxLength: 30 }),
      fc.dictionary(fc.constantFrom('a', 'b', 'c', 'd', 'e', 'f'), fc.constantFrom('shown', 'hidden', 'missing')),
      (slugs, state) => {
        const results = slugs.map((s) => ({ slug: s, name: s.toUpperCase() }));
        const stateOf = (s) => state[s] || 'missing';
        const res = membership(results, stateOf);
        const distinct = [...new Set(slugs)];
        expect(res.listed.map((r) => r.slug)).toEqual(distinct.filter((s) => stateOf(s) === 'shown'));
        expect(res.hidden).toBe(distinct.filter((s) => stateOf(s) === 'hidden').length);
      }
    ), { numRuns: 300 });
  });

  test('nextActive stays in range', () => {
    fc.assert(fc.property(fc.integer({ min: 0, max: 50 }), fc.integer({ min: -1, max: 49 }),
      fc.constantFrom('ArrowDown', 'ArrowUp', 'Home', 'End'), (count, current, key) => {
        fc.pre(current < count);
        const n = nextActive(current, count, key);
        if (count === 0 && (key === 'Home' || key === 'End')) {
          expect(n).toBeNull();
          return;
        }
        expect(n).toBeGreaterThanOrEqual(-1);
        expect(n).toBeLessThan(Math.max(count, 1));
        if (count > 0 && key === 'ArrowDown' && current < count - 1) {
          expect(nextActive(n, count, 'ArrowUp')).toBe(current);
        }
      }), { numRuns: 300 });
  });
});
