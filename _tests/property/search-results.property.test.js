/**
 * Search results pane: properties of the pure helpers (search-results.js, C08).
 *
 * membership: for any ranked results and any map state, the listed results
 * are exactly the shown ones, once each, in rank order, and the hidden count
 * is the number of distinct hidden ones.
 *
 * nextActive: ArrowDown and ArrowUp always land on -1 (the input) or a valid
 * result index, and ArrowDown then ArrowUp returns to where it started for
 * any result that is not the last.
 *
 * tabOrder: for any page order holding the pane's stops and the anchor (the
 * items-in-view toggle), the result is a permutation of the page order in
 * which the pane's stops form one run, in their own order, right before the
 * anchor, and every other stop keeps its relative order.
 */

const fc = require('fast-check');
const path = require('path');
const { membership, nextActive, tabOrder } = require(path.join(__dirname, '../../assets/js/search-results.js'));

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

  test('tabOrder', () => {
    fc.assert(fc.property(
      fc.uniqueArray(fc.integer({ min: 0, max: 60 }), { minLength: 1, maxLength: 40 }),
      fc.uniqueArray(fc.integer({ min: 100, max: 130 }), { maxLength: 12 }),
      fc.nat(),
      fc.infiniteStream(fc.nat()),
      (others, paneStops, anchorPick, picks) => {
        const anchor = others[anchorPick % others.length];
        // Pane stops end up anywhere in the page order, in any order.
        const natural = others.slice();
        for (const p of paneStops) natural.splice(picks.next().value % (natural.length + 1), 0, p);
        const out = tabOrder(natural, paneStops, anchor);
        expect(out.slice().sort((a, b) => a - b)).toEqual(natural.slice().sort((a, b) => a - b));
        const at = out.indexOf(anchor);
        expect(out.slice(at - paneStops.length, at)).toEqual(paneStops);
        expect(out.filter((x) => x < 100)).toEqual(others);
      }
    ), { numRuns: 300 });
  });
});
