/**
 * @fileoverview Omnia Web Clipper - which of its buttons Omnia says this clipper shows (pure).
 *
 * Omnia's Clippers page has four switches per clipper; the add-on serves them at
 * `GET /features?client=web_clipper`. This reads that answer. Anything else -- Omnia not
 * running, an older Omnia without the route, a reply that is not the expected shape -- means
 * every button, which is what the clipper showed before the switches existed.
 *
 * Loaded as a content script. Attaches its class to the `OmniaClipper` namespace.
 */

(function (root) {
  'use strict';

  const ns = (root.OmniaClipper = root.OmniaClipper || {});

  // The wire keys, and the names this clipper reads them by.
  const KEYS = {lookup: 'lookup', add_note: 'addNote', regenerate: 'regenerate',
    fix_phrase: 'fixPhrase'};

  /** The four switches: Look words up, New notes, Regenerate, Fix a phrase. */
  class OmniaFeatures {
    /** @return {!Object<string, boolean>} Every button shown. */
    static get ALL_ON() {
      return {lookup: true, addNote: true, regenerate: true, fixPhrase: true};
    }

    /**
     * The switches in the worker's answer to `omnia-features`.
     *
     * Only an explicit `false` hides a button: a key an older Omnia does not send is on.
     *
     * @param {*} response `{ok, features}` from the service worker, or anything else.
     * @return {!Object<string, boolean>}
     */
    static fromAnswer(response) {
      const features = OmniaFeatures.ALL_ON;
      const served = response && response.ok ? response.features : null;
      if (!served || typeof served !== 'object') {
        return features;
      }
      Object.keys(KEYS).forEach(function (wire) {
        features[KEYS[wire]] = served[wire] !== false;
      });
      return features;
    }

    /**
     * @param {!Object<string, boolean>} a
     * @param {!Object<string, boolean>} b
     * @return {boolean} Whether the two show the same buttons.
     */
    static same(a, b) {
      return Object.keys(KEYS).every(function (wire) {
        return a[KEYS[wire]] === b[KEYS[wire]];
      });
    }
  }

  ns.OmniaFeatures = OmniaFeatures;
})(typeof self !== 'undefined' ? self : this);
