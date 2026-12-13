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

## Key Rules

- Write browser-compatible ES5/ES6 — no transpilation available
- Scripts are loaded via `<script>` tags in Jekyll layouts, not ES module imports
- Modules communicate through global functions and the DOM
- Use the colour values from CSS custom properties (`--pb-color-*`) via `color-vars.js`, not hardcoded hex values
- Reference `#[[file:docs/frontend.md]]` for the full module inventory and map initialisation flow
