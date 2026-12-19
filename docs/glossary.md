# Glossary and language rules

One list of the words Paddel Buch uses, in German (`de`, the default) and English (`en`), and the owner's language rules. Use these terms in `_i18n/de.yml`, `_i18n/en.yml`, templates, scripts and documentation. Contentful content follows the same rules, but is edited in Contentful, not in this repository.

## Owner rules

These rules hold everywhere on the site, without exception.

1. **Swiss German only.** The German site is Swiss Standard German (Schweizer Hochdeutsch), never Germany's Standard German. There is no `ß` anywhere: write `ss` (`schliessen`, `Strasse`, `ausserhalb`). Helvetisms are correct (`parkieren`, `Velo`, `Rasthalte`).
2. **`.` is the decimal separator** in both languages, everywhere: pages, dashboards, charts, tooltips (`3.5 Jahre`, `3.5 years`). Do not format numbers with `toLocaleString` or `Intl.NumberFormat`.
3. **Event notices** are `Gewässerereignis` / `Gewässerereignisse` in German and `Waterway Event Notice(s)` in English. Never `Veranstaltungshinweis(e)`, and never a bare `Event Notice(s)`. In running English text, lower case is fine (`no waterway event notices for this waterway`).
4. **One date format: `DD MMM YYYY`**, for example `08 Mär 2026` / `08 Mar 2026`. A time, where one is shown, follows as `HH:MM`. Use the `localized_date` / `localized_datetime` Liquid filters (`_plugins/locale_filter.rb`) and `PaddelbuchDateUtils.formatDate` (`assets/js/date-utils.js`); never a numeric date (`08.03.2026`, `08/03/2026`). Month abbreviations:

   | | Jan | Feb | Mar | Apr | May | Jun | Jul | Aug | Sep | Oct | Nov | Dec |
   |---|---|---|---|---|---|---|---|---|---|---|---|---|
   | de | Jan | Feb | Mär | Apr | Mai | Jun | Jul | Aug | Sep | Okt | Nov | Dez |
   | en | Jan | Feb | Mar | Apr | May | Jun | Jul | Aug | Sep | Oct | Nov | Dec |

Not issues (leave them as they are): short and long place names (`Thun` / `Lake Thun`), `Alte Aare`, `Swiss Paddel Buch`.

## Writing rules

- English is British English: `licence` (noun), `ageing`, `centre`, `visualisation`.
- Every UI string exists in both `_i18n/de.yml` and `_i18n/en.yml`. A German page shows no English UI text (aria-labels, titles and alt texts included), an English page no German UI text. Proper names stay as they are (OpenStreetMap, Mapbox, Leaflet, Swiss Canoe, place names).
- Units take a space: `280 m`, `5 km`.
- Fact tables (the label / value tables on detail pages and in popups) have no colon after the label.
- German compounds are written together or with hyphens, not as two words: `Paddel-Buch-Datenbank`, `Paddelboottyp`, `Datenschema`.

## Terms

| German (de) | English (en) | Notes |
|---|---|---|
| Einstiegsort, Einstiegsorte | Spot, Spots | Any place to get in or out of the water. |
| Ein- und Ausstieg | Entry and Exit | Spot type `einstieg-ausstieg`. Filter label (en): Entry & Exit. |
| Nur Einstieg | Entry Only | Spot type `nur-einstieg`. Filter label (en): Entry Only. |
| Nur Ausstieg | Exit Only | Spot type `nur-ausstieg`. Filter label (en): Exit Only. |
| Rasthalte | Rest Stop | Spot type `rasthalte`. The Contentful spot type name is the reference. Filter label (en): Rest Stop. |
| Notauswasserungsstelle | Emergency Landing | Spot type `notauswasserungsstelle`. The Contentful spot type name is the reference. Filter label (en): Emergency Landing. |
| Ort ohne Zutritt, Orte ohne Zutritt | No Entry Spot, No Entry Spots | A rejected spot: paddlers may not use it. |
| Gewässer | Waterway | A river or a lake. |
| See, Seen | Lake, Lakes | |
| Fluss, Flüsse | River, Rivers | |
| Hindernis, Hindernisse | Obstacle, Obstacles | |
| Portage | Portage | Carrying the boat around an obstacle. Not "Umtragen". |
| Portage möglich | Portage Possible | Obstacle popup and details. |
| Portage-Route | Portage Route | |
| Portage nicht möglich, Portage unbekannt | Portage not possible, Portage unknown | Titles of the warning box on obstacle pages without a possible portage. |
| Portage-Ausstieg für, Portage-Wiedereinstieg für | Portage exit for, Portage re-entry for | Rows on a spot page, linking to the obstacle. |
| Kopiert, Fehler | Copied, Failed | Copy button feedback on spot pages. Screen readers hear "Kopieren fehlgeschlagen" / "Copy failed". |
| Beendet | Ended | Title of the box on an ended Gewässerereignis page. |
| Gewässerereignis, Gewässerereignisse | Waterway Event Notice(s) | Owner rule 3. |
| Schutzgebiet, Schutzgebiete | Protected Area, Protected Areas | |
| Paddelboot, Paddelboote | paddle craft (singular and plural) | The general term for whatever someone paddles. Use it instead of listing craft types ("Kanu, Kajak oder SUP" / "canoe, kayak or SUP") in new copy (owner ruling, 16 Dec 2026). |
| Paddelboottyp, Paddelboottypen | Paddle Craft Type(s) | |
| Pin, Pins | pin, pins | A marker on the map, in user-facing text (the home welcome card). Not "Markierung" / "marker" (owner ruling, 16 Dec 2026). |
| Legende | Legend | The key to the map symbols: the home welcome card and the "Legende" chip that brings the card back. |
| Datenquelle | Data Source | |
| Datenlizenz | Data Licence | British noun. |
| Tipp, Tipps | Tip, Tips | Spot tips, e.g. Swiss Canoe tips. |
| Swiss Canoe Tip, Swiss Canoe Öko Tip | Swiss Canoe Tip, Swiss Canoe Eco Tip | The tip type names, unhyphenated in German (owner ruling, 14 Dec 2026). Never hyphenate them. Contentful holds the names. |
| Datenqualität | Data Quality | The dashboards page. |
| Eintrag, Einträge | entry, entries | On the data quality page: one spot, obstacle, protected area, waterway or waterway event notice. The source and licence counters count entries. |
| Alter (eines Eintrags) | age (of an entry) | On the freshness dashboards: the time since the entry was last changed, whatever the change (Contentful `sys.updatedAt`). Not the time since someone last checked it. Say it in words; never show the field name. |
| Abgedeckt, Nicht abgedeckt | Covered, Not covered | Waterway coverage: a stretch of river or shore within 5 km of a spot counts as covered. |
| Zuletzt aktualisiert | Last Updated | Followed by a `DD MMM YYYY` date. |
| Route planen | Get directions | The popup button that opens directions to a spot. |
| GPS-Koordinaten | GPS coordinates | |
| Paddel Buch | Paddel Buch | The site's name, the same in both languages. |

## How the rules are checked

- `_tests/unit/language-consistency.test.js` (Jest): no `ß` in `_i18n`, templates or script strings; no forbidden event notice terms; one date format in `date-utils.js`, the popups and every date a template prints; no locale number formatting; client fallback strings equal `_i18n`.
- `_tests/unit/language-built-site.test.js` (Jest, needs a built `_site/`; Amplify runs it after the build): every built page, German and English, for UI text of the other language, `ß`, forbidden terms and date formats. Text that comes from Contentful is listed in the test output, not failed.
- `_tests/browser/language-map-controls.browser.spec.js` (Playwright, local): the Leaflet map controls, which are written at runtime, in the page language.
- `_tests/unit/owner-wording.test.js` (Jest): the strings of this glossary that the language review changed, pinned in `_tests/fixtures/owner-wording.json`. If you change a term here, change it there too.
- `_tests/unit/map-controls-localised.test.js`, `spot-icon-include.test.js`, `language-switcher.test.js` and `spot-popup-configured-names.test.js` (Jest): the runtime map control strings, the icon alt texts, the language marker and the spot type names.
- `spec/plugins/language_consistency_spec.rb` and `spec/plugins/precompute_i18n_labels_spec.rb` (RSpec): the Liquid date filters, the icon alt texts, the umlaut-aware alphabetical order, the meta description, and the filter, layer and spot type labels.
