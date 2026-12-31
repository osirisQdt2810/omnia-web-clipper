/**
 * @fileoverview Omnia Web Clipper - the URLs of the Omnia add-on's own loopback service.
 *
 * NOT AnkiConnect: the add-on's "Word Lookup" service listens on a port of its own. Loaded into
 * the service worker. Attaches its class to the `OmniaClipper` namespace.
 */

(function (root) {
  'use strict';

  const ns = (root.OmniaClipper = root.OmniaClipper || {});

  // Which clipper is asking. The add-on keys its per-clipper integration settings on this, so
  // every request carries it -- the web and desktop clippers can be configured separately.
  const CLIENT = 'web_clipper';
  const GENERATE_PATH = '/generate';
  const LOOKUP_PATH = '/lookup';
  const CHECK_PATH = '/check';
  const SAVE_PATH = '/check/save';
  const TRANSLATE_PATH = '/translate';
  // Which of its buttons this clipper shows (Omnia's Clippers page). An older Omnia has no
  // such route, and the clipper then shows every button.
  const FEATURES_PATH = '/features';

  /** The endpoints under one configured base URL. */
  class OmniaEndpoints {
    /** @param {string} baseUrl Where the add-on's lookup service listens. */
    constructor(baseUrl) {
      this.base = OmniaEndpoints.normalise(baseUrl);
    }

    /** @return {string} The client name every request carries. */
    static get CLIENT() {
      return CLIENT;
    }

    /**
     * Strip a trailing slash so a base URL concatenates cleanly.
     * @param {string} baseUrl The configured service URL.
     * @return {string} The normalised base.
     */
    static normalise(baseUrl) {
      return String(baseUrl || '').replace(/\/+$/, '');
    }

    /**
     * The URL for one word lookup.
     * @param {string} word The word to look up.
     * @return {string} The full GET URL.
     */
    lookup(word) {
      return (
        this.base +
        LOOKUP_PATH +
        '?word=' +
        encodeURIComponent(word) +
        '&client=' +
        encodeURIComponent(CLIENT)
      );
    }

    /** @return {string} The full GET URL of this clipper's feature switches. */
    features() {
      return this.base + FEATURES_PATH + '?client=' + encodeURIComponent(CLIENT);
    }

    /** @return {string} The full POST URL of the regeneration endpoint. */
    generate() {
      return this.base + GENERATE_PATH;
    }

    /** @return {string} The full POST URL of the phrase-correction endpoint. */
    check() {
      return this.base + CHECK_PATH;
    }

    /** @return {string} The full POST URL for saving a correction as a note. */
    save() {
      return this.base + SAVE_PATH;
    }

    /** @return {string} The full POST URL of the translation endpoint. */
    translate() {
      return this.base + TRANSLATE_PATH;
    }
  }

  ns.OmniaEndpoints = OmniaEndpoints;
})(typeof self !== 'undefined' ? self : this);
