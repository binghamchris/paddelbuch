# Testing Guide

Paddel Buch uses a multi-layered testing strategy with property-based testing as a core practice alongside traditional unit tests.

## Test Suites

| Suite | Framework | Location | Language | Command |
|-------|-----------|----------|----------|---------|
| Ruby plugin tests | RSpec + Rantly | `spec/` | Ruby | `source /opt/homebrew/share/chruby/chruby.sh && chruby ruby-4.0.9 && bundle exec rspec` |
| JS unit tests | Jest | `_tests/unit/` | JavaScript | `npm test` |
| JS property tests | Jest + fast-check | `_tests/property/` | JavaScript | `npm run test:property` |
| Python tests | pytest | `tests/` | Python | `python3 -m pytest tests/` |
| Browser tests (local only) | Playwright + axe-core | `_tests/browser/` | JavaScript | `npm run test:browser` |

## Running Tests

```bash
# All JavaScript tests (unit + property)
npm test

# Property-based tests only
npm run test:property

# All Ruby tests
source /opt/homebrew/share/chruby/chruby.sh && chruby ruby-4.0.9 && bundle exec rspec

# A specific Ruby spec file
source /opt/homebrew/share/chruby/chruby.sh && chruby ruby-4.0.9 && bundle exec rspec spec/contentful_mappers_spec.rb

# Python tests
python3 -m pytest tests/
```

Tests run automatically during the Amplify build (`npm test` in the build phase). RSpec, pytest and the browser tests run only locally, through the pre-push check below.

## Pre-push Check

The Amplify build runs only Jest. `scripts/pre-push-checks.sh` (also `npm run test:all`) runs every suite locally, in this order, and stops at the first failure with a one-line message naming the failed step and how to rerun it:

1. Activate Ruby 4.0.9 with chruby (fails if chruby or that Ruby is missing)
2. `npm test`
3. `bundle exec rspec`
4. `bundle exec rake build:site`, using your `.env.development` (fails if it is missing; see `.env.example` and "Working Without Contentful Access" in `CONTRIBUTING.md`). If `SEARCH_API_ENDPOINT` is set neither in the environment nor in `.env.development`, the build uses `https://search.paddelbuch.invalid` so the search box renders for the browser tests. The build replaces your `_site/`.
5. `python3 -m pytest tests/` (needs `python3 -m pip install pytest hypothesis`)
6. `npm run test:browser` (needs `npx playwright install --only-shell chromium`)

It prints the time of each step and the total; a full run takes about 3 minutes.

`.githooks/pre-push` runs the script on every `git push` and blocks the push when it fails. Enable it once per clone; every worktree of the clone inherits the setting:

```bash
git config core.hooksPath .githooks          # enable
git config --unset core.hooksPath            # disable
```

- `PRE_PUSH_SKIP_BROWSER=1 git push` skips the build and the browser tests, with a warning. pytest then checks whatever `_site/` already holds. Use it as an escape hatch, not a habit.
- `git push --no-verify` skips the hook entirely.
- A push that only deletes remote branches skips the checks.

## Browser Tests (local only)

`_tests/browser/` holds Playwright tests for behaviour jsdom cannot check: rendered sizes, the real keyboard Tab order, trusted key events, painted focus rings and an axe-core accessibility scan. They are not part of `npm test` or the Amplify build (Jest ignores the directory), so run them yourself (or through the pre-push check) before pushing layout, style or keyboard changes.

```bash
# Once per Playwright version: download the headless browser (~100 MB, user cache)
npx playwright install --only-shell chromium

# Build the site, then run the browser tests against _site/
source /opt/homebrew/share/chruby/chruby.sh && chruby ruby-4.0.9 && bundle exec rake build:site
npm run test:browser
```

- Pages are served straight from `_site/` by request interception, so no web server runs. Requests to any other origin get an empty response, so a run sends nothing to Tinylytics, the map tile servers or any other site.
- The tests use the build's real pages: for each details page type and locale, the largest built page, plus long content injected into the pane.
- Set `PW_NO_SANDBOX=1` only where the sandboxed Chromium cannot start, such as some agent sandboxes. It is not needed in a normal terminal.
- Output goes to `test-results/`, which git ignores.

`map-keyboard.browser.spec.js` checks keyboard access to the maps: search and filter within 12 Tab presses on home, markers named and not tab stops, skip links, the items-in-view list (its exact tab position with and without search, on detail pages and dashboards, obstacles, toggles, zoom 12 and search), the search notice's tab position, popup initial focus and Tab order, square unclipped focus rings, the map focus ring and keyboard hint, keyboard zoom as Swiss, US and numpad keys send it (trusted key events through the DevTools protocol; `6`, Ctrl++ and the search box do not zoom), Escape on popups and the filter panel, no focus move or ring on a mouse click, and no serious axe-core violation. Build with `SEARCH_API_ENDPOINT` set to any value (for example `https://search.paddelbuch.invalid`) so the search box renders; otherwise the search checks are skipped.

`map-keyboard-hint.browser.spec.js` checks where the keyboard hint sits, by bounding box, on home (with and without search), a spot page and a dashboard at 1280x800 and 390x844: 10 px below the lowest top-left control and left-aligned with them (the map corner on dashboards), beside the open filter panel on wide screens, below the controls with the phone sheet or the results pane open, and never outside the map or over a control, the sheet or the pane.

`map-overlay-layout.browser.spec.js` guards the whole class of overlay layout regressions. It covers every map type: home with search, home with search disabled, a spot page, an obstacle page and each data-quality dashboard tab with a map. It runs at 1440x900, 1280x800, 1280x657, 768x1024, 390x844 and 200% zoom (720x450 at 2x), plus 1024x768 and 992x700 for the dashboard map only (beside the side list of tabs it is 624 px wide there, its narrowest), in every state that applies: loading notice, idle (on the home map the first view, with the welcome card open), map keyboard focus, items list open, popup open, filter panel or phone sheet open, the legend chip and the legend it opens (card, or sheet on phones) with and without map keyboard focus, both search notices, results pane open, and results pane plus filter panel. For each state it checks every visible overlay against the anchors in `_tests/fixtures/map-overlay-anchors.json` (the table in `docs/frontend.md`, "Map overlay layout"). No two visible overlays may overlap, except the fixture's allow-list. Each overlay must stay inside the map or the window, outset focus rings included. Every interactive element must be on top at its centre and 2 px inside each side (`elementFromPoint`). The fixture's known issues (each with a viewport width range) are reported as test annotations instead of failures. One test per map type and viewport walks through all its states on a single page load, so all 32 tests that run take about 2 minutes on one worker.

`home-welcome.browser.spec.js` checks the home welcome card and legend chip (UX C06): the card on the first home view with the German and English copy and the eight legend symbols drawn with the map's own marker images, the chip after a reload and the card again in a new session; only the `pbwelcome:v1:seen` key in `sessionStorage` (no cookie, no `localStorage`, no query or hash); no frame with the card on screen for a visitor who has seen it, and nothing with JavaScript off; focus (none on load, Tab after the search box and before the items list, "Zur Karte" to the map with its ring, "Einstiegsort suchen" to the search box, Escape, the chip bringing the whole card back from 768 px with focus on its X and Escape back to the chip, the chip's accessible name per width, and a window resized across 768 px: name and behaviour follow the width); the filter panel closing the card and hiding the chip; the phone card and the legend sheet (from "Legende anzeigen" and directly from the chip), exactly as tall as the search results pane at 390x844, with its title row fixed and the legend scrolling below it, by keyboard too (Tab from the X to the scroll area, End and Home, the map not panned); the legend spacing (one centre line per icon column, vertically adjacent icons at least 4 px apart and rows at most 8 px, each label's first line centred on its icon) on the desktop grid in both languages and on the phone sheet; the header row (the title's optical centre within 1.5 px of the X's, and as far below the card's top edge as the search results pane's header text, desktop and phone, de and en); the tip order (Swiss Canoe Öko Tip first; on desktop in the first column, on one line, de and en); the search box and filter button unmoved and square corners at 1440x900, 768x1024 and 390x844; and no serious or critical axe-core violation with the card, the card reopened from the chip and the legend sheet. Specs about other home map behaviour (`map-keyboard`, `map-keyboard-hint`) start as a visitor who has seen the card, through `skipWelcomeCard(context)` in `site-from-disk.js`.

`touch-targets.browser.spec.js` checks the transparent hit areas of the zoom, locate, filter and (phones) popup buttons at 1280x800, 768x1024 and 390x844: drawn sizes unchanged, the search box and filter button aligned (same top and height, 10 px apart), a point just outside each drawn edge hits the control, neighbouring areas never overlap or interleave, the keyboard hint and items list are not covered, the search input is 16 px on phones and 14.4 px elsewhere, the popup keeps its size with no scrollbar, and the language switcher has `aria-current` and a name that includes the current language. On the data quality page (1280x800, 768x1024 and 390x844) it checks the dashboard tabs of the side list: full-width rows 52 px high beside the panel and 48 px stacked, a point 3 px inside every edge hits the row, no `::after` hit area, and each row starts where the one before ends (no gap, no overlap).

`dashboard-data-quality.browser.spec.js` checks the data quality dashboard improvements under the deployed CSP in German and English: on every tab each legend entry shows its count, each chart canvas is `role="img"` with a name that contains every legend entry, the map tabs' shares add up to 100, no CSP violation is logged, and on a 390 px phone no legend entry runs off the screen. On the map tabs it opens the keyboard items list: 50 waterway entries with the cap note on coverage, each named with its share, popups with covered km and share and a link to the waterway page, the freshness popup swatch painted (not transparent) with no style attribute, obstacles named and popped up with their portage status; on a phone the first map view shows all of Switzerland and all obstacles, and a visitor's own zoom survives a tab switch; desktop stays at zoom 8. It also clicks the language link from a map tab, German to English and English to German, and checks that the other language opens the same tab, that an unknown hash adds nothing to the link, and that a spot page's link carries no hash. For the first paint it holds `dashboard-switcher.js` back and checks that the map box is hidden and that the real tabs land exactly on the invisible placeholder rows (position and size within 0.5 px; the panel's left edge, top and width do not move) at 1440, 1024, 768 and 390 px; and that the statistics block carries no map data while the spot freshness and obstacle tabs still draw one marker per entry. For the line styles (WP2) it checks that the coverage data holds runs, one single-subpath 3 px dashed path and one white halo per uncovered run, a refit on zoom, the 8/6 SVG swatch, full-opacity purple and no navy casing on waterway freshness, the dark-amber and dash-dot swatches, and the 1.5 px navy outline on every marker and legend shape.

`dashboard-basemap.browser.spec.js` also checks the basemap place names: on the German page the city, town, water and country labels read `name:de` (and German names are drawn), on the English page `name_en`.

`dashboard-tabs.browser.spec.js` checks the data quality dashboard tabs in German and English: the ARIA tabs wiring (named tablist, tab ids, `aria-controls`, `aria-selected`, roving tabindex, the panel named after the selected tab, one map inside it); the keyboard (Tab reaches only the selected tab, the painted focus ring, Left and Right with wrap-around, `aria-orientation="vertical"` with Down and Up doing the same, Home and End, no selection, event or hash from the arrows, Enter and Space select with focus kept on the tab, Tab to the panel and on into the map, Shift+Tab back to the selected tab); the URL hash (`#gewaesserabdeckung` on load, the old English `#coverage` unknown, `replaceState` with `history.length` unchanged, reload, Back from another page, `hashchange` with a valid, unknown and empty hash, an unknown hash on load); the analytics (what Tinylytics would count: one `dashboard.switch` per user switch, none for the hash on load, `hashchange`, arrows or the selected tab); no cookies, `localStorage` or `sessionStorage`; no tabs without JavaScript; and no serious or critical axe-core violation on Statistics and on a map tab. For the side list (design option G) at 1440 (de and en), 1280, 1024, 768 and 390 px: the list 272 px wide and 32 px left of the panel from 992 px, stacked above it below; rows 52 or 48 px high and as wide as the list; the selected-state cues as computed on two tabs (6 px solid navy left border, weight 700, chevron visible; every other row no border, weight 400, chevron hidden; text 4.5:1 or more, bar 3:1 or more against the tint and the page); nothing moves on a switch; the map as wide as the panel with Leaflet's size matching its box, the same width on every map tab, and a first view showing all of Switzerland (zoom 8 at 1440, 7.75 at 1280, 7.5 at 1024, where the map is 984, 804 and 624 px wide); hover underlines with text at 4.5:1 or more; in emulated forced colours the selected row keeps its 6 px bar in the system Highlight colour, bold text and chevron; the focus ring (2 px, offset -2 px, inset band) on every row with no clipping ancestor; with the WCAG 1.4.12 text spacing every label fits and selecting moves no row; and at 320 px the tab list and panel fit the width.

`not-found-page.browser.spec.js` serves missing paths the way the Amplify `CustomRules` do (it reads them from `deploy/frontend-deploy.yaml`) and checks the 404 page in both languages and at several depths: HTTP 404, localised title and heading, the link to the locale's map, no CSP violation under the deployed policy, no map script or style, and existing pages and files still answered with 200.

`map-loading.browser.spec.js` holds the data tiles back with delayed routes and checks that the loading notice shows in a polite status region, goes once the data is in, moves no control, and that failing tiles turn into the failed note whose retry loads the map. On the data quality page it holds the scripts back: without a hash the map box and notice stay hidden (Statistics is the default); with a map tab in the hash the box and its notice show once the scripts run, and the notice goes when the basemap settles.

`filter-panel-fit.browser.spec.js` checks that at 200% zoom (640x400) and on a 1280x657 window every filter option can be scrolled to and used inside the map, and that on a phone the open panel is a bottom sheet of at most 55% of the window that leaves the filter button and search box in place, covers the zoom controls, and closes with its X and with Escape, returning focus to the filter button.

`search-results.browser.spec.js` answers the search API from the site's own spots JSON and checks the results pane: a plain list (no combobox or listbox), the keyboard (ArrowDown and Tab reach each result's "Auf der Karte zeigen" and "Weitere Details", the button opens the popup with focus on "Weitere Details", Escape steps back out), the Tab order with the pane open (search box, each result's two actions, the X, then the items list; Shift+Tab reverses), mouse selection and the details link, the pane widths beside the map (4 and 5 of 12 columns) and below it on a phone, the filters applied to the list, the phone rule shared with the filter sheet, and no serious or nested-interactive axe-core violation. It also checks that each close (a click on the X, Enter on the X, Escape in the pane, Escape in the input, and a tap on the X on a phone after the filter sheet) clears the search as the clear button does, focuses the empty input and leaves a reload empty, and that selecting a result and opening the phone filter sheet keep the search.

Only Jest runs in Amplify, so each of these browser behaviours also has a Jest guard of its rule where jsdom can check it (the touch target CSS: `touch-target-css.test.js`): `map-overlay-cascade.test.js` and `map-usability-look.test.js` resolve the CSS through `_tests/helpers/css-cascade.js`, `map-loading-scripts.test.js` runs the real map scripts, and `search-clear-on-close.test.js` the real search modules. Overlap, clipping and coverage, the real Tab traversal, axe-core and the 404 rules' file-first matching stay browser-only.

`privacy-storage.browser.spec.js` drives a whole session: it sets a view, filters, layers, a search and a popup, then checks they come back after a reload, after Back from a details page and after the details X (the search from the session cache, with no new request), that the logo starts fresh, and at the end that no cookie exists, `localStorage` is empty (old search cache entries are removed), only `pbhomeview:v2:*`, `pbsearch:v2:*` and `pbwelcome:v1:seen` keys are in `sessionStorage`, and no URL had a query or a hash.

`navbar-dropdown-keyboard.browser.spec.js` opens every header dropdown with Enter and walks it with ArrowDown, on desktop and in the collapsed mobile navbar, in German and English. Each keyboard-focused item must have the mouse-hover text colour and background (the current language keeps its blue background with white text), text contrast of at least 4.5:1, and the square two-tone ring with a band of at least 3:1 on the item. Mouse hover shows no ring, and holding Enter on a focused item does not change its look.

`detail-button-focus.browser.spec.js` tabs to every button in a spot, obstacle, notice and waterway details pane, on desktop and mobile. Each keyboard-focused button must show the popup action links' ring (navy outline, white inset shadow, radius 0), drawn inside it, not clipped, and visible on all four sides in a screenshot; after a mouse click there is no ring.

`detail-pages-c16-c28.browser.spec.js` checks two detail page fixes in a real browser. On a rejected spot's page the spot's own marker is drawn at the map centre, the no-entry checkbox is ticked, and unticking it removes that marker; on an accepted spot page and the home map the checkbox stays off. With the deployed Permissions-Policy (the spec reads it from `deploy/frontend-deploy.yaml`), the copy button changes its label to "Kopiert" (a failed copy: "Fehler", announced as "Kopieren fehlgeschlagen"; English: "Copied" / "Failed"), announces it in `#copy-status`, keeps exactly the same box in all three states in German and English (all three labels share one grid cell), restores after 1.5 s, makes no Clipboard API call and logs no clipboard warning. The same spec checks the ended notice box with a fixed browser clock (shown the day after the end date, hidden on the end date and the day before, build-time default without JavaScript). Jest guards: `detail-notes.test.js` (portage box states, spot page portage links, ended box markup, built copy labels in both languages, contrast of the three box variants, no `role="alert"`), `notice-ended.test.js` (decision, load-time run, scoping), `clipboard-feedback.test.js` (policy, feedback, edge cases), `no-entry-own-marker.test.js`; RSpec: `spec/plugins/portage_roles_spec.rb` (reverse index), `spec/plugins/portage_rows_template_spec.rb` (the two rows on a spot page, rendered with Liquid, including several obstacles per spot) and `spec/plugins/detail_note_templates_spec.rb` (portage box and ended box for every data case). The Liquid specs render the real template text, so a case the Contentful data does not contain (a spot with two obstacles, a notice ending today) is still tested.

`language-map-controls.browser.spec.js` reads every rendered title, aria-label, alt, placeholder and line of visible text on the German and English home map, a spot, an obstacle, a notice and the dashboards, and fails on a UI string of the other language. Leaflet writes its control strings at runtime, so only a browser sees them: it also checks the zoom button titles, the attribution link and the popup close button's name in both languages. Run against the build from before the language consistency work, every German page fails on "Zoom in", "Zoom out", "Toggle navigation" and "The Paddel Buch Logo".

`detail-pane-scroll.browser.spec.js` checks the wide-screen details layout and the unchanged stacked layout below 992px. On wide screens:

- the header fits in `$menu-height`;
- the map ends at the window bottom and the page never scrolls;
- the pane scrolls by mouse wheel and by keyboard focus while the map stays put;
- the X and Navigate buttons stay visible and clickable.

Run against the stylesheet from before the pane-scroll change, all 32 wide-screen cases fail and all 24 narrow cases pass.

## Property-Based Testing

The project uses property-based testing extensively to verify invariants that must hold across all possible inputs, rather than testing specific examples.

### Why Property-Based Tests?

The site processes ~2,000 Contentful entries across 13 content types, renders them in 2 locales, generates spatial tiles, and produces a JSON API. Traditional example-based tests can't cover the combinatorial space. Property-based tests generate random inputs and verify that invariants hold, catching edge cases that hand-written tests miss.

### Ruby: Rantly

Rantly generates random test data for RSpec tests. Example pattern:

```ruby
it "produces valid YAML for any spot data" do
  property_of {
    { 'slug' => string(:alpha, 10), 'name' => string(:alpha, 20), 'locale' => choose('de', 'en') }
  }.check(100) { |spot|
    # Assert invariant holds for all generated spots
    expect(spot['slug']).not_to be_empty
  }
end
```

### JavaScript: fast-check

fast-check generates random test data for Jest tests. Example pattern:

```javascript
const fc = require('fast-check');

test('filter engine never loses markers', () => {
  fc.assert(
    fc.property(
      fc.array(fc.record({ slug: fc.string(), spotType: fc.string() })),
      (markers) => {
        // Assert invariant: filtering and then clearing filters returns all markers
        const filtered = applyFilters(markers, someFilter);
        const restored = clearFilters(markers);
        expect(restored.length).toBe(markers.length);
      }
    )
  );
});
```

## Ruby Test Structure (spec/)

```
spec/
├── spec_helper.rb                          ← Test configuration and shared helpers
├── batch_fetcher_spec.rb                   ← BatchFetcher tests
├── batch_fetcher_properties_spec.rb        ← BatchFetcher property tests
├── cache_metadata_spec.rb                  ← CacheMetadata class tests
├── collection_generator_spec.rb            ← CollectionGenerator tests
├── plugins/portage_roles_spec.rb           ← Spot pages: obstacles they are the portage exit / re-entry of
├── plugins/portage_rows_template_spec.rb   ← The two portage rows of spot-detail-content.html, rendered with Liquid
├── plugins/detail_note_templates_spec.rb   ← Portage and ended boxes of the obstacle and notice includes, rendered with Liquid
├── contentful_fetcher_spec.rb              ← ContentfulFetcher tests
├── contentful_mappers_spec.rb              ← ContentfulMappers tests
├── contentful_sync_properties_spec.rb      ← Sync API property tests
├── delta_sync_properties_spec.rb           ← Delta sync merge property tests
├── data_compatibility_spec.rb              ← Data format compatibility tests
├── detail_close_btn_spec.rb                ← Detail close button tests
├── detail_close_btn_wiring_spec.rb         ← Detail close button wiring tests
├── env_loader_spec.rb                      ← EnvLoader tests
├── env_loader_search_spec.rb               ← EnvLoader search settings tests
├── i18n_key_parity_spec.rb                 ← de/en translation key parity
├── integration_spec.rb                     ← Cross-plugin integration tests
├── map_init_search_gating_spec.rb          ← Search box gating in map-init tests
├── notice_page_fixes_spec.rb               ← Notice page regression tests
├── notice_preservation_spec.rb             ← Notice rendering preservation tests
├── sitemap_generator_spec.rb               ← SitemapGenerator tests
├── sync_checker_spec.rb                    ← SyncChecker tests
├── scripts/
│   └── add_paddle_craft_type_references_integration_spec.rb ← Paddle craft migration script integration test
├── support/
│   └── cma_net_http_stub.rb                ← Contentful Management API Net::HTTP stub
├── layouts/
│   └── default_layout_spec.rb              ← Default layout tests
└── plugins/
    ├── api_generator_spec.rb               ← ApiGenerator core tests (includes spot tip type dimension and spot transform)
    ├── api_generator_api_structure_spec.rb  ← API output structure tests
    ├── api_generator_cache_spec.rb          ← API caching tests (includes the cache FORMAT marker)
    ├── api_generator_dimension_locale_spec.rb ← Dimension API files carry their own locale's text, legacy shape
    ├── api_generator_preservation_spec.rb   ← API backward compatibility tests
    ├── build_output_invariance_spec.rb      ← Build determinism tests
    ├── cache_metadata_hash_spec.rb          ← Content hash tests
    ├── collection_generator_cache_spec.rb   ← Collection caching tests
    ├── collection_precompute_spec.rb        ← Pre-computation tests (includes spot tip type resolution)
    ├── color_generator_spec.rb             ← ColorGenerator tests
    ├── contentful_fetcher_cache_spec.rb     ← Fetcher caching tests
    ├── favicon_generator_spec.rb            ← FaviconGenerator tests
    ├── frozen_string_literal_spec.rb        ← Ensures all plugins use frozen strings
    ├── generator_cache_spec.rb              ← GeneratorCache mixin tests
    ├── i18n_patch_spec.rb                   ← I18nPatch tests
    ├── language_consistency_spec.rb         ← Owner language rules: DD MMM YYYY filters, icon alts = _i18n, umlaut sort, meta description, no ß
    ├── locale_filter_spec.rb                ← LocaleFilter tests
    ├── parallel_build_spec.rb               ← Parallel build pipeline tests
    ├── pipeline_version_consistency_spec.rb  ← Version consistency tests
    ├── precompute_generator_spec.rb         ← PrecomputeGenerator tests (includes spotTipType dimension config)
    ├── precompute_i18n_labels_spec.rb       ← Filter and layer labels from _i18n, spotTypeNames from the type data, unreadable _i18n, umlaut-aware menus
    ├── script_safe_json_spec.rb             ← ScriptSafeJson escaping tests
    ├── spot_tip_type_mapper_spec.rb         ← Spot tip type mapper property tests
    ├── dashboard_metrics_generator_spec.rb  ← DashboardMetricsGenerator tests (incl. segments joined into runs)
    ├── dashboard_metrics_generator_property_spec.rb ← Dashboard metrics property tests
    ├── statistics_metrics_generator_spec.rb ← StatisticsMetricsGenerator tests (incl. no duplicated map data)
    ├── tile_generator_cache_spec.rb         ← Tile caching tests
    ├── tile_generator_geo_spec.rb           ← Tile geometry tests
    ├── tile_generator_spatial_spec.rb       ← Spatial tiling correctness tests
    └── waterway_filters_spec.rb             ← WaterwayFilters tests
```

## JavaScript Test Structure (_tests/)

```
_tests/
├── globalSetup.js                          ← Runs before all tests: ensures vendor assets exist
├── date-utils.test.js                      ← Date utility tests (root level, legacy)
├── html-utils.test.js                      ← HTML utility tests (root level, legacy)
├── browser/                                ← Playwright, local only (npm run test:browser)
│   ├── dashboard-basemap.browser.spec.js   ← MapLibre 6 dashboard basemap loads under the deployed CSP (needs tiles.openfreemap.org)
│   ├── dashboard-tabs.browser.spec.js      ← Dashboard tabs (de, en): ARIA tabs, keys, URL hash, analytics once per switch, no storage, no-JS, axe-core
│   ├── dashboard-data-quality.browser.spec.js ← Dashboard improvements under the deployed CSP (de, en, phone): legend counts, named chart images, shares sum to 100
│   ├── detail-button-focus.browser.spec.js ← Details pane buttons show the site focus ring from the keyboard only
│   ├── detail-pages-c16-c28.browser.spec.js ← Rejected spot's own marker; ended notice box; copy feedback under the deployed Permissions-Policy
│   ├── detail-pane-scroll.browser.spec.js  ← Details pane scrolls on wide screens, stacked layout unchanged
│   ├── filter-panel-fit.browser.spec.js    ← Filter panel fits at 200% zoom and short windows; phone bottom sheet
│   ├── map-keyboard.browser.spec.js        ← Tab count to search/filter, skip links, markers-in-view list, Escape, axe-core
│   ├── home-welcome.browser.spec.js        ← Home welcome card and legend chip (C06): copy, once per session, storage, focus, axe
│   ├── map-keyboard-hint.browser.spec.js   ← Keyboard hint position on every map type, panel and pane open
│   ├── map-loading.browser.spec.js         ← Loading notice with the data held back; failed tiles and retry
│   ├── map-overlay-layout.browser.spec.js  ← Every overlay against its anchor; no overlap, clipping or covering
│   ├── navbar-dropdown-keyboard.browser.spec.js ← Keyboard-focused dropdown items look like hover, readable, with a ring
│   ├── not-found-page.browser.spec.js      ← 404 page under the Amplify rules and the deployed CSP, de and en
│   ├── privacy-storage.browser.spec.js     ← Home map state round trip; no cookie, localStorage, query or hash
│   ├── search-results.browser.spec.js      ← Results pane: list, keys, Tab order, close clears the search, axe-core
│   └── site-from-disk.js                   ← Serves _site/ to the browser, blocks other origins, can send the deployed CSP, applies the 404 rules
├── helpers/
│   ├── css-cascade.js                      ← Resolves which CSS declaration wins at a given window size
│   ├── detail-page-dom.js                  ← jsdom page built from the real details layouts + includes
│   └── search-page.js                      ← jsdom home search box and results pane wired as on the page (clear-on-close tests)
├── fixtures/
│   ├── application.baseline.css            ← Baseline stylesheet for CSS tests
│   └── map-overlay-anchors.json            ← Where each map overlay belongs (docs/frontend.md, "Map overlay layout")
├── unit/
│   ├── ascii-compliance.test.js            ← ASCII-only character compliance tests
│   ├── copy-vendor-assets.test.js          ← Vendor asset copy script tests
│   ├── craft-icon-assets.test.js           ← Craft icon asset tests
│   ├── craft-type-display-structure.test.js ← Craft type display structure tests
│   ├── css-cascade-helper.test.js          ← Cascade resolver rules (media, specificity, shorthands, `pseudo` option)
│   ├── custom-build-image-*.test.js        ← Custom build image consistency tests (6 files)
│   ├── dashboard-chart-text.test.js        ← Chart numbers as text: largest-remainder shares sum to 100, legend counts and zero states on all five tabs, canvas role and name, bar labels, tooltip
│   ├── dashboard-coverage.test.js          ← Coverage dashboard unit tests
│   ├── dashboard-csp.test.js               ← CSP configuration unit tests
│   ├── dashboard-data.test.js              ← Dashboard data parsing unit tests
│   ├── dashboard-first-paint.test.js       ← First paint: placeholder tab row replaced, map box hidden on Statistics and shown for a map tab or map hash
│   ├── dashboard-freshness.test.js         ← Freshness dashboard unit tests
│   ├── dashboard-wording.test.js           ← Dashboard wording (de, en): no field names or HTML, what age and coverage mean, the no-entry note, sentence case, the Statistics notes
│   ├── dashboard-line-styles.test.js       ← Dashboard lines and markers (WP2): fit rule, dash per zoom, dash-dot, drawn length as Leaflet draws it, halo pane, refit on zoomend, styles per category (synthetic Mittel and Veraltet), SVG swatches without style attributes, navy marker outlines
│   ├── dashboard-hash-ids.test.js          ← German tab hash ids on the real modules: each lower-case ASCII and unique, round trip, old English ids unknown, analytics keep the module id
│   ├── dashboard-language-links.test.js    ← Language links follow a valid tab hash (load, tab switch, hashchange), nothing for an invalid hash or on other pages
│   ├── dashboard-map.test.js               ← Dashboard map unit tests
│   ├── dashboard-maps-wp4.test.js          ← Dashboard maps: waterways one named list entry each, 50 cap, popup values and waterway links, no inline styles, obstacle status, first view fits Switzerland once (also at the narrower map beside the tab list), German basemap names
│   ├── dashboard-markers-a11y.test.js      ← Dashboard markers: not tab stops, named with their value, listed; single-link popups, h2 titles
│   ├── dashboard-switcher.test.js          ← Dashboard switcher unit tests
│   ├── dashboard-switcher-tabs.test.js     ← Dashboard tabs: ARIA wiring, aria-orientation vertical, Up/Down and Left/Right (manual activation), tab markup and placeholder parity, URL hash and hashchange, replaceState, dashboard.switch only on a user switch, no storage, the no-JS template
│   ├── dashboard-tabs-side-list.test.js    ← Dashboard tabs side list (option G) CSS contract: 992 px breakpoint, 6 px border bar, bold, chevron, row separators, forced-colors Highlight, bold reserve, colour variables
│   ├── date-utils.test.js                  ← Date formatting unit tests
│   ├── detail-button-focus.test.js         ← Details pane and dashboard switcher buttons resolve to the popup action ring on :focus-visible
│   ├── detail-notes.test.js                ← Portage box, spot page portage links, ended box, copy labels (built de/en), box colours and contrast, no role="alert"
│   ├── notice-ended.test.js                ← Ended notice decision from the end date, load-time run, root scoping
│   ├── clipboard-feedback.test.js          ← Copy feedback: policy-blocked path, label, announcement, restore, edge cases
│   ├── no-entry-own-marker.test.js         ← No-entry layer on only for a rejected spot page
│   ├── detail-pane-scroll.test.js          ← Wide-screen pane scroll rules in the compiled CSS
│   ├── download-google-fonts.test.js       ← Font download script tests
│   ├── dual-export.test.js                 ← Browser/CommonJS dual export tests
│   ├── filter-panel-toggles.test.js        ← Filter panel UI tests
│   ├── filter-system.test.js               ← Filter engine unit tests
│   ├── geojson-utils.test.js               ← GeoJSON utility tests
│   ├── header-dropdown-focus.test.js       ← Dropdown item focus = hover look, ring, .active and :active kept
│   ├── home-map-restore.test.js            ← Home map view restore tests
│   ├── home-view-memory.test.js            ← Home view memory tests
│   ├── home-welcome.test.js                ← Home welcome card and legend chip (C06): storage, focus, panels, legend icons
│   ├── home-view-memory-source-guard.test.js ← Home view memory and search cache source guard (privacy)
│   ├── no-cookies.test.js                  ← No served script sets a cookie
│   ├── amplify-not-found-rules.test.js     ← Amplify 404 rules and the 404 page
│   ├── map-loading.test.js                 ← Map loading notice and failed-tile retry
│   ├── map-loading-scripts.test.js         ← Loading notice through the real map-data-init.js and dashboard-map.js; restore events
│   ├── map-overlay-cascade.test.js         ← CSS contract and z-index of every map overlay, through the cascade
│   ├── map-usability-look.test.js          ← Results pane header like the details pane; 404 page styles
│   ├── filter-panel-sheet.test.js          ← Filter panel phone sheet and its CSS
│   ├── search-clear-on-close.test.js       ← Closing the results pane clears the search like the clear button
│   ├── search-results.test.js              ← Search results pane, list keyboard and Tab order
│   ├── search-session-state.test.js        ← Search cache in sessionStorage, restoreQuery
│   ├── jest-config.test.js                 ← Jest configuration tests
│   ├── map-a11y.test.js                    ← Popup focus, Escape (popups and filter panel), map focus ring class, hint, keyboard zoom
│   ├── map-a11y-templates.test.js          ← Map regions, #map-a11y-config block and fallbacks, script order, popup include markup
│   ├── map-a11y-wiring.test.js             ← paddelbuch-map.js and dashboard-map.js wire keyboard access onto real maps
│   ├── map-data-init-isolation.test.js     ← Map data init isolation tests
│   ├── map-focus-rings.test.js             ← Map control, popup, items list, skip link and header focus rings in the compiled CSS
│   ├── maplibre-loader.test.js             ← MapLibre 6 module, worker and bridge wiring; the only ES module
│   ├── marker-click-event-fix-exploratory.test.js ← Marker click event exploratory test
│   ├── markers-in-view.test.js             ← One marker per spot, not tab stops, named; items list cap, popup focus, Escape
│   ├── language-built-site.test.js         ← Built _site/ scan: no other-language UI text, ß, forbidden terms or other date formats (skipped without a build)
│   ├── language-consistency.test.js        ← Owner language rules in the sources; client fallback strings equal _i18n
│   ├── language-switcher.test.js           ← Header language switcher: aria-label from nav.language_current, aria-current on the active language (source and built site)
│   ├── map-controls-localised.test.js      ← zoomControlOptions, localizeAttribution, localizePopupClose and the two map modules pass page-language strings to Leaflet
│   ├── owner-wording.test.js               ← Every string PR #190 and #192 reworded, pinned in both locales (_tests/fixtures/owner-wording.json); "280 m"
│   ├── spot-icon-include.test.js           ← spot-icon.html fallback: slug -> icon -> spot_icons.* key, owner wording
│   ├── spot-popup-configured-names.test.js ← getSpotTypeName: page type names over the table; other locale, blank, malformed block
│   ├── touch-target-css.test.js            ← C42 CSS through the cascade: ::after hit areas, phone popup padding, 16px search text; dashboard tab hit areas (N22)
│   ├── markers-in-view-filters.test.js     ← Items list follows filters, search, zoom 12, notice dates and the rejected layer
│   ├── paddelbuch-map-initial-view.test.js ← Map initial view tests
│   ├── pre-push-hook.test.js               ← Pre-push hook and pre-push-checks.sh structure
│   ├── scss-compile-parity.test.js         ← SCSS compile parity tests
│   ├── search-box-visibility.test.js       ← Search box visibility tests
│   ├── search-connector-deferral.test.js   ← Search connector deferral tests
│   ├── search-event-analytics.test.js      ← Search analytics event tests
│   ├── search-limit-bound.test.js          ← Search limit bound tests
│   ├── search-limit-transparency.test.js   ← Search limit transparency tests
│   ├── search-no-matches.test.js           ← Search no-match state tests
│   ├── search-resilience.test.js           ← Search error resilience tests
│   ├── search-unconfigured.test.js         ← Search unconfigured state tests
│   ├── semantic-search.test.js             ← Semantic search client tests
│   ├── skip-links.test.js                  ← Skip link include and skip-links.js focus
│   ├── spatial-utils.test.js               ← Spatial utility tests
│   ├── spot-navigate-button-colours.test.js ← Spot navigate button colour tests
│   ├── spot-popup-utils.test.js            ← Spot popup rendering tests
│   ├── statistics-chartjs-no-inline-source.test.js ← No inline styles in JS source
│   ├── statistics-chartjs-scss.test.js     ← SCSS component structure tests
│   ├── statistics-chartjs-vendor.test.js   ← Vendor dependency and load order tests
│   ├── tinylytics-beacon.test.js           ← Tinylytics beacon tests
│   └── tinylytics-event-tracking.test.js   ← Tinylytics event tracking tests
├── property/
│   ├── amplify-no-version-managers.property.test.js  ← Verifies no rvm/nvm in amplify.yml
│   ├── api-data-sorting.property.test.js             ← API output sorting invariants
│   ├── coordinate-validity.property.test.js          ← Coordinate validity
│   ├── craft-*.property.test.js                      ← Craft filter, label, icon and display rules (5 files)
│   ├── css-cascade-helper.property.test.js           ← Cascade resolver metamorphic properties
│   ├── dashboard-i18n.property.test.js               ← Dashboard translation key completeness
│   ├── detail-pane-scroll.property.test.js           ← Details pane scrolls on wide screens, stacked layout unchanged
│   ├── dashboard-switcher-*.property.test.js         ← Dashboard switcher invariants (3 files)
│   ├── data-loading-idempotence.property.test.js     ← Data loading is idempotent
│   ├── date-locale-formatting.property.test.js       ← Date format matches locale
│   ├── event-notice-*.property.test.js               ← Event notice rendering (4 files)
│   ├── filter-engine-*.property.test.js              ← Filter logic invariants (4 files)
│   ├── filter-panel-rendering.property.test.js       ← Filter panel rendering
│   ├── filter-rejected-spots-exclusion.property.test.js ← Rejected spots excluded
│   ├── geo-constants-parity.property.test.js         ← Geo constants parity
│   ├── home-view-*.property.test.js                  ← Home map state and privacy (2 files)
│   ├── map-loading.property.test.js                  ← Map loading reducer
│   ├── search-clear-on-close.property.test.js        ← Box empty and search filter gone exactly after a close
│   ├── search-results.property.test.js               ← Results membership, keyboard steps and Tab order
│   ├── layer-*.property.test.js                      ← Layer control and styles (3 files)
│   ├── layout-cdn-free.property.test.js              ← No CDN URLs in layouts
│   ├── locale-filtering.property.test.js             ← Locale filter correctness
│   ├── map-a11y.property.test.js                     ← Popup focus target, opener resolution, map keyboard focus class, hint placement, zoom keys
│   ├── map-layers-*.property.test.js                 ← Map layer invariants (3 files)
│   ├── marker-registry-*.property.test.js            ← Marker deduplication (2 files)
│   ├── markers-in-view.property.test.js              ← One marker per spot, nearest-first selection, labels, skip links, membership, tab position
│   ├── obstacle-*.property.test.js                   ← Obstacle rendering (4 files)
│   ├── paddle-craft-migration-rules.property.test.js ← Paddle craft migration rules
│   ├── protected-area-popup.property.test.js         ← Protected area popups
│   ├── rejected-spot.property.test.js                ← Rejected spot handling
│   ├── spot-freshness-*.property.test.js             ← Spot freshness dashboard invariants (8 files)
│   ├── spot-*.property.test.js                       ← Spot rendering (4 files)
│   ├── spot-tip-banner-rendering.property.test.js    ← Spot tip banner rendering completeness
│   ├── spot-tip-composite-marker.property.test.js    ← SVG halo Composite_Icon (beads/glyphs, CSP-clean, colour, layout, a11y)
│   ├── spot-tip-filter-match.property.test.js        ← Spot tip filter match function correctness
│   ├── spot-tip-modifier-config.property.test.js     ← TIP_MODIFIER_CONFIG shape (glyph + colour, no offsets)
│   ├── search-notice-placement.property.test.js      ← Search notice tab position after the clear button
│   ├── search-payload-robustness.property.test.js    ← Search payload robustness
│   ├── semantic-search-and-logic.property.test.js    ← Semantic search AND logic
│   ├── statistics-chartjs-*.property.test.js         ← Statistics Chart.js invariants (8 files)
│   ├── statistics-dashboard-craft-icons.property.test.js ← Statistics dashboard craft icons
│   ├── tile-coverage.property.test.js                ← Tile grid covers Switzerland
│   ├── tinylytics-*.property.test.js                 ← Tinylytics beacon and event tracking (3 files)
│   ├── url-pattern-generation.property.test.js       ← URL pattern correctness
│   ├── vendor-css-paths.property.test.js             ← Vendor CSS path correctness
│   ├── viewport-data-loading.property.test.js        ← Viewport-based loading
│   ├── waterway-*.property.test.js                   ← Waterway rendering (3 files)
│   └── zoom-layer-visibility.property.test.js        ← Zoom-based layer visibility
└── integration/
    └── marker-filtering.integration.test.js  ← Marker filtering integration test
```

## Python Tests (tests/)

| File | Purpose |
|------|---------|
| `test_csp_inline_scripts.py` | Verifies no inline scripts exist in HTML output (Content Security Policy compliance) |
| `test_preservation.py` | Verifies that build output preserves expected structure and content |

These tests run against the built `_site/` directory and verify properties of the final HTML output.

## Global Setup

The `_tests/globalSetup.js` file runs before any Jest test. It ensures vendor assets (Bootstrap, Leaflet) and Google Fonts are available by running the copy and download scripts if the files don't exist. This means tests can run without a prior `npm run copy-assets` / `npm run download-fonts`.

## Writing New Tests

### For a new Jekyll plugin

1. Create `spec/plugins/your_plugin_spec.rb`
2. Use the existing spec files as templates for mocking `site` and `site.data`
3. Include property-based tests with Rantly for any logic that processes variable data
4. Run with: `source /opt/homebrew/share/chruby/chruby.sh && chruby ruby-4.0.9 && bundle exec rspec spec/plugins/your_plugin_spec.rb`

### For a new JavaScript module

1. Create `_tests/unit/your-module.test.js` for unit tests
2. Create `_tests/property/your-module.property.test.js` for property-based tests
3. Use `jest-environment-jsdom` if the module interacts with the DOM (set `@jest-environment jsdom` at the top of the file)
4. Run with: `npm test -- --testPathPatterns=your-module`

### For a CSS layout behaviour

jsdom has no layout engine and ignores `@media`, so it cannot tell which style wins at a given window width. `_tests/helpers/css-cascade.js` does that for the compiled stylesheet. It handles `@media` conditions, specificity, `!important`, source order, and the common shorthands. `_tests/helpers/detail-page-dom.js` builds a jsdom page from the real layout files, so the tests see the classes and nesting a built page has. `_tests/property/detail-pane-scroll.property.test.js` shows the pattern: resolve properties on real elements across generated window sizes and assert the invariant.

`_tests/unit/map-overlay-cascade.test.js` uses the same resolver on a real Leaflet map (Leaflet's and the locate control's stylesheets, then the compiled application CSS). It checks the positioning contract of every overlay in the anchors fixture: position, offsets, the corner layout and the z-index order. A rule change that would move an overlay therefore fails in the Amplify-run Jest suite, even though the browser spec runs only locally.

What this cannot check is anything that depends on rendered sizes. For example, the header must not render taller than `$menu-height`, otherwise the details page scrolls by the difference. That kind of behaviour belongs in the local Playwright tests (see Browser Tests above).

The resolver throws on media features it does not support. If a new kind of `@media` query is added to the stylesheet, extend `featureMatches` and its unit tests.

### Test naming conventions

- Ruby: `*_spec.rb`
- JS unit: `*.test.js`
- JS property: `*.property.test.js`
- JS exploration/preservation: `*.exploration.test.js`, `*.preservation.test.js`

## Language Tests

The owner's language rules and the glossary are in `docs/glossary.md`. These suites check them:

- `_tests/unit/language-consistency.test.js` (Jest, sources): no `ß` in `_i18n`, templates or script strings (also written as `\u00df`); no `Veranstaltungshinweis` or bare `Event Notice`; `DD MMM YYYY` from `date-utils.js`, the notice popup and every date a template prints; no `Intl` or `toLocale*` formatting, and `.` decimals in the dashboard popups; the popup, search and dashboard fallback strings equal `_i18n`; the C37 template fixes.
- `_tests/unit/language-built-site.test.js` (Jest, built site): scans every page of `_site/`. A German page must carry no English UI string, an English page no German one (an `_i18n` value of the other locale that no value of the page locale shares, minus the proper names in `NAME_ALLOW_LIST`), and no `ß`, forbidden term or other date format. A hit whose text is in the Contentful data (`_data/*.yml`) is printed as a Contentful issue and does not fail; those are fixed in Contentful. Amplify runs it after the build; locally it checks the last build (`npm test` runs before the pre-push build) and is skipped without one.
- `_tests/browser/language-map-controls.browser.spec.js` (Playwright): the runtime Leaflet controls, see above.
- `_tests/unit/owner-wording.test.js` (Jest): every `_i18n` string that the language review added or reworded, pinned in both locales in `_tests/fixtures/owner-wording.json`. Changing one on purpose means changing the fixture in the same commit.
- `_tests/unit/map-controls-localised.test.js` (Jest): runs the control helpers of `map-a11y.js` against real Leaflet, and `paddelbuch-map.js` and `dashboard-map.js` against a recording Leaflet, for German and English.
- `_tests/unit/spot-icon-include.test.js`, `_tests/unit/language-switcher.test.js` and `_tests/unit/spot-popup-configured-names.test.js` (Jest): the spot icon alt texts of the template, the header language marker (also on every built page) and the spot type names of the popups.
- `spec/plugins/language_consistency_spec.rb`, `spec/plugins/precompute_i18n_labels_spec.rb` and `spec/plugins/api_generator_dimension_locale_spec.rb` (RSpec).

The helpers are `_tests/helpers/language-rules.js` (rules, month names, the other-language string sets) and `_tests/helpers/built-page-strings.js` (the user-facing strings of a built page).

## CI Integration

Tests run during the Amplify build in the build phase (`npm test` in `amplify.yml`). RSpec, pytest and the Playwright browser tests are not part of the Amplify build; the [pre-push check](#pre-push-check) runs them locally before each push.
