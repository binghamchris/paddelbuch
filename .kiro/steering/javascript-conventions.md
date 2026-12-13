---
inclusion: fileMatch
fileMatchPattern: "assets/js/**/*.js"
---

# JavaScript Conventions

The frontend is vanilla JavaScript with no build toolchain (no Webpack, no Babel, no framework). All code must comply with the site's strict Content Security Policy.

## Module Pattern

All modules use the IIFE-to-global pattern. No ES module imports/exports.

The single exception is `assets/js/maplibre-loader.js`, loaded with `<script type="module">`, because MapLibre GL JS 6 ships only as an ES module. It exposes MapLibre as `window.maplibregl` for the rest of the code. Do not add other ES modules; `_tests/unit/maplibre-loader.test.js` enforces this.

```javascript
/**
 * Module Name
 *
 * [Description of what this module does]
 */

(function(global) {
  'use strict';

  function myPublicFunction() {
    // ...
  }

  global.MyModule = {
    init: init,
    myPublicFunction: myPublicFunction
  };
})(window);
```

## CSP Constraints

The site enforces `script-src 'self'` and `style-src 'self'`. This means:

- No inline `<script>` blocks or `style=""` attributes
- No `eval()`, `new Function()`, or dynamic code execution
- No CDN references at runtime — all vendor assets are self-hosted
- JSON data is passed to JS via `<script type="application/json">` blocks, parsed at runtime by external `.js` files

## Vendor Assets

Third-party libraries (Bootstrap, Leaflet, Chart.js, MapLibre GL) are installed via npm but copied to `assets/js/vendor/` and `assets/css/vendor/` by build scripts. Never reference CDN URLs.

## Keyboard and Screen-Reader Access

Every map is keyboard-accessible through `map-a11y.js` and `markers-in-view.js`. When changing map code:

- Mouse and touch users must see no change. Keyboard-only styles go under `:focus-visible` or `.pb-map-keyboard-focus`; move focus only after keyboard input, always with `{ preventScroll: true }`
- Create markers with `keyboard: false` and name them with `PaddelbuchMapA11y.nameMarker(marker, label)`; the items-in-view list is their keyboard path, so they must not be tab stops
- Load `map-a11y.js` and `markers-in-view.js` before the script that creates the map, and include `_includes/map-a11y-config.html` on the page
- Popup actions are single `a.popup-btn` links (no `<button><a>`); the primary action is `.popup-btn-right` and is focused when a popup opens from the keyboard
- New strings for these modules go in `_i18n` (both locales), `map-a11y-config.html` and `DEFAULT_STRINGS` in `map-a11y.js`; a test requires them to match
- See "Keyboard and screen-reader access" in `docs/frontend.md`

## Visitor State and Privacy

Visitor state (map view, filters, layer toggles, search terms, the open popup) is kept ONLY in the tab's `sessionStorage`, through `home-view-memory.js` (`pbhomeview:v2:*`) and the search cache (`pbsearch:v2:*`):

- Never in a URL (path, query, hash), `history.state`, a cookie, `localStorage`, IndexedDB or analytics. The site never sets a cookie
- Version storage keys (`<prefix>:v<N>:...`) and remove the old version's keys on load
- Validate every stored part on read and drop a bad part on its own; blocked storage must degrade to "no restore", never an error
- Restored state must not send analytics events (a restored search sends no `search.query`)
- `_tests/property/home-view-privacy.property.test.js`, `_tests/unit/home-view-memory-source-guard.test.js`, `_tests/unit/no-cookies.test.js` and `_tests/browser/privacy-storage.browser.spec.js` enforce this; extend them with any new state
- See "Home map state (sessionStorage only)" in `docs/frontend.md`

## Map UI Additions (map usability round 2)

- Every map container renders `_includes/map-loading.html`; load `map-loading.js` before the script that creates the map, and report a new loading step with `PaddelbuchMapLoading.get(map).expect(part)` / `.complete(part)` / `.fail(part)`
- Open and close the filter panel only through `PaddelbuchFilterPanel.setExpanded`, which fires `pbfilterpanel`; on phones (below 768px) the filter sheet and the search results pane take turns
- Search results membership is read from the map (`map.hasLayer` on registry markers), never from a copy of the filters
- An element with `role="option"` must not contain a focusable child (axe nested-interactive). When each entry needs its own actions, use a plain list with real buttons and links instead of a listbox, as the search results pane does
- Every close of the search results pane by the visitor (its X, Escape in the pane, Escape in the input) goes through `closeToInput` in `search-results.js`, which calls `onClose` (`clearBox` in `semantic-search.js`, the clear button's path), so closing clears the search. Selecting a result and the phone filter sheet are not closes; `clear()` closes without `onClose`
- Analytics values carry a slug or a count, never a search term (only `search.query` carries the query), and restored state sends no event. The search events are listed in `docs/frontend.md`, "Search events"

## Key Rules

- Write browser-compatible ES5/ES6 — no transpilation available
- Scripts are loaded via `<script>` tags in Jekyll layouts, not ES module imports
- Modules communicate through global functions and the DOM
- Use the colour values from CSS custom properties (`--pb-color-*`) via `color-vars.js`, not hardcoded hex values
- Reference `#[[file:docs/frontend.md]]` for the full module inventory and map initialisation flow
