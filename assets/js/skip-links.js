/**
 * Skip Links
 *
 * Makes the skip links rendered by _includes/skip-links.html move keyboard
 * focus to their target. A plain in-page anchor only moves the browser's
 * sequential focus starting point, and changes the URL; this focuses the
 * target itself (an input, or a pane given tabindex="-1") and leaves the URL
 * alone. A target inside the Leaflet map is focused without scrolling, so the
 * map does not shift.
 */

(function(global) {
  'use strict';

  var NATIVELY_FOCUSABLE = /^(A|BUTTON|INPUT|SELECT|TEXTAREA)$/;

  /**
   * Focuses the element a skip link points at.
   *
   * @param {HTMLAnchorElement} link
   * @param {Document} doc
   * @returns {boolean} true when a target was found and focused
   */
  function follow(link, doc) {
    var href = link.getAttribute('href') || '';
    if (href.charAt(0) !== '#' || href.length < 2) return false;
    var target = doc.getElementById(href.slice(1));
    if (!target) return false;
    if (!NATIVELY_FOCUSABLE.test(target.tagName) && !target.hasAttribute('tabindex')) {
      target.setAttribute('tabindex', '-1');
    }
    var inMap = typeof target.closest === 'function' && target.closest('.leaflet-container');
    if (inMap) {
      try {
        target.focus({ preventScroll: true });
      } catch (e) {
        target.focus();
      }
    } else {
      target.focus();
    }
    return doc.activeElement === target;
  }

  function onClick(e) {
    var link = e.target && typeof e.target.closest === 'function' ? e.target.closest('a.skip-link') : null;
    if (!link) return;
    if (follow(link, document)) {
      e.preventDefault();
    }
  }

  if (typeof document !== 'undefined') {
    document.addEventListener('click', onClick);
  }

  var api = { follow: follow };
  global.PaddelbuchSkipLinks = api;

  // Dual_Export: same API object for Node/Jest.
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }

})(typeof window !== 'undefined' ? window : this);
