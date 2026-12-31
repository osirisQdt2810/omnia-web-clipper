/**
 * @fileoverview Omnia Web Clipper - which of its buttons Omnia says this clipper shows (pure).
 *
 * Omnia's Clippers page has a set of switches per clipper; the add-on serves them at
 * `GET /features?client=web_clipper`. This reads that answer. Anything else -- Omnia not
 * running, an older Omnia without the route, a reply that is not the expected shape -- means
 * every button the clipper had before the switches existed. Translate came after them, so it is
 * the other way round: it shows only once Omnia says it can.
 *
 * Loaded as a content script. Attaches its class to the `OmniaClipper` namespace.
 */

(function (root) {
  'use strict';

  const ns = (root.OmniaClipper = root.OmniaClipper || {});

  // The wire keys, and the names this clipper reads them by.
  const KEYS = {lookup: 'lookup', add_note: 'addNote', regenerate: 'regenerate',
    fix_phrase: 'fixPhrase', translate: 'translate'};

  /** The switches: Look words up, New notes, Regenerate, Fix a phrase, Translate. */
  class OmniaFeatures {
    /** @return {!Object<string, boolean>} What shows until Omnia says otherwise. */
    static get DEFAULTS() {
      return {lookup: true, addNote: true, regenerate: true, fixPhrase: true, translate: false};
    }

    /**
     * The switches in the worker's answer to `omnia-features`.
     *
     * Only an explicit `false` hides a button: a key an older Omnia does not send is on. Except
     * Translate, which needs an explicit `true`: an Omnia that does not send it cannot do it.
     *
     * @param {*} response `{ok, features}` from the service worker, or anything else.
     * @return {!Object<string, boolean>}
     */
    static fromAnswer(response) {
      const features = OmniaFeatures.DEFAULTS;
      const served = response && response.ok ? response.features : null;
      if (!served || typeof served !== 'object') {
        return features;
      }
      Object.keys(KEYS).forEach(function (wire) {
        features[KEYS[wire]] = served[wire] !== false;
      });
      features.translate = served.translate === true;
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
