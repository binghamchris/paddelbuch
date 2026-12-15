/**
 * Notice Ended Module
 *
 * Shows or hides the "this notice has ended" box on a notice details page
 * (C24). The site only rebuilds when its content changes, so a notice can
 * end between builds: the box is decided here, in the browser, from the
 * end date in its data-end-date attribute (YYYY-MM-DD). The page's build-time
 * result (the `hidden` attribute) is what a visitor without JavaScript sees.
 *
 * A notice has ended when its end date is before today (the visitor's local
 * date). The end date itself still counts as active. No end date: not ended.
 */
(function(global) {
  'use strict';

  function pad(n) {
    return (n < 10 ? '0' : '') + n;
  }

  /** The local date of a Date as YYYY-MM-DD. */
  function localDateString(date) {
    return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
  }

  /**
   * @param {string|null|undefined} endDate - YYYY-MM-DD, or an ISO timestamp (its date part is used)
   * @param {Date} [today] - Defaults to now
   * @returns {boolean} True when endDate is before today's local date
   */
  function isEnded(endDate, today) {
    if (typeof endDate !== 'string') return false;
    var day = endDate.slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
    return day < localDateString(today || new Date());
  }

  /** Sets `hidden` on every [data-notice-ended] box under root from its data-end-date. */
  function update(root, today) {
    (root || document).querySelectorAll('[data-notice-ended]').forEach(function(box) {
      box.hidden = !isEnded(box.getAttribute('data-end-date'), today);
    });
  }

  global.PaddelbuchNoticeEnded = {
    isEnded: isEnded,
    localDateString: localDateString,
    update: update
  };

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', function() { update(); });
    } else {
      update();
    }
  }

})(typeof window !== 'undefined' ? window : this);
