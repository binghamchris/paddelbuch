/**
 * Obstacle Popup Module
 * 
 * Generates popup content for obstacles displayed on the map.
 * 
 * Requirements: 5.3
 * - Display obstacle name
 * - Display portage possibility status (Yes, No, or Unknown)
 * - Link to obstacle detail page
 */

(function(global) {
  'use strict';

  /**
   * Localized strings for popup content
   */
  var strings = {
    de: {
      portageLabel: 'Umtragen möglich',
      yes: 'Ja',
      no: 'Nein',
      unknown: 'Unbekannt',
      moreDetails: 'Weitere Details'
    },
    en: {
      portageLabel: 'Portage possible',
      yes: 'Yes',
      no: 'No',
      unknown: 'Unknown',
      moreDetails: 'More details'
    }
  };

  /**
   * Gets the portage possibility status text based on the obstacle data
   * 
   * @param {Object} obstacle - The obstacle data object
   * @param {string} locale - The current locale ('de' or 'en')
   * @returns {string} The localized portage status text
   */
  function getPortageStatus(obstacle, locale) {
    var localeStrings = strings[locale] || strings.de;
    
    // Check isPortagePossible field
    if (obstacle.isPortagePossible === true || obstacle.isPortagePossible === 'true') {
      return localeStrings.yes;
    } else if (obstacle.isPortagePossible === false || obstacle.isPortagePossible === 'false') {
      return localeStrings.no;
    }
    
    return localeStrings.unknown;
  }

  /**
   * Generates the HTML content for an obstacle popup
   * 
   * @param {Object} obstacle - The obstacle data object
   * @param {string} locale - The current locale ('de' or 'en')
   * @returns {string} HTML string for the popup content
   */
  function generateObstaclePopupContent(obstacle, locale) {
    var localeStrings = strings[locale] || strings.de;
    var localePrefix = (locale && locale !== 'de') ? '/' + locale : '';
    var escapedSlug = obstacle.slug ? PaddelbuchHtmlUtils.escapeHtml(obstacle.slug) : '';

    // Outer wrapper (marker.click tracking moved to beacon dispatch in layer-control.js)
    var html = '<div>';

    // Obstacle name -- .popup-title > h2.h1 (looks like Gatsby's h1)
    html += '<span class="popup-title"><h2 class="h1" tabindex="-1">' + PaddelbuchHtmlUtils.escapeHtml(obstacle.name || 'Obstacle') + '</h2></span>';
    
    // Portage possibility status in a table -- matches Gatsby's table layout
    html += '<table><tbody>';
    html += '<tr><th>' + localeStrings.portageLabel + ':</th>';
    html += '<td>' + getPortageStatus(obstacle, locale) + '</td></tr>';
    html += '</tbody></table>';
    
    // Link to obstacle detail page, styled as a button (a.popup-btn)
    if (obstacle.slug) {
      html += '<a class="popup-btn popup-btn-right obstacle-details-btn" hreflang="' + (locale || 'de') + '" href="' + localePrefix + '/hindernisse/' + encodeURIComponent(obstacle.slug) + '/" ';
      html += 'data-tinylytics-event="popup.details" data-tinylytics-event-value="' + escapedSlug + '">';
      html += localeStrings.moreDetails;
      html += '</a>';
    }

    html += '</div>';
    return html;
  }

  // Export to global scope
  global.PaddelbuchObstaclePopup = {
    generateObstaclePopupContent: generateObstaclePopupContent,
    getPortageStatus: getPortageStatus,
    strings: strings
  };

})(typeof window !== 'undefined' ? window : this);
