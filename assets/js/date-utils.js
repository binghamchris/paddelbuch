/**
 * Date Utilities Module
 *
 * Provides locale-aware date formatting for the Paddel Buch application.
 * Supports German (de) and English (en) locales.
 *
 * Site-wide standard display format: DD MMM YYYY (e.g. "08 Mar 2026" / "08 Mär 2026").
 * Both locales share the same numeric-day / abbreviated-month / year layout; only the
 * month-name spelling is localised. Every date the site shows uses this format
 * (owner rule, docs/glossary.md); formatDateTime adds HH:MM.
 */

(function(global) {
  'use strict';

  /**
   * Locale configuration
   */
  var localeConfig = {
    de: { locale: 'de-CH' },
    en: { locale: 'en-GB' }
  };

  /**
   * Abbreviated month names per locale for 'short' date format
   */
  var monthsAbbr = {
    de: ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'],
    en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  };

  /**
   * Parses a date value into a Date object
   * 
   * @param {string|Date|number} dateValue - The date to parse
   * @returns {Date|null} Parsed Date object or null if invalid
   */
  function parseDate(dateValue) {
    if (!dateValue) return null;
    
    if (dateValue instanceof Date) {
      return isNaN(dateValue.getTime()) ? null : dateValue;
    }
    
    var date = new Date(dateValue);
    return isNaN(date.getTime()) ? null : date;
  }

  /**
   * Formats a date in the site-wide standard DD MMM YYYY format
   * (e.g. "08 Mar 2026" / "08 Mär 2026").
   *
   * Only the abbreviated month name is localised; the day / month / year layout is
   * identical across locales. The previous locale-specific numeric output
   * (DD.MM.YYYY for de / DD/MM/YYYY for en) has been removed - it was not used by
   * any display path on the site.
   *
   * @param {string|Date|number} dateValue - The date to format
   * @param {string} locale - The locale ('de' or 'en')
   * @returns {string} Formatted date string (DD MMM YYYY)
   */
  function formatDate(dateValue, locale) {
    var date = parseDate(dateValue);
    if (!date) return '';

    var day = String(date.getDate()).padStart(2, '0');
    var year = date.getFullYear();
    var months = monthsAbbr[locale] || monthsAbbr.de;
    var monthName = months[date.getMonth()];
    return day + ' ' + monthName + ' ' + year;
  }

  /**
   * Formats a date with time: DD MMM YYYY HH:MM (e.g. "08 Mär 2026 14:30").
   *
   * @param {string|Date|number} dateValue - The date to format
   * @param {string} locale - The locale ('de' or 'en')
   * @returns {string} Formatted date-time string
   */
  function formatDateTime(dateValue, locale) {
    var date = parseDate(dateValue);
    if (!date) return '';
    var hours = String(date.getHours()).padStart(2, '0');
    var minutes = String(date.getMinutes()).padStart(2, '0');
    return formatDate(date, locale) + ' ' + hours + ':' + minutes;
  }

  /**
   * Formats a date in the site's one date format, DD MMM YYYY. Kept as an
   * alias of formatDate: the site has no separate long date format.
   *
   * @param {string|Date|number} dateValue - The date to format
   * @param {string} locale - The locale ('de' or 'en')
   * @returns {string} Formatted date string (DD MMM YYYY)
   */
  function formatLongDate(dateValue, locale) {
    return formatDate(dateValue, locale);
  }

  /**
   * Checks if a date is valid
   * 
   * @param {string|Date|number} dateValue - The date to check
   * @returns {boolean} True if the date is valid
   */
  function isValidDate(dateValue) {
    return parseDate(dateValue) !== null;
  }

  /**
   * Checks if a date is in the future (or today)
   * 
   * @param {string|Date|number} dateValue - The date to check
   * @param {Date} [referenceDate] - Optional reference date (defaults to current date)
   * @returns {boolean} True if the date is today or in the future
   */
  function isDateInFuture(dateValue, referenceDate) {
    var date = parseDate(dateValue);
    if (!date) return false;
    
    var refDate = referenceDate instanceof Date ? referenceDate : new Date();
    
    // Compare dates only (ignore time) by comparing YYYY-MM-DD strings
    var dateStr = date.toISOString().split('T')[0];
    var refDateStr = refDate.toISOString().split('T')[0];
    
    return dateStr >= refDateStr;
  }

  /**
   * Checks if a date is in the past
   * 
   * @param {string|Date|number} dateValue - The date to check
   * @param {Date} [referenceDate] - Optional reference date (defaults to current date)
   * @returns {boolean} True if the date is in the past
   */
  function isDateInPast(dateValue, referenceDate) {
    var date = parseDate(dateValue);
    if (!date) return false;
    
    return !isDateInFuture(dateValue, referenceDate);
  }

  /**
   * Gets the full locale string (e.g., 'de-CH' or 'en-GB')
   * 
   * @param {string} locale - The locale ('de' or 'en')
   * @returns {string} The full locale string
   */
  function getFullLocale(locale) {
    var config = localeConfig[locale] || localeConfig.de;
    return config.locale;
  }

  // Export to global scope
  global.PaddelbuchDateUtils = {
    formatDate: formatDate,
    formatDateTime: formatDateTime,
    formatLongDate: formatLongDate,
    parseDate: parseDate,
    isValidDate: isValidDate,
    isDateInFuture: isDateInFuture,
    isDateInPast: isDateInPast,
    getFullLocale: getFullLocale,
    localeConfig: localeConfig,
    monthsAbbr: monthsAbbr
  };

})(typeof window !== 'undefined' ? window : this);
