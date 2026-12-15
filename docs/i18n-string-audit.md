# i18n Hardcoded-String Audit

Status: audit complete (quality-and-tooling-hardening, Task 4.4 / Requirements 5.3, 5.5); updated by the language consistency work (UX findings C37, C39 and the owner's language rules in `docs/glossary.md`)

This document catalogues every location where user-facing strings are held as parallel
`de`/`en` literals **outside** the `_i18n/*.yml` translation files, and records the
decision for each (consolidate vs. keep-with-rationale).

The **guaranteed** i18n deliverable of this work is the automated key-parity test
(`spec/i18n_key_parity_spec.rb`), which fails if `_i18n/de.yml` and `_i18n/en.yml`
ever diverge in their key paths (Requirements 5.1, 5.2). String consolidation below is
best-effort and gated by Requirement 0 (zero user-facing change).

## Why these literals exist outside `_i18n`

1. **Client-side popup modules are not localised.** `assets/` is listed in
   `exclude_from_localizations` (`_config.yml`), so a single copy of each
   `assets/js/*-popup.js` file is served to both the German (`/`) and English (`/en/`)
   site trees. Under the strict CSP (`script-src 'self' …`, no inline JS) the module
   must therefore carry **both** locales' strings and select at runtime using the
   `currentLocale` passed in. There is no per-locale copy to inject a single language
   into.

2. **Build-time precompute labels** (`precompute_generator.rb`) are emitted into a
   CSP-safe `<script type="application/json">` block per page. These *could* read from
   `_i18n` at build time, but several of the labels deliberately differ in wording from
   the nearest `_i18n` entry (see below), so sourcing them from `_i18n` would change the
   rendered output.

## Catalogue

### `assets/js/spot-popup.js`
- `spotTypeNames` — slug -> `{de, en}` spot type names (e.g. `Ein- und Ausstieg` /
  `Entry and Exit`). Now only a fallback: the popup reads the page's names from the spot
  type data (`spotTypeNames` in `#layer-control-config`, written by
  `precompute_generator.rb`), the same names the detail pages show.
- `paddleCraftTypeNames` — slug -> `{de, en}` craft labels.
- `getLabels(locale)` — popup field labels (`GPS`, `Approx. Address`/`Ungefähre Adresse`,
  `Get directions`/`Route planen`, `More details`/`Weitere Details`, copy tooltips, ...).
- `generateRejectedSpotPopupContent` — `No Entry Spot`/`Ort ohne Zutritt` and the icon
  `alt` text.

Decision: **Keep, test-enforced.** The module serves both locales from one file (reason 1).
`_tests/unit/language-consistency.test.js` fails unless `getLabels`, the rejected-spot label
and its icon alt equal `_i18n` (`labels.*`, `actions.*`, `spot_types.no_entry`,
`spot_icons.no_entry`) in both locales.

### `assets/js/obstacle-popup.js`
- `strings.{de,en}` — `Portage möglich`/`Portage Possible`, `Ja`/`Yes`, `Nein`/`No`,
  `Unbekannt`/`Unknown`, `Weitere Details`/`More details`.

Decision: **Keep, test-enforced** equal to `obstacles.portage_possible` and `labels.*`.

### `assets/js/event-notice-popup.js`
- `strings.{de,en}` — `Ungefähres Startdatum`/`Approx. Start Date`,
  `Ungefähres Enddatum`/`Approx. End Date`, `Weitere Details`/`More details`.

Decision: **Keep, test-enforced** equal to `event_notices.approx_*` and `labels.more_details`.

### `assets/js/semantic-search.js` and the dashboard modules
- `I18N_DEFAULTS` — the German `search.*` strings, used when the page has no search config.
- `getStrings()` defaults in `statistics-`, `freshness-`, `coverage-`, `spot-freshness-` and
  `obstacle-portage-dashboard.js` — the German `dashboards.<section>.*` strings (an empty
  default means no fallback on purpose).

Decision: **Keep, test-enforced.** `_tests/unit/language-consistency.test.js` fails unless
every non-empty default equals `_i18n/de.yml`.

### `assets/js/map-a11y.js`
- `DEFAULT_STRINGS.{de,en}` - fallback copies of the map accessibility strings: marker
  names (`map.marker_spot`, `map.marker_no_entry`, `map.marker_notice`,
  `map.marker_obstacle`, `map.marker_spot_age`), the items-in-view list
  (`map.in_view_toggle`, `map.in_view_capped`, `map.in_view_empty`) and the map keyboard
  hint (`map.keyboard_hint`), the map loading notice (`map.loading`, `map.loading_slow`,
  `map.loading_slow_hint`, `map.loading_failed`, `map.loading_failed_hint`,
  `map.loading_retry`) and the filter panel labels (`map.filter_title`, `map.filter_close`).
  `map-loading.js` and `filter-panel.js` read the same strings through
  `PaddelbuchMapA11y.getStrings()`; their own one-line German fallbacks are used only on a
  page without `map-a11y.js`.

Decision: **Keep.** The strings come from `_i18n` through the `#map-a11y-config` JSON
block (`_includes/map-a11y-config.html`), which overrides the fallbacks key by key. The
fallbacks cover a page without the block. `_tests/unit/map-a11y-templates.test.js` fails unless
the rendered block equals the fallbacks in both locales, so the copies cannot drift.

### `assets/js/search-results.js`
- `DEFAULT_STRINGS.{de,en}` - fallback copies of the two action labels in each search
  result: `Auf der Karte anzeigen`/`Show on map` (`search.show_on_map`) and
  `Weitere Details`/`More details` (`labels.more_details`).

Decision: **Keep.** `_includes/search-results-pane.html` renders both labels from `_i18n`
as `data-show-label` and `data-details-label`, and the script uses those. The copies are
used only when the attributes are missing. `_tests/unit/search-results.test.js` ("the
script fallbacks equal _i18n") fails unless they equal `_i18n` in both locales.

### `_plugins/precompute_generator.rb`
- `spot_type_options` — filter labels per spot-type slug: now read from `_i18n`
  `spot_types.*` (`SPOT_TYPE_I18N_KEYS` maps slug to key).
- `layer_labels` — now read from `_i18n` `layers.*`.
- `spotTypeNames` (new) — the spot type names from the spot type data, for the popups.
- Dimension labels — `Spot Type`/`Ortstyp`, `Accessible To`/`Zugänglich für`, `Spot Tips`/`Tipps`,
  and the `Spots without tips`/`Einstiegsorte ohne Tipps` option: still literals.

Decision: **Consolidated** for the filter and layer labels (one source, `_i18n`); the
dimension labels stay literals, both locales correct. `spec/plugins/precompute_generator_spec.rb`
builds its expectations from the real `_i18n` files.

### `_plugins/collection_generator.rb`
- `SPOT_ICON_MAP` / `NO_ENTRY_ICON_ALT` — spot icon alt texts per locale.

Decision: **Keep, test-enforced.** `spec/plugins/language_consistency_spec.rb` fails unless
they equal `_i18n` `spot_icons.*`. `_includes/spot-icon.html` reads `spot_icons.*` with `{% t %}`.

### Leaflet controls (`paddelbuch-map.js`, `dashboard-map.js`, `map-a11y.js`)
Zoom titles, the popup close button, the attribution prefix title, "Improve this map", the
OpenStreetMap credit and the locate control strings come from `_i18n` `map.*` through
`#map-a11y-config` (see `docs/frontend.md`, "Map controls in the page language").

## Summary

| Location | Strings | Decision |
|---|---|---|
| `spot-popup.js` | type/craft/field labels | Keep (client-side; labels test-enforced equal to `_i18n`; type names from the type data) |
| `obstacle-popup.js` | portage labels | Keep (test-enforced equal to `_i18n`) |
| `event-notice-popup.js` | date labels | Keep (test-enforced equal to `_i18n`) |
| `semantic-search.js`, dashboard modules | German fallbacks | Keep (test-enforced equal to `_i18n/de.yml`) |
| `precompute_generator.rb` | filter/layer labels; dimension labels | Filter and layer labels read from `_i18n`; dimension labels literal |
| `collection_generator.rb` | icon alt texts | Keep (test-enforced equal to `_i18n`) |
| `map-a11y.js` | marker names, items list labels, keyboard hint, loading notice, filter labels (fallbacks) | Keep (test-enforced equal to `_i18n`) |
| `search-results.js` | result action labels (fallbacks) | Keep (test-enforced equal to `_i18n`) |

The search results pane (`_includes/search-results-pane.html`) and the map loading notice
(`_includes/map-loading.html`) render their strings with `{% t %}` at build time. `search-results.js` reads the pane's
labels from the markup and keeps only the fallback copies listed above; its count reuses
`search.results_one` and `search.results_many` from the search config block.

The original audit re-sourced nothing (Requirement 0). The language consistency work then
changed the wording of many strings (listed in its pull request) and made every copy above
test-enforced. Key parity between the two `_i18n` files stays covered by
`spec/i18n_key_parity_spec.rb`.
