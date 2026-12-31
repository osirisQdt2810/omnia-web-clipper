/**
 * @fileoverview Omnia Web Clipper - the languages a selection can be translated into (pure).
 *
 * Loaded by both the content script (the translation panel's picker) and the options page (the
 * "Translate into" setting), so the two offer the same list. Attaches its class to the
 * `OmniaClipper` namespace.
 */

(function (root) {
  'use strict';

  const ns = (root.OmniaClipper = root.OmniaClipper || {});

  // Omnia takes the English NAME of the language, so the name shown is also the value sent.
  const ALL = [
    'Vietnamese', 'English', 'Chinese', 'Japanese', 'Korean', 'French', 'German', 'Spanish',
    'Portuguese', 'Italian', 'Russian', 'Thai', 'Indonesian',
  ];
  const DEFAULT = 'Vietnamese';  // the same as SettingsStore.DEFAULTS.translateInto

  /** The target languages, and how a stored one is read. */
  class TranslateLanguages {
    /** @return {!Array<string>} Every language offered, in the order it is shown. */
    static get ALL() {
      return ALL.slice();
    }

    /** @return {string} The language used until the user picks one. */
    static get DEFAULT() {
      return DEFAULT;
    }

    /**
     * The language a stored setting names. One that is not in the list is kept as it is; only a
     * blank or missing one falls back to the default.
     * @param {*} stored The stored setting.
     * @return {string}
     */
    static read(stored) {
      return (typeof stored === 'string' && stored.trim()) || DEFAULT;
    }

    /**
     * What a picker offers: the list, plus any of `extra` that is not in it.
     * @param {...string} extra Languages that must be on offer (the setting, the one shown).
     * @return {!Array<string>}
     */
    static choices(...extra) {
      return Array.from(new Set(ALL.concat(extra.filter(Boolean))));
    }
  }

  ns.TranslateLanguages = TranslateLanguages;
})(typeof self !== 'undefined' ? self : this);
