# Frontend Guide

Paddel Buch's frontend is vanilla JavaScript with no build toolchain (no Webpack, no Babel, no framework). Scripts are loaded via `<script>` tags in Jekyll layouts and communicate through global functions and the DOM.

## Vendor Assets

Third-party libraries are installed via npm but served locally (no CDN dependencies at runtime):

| Library | Version | Purpose |
|---------|---------|---------|
| Bootstrap | 5.3.x | CSS framework and JS components |
| Leaflet | 1.9.x | Interactive map rendering |
| Leaflet.locatecontrol | 0.90.x | "Locate me" button on the map |
| MapLibre GL JS | 6.x | Vector tile rendering for dashboard maps (Positron basemap). ES module only; see "MapLibre loading" below |
| @maplibre/maplibre-gl-leaflet | 0.1.x | Bridge plugin to use MapLibre GL layers inside Leaflet maps |
| Chart.js | 4.6.x | Canvas-based chart rendering for statistics dashboards |

### Asset Pipeline

Two Node.js scripts manage vendor assets during the build:

- `scripts/copy-vendor-assets.js` — Copies Bootstrap JS, Leaflet JS/CSS/images, Leaflet.locatecontrol, MapLibre GL (module and worker, as `maplibre-gl.esm.js` and `maplibre-gl-worker.esm.js`), the Leaflet MapLibre bridge and Chart.js to `assets/js/vendor/` and `assets/css/vendor/`

### MapLibre loading

MapLibre GL JS 6 is published only as ES modules, while the rest of the frontend, including the Leaflet bridge, uses globals. `assets/js/maplibre-loader.js` is the one ES module in the site's own code and joins the two. The default layout loads it with `<script type="module">`, and it:

1. imports `vendor/maplibre-gl.esm.js` and points MapLibre's worker at `vendor/maplibre-gl-worker.esm.js` (same origin, so `worker-src 'self'` covers it);
2. sets `window.maplibregl`, which the bridge's wrapper reads once when it loads;
3. imports the bridge, which adds `L.maplibreGL`;
4. sets `window.PaddelbuchMaplibreReady` and fires `paddelbuch:maplibre-ready` on `window`.

The vendor copies use a `.js` extension so every host serves them with a JavaScript MIME type; module scripts and module workers refuse anything else. Module scripts run after the page is parsed, so `dashboard-map.js` creates the Leaflet map at once and adds the basemap when MapLibre is ready. The basemap draws in Leaflet's tile pane, below the dashboards' layers, so adding it later does not change what covers what.
- `scripts/download-google-fonts.js` — Downloads Google Fonts (Fredoka, Quicksand) as self-hosted woff2 files and generates `assets/css/vendor/fonts.css`

Both run during the Amplify preBuild phase (`npm run copy-assets` and `npm run download-fonts`). For local development, run them after `npm install`:

```bash
npm run download-fonts
npm run copy-assets
```

## JavaScript Modules

All modules live in `assets/js/`. They are plain scripts that attach functions to the global scope or operate on DOM elements.

### Map Core

| Module | Purpose |
|--------|---------|
| `paddelbuch-map.js` | Creates the Leaflet map instance, sets Swiss bounds, adds tile layer and locate control. Accepts an optional `{ initialView }` that only the homepage passes |
| `home-view-memory.js` | Keeps the home map's state (view, filters, layers, search term, open popup) in this tab's `sessionStorage` and restores it after a reload, Back or the details close button. See "Home map state (sessionStorage only)" below |
| `map-loading.js` | The loading notice on every map: shown from the first paint until the first view has loaded, then a slow or failed note with a retry button. See "Map loading notice" below |
| `map-data-init.js` | Orchestrates layer creation, tile-based data loading, filter setup (including `spotTipType` match function), and layer control |
| `data-loader.js` | Fetches spatial tile JSON files based on the current map viewport |
| `spatial-utils.js` | GeoJSON geometry utilities (centroid calculation, bounds checking) |
| `map-a11y.js` | Keyboard access shared by every map: moves the control container before the panes in the DOM (tab order only), names markers (`nameMarker`, templates from `_includes/map-a11y-config.html`), moves focus into a popup opened from the keyboard, and closes it with Escape, returning focus to the opener; zooms the focused map with `+` / `-` on any keyboard layout. See "Keyboard and screen-reader access" below |
| `markers-in-view.js` | The keyboard path to the map's selectable items: a list of the named spots, event notices and obstacles in the map view, hidden until it has keyboard focus |
| `skip-links.js` | Moves focus to the target of the skip links in `_includes/skip-links.html` |
| `home-welcome.js` | The home welcome card with the map legend on the first home view of a tab session, then the "Legende" chip that brings the card back (the legend sheet on phones). See "Home welcome card and legend chip" below |

### Filtering System

| Module | Purpose |
|--------|---------|
| `filter-engine.js` | Core filter logic: multi-dimension AND filtering across spot type, paddle craft type, spot tip type, and semantic search |
| `filter-panel.js` | Renders the filter toggle UI panel and handles user interactions; a bottom sheet with its own close button on phones. See "Filter panel size and phone sheet" below |
| `semantic-search.js` | Free-text semantic search over spots, expressed as a filter dimension so it AND-combines with the checkbox dimensions. See "Semantic Search" below |
| `search-results.js` | The search results pane on the home map: a plain list, two tab stops per result, arrow keys and the Tab order while open. See "Search results pane" below |
| `layer-control.js` | Custom Leaflet control for toggling map layers, includes date-based event notice filtering and the SVG halo Composite_Icon builder for spots with tip types |
| `zoom-layer-manager.js` | Shows/hides detail layers (obstacles, protected areas) based on zoom level (threshold: zoom 12) |

### Popups and Markers

| Module | Purpose |
|--------|---------|
| `spot-popup.js` | Generates HTML for spot marker popups. Spot type names come from the spot type data (`spotTypeNames` in `#layer-control-config`, the names the detail pages show); its own table is the fallback. Its labels are tested copies of `_i18n` |
| `obstacle-popup.js` | Generates HTML for obstacle marker popups (labels: tested copies of `_i18n`) |
| `event-notice-popup.js` | Generates HTML for waterway event notice popups (labels: tested copies of `_i18n`; dates `DD MMM YYYY`) |
| `marker-registry.js` | Deduplicates markers by slug, manages marker add/remove lifecycle |
| `marker-styles.js` | Defines Leaflet icon styles per spot type (entry/exit, entry-only, etc.), the tip modifier configuration (`TIP_MODIFIER_CONFIG`), and the SVG Composite_Icon builder (`buildTipModifierSvg`) plus the palette colour resolver (`resolveTipColor`) |
| `layer-styles.js` | Defines colours and styles for GeoJSON layers (obstacles, protected areas, notices) |

### Utilities

| Module | Purpose |
|--------|---------|
| `date-utils.js` | Date formatting in the site's one format, `DD MMM YYYY` (`08 Mär 2026` / `08 Mar 2026`); `formatDateTime` adds `HH:MM`. See `docs/glossary.md` |
| `html-utils.js` | HTML escaping and sanitisation helpers |
| `color-vars.js` | Reads CSS custom properties set by the `ColorGenerator` Jekyll plugin |
| `locale-filter.js` | Client-side locale detection from the URL path |
| `clipboard.js` | Copy-to-clipboard for GPS coordinates and addresses. Skips the async Clipboard API when the Permissions-Policy blocks `clipboard-write`, changes the button label for 1.5 s and announces the result in `#copy-status` (see `copy-btn-label.html`) |

### Detail Page Maps

| Module | Purpose |
|--------|---------|
| `spot-map.js` | Map for spot detail pages (single marker) |
| `waterway-map.js` | Map for waterway detail pages (GeoJSON geometry) |
| `obstacle-map.js` | Map for obstacle detail pages (geometry + portage route) |
| `notice-map.js` | Map for event notice detail pages (affected area) |
| `notice-ended.js` | Shows or hides the "ended" box on a notice page from its `data-end-date` and the visitor's local date (see `detail-note.html`) |
| `home-map.js` | Main homepage map with all layers |

### Data Quality Dashboards

| Module | Purpose |
|--------|---------|
| `dashboard-data.js` | Parses JSON data blocks embedded in the page for dashboard consumption |
| `dashboard-map.js` | Creates the shared Leaflet map for dashboard views, adding the Positron vector basemap (via MapLibre GL) once `maplibre-loader.js` is ready |
| `maplibre-loader.js` | ES module: loads MapLibre GL 6 and the Leaflet bridge, exposes `window.maplibregl`, fires `paddelbuch:maplibre-ready` |
| `dashboard-switcher.js` | ARIA tab list built from `PaddelbuchDashboardRegistry` (each dashboard module pushes itself there); activates one dashboard at a time, shows or hides the shared map and content containers, and keeps the selected tab in the URL hash (see "Dashboard tabs" below) |
| `coverage-dashboard.js` | Waterway coverage dashboard: renders covered (solid) and uncovered (dashed) runs on a map |
| `freshness-dashboard.js` | Waterway freshness dashboard: renders waterways in a line pattern and colour per median spot age category |
| `spot-freshness-dashboard.js` | Spot freshness dashboard: Chart.js horizontal stacked bar + map markers with SVG shapes per age category |
| `statistics-dashboard.js` | Statistics dashboard: Chart.js horizontal bar charts for spot types, obstacles, protected areas, craft types |
| `obstacle-portage-dashboard.js` | Obstacle portage routes dashboard: renders portage route data on a map |
| `dashboard-chart-text.js` | Shared by the five dashboards: shares that add up to 100 %, legend counts, chart names and tooltip options (see "Chart numbers as text" below) |
| `dashboard-line-styles.js` | Shared by the coverage and waterway freshness dashboards: line patterns fitted per line and zoom, white halos, SVG legend swatches (see "Dashboard line styles and marker outlines" below) |

#### Dashboard tabs

The five dashboards on `/offene-daten/datenqualitaet/` are tabs in the WAI-ARIA APG "Tabs" pattern with manual activation:

- `#dashboard-switcher` stays empty in the HTML; `dashboard-switcher.js` fills it with a `div role="tablist"` named by the switcher's `data-tabs-label` (`dashboards.tabs_label`, "Dashboards" in both languages) and one `button role="tab"` per registered dashboard, with the id `dashboard-tab-<dashboard id>`.
- All dashboards render into the same title, description, legend, map and content containers, so the page has one tab panel: `#dashboard-panel` wraps them and gets `role="tabpanel"` and `tabindex="0"`. Every tab's `aria-controls` points to it and its `aria-labelledby` follows the selected tab, so its name is the tab's name; its first content is the dashboard's `h2`. The map exists once.
- The selected tab has `aria-selected="true"` (which the styles key on) and the `active` class; the others `aria-selected="false"`.
- Look (design option G, owner approval 19 Dec 2026, A11y finding F2): the tab list is a vertical side list. From 992 px it is a 272 px column left of the panel (`.dashboard-layout`, a CSS grid with a 32 px gap; the panel's title, description and map sit to its right), rows at least 52 px high. Below 992 px the same list is stacked above the panel as five full-width rows of at least 48 px. 992 px is the site's map breakpoint and where Bootstrap's container grows from 720 to 960 px; beside the list the map is 984 px wide at 1440, 804 px at 1280 and 624 px at 1024 and 992, while at 991 px it would be 384 px, too narrow for the map and its 544 px keyboard hint. Unselected rows: navy text, normal weight, no fill, a 1 px tint separator; hover adds an underline only (navy on white, 15.99:1; the old lighter hover fill left white text at 4.22:1). The selected row has three cues that are not colour alone: a 6 px navy (`$dashboard-tab-bar`) left bar drawn as a border, so it survives forced colours; bold text; and a chevron SVG pointing at the panel (right beside it, down above it). Its tint (`$dashboard-tab-tint` = `$secondary-blue-20`, #ebecf0 over white) is a supporting cue; navy is 13.54:1 on it. The bar replaces 6 px of the 20 px left padding, so the text does not move. Each label has a hidden bold copy (`data-label`, drawn by `::after` with an empty alternative text, so it is not in the name) in the same grid cell, so selecting never re-wraps a label or moves a row. In forced colours the bar takes the system `Highlight` colour; bold and the chevron (`currentColor`) stay. Square corners; the focus ring is `focus-ring-inset`, inside the row.
- Keyboard: only the selected tab is in the Tab order. The tab list has `aria-orientation="vertical"` at every width (the list is vertical in both layouts): Down and Up move focus between the tabs and wrap round, and Right and Left do the same (as before; harmless). Home and End go to the first and last; Home and End go to the first and last; Enter, Space or a click selects. While the arrows move focus inside the tab list, the Tab stop moves with it, so Tab from there goes to the panel; when focus leaves the tab list, the stop is back on the selected tab. Focus stays on the tab after a switch. The panel is the next Tab stop after the tab list (it draws a 2 px `$focus-ring-outer` outline outside itself on keyboard focus), then the map's own stops.
- Manual, not automatic, activation: selecting a map tab draws hundreds of layers (about 70 to 140 ms per tab measured on an M4 laptop, more on a phone), and selecting on every arrow press would redraw the map and send an analytics event for each tab passed on the way.
- The selected tab is in the URL hash, so a reload, Back from a details page and a shared link open the same tab. The hash ids are German, like every URL segment of the site, and the same in both languages (owner request, 19 Dec 2026): `#statistiken`, `#einstiegsort-aktualitaet`, `#gewaesseraktualitaet`, `#gewaesserabdeckung`, `#hindernis-portage` (lower-case ASCII, ae/oe/ue as in the slugs). Each dashboard module carries its own in a `hash` field; the module `id` (`statistics`, `spot-freshness`, `freshness`, `coverage`, `obstacle-portage`) stays the analytics value, the tab's DOM id (`dashboard-tab-<id>`) and the CSS hooks, so analytics series continue unchanged. A dashboard without `hash` uses its id. On load a hash with one of these ids selects that tab; any other hash (or none) opens Statistics and is left as it is. A user switch writes the hash with `history.replaceState`, so it adds no history entry. The English ids used before the German ones were never released, so they are unknown hashes now and open Statistics. On `hashchange` a valid id selects that tab and an empty hash Statistics; any other hash changes nothing. This is the one exception to "no state in URLs": the owner ruled (19 Dec 2026) that a dashboard tab reveals nothing about the visitor. Tinylytics page views and events therefore carry the hash in `location.href`, which tells only which dashboard tab was open. Visitor choices (filters, search, map view) still never go in a URL. Nothing goes in cookies or storage.
- Language switch keeps the tab: the header's language links (`_includes/header.html`, the ones with `data-tinylytics-event="language.switch"`) are built without a hash. On this page only, `dashboard-switcher.js` `syncLanguageLinks()` sets their hash to the URL hash when it is a valid tab id and removes it otherwise: on load, after every tab switch (`replaceState` fires no `hashchange`) and on `hashchange`. The ids are the same in both languages, so the other language opens the same tab. The href itself holds the hash, so a middle click or "open in new tab" works too; the `language.switch` analytics attributes are unchanged. Other pages do not load the switcher, so their language links never carry a hash. Without JavaScript the links open the first tab.
- Analytics: `dashboard.switch` (value: the dashboard id) is sent through `PaddelbuchTinylyticsBeacon.dispatch` once per user switch. The tab buttons carry no `data-tinylytics-event`, so a click on the selected tab sends nothing, and selecting from the hash on load or on `hashchange` sends nothing.
- First paint (UX finding N10): the scripts run only after the whole document, about 0.9 MB of JSON data blocks, has loaded. Until then the page shows what Statistics, the default tab, will show. `#dashboard-map` is rendered with the `hidden` attribute, so neither the map box nor its loading notice appears on the map-less Statistics tab; `dashboard-switcher.js` removes the attribute when a map tab is selected, by click or by the hash on load (then the notice shows until the basemap is ready). `#dashboard-switcher` holds an invisible copy of the tab list (`.dashboard-switcher-placeholder`, `aria-hidden="true"`, `visibility: hidden`): one `span.dashboard-switcher-btn` per dashboard with the same inner markup as the real tab (label, `data-label` copy, chevron) and the same names in registry order, so it takes exactly the space of the real tabs in both languages and at every width (the 272 px column beside the panel, or five stacked rows). `buildTabs()` replaces it, so nothing below moves.
- Without JavaScript the page shows the heading, the description and the empty, invisible tab list space; no tabs and no map box.
- Touch targets: every tab is a full-width row at least 52 px (beside the panel) or 48 px (stacked) high with no gap to the next, so each row is its own hit area; the earlier `::after` that grew the hit areas into the gaps is gone.

#### Chart numbers as text

Every number a dashboard chart shows is also in text, so no number depends on hovering or tapping a segment (UX findings C29, C33, N23). `dashboard-chart-text.js` (`PaddelbuchDashboardChartText`, loaded after Chart.js and before the dashboard modules) does this for all five tabs:

- Legend counts: every legend entry ends with its count in a `.dashboard-legend-count` span: "Ein- und Ausstieg: 447" on Statistics, with a colon straight after the label (the chart name has the same "Name: count" parts); count and share on the map tabs, with km for the waterway tabs ("Unbekannt 52 (70%)", "Abgedeckt (innerhalb 5 km) 1732 km (60%)"). Empty categories show "0" or "0 (0%)", and the 1 to 7 px slivers of the protected-area bar ("Teleskizone 2") can be read in the legend.
- Shares: `shares()` rounds by largest remainder, so the parts add up to exactly 100 % in the legend, the chart name and the labels drawn inside the bar (the portage bar was 70 + 24 + 5 = 99 %; it is now 70 + 24 + 6).
- Chart names: every chart canvas has `role="img"` and an `aria-label` with the title, the total and every part, for example "Hindernisse, 74 insgesamt: Unbekannt 52, Portage-Route verfügbar 18, Keine Portage-Route verfügbar 4". The pattern is `dashboards.chart_summary` in `_i18n`, passed in the `#dashboard-chart-i18n` JSON block.
- Tooltip: 14 px text, square corners, and a white box with a navy border and navy text (`$chart-tooltip-*` in `_paddelbuch_colours.scss`). Against every segment colour the white fill or the navy border reaches at least 4.2:1, so the box no longer merges with the dark first segment (Chart.js's default dark box was 1.45:1 there). The segment colours are unchanged.

#### Dashboard line styles and marker outlines

The map lines and markers do not rest on colour alone (UX findings C30, S-DQ-17; the owner's pick "set 1b", calibrated in the WP2 dash lab on 19 Dec 2026). `dashboard-line-styles.js` (`PaddelbuchDashboardLineStyles`, loaded before the coverage and freshness modules) draws every line 3 px wide with butt caps, round joins, `smoothFactor: 2` and `noClip: true`:

| Tab | Category | Line | Colour |
|---|---|---|---|
| Gewässerabdeckung | Abgedeckt | solid | `$green-1` |
| Gewässerabdeckung | Nicht abgedeckt | dash 6/4 at zoom 7, 7/5 at zoom 8, 8/6 from zoom 9 | `$danger-red` |
| Gewässeraktualität | Aktuell | solid | `$green-1` |
| Gewässeraktualität | Mittel | long dash 20/4 | `$warning-yellow-dark` (`#b07a00`) |
| Gewässeraktualität | Veraltet | dash-dot: butt dash 10, gap 4, a round 3 px dot, gap 4 | `$danger-red` |
| Gewässeraktualität | Keine Einstiegsorte | the Nicht abgedeckt dash, at full opacity | `$purple-1` |

- Runs: `dashboard_metrics_generator.rb` joins consecutive segments of one class that share a vertex into one line of the `MultiLineString` (also across a waterway's parts and through a lake ring's start), so each run is one SVG path. As 2-point lines (11,857 before, 181 runs now) SVG restarted the dash at every vertex and the dashed line read as solid.
- Fit: the pattern is in screen pixels and is fitted to each line at every zoom (`refit` on `zoomend`), so an open line starts and ends with a full dash and a closed ring is filled with whole periods (no seam). A line shorter than a dash plus a period draws dash, gap, dash in thirds (Mittel: two long dashes with a narrow gap); under 6 px it is solid. The drawn length is computed as Leaflet draws the path: projected, rounded, simplified with the smoothFactor. `noClip` keeps the whole path, so the fit does not change on pan.
- Dash-dot: two paths per Veraltet line at the same scale: the butt dash with a long gap (2 × 4 + 3 px), and a round-capped 0.01 px dash centred in that gap. Lines too short for one whole period draw the dash rule without the dot. In tight bends the gaps can close and the dot merge into its dash (the lab measured this; the owner chose the pattern knowing it).
- Halo: a 6 px white line (`$dashboard-line-halo`) under every patterned line, in its own pane (`dashboardLineHalo`, z-index 399, below the overlay pane) so it never cuts another line; each gap then shows white (red on white 6.26:1). No line has a dark casing.
- Lakes on Gewässeraktualität keep their light fill (`fillOpacity` 0.25, 0.1375 without spots) as a separate layer without a stroke; the ring is drawn as a patterned line.
- Mittel uses `$warning-yellow-dark` for the line and its legend swatch (3.35:1 on the land colour; `$warning-yellow` is 1.62:1). The bar chart and the popup swatch keep `$warning-yellow`.
- Legend swatches are 50 x 14 px inline SVGs (`swatch()`) drawing the zoom-9 pattern fitted to 50 px, with presentation attributes only: the CSP blocks style attributes. The class names (`dashboard-legend-swatch--covered`, `--uncovered`, `--fresh`, `--aging`, `--stale`, `--no-data`) are unchanged.
- Markers on Einstiegsort-Aktualität and Hindernisse, their legend shapes and the obstacle popup shape have a 1.5 px `$dashboard-marker-outline` (`$swisscanoe-blue`, `#1b1e43`) outline instead of 1 px white: 14.36:1 on the map, 8.85:1 on the amber fill. Fill colours and the 14 px size are unchanged; the triangle's joins are round, so its corners stay inside the icon.

#### Dashboard maps

What each item on a dashboard map means is in its name and popup (UX findings C34, S-DQ-05, S-DQ-15, NEW-1, C35):

- Keyboard items list: each waterway on the coverage and waterway freshness tabs is named with `PaddelbuchMapA11y.nameMarker`, so `markers-in-view.js` lists it ("Gewässer: Reuss, 60% abgedeckt", "Gewässer: Reuss, Median-Alter 0.2 Jahre", "Gewässer: Limmat, keine Einstiegsorte"; `dashboards.coverage.marker_label`, `dashboards.freshness.marker_label*`). On coverage, a waterway's covered and uncovered runs (with the halos under the uncovered ones) are lines in one `L.featureGroup` with one popup and one name, as are a waterway's lines and lake fill on waterway freshness, so the waterway is one entry, listed while either part is in view. With about 111 waterways in view at the national zoom the list shows the 50 nearest the centre and says so. Obstacles are named with their portage status ("Hindernis: Staudamm Aare, Portage unbekannt"; `dashboards.obstacle_portage.marker_label`, `status_unknown`).
- Popups: coverage shows the spot count, the covered length and share ("Abgedeckt: 12.3 km von 20.5 km (60%)", `popup_covered`) and "Weitere Details" to `/gewaesser/<slug>/` (`/en/gewaesser/<slug>/` in English); waterway freshness gets the same link; obstacle popups show the portage status with its map shape above the name, as spot freshness popups show the age.
- No inline styles: the waterway freshness popup's colour swatch is a class (`.dashboard-popup-icon--fresh`, `--aging`, `--stale`, `--no-data` in `_dashboard-legend.scss`), chosen by matching the waterway's colour against `PaddelbuchColors`. The inline `style="background:..."` it had was blocked by `style-src 'self'`, so the swatch was blank and every popup logged a CSP error.
- First view on small screens: `dashboard-map.js` `frameOnFirstShow()`, called by the switcher after `invalidateSize()` whenever a map tab is shown, fits the view to Switzerland the first time a map tab is shown, but only when the first view (zoom 8) does not already show all of it. Beside the side list of tabs the map is narrower: at 1440 px (984 px map) zoom 8 shows all of Switzerland and stays; at 1280 px (804 px) it fits at zoom 7.75 and at 1024 px (624 px) at 7.5; on a 390 px phone the map fits at zoom 6.75 (the minimum zoom and the zoom snap, 0.25, follow on that screen). The max bounds then grow by half of Switzerland's size on each side: at the fitted zoom the view is as large as the usual bounds, so without that room a popup near the edge could not auto-pan into view (`map-overlay-layout.browser.spec.js` caught it at 200% zoom). It never runs again, so a visitor's own pan and zoom stay across tabs.
- Basemap place names in the page language: the Positron style labels with `coalesce(name_en, name)`. On the German page `localizeLabels()` rewrites those label expressions, when the style loads, to read `name:de`, then `name_de`, then the local `name` ("Genf", "Mailand", "Schweiz"); road shields are left alone and the English page keeps the style as it is. This is only `setLayoutProperty` on the style already loaded from tiles.openfreemap.org, so the CSP is unchanged. Known limit: some German names from OpenStreetMap outside Switzerland use `ß` ("Straßburg"); MapLibre expressions cannot replace characters, so those stay as the data has them.

#### What the numbers mean

The dashboards say in words what they count (UX findings C32, S-DQ-10 to 13; the copy is in `_i18n` under `dashboards.*` and pinned in `owner-wording.json`):

- Statistics: under the source and licence counters a note defines "Einträge" (spots, obstacles, protected areas, waterways and waterway event notices) with the section's total (`statistics.entries_note`, `%{total}`); under the paddle craft figures a note says one spot can suit several paddle craft types, so the counts overlap (`statistics.paddle_craft_note`). Both render as `p.statistics-section-note`, directly under the section title and above the figures.
- Freshness: both freshness tabs say that the age of an entry is the time since it was last changed, whatever the change. It is read from Contentful's `sys.updatedAt`, so a bulk wording edit makes every edited entry fresh again; the page says so in plain words and does not show the field name. Spot freshness also says that Orte ohne Zutritt are not on its map, which is why it counts fewer spots than Statistics.
- Coverage: the description states the rule: a stretch counts as covered when a spot is within 5 km of it, and the bar shows the share of the total length.

## Keyboard and screen-reader access

Every marker is created with `keyboard: false`, so markers are not tab stops (there are about 600 on the home map), and gets an accessible name from its data, for example "Einstiegsort: Bootsrampe Speck, Nur Einstieg" (`map.marker_*` keys in `_i18n`). There is no marker clustering; each spot stays its own marker.

Keyboard and screen-reader users reach the map's items through the markers-in-view list (`markers-in-view.js`, labelled "Einträge im Kartenausschnitt" / "Items in map view"). It lists every named, popup-bearing layer that is on the map and inside the view: spot and event-notice markers and obstacles, each named type first ("Hindernis: Aarberg Stauwehr"). Membership is read from the map itself, so every filter applies by construction: filter dimensions and search (the filter engine adds and removes spot markers), the layer toggles, the zoom-12 rule for obstacles, notice dates and the rejected-spots toggle. On the data quality dashboards the waterways are listed too, one entry per waterway ("Gewässer: Reuss, 60% abgedeckt", "Gewässer: Reuss, Median-Alter 0.2 Jahre"; see "Dashboard maps"). Protected areas, portage routes and notice areas are not named, so they are not listed. Lines and polygons are ordered by their point nearest the map centre.

The list sits in Leaflet's control container right after the top-left corner, so it is the tab stop after the search box (after the search results pane's stops while that pane is open; see below), or after the filter button without search, or first in the map on dashboards. It carries Bootstrap's `.visually-hidden-focusable` and shows only while it has focus. Collapsed it is one tab stop naming the count; expanded it lists up to 50 items nearest the map centre, across all types. An entry does what a click on the item does; focus then moves to the popup's primary action ("Weitere Details"), and Escape brings it back to the entry. The list refreshes on `moveend`, `zoomend` and layer changes (debounced), which covers filters, toggles and search results.

Focus moves into a popup only after keyboard input. A popup opened by mouse or touch leaves focus where it was, so mouse and touch users see no focus ring.

Closing the popup with its x button from the keyboard (Enter on the focused x) returns focus to the opener, as Escape does. Leaflet keeps a closing popup in the DOM for 200 ms while it fades, so when `popupclose` fires focus is still on the x and not on `<body>`; `map-a11y.js` therefore also restores focus when it sits inside the closing popup's element, but only after keyboard input. A close by mouse or touch, or a click elsewhere on the map, leaves focus where it is. The code is shared, so home, detail-page and dashboard maps all get this.

Escape closes what is open, innermost first: inside a popup it closes the popup and returns focus to the element that opened it (`map-a11y.js`); inside the expanded items list it collapses the list and focuses its toggle (`markers-in-view.js`); inside the open filter panel it collapses the panel and focuses the filter button (`filter-panel.js`); anywhere in the results pane, and in the search input, it closes the pane, clears the search and focuses the empty input (`search-results.js`, `semantic-search.js`; see "Search results pane").

The search input is a plain search field; the results pane is a plain list (`ul role="list"`), not a listbox, so each entry can hold two real tab stops: a button "Auf der Karte anzeigen" / "Show on map" and a link "Weitere Details" / "More details" to the details page (both `aria-describedby` the spot name). The button centres the map on the spot, zooming in to at least the marker-click zoom (default + 3, `paddelbuchHomeTargetZoom`), and opens its popup through the marker's own click path, so focus moves to the popup's "Weitere Details" after keyboard input, and Escape there returns to the button. ArrowDown in the input focuses the first result's button (ArrowUp the last one's) and reopens a closed pane; in the pane ArrowDown and ArrowUp move between the results' buttons, Home and End go to the first and last, and ArrowUp from the first returns to the input. Enter in the input opens the first result.

Tab order on home: skip link, header, the map itself, filter button, search input, clear button (when there is text), the search notice's button (while shown), then, while the results pane is open, each result's button and link in result order and the pane's X, then the items-in-view list, locate, zoom and attribution. The pane sits after the map in the DOM, so `search-results.js` applies this order with a capture-phase Tab handler (`tabOrder`): it moves the pane's stops to just before the items-in-view toggle, leaves every step the browser would take anyway to the browser, and goes round to the first stop instead of visiting the pane again after the map. Closed or suspended, the pane is out of the Tab order and the items list follows the search box again.

Each popup action is a single `a.popup-btn` link that carries its own `data-tinylytics-event` (no `<button><a>` nesting), so it is one tab stop. Popup titles are `h2` elements styled with Bootstrap's `.h1` (`<h2 class="h1">`), so they look as before.

The map itself is a tab stop (Leaflet's keyboard handler: arrow keys pan, Esc closes a popup). `+` / `-` zoom one level, read from the typed character (`event.key`: `+` or `=` in, `-` or `_` out, numpad included), so they work on every layout, including Swiss keyboards where `+` is Shift+1; Shift does not change the step, and with Ctrl, Meta or Alt held the key is left to the browser. `map-a11y.js` turns off Leaflet's own keyCode-based zoom keys per map (`disableLeafletZoomKeys`) because Leaflet 1.9 misses Swiss `+`, zooms 3 levels with Shift and zooms out on the `6` key. While the map has keyboard focus, `map-a11y.js` sets `.pb-map-keyboard-focus` on the container, which draws a square two-tone ring inside the map edge and shows a short keyboard hint (`map.keyboard_hint` in `_i18n`) in the top-left corner below the controls (on dashboards, which have none, in the corner itself). The home map's corner is a wrapping flex row and, with the filter panel, spans the map's height, so it packs its lines at the top (`align-content: flex-start` in `_search-box.scss`); without that the hint drops to the middle of the map. While the filter panel is open on screens 768px and wider, the hint sits beside it at the top (right of the panel, or right of the search box on home), because the open panel can fill the map's height; on phones it stays below the controls, above the bottom sheet. The container's `aria-describedby` points at the hint, so screen readers read it once when the map gets focus; it is not a tab stop and not a live region. A mouse click shows neither (Leaflet focuses the container on mousedown, so `:focus-visible` is not used for this).

Keyboard focus rings on the map controls, the items list, popup actions and the popup close button use the same two tones (`$focus-ring-outer`, `$focus-ring-inner` in `_paddelbuch_colours.scss`), drawn inside the element with square corners so overflowing containers cannot clip them (`_sass/components/_a11y.scss`). The details page buttons (close X, Navigate, Copy) and the dashboard switcher buttons draw the same ring: all of them include the `focus-ring-inset` mixin (`_sass/util/_focus-ring.scss`) under `:focus-visible`. A popup opened from the keyboard focuses its primary action ("Weitere Details"); spot popups put that link first in the DOM, then "Navigieren zu", while keeping the visual order. The search box's central notice sits right after the clear button in the tab order while shown.

Header dropdown items use them too (`_sass/components/_header.scss`): on keyboard focus an item keeps the mouse-hover look (navy text on Bootstrap's light hover background) with the two-tone ring inside it, bands swapped (white at the edge against the navy menu, navy inside against the light item). The current language item keeps its blue background and white text.

Skip links (`_includes/skip-links.html`) are the first tab stops: "Zur Suche springen" on home (when search is enabled) and "Zu den Details springen" on detail pages. Maps carry `role="region"` with a localised label (`map.home_map_label`, `map.dashboard_map_label` and the existing detail page labels). Header focus uses `$header-focus-ring` on `:focus-visible` only: the logo and top-level nav links, and the skip link, which draws it outside itself because the two-tone ring would merge with its navy border and white fill. The search box's clear button has a single square `$focus-ring-outer` outline, like the input around it (`_search-box.scss`).

### Touch targets and the language marker

The map controls are drawn smaller than a fingertip (zoom and locate 30x30 px, the filter button 34x34 px, popup actions about 25 px high), so each has a transparent `::after` hit area instead of a bigger drawing. Size, borders and focus rings are unchanged. An area only grows away from a neighbouring control, so no tap lands on the wrong one:

| Control | Hit area grows (px past the drawn edge) | Where |
|---|---|---|
| Filter button (collapsed panel) | 6 on every side (46x46) | `_filter-panel.scss`; the collapsed panel is `overflow: visible`, the open one clips and gets no extra area |
| Locate | 14 up, 7 left and right | `_map.scss` |
| Zoom + | 10 up (the gap to locate), 7 left and right | `_map.scss` |
| Zoom - | 10 down, 7 left and right | `_map.scss` |
| Popup actions, phones only (up to 767.98 px) | 9 up and down (about 43 px high) | `_map.scss` |
| Data quality dashboard tabs | none needed: full-width rows of at least 52 px (48 px stacked), no gaps | `_dashboard-switcher.scss`; see "Dashboard tabs" |

The popup content clips at its padding edge (`overflow: auto`), so on phones its 13 px vertical margin is split into 4 px margin plus 9 px padding. The popup keeps its size and the buttons their place, and the padding is room for the hit areas. The zoom + and - buttons reach 40 px high, not 44, because the neighbours leave 10 px.

On phones the search input is 16 px, so iOS Safari does not zoom the page when it gets focus; on wider screens it stays 14.4 px. The input's height is fixed at 36 px, so it stays aligned with the filter button (same top, same height, 10 px apart).

`_tests/unit/touch-target-css.test.js` pins the CSS behind the table (Jest, so Amplify runs it); `_tests/browser/touch-targets.browser.spec.js` measures the real hit areas.

The language switcher in the header keeps its visible text ("Sprache" / "Language"). Its accessible name is `nav.language_current` ("Sprache: Deutsch" / "Language: English", set as `aria-label`), and the active language item carries `aria-current="true"`. `_tests/browser/touch-targets.browser.spec.js` checks all of this at 1280x800, 768x1024 and 390x844.

### Adding keyboard access to a map

Every map page does three things. `_tests/unit/map-a11y-templates.test.js` checks the first two, `_tests/unit/map-a11y-wiring.test.js` the third:

1. includes `_includes/map-a11y-config.html` (marker names, list labels and the hint as JSON; `map-init.html`, `detail-map-layers.html` and `offene-daten/datenqualitaet.html` do this);
2. loads `map-a11y.js` and `markers-in-view.js` before the script that creates the map;
3. creates the map with `paddelbuch-map.js` or `dashboard-map.js`, which call `PaddelbuchMapA11y.moveControlsFirst`, `PaddelbuchMapA11y.attachKeyboard` and `PaddelbuchMarkersInView.attach`. Without the two modules the map still works, without keyboard access.

`map-a11y.js` keeps its own copy of the strings (`DEFAULT_STRINGS`) for a page without the config block. A test requires it to equal `_i18n`, so change both together.

#### Map controls in the page language

Leaflet and the locate plugin write English titles and labels unless they are given others. The same `#map-a11y-config` block carries their strings from `_i18n` (`map.zoom_in`, `map.zoom_out`, `map.popup_close`, `map.locate_title`, `map.locate_outside`, `map.improve_map`, `map.leaflet_title`, `map.osm_contributors`), and `map-a11y.js` applies them:

- `zoomControlOptions(position)`: options for `L.control.zoom` with `zoomInTitle` / `zoomOutTitle` (Leaflet uses them as `title` and `aria-label`). `paddelbuch-map.js` always adds its own zoom control with these options instead of Leaflet's default one; `dashboard-map.js` does the same.
- `localizeAttribution(control)`: replaces the title of the attribution prefix link ("A JavaScript library for interactive maps").
- The `popupopen` handler of `attachKeyboard` names each popup's close button (`map.popup_close`; Leaflet says "Close popup").
- The tile layer attribution link ("Karte verbessern" / "Improve this map"), the dashboard's OpenStreetMap credit and the locate control's title and out-of-bounds message use the same strings.

`_tests/browser/language-map-controls.browser.spec.js` reads the rendered controls on German and English maps and fails on a string of the other language.

Rules for new map UI:

- Mouse and touch users must see no change. Keyboard-only styles go under `:focus-visible` or `.pb-map-keyboard-focus`, and focus moves only after keyboard input, always with `preventScroll`.
- A new marker is created with `keyboard: false` and named with `PaddelbuchMapA11y.nameMarker`, so it is listed in the items list instead of being a tab stop.
- A new focusable control on a map or details pane takes the site ring with `@include focus-ring-inset;` under `:focus-visible` (`@use "../util/focus-ring" as *;`). Its colours come from `$focus-ring-outer` and `$focus-ring-inner` in `_paddelbuch_colours.scss`.

## Spot layers on a rejected spot's page

The no-entry layer (`layerGroups.noEntry`, "Ort ohne Zutritt" in the filter panel) is off on every map by default. The one exception is the details page of a rejected spot (`"isRejected": true` in `#map-config`): `layer-control.js` adds the layer to the map at load, so the page shows its own marker, and `map-data-init.js` ticks the filter panel checkbox from the layer's state (`map.hasLayer`). The home map and all other pages keep the default.

## Map Initialisation Flow

On the homepage, the map initialisation follows this sequence:

1. `home-map.js` asks `home-view-memory.js` whether to restore (after a reload, Back / Forward, or a details page's close button). If so and the saved view is valid, `paddelbuch-map.js` creates the Leaflet map at that view; otherwise at the default view. It attaches the loading notice (`map-loading.js`). Either way it adds Swiss bounds, the tile layer and the locate control, then wires keyboard access (`map-a11y.js`, `markers-in-view.js`; see "Keyboard and screen-reader access"), and `home-map.js` then wires details links to save the view
2. `map-data-init.js` reads the `mapDataConfig` JSON (injected by `PrecomputeGenerator`) and:
   - Creates Leaflet layer groups for each data layer (spots by type, obstacles, protected areas, notices)
   - Initialises the `data-loader` with the tile index URL
   - Sets up the `filter-engine` with dimension configs (spot type, paddle craft type)
   - Creates the `filter-panel` UI
   - Attaches the `layer-control` with toggle checkboxes
   - Registers the `zoom-layer-manager` to show detail layers at zoom ≥ 12
   - Fires `pbcontrolsready` on the map once the filter panel and search box exist (the state restore applies filters, layers and the search term then) and `pbdataloaded` once the first view's data is on the map (the restore reopens the popup). The loading notice's `data` part completes then, or fails when a data tile failed
3. On map move/zoom, `data-loader.js` calculates which tiles overlap the viewport, fetches any unfetched tiles, and passes the data to marker creation functions
4. `marker-registry.js` deduplicates markers (same slug = same marker) and adds them to the appropriate layer group
5. `filter-engine.js` applies active filters by showing/hiding markers based on their spot type, paddle craft type, and spot tip type attributes

## Marker tip modifiers (the Composite_Icon)

Spots that carry one or more advisory tips are drawn with a **Composite_Icon**: a single
inline `<svg>` Leaflet `DivIcon` that composes the base marker pin with an open **Halo**
(a horseshoe arc hugging the pin head from shoulder to shoulder, open at the bottom so the
neck stays clear) and one **Bead** per tip, each Bead carrying the tip's glyph (a green leaf
for the Eco tip, a navy cross for the Swiss Canoe tip). This redesign superseded the earlier
floating corner-disc badges, which obscured the pin head and relied on CSP-blocked inline
`style` offsets.

Key pieces:

- **`marker-styles.js` — `TIP_MODIFIER_CONFIG`** is the single authoritative map from each
  tip slug to its glyph asset and colour. Each entry is
  `{ glyphUrl, colorKey, colorFallback }` — no per-tip position/size offsets (Bead and Halo
  geometry is computed from the number and order of applicable tips, not stored per tip).
  - `glyphUrl` points at `assets/images/markers/tip-modifier-{slug}.svg` (glyph only,
    transparent background — the Bead disc is drawn by the SVG, not the asset).
  - `colorKey` indexes `window.PaddelbuchColors` (the palette single source of truth generated
    from `_sass/settings/_paddelbuch_colours.scss`; the generator emits camelCase keys, so
    `$green-1` → `green1` and `$swisscanoe-blue` → `swisscanoeBlue`).
  - `colorFallback` mirrors the palette token as a hard-coded hex so the marker still renders
    in the correct colour if the palette is unavailable.
- **`marker-styles.js` — `resolveTipColor(cfg)`** resolves `PaddelbuchColors[cfg.colorKey]`,
  falling back to `cfg.colorFallback`.
- **`marker-styles.js` — `buildTipModifierSvg(baseIconUrl, tipSlugs, ariaLabel)`** builds the
  Composite_Icon markup. It filters the slugs to those with a config entry (unknown slugs are
  skipped), caps at two tips (a bounded, documented fallback with a single extension point for
  a future 3+ layout), and positions every part with SVG geometry and presentation attributes
  only — **no inline `style`** — so it is CSP-clean. It also sets `role="img"` and an escaped
  `aria-label`. `getCompositeIconSizing()` derives the `DivIcon` `iconSize`/`iconAnchor`/
  `popupAnchor` from the geometry and scale so a tipped pin renders at the same on-screen size
  as a standard marker and stays anchored at the pin tip.
- **`layer-control.js` — `createCompositeIcon(baseIconUrl, tipSlugs, ariaLabel)`** wraps the
  markup from `buildTipModifierSvg` in an `L.divIcon` (`className: 'composite-marker-icon'`),
  returning `null` when no tips apply so `addSpotMarker` falls back to the standard icon.
  `addSpotMarker` builds the localised accessible label from `spot.name` plus the localised tip
  names (sourced from build-time config via `layer-control-config`, not hard-coded in JS).

The approved visual specification (exact geometry, sizing, and colours) lives in the reference
mockup [`marker-modifier-mockups.html`](../.kiro/specs/spot-tip-marker-redesign/reference/marker-modifier-mockups.html)
(symbols `m-opt3b`, `m-opt3b-1tip`, `m-opt3b-rest`) — open it directly in a browser. It is the
visual source of truth for the marker tip design; the geometry constants are held in
`COMPOSITE_GEOMETRY` in `marker-styles.js`. Sizes are tuned for on-map legibility: the pin
head is a circle at (26,26) r25, the Halo is a larger concentric open ring (r34) leaving a
clear gap around the head, and the Beads sit just beyond the halo's outer edge (~42 from the
head centre) so their inner edge reads clearly without covering the pin icon.

The same Bead glyphs are surfaced in the Filter_Panel "Spot Tips" section: each tip option
renders the glyph inside a **filter bead** (a white disc with a coloured border matching the
tip palette — `.filter-icon-bead` / `.filter-icon-bead--{slug}`), mirroring the map markers.
The glyph path and bead class are attached to the `spotTipType` dimension options in
`precompute_generator.rb` (kept in sync with `TIP_MODIFIER_CONFIG`); the synthetic
`__no_tips__` option carries no icon.

## Includes

### spot-tip-banners.html

The `_includes/spot-tip-banners.html` partial renders advisory tip banners on spot detail pages. For each spot tip type associated with a spot, it renders a Bootstrap alert with:
- A CSS class `alert-spot-tip-{slug}` for per-type styling
- An SVG icon from `assets/images/tips/tip-banner-{slug}.svg`
- The localised tip type name
- The rich text description (when present)

Included conditionally in `_layouts/spot.html` when `page.spot_tip_types` is non-empty. The banners are static advice, not alerts: they have no `role="alert"` (C28), so screen readers do not announce them when the page loads.

The warning box of a rejected spot (`rejected-spot-content.html`) follows the same rule.

### detail-note.html

The `_includes/detail-note.html` partial renders the note box at the top of the obstacle and notice details panes. It is built like the tip banners (`alert`, icon, medium-weight title, smaller text, square corners; the styles are in `_sass/components/_detail-note.scss`) but is a note, not an alert: `role="note"`, never `role="alert"` (C28), so screen readers do not announce it as urgent when the page loads. The icon is an inline Bootstrap Icons SVG (`aria-hidden`; the title and text carry the meaning), a triangle for "portage not possible", a question-mark circle for "portage unknown" and a circle-i for the ended notice. The box is `display: flex` on its own class, not Bootstrap's `.d-flex`, so the `hidden` attribute works.

The rejected-spot box (`_includes/rejected-spot-content.html`, "Ort ohne Zutritt") uses `.alert-no-entry` in the same SCSS file. It shares the danger colours of the "portage not possible" note through the `detail-note-danger-colours` mixin: `$danger-red` (#c40200, the no-entry map marker colour) for the border, a light red background and dark red icon and text (7.6:1). It keeps Bootstrap's alert layout but sets `border-radius: 0`, so the box is square like the other detail-page banners (`_tests/unit/detail-banner-square-corners.test.js` fails for any rounded banner).

- Parameters: `variant` (`danger`, `warning` or `info`), `title`, `text` (both already translated) and optional `attrs` (extra attributes for the box).
- **Portage box (C16, `obstacle-detail-content.html`).** Shown only when `isPortagePossible` is `false` (variant `danger`, the red of "without portage" on the statistics charts) or missing (variant `warning`, the yellow of "unknown" there; icon, title and text use a dark amber of the same hue, 5.7:1 on the box background, because the yellow itself is too light for text). When it is `true`, nothing is added: the portage route section already implies it. There is no table row for it. Text: "An diesem Hindernis ist keine Portage möglich." / "Portage is not possible at this obstacle." and "Ob eine Portage möglich ist, ist nicht bekannt." / "It is not known whether portage is possible."
- **Ended box (C24, `notice-detail-content.html`).** Variant `info`. Shown only when the notice has ended: its end date is before today, and the end date itself still counts as active. A notice without an end date never shows it. There is no table row for it. The site only rebuilds when content changes, so the build writes the result as the no-JS default (`hidden` when the notice is still active at build time), and `assets/js/notice-ended.js` decides again in the browser from the box's `data-end-date`, using the visitor's local date. **Ended notices are kept on purpose:** shared links keep working and the history stays available, so their pages are not removed, redirected or set to `noindex`; the box is the whole fix. Ended notices are already left off the maps (`layer-control.js` skips them), which is correct, and the notice popup is unchanged.

### copy-btn-label.html

The label of the Copy buttons on spot pages (C26). It writes the three texts `clipboard.js` swaps between (`actions.copy`, `actions.copied`, `actions.copy_failed`) as three spans (the failed span also carries `data-announce`, the fuller text from `actions.copy_failed_announce`, which is what the live region announces), so the script has no strings of its own. `clipboard.js` sets `data-copy-state="copied"` or `"failed"` on the button for 1.5 s and the Sass in `_spot-details.scss` shows the matching span. All three spans share one grid cell, so the button keeps the width of the longest one and does not change size in any state. The same text goes into the polite status region `#copy-status` (written once in `spot-detail-content.html`). Before using the async Clipboard API the script asks `document.permissionsPolicy.allowsFeature('clipboard-write')` (`featurePolicy` in older browsers); the deployed Permissions-Policy blocks it, so the script goes straight to the `execCommand('copy')` fallback and logs no console warning. The Permissions-Policy itself is not changed.

### detail-close-btn.html

The `_includes/detail-close-btn.html` partial renders the X at the top right of every details pane (spot, waterway, obstacle and notice layouts). It is a plain link to the locale's home page (`/` or `/en/`), so it works without JavaScript, and it loads `home-view-memory.js`.

- Parameter `page_type`: one of `spot`, `waterway`, `obstacle`, `notice`. Any other value renders nothing.
- Parameter `variant`: `"inline"` renders the bare link (`spot.html` puts it at the right of the spot type row); `"title"` wraps it in a `.detail-close-slot` with Bootstrap's `.h1` class, one title line tall, for the title containers of the other three layouts.
- Requires the caller to have included `locale-prefix.html` first.
- Carries `data-tinylytics-event="detail.close"` with the page type as the value, written at build time.
- Placement: the X sits at the top right of every pane. On spot pages it is in the type row (absolutely positioned, so the icon and label do not move), and the Navigate button is in the title row, which wraps the title beside it. On waterway, obstacle and notice pages it is at the right of the title row, centred on the title's first line; the title reserves room for it and wraps before reaching it, and the title's underline still spans the full pane width.

### skip-links.html

The `_includes/skip-links.html` partial, included first in `<body>` by `_layouts/default.html`, renders one skip link with Bootstrap's `.visually-hidden-focusable`: to `#spot-search-input` on the home page when `site.search_enabled`, to `#detail-pane` on pages whose `pageName` contains `-details`, and nothing elsewhere. It loads `skip-links.js`, which focuses the target (giving a non-focusable one `tabindex="-1"`) without changing the URL; without the script the link is a plain in-page anchor.

### map-loading.html

The `_includes/map-loading.html` partial renders the map loading notice inside a map container (home, the four details layouts, the data quality page), so it shows from the first paint. `map-loading.js` adopts it. See "Map loading notice".

### search-results-pane.html

The `_includes/search-results-pane.html` partial renders the empty results pane next to the home map, with its strings (`search.results_label`, `search.results_close`, `search.hidden_by_filters`, `search.show_on_map`, `labels.more_details`). `_includes/map-init.html` renders it only when `site.search_enabled`, inside `.home-map-layout`. See "Search results pane".

### home-welcome.html

The `_includes/home-welcome.html` partial renders the home welcome card (a `<section>` in a `.home-welcome-slot`) and the legend chip, both `hidden`, after the home map in `_includes/map-init.html`. Its strings are the `welcome.*` keys, the spot type names `spot_types.*`, and the tip names from `site.data.spot_tip_types_for_locale` (only tips with a map glyph: the `hw_known_tips` list, kept equal to `TIP_MODIFIER_CONFIG` by a test, and in that list's order by slug, Swiss Canoe Öko Tip first, whatever order the CMS returns them in). The chip carries both accessible names, `data-label-wide` and `data-label-phone`; the script picks one. See "Home welcome card and legend chip".

### map-a11y-config.html

The `_includes/map-a11y-config.html` partial renders the `#map-a11y-config` JSON block: the marker name templates (`map.marker_*`), the items list labels (`map.in_view_*`), the keyboard hint (`map.keyboard_hint`), the loading notice (`map.loading*`) and the filter panel labels (`map.filter_title`, `map.filter_close`), read by `map-a11y.js`, `markers-in-view.js`, `map-loading.js` and `filter-panel.js`. See "Adding keyboard access to a map" above.

## Colour System

Colours are defined in SCSS (`_sass/settings/_paddelbuch_colours.scss`) and made available to JavaScript through a two-step process:

1. `ColorGenerator` (Jekyll plugin) parses the SCSS file and writes colour values to `site.data['paddelbuch_colors']`
2. The `color-vars.html` include outputs CSS custom properties (`--pb-color-name: #hex`)
3. `color-vars.js` reads these CSS custom properties at runtime for use in JavaScript (e.g., layer styles)

This ensures a single source of truth for colours across SCSS, HTML, and JavaScript.

## SCSS Structure

```
_sass/
├── settings/
│   ├── _colors.scss                 ← Bootstrap colour overrides
│   ├── _paddelbuch_colours.scss     ← Project-specific colours (source of truth)
│   ├── _dimensions.scss             ← Spacing, sizing variables
│   ├── _fonts.scss                  ← Font family definitions
│   └── _settings.scss               ← Barrel file
├── util/
│   ├── _focus-ring.scss             ← focus-ring-inset mixin (keyboard focus ring), imported with @use where needed
│   ├── _helpers.scss                ← Utility classes
│   └── _util.scss                   ← Barrel file
├── components/
│   ├── _a11y.scss                   ← Skip link, items-in-view list, map keyboard focus rings and hint
│   ├── _header.scss                 ← Site navigation
│   ├── _map.scss                    ← Map container, controls and the map loading notice
│   ├── _filter-panel.scss           ← Filter panel UI
│   ├── _search-box.scss             ← Semantic search box and its central notice
│   ├── _search-results.scss         ← Search results pane and the home map layout around it
│   ├── _detail-close-btn.scss       ← Details pane close X
│   ├── _detail-note.scss            ← Portage and ended-notice boxes on obstacle and notice pages
│   ├── _container.scss              ← Layout containers
│   ├── _waterway-list.scss          ← Waterway list pages
│   ├── _dashboard-legend.scss       ← Shared legend styles for data quality dashboards
│   ├── _dashboard-switcher.scss     ← Dashboard tabs: side list layout and states (option G)
│   ├── _statistics-dashboard.scss   ← Statistics dashboard chart and figure layout
│   └── _components.scss             ← Barrel file
└── pages/
    ├── _home.scss                   ← Homepage
    ├── _spot-details.scss           ← Spot detail pages (includes spot tip banner styles)
    ├── _waterway-details.scss       ← Waterway detail pages
    ├── _obstacle-details.scss       ← Obstacle detail pages
    ├── _notice-details.scss         ← Notice detail pages
    ├── _lakes.scss, _rivers.scss    ← Waterway list pages
    ├── _api.scss                    ← API documentation page
    ├── _error.scss                  ← 404 page
    ├── _static.scss                 ← CMS-driven static pages
    └── _pages.scss                  ← Barrel file
```

The main entry point is `assets/css/application.scss`, which imports Bootstrap and then the project's settings, utilities, components, and page styles.

### Details page layout on wide screens

From 992px up, every details page (spot, waterway, obstacle, notice) shows the map and the details pane side by side. The map fills the window below the header (`calc(100svh - $menu-height)`), and the details pane is capped at the same height and scrolls on its own, so the page itself never scrolls and the map stays in place. Each page partial does this inside its `min-width: 992px` block with three rules:

- the pane gets `overflow-y: auto`, the same `max-height` as the map, and `padding-bottom: 2em` so the last row is not flush with the window edge;
- the pane gets `position: relative`, so absolutely placed content inside it (such as `.visually-hidden` labels) is clipped by the pane rather than stretching the page below the map;
- `main` drops the global `padding-bottom: 2em !important`, which would otherwise leave a white strip under the map.

Below 992px the layout stacks (map above, pane below) and the page scrolls as before; none of these rules apply there. `_tests/unit/detail-pane-scroll.test.js` checks both halves against the compiled CSS.

## Semantic Search

Free-text search over spots on the home-page map, backed by the separate
`paddelbuch-searchengine` service (API Gateway + Lambda + Bedrock Titan
embeddings + a DynamoDB vector store).

### How it fits the filter system

Search is a **filter dimension**, not a separate rendering path. The module turns
a query into a set of spot slugs, hands that set to `filter-engine.js` via
`setDimensionSelection('search', slugs)`, and the engine's existing AND
evaluation does the rest. A marker is visible only when it matches the search AND
every active checkbox dimension.

Two consequences worth knowing:

- **An empty selection means "inactive", not "match nothing".** That is the
  engine's pre-existing convention, and search relies on it: clearing the box, a
  too-short query, a zero-result query, and a failed request all converge on an
  empty set and all correctly restore the checkbox-only view.
- **The search dimension is registered with the engine but not the panel.** It
  has no options, so rendering it as a fieldset would produce an empty box. That
  asymmetry lives in `map-data-init.js`.

Search results also drive `map.fitBounds`. This is functional, not cosmetic: the
marker registry only holds spots whose viewport tiles have loaded, so without
moving the map a match in another region has no marker to reveal.

### Why not render markers straight from the API response?

The response carries enough to draw a marker, but the backend does not map
`spotTipType_slugs`. Markers built from API data would look like "no tips" and
would break AND-combination for the tip dimension. Filtering the tile-loaded
markers avoids this, since each already carries correct metadata.

### Configuration

```
Amplify parameter -> Amplify env var -> _plugins/env_loader.rb
  -> site.search_api_endpoint / site.search_api_key / site.search_enabled
  -> #semantic-search-config JSON block -> JSON.parse in semantic-search.js
```

Templates gate on `site.search_enabled`, never on the endpoint directly. It is
derived once in the plugin as "an endpoint is configured AND the feature is not
disabled", so the decision is made in testable Ruby rather than in Liquid.

| Variable / parameter | Purpose |
|---|---|
| `SEARCH_API_ENDPOINT` / `EnvVarSearchApiEndpoint` | Full search endpoint URL. **The search UI renders only when this is non-empty.** |
| `SEARCH_API_KEY` / `EnvVarSearchApiKey` | API Gateway usage-plan key |
| `SearchApiCspHost` | Search API origin added to CSP `connect-src` |
| `SEARCH_DISABLED` / `SearchDisabled` | Feature flag. `true` removes search from the build entirely, keeping the endpoint configured |
| `site.search.timeout_ms` | Per-attempt request budget, default 6000 |

#### Turning search off

Set the `SearchDisabled` stack parameter to `"true"`. That removes the config
block and the `semantic-search.js` script tag, so the module is never downloaded,
and empties the search host from the CSP `connect-src`, so the endpoint cannot be
reached even by injected script. The endpoint parameter is left intact, so
switching search back on does not mean recovering the URL.

The flag is negative deliberately: its absence has to mean "behave as today", and
a positive `SEARCH_ENABLED` would silently disable search on the next deploy of
every existing environment. An unrecognised value disables and warns in the build
log, because someone who types a value into a kill switch intended to use it.

Note the parameter is **app-wide**, not per-branch: flipping it affects every
branch of the Amplify app.

### Graceful degradation

The governing rule: a search backend problem may cost the user search, and nothing
else. What that means concretely:

- **No request is made at page load.** The first call happens on user input, so a
  backend that is down when the site loads has no effect on loading the site.
  There is deliberately no availability probe -- it would cost a request per page
  view and can be wrong in both directions.
- **Search init cannot break the map.** Both calls into the module during map
  initialisation are individually guarded, because the initial data load happens
  further down the same function and a throw would otherwise leave the map with no
  markers at all.
- **A malformed response is a failure, not an empty result.** A `2xx` whose body is
  not an array is rejected. Treating it as zero results would apply the no-match
  sentinel and hide every marker, reporting a backend fault as "no spots match".
- **Every failure deactivates the search dimension**, so a failure degrades to "no
  search" rather than a stale or empty view.
- **Timeout is 6000 ms per attempt**, above the measured ~5.0s cold-start ceiling
  and strictly below the Lambda's own 10s, so the client gives up before the
  server does rather than racing it.
- **One retry after 1s** on a network error, timeout, or `5xx`. Never on a `4xx`:
  `429` in particular is not retried, because retrying a rate limit is what caused
  it. The status keeps reading "searching" across the retry so no failure is
  flashed before a success.
- **The notice's action follows the state**: clear the search for "nothing
  matched", try again for a failure.
- **Results are cached in memory and in the tab's `sessionStorage`** (never
  `localStorage`: search terms are visitor data, see "Home map state"). The key
  (`pbsearch:v2:<lastUpdatedAt>:<request URL>`) carries the spots table's
  `lastUpdatedAt`, so a content change orphans every entry at once; a 7-day TTL is
  the backstop. Entries hold the result slugs, positions and names (`n`, for the
  results pane). Any storage failure disables persistence for the page and the
  in-memory tier carries on. On load, superseded entries are purged and every
  `pbsearch:` key the module once wrote to `localStorage` is removed.

Known limitation: `Retry-After` is not a CORS-safelisted response header and the
search API does not send `Access-Control-Expose-Headers`, so the browser cannot
read it. The rate-limit message therefore always uses its generic form rather than
naming a wait time. The frontend handles both forms; making the specific one
reachable needs one header added to the API's responses.

Empty and whitespace-only values are treated as unset, because CloudFormation
supplies `""` for an omitted parameter and `""` is truthy in both Ruby and Liquid.
A build with none of these set omits the search box entirely and leaves the
filter panel unchanged.

**On the API key.** It is rendered into the public HTML, because the site is
statically generated with no server-side rendering layer. That is acceptable only
because an API Gateway API key is a usage-plan identifier for throttling and
quota attribution, not an authorisation secret. Access control for the endpoint
is its Origin allow-list plus WAF. Never route an IAM credential through this
path.

**Local development.** The deployed API validates the request Origin against an
allow-list in SSM (`/paddelbuch-search/allowed-origins`). Localhost is not on
that list by default, so searches from a local build return HTTP 403 until it is
added.

### Tuning

`limit` (default 500) and `minScore` (default 0.25) are sent with every request
and are configurable via `site.search.*`. The threshold comes from the backend's
own e2e query set, which treats 0.2 as the relevance floor and 0.3 as the
expected top-match score.

Note the tension: a tight `limit` can interact badly with restrictive checkbox
filters, because the AND may empty out when a qualifying spot ranked just outside
the limit. Raising `limit` widens the pool at the cost of payload size.

## Content Security Policy

The site enforces a strict Content Security Policy (CSP) via the CloudFormation template (`deploy/frontend-deploy.yaml`). This is a deliberate design constraint that shapes how frontend code can be written.

### Active Policy

```
default-src 'self';
img-src 'self' data: raw.githubusercontent.com api.mapbox.com;
style-src 'self';
script-src 'self' https://tinylytics.app;
font-src 'self' data:;
connect-src 'self' tiles.openfreemap.org https://tinylytics.app ${SearchCspHostEffective};
worker-src 'self' blob:
```

`${SearchCspHostEffective}` is substituted by CloudFormation: it is the
`SearchApiCspHost` template parameter, or empty when `SearchDisabled` is `true`.
`SearchApiCspHost` must hold the scheme and host of the search API (no path)
whenever semantic search is enabled. The `CustomHeaders` block is a `!Sub`
block for this reason; it is the only placeholder in it, and a test pins that so
a stray `${` cannot silently break every header on the site. When the parameter
is empty the directive simply has no extra source.

### Design Decisions

- No `'unsafe-inline'` for `script-src` or `style-src`. All JavaScript must be in `.js` files, all CSS in `.css`/`.scss` files. Inline `<script>` blocks and inline `style=""` attributes are blocked by the browser.
- No `'unsafe-eval'`. No `eval()`, `new Function()`, or similar dynamic code execution.
- No CDN dependencies for vendor libraries. All vendor assets (Bootstrap, Leaflet, Chart.js, fonts) are self-hosted. The `copy-vendor-assets.js` and `download-google-fonts.js` scripts exist specifically to support this constraint.
- Allowlisted external domains are limited to what the map layers and analytics require:
  - `raw.githubusercontent.com` and `api.mapbox.com` — image sources for map tiles and markers
  - `tiles.openfreemap.org` — vector tile data fetched by MapLibre GL
  - `tinylytics.app` — lightweight analytics script and beacon endpoint
- `worker-src 'self' blob:` — MapLibre GL JS 6 parses vector tiles in a module worker loaded from the site's own origin (`'self'`). `blob:` covers its fallback path, which wraps a same-origin import in a blob URL.
- `font-src 'self' data:` — allows self-hosted font files and data URIs (used by some icon fonts).

### Implications for Development

- JSON configuration is injected into pages via `<script type="application/json">` data blocks (not inline JS), then parsed by external `.js` files at runtime. This is how `PrecomputeGenerator` output reaches the frontend without violating `script-src 'self'`.
- Adding a new external service (e.g., analytics, a new tile provider) requires updating the CSP in the CloudFormation template — it cannot be done in frontend code alone.
- The `style-src 'self'` directive means Leaflet plugins or libraries that inject inline styles may break. Test any new vendor library against the CSP before integrating.

### Other Security Headers

The CloudFormation template also sets these headers on all responses (`**/*`):

| Header | Value | Purpose |
|--------|-------|---------|
| `Strict-Transport-Security` | `max-age=31536000; includeSubDomains; preload` | Forces HTTPS for 1 year |
| `X-Frame-Options` | `DENY` | Prevents embedding in iframes |
| `X-XSS-Protection` | `1; mode=block` | Legacy XSS filter |
| `X-Content-Type-Options` | `nosniff` | Prevents MIME-type sniffing |
| `Referrer-Policy` | `strict-origin-when-cross-origin` | Limits referrer information to external sites |
| `Permissions-Policy` | (restrictive) | Only `fullscreen`, `geolocation`, and `vertical-scroll` are allowed for `self`; all other browser features are disabled, including `clipboard-read` and `clipboard-write` (`clipboard.js` checks the policy and uses `execCommand('copy')` instead of the Clipboard API) |

The Permissions-Policy is long on purpose. A feature the header does not name keeps the browser's default, which for most features is allowed for the site itself, so the header names 38 features one by one, including some that current browsers do not know or no longer support. A browser ignores a name it does not know (Chrome logs a console warning), and the feature is already off when a browser adds it. Do not trim the list to silence the warnings. UX finding C15 (about 120 tile 404s per home load, and this header) was left out of the map usability work on purpose: the header and the tile sources stay as they are.

## Search analytics

Each completed search emits one Tinylytics event carrying both the query and the result
count in a single value:

```
search.query  →  "parkplatz|429"
                  ^query     ^count
```

**Why one event rather than two.** Tinylytics events carry no session, request or visitor
identifier, so `search.query` and a separate `search.results` could never be joined back
together — and *which queries return nothing* is the whole point. The pair has to be atomic.

**Reading the values.** Split on the last `|`. The query is case-folded, whitespace-collapsed,
and capped at 100 characters; the count is an integer. `Parkplatz` and `parkplatz` are one
row, deliberately: the backend folds before embedding, so they return identical results, and
splitting them would make the top-queries list wrong.

**A count of 500 means "at least 500".** The frontend requests `limit: 500`, so that value is
a cap rather than a total.

**The count is last on purpose.** The Tinylytics client applies no truncation — verified by
reading the deployed script — but server-side handling is unverified, so anything that
truncates eats query text before it reaches the count.

### Why the dashboard can show nothing while the code is correct

Three reasons, in the order they are likely:

1. **Your own hits are ignored.** Tinylytics does not fire events when hit tracking is
   disabled, whether via site settings or `?ignore`. This is the most likely cause and looks
   exactly like a broken implementation.
2. **The beacon was blocked.** Delivery uses `navigator.sendBeacon`, which some privacy
   browsers and ad blockers block. Event counts are therefore a **floor**, not a total — this
   is already true of the site's other events.
3. **Event tracking is a beta feature** and documented as subject to change.

To check dispatch without the dashboard, watch for the synthetic click and the outbound
request to `tinylytics.app` in the browser's network panel.

### The 1500 ms settle window

Analytics reports a query only after it has sat unchanged for 1500 ms — not on every search.
Two independent reasons:

- The search debounce is 350 ms, so typing `parkplatz` with one pause runs two searches,
  `park` and `parkplatz`. Reporting each would record prefixes nobody meant to search.
- **The Tinylytics client debounces events at 500 ms, keyed on
  `target.id || target.className || target.tagName`.** `tinylytics-beacon.js` sets
  `className = 'tinylytics-beacon'` and no id, so *every* dispatch through the beacon shares
  one key and any two within 500 ms are dropped — silently, and regardless of event name.
  The settle window keeps dispatches outside that window as a consequence rather than by
  luck.

That second point has a consequence beyond search, **not** addressed here: two `marker.click`
events within 500 ms also lose one, and a search event colliding with a marker click is
possible for the same reason. Fixing it means giving the beacon element a unique `id` per
dispatch, which changes behaviour for six existing call sites.

### `search.focus` versus `search.query`

`search.query` used to be set as an attribute on the search **input**. Tinylytics fires on
click, so it recorded a visitor *clicking into the box* — not a query, and with no value.
It is now `search.focus`, and is kept: open-the-box-but-never-search is a funnel signal
available nowhere else, and comparing it against `search.query` gives an engagement rate
neither provides alone.

**Historical `search.query` data is a focus count and is not comparable** with the new event,
even though the dashboard shows one continuous series across the rename.

Failed searches are **not** reported: no results were returned, so there is no count. Logging
refusal codes (`quota_exceeded`, `rate_limited`, `throttled`) is deferred — see
`.kiro/specs/search-event-analytics/`.

### Search events

Every Tinylytics event the search box and the results pane can send. A value is a slug or
a count, never the query, except `search.query` itself.

| Event | Sent by | Value |
|---|---|---|
| `search.focus` | a click into the search input (`data-tinylytics-event` on the input) | none |
| `search.query` | a settled search (`PaddelbuchTinylyticsBeacon.dispatch`, see above) | `query\|count` |
| `search.clear` | the clear button | none |
| `search.clear-from-notice` | "Suche loeschen" in the no-results notice | none |
| `search.retry-from-notice` | "Erneut versuchen" in the unavailable notice | none |
| `search.clear-from-pane` | the results pane's X (it clears the search, see "Search results pane") | none |
| `search.details` | a result's "Weitere Details" link | the spot slug |
| `marker.click` | a result's "Auf der Karte anzeigen" button, a click on its type or name, or Enter in the input. These open the popup through the marker's own click path (`layer-control.js`), so they count as a marker click | the spot slug |

Escape in the input or the pane clears or closes without an event, as before. A restored
state sends nothing: the search is re-applied without `search.query` (`restoreQuery`), the
filters through `change` events (Tinylytics counts clicks), and the popup is reopened with
`openPopup`, which fires no `marker.click`.

## Map loading notice

Every map shows "Karte wird geladen..." / "Loading map..." in its centre until its first view has loaded (UX C14).

- The notice is server-rendered in the map container (`_includes/map-loading.html`), so it shows before any script, even when the scripts themselves are slow. On the data quality page it sits inside `#dashboard-map`, which is rendered hidden because the default tab, Statistics, has no map; it shows when a map tab is selected (also from the hash on load) until the basemap is ready.
- `map-loading.js` adopts it (`PaddelbuchMapLoading.attach(map)`) and waits for named parts: `tiles` (the raster tile layer's first `load`, from `paddelbuch-map.js`), `data` (the first viewport's data tiles, from `map-data-init.js`) and, on the dashboards, `basemap` (the MapLibre style's `load` or `error`, from `dashboard-map.js`). When all expected parts are complete, the notice is hidden.
- After 15 s (`SLOW_MS`) it changes to "Die Karte laedt langsam" with a hint and an "Erneut versuchen" button; when a data tile fails (`PaddelbuchDataLoader.failedTileCount()`), to "Kartendaten konnten nicht geladen werden". The button forgets the failed tiles (`forgetFailedTiles`), loads the view again and redraws the raster tiles; on the dashboards it removes the basemap and adds it again while the basemap has not loaded. `map-data-init.js` fails the `data` part when a data tile failed and completes it otherwise; it fires `pbdataloaded` either way.
- The text is a polite live region (`role="status"`). The notice is an overlay (absolute, centred, `pointer-events: none` except the button), so nothing moves when it appears or goes. Only the button is a tab stop, last in the map, and only while shown. It is styled like the search notice; the shadow is `$map-overlay-shadow`.
- The state logic is a pure reducer (`reduce`, `statusOf`) with Jest and fast-check tests; `_tests/browser/map-loading.browser.spec.js` holds the data back with delayed routes.

## Filter panel size and phone sheet

- The panel is capped at the map's own height, not the window's (UX C09): `filter-panel.js` marks its Leaflet corner `.has-filter-panel`, which spans the map (`bottom: 0`; corners have `pointer-events: none`), and `.filter-panel` gets `max-height: calc(100% - 20px)`. The options scroll inside the panel, with a soft shadow at a cut-off edge.
- Below 768px the open panel is a bottom sheet (UX C10): fixed to the bottom of the window, at most `55dvh`, with a "Filter" title and an X button ("Filter schliessen" / "Close filters", the details pane's X look and the `focus-ring-inset` ring). The funnel button keeps its size and place, so the search box beside it does not move. The corner gets `.filter-panel-open` while open, so the sheet is drawn over the zoom and locate controls.
- When a popup opens, `filter-panel.js` pans it clear of the controls. It measures the corner's controls, not the corner, because the corner spans the map. It pans until the popup's top edge is below them, even when the popup starts above the map (Leaflet's own autopan is still running then).
- Every open and close goes through `PaddelbuchFilterPanel.setExpanded`, which keeps the class, `aria-expanded` (the button also has `aria-controls`) and the `pbfilterpanel` event on `document` in step. Escape and the X return focus to the funnel button.

## Home welcome card and legend chip

The home page says what Paddel Buch is and what the map symbols mean (UX C06, option C; `home-welcome.js`, `_includes/home-welcome.html`, `_home-welcome.scss`).

- **When.** On the first home view of a tab session the card shows, once the map loading notice has gone (both would share the middle of a narrow map). After that, and on every later home view in the tab, a "Legende" / "Legend" chip sits at the bottom left of the map and brings it back: on screens 768 px and wider the full first-view card, on phones (below 768 px, the `(max-width: 767.98px)` query) the legend sheet directly. The width at the moment of the click decides, so a window resized across 768 px gets what fits its width. The chip's visible text is "Legende" / "Legend"; its accessible name follows the width (`matchMedia` change events): "Einführung und Legende anzeigen" / "Show introduction and legend" (`welcome.chip_label`) from 768 px, "Legende anzeigen" / "Show legend" (`welcome.chip_label_phone`) below. Both contain the visible word. Reopening keeps the seen flag set. The card shows again on the next visit (a new tab or session).
- **Storage.** One key, `pbwelcome:v1:seen` = `"1"`, in `sessionStorage`, written when the card is shown (so a reload or the return from a details page shows the chip, not the card again). No cookie, no `localStorage`, nothing in the URL, no analytics event. Blocked storage: the card shows on every home view and can still be closed.
- **No flash.** The markup is rendered `hidden` and only the script shows it: with JavaScript off nothing shows, and a visitor who has seen it in this tab never has it on screen, not even for a frame (no inline script is needed, which the CSP would block).
- **Content, wider screens (768 px and up).** The detail-pane look: white, `$secondary-blue` border, header "Willkommen bei Paddel Buch" in the brand font with a rule and the X (no logo), laid out as the search results pane's header (`.search-results-header`): 1rem above it, a 40 px row, 0.6rem down to the rule, the X centred on the row above that padding, so the title's optical centre (between its cap height and x-height) is level with the X's centre (within 1.5 px; at 1440x900 1.4 px, the cap-height centre 0.4 px), the title "Orte zum Paddeln in der Schweiz" (the page's `h1` while shown), two sentences, the legend in a two-column grid, filled row by row (the five spot types, the waterway event notice, the two tips, Swiss Canoe Öko Tip first so its long name lands in the wider first column and stays on one line, with the map's own marker images and tip Beads; rows 6 px apart, columns 1.1em apart, the zoom note 0.7em below), the zoom note (obstacles and protected areas load from zoom 12, `data-loader.js`), and the buttons "Zur Karte" and "Einstiegsort suchen" (only with a search box). 440 px wide (on phones at most the map less 20 px); it scrolls inside the map on short screens.
- **Content, phones.** The short text, "Zur Karte" and "Legende anzeigen", and the same header row. "Legende anzeigen" and the chip open the legend as a bottom sheet like the filter sheet (full width, title and X), grouped "Ortstyp" / "Tipps" (Swiss Canoe Öko Tip first, as on wider screens; a group heading 0.95em below the previous group and 0.4em above its rows, the rows 6 px apart), then the waterway event notice below a rule with 0.75em above and 0.65em below it (it is not a tip; the filter panel sets its layer rows off the same way), and the zoom note 0.65em below. The sheet is always as tall as the search results pane on phones: `height: calc((100dvh - $menu-height) * $home-map-stacked-pane-share)`, the pane's own cap (`max-height: 50%` of the home map layout, which is the window less the site header), from the one shared setting in `_dimensions.scss`; at 390x844 that is 389.5 px, so the upper half of the map stays visible whichever is open. The title row (title and X) stays at the top; the legend below it (`.home-welcome-legend`) scrolls inside, with no scroll hint beyond the cut-off row, as in the search results pane. In legend mode `home-welcome.js` makes that scroll area a tab stop (`tabindex="0"`, `role="group"`, named by the sheet's title), so Tab goes from the X to it and the arrow, Page and Home/End keys scroll it; it shows the `focus-ring-inset` ring. The legend-only mode exists only as this sheet: wider screens have no "Legende anzeigen" button, and there the mode shows as the full card.
- **Legend rows.** Each icon sits in a 30 px box (a map pin's height), centred in it, so pins and tip Beads share one column and one centre line; the row aligns to the top and the label's first line is centred on the box (`padding-top: calc((30px - 1.2em) / 2)`), so a label that wraps hangs below without moving its icon. Labels that wrap break into two even lines (`text-wrap: balance`); the zoom note avoids a lone last word (`text-wrap: pretty`). While the map has keyboard focus the card leaves 64 px below it for the keyboard hint (`.pb-map-keyboard-focus .home-welcome-slot`) and scrolls inside on a short map.
- **Focus and keys.** The card is a `<section aria-labelledby>` (the title; on the legend sheet the "Legende" heading), placed in the top-left control corner after the search box, so Tab goes filter button, search box (and clear button), the card's X and buttons, then the markers-in-view list and the map content. Showing it on the first view never moves focus. "Zur Karte" moves focus to the map (`#map`, with its keyboard ring after keyboard input) and "Einstiegsort suchen" to the search box. On the first view the X and Escape move focus to the map too. The chip opens the card (or, on phones, the legend sheet) with focus on its X; the X and Escape then return focus to the chip (so does a popup closing the card while focus is in it). "Legende anzeigen" moves focus to the sheet's X, and closing the sheet returns it to the chip. Escape with nothing focused also closes the card. No `role="alert"`, no live region. Square corners and the `focus-ring-inset` ring everywhere; only the tip Beads are round, like the Beads on the markers.
- **Other panels.** Opening the filter panel, opening a popup or typing in the search box closes the card or legend, so they never cover each other; the chip hides while the filter panel is open. While the phone legend sheet is open it sends `pbmapsheet` (`{ expanded }`) on `document`, and the search results pane steps aside for it as it does for the filter sheet. The search box and the filter button do not move.
- **Not done.** The mockup shifted the first view right so the card did not cover western Switzerland; the home map's `maxBounds` (viscosity 1) already holds the default view at its western limit, so the view is not shifted.

## Map overlay layout

Where each element drawn over a map (or, for the results pane, beside it) belongs. `_tests/fixtures/map-overlay-anchors.json` holds the same anchors as data. `_tests/browser/map-overlay-layout.browser.spec.js` checks them by bounding box, and `_tests/unit/map-overlay-cascade.test.js` checks the CSS rules that place them. An intended layout change updates this table, the fixture and the cascade contract together. Gap: 10 px (Leaflet's control margin). Tolerance: 3 px.

| Overlay | Anchor | Placed by |
|---|---|---|
| Filter button | Top-left corner of the map, 10 px in | Leaflet `.leaflet-top.leaflet-left`; the corner spans the map (`.has-filter-panel { bottom: 0 }`) |
| Search box (home) | Right of the filter button, 10 px apart, same top | `.has-search-control`: a wrapping flex row, lines packed at the top (`align-content: flex-start`) |
| Keyboard hint | 10 px below the lowest top-left control, left-aligned with them; the map corner when there is none (dashboards); beside the open filter panel at the top from 768 px | `.map-keyboard-hint` (`_a11y.scss`); `.filter-panel-open > .map-keyboard-hint` (`_filter-panel.scss`) |
| Items-in-view list | Centred at the top of the map, 10 px down, inside the map; shown only while it has keyboard focus | `.markers-in-view`, z-index 1001 |
| Locate | Bottom-right, 10 px from the right, 10 px above the zoom buttons | Leaflet `.leaflet-bottom.leaflet-right` |
| Zoom | Bottom-right, 10 px from the right, 10 px above the attribution | Leaflet |
| Attribution | Bottom-right corner, no margin | Leaflet |
| Loading notice | Centred in the map | `.map-loading` (`_map.scss`), z-index 700 |
| Search notice | Centred in the map (no results, search unavailable) | `.map-search-notice` (`_search-box.scss`), z-index 700 |
| Filter panel, open (768 px and wider) | Grows down and right from the filter button, ending at least 10 px above the map's bottom edge | `.filter-panel { max-height: calc(100% - 20px) }` |
| Filter sheet, open (below 768 px, including 200% zoom) | Full width at the bottom of the window, at most 55% of its height | `.filter-panel.expanded .filter-panel-content` (fixed); its corner raised to z-index 1001 |
| Search results pane | Where a details pane would be: right of the map at full height, 4/12 of the width from 1200 px and 5/12 from 992 px; below the map under 992 px, at most half the space below the site header | `.home-map-layout`, `.search-results-pane` (`$home-map-stacked-pane-share`, shared with the legend sheet) |
| Popup | Inside the map, clear of the top-left controls | Leaflet autopan; `filter-panel.js` pans it below the controls |
| Welcome card (home, first view) | 10 px below the filter button and search box, left-aligned with the filter button, ending at least 10 px above the map's bottom edge | `.home-welcome-slot` in the top-left corner: a full-width line like the keyboard hint, `max-height: calc(100% - 66px)` |
| Legend sheet (phones, from "Legende anzeigen" or the chip) | Below 768 px: a bottom sheet like the filter sheet, as tall as the stacked search results pane (half the space below the site header), its title row fixed and the legend scrolling below it; 768 px and wider: no legend-only view (shown as the welcome card) | `.home-welcome[data-mode="legend"]`; on phones fixed, `height: calc((100dvh - $menu-height) * $home-map-stacked-pane-share)`, a flex column whose `.home-welcome-legend` scrolls, its corner raised to z-index 1001 (`.home-welcome-legend-open`) |
| Legend chip (home, brings the welcome card back; the legend sheet on phones) | Bottom-left, 10 px in, its bottom edge level with the zoom buttons' | Leaflet `.leaflet-bottom.leaflet-left`, `margin-bottom: calc(10px + 1.05rem)` (the attribution line) |

Stacking order: popup pane 700 = notices 700 < map focus ring 750 < control corners 1000 < items list 1001 = raised filter corner 1001 = raised legend corner 1001 (the phone legend sheet).

Allowed overlaps, also listed with reasons in the fixture:

- The open items list may cover the top-left and bottom-right controls on narrow maps, the welcome card, the legend and the chip included. It shows only while it has keyboard focus.
- The phone legend sheet covers the bottom-right controls, like the filter sheet.
- A popup may reach the legend chip; the chip stays above it, like the zoom buttons.
- The phone filter sheet covers the bottom-right controls, by design (C10).
- A popup may reach the bottom-right controls on short maps. The controls stay above it, and the popup's own links must stay uncovered.

Known issues, reported by the spec as annotations instead of failures:

- On a 390 px phone a popup is about 397 px wide (`maxWidth: 350` in `layer-control.js` plus Leaflet's padding), so one edge is cut off.
- At exactly 768 px wide, on maps with a stacked top-left corner (home without search, spot and obstacle pages), the keyboard hint wraps below the open filter panel instead of sitting beside it and runs past the map's bottom edge. It was on dev before the welcome card; the 768x1024 viewport added with the card found it.

## Search results pane

Search results are listed in a pane drawn like a spot page's details pane (UX C08; `search-results.js`, `_includes/search-results-pane.html`, `_search-results.scss`).

- Layout: `.home-map-layout` holds the map and the pane. From 992px the pane is beside the map at the details pane's widths (5 of 12 columns, 4 of 12 from 1200px); below 992px it is under the map, at most half the height. Hidden, the map fills the space as before. Opening or closing the pane keeps the map centre (`invalidateSize` with panning), and a new search fits the map after the pane has opened.
- Header: only the count in the type-row style (brand font 1.2em) and the X (`.search-results-close`, the details pane's X; not `.detail-close-btn`, which would set the restore marker); the list follows the header rule. The line on what is searched (`search.scope`) was removed in PR #189. The old status line keeps the count for screen readers (`.search-box-status--pane-open`, visually hidden) and is larger when shown.
- Entries: type (icon and localised name from `PaddelbuchSpotPopup`), spot name, then two actions styled like the details page's Copy and Navigate buttons, with the `focus-ring-inset` ring: "Auf der Karte anzeigen" (`search.show_on_map`) and the "Weitere Details" link (`labels.more_details`, `data-tinylytics-event="search.details"` with the spot slug, never the query). The pane renders both labels as `data-show-label` and `data-details-label`; `DEFAULT_STRINGS` in the script is the fallback and a test requires it to equal `_i18n`. A click on an entry's type or name does what its button does. The list is redrawn only when its membership changes, so a focused action or a popup's opener survives map moves (`map-a11y.js` finds a redrawn opener by `data-pb-focus-key` on the page as well as in the map). Earlier the pane was a listbox with the link `aria-hidden` and out of the Tab order, because a link inside an option is nested-interactive; keyboard users could not reach it.
- Membership is read from the map: a result is listed when its spot marker is on the map, so every filter dimension applies as it does to the map; results whose marker is filtered out are counted ("3 weitere durch die Filter ausgeblendet"). Results without a loaded marker appear when their tile loads. Rejected spots are not in the marker registry and are not listed. Order is the search ranking. The list refreshes on `layeradd` and `layerremove`.
- Phones (below 768px): the filter sheet and the pane never share the screen. While the sheet is open the pane steps aside (`.is-suspended`); new results close the sheet; ArrowDown in the input reopens the pane and closes the sheet.
- Closing the pane clears the search, so the box never holds a term whose results are not shown. Every close by the visitor goes through `closeToInput` in `search-results.js`, which calls `onClose`, the clear button's own path (`clearBox` in `semantic-search.js`): the box is emptied, the search dimension is removed from the filter engine (the map shows whatever the other filters allow), the count and any no-results or unavailable notice are hidden, a pending `search.query` is cancelled, and a `change` event on the box makes `home-view-memory.js` save the empty term, so a reload does not bring the search back. No request is sent. Focus then goes to the empty input, as after the clear button (which also focuses it after a mouse click). The paths are:
  - the X ("Suche schliessen und löschen" / "Close and clear search", `search.results_close`, as `aria-label` and `title`), by click, tap, Enter or Space; it carries `data-tinylytics-event="search.clear-from-pane"` (no value), as the clear button carries `search.clear` and the notice's button `search.clear-from-notice`;
  - Escape anywhere in the pane;
  - Escape in the input while the pane is shown. Earlier a first Escape only closed the pane and a second cleared; now one Escape clears.
- Not a close, so the search stays: selecting a result ("Auf der Karte anzeigen", a click on its type or name, Enter in the input), following "Weitere Details", and on phones opening the filter sheet. The sheet only steps the pane aside: the visitor is narrowing the results, and the pane comes back when the sheet closes. With the sheet open the pane is not shown, so Escape in the input is the search box's own Escape, which clears as before. `clear()` (search cleared, no matches, a failure, a term below the minimum length) closes the pane without calling `onClose`.
- Unchanged: the AND with the filters, `limit` 500 and `fields=slim`, the no-results and error notices and their tab placement, and the `search.focus` and `search.query` events.

## 404 page

Amplify serves the site's own 404 page with HTTP 404 for a path with no file: `CustomRules` in `deploy/frontend-deploy.yaml` (every stage, after the production apex redirect) map `/en/<*>` to `/en/404.html` and `/<*>` to `/404.html` with `Status: "404-200"` (UX C13). `404-200` is Amplify's 404 rewrite: the URL stays and the 404 page comes back with HTTP 404, only when no file matches. `404` is the 404 redirect, a 302 to `/404.html` that then answers 200 (a soft 404); the first version of these rules (PR #187) used it, and PR #188 changed both rules in both branches to `404-200`. `404.html` has a localised title (`title_key: errors.not_found_title`) and heading, links to the locale's map, keeps its styles in `_sass/pages/_error.scss` (an inline `<style>` is blocked by the CSP) and sets `map_scripts: false`, so `_layouts/default.html` leaves out the Leaflet, MapLibre and locate assets. The rules take effect only after the stack is deployed: dev first, then prod after dev is merged into main. The steps, the checks and a fallback for slashless directory URLs are in `deploy/README.md`, "Custom rules: the 404 page". `_tests/unit/amplify-not-found-rules.test.js` pins the rules and `_tests/browser/not-found-page.browser.spec.js` serves missing paths the way they do.

## Home map state (sessionStorage only)

The home map keeps its state for the life of the browser tab, so a reload, the browser's Back button and a details page's close button (X) return the visitor to the map as they left it (UX C11, C12; the X came first with the spec in `.kiro/specs/detail-close-button/`).

### What is kept, and when it comes back

The state is the map's centre and zoom, the filter options switched off (per dimension), the layer toggles, the search term and the open popup (its layer's accessible name and position). It is restored:

- after a reload or Back / Forward to the home page, read from the Navigation Timing API (`performance.getEntriesByType('navigation')[0].type` is `reload` or `back_forward`);
- after a plain click on a details page's X, which sets a one-time restore marker (the X stays a plain link to `/` or `/en/`, so it works without JavaScript).

A plain navigation to the home page (the logo, a typed address, the language switch) starts at the default view, and the stored state is then replaced by the new page's. When Chrome restores the page from its back/forward cache, the page is simply as it was.

The restore runs in steps. The view is used to create the map (no jump, and the first data load targets it). On `pbcontrolsready` the filters and layers are applied through the filter panel's own checkboxes (`change` events, so the panel, the filter engine and the layers stay in step; Tinylytics fires on clicks, so nothing is reported), and the search term through `PaddelbuchSemanticSearch.restoreQuery`: from the session cache when it can, otherwise from the API, without fitting the map and without a `search.query` event. On `pbdataloaded`, after the search has settled, the popup is reopened without moving the map. Nothing is saved until the restore is finished, or for at most 15 s (`RESTORE_TIMEOUT_MS`), whatever happens.

Saving: the whole state is written (debounced 250 ms) on map moves, popup open and close, filter, layer and search input changes (including a cleared search: the clear button, Escape and closing the results pane fire `change` on the box), at once on a click or middle click on a details link, and when the page is hidden or left (`visibilitychange`, `pagehide`).

### Storage

| key | value |
|---|---|
| `pbhomeview:v2:state` | `{"view":{"lat":46.80111,"lng":8.22667,"zoom":11},"off":{"spotType":["rasthalte"]},"layers":{"noEntry":true,"eventNotices":true,"obstacles":true,"protectedAreas":true},"search":"bootsrampe","popup":{"label":"Einstiegsort: ...","lat":46.9,"lng":7.4}}`, coordinates rounded to 5 decimals |
| `pbhomeview:v2:restore` | `"1"` |
| `pbsearch:v2:<version>:<url>` | the search result cache (see "Semantic Search") |
| `pbwelcome:v1:seen` | `"1"`: the home welcome card has been shown in this tab (see "Home welcome card and legend chip") |

All of them live in the tab's `sessionStorage` and disappear when the tab closes. The schema version is in the key: the v1 keys (`pbhomeview:v1:view`, `pbhomeview:v1:restore`) are removed on load and never read. Each part of a stored record is checked on its own and a bad part is dropped (`sanitiseState`): the view must have exactly `lat`, `lng` and `zoom`, finite, within the home map's `maxBounds`, `minZoom` and `maxZoom` from `#map-config`; filter and layer entries are applied only to checkboxes that exist; the search term is at most 500 characters; the popup must be inside the bounds. Blocked or full storage degrades to "no restore", never to an error.

### Privacy rule: visitor state never leaves the tab

The view can be the visitor's own location (the locate control centres the map on it), and filters, search terms and the open spot describe what a visitor is planning. Swiss data protection and the site's privacy policy allow processing it only on the device. So, for this state and any future visitor state:

- **Only in `sessionStorage`.** Never in a URL (path, query or hash): the Tinylytics client sends `window.location.href` with every page view and event, and Amplify's access logs record the request URL next to the client IP for two weeks. Never in `history.state`, `localStorage`, IndexedDB or any other storage, which outlive the need.
- **No cookies.** The site never sets a cookie.
- **Never in analytics.** The `detail.close` value is the page type, rendered by Liquid at build time; a restored search sends no event; no script reads or writes `data-tinylytics-*` attributes for this feature.

Enforced by `_tests/property/home-view-privacy.property.test.js` (the whole leave-and-return round trip, through the close button and through Back, for any state), the source guard `_tests/unit/home-view-memory-source-guard.test.js` (no storage, network, history, URL, cookie, console or analytics API in `home-view-memory.js`; in `semantic-search.js` the cache uses `sessionStorage` and `localStorage` is only cleared), `_tests/unit/no-cookies.test.js` (no served script writes `document.cookie` or uses the Cookie Store API) and `_tests/browser/privacy-storage.browser.spec.js` (a whole session in Chromium, then no cookie, empty `localStorage`, only these `sessionStorage` keys, no query or hash in any URL).

One exposure is accepted: any same-origin script, the Tinylytics client included, can read `sessionStorage`. The current client does not, and the live homepage map is already reachable by page scripts through the global `window.paddelbuchMap`.

### Reading `detail.close`

```
detail.close  →  "spot" | "waterway" | "obstacle" | "notice"
```

The count shows how often the X is used, by page type. It does not distinguish restored from
default views, on purpose: that would be derived from stored map state. As with search
analytics, your own ignored hits record no events, and blocked beacons make the count a
floor.
