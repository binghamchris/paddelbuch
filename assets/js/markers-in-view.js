/**
 * Markers In View
 *
 * The keyboard and screen-reader path to map markers (UX finding C01).
 * Markers are created with keyboard:false, so they are not tab stops; instead
 * every map gets one list of the named markers currently inside the map view.
 *
 * - The list sits in Leaflet's control container right after the top-left
 *   corner (placeList), so it is the tab stop straight after the search box,
 *   or after the filter button when there is no search box, and before the
 *   zoom, locate and attribution controls and the map panes.
 * - It is visually hidden (Bootstrap's .visually-hidden-focusable) until it, or
 *   something in it, has keyboard focus, like a skip link. Mouse and touch
 *   users never see it.
 * - One tab stop while collapsed: a toggle button naming the count. Expanded,
 *   it lists up to CAP markers, nearest to the map centre first, with a note
 *   when more are in view.
 * - Activating an entry does what a click on the marker does (popup, recentre,
 *   analytics); map-a11y.js then moves focus into the popup, and Escape there
 *   brings focus back to the entry.
 * - The list refreshes on moveend and when layers change, debounced, and keeps
 *   focus on the same entry across a refresh.
 *
 * A layer is listed when it is on the map, inside the view, has a popup and
 * an accessible name in options.alt (set by PaddelbuchMapA11y.nameMarker):
 * spot and notice markers, obstacles and, on the data quality dashboards,
 * waterways (one entry per waterway, its covered and uncovered parts in one
 * layer group), the type first in each name ("Hindernis: ...",
 * "Gewässer: ..."). No grouping or clustering: each is its own entry. The
 * CAP applies across all types together.
 */

(function(global) {
  'use strict';

  var CAP = 50;
  var DEBOUNCE_MS = 250;

  /**
   * Orders candidates by distance from the map centre (longitude scaled by
   * cos(latitude) so east-west and north-south distances compare fairly), then
   * by label and key for a stable order, and keeps the first `cap`.
   *
   * @param {Array<{key:string,label:string,lat:number,lng:number}>} items
   * @param {{lat:number,lng:number}} center
   * @param {number} cap
   * @returns {{entries: Array, total: number}}
   */
  function selectEntries(items, center, cap) {
    var list = (items || []).slice();
    var cosLat = Math.cos((center.lat || 0) * Math.PI / 180);
    function dist(it) {
      var dy = it.lat - center.lat;
      var dx = (it.lng - center.lng) * cosLat;
      return dx * dx + dy * dy;
    }
    list.sort(function(a, b) {
      var d = dist(a) - dist(b);
      if (d !== 0) return d;
      if (a.label !== b.label) return a.label < b.label ? -1 : 1;
      return a.key < b.key ? -1 : (a.key > b.key ? 1 : 0);
    });
    return { entries: list.slice(0, Math.max(0, cap)), total: list.length };
  }

  /**
   * Collects every named, popup-bearing layer that is on the map and inside
   * the map view: spot and event-notice markers, and obstacles (their GeoJSON
   * layer). Membership comes only from what is on the map, so every filter
   * applies by construction: the filter engine (spot type, craft, tips,
   * search) adds and removes spot markers, the layer toggles and the zoom
   * layer manager add and remove whole layer groups (obstacles from zoom 12),
   * expired notices are never added, and rejected spots are listed only when
   * their layer is shown. Unnamed layers are skipped: a portage route or a
   * notice's affected area (they share the named layer's popup, so it is
   * listed once) and, for now, protected areas.
   *
   * Each item's lat/lng is the point used for the nearest-to-centre order: a
   * marker's position, or for a line or polygon the point of its geometry
   * nearest the map centre (measured in screen pixels).
   *
   * @param {L.Map} map
   * @returns {Array<{key, label, lat, lng, marker}>}
   */
  function collect(map) {
    var L = global.L;
    var bounds = map.getBounds();
    var items = [];
    map.eachLayer(function(layer) {
      var label = layer.options && layer.options.alt;
      if (!label || typeof layer.getPopup !== 'function' || !layer.getPopup()) return;
      var ll = null;
      if (layer instanceof L.Marker) {
        ll = layer.getLatLng();
        if (!bounds.contains(ll)) return;
      } else {
        ll = nearestInView(map, layer);
        if (!ll) return;
      }
      items.push({ key: 'm' + L.stamp(layer), label: label, lat: ll.lat, lng: ll.lng, marker: layer });
    });
    return items;
  }

  /**
   * For a line or polygon layer (or a group of them, such as a GeoJSON
   * layer): the point of its geometry nearest the map centre, when some part
   * of it lies inside the map view; null otherwise. Works in layer pixels:
   * a polygon that contains the centre gives the centre itself.
   *
   * @param {L.Map} map
   * @param {L.Layer} layer
   * @returns {L.LatLng|null}
   */
  function nearestInView(map, layer) {
    var L = global.L;
    var size = map.getSize();
    var origin = map.containerPointToLayerPoint([0, 0]);
    var view = L.bounds(origin, origin.add(size));
    var c = map.latLngToLayerPoint(map.getCenter());
    var best = null;
    var bestD = Infinity;
    var inView = false;

    function consider(p) {
      var d = p.distanceTo(c);
      if (d < bestD) { bestD = d; best = p; }
    }

    function rings(latlngs, out) {
      if (!latlngs || !latlngs.length) return out;
      if (latlngs[0] instanceof L.LatLng || typeof latlngs[0].lat === 'number') {
        out.push(latlngs);
      } else {
        for (var i = 0; i < latlngs.length; i++) rings(latlngs[i], out);
      }
      return out;
    }

    function visit(l) {
      if (typeof l.eachLayer === 'function' && !(l instanceof L.Path)) {
        l.eachLayer(visit);
        return;
      }
      if (typeof l.getLatLng === 'function' && typeof l.getLatLngs !== 'function') {
        // A point inside a GeoJSON layer (marker or circle marker).
        var pt = map.latLngToLayerPoint(l.getLatLng());
        if (view.contains(pt)) inView = true;
        consider(pt);
        return;
      }
      if (typeof l.getLatLngs !== 'function') return;
      var closed = l instanceof L.Polygon;
      var all = rings(l.getLatLngs(), []);
      for (var r = 0; r < all.length; r++) {
        var pts = all[r].map(function(ll) { return map.latLngToLayerPoint(ll); });
        var n = pts.length;
        if (closed && n > 2 && containsPoint(pts, c)) { inView = true; consider(c); }
        var last = closed ? n : n - 1;
        if (n === 1) {
          if (view.contains(pts[0])) inView = true;
          consider(pts[0]);
        }
        for (var i = 0; i < last; i++) {
          var a = pts[i];
          var b = pts[(i + 1) % n];
          if (!inView && L.LineUtil.clipSegment(a, b, view, false, true)) inView = true;
          consider(L.LineUtil.closestPointOnSegment(c, a, b));
        }
      }
    }

    visit(layer);
    return inView && best ? map.layerPointToLatLng(best) : null;
  }

  // Even-odd ray cast: is point p inside the ring of points `pts`?
  function containsPoint(pts, p) {
    var inside = false;
    for (var i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      var a = pts[i];
      var b = pts[j];
      if ((a.y > p.y) !== (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
    }
    return inside;
  }

  /**
   * Puts the list in the DOM, and so in the tab order, right after the
   * top-left control corner and before the other corners (zoom, locate and
   * attribution sit bottom-right):
   * - search box present: filter button, search box, list;
   * - no search box, filter button present: filter button, list;
   * - neither: after the last top-left control, or first in the map when the
   *   corner is empty (dashboard maps).
   * The control container is not positioned, so the list's absolute position
   * (_a11y.scss) still resolves against the map container and it looks and
   * stacks as before. Controls added to the corner later (the filter panel
   * and search box are added after this runs) still land before the list.
   *
   * shortcut: relies on the search box being the last top-left control and
   * the filter button the one before it (map-data-init.js adds them in that
   * order and nothing else uses topleft); if another top-left control is ever
   * added after them, place the list after the anchor control instead.
   *
   * @param {L.Map} map
   * @param {HTMLElement} root - the list element
   */
  function placeList(map, root) {
    var container = map.getContainer();
    var controls = map._controlContainer;
    var corner = map._controlCorners && map._controlCorners.topleft;
    if (controls && corner && corner.parentNode === controls) {
      // The search box's central notice (semantic-search.js placeNotice) also
      // sits after the corner and comes first: it follows the clear button.
      var ref = corner.nextSibling;
      while (ref && ref.classList && ref.classList.contains('map-search-notice')) ref = ref.nextSibling;
      controls.insertBefore(root, ref);
    } else if (controls && controls.parentNode === container) {
      container.insertBefore(root, controls.nextSibling);
    } else {
      container.insertBefore(root, container.firstChild);
    }
  }

  /**
   * Adds the markers-in-view list to a map. Safe to call more than once.
   *
   * @param {L.Map} map
   * @param {Object} [options] - { cap }
   * @returns {Object|null} { element, refresh } or null without Leaflet
   */
  function attach(map, options) {
    var L = global.L;
    var a11y = global.PaddelbuchMapA11y;
    if (!map || !L || !a11y) return null;
    if (map._pbMarkersInView) return map._pbMarkersInView;

    var cap = (options && typeof options.cap === 'number') ? options.cap : CAP;
    var strings = a11y.getStrings();
    var mapId = L.stamp(map);
    var toggleKey = 'miv-toggle-' + mapId;
    var panelId = 'pb-markers-in-view-' + mapId;

    var root = document.createElement('div');
    root.className = 'markers-in-view visually-hidden-focusable';
    L.DomEvent.disableClickPropagation(root);
    L.DomEvent.disableScrollPropagation(root);

    var toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'markers-in-view-toggle';
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-controls', panelId);
    toggle.setAttribute('data-pb-focus-key', toggleKey);
    root.appendChild(toggle);

    var panel = document.createElement('div');
    panel.className = 'markers-in-view-panel';
    panel.id = panelId;
    panel.hidden = true;
    root.appendChild(panel);

    var note = document.createElement('p');
    note.className = 'markers-in-view-note';
    panel.appendChild(note);

    var listEl = document.createElement('ul');
    listEl.className = 'markers-in-view-list';
    panel.appendChild(listEl);

    placeList(map, root);

    var byKey = {};

    function setExpanded(expanded) {
      toggle.setAttribute('aria-expanded', expanded ? 'true' : 'false');
      panel.hidden = !expanded;
    }

    function render() {
      var active = document.activeElement;
      var activeKey = (active && root.contains(active)) ? active.getAttribute('data-pb-focus-key') : null;

      var center = map.getCenter();
      var picked = selectEntries(collect(map), { lat: center.lat, lng: center.lng }, cap);

      toggle.textContent = a11y.formatLabel(strings.inViewToggle, { count: String(picked.total) });
      if (picked.total === 0) {
        note.textContent = strings.inViewEmpty;
        note.hidden = false;
      } else if (picked.total > picked.entries.length) {
        note.textContent = a11y.formatLabel(strings.inViewCapped, {
          shown: String(picked.entries.length),
          total: String(picked.total)
        });
        note.hidden = false;
      } else {
        note.textContent = '';
        note.hidden = true;
      }

      byKey = {};
      while (listEl.firstChild) listEl.removeChild(listEl.firstChild);
      var refocus = null;
      for (var i = 0; i < picked.entries.length; i++) {
        var entry = picked.entries[i];
        byKey[entry.key] = entry;
        var li = document.createElement('li');
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'markers-in-view-item';
        btn.setAttribute('data-pb-focus-key', entry.key);
        btn.textContent = entry.label;
        li.appendChild(btn);
        listEl.appendChild(li);
        if (activeKey && activeKey === entry.key) refocus = btn;
      }

      // Keep focus where it was; an entry that left the view hands focus to
      // the toggle rather than dropping it on <body>.
      if (activeKey && activeKey !== toggleKey) {
        focusNoScroll(refocus || toggle);
      }
    }

    var timer = null;
    function schedule() {
      if (timer) clearTimeout(timer);
      timer = setTimeout(function() {
        timer = null;
        render();
      }, DEBOUNCE_MS);
    }

    function activate(marker, at) {
      var popup = marker.getPopup();
      if (popup && map.hasLayer(popup) && popup._source === marker) {
        var target = a11y.findPopupFocusTarget(popup.getElement());
        focusNoScroll(target);
        return;
      }
      // The same path as a click on the layer: popup, recentre, analytics. A
      // line or polygon opens its popup at its point nearest the map centre.
      var latlng = typeof marker.getLatLng === 'function' ? marker.getLatLng() : at;
      marker.fire('click', { latlng: latlng });
    }

    toggle.addEventListener('click', function() {
      var expanded = toggle.getAttribute('aria-expanded') === 'true';
      if (!expanded) render();
      setExpanded(!expanded);
    });

    listEl.addEventListener('click', function(e) {
      var btn = e.target && e.target.closest ? e.target.closest('.markers-in-view-item') : null;
      if (!btn) return;
      var entry = byKey[btn.getAttribute('data-pb-focus-key')];
      if (entry) activate(entry.marker, global.L.latLng(entry.lat, entry.lng));
    });

    root.addEventListener('keydown', function(e) {
      if ((e.key === 'Escape' || e.key === 'Esc') && !panel.hidden) {
        setExpanded(false);
        focusNoScroll(toggle);
        e.preventDefault();
        e.stopPropagation();
      }
    });

    map.on('moveend zoomend layeradd layerremove', schedule);
    render();

    var controller = { element: root, refresh: render };
    map._pbMarkersInView = controller;
    return controller;
  }

  function focusNoScroll(el) {
    if (!el || typeof el.focus !== 'function') return;
    try {
      el.focus({ preventScroll: true });
    } catch (e) {
      el.focus();
    }
  }

  var api = {
    attach: attach,
    placeList: placeList,
    selectEntries: selectEntries,
    collect: collect,
    nearestInView: nearestInView,
    CAP: CAP
  };

  global.PaddelbuchMarkersInView = api;

  // Dual_Export: same API object for Node/Jest.
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }

})(typeof window !== 'undefined' ? window : this);
