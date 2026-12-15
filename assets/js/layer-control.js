(function() {
  'use strict';

  // Read configuration from JSON data element
  var configEl = document.getElementById('layer-control-config');
  if (!configEl) {
    console.warn('layer-control-config element not found');
    return;
  }
  var config = JSON.parse(configEl.textContent);
  var currentLocale = config.currentLocale;
  var protectedAreaTypeNames = config.protectedAreaTypeNames || {};
  // Localised Spot_Tip_Type names + accessible-label template for composite markers
  // (Requirement 5). Sourced from the palette/i18n single sources of truth via the
  // build-time layer-control-config JSON block; not hard-coded here.
  var spotTipTypeNames = config.spotTipTypeNames || {};
  var spotWithTipsLabel = config.spotWithTipsLabel || '';
  var spotWithTipsGeneric = config.spotWithTipsGeneric || '';

  /**
   * Comprehensive coordinate validation (Requirement 8.4).
   *
   * A coordinate is valid only when it is a finite number, so a legitimate 0 is
   * treated as present while null/undefined/NaN/Infinity are rejected. Prefers the
   * shared spatial-utils module (loaded on map pages) and falls back to an inline
   * finite-number check when the module is unavailable.
   *
   * @param {*} value - Candidate coordinate value
   * @returns {boolean} True if the value is a finite number
   */
  function isFiniteCoordinate(value) {
    if (window.PaddelbuchSpatialUtils && window.PaddelbuchSpatialUtils.isValidCoordinate) {
      return window.PaddelbuchSpatialUtils.isValidCoordinate(value);
    }
    return typeof value === 'number' && isFinite(value);
  }

  /**
   * Returns the first defined (non-null/undefined) argument so a legitimate 0 is
   * preserved rather than skipped by a truthiness fallback.
   */
  function firstDefined() {
    for (var i = 0; i < arguments.length; i++) {
      if (arguments[i] !== undefined && arguments[i] !== null) {
        return arguments[i];
      }
    }
    return undefined;
  }

  /**
   * Detects (but does not drop) coordinates outside the Switzerland bounds.
   * Per Requirement 0, an out-of-bounds marker that would otherwise render is
   * retained and merely logged, never removed.
   */
  function warnIfOutsideBounds(lat, lon, featureType, id) {
    if (window.PaddelbuchSpatialUtils &&
        window.PaddelbuchSpatialUtils.pointInSwitzerlandBounds &&
        !window.PaddelbuchSpatialUtils.pointInSwitzerlandBounds(lat, lon)) {
      console.warn('Coordinate outside Switzerland bounds for ' + featureType + ':', id || '', lat, lon);
    }
  }

  /**
   * Builds a marker's localised accessible name from its data, for example
   * "Einstiegsort: Bootsrampe, Nur Einstieg" (UX finding C01). Uses the
   * map-a11y templates; returns the plain name when that module is absent.
   *
   * @param {string} templateKey - Key in PaddelbuchMapA11y.getStrings()
   * @param {Object} vars - Placeholder values (name, type)
   * @returns {string}
   */
  function markerLabel(templateKey, vars) {
    var a11y = window.PaddelbuchMapA11y;
    if (!a11y) return (vars && vars.name) || '';
    return a11y.formatLabel(a11y.getStrings()[templateKey], vars);
  }

  /**
   * Leaflet marker options shared by every marker this module creates:
   * keyboard:false keeps markers out of the tab order (the markers-in-view
   * list is the keyboard path), and alt carries the accessible name.
   */
  function markerOptions(icon, label) {
    return { icon: icon, keyboard: false, alt: label };
  }

  /**
   * Applies the accessible name to a marker's element as well (div icons have
   * no alt), via PaddelbuchMapA11y.nameMarker when available.
   */
  function applyMarkerName(marker, label) {
    if (window.PaddelbuchMapA11y && label) {
      window.PaddelbuchMapA11y.nameMarker(marker, label);
    }
  }

  // Wait for map to be initialized
  function initLayerControls() {
    var map = window.paddelbuchMap;
    if (!map) {
      console.warn('Map not initialized yet, retrying...');
      setTimeout(initLayerControls, 100);
      return;
    }

    // Layer groups for non-spot layers (spot markers are now managed individually via Marker Registry)
    var layerGroups = {
      noEntry: L.layerGroup(),        // Rejected/No Entry spots
      eventNotices: L.layerGroup(),   // Waterway event notices
      obstacles: L.layerGroup(),      // Obstacles
      protectedAreas: L.layerGroup()  // Protected areas
    };

    /**
     * Filters data by locale (Requirement 8.3)
     * Only returns items matching the current language locale
     * Uses the PaddelbuchLocaleFilter module if available, otherwise falls back to inline implementation.
     *
     * @param {Array} items - Array of data items to filter
     * @param {string} locale - The locale to filter by
     * @returns {Array} Filtered items matching the locale
     */
    function filterByLocale(items, locale) {
      // Use the locale filter module if available
      if (window.PaddelbuchLocaleFilter && window.PaddelbuchLocaleFilter.filterByLocale) {
        return window.PaddelbuchLocaleFilter.filterByLocale(items, locale);
      }

      // Fallback implementation
      if (!Array.isArray(items)) return [];
      if (!locale) return items;

      return items.filter(function(item) {
        var itemLocale = item.locale || item['locale'];
        // Include items with matching locale, no locale, or wildcard locale
        return itemLocale === undefined || itemLocale === null || itemLocale === locale || itemLocale === '*';
      });
    }

    /**
     * Gets the layer group for a rejected spot.
     * Only used for rejected spots -- non-rejected spots are managed via Marker Registry.
     *
     * @param {Object} spot - The spot object
     * @returns {L.LayerGroup|null} The noEntry layer group if rejected, null otherwise
     */
    function getLayerGroupForSpot(spot) {
      if (spot.rejected === true || spot.rejected === 'true') {
        return layerGroups.noEntry;
      }
      return null;
    }

    /**
     * Binds a click handler that recenters the map on the marker.
     * On the home page (where paddelbuchHomeTargetZoom is set), also zooms
     * to that level unless the map is already at or above it.
     *
     * @param {L.Marker} marker - The Leaflet marker instance
     */
    function bindMarkerRecenter(marker) {
      marker.on('click', function() {
        var latlng = marker.getLatLng();
        var homeZoom = window.paddelbuchHomeTargetZoom;
        if (typeof homeZoom === 'number' && map.getZoom() < homeZoom) {
          map.setView(latlng, homeZoom);
        } else {
          map.panTo(latlng);
        }
      });
    }

    /**
     * Creates a composite Leaflet DivIcon for a spot that has one or more tips.
     *
     * The icon is a single inline <svg> (the Composite_Icon) drawing the
     * Base_Marker_Icon, an open Halo hugging the pin head, one Bead per applicable
     * tip, and each Bead's Tip_Glyph. All positioning uses SVG geometry/presentation
     * attributes only (no inline `style`), so it is CSP-clean. Slugs without a
     * TIP_MODIFIER_CONFIG entry are silently skipped (Requirement 6.4).
     *
     * The SVG markup and sizing come from PaddelbuchMarkerStyles (the single
     * authoritative source), so the exact geometry lives in one place.
     *
     * Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.9, 3.1, 3.2, 3.3, 5.1, 6.4
     *
     * @param {string} baseIconUrl - URL to the base marker SVG
     * @param {Array<string>} tipSlugs - Array of tip type slugs
     * @param {string} ariaLabel - Localised accessible name for the marker
     * @returns {L.DivIcon|null} Composite Leaflet DivIcon, or null when no applicable tips
     */
    function createCompositeIcon(baseIconUrl, tipSlugs, ariaLabel) {
      var styles = window.PaddelbuchMarkerStyles;
      if (!styles || !styles.buildTipModifierSvg) return null;

      var html = styles.buildTipModifierSvg(baseIconUrl, tipSlugs, ariaLabel);
      if (!html) return null; // no applicable tips -> caller falls back to standard icon

      var sizing = styles.getCompositeIconSizing();
      return L.divIcon({
        html: html,
        className: 'composite-marker-icon',
        iconSize: sizing.iconSize,
        iconAnchor: sizing.iconAnchor,
        popupAnchor: sizing.popupAnchor
      });
    }

    /**
     * Builds a localised accessible name for a tipped spot marker (Requirement 5).
     *
     * Composes the spot name with the localised Spot_Tip_Type labels (from the
     * build-time config, not hard-coded) using the `map.spot_with_tips_label`
     * template. Falls back to the spot name, then to a generic localised label,
     * so a non-empty accessible name is always produced (Requirement 5.5).
     *
     * @param {Object} spot - The spot data object
     * @param {Array<string>} tipSlugs - The spot's tip type slugs
     * @param {string} [baseLabel] - The marker's name (for example
     *   "Einstiegsort: <name>, <type>"); used in place of the bare spot name
     * @returns {string} A non-empty localised accessible name
     */
    function buildSpotAriaLabel(spot, tipSlugs, baseLabel) {
      var names = [];
      for (var i = 0; i < tipSlugs.length; i++) {
        var name = spotTipTypeNames[tipSlugs[i]];
        if (name) names.push(name);
      }

      var spotName = baseLabel || spot.name || '';

      if (spotName && names.length > 0 && spotWithTipsLabel) {
        return spotWithTipsLabel
          .replace('%{spot}', spotName)
          .replace('%{tips}', names.join(', '));
      }
      if (spotName) {
        return spotName;
      }
      return spotWithTipsGeneric || spotName;
    }

    /**
     * Creates a marker for a spot.
     * - Rejected spots: added to the noEntry LayerGroup (not registered in Marker Registry)
     * - Non-rejected spots: registered in PaddelbuchMarkerRegistry with metadata,
     *   then evaluated by PaddelbuchFilterEngine for initial visibility
     *
     * Requirements: 4.1, 4.2, 4.5, 4.6, 6.1, 9.1, 9.2, 9.3
     *
     * @param {Object} spot - The spot data object
     */
    function addSpotMarker(spot) {
      if (!spot.location) {
        return;
      }

      var lat = firstDefined(spot.location.lat, spot.location.latitude);
      var lon = firstDefined(spot.location.lon, spot.location.lng, spot.location.longitude);

      if (!isFiniteCoordinate(lat) || !isFiniteCoordinate(lon)) return;
      warnIfOutsideBounds(lat, lon, 'spot', spot.slug);

      var isRejected = spot.rejected === true || spot.rejected === 'true';
      var spotTypeSlug = spot.spotType_slug || spot.spotTypeSlug || spot.spot_type_slug;
      var tipSlugs = spot.spotTipType_slugs || [];

      var spotTypeName = (window.PaddelbuchSpotPopup && window.PaddelbuchSpotPopup.getSpotTypeName)
        ? window.PaddelbuchSpotPopup.getSpotTypeName(spotTypeSlug, currentLocale)
        : spotTypeSlug;
      // A spot without a name is named by its type alone.
      var markerName = isRejected
        ? markerLabel('markerNoEntry', { name: spot.name || '' })
        : markerLabel('markerSpot', { name: spot.name || spotTypeName, type: spot.name ? spotTypeName : '' });

      // Get the appropriate icon using the marker styles module.
      // Use a composite Halo icon when the spot has applicable tip types
      // (Req 1.1); otherwise use the standard L.icon (Req 1.7, 1.8).
      var icon;
      if (!isRejected && tipSlugs.length > 0 && window.PaddelbuchMarkerStyles) {
        var baseIconUrl = window.PaddelbuchMarkerStyles.getSpotIcon(spotTypeSlug, false).options.iconUrl;
        var ariaLabel = buildSpotAriaLabel(spot, tipSlugs, markerName);
        icon = createCompositeIcon(baseIconUrl, tipSlugs, ariaLabel);
        if (icon) markerName = ariaLabel;
      }
      // Fall back to the standard icon when there is no composite (no tips, no
      // applicable tips, or the styles module is unavailable).
      if (!icon) {
        icon = window.PaddelbuchMarkerStyles
          ? window.PaddelbuchMarkerStyles.getSpotIcon(spotTypeSlug, isRejected)
          : L.Icon.Default.prototype;
      }

      var marker = L.marker([lat, lon], markerOptions(icon, markerName));
      applyMarkerName(marker, markerName);

      // Add popup content using the spot popup module (Requirements 3.1-3.5)
      if (spot.name) {
        var popupContent;
        if (window.PaddelbuchSpotPopup) {
          if (isRejected) {
            popupContent = window.PaddelbuchSpotPopup.generateRejectedSpotPopupContent(spot, currentLocale);
          } else {
            popupContent = window.PaddelbuchSpotPopup.generateSpotPopupContent(spot, currentLocale);
          }
        } else {
          // Graceful degradation: the spot popup module is unavailable, so bind an
          // escaped-title-only popup rather than duplicating the module's HTML.
          popupContent = '<div><span class="popup-title"><h2 class="h1">' +
            PaddelbuchHtmlUtils.escapeHtml(spot.name) + '</h2></span></div>';
        }
        marker.bindPopup(popupContent, { maxWidth: 350 });
      }

      if (isRejected) {
        // Rejected spots go to the noEntry LayerGroup -- not registered in Marker Registry
        marker.addTo(layerGroups.noEntry);
      } else {
        // Register in marker registry (Requirements 4.1, 9.1, 9.3)
        // `slug` is carried in the metadata as well as being the registry key,
        // because filter dimensions receive only the metadata object. The
        // semantic-search dimension matches on it.
        var metadata = {
          slug: spot.slug,
          spotType_slug: spotTypeSlug,
          paddleCraftTypes: spot.paddleCraftTypes || [],
          paddlingEnvironmentType_slug: spot.paddlingEnvironmentType_slug || '',
          spotTipType_slugs: spot.spotTipType_slugs || []
        };
        PaddelbuchMarkerRegistry.register(spot.slug, marker, metadata);

        // Evaluate against current filter state for initial visibility (Requirement 9.2)
        if (PaddelbuchFilterEngine.evaluateMarker(metadata)) {
          marker.addTo(map);
        }
      }

      // Recenter (and optionally zoom on home page) when marker is clicked
      bindMarkerRecenter(marker);

      // Dispatch marker.click beacon event when spot marker is clicked
      marker.on('click', function() {
        if (typeof PaddelbuchTinylyticsBeacon !== 'undefined') {
          PaddelbuchTinylyticsBeacon.dispatch('marker.click', spot.slug || '');
        }
      });
    }

    /**
     * Adds an obstacle GeoJSON layer to the obstacles layer group (Requirement 5.1)
     * Also renders portage route if available (Requirement 5.2)
     *
     * @param {Object} obstacle - The obstacle data object
     */
    function addObstacleLayer(obstacle) {
      if (!obstacle.geometry) {
        return;
      }

      try {
        var geoJson = typeof obstacle.geometry === 'string'
          ? JSON.parse(obstacle.geometry)
          : obstacle.geometry;

        // Get obstacle style from layer styles module (Requirement 5.1)
        var obstacleStyle = window.PaddelbuchLayerStyles
          ? window.PaddelbuchLayerStyles.obstacleStyle
          : { color: '#c40200', fillColor: '#c40200', fillOpacity: 0.8, weight: 2 };

        // Create obstacle GeoJSON layer
        var obstacleLayer = L.geoJSON(geoJson, { style: obstacleStyle });

        // Generate popup content using the obstacle popup module
        var popupContent;
        if (window.PaddelbuchObstaclePopup) {
          popupContent = window.PaddelbuchObstaclePopup.generateObstaclePopupContent(obstacle, currentLocale);
        } else {
          // Graceful degradation: the obstacle popup module is unavailable, so bind an
          // escaped-title-only popup rather than duplicating the module's HTML.
          popupContent = '<div><span class="popup-title"><h2 class="h1">' +
            PaddelbuchHtmlUtils.escapeHtml(obstacle.name || '') + '</h2></span></div>';
        }

        obstacleLayer.bindPopup(popupContent, { maxWidth: 350 });
        // The name the markers-in-view list shows ("Hindernis: <name>"). Only
        // the obstacle itself is named, not its portage route, which shares
        // the popup, so the list has one entry per obstacle.
        applyMarkerName(obstacleLayer, markerLabel('markerObstacle', { name: obstacle.name }));

        // Dispatch marker.click beacon event when obstacle layer is clicked
        obstacleLayer.on('click', function() {
          if (typeof PaddelbuchTinylyticsBeacon !== 'undefined') {
            PaddelbuchTinylyticsBeacon.dispatch('marker.click', obstacle.slug || '');
          }
        });

        obstacleLayer.addTo(layerGroups.obstacles);
        obstacleLayer.bringToFront();

        // Render portage route if available (Requirement 5.2)
        if (obstacle.portageRoute) {
          try {
            var portageGeoJson = typeof obstacle.portageRoute === 'string'
              ? JSON.parse(obstacle.portageRoute)
              : obstacle.portageRoute;

            // Get portage style from layer styles module
            var portageStyle = window.PaddelbuchLayerStyles
              ? window.PaddelbuchLayerStyles.portageStyle
              : { color: '#4c0561', weight: 4, dashArray: '15 9 1 9' };

            var portageLayer = L.geoJSON(portageGeoJson, { style: portageStyle });

            // Portage route shares the same popup as the obstacle
            portageLayer.bindPopup(popupContent, { maxWidth: 350 });

            // Dispatch marker.click beacon event when portage route layer is clicked
            portageLayer.on('click', function() {
              if (typeof PaddelbuchTinylyticsBeacon !== 'undefined') {
                PaddelbuchTinylyticsBeacon.dispatch('marker.click', obstacle.slug || '');
              }
            });

            portageLayer.addTo(layerGroups.obstacles);
            portageLayer.bringToFront();
          } catch (e) {
            console.warn('Failed to parse obstacle portage route:', e);
          }
        }
      } catch (e) {
        console.warn('Failed to parse obstacle geometry:', e);
      }
    }

    /**
     * Adds a protected area GeoJSON layer to the protected areas layer group (Requirement 6.1)
     * Displays protected areas as yellow semi-transparent polygons with dashed borders
     *
     * @param {Object} protectedArea - The protected area data object
     */
    function addProtectedAreaLayer(protectedArea) {
      if (!protectedArea.geometry) {
        return;
      }

      try {
        var geoJson = typeof protectedArea.geometry === 'string'
          ? JSON.parse(protectedArea.geometry)
          : protectedArea.geometry;

        // Get protected area style from layer styles module (Requirement 6.1)
        var protectedAreaStyle = window.PaddelbuchLayerStyles
          ? window.PaddelbuchLayerStyles.protectedAreaStyle
          : { color: '#ffb200', fillColor: '#ffb200', fillOpacity: 0.6, weight: 2, dashArray: '1 10' };

        // Create protected area GeoJSON layer
        var protectedAreaLayer = L.geoJSON(geoJson, { style: protectedAreaStyle });

        // Generate popup content (Requirement 6.2)
        var popupContent = '<div class="protected-area-popup">';
        popupContent += '<span class="popup-title"><h2 class="h1">' + PaddelbuchHtmlUtils.escapeHtml(protectedArea.name || (currentLocale === 'en' ? 'Protected Area' : 'Schutzgebiet')) + '</h2></span>';

        // Display protected area type if available
        // Resolve the translated type name from the slug using the lookup map
        var typeName = null;
        if (protectedArea.protectedAreaType_name) {
          typeName = protectedArea.protectedAreaType_name;
        } else if (protectedArea.protectedAreaType && protectedArea.protectedAreaType.name) {
          typeName = protectedArea.protectedAreaType.name;
        } else if (protectedArea.protectedAreaType_slug && Object.prototype.hasOwnProperty.call(protectedAreaTypeNames, protectedArea.protectedAreaType_slug)) {
          typeName = protectedAreaTypeNames[protectedArea.protectedAreaType_slug];
        } else if (protectedArea.protectedAreaType_slug) {
          // Final fallback to slug if no translation found
          typeName = protectedArea.protectedAreaType_slug;
        }

        if (typeName) {
          popupContent += '<p>' + PaddelbuchHtmlUtils.escapeHtml(typeName) + '</p>';
        }

        popupContent += '</div>';

        protectedAreaLayer.bindPopup(popupContent, { maxWidth: 350 });

        // Dispatch marker.click beacon event when protected area layer is clicked
        protectedAreaLayer.on('click', function() {
          // Guarded, and deliberately not `slug || name || ''`.
          //
          // The `.name` fallback was free CMS text reaching the analytics dashboard. It
          // could not be INJECTED -- setAttribute stores a string and never parses markup
          // -- but it was unbounded in length and unsanitised, including the `|` character
          // this project uses as an event-value delimiter.
          //
          // Removing it is safe because Contentful enforces a slug on every protected
          // area, verified on real generated data: the tile projection feeding this
          // function carries geometry, name, protectedAreaType_slug and slug, and across
          // 1,386 tile records (plus 693 per locale in the full payload) not one lacks a
          // slug.
          //
          // The GUARD matters as much as the removal. PaddelbuchTinylyticsBeacon.dispatch
          // validates only its event NAME (`if (!eventName) return;`) and never its value,
          // so `dispatch('marker.click', protectedArea.slug)` on an absent slug would set
          // the attribute to the literal string "undefined" -- worse than the fallback --
          // and `slug || ''` would dispatch an empty-value event, creating a meaningless
          // bucket. No slug means no event.
          if (typeof PaddelbuchTinylyticsBeacon !== 'undefined' && protectedArea.slug) {
            PaddelbuchTinylyticsBeacon.dispatch('marker.click', protectedArea.slug);
          }
        });

        protectedAreaLayer.addTo(layerGroups.protectedAreas);
        protectedAreaLayer.bringToBack();
      } catch (e) {
        console.warn('Failed to parse protected area geometry:', e);
      }
    }

    /**
     * Creates a marker for an event notice and adds it to the event notices layer
     * Also renders the affected area polygon if available (Property 14: Event Notice Dual Rendering)
     *
     * Requirements: 7.1, 7.2, 7.3
     * Property 13: Event Notice Date Filtering
     * Property 14: Event Notice Dual Rendering
     * Property 15: Event Notice Popup Contains Required Information
     *
     * @param {Object} notice - The event notice data object
     */
    function addEventNoticeMarker(notice) {
      if (!notice.location) {
        return;
      }

      var lat = firstDefined(notice.location.lat, notice.location.latitude);
      var lon = firstDefined(notice.location.lon, notice.location.lng, notice.location.longitude);

      if (!isFiniteCoordinate(lat) || !isFiniteCoordinate(lon)) return;
      warnIfOutsideBounds(lat, lon, 'waterway event notice', notice.slug);

      // Property 13: Event Notice Date Filtering
      // Only display notices where endDate is in the future (Requirement 7.1)
      if (window.PaddelbuchDateUtils) {
        if (!window.PaddelbuchDateUtils.isDateInFuture(notice.endDate)) {
          return; // Skip expired notices
        }
      } else {
        // Fallback date check if module not loaded
        if (notice.endDate) {
          var endDate = new Date(notice.endDate);
          var today = new Date();
          today.setHours(0, 0, 0, 0);
          if (endDate < today) {
            return; // Skip expired notices
          }
        }
      }

      var icon = window.PaddelbuchMarkerStyles
        ? window.PaddelbuchMarkerStyles.getEventNoticeIcon()
        : L.Icon.Default.prototype;

      var noticeName = markerLabel('markerNotice', { name: notice.name });
      var marker = L.marker([lat, lon], markerOptions(icon, noticeName));
      applyMarkerName(marker, noticeName);

      // Property 15: Event Notice Popup Contains Required Information
      // Generate popup content using the event notice popup module (Requirement 7.3)
      var popupContent;
      if (window.PaddelbuchEventNoticePopup) {
        popupContent = window.PaddelbuchEventNoticePopup.generateEventNoticePopupContent(notice, currentLocale);
      } else {
        // Graceful degradation: the event-notice popup module is unavailable, so bind an
        // escaped-title-only popup. This also removes the previous unescaped date
        // interpolation rather than duplicating the module's HTML (Requirement 4.5).
        popupContent = '<div><span class="popup-title"><h2 class="h1">' +
          PaddelbuchHtmlUtils.escapeHtml(notice.name || '') + '</h2></span></div>';
      }

      marker.bindPopup(popupContent, { maxWidth: 350 });
      marker.addTo(layerGroups.eventNotices);

      // Dispatch marker.click beacon event when event notice marker is clicked
      marker.on('click', function() {
        if (typeof PaddelbuchTinylyticsBeacon !== 'undefined') {
          PaddelbuchTinylyticsBeacon.dispatch('marker.click', notice.slug || '');
        }
      });

      // Property 14: Event Notice Dual Rendering
      // Also add affected area polygon if available (Requirement 7.2)
      // Both marker and area should show popup on click
      if (notice.affectedArea) {
        try {
          var geoJson = typeof notice.affectedArea === 'string'
            ? JSON.parse(notice.affectedArea)
            : notice.affectedArea;

          var areaStyle = window.PaddelbuchLayerStyles
            ? window.PaddelbuchLayerStyles.waterwayEventNoticeAreaStyle
            : { color: '#ffb200', fillColor: '#ffb200', fillOpacity: 0.4, weight: 2, dashArray: '12 9' };

          var areaLayer = L.geoJSON(geoJson, { style: areaStyle });
          // Both marker and area show the same popup content
          areaLayer.bindPopup(popupContent, { maxWidth: 350 });

          // Dispatch marker.click beacon event when affected area layer is clicked
          areaLayer.on('click', function() {
            if (typeof PaddelbuchTinylyticsBeacon !== 'undefined') {
              PaddelbuchTinylyticsBeacon.dispatch('marker.click', notice.slug || '');
            }
          });

          areaLayer.addTo(layerGroups.eventNotices);
        } catch (e) {
          console.warn('Failed to parse event notice affected area:', e);
        }
      }

      // Recenter (and optionally zoom on home page) when marker is clicked
      bindMarkerRecenter(marker);
    }

    // True on a spot details page whose spot is rejected (spot.html writes
    // "isRejected": true into #map-config; no other page has it).
    function isRejectedSpotPage() {
      var configEl = document.getElementById('map-config');
      if (!configEl) return false;
      try {
        return JSON.parse(configEl.textContent).isRejected === true;
      } catch (e) {
        return false;
      }
    }

    // Add non-spot layers to map (spot markers are managed individually by Filter Engine)
    layerGroups.eventNotices.addTo(map);
    layerGroups.obstacles.addTo(map);
    layerGroups.protectedAreas.addTo(map);
    // Note: layerGroups.noEntry is NOT added to map by default (Requirement 2.8),
    // except on the details page of a rejected ('Ort ohne Zutritt') spot, where
    // the page's own marker would otherwise be missing from its map (C25).
    // map-data-init.js reads the layer's state for the filter panel checkbox.
    if (isRejectedSpotPage()) {
      layerGroups.noEntry.addTo(map);
    }

    // Store layer groups globally for other scripts to access
    window.paddelbuchLayerGroups = layerGroups;
    window.paddelbuchFilterByLocale = filterByLocale;
    window.paddelbuchCreateCompositeIcon = createCompositeIcon;
    window.paddelbuchAddSpotMarker = addSpotMarker;
    window.paddelbuchAddEventNoticeMarker = addEventNoticeMarker;
    window.paddelbuchAddObstacleLayer = addObstacleLayer;
    window.paddelbuchAddProtectedAreaLayer = addProtectedAreaLayer;
    window.paddelbuchCurrentLocale = currentLocale;
  }

  // Initialize when DOM is ready
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initLayerControls);
  } else {
    // Small delay to ensure map is initialized first
    setTimeout(initLayerControls, 50);
  }
})();
