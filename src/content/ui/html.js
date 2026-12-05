/**
 * @fileoverview Omnia Web Clipper - escaping text for the panels' markup.
 *
 * Pure (no DOM, no chrome.*). Loaded as a content script before the view modules that use it.
 * Attaches its class to the `OmniaClipper` namespace.
 */

(function (root) {
  'use strict';

  const ns = (root.OmniaClipper = root.OmniaClipper || {});

  /** Turns values into text that is safe inside the panels' HTML. */
  class Html {
    /**
     * Escape a value for insertion into the panel's HTML — including into an ATTRIBUTE.
     *
     * Quotes are escaped as well as the markup characters, because field names, deck names,
     * media file names, a model's answer and text the user selected on a page all reach the
     * panels' markup, several of them inside `title` / `data-*` attributes; a `"` would otherwise
     * close the attribute and inject markup into the panel's shadow root. Applied to every
     * interpolation without exception rather than where it "obviously" matters.
     *
     * @param {*} value The value to escape.
     * @return {string} The escaped text.
     */
    static escape(value) {
      return String(value == null ? '' : value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    }
  }

  ns.Html = Html;
})(typeof self !== 'undefined' ? self : this);
